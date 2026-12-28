/** Helpers for pages about generated models: stand them in a scene, light their lamps, and lay ground under them. */
import { Order, simplex2, smoothstep } from '@gf/core'
import type { Anchor, MapOptions, Model } from '@gf/procgen'
import { SurfaceMaterial } from '@gf/render'
import { positionWorld } from '@gf/render/tsl'
import type { Track } from '@gf/vfx'
import { Grass, GrassMap, type GrassOptions, grassFloor } from '@gf/world'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'

export interface PutOptions {
  y?: number
  /** Turn about the vertical axis. 0 faces -Z. */
  yaw?: number
  /** Lean forward and to the side, in radians. */
  tilt?: [number, number]
  scale?: number
  lods?: boolean
}

export interface LampOptions {
  /** Multiplies the strength the model asks for. */
  gain?: number
  reach?: number
  /** Fills the air around it, 0..1. */
  glow?: number
  /** 0 burns steadily, 1 flutters like a flame. */
  flicker?: number
  /** Only the first few of the model's lights. Every light costs time on every pixel. */
  most?: number
  /** Meters below the marked point. A light inside a paper lantern burns out its panes. */
  below?: number
}

/** The yaw that turns a model at one spot to face another. */
export const facing = (x: number, z: number, toX: number, toZ: number) => Math.atan2(x - toX, z - toZ)

export function showroom({ game, render }: DemoContext) {
  const surfaces = game.service('surfaces')
  const burning: { light: THREE.PointLight; power: number; flicker: number }[] = []
  game.system('update', Order.update.world, 'gallery:lamps', () => {
    const t = game.time.elapsed
    const { exposure, exposureBias } = render.environment
    // The camera opens up in the dark, so give each lamp what it takes to look the same at any hour.
    const onScreen = (Math.PI * 2 ** exposureBias) / exposure
    burning.forEach(({ light, power, flicker }, i) => {
      const wave = Math.sin(t * 2.3 + i * 1.9) * 0.09 + Math.sin(t * 11.3 + i * 4.1) * 0.06 + Math.sin(t * 23.7 + i * 2.7) * 0.03
      light.intensity = power * onScreen * (1 + wave * flicker)
    })
  })

  /** `power` 1 makes white paper a meter away as bright as it looks in the sun. */
  const lamp = (at: THREE.Vector3, color: THREE.ColorRepresentation, power: number, o: LampOptions = {}) => {
    // Fades less steeply than a point would, because a flame has a size. Otherwise whatever is closest burns out.
    const light = new THREE.PointLight(color, power, o.reach ?? 4 + Math.sqrt(power) * 4, 1.4)
    light.position.copy(at)
    render.add(light)
    burning.push({ light, power, flicker: o.flicker ?? 0 })
    if (o.glow) render.addGlow(light, { strength: o.glow * 0.05, radius: 2.5 + Math.sqrt(power) * 1.5 })
    return light
  }

  return {
    lamp,
    /** Stand a model somewhere. */
    put(model: Model, x: number, z: number, o: PutOptions = {}): THREE.Object3D {
      const object = surfaces.mesh(model, { lods: o.lods })
      object.position.set(x, o.y ?? 0, z)
      object.rotation.set(o.tilt?.[0] ?? 0, o.yaw ?? 0, o.tilt?.[1] ?? 0, 'YXZ')
      object.scale.setScalar(o.scale ?? 1)
      object.updateMatrixWorld()
      render.add(object)
      return object
    },
    /** Marked points of a placed model, in world space. */
    points(model: Model, object: THREE.Object3D, kind: Anchor['kind']): THREE.Vector3[] {
      return model.anchors.filter((a) => a.kind === kind).map((a) => new THREE.Vector3(...a.at).applyMatrix4(object.matrixWorld))
    },
    /** Turn on a placed model's own lights. */
    light(model: Model, object: THREE.Object3D, o: LampOptions = {}) {
      const list = model.anchors.filter((a) => a.kind === 'light').slice(0, o.most)
      return list.map((a) => {
        const at = new THREE.Vector3(...a.at).applyMatrix4(object.matrixWorld)
        at.y -= o.below ?? 0
        return lamp(at, a.color ?? '#ffc06a', (a.power ?? 1) * (o.gain ?? 1), o)
      })
    },
    /** Set a placed model's own fires burning. Needs the effects module. */
    burn(model: Model, object: THREE.Object3D) {
      for (const a of model.anchors) {
        if (a.kind !== 'flame') continue
        const tall = a.power ?? 0.3
        const at = new THREE.Vector3(...a.at).applyMatrix4(object.matrixWorld)
        const height: Track = [
          [0, 0],
          [0.5, tall * 1.25],
          [1, 0],
        ]
        game
          .service('vfx')
          .spawn({ at, palette: 'fire', seconds: Number.POSITIVE_INFINITY })
          .flames({ count: 9, radius: tall * 0.32, height, ground: false })
      }
    },
    /** A flat floor of one surface. */
    floor(surface: string, width: number, depth: number, o: MapOptions & { at?: [number, number, number]; segments?: number } = {}) {
      const { at = [0, 0, 0], segments = 1, ...map } = o
      const g = new THREE.PlaneGeometry(width, depth, segments, Math.max(1, Math.round((segments * depth) / width))).rotateX(-Math.PI / 2)
      const mesh: THREE.Mesh = new THREE.Mesh(
        g,
        surfaces.apply(new SurfaceMaterial({ traits: { rim: 0 } }), surface, { mapping: 'world', wet: true, ...map }),
      )
      mesh.position.set(...at)
      mesh.receiveShadow = true
      render.add(mesh)
      return mesh
    },
  }
}

