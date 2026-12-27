import { type Entity, lerp, Transform } from '@gf/core'
import { Body, Layer, type Shape } from '@gf/physics'
import { Vector3 } from 'three'
import type { Combat } from './combat.ts'
import { type AttackRun, Fighter, Reaction } from './state.ts'
import {
  type ArcVolume,
  bladeAt,
  burstGap,
  type Contact,
  type HitBody,
  type Stance,
  sweep,
  type ThrustVolume,
  type Volume,
} from './swings.ts'
import { Combatant, type HitSpec } from './types.ts'
import { bodyOf, facingOf, flat, middle } from './util.ts'

const EPS = 1e-6
/** What stops a weapon. Loose objects don't: they get hit too. */
const WALLS = Layer.terrain | Layer.static

interface Blow {
  attacker: Entity
  run: AttackRun
  part: number
  target: Entity
  contact: Contact
  spec: HitSpec
  from: Vector3
  /** It only met the place the target had just dodged away from. */
  image: boolean
}

const pivot = new Vector3()
const reachDir = new Vector3()
const blade = { base: new Vector3(), tip: new Vector3() }

/**
 * Find every body touched by every weapon this step, then land all the blows.
 * Doing it in two passes means two fighters who connect on the same frame both
 * get hit, whichever of them happens to come first in the list.
 */
export function landBlows(combat: Combat) {
  const { world } = combat.game
  const blows: Blow[] = []
  world.each([Fighter, Transform], (e, f, t) => {
    const run = f.attack
    if (!run?.live || run.phase !== 'active' || world.get(e, Reaction)?.still) return
    const { move } = run
    const from = Math.max(run.frame, move.windup)
    const to = Math.min(run.frame + (run.paused ? 1 : f.tempo), move.windup + move.active)
    if (to - from < EPS) return
    const now: Stance = { at: t.position, yaw: facingOf(combat.game, e) }
    move.volumes.forEach((shape, part) => {
      const a = move.windup + (shape.frames?.[0] ?? 0)
      const b = move.windup + (shape.frames?.[1] ?? move.active)
      const lo = Math.max(from, a)
      const hi = Math.min(to, b)
      if (hi - lo < EPS) return
      const v = stretched(shape, run)
      const u0 = (lo - a) / (b - a)
      const u1 = (hi - a) / (b - a)
      if (v.kind === 'shot') {
        if (run.fired.has(part)) return
        run.fired.add(part)
        combat.projectiles.volley(e, run, v, specOf(run, v))
        return
      }
      reach(combat, e, run, part, v, u0, u1, now, blows)
      if (v.kind !== 'burst') strikeThings(combat, e, run, v, u0, u1, now)
    })
  })
  for (const b of blows) {
    if (b.run.connected === 'parried') continue
    const c = world.get(b.target, Combatant)
    if (!c) continue
    const direction = heading(b, world.get(b.target, Transform)?.position)
    if (b.image) {
      if (world.get(b.target, Reaction)?.perfect) continue
      combat._nearMiss(b.target, b.attacker, b.spec, b.contact.at, direction)
      beaten(b)
      continue
    }
    const hit = combat.strike(b.target, b.spec, { attacker: b.attacker, at: b.contact.at, direction })
    if (!hit) continue
    b.run.struck[b.part].add(b.target)
    if (hit.result === 'dodged' && world.get(b.target, Reaction)?.perfect) beaten(b)
    if (hit.result === 'hit' || hit.result === 'killed') b.run.connected = 'hit'
    else if (hit.result === 'blocked' && b.run.connected === 'none') b.run.connected = 'blocked'
  }
}

/** Whoever dodges a blow at the last instant is done with that attack, however many more parts it has. */
const beaten = (b: Blow) => {
  for (const s of b.run.struck) s.add(b.target)
}

