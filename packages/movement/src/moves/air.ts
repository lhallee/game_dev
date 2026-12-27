import { smoothstep } from '@gf/core'
import { Vector3 } from 'three'
import type { Move, Mover } from '../mover.ts'
import { airJump, groundJump, jumpGravity, wallJump } from './jump.ts'

const wind = new Vector3()

/** Falling and jumping. */
export const air: Move = {
  mode: 'air',
  from: [],
  start: () => false,
  step(c) {
    c.s.airTime += c.dt
    // A wall within reach wins over an air jump, so the air jump is still there afterward.
    if (!groundJump(c) && !wallJump(c)) airJump(c)
    steer(c)
    // Strong updrafts cushion a fall even without a glider.
    const up = c.service.airAt(c.feet, wind).y
    if (up > 1) c.m.velocity.y += Math.min(30, 0.045 * Math.max(0, up - c.m.velocity.y) ** 2) * c.dt
    c.drift(jumpGravity(c))
  },
}

/**
 * Air control in three layers, from easy to expert:
 * holding a direction bends the path that way without costing speed,
 * flicking to a new direction snaps the path around once per airtime,
 * and strafing across the path while turning the camera with it gains speed.
 */
export function steer(c: Mover, strength = 1) {
  const { m, s, p, dt, wish, amount } = c
  if (amount < 0.05) {
    s.lastWish.set(0, 0, 0)
    return
  }
  const a = p.air
  const v = m.velocity
  const grip = m.control * strength
  let speed = Math.hypot(v.x, v.z)

  const along = v.x * wish.x + v.z * wish.z
  if (a.strafe > 0 && speed > 3 && Math.abs(along) < Math.max(a.strafe, speed * 0.2)) {
    const add = Math.min(a.strafe * amount - along, a.strafeAccel * dt) * (1 - smoothstep(a.softCap, a.hardCap, speed)) * grip
    if (add > 0) {
      v.x += wish.x * add
      v.z += wish.z * add
      speed = Math.hypot(v.x, v.z)
    }
  }

  if (s.lastWish.dot(wish) < 0.7 && s.redirect > 5 && speed > 3) s.flick = 0.1
  s.lastWish.copy(wish)
  const flicked = s.flick > 0 && s.redirect > 0
  s.flick -= dt

  // Steering force can turn momentum and can build up to `air.speed`, but never adds beyond that.
  const top = Math.max(speed, a.speed * amount)
  const force = a.accel * grip * (flicked ? a.redirectBoost : 1)
  const add = Math.min(force * dt, Math.max(0, top - (v.x * wish.x + v.z * wish.z)))
  const ox = v.x
  const oz = v.z
  v.x += wish.x * add
  v.z += wish.z * add
  const now = Math.hypot(v.x, v.z)
  if (now > top) {
    v.x *= top / now
    v.z *= top / now
  }
  if (flicked && speed > 0.1 && now > 0.1) {
    const cos = (ox * v.x + oz * v.z) / (speed * Math.min(now, top))
    s.redirect -= (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI
  }
}
