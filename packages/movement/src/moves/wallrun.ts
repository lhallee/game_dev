import { approach } from '@gf/core'
import { Vector3 } from 'three'
import type { Move } from '../mover.ts'
import { wallJump } from './jump.ts'

const inward = new Vector3()
const ahead = new Vector3()

/** Running along a wall met at a glancing angle. */
export const wallrun: Move = {
  mode: 'wallrun',
  from: ['air', 'glide', 'grapple'],
  onWall: true,
  start(c) {
    const { m, s, p } = c
    const k = p.wallrun
    if (!k.on || s.wallTime > 0.06 || s.wallLoose || !c.can(0.6) || m.intent.slide) return false
    const n = s.wallNormal
    if (n.dot(s.lastWall) > 0.9 || m.velocity.y < -11) return false
    const w = s.wallVelocity
    const speed = Math.hypot(w.x, w.z)
    if (speed < k.enter) return false
    const into = -(w.x * n.x + w.z * n.z) / speed
    if (into > 0.82) return false
    ahead.set(w.x + n.x * into * speed, 0, w.z + n.z * into * speed).normalize()
    if (c.amount < 0.3 || c.wish.dot(ahead) < 0.35) return false
    if (!c.pay(k.cost, 'wallrun')) return false
    // Meeting the wall at an angle shouldn't cost speed.
    const keep = Math.max(k.speed * 0.85, speed * (1 - into * into * 0.35))
    m.velocity.set(ahead.x * keep, Math.max(-0.5, Math.min(3.6, m.velocity.y * 0.6)), ahead.z * keep)
    m.wallNormal.copy(n)
    s.wallSide = ahead.x * n.z - ahead.z * n.x < 0 ? 1 : -1
    s.jumping = false
    s.airJumps = p.jump.airJumps
    s.airDashes = p.dash.air
    c.become('wallrun')
    c.emit('wallrun', keep, s.wallSurface)
    return true
  },
  step(c) {
    const { m, s, p, dt } = c
    const k = p.wallrun
    const n = m.wallNormal
    const v = m.velocity
    s.wallTime = 0
    s.wallNormal.copy(n)
    s.wallVelocity.copy(v)
    if (c.asked('jump')) {
      s.lastWall.set(0, 0, 0)
      if (wallJump(c)) return
    }

    ahead.set(v.x, 0, v.z)
    let speed = ahead.length()
    if (speed > 0.01) ahead.divideScalar(speed)
    const willing = c.amount > 0.2 && c.wish.dot(ahead) > -0.1 && c.wish.dot(n) < 0.75
    if (!willing || m.modeTime > k.seconds || speed < k.enter * 0.6 || m.intent.slide) return leave()

    // Only what was brought along fades, and slowly.
    const usual = k.speed * m.speedScale
    speed = speed < usual ? approach(speed, usual, 14 * dt) : usual + (speed - usual) * Math.exp(-0.35 * dt)
    const tire = m.modeTime / k.seconds
    v.y -= p.jump.gravity * k.gravity * tire * dt + Math.max(0, v.y) * 1.5 * dt
    v.set(ahead.x * speed, v.y, ahead.z * speed)

    const hull = c.full()
    const front = c.collide.move(c.feet, v, dt, hull, false, c.walkable, c.report)
    s.stride += (speed * dt) / 1.5
    if (front.wall && Math.hypot(v.x, v.z) < speed * 0.5) return leave()
    if (v.y < 0 && c.collide.ground(c.feet, m.radius, c.knee, 0.03, c.walkable, c.ground)) {
      c.land(v)
      return
    }
    inward.copy(n).negate()
    if (c.collide.sweep(c.feet, hull, inward, 0.45, c.touch)) {
      c.feet.addScaledVector(inward, c.touch.distance)
      const face = c.touch.normal
      if (Math.abs(face.y) < 0.4) {
        n.set(face.x, 0, face.z).normalize()
        // Follow curved walls at full speed.
        const y = v.y
        const into = v.dot(n)
        v.addScaledVector(n, -into).setY(0)
        if (v.lengthSq() > 0.01) v.setLength(speed)
        v.y = y
      }
    } else leave()

    function leave() {
      c.become('air')
    }
  },
  stop(c) {
    c.s.lastWall.copy(c.m.wallNormal)
    c.s.redirect = c.p.air.redirect
    c.s.climbLeft = c.p.climb.seconds
  },
}