function reach(
  combat: Combat,
  e: Entity,
  run: AttackRun,
  part: number,
  v: Exclude<Volume, { kind: 'shot' }>,
  u0: number,
  u1: number,
  now: Stance,
  out: Blow[],
) {
  const { world } = combat.game
  const physics = combat.game.service('physics')
  let spec: HitSpec | null = null
  const found: Blow[] = []
  world.each([Combatant, Transform], (o, c) => {
    if (o === e || c.dead || c.protected || run.struck[part].has(o) || !combat.canHurt(e, o)) return
    const body = bodyOf(combat.game, o)
    if (!body) return
    let target = c.team === 'object' ? easy(body) : body
    const touch = (b: HitBody) => (v.kind === 'burst' ? blast(v, u1, now, b) : sweep(v, u0, u1, run.last, now, b))
    let contact = touch(target)
    const ghost = contact ? null : world.get(o, Reaction)?.image
    if (ghost && (v.hit?.dodgeable ?? run.move.hit.dodgeable)) contact = touch((target = ghost.body))
    if (!contact) return
    const image = target === ghost?.body
    contact.at.y = Math.min(contact.at.y, target.at.y + target.height)
    // A wall between the attacker's shoulder and the target stops the weapon.
    pivot.set(now.at.x, now.at.y + Math.max(0.5, v.height), now.at.z)
    if (
      !physics.clear(pivot, contact.at, { layers: WALLS, ignore: o }) &&
      !physics.clear(pivot, middle(target.at, target.height), { layers: WALLS, ignore: o })
    )
      return
    spec ??= specOf(run, v)
    let scaled = spec
    if (v.kind === 'burst' && v.falloff > 0) scaled = fade(spec, 1 - v.falloff * contact.u)
    else if (v.tip && contact.along > 0.67)
      scaled = { ...spec, damage: spec.damage * v.tip, poise: spec.poise * Math.sqrt(v.tip), tags: [...spec.tags, 'tip'] }
    found.push({ attacker: e, run, part, target: o, contact, spec: scaled, from: now.at.clone(), image })
  })
  found.sort((a, b) => a.contact.u - b.contact.u || a.target - b.target)
  out.push(...found)
}

/** Things are easier to hit than they look, so a level swing doesn't pass over the crate in front of you. */
const easy = (b: HitBody): HitBody => (b.height < 1.3 ? { ...b, height: 1.3 } : b)

/** Shockwaves spread over their frames. The contact's `u` is how far out the body was, for falloff. */
function blast(v: Extract<Volume, { kind: 'burst' }>, u: number, now: Stance, body: HitBody): Contact | null {
  const center = new Vector3(-Math.sin(now.yaw), 0, -Math.cos(now.yaw)).multiplyScalar(v.forward).add(now.at)
  const gap = burstGap(center, v.radius * lerp(0.5, 1, u), 1.6, body)
  if (gap === null) return null
  const out = flat({ x: body.at.x - center.x, z: body.at.z - center.z }) ?? new Vector3(0, 0, 1)
  const at = new Vector3(body.at.x, Math.max(body.at.y, now.at.y) + 0.35, body.at.z).addScaledVector(out, -body.radius)
  return { at, travel: out, u: gap / v.radius, along: 0 }
}

/** Mostly away from the attacker, bent toward the way the blade was moving. */
function heading(b: Blow, target: Vector3 | undefined): Vector3 {
  const away = (target && flat({ x: target.x - b.from.x, z: target.z - b.from.z })) ?? flat(b.contact.travel) ?? new Vector3(0, 0, 1)
  const side = flat(b.contact.travel)
  if (side) away.addScaledVector(side, 0.35)
  away.y = b.contact.travel.y * 0.35
  return away.normalize()
}

/** A move's hit with everything that has built up behind it: charge, a counter, a long fall. */
export function specOf(run: AttackRun, v: Volume): HitSpec {
  const base = v.hit ? { ...run.move.hit, ...v.hit } : run.move.hit
  const level = run.move.charge?.levels[run.level]
  const damage = run.power * (level?.damage ?? 1)
  const poise = run.power * (level?.poise ?? 1)
  if (damage === 1 && poise === 1 && !level) return base
  return {
    ...base,
    damage: base.damage * damage,
    poise: base.poise * poise,
    knockback: base.knockback * (level?.knockback ?? Math.sqrt(run.power)),
    hitStop: base.hitStop * Math.min(1.6, Math.sqrt(damage)),
    shake: Math.min(1, base.shake * Math.sqrt(damage)),
  }
}

