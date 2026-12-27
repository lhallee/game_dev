import { clamp, defineComponent, type Game, Transform } from '@gf/core'
import { Body, type Shape } from '@gf/physics'
import { Vector3 } from 'three'
import { newSurface, type Water } from './water.ts'

/** Lets water carry a rigid body: boats, barrels, crates, ice floes. */
export interface FloatData {
  /** Push of the water, as a share of what the body's volume would really get. Raise it to ride higher. */
  lift: number
  /** How strongly the water slows the body and carries it along, per second. */
  drag: number
  /** Places on the body that feel the water, in its own space. Found from its shape if left empty. Spread them out for stability. */
  points: Vector3[]
  /** Share of the body under water, 0..1. Read it for sound and splashes. */
  submerged: number
}

export const Floats = defineComponent<FloatData>('Floats', () => ({ lift: 1, drag: 1.6, points: [], submerged: 0 }))

const RHO = 1000

/** Push floating bodies up and along with the water. Runs before each physics step. */
export function float(game: Game, water: Water, gravity: number, dt: number) {
  game.world.each([Floats, Body, Transform], (_e, f, b, t) => {
    const r = b.rigid
    if (!r?.isDynamic()) return
    const middle = water.surfaceAt(t.position.x, t.position.z, surface)
    const reach = radius(b.shape)
    if (!middle || t.position.y - reach > middle.height + 1) {
      f.submerged = 0
      return
    }
    if (f.points.length === 0) f.points = corners(b.shape)
    const mass = r.mass()
    const half = halfHeight(b.shape, t.quaternion)
    const share = 1 / f.points.length
    // Mass over density gives the true volume, whatever the shape.
    const push = RHO * gravity * (mass / b.density) * f.lift * share
    const origin = r.translation()
    let sunk = 0
    for (const p of f.points) {
      at.copy(p).applyQuaternion(t.quaternion)
      arm.copy(at)
      at.add(t.position)
      const s = water.surfaceAt(at.x, at.z, surface)
      if (!s) continue
      const under = clamp((s.height - at.y + half) / (2 * half), 0, 1)
      if (under <= 0) continue
      sunk += under * share
      // Speed of this part of the body through the water.
      const v = r.velocityAtPoint(where.set(origin.x + arm.x, origin.y + arm.y, origin.z + arm.z))
      const drag = mass * share * Math.min(under * f.drag * dt, 0.4)
      force.set(-(v.x - s.flow.x) * drag, push * under * dt - v.y * drag * 2, -(v.z - s.flow.y) * drag)
      r.applyImpulseAtPoint(force, where, true)
    }
    f.submerged = sunk
  })
}

/** Four points near the corners of what touches the water, or one for round things. */
function corners(s: Shape): Vector3[] {
  const four = (x: number, z: number) => [new Vector3(x, 0, z), new Vector3(-x, 0, z), new Vector3(x, 0, -z), new Vector3(-x, 0, -z)]
  if (s.kind === 'box') return four(s.half[0] * 0.7, s.half[2] * 0.7)
  if (s.kind === 'capsule' || s.kind === 'cylinder') return [new Vector3(0, s.halfHeight * 0.7, 0), new Vector3(0, -s.halfHeight * 0.7, 0)]
  if (s.kind === 'hull' || s.kind === 'mesh') {
    const [x, z] = extent(s.kind === 'hull' ? s.points : s.vertices)
    return four(x * 0.6, z * 0.6)
  }
  return [new Vector3()]
}

function extent(p: Float32Array): [number, number] {
  let x = 0
  let z = 0
  for (let i = 0; i < p.length; i += 3) {
    x = Math.max(x, Math.abs(p[i]))
    z = Math.max(z, Math.abs(p[i + 2]))
  }
  return [x, z]
}

/** Half of the body's height as it leans right now. */
function halfHeight(s: Shape, q: { x: number; y: number; z: number; w: number }): number {
  // How much each of the body's own axes points up.
  const ux = Math.abs(2 * (q.x * q.y + q.w * q.z))
  const uy = Math.abs(1 - 2 * (q.x * q.x + q.z * q.z))
  const uz = Math.abs(2 * (q.y * q.z - q.w * q.x))
  if (s.kind === 'box') return s.half[0] * ux + s.half[1] * uy + s.half[2] * uz
  if (s.kind === 'capsule' || s.kind === 'cylinder') return s.halfHeight * uy * 0.4 + s.radius
  return radius(s) * 0.6
}

function radius(s: Shape): number {
  if (s.kind === 'box') return Math.hypot(...s.half)
  if (s.kind === 'sphere') return s.radius
  if (s.kind === 'capsule' || s.kind === 'cylinder') return s.halfHeight + s.radius
  if (s.kind === 'heightfield') return s.size
  return Math.hypot(...extent(s.kind === 'hull' ? s.points : s.vertices))
}

const surface = newSurface()
const at = new Vector3()
const arm = new Vector3()
const where = new Vector3()
const force = new Vector3()
