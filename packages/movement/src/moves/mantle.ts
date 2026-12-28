import { hypot } from '@gf/core'
import { Vector3 } from 'three'
import { SKIN, Touch, UP } from '../collide.ts'
import type { Move, Mover } from '../mover.ts'
import { assist } from '../profile.ts'

const forward = new Vector3()
const probe = new Vector3()
const over = new Vector3()
const corner = new Vector3()
const feet = new Vector3()
const top = new Touch()

/**
 * Getting onto things. Low walls are vaulted at full speed; higher ledges are
 * pulled up onto. Either way the speed from before comes out the other side.
 */
export const mantle: Move = {
  mode: 'mantle',
  from: ['air', 'climb', 'ground', 'slide', 'swim', 'glide', 'grapple', 'dash', 'wallrun'],
  onWall: true,
  start(c) {
    const { m, s, p } = c
    const k = p.mantle
    if (!k.on || !c.can(0.5)) return false
    const touching = s.wallTime <= 0.02
    // With nothing touched yet, a hand can still catch the edge of a floor above the head.
    const overhead = !touching && m.mode === 'air' && m.intent.jumpHeld && m.velocity.y < 5
    if (m.mode === 'climb') forward.copy(m.wallNormal).negate()
    else if (overhead && c.amount > 0.5) forward.copy(c.wish)
    else {
      if (!touching || c.amount < 0.3) return false
      forward.copy(s.wallNormal).negate()
      if (c.wish.dot(forward) < 0.45) return false
    }
    const wants = assist.autoMantle || m.intent.jumpHeld || c.asked('jump')
    if (!wants) return false
    const grounded = m.mode === 'ground' || m.mode === 'slide'
    const speed = overhead ? c.speed : Math.max(hypot(s.wallVelocity.x, s.wallVelocity.z), c.speed)
    // On foot, walking into a crate isn't a wish to be on top of it. Running or jumping at it is.
    if (grounded && speed < 3.5 && !c.asked('jump')) return false
    // Loose crates get pushed, not hopped over, unless asked.
    if (grounded && s.wallLoose && !c.asked('jump')) return false
    const limit = grounded && !c.asked('jump') ? k.vault : k.reach
    if (m.mode === 'climb' && m.modeTime < 0.05) return false
    if (!findLedge(c, forward, limit, overhead ? m.bodyHeight - 0.15 : 0)) return false
    if (!c.pay(k.cost, 'mantle')) return false
    const height = over.y - c.feet.y
    if (c.asked('jump') && grounded) c.answer('jump')
    const vault = height <= k.vault + 0.03 && speed > 4
    // A runner crosses faster than a climber.
    const seconds = (k.base + k.perMeter * Math.max(0, height)) * (vault ? 0.8 : 1)
    if (vault) {
      // Carry straight on over the wall at full speed, as far as there's room.
      const reach = hypot(over.x - c.feet.x, over.z - c.feet.z)
      const extra = speed * seconds - reach
      if (extra > 0) {
        const blocked = c.collide.sweep(over, c.slim(p.body.slide), forward, extra, c.touch)
        const far = blocked ? Math.max(0, c.touch.distance - m.radius * 0.3) : extra
        probe.copy(over).addScaledVector(forward, far)
        if (c.collide.buried(probe.x, probe.y, probe.z) === null) over.copy(probe)
      }
    }
    s.ledge = {
      from: c.feet.clone(),
      to: over.clone(),
      direction: forward.clone(),
      height,
      seconds,
      vault,
      exitSpeed: Math.max(k.exit * m.speedScale, speed),
    }
    s.wallTime = 9
    m.velocity.copy(forward).multiplyScalar(speed)
    c.become('mantle')
    c.emit('mantle', s.ledge.exitSpeed, c.collide.surfaceOf(top.collider))
    return true
  },
  step(c) {
    const { m, s } = c
    const l = s.ledge
    if (!l) {
      c.become('air')
      return
    }
    const t = Math.min(1, m.modeTime / l.seconds)
    let x: number
    let y: number
    let z: number
    if (l.vault) {
      x = l.from.x + (l.to.x - l.from.x) * t
      z = l.from.z + (l.to.z - l.from.z) * t
      y = l.from.y + (l.to.y - l.from.y) * Math.sin(Math.min(1, t / 0.6) * Math.PI * 0.5)
    } else {
      // Rise first, then swing over the edge.
      corner.set(l.from.x, l.to.y + 0.06, l.from.z).addScaledVector(l.direction, 0.1)
      const u = 1 - t
      x = u * u * l.from.x + 2 * u * t * corner.x + t * t * l.to.x
      y = u * u * l.from.y + 2 * u * t * corner.y + t * t * l.to.y
      z = u * u * l.from.z + 2 * u * t * corner.z + t * t * l.to.z
    }
    m.velocity.set((x - c.feet.x) / c.dt, (y - c.feet.y) / c.dt, (z - c.feet.z) / c.dt)
    c.feet.set(x, y, z)
    if (t < 1) return
    m.velocity.copy(l.direction).multiplyScalar(l.exitSpeed)
    if (c.amount > 0.1) {
      // Come out turned toward the stick.
      forward.copy(l.direction).lerp(c.wish, 0.5)
      if (forward.lengthSq() > 0.05) m.velocity.copy(forward.normalize()).multiplyScalar(l.exitSpeed)
    }
    s.ledge = null
    c.refresh()
    s.landing = 0
    if (c.collide.ground(c.feet, m.radius, c.knee, 0.2, c.walkable, c.ground)) {
      c.feet.y = c.ground.y
      m.groundNormal.copy(c.ground.normal)
      m.groundSurface = c.collide.surfaceOf(c.ground.collider)
      m.groundEntity = c.collide.entityOf(c.ground.collider)
      m.grounded = true
      c.service.board(c)
      c.hug()
      if (!c.service.moves.slide.start(c)) c.become('ground')
    } else c.become('air')
  },
  stop(c) {
    c.s.ledge = null
  },
}

