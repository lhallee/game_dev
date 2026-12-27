import { Game, MemoryStorage } from '@gf/core'
import { aerialPerspective, Environment, packNormal, qualityPresets } from '@gf/render'
import { cameraPosition, emissive, Fn, mrt, normalView, output, positionWorld, roughness, vec3, vec4, velocity } from '@gf/render/tsl'
import { Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { type VfxOptions, type VfxService, vfxModule } from '../src/index.ts'

export interface Stage {
  game: Game
  vfx: VfxService
}

/** A game with effects and nothing to draw them on. */
export async function headless(options?: VfxOptions): Promise<Stage> {
  const game = new Game({ id: 'test', storage: new MemoryStorage() })
  await game.use(vfxModule(options))
  return { game, vfx: game.service('vfx') }
}

export interface DrawnStage extends Stage {
  scene: THREE.Scene
  /** How many compute passes were asked for. */
  computes: () => number
}

/**
 * The same, with every pool, batch, light, and material built for real, but a
 * renderer that never draws. Enough to test what would be sent to the GPU.
 */
export async function drawn(options?: VfxOptions): Promise<DrawnStage> {
  const game = new Game({ id: 'test', storage: new MemoryStorage() })
  const scene = new THREE.Scene()
  const environment = new Environment()
  environment.wind.speed = 0
  let computes = 0
  const nothing = () => undefined
  const render = {
    renderer: { compute: () => void computes++, computeAsync: async () => void computes++ },
    scene,
    environment,
    canvas: { height: 720 },
    quality: { ...qualityPresets.medium, name: 'medium' },
    camera: new THREE.PerspectiveCamera(),
    view: { position: new Vector3(0, 2, 8), quaternion: new THREE.Quaternion(), fov: 50 },
    style: { grade: { exposure: 1 } },
    pipeline: { addStage: () => nothing },
    ground: { paint: nothing },
    fx: { flash: nothing, impactFrame: nothing, radialBlur: nothing, chroma: nothing, vignette: nothing, fadeTo: async () => undefined },
  }
  game.provide('render', render as any)
  await game.use(vfxModule(options))
  // Past the warm-up, which holds everything visible for two drawn frames.
  for (let i = 0; i < 2; i++) game.tick(1 / 60)
  return { game, vfx: game.service('vfx'), scene, computes: () => computes }
}

let kept: Promise<DrawnStage> | undefined

/** One drawn stage for a whole file, emptied each time. Building a stage writes every shader, which takes most of a second. */
export async function sameStage(): Promise<DrawnStage> {
  kept ??= drawn()
  const s = await kept
  s.vfx.clear()
  s.vfx.weather.set({}, 0)
  s.vfx.now = 0
  s.game.setOrigin(0, 0, 0)
  return s
}

/** Let time pass in big steps, for when only the end matters. */
export function skip(game: Game, seconds: number, step = 0.1) {
  for (let t = 0; t < seconds; t += step) game.tick(step, { draw: false })
}

export interface ShaderSize {
  /** Vectors handed from vertex to pixel. */
  varyings: number
  /** The most in either stage. */
  uniformBuffers: number
  storageBuffers: number
  textures: number
  samplers: number
}

/**
 * Writes the real WGSL for a mesh, as the scene pass would, without a GPU.
 * Reaches into three's renderer, so an update may need new stand-ins here.
 */
export function shaderWriter(environment: Environment) {
  const canvas = { width: 1280, height: 720, style: {}, addEventListener() {}, removeEventListener() {} }
  const renderer = new THREE.WebGPURenderer({ canvas: canvas as any }) as any
  renderer.hasFeature = () => true
  renderer._bindings = { getSharedBindGroup: (g: unknown) => g }
  renderer.backend.utils.getTextureSampleData = () => ({ samples: 1, primarySamples: 1, isMSAA: false })
  const over = (v: any) => vec4(v.mul(output.a), output.a)
  // The same outputs and haze as the scene pass at high quality. See packages/render/src/post/pipeline.ts.
  renderer.setMRT(
    mrt({
      output,
      normal: over(vec3(packNormal(normalView), roughness)),
      emissive: vec4(emissive, output.a),
      velocity: over(vec3(velocity, 0)),
    }),
  )
  const target = new THREE.RenderTarget(1280, 720, { count: 4 })
  for (const [i, name] of ['output', 'normal', 'emissive', 'velocity'].entries()) target.textures[i].name = name
  renderer.setRenderTarget(target)
  const fog = Fn(() => vec4(aerialPerspective(environment, output.rgb, positionWorld, cameraPosition), output.a))()
  return (mesh: THREE.Mesh, scene: THREE.Scene): { vertex: string; fragment: string; size: ShaderSize } => {
    const material = mesh.material as THREE.NodeMaterial
    const b = renderer.backend.createNodeBuilder(mesh, renderer)
    Object.assign(b, {
      scene,
      material,
      camera: new THREE.PerspectiveCamera(),
      lightsNode: new THREE.LightsNode(),
      environmentNode: null,
      fogNode: material.fog ? fog : null,
      clippingContext: null,
    })
    b.context.material = material
    b.build()
    const [vertex, fragment] = [b.vertexShader as string, b.fragmentShader as string]
    const most = (what: RegExp) => Math.max(...[vertex, fragment].map((s) => s.match(what)?.length ?? 0))
    return {
      vertex,
      fragment,
      size: {
        varyings: vertex.match(/struct VaryingsStruct \{[^}]*\}/)?.[0].match(/@location/g)?.length ?? 0,
        uniformBuffers: most(/var<uniform>/g),
        storageBuffers: most(/var<storage/g),
        textures: most(/: texture_/g),
        samplers: most(/: sampler/g),
      },
    }
  }
}
