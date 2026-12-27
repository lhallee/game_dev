import type { Shape, StructurePlan } from '@gf/physics'
import { BufferAttribute, BufferGeometry } from 'three'
import { bakeAo } from './ao.ts'
import { Builder, type BuilderOptions, bounds, hullPoints } from './builder.ts'
import type { V3 } from './shapes.ts'
import { nearestPieces, planStructure } from './structure.ts'

/**
 * What a marked point is for.
 *   light, flame, smoke    where to put effects
 *   door, window, chimney  openings, with `dir` facing out and `size` in meters
 *   interact, sit, sleep   where a character uses it, facing `dir`
 *   grip, base, tip        weapons: the hand, and both ends of the blade
 */
export type AnchorKind =
  | 'light'
  | 'flame'
  | 'smoke'
  | 'door'
  | 'window'
  | 'chimney'
  | 'interact'
  | 'sit'
  | 'sleep'
  | 'grip'
  | 'grip2'
  | 'base'
  | 'tip'
  | 'attach'
  | 'text'
  | 'item'

export interface Anchor {
  kind: AnchorKind
  at: V3
  dir?: V3
  /** Width and height of an opening or panel, in meters. */
  size?: [number, number]
  /** Light color, sRGB hex. */
  color?: string
  /**
   * For lights, how bright white paper a meter away should look at any hour: 1 is paper in the sun. A three.js
   * light needs an `intensity` of `power * Math.PI / environment.exposure`. For flames and smoke, their size in meters.
   */
  power?: number
  name?: string
}

export interface Collider {
  shape: Shape
  position: [number, number, number]
  quaternion: [number, number, number, number]
  /** Material name for footsteps and impacts. */
  surface: string
}

export interface ModelLod {
  geometry: BufferGeometry
  surfaces: string[]
  /** Meters away from which this version looks the same. */
  distance: number
}

/** Anything the generators make. Its origin is where it touches the ground, or the grip of a weapon. */
export interface Model {
  /**
   * One mesh for the whole model, with a group for each entry of `surfaces`.
   * Attributes:
   *   position, normal, uv   uv is in meters
   *   shade   ambient occlusion, edge wear, variation, light (lamp below 0.5, glow above)
   *   tint    color multiplier stored as the square root of linear light, and sway
   *   layer   which of `surfaces` it uses
   *   piece   which part of `plan` it belongs to, when there is a plan
   */
  geometry: BufferGeometry
  surfaces: string[]
  colliders: Collider[]
  anchors: Anchor[]
  /** How it comes apart, for the destruction system. Null when it can't. */
  plan: StructurePlan | null
  /** Simpler versions, nearest first. */
  lods: ModelLod[]
}

export interface ModelOptions {
  /** How dark creases get, 0..1. Default 0.85. */
  ao?: number
  /** Treat the ground plane as solid when shading. Default true. */
  ground?: boolean
  /**
   * The collision shape when the recipe didn't give one: a single simple shape
   * around everything, or one for each breakable piece. Default `pieces` if it
   * can break, else `box`.
   */
  collide?: 'box' | 'cylinder' | 'hull' | 'pieces' | 'none'
}

/** @internal Called by `Builder.build`. */
export function finishModel(b: Builder, o: ModelOptions, full?: StructurePlan | null): Model {
  const surfaces = b.surfaceNames()
  const n = b.count
  const position = new Float32Array(b.pos.subarray(0, n * 3))
  const normal = b.nor.slice(0, n * 3)
  const shade = b.shade.slice(0, n * 4)
  const total = [...b.faces.values()].reduce((s, l) => s + l.length, 0)
  const index = n > 65535 ? new Uint32Array(total) : new Uint16Array(total)
  const geometry = new BufferGeometry()
  let at = 0
  surfaces.forEach((name, i) => {
    const list = b.faces.get(name) ?? []
    if (!list.length) return
    index.set(list, at)
    geometry.addGroup(at, list.length, i)
    at += list.length
  })
  if (o.ao !== 0) bakeAo(position, normal, index, shade, { strength: o.ao ?? 0.85, ground: o.ground ?? true })

  let plan: StructurePlan | null = null
  let owners: Uint32Array | null = null
  if (full !== undefined) owners = full && nearestPieces(b.owners.subarray(0, n), position, full)
  else if (b.pieces.length > 1) {
    const made = planStructure(b, position, index)
    plan = made.plan
    owners = made.owners
  }
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setAttribute('normal', new BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new BufferAttribute(b.uvs.slice(0, n * 2), 2))
  geometry.setAttribute('shade', new BufferAttribute(shade, 4, true))
  geometry.setAttribute('tint', new BufferAttribute(b.tints.slice(0, n * 4), 4, true))
  geometry.setAttribute('layer', new BufferAttribute(new Uint32Array(b.layers.subarray(0, n)), 1))
  if (owners) geometry.setAttribute('piece', new BufferAttribute(owners, 1))
  geometry.setIndex(new BufferAttribute(index, 1))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()

  const colliders = [...b.colliders]
  const collide = o.collide ?? (plan ? 'pieces' : 'box')
  if (full === undefined && !colliders.length && collide !== 'none' && position.length) {
    if (collide === 'pieces' && plan) {
      for (const p of plan.pieces) colliders.push({ shape: p.shape, position: p.position, quaternion: p.quaternion, surface: p.material })
    } else {
      const points: V3[] = []
      for (let i = 0; i < position.length; i += 3) points.push([position[i], position[i + 1], position[i + 2]])
      const { center, half } = bounds(points)
      const shape: Shape =
        collide === 'hull'
          ? { kind: 'hull', points: hullPoints(points, center) }
          : collide === 'cylinder'
            ? { kind: 'cylinder', halfHeight: half[1], radius: (half[0] + half[2]) / 2 }
            : { kind: 'box', half }
      colliders.push({ shape, position: [...center], quaternion: [0, 0, 0, 1], surface: surfaces[0] })
    }
  }
  return { geometry, surfaces, colliders, anchors: [...b.anchors], plan, lods: [] }
}

export interface MakeOptions extends BuilderOptions, ModelOptions {
  /** Also make simpler versions: both, none, or just the first. Default true. */
  lods?: boolean | 1
}

/** Run a recipe at every level of detail. The recipe must make the same choices each time. */
export function makeModel(recipe: (b: Builder) => void, o: MakeOptions = {}): Model {
  const run = (level: 0 | 1 | 2, plan?: StructurePlan | null) => {
    const b = new Builder({ ...o, level })
    recipe(b)
    return b.build(o, plan)
  }
  const model = run(0)
  if (o.lods ?? true) {
    const r = model.geometry.boundingSphere?.radius ?? 1
    for (const level of o.lods === 1 ? ([1] as const) : ([1, 2] as const)) {
      const m = run(level, model.plan)
      const count = triangleCount(m.geometry)
      // A version that saves almost nothing would only cost memory.
      const last = model.lods.at(-1)?.geometry ?? model.geometry
      if (count > 0 && count < triangleCount(last) * 0.85)
        model.lods.push({ geometry: m.geometry, surfaces: m.surfaces, distance: r * (level === 1 ? 9 : 28) + 4 })
    }
  }
  return model
}

export const triangleCount = (g: BufferGeometry) => (g.index?.count ?? 0) / 3
