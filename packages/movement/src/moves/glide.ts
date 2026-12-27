import { clamp, DEG, lerp } from '@gf/core'
import { Vector3 } from 'three'
import type { Move } from '../mover.ts'
import { wallJump } from './jump.ts'

const air = new Vector3()
const rel = new Vector3()

/** How eagerly the path bends toward the aim, per second. */
const TURN = 4.5
/** How quickly moving air takes the wing with it, in m/s². */
const CARRY = 22

/**
 * A wing that trades height for speed and back. Look down to dive and gather
 * speed, look up to spend it on height. It obeys one rule, that turning the
 * path takes lift and lift takes speed, so swoops, stalls, and flares all
 * happen by themselves. Wind and updrafts carry it.
 */
export const glide: Move = {
  mode: 'glide',
  from: ['air', 'grapple', 'dash', 'wallrun', 'climb'],
  start(c) {
    const { m, s, p } = c
    if (!p.glide.on || !m.intent.glide || !c.can(0.5) || m.velocity.y > 2.5) return false
    if (m.mode === 'air' && s.airTime < 0.12) return false
    if (!c.pay(p.glide.cost, 'glide')) return false
    s.jumping = false
    s.air.set(0, 0, 0)
    c.become('glide')
    c.emit('glide', m.velocity.length())
    return true
  },
  step(c) {
    const { m, s, p, dt } = c
    const k = p.glide
    const v = m.velocity
    s.airTime += dt
    if (!m.intent.glide || !c.can(0.3)) {
      c.become('air')
      return
    }
    if (wallJump(c)) return

    // Moving air carries the whole wing along, a little more each moment. Flying into an updraft
    // then lifts it, instead of hitting it like a wall and tossing it out the side.
    rel.copy(v).sub(s.air)
    c.service
      .airAt(c.feet, air)
      .sub(s.air)
      .clampLength(0, CARRY * dt)
    s.air.add(air)
    let speed = rel.length()

    // Where to fly: along the look direction, no steeper than the wing can hold at this speed.
    const look = m.intent.look
    const pitch = Math.asin(clamp(look.y, -1, 1)) / DEG
    const climb = lerp(-9, 62, clamp((speed - k.stall) / 12, 0, 1))
    const path = Math.min(climb, pitch > -12 ? k.trim + Math.max(0, pitch - 4) * 1.35 : k.trim + (pitch + 12) * 1.15)
    let hx = look.x
    let hz = look.z
    const side = c.amount > 0.1 ? c.wish.x * -look.z + c.wish.z * look.x : 0
    if (c.amount > 0.1) {
      // The stick banks, on top of where the camera points.
      hx += -look.z * side * 0.9
      hz += look.x * side * 0.9
    }
    const h = Math.hypot(hx, hz) || 1
    hx /= h
    hz /= h

    // Steer the slope of the path and its heading separately. The shortest way to turn a sinking wing
    // around leads through the ground.
    speed = Math.max(0.1, rel.length())
    const rise = rel.y / speed
    const level = Math.sqrt(Math.max(0, 1 - rise * rise))
    const fx = level > 0.05 ? rel.x / speed / level : hx
    const fz = level > 0.05 ? rel.z / speed / level : hz
    const across = fx * hz - fz * hx
    const turn = speed * level * TURN * (fx * hx + fz * hz > 0 ? across : across < 0 ? -1 : 1)
    const bend = speed * TURN * Math.sin(clamp(path * DEG - Math.asin(clamp(rise, -1, 1)), -Math.PI / 2, Math.PI / 2))

    // Lift pushes only across the path, and only as hard as the speed allows. Holding the wing up comes
    // first, and what's left makes the turn. Otherwise a tight circle becomes a dive.
    const most = Math.min(k.pull, (k.gravity * speed * speed) / (k.stall * k.stall))
    const spare = Math.min(Math.abs(turn), most * 0.53)
    const cap = Math.sqrt(most * most - spare * spare)
    const up = clamp(Math.min(k.gravity * level, cap) + bend, -cap, cap)
    const room = Math.sqrt(Math.max(0, most * most - up * up))
    const out = clamp(turn, -room, room)
    const used = Math.hypot(up, out)
    rel.x += (-fx * rise * up - fz * out) * dt
    rel.y += (level * up - k.gravity) * dt
    rel.z += (-fz * rise * up + fx * out) * dt

    // Air resistance grows with speed. Lift costs extra, most of all when slow.
    const drag = k.drag * speed * speed + k.induced * (used / Math.max(speed, 4)) ** 2
    rel.setLength(clamp(rel.length() - drag * dt, 0.1, k.maxSpeed))
    v.copy(rel).add(s.air)
    if (c.drift(0)) return
    if (c.report.wall && Math.hypot(v.x, v.z) < 2) c.become('air')
  },
}
