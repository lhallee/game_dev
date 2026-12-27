import { Quaternion, Vector3, type Vector3Tuple, type Vector4Tuple } from 'three'
import { measure, solidOf } from './fracture.ts'
import type { BodyData, BodyPart, Shape } from './service.ts'
import { materialStrength } from './structure-materials.ts'
import type { StructureMaterial, StructurePlan } from './structure-types.ts'

/** What it takes to give a model a body. Everything from procgen has these. */
export interface SolidModel {
  colliders: { shape: Shape; position: Vector3Tuple; quaternion: Vector4Tuple; surface: string }[]
  plan: StructurePlan | null
}

export interface BodyOfOptions {
  /** Kilograms. Worked out from what it's made of if left out. */
  mass?: number
  /** For things that hold something: a full barrel weighs three times an empty one. */
  load?: number
  /** Any other body setting: `type`, `friction`, `velocity`, and so on. */
  body?: Partial<BodyData>
}

const families: [StructureMaterial, RegExp][] = [
  ['wood', /wood|plank|bark|log|shingle|grain|wicker|reed/],
  ['stone', /stone|rock|basalt|marble|cobble|slate|granite|concrete/],
  ['brick', /brick|adobe|terracotta/],
  ['metal', /iron|steel|bronze|gold|metal|plate|chain/],
  ['cloth', /linen|silk|wool|cloth|leather|hide|rope|paper|fur|canvas/],
  ['tile', /tile|scales|ceramic|porcelain|pottery/],
  ['thatch', /thatch|straw|hay/],
  ['glass', /glass|crystal/],
  ['ice', /^ice|snow/],
  ['plaster', /plaster|daub|bone/],
  ['earth', /dirt|mud|sand|clay|earth|turf|grass|moss|gravel|ground|\bash\b/],
]

/** The building material that a surface such as `planks` or `fieldstone` is made of. */
export const materialOf = (surface: string, or: StructureMaterial = 'wood'): StructureMaterial =>
  families.find(([, test]) => test.test(surface))?.[0] ?? or

const cylinder = (r: number, half: number) => Math.PI * r * r * 2 * half

/** Cubic meters inside a shape. */
export function volumeOf(s: Shape): number {
  if (s.kind === 'box') return 8 * s.half[0] * s.half[1] * s.half[2]
  if (s.kind === 'sphere') return (4 / 3) * Math.PI * s.radius ** 3
  if (s.kind === 'cylinder') return cylinder(s.radius, s.halfHeight)
  if (s.kind === 'capsule') return cylinder(s.radius, s.halfHeight) + (4 / 3) * Math.PI * s.radius ** 3
  if (s.kind === 'hull') {
    const solid = solidOf(s)
    return solid ? measure(solid).volume : 0
  }
  return 0
}

/**
 * Body settings for a generated model: its shapes, and the weight of what it's
 * made of. A table gets a box for its top and one for each leg, and a barrel
 * floats high because its staves weigh little for its size.
 *
 *   game.world.spawn(at(0, 1, 0), Body(bodyOf(model)), Breakable({ plan: model.plan }))
 */
export function bodyOf(model: SolidModel, o: BodyOfOptions = {}): Partial<BodyData> {
  if (!model.colliders.length)
    throw new Error('This model has no colliders, so it can\'t have a body. Build it with `collide` set to something other than "none".')
  const volumes = model.colliders.map((c) => volumeOf(c.shape))
  const total = volumes.reduce((a, b) => a + b, 0)
  const density = (c: SolidModel['colliders'][number]) => materialStrength[materialOf(c.surface)].density
  // Things are hollow more often than not, and only a plan knows by how much.
  const parts = model.plan?.pieces.reduce((m, p) => m + p.volume * materialStrength[p.material].density, 0)
  const mass = o.mass ?? (parts || model.colliders.reduce((m, c, i) => m + 0.5 * volumes[i] * density(c), 0)) + (o.load ?? 0)
  const even = mass / Math.max(1e-6, total)
  const heavy = model.colliders.reduce((m, c, i) => m + volumes[i] * density(c), 0)
  const list: BodyPart[] = model.colliders.map((c) => ({
    shape: c.shape,
    position: c.position,
    quaternion: c.quaternion,
    surface: materialOf(c.surface),
    // Iron parts are the heavy ones, however light the whole is.
    density: heavy > 0 ? (mass * density(c)) / heavy : even,
  }))
  const [first] = list
  const alone = list.length === 1 && !first.position?.some((v) => v !== 0) && (!first.quaternion || first.quaternion[3] === 1)
  return {
    shape: first.shape,
    parts: alone ? null : list,
    density: even,
    surface: materialOf(model.colliders[0].surface),
    friction: materialStrength[materialOf(model.colliders[0].surface)].friction,
    restitution: 0.05,
    ...o.body,
  }
}

/**
 * Places on a model that feel the water, for `Floats({ points: buoys(model) })`.
 * Spread out near its edges, so that a crate rides level and a barrel rolls.
 */
export function buoys(model: SolidModel): Vector3[] {
  const out: Vector3[] = []
  for (const { shape: s, position, quaternion } of model.colliders) {
    const q = new Quaternion(...quaternion)
    const put = (x: number, y: number, z: number) => out.push(new Vector3(x, y, z).applyQuaternion(q).add(new Vector3(...position)))
    if (s.kind === 'cylinder' || s.kind === 'capsule') {
      put(0, s.halfHeight * 0.7, 0)
      put(0, s.halfHeight * -0.7, 0)
    } else if (s.kind === 'sphere') put(0, 0, 0)
    else {
      const half = s.kind === 'box' ? s.half : reach(s.kind === 'hull' ? s.points : null)
      for (const x of [-0.7, 0.7]) for (const z of [-0.7, 0.7]) put(x * half[0], 0, z * half[2])
    }
  }
  return out
}

function reach(p: Float32Array | null): [number, number, number] {
  const half: [number, number, number] = [0, 0, 0]
  p?.forEach((v, i) => {
    half[i % 3] = Math.max(half[i % 3], Math.abs(v))
  })
  return half
}
