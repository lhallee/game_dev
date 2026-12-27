import { Vector3 } from 'three'
import type { Move, Mover } from '../mover.ts'
import { wallJump } from './jump.ts'

const inward = new Vector3()
const side = new Vector3()

/** Surfaces made to be climbed, at any pace and for as long as you like. */
const CLIMBABLE = new Set(['ladder', 'vine', 'net', 'rope'])

/** Running straight up a wall for a moment, or climbing a ladder or vines. */
export const climb: Move = {
  mode: 'climb',
  from: ['air', 'ground', 'wallrun', 'swim', 'glide'],
  onWall: true,
  start(c) {
    const { m, s, p } = c
    const k = p.climb
    if (!k.on || s.wallTime > 0.06 || s.wallLoose || !c.can(0.6)) return false
    const n = s.wallNormal
    if (c.wish.dot(n) > -0.6 || c.amount < 0.3) return false
    const ladder = CLIMBABLE.has(s.wallSurface)
    if (ladder) {
      if (m.mode === 'air' && m.modeTime < 0.15 && s.ladder) return false
    } else {
      // Walls need a jump first, some strength left, and a wall that isn't the one just used.
      if (m.mode === 'ground' || k.speed <= 0 || s.climbLeft <= 0.05 || n.dot(s.lastWall) > 0.9) return false
      if (m.velocity.y < -14 || c.speed + 0.001 < 0) return false
      if (!c.pay(k.cost, 'climb')) return false
    }
    const arriving = Math.max(0, -(s.wallVelocity.x * n.x + s.wallVelocity.z * n.z))
    s.ladder = ladder
    s.climbSpeed = Math.min(k.fast, Math.max(k.speed, arriving * 0.55 + Math.max(0, m.velocity.y) * 0.45))
    if (m.grounded) c.leaveGround()
    s.jumping = false
    m.wallNormal.copy(n)
    m.velocity.set(0, 0, 0)
    c.become('climb')
    c.emit('climb', s.climbSpeed, s.wallSurface)
    return true
  },
  step(c) {
    const { m, s, p, dt, wish } = c
    const k = p.climb
    const n = m.wallNormal
    const v = m.velocity

    s.wallTime = 0
    s.wallNormal.copy(n)
    if (c.asked('jump')) {
      s.lastWall.set(0, 0, 0)
      // Jumping right after reaching the wall gives back the speed of arrival. Later, only that of the climb is left.
      if (m.modeTime > p.bounce.window) s.wallVelocity.copy(n).multiplyScalar(-s.climbSpeed)
      if (wallJump(c)) return
    }

    const push = -wish.dot(n) * c.amount
    if (push < (s.ladder ? -0.4 : 0.2) || m.intent.slide) return drop(c, 1.5)

    side.set(-n.z, 0, n.x)
    const lateral = wish.dot(side) * c.amount
    if (s.ladder) {
      // Look down while pushing forward to climb down.
      const up = m.intent.look.y < -0.55 ? -push : push
      const speed = k.ladder * (m.intent.sprint ? 1.6 : 1)
      v.set(side.x * lateral * speed * 0.6, up * speed, side.z * lateral * speed * 0.6)
    } else {
      s.climbLeft -= dt
      const left = Math.max(0, s.climbLeft / k.seconds)
      // Fast at first and slowing to a stop as strength runs out.
      const pace = 1 - (1 - left) ** 2
      v.set(side.x * lateral * 2.6, s.climbSpeed * pace, side.z * lateral * 2.6)
      if (s.climbLeft <= 0) return drop(c, 1)
    }

    const hull = c.full()
    c.collide.move(c.feet, v, dt, hull, false, c.walkable, c.report)
    s.stride += (Math.abs(v.y) * dt) / 0.75
    // Going down a ladder ends at the ground.
    if (v.y < 0 && c.collide.ground(c.feet, m.radius, c.knee, 0.03, c.walkable, c.ground)) {
      c.land(v)
      return
    }
    // Hold on to the wall, following curves and corners.
    inward.copy(n).negate()
    if (c.collide.sweep(c.feet, hull, inward, 0.35, c.touch)) {
      c.feet.addScaledVector(inward, c.touch.distance)
      const face = c.touch.normal
      if (Math.abs(face.y) < 0.6) n.set(face.x, 0, face.z).normalize()
      s.wallSurface = c.collide.surfaceOf(c.touch.collider)
      if (s.ladder && !CLIMBABLE.has(s.wallSurface)) s.ladder = false
    } else {
      // Past the top. Carry over the edge.
      v.addScaledVector(inward, 3.5)
      v.y = Math.max(v.y, 3)
      finish(c)
      c.become('air')
    }
  },
  stop: (c) => finish(c),
}

function finish(c: Mover) {
  c.s.lastWall.copy(c.m.wallNormal)
}

function drop(c: Mover, push: number) {
  c.m.velocity.copy(c.m.wallNormal).multiplyScalar(push)
  c.become('air')
  c.s.wallTime = 9
}
