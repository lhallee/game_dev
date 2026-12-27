import { approach, clamp, damp } from '@gf/core'
import { Vector3 } from 'three'
import type { Move } from '../mover.ts'

const want = new Vector3()

/** Swimming at the surface and diving below it. Entering fast carries momentum under; jumping leaps back out. */
export const swim: Move = {
  mode: 'swim',
  from: ['ground', 'slide', 'air', 'glide', 'grapple', 'dash', 'climb', 'wallrun', 'fly'],
  start(c) {
    const { m, s, p } = c
    if (!p.swim.on || m.waterDepth < p.swim.depth * m.height) return false
    if (m.mode === 'fly' && m.intent.fly) return false
    if (m.mode === 'air' && m.velocity.y > 3) return false
    // Climbing out shouldn't fall straight back in.
    if (m.mode === 'climb' && (m.modeTime < 0.4 || m.velocity.y > -0.5)) return false
    const speed = m.velocity.length()
    if (m.grounded) c.leaveGround()
    s.diving = m.intent.slide
    c.become('swim')
    if (speed > 1.5) c.emit('splash', speed, 'water')
    c.refresh()
    return true
  },
  step(c) {
    const { m, s, p, dt } = c
    const k = p.swim
    const i = m.intent
    const v = m.velocity
    const float = p.swim.depth * m.height
    const below = m.waterDepth - float
    c.refresh()

    if (c.asked('jump') && below < 0.5 && c.can(0.4)) {
      c.answer('jump')
      v.y = k.leap
      s.jumping = true
      s.jumpFrom = c.feet.y
      s.jumpTap = 99
      c.become('air')
      c.emit('jump', c.speed, 'water')
      return
    }

    if (i.slide) s.diving = true
    else if (below < 0.15 && v.y > -1) s.diving = false

    const top = (i.sprint ? k.sprint : k.speed) * m.speedScale
    want.set(i.move.x, 0, i.move.z)
    if (s.diving) {
      // Under water, forward follows the look direction.
      const ahead = c.amount > 0.05 ? (c.wish.x * i.look.x + c.wish.z * i.look.z) / Math.max(0.05, Math.hypot(i.look.x, i.look.z)) : 0
      // Cameras sit a little above, so looking slightly down counts as level.
      const pitch = i.look.y < 0 ? Math.min(0, i.look.y + 0.22) * 1.25 : i.look.y
      want.y = pitch * ahead * c.amount + (i.jumpHeld ? 1 : 0) - (i.slide ? 0.8 : 0)
      if (want.lengthSq() > 1) want.normalize()
      if (below < 0 && want.y > 0) want.y = 0
    }
    want.multiplyScalar(top)
    // Water slows fast things quickly and slow things gently.
    const speed = v.length()
    const drag = Math.exp(-(k.drag * 0.35 + speed * 0.11) * dt)
    if (speed > top) v.multiplyScalar(drag)
    v.x = approach(v.x, want.x, k.accel * m.control * dt)
    v.z = approach(v.z, want.z, k.accel * m.control * dt)
    // Resting under water, a body drifts up.
    if (s.diving) v.y = approach(v.y, want.lengthSq() < 0.01 ? 1.2 : want.y, k.accel * dt)
    else {
      // Float: a soft spring toward the waterline. A fast entry carries under before it wins.
      v.y = damp(v.y, clamp(below * 4.5, -3, 4.5), v.y < -4 ? 3 : 7, dt)
    }

    c.collide.move(c.feet, v, dt, c.full(), false, c.walkable, c.report)
    if (c.report.wall) c.touchWall(v)
    s.stride += (Math.hypot(v.x, v.z) * dt) / 1.6
    c.service.wet(c)
    if (m.waterDepth < float * 0.96) {
      if (c.collide.ground(c.feet, m.radius, c.knee, 0.2, c.walkable, c.ground)) {
        c.land(v)
        return
      }
      if (m.waterDepth < float * 0.4) c.become('air')
    }
  },
}