/** Look for a ledge ahead between two heights above the feet, with room to stand or crouch on it. Leaves the landing spot in `over`. */
function findLedge(c: Mover, dir: Vector3, limit: number, least: number): boolean {
  const { m, p, collide } = c
  const r = m.radius
  feet.copy(c.feet)
  // The round bottom of the body can hang over the edge of a very low wall. Look from beside it.
  if (c.report.edge) feet.addScaledVector(dir, Math.min(0, probe.subVectors(c.report.wallPoint, feet).dot(dir) - r - SKIN))
  const lowest = Math.max(0.12, least, m.grounded ? c.knee : 0.05)
  // How far away is the face? It was just touched, so not far.
  const near = collide.sweep(feet, c.full(), dir, p.mantle.near, c.touch) ? c.touch.distance : p.mantle.near
  const ball = 0.14
  probe.copy(feet).addScaledVector(dir, near + r + ball + 0.06)
  probe.y = feet.y + limit + ball + 0.05
  if (!collide.dropBall(probe, ball, limit - lowest + 0.05, top) || top.already) return false
  if (top.normal.y < 0.6) return false
  const y = probe.y - top.distance - ball
  const height = y - feet.y
  if (height < lowest || height > limit + 0.02) return false

  // Room to rise, room to stand, and something flat to stand on.
  if (collide.sweep(feet, c.slim(), UP, height + 0.06, c.touch) && collide.sweep(feet, c.slim(p.body.slide), UP, height + 0.06, c.touch)) {
    return false
  }
  over.copy(feet).addScaledVector(dir, near + r * 1.15 + 0.12)
  over.y = y + 0.01
  if (!collide.fits(over, c.full(m.height)) && !collide.fits(over, c.full(p.body.crouch))) return false
  // Something solid under the terrain is no ledge, and neither is one behind a pane or a fence.
  if (collide.buried(over.x, over.y, over.z) !== null) return false
  corner.set(feet.x, over.y + p.body.slide * 0.6, feet.z)
  probe.set(over.x, corner.y, over.z)
  return collide.physics.clear(corner, probe)
}
