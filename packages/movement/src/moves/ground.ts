import { DEG } from '@gf/core'
import { Vector3 } from 'three'
import type { Move, Mover } from '../mover.ts'
import { groundJump } from './jump.ts'

const level = new Vector3()
const change = new Vector3()
const ahead = new Vector3()

/** Running, walking, crouching, and standing. */
export const ground: Move = {
  mode: 'ground',
  from: [],
  start: () => false,
  step(c) {
    if (groundJump(c)) {
      c.service.moves.air.step(c)
      return
    }
    const { m, s, p, dt } = c
    const v = m.velocity
    // Think of velocity as a level direction and a speed; the slope is put back afterward.
    const speed = v.length()
    level.set(v.x, 0, v.z)
    if (level.lengthSq() > 1e-8) level.normalize().multiplyScalar(speed)
    run(c, level, topSpeed(c))
    if (p.run.edge > 0 && s.crouching === false) stayOffEdges(c, level)
    v.copy(level)
    c.hug()
    if (c.walk(p.run.unstick)) s.stride += (c.speed * dt) / strideLength(c.speed, m.height)
  },
}

function topSpeed(c: Mover): number {
  const { m, s, p } = c
  const r = p.run
  let top = s.crouching ? r.crouch : m.intent.sprint ? r.sprint : r.speed
  if (m.intent.face !== null && c.amount > 0.1) {
    // Moving one way while facing another is slower.
    const facing = -Math.sin(m.intent.face) * c.wish.x - Math.cos(m.intent.face) * c.wish.z
    if (facing < 0.5) {
      top = Math.min(top, r.speed)
      top *= facing < -0.5 ? r.back : r.strafe
    }
  }
  const wading = m.waterDepth > 0.1 ? 1 - p.swim.wade * Math.min(1, m.waterDepth / (p.swim.depth * m.height)) : 1
  return top * c.amount * m.speedScale * wading
}

/** Change a level velocity toward the wish. Speed above `top` is kept and fades slowly, so earned momentum lasts. */
export function run(c: Mover, v: Vector3, top: number) {
  const { m, p, dt, wish } = c
  const r = p.run
  const speed = v.length()
  const grip = m.control
  if (c.amount < 0.05 || top < 0.05) {
    v.multiplyScalar(Math.max(0, speed - r.brake * grip * dt) / Math.max(speed, 1e-6))
    return
  }
  if (r.heading > 0 && speed > 0.5) {
    // Creatures with a turning circle steer their momentum around instead of cutting across it.
    const now = Math.atan2(v.x, v.z)
    const want = Math.atan2(wish.x, wish.z)
    let d = want - now
    d = Math.atan2(Math.sin(d), Math.cos(d))
    const step = r.heading * DEG * dt * grip
    const a = now + Math.max(-step, Math.min(step, d))
    const goal = top * Math.max(0.35, Math.cos(Math.min(1.3, Math.abs(d))))
    const next = speed < goal ? Math.min(goal, speed + r.accel * grip * dt) : Math.max(goal, speed - r.brake * grip * dt)
    v.set(Math.sin(a) * next, 0, Math.cos(a) * next)
    return
  }
  const forward = v.dot(wish)
  if (speed > top && forward > speed * 0.3) {
    const next = top + (speed - top) * Math.exp(-r.momentum * dt)
    change.copy(wish).multiplyScalar(speed).sub(v)
    const len = change.length()
    if (len > 1e-6) v.addScaledVector(change, Math.min(1, (r.accel * 0.6 * grip * dt) / len))
    v.setLength(next)
    return
  }
  change.copy(wish).multiplyScalar(top).sub(v)
  const len = change.length()
  const rate = (forward < 0 ? r.accel + r.brake * 0.5 : r.accel) * grip * dt
  if (len > 1e-6) v.addScaledVector(change, Math.min(1, rate / len))
}

/** Refuse to walk off a drop deeper than the profile allows. Keeps townsfolk off cliffs without any planning. */
function stayOffEdges(c: Mover, v: Vector3) {
  const { m, p, feet } = c
  const speed = v.length()
  if (speed < 0.1) return
  const look = m.radius + Math.max(0.15, speed * 0.12)
  const safe = (x: number, z: number) => {
    ahead.set(feet.x + x, feet.y + c.knee + 0.3, feet.z + z)
    return c.collide.surfaceBelow(ahead.x, ahead.y, ahead.z, c.knee + 0.3 + p.run.edge) !== null
  }
  const nx = v.x / speed
  const nz = v.z / speed
  if (safe(nx * look, nz * look)) return
  if (Math.abs(v.x) > 0.05 && safe(Math.sign(v.x) * look, 0)) v.z = 0
  else if (Math.abs(v.z) > 0.05 && safe(0, Math.sign(v.z) * look)) v.x = 0
  else v.set(0, 0, 0)
}

/** Meters per step. People take longer steps, not just more of them, as they speed up. */
export const strideLength = (speed: number, height: number) => (height / 1.75) * Math.min(1.75, 0.55 + speed * 0.135)
