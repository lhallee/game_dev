import { angleDelta, DEG, type Entity, Transform, tune, yawOf, yawToDir } from '@gf/core'
import { Motor } from '@gf/movement'
import { Layer } from '@gf/physics'
import { Vector3 } from 'three'
import type { Combat } from './combat.ts'
import { brakes, type Move, rangeOf } from './moves.ts'
import { type AttackRun, Fighter, Reaction } from './state.ts'
import { Combatant } from './types.ts'
import { facingOf, middle } from './util.ts'

/** Help with aiming. Raise `strength` for players who want more of it; 0 is fully manual. */
export const assist = tune('combat.assist', {
  strength: 1,
  /** Degrees from where the player points within which an enemy can be picked. */
  cone: 70,
  /** Meters beyond a move's own reach that are still considered. */
  range: 1.2,
  /** Extra meters a counter may cross to reach whoever was just dodged. */
  counterChase: 4,
  /** Attackers stop short of their target at this share of a move's best distance, so a blade has room to swing. */
  room: 0.72,
  /** Degrees per second a player turns toward the target as an attack begins. */
  snap: 1900,
  /** Lock on to someone nearby automatically when a fight starts. */
  autoLock: false,
  /** Press once to raise the guard and again to lower it, instead of holding the button. */
  toggleGuard: false,
  lockRange: 24,
  /** Farther than this, lock-on lets go. */
  lockBreak: 32,
  /** Radians of quick camera motion that switch the lock to the next target on that side. */
  flick: 0.22,
})

const eye = new Vector3()
const aimAt = new Vector3()
const ahead = new Vector3()
const DOWN = new Vector3(0, -1, 0)

/** Can one see the other, past walls and terrain? */
export function sees(combat: Combat, e: Entity, o: Entity): boolean {
  const { world } = combat.game
  const a = world.get(e, Transform)
  const b = world.get(o, Transform)
  if (!a || !b) return false
  middle(a.position, (world.get(e, Combatant)?.height ?? 1.75) * 1.5, eye)
  middle(b.position, world.get(o, Combatant)?.height ?? 1.75, aimAt)
  return combat.game.service('physics').clear(eye, aimAt, { layers: Layer.terrain | Layer.static, ignore: e })
}

/**
 * Who an attack is meant for: the enemy nearest to where the stick, or failing
 * that the body, is pointing. Nobody outside the cone is ever chosen, so an
 * attack never goes somewhere the player didn't ask.
 */
export function pickTarget(combat: Combat, e: Entity, range: number, aim: number | null): Entity | null {
  const { world } = combat.game
  const t = world.get(e, Transform)
  const f = world.get(e, Fighter)
  if (!t || assist.strength <= 0) return null
  if (f?.lockOn != null && isTarget(combat, f.lockOn)) return f.lockOn
  const heading = aim ?? facingOf(combat.game, e)
  const cone = Math.min(170, assist.cone * (0.6 + 0.4 * assist.strength) * (aim === null ? 1.15 : 1)) * DEG
  const reach = range + assist.range * assist.strength
  let best: Entity | null = null
  let score = 1
  for (const o of combat.near(t.position, reach, (o) => combat.hostile(e, o))) {
    const p = world.need(o, Transform).position
    const dx = p.x - t.position.x
    const dz = p.z - t.position.z
    const d = Math.hypot(dx, dz)
    // Standing on top of someone, every direction is toward them.
    const off = d < 0.6 ? 0 : Math.abs(angleDelta(heading, yawOf(dx, dz)))
    if (off > cone) continue
    let s = (off / cone) * 0.55 + (d / Math.max(reach, 1)) * 0.45
    // Stay on whoever the chain has been hitting.
    if (f?.chain && (world.get(o, Reaction)?.sinceHit ?? 99) < 0.8) s -= 0.12
    if (s >= score || !sees(combat, e, o)) continue
    score = s
    best = o
  }
  return best
}

export const isTarget = (combat: Combat, o: Entity): boolean => {
  const c = combat.game.world.exists(o) ? combat.game.world.get(o, Combatant) : undefined
  return c !== undefined && !c.dead && !c.protected
}

/** How far from a target's skin a move lands best, measured from the attacker's middle. */
export function sweetSpot(move: Move): number {
  let reach = 0
  for (const v of move.volumes) {
    if (v.kind === 'arc' || v.kind === 'thrust') reach = Math.max(reach, v.reach * 0.68 + v.forward)
    else if (v.kind === 'burst') reach = Math.max(reach, v.forward + v.radius * 0.4)
  }
  return Math.max(0.55, reach)
}

