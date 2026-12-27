import { DEG } from '@gf/core'
import { Vector3 } from 'three'
import type { Move } from '../mover.ts'
import { groundJump } from './jump.ts'

const level = new Vector3()

/**
 * Sliding: the engine of the whole system. It gives a burst on entry, turns
 * hills and falls into speed, and hands all of it to the next jump.
 */
export const slide: Move = {
  mode: 'slide',
  from: ['ground'],
  start(c) {
    const { m, s, p } = c
    const k = p.slide
    if (!c.wantsSlide || !c.can(0.5) || m.waterDepth > m.height * 0.3) return false
    const v = m.velocity
    // Coming down in a slide turns the fall into forward speed. Long drops may exceed the usual limit.
    const fall = s.landing
    let speed = v.length()
    const steep = Math.sqrt(Math.max(0, 1 - m.groundNormal.y ** 2)) * p.jump.gravity * k.slope > k.friction * 1.25
    if (speed + fall * k.convert < k.enter && !steep) return false
    if (!steep && c.amount < 0.1 && speed < k.enter) return false
    if (!c.pay(k.cost, 'slide')) return false
    if (fall > 1) speed = Math.max(speed, Math.min(speed + fall * k.convert, k.hopMax + Math.max(0, fall - 12) * 0.5))
    if (s.slideCooldown <= 0 && speed < k.boostMax) {
      speed = Math.min(speed + k.boost, k.boostMax)
      s.slideCooldown = k.cooldown
    }
    if (v.lengthSq() < 0.04) {
      if (c.amount > 0.1) v.copy(c.wish)
      else v.set(m.groundNormal.x, 0, m.groundNormal.z).normalize()
      v.multiplyScalar(0.5)
      c.hug()
    } else v.setLength(speed)
    s.landing = 0
    s.crouching = true
    c.become('slide')
    c.emit('slide', speed)
    return true
  },
  step(c) {
    if (groundJump(c)) {
      c.service.moves.air.step(c)
      return
    }
    const { m, s, p, dt, wish } = c
    const k = p.slide
    const v = m.velocity
    const n = m.groundNormal

    // The part of gravity that points down the slope.
    const g = p.jump.gravity * (v.y > 0.05 ? k.uphill : k.slope)
    v.x += n.x * n.y * g * dt
    v.y += (n.y * n.y - 1) * g * dt
    v.z += n.z * n.y * g * dt

    let speed = v.length()
    speed = Math.max(0, speed - (k.friction + k.drag * speed * speed) * dt)
    if (speed > 0.01) v.setLength(speed)

    if (c.amount > 0.05 && speed > 0.5) {
      // Carve toward the stick. Faster slides turn wider.
      level.set(v.x, 0, v.z).normalize()
      const now = Math.atan2(level.x, level.z)
      const want = Math.atan2(wish.x, wish.z)
      const d = Math.atan2(Math.sin(want - now), Math.cos(want - now))
      const step = k.steer * DEG * dt * m.control * c.amount * Math.min(1, 9 / speed)
      const a = now + Math.max(-step, Math.min(step, Math.abs(d) > 2.4 ? 0 : d))
      v.set(Math.sin(a) * speed, 0, Math.cos(a) * speed)
      c.hug()
    }

    if (!c.walk(k.unstick, true)) return
    if (m.modeTime > 0.1 && !m.intent.slide) c.become('ground')
    else if (v.length() < k.exit && n.y > c.walkable) {
      const pull = Math.sqrt(Math.max(0, 1 - n.y * n.y)) * g
      if (pull < k.friction * 1.1) c.become('ground')
    } else if (n.y < c.walkable && !m.intent.slide) {
      c.leaveGround()
      s.airTime = 9
    }
  },
}