const fade = (s: HitSpec, k: number): HitSpec => ({
  ...s,
  damage: s.damage * k,
  poise: s.poise * k,
  knockback: s.knockback * k,
  launch: s.launch * k,
})

function stretched(v: Volume, run: AttackRun): Volume {
  const k = run.move.charge?.levels[run.level]?.reach
  if (!k || k === 1) return v
  if (v.kind === 'arc' || v.kind === 'thrust') return { ...v, reach: v.reach * k }
  return v.kind === 'burst' ? { ...v, radius: v.radius * k } : v
}

/** Loose objects get knocked about, and a blade that meets a wall rings off it. */
function strikeThings(combat: Combat, e: Entity, run: AttackRun, v: ArcVolume | ThrustVolume, u0: number, u1: number, now: Stance) {
  const { game } = combat
  const { world, events } = game
  const physics = game.service('physics')
  const { hit } = run.move
  const span = v.reach + v.forward
  pivot.set(now.at.x - Math.sin(now.yaw) * span * 0.5, now.at.y + v.height * 0.8, now.at.z - Math.cos(now.yaw) * span * 0.5)
  for (const o of physics.overlapSphere(pivot, span * 0.75, { layers: Layer.dynamic, ignore: e })) {
    const b = world.get(o, Body)
    const t = world.get(o, Transform)
    if (!b || !t || run.props.has(o) || world.has(o, Combatant)) continue
    const size = extent(b.shape)
    const body = { at: new Vector3(t.position.x, t.position.y - size.half, t.position.z), radius: size.radius, height: size.half * 2 }
    const contact = sweep(v, u0, u1, run.last, now, easy(body))
    if (!contact) continue
    contact.at.y = Math.min(contact.at.y, body.at.y + body.height)
    run.props.add(o)
    const push = heading({ attacker: e, run, part: 0, target: o, contact, spec: hit, from: now.at, image: false }, t.position)
    const mass = b.rigid?.mass() ?? 10
    // Kinder to heavy things than real life, or a crate would hardly notice a hammer.
    const speed = Math.min(9, (30 + hit.poise * 5) / Math.max(3, mass ** 0.6))
    push.multiplyScalar(speed)
    push.y += speed * 0.3
    physics.push(o, push)
    events.emit('world:impact', {
      at: contact.at,
      radius: 0.4,
      power: 4 + hit.poise * 0.3,
      element: hit.element,
      direction: contact.travel,
      source: e,
    })
  }
  if (run.clanged) return
  bladeAt(v, u1, now.at, now.yaw, blade)
  pivot.set(now.at.x, now.at.y + v.height, now.at.z)
  reachDir.subVectors(blade.tip, pivot)
  const length = reachDir.length()
  if (length < 0.1) return
  const wall = physics.raycast(pivot, reachDir.divideScalar(length), length, { layers: WALLS, ignore: e })
  if (!wall) return
  run.clanged = true
  events.emit('combat:clang', { entity: e, at: wall.point, normal: wall.normal, surface: wall.surface })
  events.emit('world:impact', {
    at: wall.point,
    radius: 0.35,
    power: 3 + hit.poise * 0.35,
    element: hit.element,
    direction: reachDir.clone(),
    source: e,
  })
}

function extent(s: Shape): { radius: number; half: number } {
  switch (s.kind) {
    case 'box':
      return { radius: Math.hypot(s.half[0], s.half[2]) * 0.85, half: s.half[1] }
    case 'sphere':
      return { radius: s.radius, half: s.radius }
    case 'capsule':
      return { radius: s.radius, half: s.halfHeight + s.radius }
    case 'cylinder':
      return { radius: s.radius, half: s.halfHeight }
    case 'hull': {
      let r = 0
      for (let i = 0; i < s.points.length; i += 3) r = Math.max(r, Math.hypot(s.points[i], s.points[i + 1], s.points[i + 2]))
      return { radius: r * 0.8, half: r * 0.8 }
    }
    default:
      return { radius: 0.5, half: 0.5 }
  }
}