/**
 * How much farther to lunge so the blow lands at the right distance. It
 * stretches to meet a target within limits, stops short of one that is close,
 * and never carries anyone off an edge.
 */
export function planLunge(combat: Combat, e: Entity, run: AttackRun): number {
  const { world } = combat.game
  const { move, target } = run
  const { lunge } = move
  const t = world.get(e, Transform)
  const m = world.get(e, Motor)
  if (!lunge || !t || !m) return 0
  // A leap backward doesn't care where the target is.
  if (lunge.distance < 0) return lunge.distance - run.went
  const plain = Math.max(0, lunge.distance - run.went)
  let distance = plain
  const goal = target === null ? undefined : world.get(target, Transform)
  let heading = run.heading
  if (goal && target !== null) {
    const dx = goal.position.x - t.position.x
    const dz = goal.position.z - t.position.z
    heading = yawOf(dx, dz)
    const gap = Math.hypot(dx, dz) - (world.get(target, Combatant)?.radius ?? 0.45)
    const need = gap - sweetSpot(move)
    const most = plain + lunge.chase * Math.max(0, assist.strength) + run.chase
    // Out of reach either way: keep the ordinary step instead of overcommitting.
    distance = need > most + 0.6 ? plain : Math.min(Math.max(0, need), most)
  }
  // Speed from before the attack covers some of it.
  distance = Math.max(0, distance - run.carry.length() / brakes(move))
  if (!m.grounded || distance < 0.2) return distance
  yawToDir(heading, ahead)
  const physics = combat.game.service('physics')
  for (let d = Math.min(0.6, distance); ; d = Math.min(distance, d + 0.6)) {
    eye.copy(t.position).addScaledVector(ahead, d)
    eye.y += 0.8
    if (!physics.raycast(eye, DOWN, 2.6, { ignore: e })) return Math.max(0, d - 0.8)
    if (d >= distance) return distance
  }
}

/**
 * Slow an attacker down as they close in, so speed from a dash or a sprint
 * ends at arm's length instead of chest to chest.
 */
export function keepRoom(combat: Combat, run: AttackRun, from: Vector3, going: Vector3, dt: number) {
  const { world } = combat.game
  const { target, move } = run
  const to = target === null ? undefined : world.get(target, Transform)?.position
  if (!to || target === null || assist.room <= 0 || (move.lunge?.distance ?? 0) < 0) return
  ahead.set(to.x - from.x, 0, to.z - from.z)
  const d = ahead.length()
  if (d < 1e-3) return
  ahead.divideScalar(d)
  const toward = going.dot(ahead)
  if (toward <= 0) return
  const left = d - (world.get(target, Combatant)?.radius ?? 0.45) - sweetSpot(move) * assist.room
  // Brake over the last bit rather than on the spot.
  const most = Math.max(0, left) * Math.min(18, 1 / dt)
  if (toward > most) going.addScaledVector(ahead, most - toward)
}

/** The best target to lock on to, by where the character is looking. With `side`, the next one over from the current target. */
export function pickLockOn(combat: Combat, e: Entity, side: -1 | 0 | 1 = 0): Entity | null {
  const { world } = combat.game
  const t = world.get(e, Transform)
  const f = world.get(e, Fighter)
  if (!t) return null
  const look = world.get(e, Motor)?.intent.look
  const now = side !== 0 && f?.lockOn != null ? world.get(f.lockOn, Transform)?.position : undefined
  const heading = now ? yawOf(now.x - t.position.x, now.z - t.position.z) : look ? yawOf(look.x, look.z) : facingOf(combat.game, e)
  let best: Entity | null = null
  let score = Number.POSITIVE_INFINITY
  for (const o of combat.near(t.position, assist.lockRange, (o) => combat.hostile(e, o))) {
    if (o === f?.lockOn) continue
    const p = world.need(o, Transform).position
    const d = Math.hypot(p.x - t.position.x, p.z - t.position.z)
    // Positive is to the left.
    const off = angleDelta(heading, yawOf(p.x - t.position.x, p.z - t.position.z))
    if (side !== 0 && Math.sign(off) !== -side) continue
    if (side === 0 && Math.abs(off) > 1.4) continue
    const s = Math.abs(off) * 1.2 + d / assist.lockRange
    if (s < score && sees(combat, e, o)) {
      score = s
      best = o
    }
  }
  return best
}

export const reachOf = (move: Move) => rangeOf(move).max
