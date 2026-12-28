import { type Entity, type Game, hypot, Transform, yawOf } from '@gf/core'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { Reaction } from './state.ts'
import type { HitBody } from './swings.ts'
import { Combatant } from './types.ts'

const v = new Vector3()

/** Which way an entity faces, whether or not it can walk. */
export function facingOf(game: Game, e: Entity): number {
  const m = game.world.get(e, Motor)
  if (m) return m.yaw
  const t = game.world.get(e, Transform)
  if (!t) return 0
  v.set(0, 0, -1).applyQuaternion(t.quaternion)
  return yawOf(v.x, v.z)
}

/** A direction laid flat and made unit length, or null if it has no horizontal part. */
export function flat(d: { x: number; z: number }, out = new Vector3()): Vector3 | null {
  const len = hypot(d.x, d.z)
  return len < 1e-4 ? null : out.set(d.x / len, 0, d.z / len)
}

/** The middle of a body, given its feet. */
export const middle = (at: Vector3, height: number, out = new Vector3()) => out.set(at.x, at.y + height * 0.55, at.z)

/**
 * The body as weapons see it right now. Sliding and crouching make it shorter,
 * so a high swing passes overhead, and someone knocked down lies flat.
 */
export function bodyOf(game: Game, e: Entity): HitBody | null {
  const { world } = game
  const c = world.get(e, Combatant)
  const t = world.get(e, Transform)
  if (!c || !t) return null
  const m = world.get(e, Motor)
  let height = c.height
  if (m) height *= Math.min(1, m.bodyHeight / m.height)
  if (world.get(e, Reaction)?.kind === 'down') height = Math.min(height, c.height * 0.4)
  return { at: t.position, radius: c.radius, height }
}

/** Nearest point of a body to a point, and the distance to its surface (0 inside). */
export function nearest(body: HitBody, p: Vector3, out: Vector3): number {
  const rad = Math.min(body.radius, body.height / 2)
  const y = Math.max(body.at.y + rad, Math.min(body.at.y + body.height - rad, p.y))
  out.set(p.x - body.at.x, p.y - y, p.z - body.at.z)
  const d = out.length()
  if (d <= body.radius) {
    out.copy(p)
    return 0
  }
  out.multiplyScalar(body.radius / d)
  out.x += body.at.x
  out.y += y
  out.z += body.at.z
  return d - body.radius
}