export interface FieldOptions extends GrassOptions {
  /** Ground height. */
  land?: (x: number, z: number) => number
  /** Where grass grows, 0..1. */
  cover?: (x: number, z: number) => number
  lush?: string
  dry?: string
  /** Color where nothing grows. */
  earth?: string
  size?: number
}

/** A meadow: grass, the ground under it, and hills in the distance. */
export function field({ render }: DemoContext, o: FieldOptions = {}): THREE.Mesh {
  const { land: height = () => 0, cover = () => 1, lush = '#6f9136', dry = '#b0a350', earth = '#6e5a42', size = 1400, ...grass } = o
  const [green, straw, bare] = [lush, dry, earth].map((c) => new THREE.Color(c))
  const map = new GrassMap(render, {
    height,
    look(x, z, out) {
      const n = simplex2(x / 37, z / 37, 3) * 0.5 + simplex2(x / 11, z / 11, 8) * 0.25 + 0.4
      const k = cover(x, z)
      out.color.copy(bare).lerp(green, smoothstep(0.1, 0.7, k))
      out.color.lerp(straw, smoothstep(0.4, 1.1, n) * 0.6 * smoothstep(0.1, 0.7, k))
      out.amount = k
      out.tall = (0.75 + n * 0.5) * (0.5 + 0.5 * k)
      out.dry = smoothstep(0.3, 1.1, n) * 0.4
      out.flowers = smoothstep(0.7, 0.2, n)
    },
  })
  // A map fills up over a few seconds, nearest squares first. A page should start with all of it.
  map.settle(0, 0)
  new Grass(render, map, grass)
  // Soil barely shines. At full strength, a low lamp would draw its highlight across the ground with a hard edge.
  const m = new SurfaceMaterial({ roughness: 0.95, specularIntensity: 0.15, traits: { rim: 0, wrap: 0.3 } })
  m.colorNode = grassFloor(render, map.sample(positionWorld.xz))
  const g = new THREE.PlaneGeometry(2, 2, 220, 220).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const [u, v] = [p.getX(i), p.getZ(i)]
    // Vertices crowd toward the middle, where the camera is.
    const [x, z] = [(Math.sign(u) * Math.abs(u) ** 2.2 * size) / 2, (Math.sign(v) * Math.abs(v) ** 2.2 * size) / 2]
    p.setXYZ(i, x, height(x, z), z)
  }
  g.computeVertexNormals()
  const ground = new THREE.Mesh(g, m)
  ground.receiveShadow = true
  render.add(ground)
  return ground
}
