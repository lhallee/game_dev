import type { Game, GameModule } from '@gf/core'
import { type Environment, type RenderService, type SurfaceMapStack, type SurfaceMaps, SurfaceMaterial } from '@gf/render'
import {
  Fn,
  float,
  luminance,
  max,
  mix,
  type N,
  normalize,
  outputStruct,
  saturate,
  smoothstep,
  struct,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import type { Model } from '../geo/model.ts'
import { type SurfaceDef, surfaceDef, surfaceNames, surfaceSeed } from './define.ts'
import { type Look, SurfaceKit } from './kit.ts'
import { applyMaps, type MapOptions } from './mapping.ts'
import { assignSlots, type CopySet, copyModels, createModelMaterial, type MeshOptions, meshModel } from './model.ts'

declare module '@gf/core' {
  interface ServiceMap {
    surfaces: SurfaceLibrary
  }
}

// A function in a shader can't return several outputs directly, so it returns one of these.
const Pair = struct({ a: 'vec4', b: 'vec4' })
const Triple = struct({ a: 'vec4', b: 'vec4', c: 'vec4' })

const RESOLUTION = { low: 256, medium: 512, high: 1024, ultra: 1024 }
/** Layers in a shared stack grow in steps, because growing means baking every layer again. */
const STACK_STEP = 16

/**
 * Bakes surface recipes into textures on the GPU, once each, the first time
 * they're needed.
 *
 *   const surfaces = game.service('surfaces')
 *   applyMaps(material, surfaces.get('bark-oak'))
 */
export class SurfaceLibrary {
  /** Pixels per side for `get`. */
  readonly resolution: number
  readonly env: Environment
  private readonly renderer: THREE.WebGPURenderer
  private readonly materials = new Map<string, SurfaceMaterial>()
  private readonly quad = new THREE.QuadMesh(new THREE.NodeMaterial())
  private readonly single = new Map<string, SurfaceMaps>()
  private readonly stacks = new Map<string, SurfaceMapStack>()
  private readonly recipes = new Map<string, THREE.NodeMaterial>()
  private readonly scratch = new Map<number, THREE.RenderTarget>()
  private readonly owned: THREE.RenderTarget[] = []
  private finisher: Finisher | null = null

  constructor(render: RenderService, o: { resolution?: number } = {}) {
    this.renderer = render.renderer
    this.env = render.environment
    this.resolution = o.resolution ?? RESOLUTION[render.quality.name] ?? 512
    this.palette = new Palette(this)
  }

  /** Every surface that has been defined. */
  names(): string[] {
    return surfaceNames()
  }

  /** The textures for one surface. */
  get(name: string): SurfaceMaps {
    let maps = this.single.get(name)
    if (!maps) {
      const def = surfaceDef(name)
      const rt = target(this.resolution, 1)
      this.owned.push(rt)
      this.bake([def], rt)
      maps = { name, size: def.size, relief: def.relief, albedo: rt.textures[0], normal: rt.textures[1], orm: rt.textures[2] }
      this.single.set(name, maps)
    }
    return maps
  }

  /** Several surfaces stacked as texture arrays, in the order given. For terrain and other many-material shaders. */
  stack(names: string[], size = Math.min(512, this.resolution)): SurfaceMapStack {
    const key = `${size}|${names.join()}`
    let s = this.stacks.get(key)
    if (!s) {
      const defs = names.map(surfaceDef)
      const rt = target(size, Math.max(2, defs.length))
      this.owned.push(rt)
      this.bake(defs, rt)
      s = {
        names: [...names],
        sizes: defs.map((d) => d.size),
        reliefs: defs.map((d) => d.relief),
        albedo: rt.textures[0],
        normal: rt.textures[1],
        orm: rt.textures[2],
      }
      this.stacks.set(key, s)
    }
    return s
  }

  /** Dress a material in a surface. Fills in the environment that world mapping, snow, and rain need. */
  apply(material: SurfaceMaterial, name: string, o: MapOptions = {}): SurfaceMaterial {
    return applyMaps(material, this.get(name), { env: this.env, ...o })
  }

  /** A shared material for one surface. The same name and options return the same material. */
  material(name: string, o: MapOptions = {}): SurfaceMaterial {
    const node = Object.keys(o).find((k) => k !== 'env' && typeof o[k as keyof MapOptions] === 'object')
    if (node)
      throw new Error(
        `surfaces.material() shares its materials, so "${node}" must be a plain value. To use a shader node, dress your own: surfaces.apply(new SurfaceMaterial(), '${name}', ...).`,
      )
    const key = `${name}|${JSON.stringify(o)}`
    let m = this.materials.get(key)
    if (!m) {
      m = this.apply(new SurfaceMaterial({ traits: { rim: 0.2 } }), name, o)
      m.name = name
      this.materials.set(key, m)
    }
    return m
  }

  /**
   * A stack that keeps growing as models ask for more surfaces, so that every
   * model in the game can share one material.
   */
  readonly palette: Palette
  private shared: SurfaceMaterial | null = null

  /** The material that `mesh` uses: every surface at once, plus wear, wind, snow, and lamps. */
  get modelMaterial(): SurfaceMaterial {
    this.shared ??= createModelMaterial(this.palette.stack, this.env)
    return this.shared
  }

  /**
   * Turn a generated model into something to add to the scene. It's one draw
   * call however many surfaces it uses, and simpler versions take over far away.
   */
  mesh(model: Model, o: MeshOptions = {}): THREE.Mesh | THREE.LOD {
    return meshModel(this, model, o)
  }

  /**
   * Draw many copies of a few models with instancing: greebles, rocks, fence
   * posts. `distance` is where simpler shapes take over; they vanish at five
   * times that.
   */
  copies(sets: CopySet[], o: MeshOptions & { distance?: number } = {}): THREE.LOD {
    return copyModels(this, sets, o)
  }

  /** Get geometry ready for `modelMaterial` when you draw it yourself, such as with instancing. */
  prepare(geometry: THREE.BufferGeometry, surfaces: string[]): THREE.BufferGeometry {
    assignSlots(this, geometry, surfaces)
    return geometry
  }

  /** Compile the shaders for these surfaces side by side. Await this on a loading screen to avoid a stall later. */
  async load(names: string[]): Promise<void> {
    const rt = this.scratchFor(this.resolution)
    const before = this.renderer.getRenderTarget()
    const jobs = names.map((n) => {
      const quad = new THREE.QuadMesh(this.recipe(surfaceDef(n)))
      this.renderer.setRenderTarget(rt)
      const job = this.renderer.compileAsync(quad, quad.camera)
      this.renderer.setRenderTarget(before)
      return job
    })
    await Promise.all(jobs)
  }

  /** @internal Draw surfaces into the layers of a target, starting at `first`. */
  bake(defs: SurfaceDef[], rt: THREE.RenderTarget, first = 0) {
    const r = this.renderer
    const state = THREE.RendererUtils.resetRendererState(r, {} as any)
    const size = rt.width
    const raw = this.scratchFor(size)
    this.finisher ??= new Finisher()
    const f = this.finisher
    defs.forEach((def, i) => {
      this.quad.material = this.recipe(def)
      r.setRenderTarget(raw)
      this.quad.render(r)
      f.color.value = raw.textures[0]
      f.traits.value = raw.textures[1]
      f.texel.value = 1 / size
      f.slope.value = (def.relief / def.size) * size
      f.steepness.value = def.relief / def.size
      f.paint.value = def.paint ?? 0.5
      this.quad.material = f.material
      // Mipmaps for every layer at once, after the last one.
      for (const t of rt.textures) (t as any).mipmapsAutoUpdate = i === defs.length - 1
      r.setRenderTarget(rt, first + i)
      this.quad.render(r)
    })
    THREE.RendererUtils.restoreRendererState(r, state as any)
  }

  private recipe(def: SurfaceDef): THREE.NodeMaterial {
    let m = this.recipes.get(def.name)
    if (!m) {
      m = recipeMaterial(def)
      this.recipes.set(def.name, m)
    }
    return m
  }

  private scratchFor(size: number) {
    let rt = this.scratch.get(size)
    if (!rt) {
      rt = new THREE.RenderTarget(size, size, {
        count: 2,
        type: THREE.HalfFloatType,
        depthBuffer: false,
        magFilter: THREE.LinearFilter,
        minFilter: THREE.LinearFilter,
      })
      for (const t of rt.textures) t.wrapS = t.wrapT = THREE.RepeatWrapping
      this.scratch.set(size, rt)
    }
    return rt
  }

  /** @internal */
  _own(rt: THREE.RenderTarget) {
    this.owned.push(rt)
    return rt
  }

  dispose() {
    for (const rt of [...this.owned, ...this.scratch.values()]) rt.dispose()
    for (const m of [...this.recipes.values(), ...this.materials.values()]) m.dispose()
    this.finisher?.material.dispose()
    this.shared?.dispose()
    this.single.clear()
    this.stacks.clear()
  }
}

/** @internal Paints one repeat of a surface: color and height in the first target, then roughness, metal, and opacity. */
export function recipeMaterial(def: SurfaceDef): THREE.NodeMaterial {
  const m = new THREE.NodeMaterial()
  m.name = `surface:${def.name}`
  const result = Fn(() => {
    const kit = new SurfaceKit(uv(), def.size, surfaceSeed(def))
    let look: Look = def.recipe(kit)
    if (def.dirt) look = kit.dirt(look, def.dirt)
    if (def.moss) look = kit.moss(look, def.moss)
    if (def.snow) look = kit.snow(look, def.snow)
    const color = def.tint ? look.color.mul(kit.hex(def.tint)) : look.color
    return Pair(
      vec4(max(color, 0), saturate(look.height)),
      vec4(saturate(look.roughness), saturate(look.metal ?? float(0)), saturate(look.opacity ?? float(1)), 1),
    )
  })().toVar()
  m.fragmentNode = outputStruct(result.get('a'), result.get('b'))
  m.depthTest = m.depthWrite = m.fog = false
  return m
}

/** The growing stack behind `SurfaceLibrary.palette`. */
export class Palette {
  readonly names: string[] = []
  readonly stack: SurfaceMapStack
  private readonly lib: SurfaceLibrary
  private readonly rt: THREE.RenderTarget
  private capacity = STACK_STEP

  constructor(lib: SurfaceLibrary) {
    this.lib = lib
    this.rt = lib._own(target(Math.min(512, lib.resolution), STACK_STEP))
    const [albedo, normal, orm] = this.rt.textures
    this.stack = { names: this.names, sizes: [], reliefs: [], albedo, normal, orm }
  }

  /** The layer for each named surface, baking any that are new. */
  layers(names: string[]): number[] {
    const fresh = names.filter((n, i) => !this.names.includes(n) && names.indexOf(n) === i)
    if (fresh.length > 0) {
      const defs = fresh.map(surfaceDef)
      const first = this.names.length
      this.names.push(...fresh)
      this.stack.sizes.push(...defs.map((d) => d.size))
      this.stack.reliefs.push(...defs.map((d) => d.relief))
      if (this.names.length > this.capacity) {
        while (this.capacity < this.names.length) this.capacity += STACK_STEP
        this.rt.setSize(this.rt.width, this.rt.height, this.capacity)
        this.lib.bake(this.names.map(surfaceDef), this.rt)
      } else this.lib.bake(defs, this.rt, first)
    }
    return names.map((n) => this.names.indexOf(n))
  }
}

/** Turns a drawn look into final textures: normals, occlusion, and painted edges, all from the height. */
class Finisher {
  readonly color: N = texture(new THREE.Texture())
  readonly traits: N = texture(new THREE.Texture())
  readonly texel: N = uniform(1 / 512)
  /** Height difference between neighboring pixels, as a slope. */
  readonly slope: N = uniform(1)
  readonly steepness: N = uniform(0.01)
  readonly paint: N = uniform(0.5)
  readonly material: THREE.NodeMaterial

  constructor() {
    const m = new THREE.NodeMaterial()
    m.name = 'surface:finish'
    m.depthTest = m.depthWrite = false
    const result = Fn(() => {
      const st = uv()
      const here = this.color.sample(st).toVar()
      const traits = this.traits.sample(st).toVar()
      const h = here.a
      const at = (x: number, y: number) => this.color.sample(st.add(vec2(x, y).mul(this.texel))).a
      const [tl, t, tr] = [at(-1, 1), at(0, 1), at(1, 1)].map((n) => n.toVar())
      const [l, r] = [at(-1, 0), at(1, 0)].map((n) => n.toVar())
      const [bl, b, br] = [at(-1, -1), at(0, -1), at(1, -1)].map((n) => n.toVar())
      const gx = tr
        .add(r.mul(2))
        .add(br)
        .sub(tl.add(l.mul(2)).add(bl))
        .div(8)
      const gy = tl
        .add(t.mul(2))
        .add(tr)
        .sub(bl.add(b.mul(2)).add(br))
        .div(8)
      const normal = normalize(vec3(gx.mul(this.slope).negate(), gy.mul(this.slope).negate(), 1))

      // How much nearby ground rises above this spot, near and far.
      let hidden: N = float(0)
      let mean: N = float(0)
      for (const [radius, weight] of [
        [0.012, 0.55],
        [0.04, 0.45],
      ]) {
        for (let i = 0; i < 8; i++) {
          const a = ((i + radius * 10) / 8) * Math.PI * 2
          const s = this.color.sample(st.add(vec2(Math.cos(a), Math.sin(a)).mul(radius))).a.toVar()
          hidden = hidden.add(saturate(s.sub(h).mul(this.steepness).div(radius).mul(1.1)).mul(weight / 8))
          mean = mean.add(s.mul(weight / 8))
        }
      }
      const ao = saturate(hidden.mul(1.25).oneMinus()).toVar()

      // Painters lighten edges and push creases darker, warmer, and richer.
      const curve = h.sub(mean).toVar()
      const crease = smoothstep(0.02, 0.32, curve.negate()).mul(this.paint)
      const edge = smoothstep(0.04, 0.3, curve).mul(this.paint)
      const gray = luminance(here.rgb)
      const deep = mix(vec3(gray), here.rgb, 1.25)
        .mul(vec3(0.62, 0.54, 0.52))
        .max(0)
      const lit = mix(here.rgb, vec3(gray), 0.12).mul(1.32).add(0.008)
      const painted = mix(mix(here.rgb, deep, crease), lit, edge).mul(mix(float(1), ao, this.paint.mul(0.5)))
      return Triple(vec4(saturate(painted), traits.z), vec4(normal.mul(0.5).add(0.5), 1), vec4(ao, traits.x, traits.y, h))
    })().toVar()
    m.fragmentNode = outputStruct(result.get('a'), result.get('b'), result.get('c'))
    this.material = m
  }
}

function target(size: number, layers: number): THREE.RenderTarget {
  const rt = new THREE.RenderTarget(size, size, {
    count: 3,
    depth: layers,
    depthBuffer: false,
    generateMipmaps: true,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearMipmapLinearFilter,
    type: THREE.UnsignedByteType,
    anisotropy: 8,
  })
  rt.textures.forEach((t, i) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.colorSpace = i === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace
    t.name = ['albedo', 'normal', 'orm'][i]
  })
  return rt
}

/** Provides the `surfaces` service. Install after `renderModule`. */
export function procgenModule(o: { resolution?: number } = {}): GameModule {
  let lib: SurfaceLibrary
  return {
    name: 'procgen',
    needs: ['render'],
    init(game: Game) {
      lib = new SurfaceLibrary(game.service('render'), o)
      game.provide('surfaces', lib)
    },
    dispose: () => lib?.dispose(),
  }
}
