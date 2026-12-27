import { damp } from '@gf/core'
import { Vector3 } from 'three'
import type { Move } from '../mover.ts'

const want = new Vector3()

/** Free flight, for mages, spirits, and birds. Forward follows the look direction, jump rises, and slide sinks. */
export const fly: Move = {
  mode: 'fly',
  from: ['ground', 'slide', 'air', 'climb', 'wallrun', 'glide', 'grapple', 'swim'],
  start(c) {
    const { m, p } = c
    if (!p.fly.on || !m.intent.fly || !c.can(0.5)) return false
    if (!c.pay(p.fly.cost, 'fly')) return false
    if (m.grounded) {
      c.leaveGround()
      m.velocity.y = Math.max(m.velocity.y, 3)
    }
    c.s.jumping = false
    c.become('fly')
    return true
  },
  step(c) {
    const { m, p, dt } = c
    const k = p.fly
    const i = m.intent
    const v = m.velocity
    if (!i.fly) {
      c.become('air')
      return
    }
    want.copy(i.move)
    if (want.lengthSq() > 1) want.normalize()
    want.y += (i.jumpHeld ? 1 : 0) - (i.slide ? 1 : 0)
    if (want.lengthSq() > 1) want.normalize()
    const top = (i.sprint ? k.sprint : k.speed) * m.speedScale
    const trying = want.lengthSq() > 0.0025
    if (trying) {
      const speed = v.length()
      want.multiplyScalar(Math.max(top, Math.min(speed, speed * (1 - 0.6 * dt))))
      const gap = want.sub(v)
      const len = gap.length()
      if (len > 1e-5) v.addScaledVector(gap, Math.min(1, (k.accel * m.control * dt) / len))
    } else {
      v.set(damp(v.x, 0, k.brake, dt), damp(v.y, 0, k.brake, dt), damp(v.z, 0, k.brake, dt))
    }
    const y = v.y
    if (y < 0.5 && i.slide) {
      c.drift(0)
      return
    }
    // Skim the ground without landing on it.
    c.collide.move(c.feet, v, dt, c.full(), false, c.walkable, c.report)
    if (c.report.wall) c.touchWall(v)
    c.s.airTime += dt
  },
}
