import { hash01, hashInt } from '@gf/core'
import { blueprint, boundsOf, type ConvexSolid, type StructureMaterial, type StructurePlan } from '@gf/physics'
import { Builder, type Poly, type SurfaceLibrary, type V3 } from '@gf/procgen'
import { SurfaceMaterial } from '@gf/render'
import { attribute, vec4 } from '@gf/render/tsl'
import { Color, Euler, Quaternion } from 'three'
import type * as THREE from 'three/webgpu'
import { Block, capChunk, type Inside, modelChannels } from './cut.ts'

/** What a building material looks like, whole and broken. */
export interface Dress {
  /** Surface of the outside, for structures that come without a mesh. */
  outside: string
  /** Colors that multiply it. Each piece gets one. */
  tints: string[]
  /** Rounding of its edges and how crooked it is, in meters. */
  bevel: number
  loose: number
  /** Surface of a fresh break, and of a break across the grain. */
  inside: string
  across?: string
  /** Unevenness of a break, 0..1. */
  rough: number
  /** How much of the outside's color carries through, 0..1. Paint is skin deep; brick is red all the way. */
  through: number
  /** Color where there are no surface textures. */
  plain: string
}

export const dress: Record<StructureMaterial, Dress> = {
  stone: {
    outside: 'stone',
    tints: ['#ffffff', '#efe6d8', '#dcd8d2', '#f6ecdc', '#cfcac4'],
    bevel: 0.035,
    loose: 0.012,
    inside: 'rock',
    rough: 1,
    through: 0.75,
    plain: '#a59c8f',
  },
  brick: {
    outside: 'brick',
    tints: ['#ffffff', '#f2e2d8', '#e8d2c6'],
    bevel: 0.012,
    loose: 0.004,
    inside: 'adobe',
    rough: 0.85,
    through: 0.9,
    plain: '#a4583e',
  },
  wood: {
    outside: 'wood-weathered',
    tints: ['#e9d8c2', '#d8c3a8', '#f3e6d4', '#cbb294'],
    bevel: 0.014,
    loose: 0.006,
    inside: 'wood',
    across: 'end-grain',
    rough: 0.55,
    through: 0.2,
    plain: '#8a6440',
  },
  thatch: {
    outside: 'thatch',
    tints: ['#ffffff', '#f1e4c6', '#e6d3ac'],
    bevel: 0.05,
    loose: 0.02,
    inside: 'straw',
    rough: 1,
    through: 0.8,
    plain: '#b79a5c',
  },
  plaster: {
    outside: 'plaster',
    tints: ['#ffffff', '#fbf3e4'],
    bevel: 0.012,
    loose: 0.004,
    inside: 'daub',
    rough: 0.8,
    through: 0.3,
    plain: '#d9cdb8',
  },
  tile: {
    outside: 'clay-tile',
    tints: ['#ffffff', '#f0dcd0', '#e2c8ba'],
    bevel: 0.012,
    loose: 0.006,
    inside: 'adobe',
    rough: 0.5,
    through: 0.9,
    plain: '#b0603f',
  },
  metal: { outside: 'iron', tints: ['#ffffff'], bevel: 0.008, loose: 0, inside: 'iron', rough: 0.3, through: 1, plain: '#5a5b60' },
  glass: { outside: 'glass', tints: ['#ffffff'], bevel: 0.003, loose: 0, inside: 'glass', rough: 0, through: 1, plain: '#bcd6dc' },
  ice: { outside: 'ice', tints: ['#ffffff', '#eaf6ff'], bevel: 0.03, loose: 0.01, inside: 'ice', rough: 0.6, through: 1, plain: '#c4e2f0' },
  earth: {
    outside: 'dirt',
    tints: ['#ffffff', '#efe2d2'],
    bevel: 0.05,
    loose: 0.03,
    inside: 'dirt',
    rough: 1,
    through: 1,
    plain: '#6b5138',
  },
  cloth: { outside: 'linen', tints: ['#ffffff'], bevel: 0, loose: 0, inside: 'linen', rough: 0.2, through: 1, plain: '#d8cdb8' },
}

/** A lit material that needs nothing but the model's own colors, for games without the surface library. */
export function plainMaterial(): SurfaceMaterial {
  const m = new SurfaceMaterial({ roughness: 0.9, traits: { rim: 0.2 } })
  m.name = 'plain'
  const dye = attribute('tint', 'vec4').rgb
  const s = attribute('shade', 'vec4')
  m.colorNode = vec4(dye.mul(dye).mul(s.x).mul(s.z.mul(0.25).add(0.87)).mul(s.y.mul(0.35).add(1)), 1)
  return m
}

/** Looks up how the insides of things should be drawn. */
export class Wardrobe {
  readonly surfaces: SurfaceLibrary | undefined
  private readonly slots = new Map<StructureMaterial, [number, number]>()
  private readonly out: Inside = { slot: 0, across: 0, grain: 1, rough: 1, tint: [255, 255, 255], shift: [0, 0], vary: 0.5 }

