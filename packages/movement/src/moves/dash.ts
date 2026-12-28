import { hypot, yawToDir } from '@gf/core'
import type { Move } from '../mover.ts'
import { airJump, groundJump, turn, wallJump } from './jump.ts'

/**
 * A burst in any direction with a moment of safety. It can interrupt almost
 * anything, points all existing momentum the new way, and can itself be cut
 * short by a jump or a slide without losing the speed.
 */
export const dash: Move = {
  mode: 'dash',
  from: ['ground', 'slide', 'air', 'climb', 'wallrun', 'glide', 'grapple', 'fly', 'swim'],
  start(c) {
    const { m, s, p } = c
    const k = p.dash
    if (!k.on || !c.asked('dodge') || s.dashes < 1 || !c.can(0.2)) return false
    const airborne = !m.grounded
    if (airborne && (s.airDashes <= 0 || k.style === 'roll') && m.mode !== 'swim') return false
    if (!c.pay(k.cost, 'dash')) return false
    c.answer('dodge')
    const d = s.dashDirection
    if (c.amount > 0.1) d.copy(c.wish)
    else {
      // With no direction held: step back when squared up to something, burst forward otherwise.
      yawToDir(m.yaw, d)
      if (m.intent.face !== null) d.negate()
    }
    if (p.fly.on && m.mode === 'fly' && m.intent.move.lengthSq() > 0.01) d.copy(m.intent.move).normalize()
    s.dashExit = Math.max(k.exit * m.speedScale, m.mode === 'climb' ? 0 : m.velocity.length() * 0.98)
    s.dashes--
    if (airborne) s.airDashes--
    s.rolling = k.style === 'roll' || !airborne
    s.jumping = false
    m.invulnerable = Math.max(m.invulnerable, k.safe)
    const grounded = m.grounded
    c.become('dash')
    m.grounded = grounded
    c.emit(s.rolling ? 'dodge' : 'dash', k.speed)
    return true
  },
  step(c) {
    const { m, s, p } = c
    const k = p.dash
    const d = s.dashDirection
    const v = m.velocity
    const grounded = m.grounded

    if (m.modeTime > 0.05 && c.asked('jump')) {
      // Dash jump: leave with whichever speed was higher.
      v.set(d.x * s.dashExit, 0, d.z * s.dashExit)
      if (grounded ? groundJump(c) : wallJump(c) || airJump(c)) {
        turn(c, 0.4)
        if (m.mode === 'dash') c.become('air')
        m.grounded = false
        return
      }
    }

    // Full speed for most of it, then ease down to the exit speed so it doesn't end with a jolt.
    const t = m.modeTime / k.seconds
    const speed = t < 0.65 ? k.speed : k.speed + (s.dashExit - k.speed) * ((t - 0.65) / 0.35) ** 2
    v.copy(d).multiplyScalar(speed * m.speedScale)
    if (grounded) {
      c.hug()
      // `walk` may leave the ground at an edge. The dash carries on through the air.
      if (!c.walk(99)) {
        c.become('dash')
        m.velocity.copy(d).multiplyScalar(speed)
      }
      m.grounded = m.mode === 'dash' && c.ground.found
    } else if (c.drift(0)) return

    if (c.report.wall && c.speed < speed * 0.35) return finish()
    if (m.modeTime >= k.seconds) finish()

    function finish() {
      const level = hypot(d.x, d.z)
      const left = Math.min(s.dashExit, Math.max(c.speed, 0.01))
      if (level > 0.01 && !c.report.wall) v.set((d.x / level) * s.dashExit, d.y * s.dashExit, (d.z / level) * s.dashExit)
      else v.setLength(left)
      s.landing = 0
      if (!m.grounded) c.become(m.intent.fly && p.fly.on ? 'fly' : 'air')
      else {
        c.hug()
        if (!c.service.moves.slide.start(c)) c.become('ground')
      }
    }
  },
}
