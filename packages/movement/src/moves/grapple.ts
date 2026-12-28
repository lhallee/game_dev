import { DEG, hypot } from '@gf/core'
import { Vector3 } from 'three'
import type { Move, Mover } from '../mover.ts'
import { jumpGravity } from './jump.ts'

const chest = new Vector3()
const line = new Vector3()

/** A line shot at whatever is in view. It reels in, and it swings: look away from the anchor and momentum carries you around it. */
export const grapple: Move = {
  mode: 'grapple',
  from: ['ground', 'slide', 'air', 'climb', 'wallrun', 'glide', 'fly', 'swim', 'dash'],
  start(c) {
    const { m, s, p } = c
    const k = p.grapple
    if (!k.on || !c.asked('grapple') || s.grappleCooldown > 0 || !c.can(0.5)) return false
    chestOf(c)
    const hit = c.service.findAnchor(c.entity, chest, m.intent.look, k.range, k.assist * DEG)
    if (!hit) {
      c.answer('grapple')
      return false
    }
    if (!c.pay(k.cost, 'grapple')) return false
    c.answer('grapple')
    m.anchor = hit.clone()
    s.ropeLength = chest.distanceTo(hit)
    s.jumping = false
    if (m.grounded) {
      c.leaveGround()
      // A small hop, so the first pull doesn't drag along the floor.
      m.velocity.y = Math.max(m.velocity.y, 3.2)
    }
    c.become('grapple')
    c.emit('grapple', s.ropeLength)
    return true
  },
  step(c) {
    const { m, s, p, dt } = c
    const k = p.grapple
    const v = m.velocity
    const anchor = m.anchor as Vector3
    s.airTime += dt
    chestOf(c)
    line.copy(anchor).sub(chest)
    const distance = line.length()
    line.divideScalar(Math.max(distance, 1e-3))
    const closing = v.dot(line)

    if (c.asked('jump')) {
      c.answer('jump')
      v.y = Math.max(v.y, 0) * 0.6 + k.release
      return leave(true)
    }
    if (c.asked('grapple')) {
      c.answer('grapple')
      return leave(false)
    }
    // Going by the anchor lets go, which slings the body onward. Steering around it holds on for a swing.
    const level = hypot(line.x, line.z)
    const leaving = v.x * line.x + v.z * line.z < 0
    const swinging = c.amount > 0.1 && level > 0.2 && Math.abs(c.wish.dot(line)) < 0.6 * level
    const past = m.modeTime > 0.3 && ((leaving && !swinging) || line.y < -0.35)
    if (distance < 1.9 || m.modeTime > k.seconds || past || m.intent.slide) return leave(false)

    // The line can speed a slow body up to its top speed, and only redirect a faster one.
    const limit = Math.max(k.maxSpeed, v.length())
    if (closing < k.maxSpeed) v.addScaledVector(line, Math.min(k.pull * dt, k.maxSpeed - closing))
    // Steering swings around the anchor instead of fighting the line.
    if (c.amount > 0.05) {
      const across = c.wish.dot(line)
      v.x += (c.wish.x - line.x * across) * k.swing * dt
      v.y += -line.y * across * k.swing * dt
      v.z += (c.wish.z - line.z * across) * k.swing * dt
    }
    if (v.length() > limit) v.setLength(limit)
    s.ropeLength = Math.min(s.ropeLength, distance)
    if (distance >= s.ropeLength - 0.01) {
      const out = -v.dot(line)
      if (out > 0) v.addScaledVector(line, out)
    }
    if (c.drift(jumpGravity(c) * k.gravity)) return
    // Pressed against something with nowhere to go.
    if (c.report.wall && v.length() < 1.5 && m.modeTime > 0.25) leave(false)

    function leave(jumped: boolean) {
      c.become('air')
      if (jumped) c.emit('jump', v.length())
    }
  },
  stop(c) {
    c.m.anchor = null
    c.s.grappleCooldown = c.p.grapple.cooldown
    c.refresh()
    c.s.airTime = 1
    c.emit('release', c.m.velocity.length())
  },
}

function chestOf(c: Mover) {
  chest.copy(c.feet)
  chest.y += c.m.bodyHeight * 0.7
}