  constructor(surfaces: SurfaceLibrary | undefined) {
    this.surfaces = surfaces
  }

  /** Bake what a material looks like inside, so the first break doesn't have to. */
  ready(material: StructureMaterial): [number, number] {
    let s = this.slots.get(material)
    if (!s) this.slots.set(material, (s = this.layers(dress[material])))
    return s
  }
  private layers(d: Dress): [number, number] {
    return (this.surfaces?.palette.layers([d.inside, d.across ?? d.inside]) as [number, number] | undefined) ?? [0, 0]
  }

  /** The look of a break. `outside` is the average color of the part's own surface. The result is reused by the next call. */
  inside(material: StructureMaterial, whole: ConvexSolid, outside: number[], seed: number, change?: Partial<Dress>): Inside {
    const { out } = this
    const d = change ? { ...dress[material], ...change } : dress[material]
    const [slot, across] = change?.inside ? this.layers(d) : this.ready(material)
    out.slot = slot
    out.across = across
    out.rough = d.rough
    out.grain = grainOf(whole)
    for (let e = 0; e < 3; e++) out.tint[e] = this.surfaces ? 255 + (outside[e] - 255) * d.through : outside[e] * 1.05
    out.shift[0] = hash01(seed, 1) * 4
    out.shift[1] = hash01(seed, 2) * 4
    out.vary = hash01(seed, 3)
    return out
  }
}

/** The longest side of a part, which is the way its grain runs. */
export function grainOf(s: ConvexSolid): 0 | 1 | 2 {
  const { min, max } = boundsOf(s)
  const [x, y, z] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
  return x >= y && x >= z ? 0 : y >= z ? 1 : 2
}

const e = new Euler()
const q = new Quaternion()

/** A solid as the builder wants it: shared corners, and faces that point to them. */
export function toPoly(s: ConvexSolid): Poly {
  const verts: V3[] = []
  const faces = s.faces.map(({ loop }) => {
    const face: number[] = []
    for (let i = 0; i < loop.length; i += 3) {
      const [x, y, z] = [loop[i], loop[i + 1], loop[i + 2]]
      let k = verts.findIndex((v) => Math.abs(v[0] - x) < 1e-4 && Math.abs(v[1] - y) < 1e-4 && Math.abs(v[2] - z) < 1e-4)
      if (k < 0) k = verts.push([x, y, z]) - 1
      if (face[face.length - 1] !== k && face[0] !== k) face.push(k)
    }
    return face
  })
  return { verts, faces: faces.filter((f) => f.length > 2) }
}

export interface DressOptions {
  /** Change how a material looks in this structure only. */
  dress?: Partial<Record<StructureMaterial, Partial<Dress>>>
  seed?: number
}

/** Make a mesh for a plan that has none: every piece as a solid with worn edges, in the surface of its material. */
export function buildPlanGeometry(plan: StructurePlan, surfaces: SurfaceLibrary | undefined, o: DressOptions = {}): THREE.BufferGeometry {
  const { solids } = blueprint(plan)
  const seed = o.seed ?? 1
  if (!surfaces) return plainGeometry(plan, seed)
  const b = new Builder({ seed })
  plan.pieces.forEach((p, i) => {
    const d = { ...dress[p.material], ...o.dress?.[p.material] }
    e.setFromQuaternion(q.fromArray(p.quaternion), 'YXZ')
    b.piece(p.material, () => {
      b.use({ surface: d.outside, tint: d.tints[hashInt(seed, i, 5) % d.tints.length], bevel: d.bevel, loose: d.loose }).poly(
        toPoly(solids[i]),
        { at: p.position, turn: [e.x, e.y, e.z] },
      )
    })
  })
  const model = b.build({}, plan)
  return surfaces.prepare(model.geometry, model.surfaces) as THREE.BufferGeometry
}

/** The same without textures. */
function plainGeometry(plan: StructurePlan, seed: number): THREE.BufferGeometry {
  const { solids, sizes } = blueprint(plan)
  const block = new Block(modelChannels)
  const position = block.channels[0]
  plan.pieces.forEach((p, i) => {
    const from = block.count
    const c = new Color(dress[p.material].plain)
    const tint = [c.r, c.g, c.b].map((v) => Math.sqrt(v) * 255)
    capChunk(
      solids[i],
      sizes[i].center,
      { slot: 0, across: 0, grain: 1, rough: 0, tint, shift: [0, 0], vary: hash01(seed, i, 6) },
      i,
      block,
      true,
    )
    q.fromArray(p.quaternion)
    const home = blueprint(plan).homes[i]
    const P = block.arrays.get(position.name) as Float32Array
    const N = block.arrays.get('normal') as Float32Array
    const v = home.clone()
    for (let k = from; k < block.count; k++) {
      v.fromArray(P, k * 3)
        .applyQuaternion(q)
        .add(home)
        .toArray(P, k * 3)
      v.fromArray(N, k * 3)
        .applyQuaternion(q)
        .toArray(N, k * 3)
      ;(block.arrays.get('piece') as Uint32Array)[k] = i
    }
  })
  return block.toGeometry()
}
