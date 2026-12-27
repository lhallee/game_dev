import { hitSpec } from '@gf/combat'
import { angleDelta, approachAngle, clamp, DEG, type Entity, yawOf, yawToDir } from '@gf/core'
import { launch } from '@gf/movement'
import { Layer } from '@gf/physics'
import { Vector3 } from 'three'
import type { Mind } from '../brain/mind.ts'
import type { Script } from '../brain/script.ts'
import { heightOf, radiusOf } from '../crowd.ts'
import { area, reachOf } from './area.ts'
import type { AttackDef, Spot, Step, StrikeDef } from './def.ts'
import type { Strike } from './strikes.ts'

type Of<K extends string> = Extract<Step, { do: K }>
const SOLID = Layer.terrain | Layer.static
const NARROW = [0]
const WIDE = [0, 0.65, -0.65]
const v = new Vector3()
const w = new Vector3()

/** Carry out a whole attack: its steps, whatever follows, and the pause that leaves it open. */
export function* perform(me: Mind, attack: AttackDef): Script {
  const { events } = me.game
  let a: AttackDef | null = attack
  let connected = false
  while (a) {
    const now: AttackDef = a
    let finished = false
    me.attacking = now
    me.connected = false
    me.armor = now.armor ?? 0
    me._used(now)
    events.emit('ai:attack', { entity: me.entity, attack: now.id, target: me.prey })
    try {
      for (const s of now.steps) {
        const worked = yield* performStep(me, s, now)
        // A swing that never started leaves nothing to follow through on.
        if (worked === false && typeof s !== 'function' && s.do === 'move' && !me.connected) break
      }
      finished = true
      connected ||= me.connected
    } finally {
      me.attacking = null
      me.legs.brave = false
      me.ai._dropStrikes(me)
      events.emit('ai:attackEnd', { entity: me.entity, attack: now.id, finished })
      // A chain keeps its turn. Ending or being interrupted gives it back.
      if (!finished) me.ai.release(me)
    }
    a = follow(me, now)
    if (!a) {
      me.ai.release(me)
      const rest = (now.rest ?? 0) / me.haste
      if (rest > 0) {
        me.legs.stand()
        me.note('resting', true, rest)
        yield rest
      }
    }
  }
  return connected
}

function follow(me: Mind, a: AttackDef): AttackDef | null {
  if (!me.target) return null
  for (const t of a.next ?? []) {
    if (t.on === 'hit' && !me.connected) continue
    if (t.on === 'miss' && me.connected) continue
    const next = me.attacks.find((x) => x.id === t.attack)
    if (!next || !me.rng.chance(t.chance ?? 1)) continue
    if (me.gap(me.target) > next.range[1] + 1.5) continue
    return next
  }
  return null
}

/** Carry out one step. Returns false if it couldn't be done. */
export function* performStep(me: Mind, s: Step, a: AttackDef | null): Script {
  if (typeof s === 'function') return yield* s(me)
  switch (s.do) {
    case 'move':
      return yield* swing(me, s.move)
    case 'cast':
      return yield* cast(me, s)
    case 'strike':
      return yield* strike(me, s, a)
    case 'barrage':
      return yield* barrage(me, s, a)
    case 'shoot':
      return yield* shoot(me, s)
    case 'leap':
      return yield* leap(me, s, a)
    case 'rush':
      return yield* rush(me, s, a)
    case 'hop':
      return yield* hop(me, s)
    case 'blink':
      return yield* blink(me, s)
    case 'summon':
      return yield* summon(me, s)
    case 'grab':
      return yield* grab(me, s, a)
    case 'wait':
      me.legs.stand()
      yield s.seconds / me.haste
      return true
    case 'face':
      if (me.prey !== null) yield* me.face(me.prey, s.seconds / me.haste)
      return true
    case 'pose':
      me.legs.stand()
      me.pose(s.anim, s.seconds / me.haste)
      yield s.seconds / me.haste
      return true
    case 'say':
      me.say(s.line, me.prey)
      return true
  }
}

/** Stand still facing the target. */
function brace(me: Mind) {
  me.legs.stand()
  if (me.prey !== null) me.legs.lookAt(me.prey)
}
/** Stop turning: whatever comes next goes where it's pointing now. */
function commit(me: Mind, yaw = me.motor.yaw) {
  yawToDir(yaw, v)
  me.legs.lookAt(w.copy(me.at).addScaledVector(v, 20))
}

function* swing(me: Mind, move: string): Script {
  const { combat } = me.ai
  if (!combat) return false
  brace(me)
  // The end of the last swing may still be playing out.
  const patience = me.now + 0.6
  while (!combat.attack(me.entity, move, me.prey)) {
    if (me.now > patience) return false
    yield
  }
  me.note('swung', move)
  yield
  const end = me.now + 8
  while (!combat.canAct(me.entity) && me.now < end) yield
  return me.connected
}

function* cast(me: Mind, s: Of<'cast'>): Script {
  const { magic } = me.ai
  if (!magic) return false
  brace(me)
  const aim = () => {
    const p = me.target
    if (s.on === 'direction') return { direction: me.front() }
    if (s.on === 'target') return p ? { target: p.entity, point: p.at.clone() } : { direction: me.front() }
    return { point: placeOf(me, s.on) }
  }
  if (!magic.canCast(me.entity, s.spell) || !magic.cast(me.entity, s.spell, aim())) return false
  yield
  const until = me.now + s.hold / me.haste
  const end = me.now + 12
  let released = false
  while (me.now < end && me.ai.casting(me.entity) === s.spell) {
    if (!released) {
      magic.aim(me.entity, aim())
      if (me.now >= until) {
        magic.release(me.entity)
        released = true
      }
    }
    yield
  }
  return true
}

const placeOf = (me: Mind, on: Spot): Vector3 => {
  if (on === 'self') return me.at.clone()
  if (on === 'target') return (me.target?.at ?? me.at).clone()
  const c = me.bounds?.at ?? me.home
  return on === 'arena' ? c.clone() : new Vector3(c.x + on[0], c.y, c.z + on[1])
}

/** Announce a strike on behalf of an attack, at the right place for its kind. */
function warn(me: Mind, def: StrikeDef, a: AttackDef | null, at?: Vector3, yaw?: number): Strike {
  const fixed = at ?? (def.on === 'arena' || Array.isArray(def.on) ? placeOf(me, def.on as Spot) : undefined)
  const s = me.ai.strikes.warn(me.entity, def, { attack: a?.id ?? me.attacking?.id, target: me.prey, at: fixed, yaw, haste: me.haste })
  if (!def.detached) me.ai._ownStrike(me, s)
  return s
}

function* strike(me: Mind, s: Of<'strike'>, a: AttackDef | null): Script {
  brace(me)
  const hit = warn(me, s, a)
  const { telegraph: t } = hit
  me.pose(s.anim, t.seconds)
  let still = false
  while (t.phase === 'warning') {
    if (t.locked && !still) {
      still = true
      if (hit.follow === 'self') commit(me)
    }
    yield
  }
  if (s.wait) while (t.phase === 'live') yield
  yield s.recover / me.haste
  return hit.hits > 0
}

function* barrage(me: Mind, s: Of<'barrage'>, a: AttackDef | null): Script {
  brace(me)
  me.pose(s.anim, (s.count * s.every + s.strike.windup) / me.haste)
  const all: Strike[] = []
  const start = me.rng.range(0, Math.PI * 2)
  const center = me.bounds?.at ?? me.home
  const spread = me.bounds?.radius ?? 14
  for (let i = 0; i < s.count; i++) {
    const p = me.target
    const from = me.at
    let at: Vector3
    const goal = p?.at ?? from
    switch (s.pattern) {
      case 'chase':
        at = goal.clone()
        // Lead a little, so running in a straight line isn't always the answer.
        if (p && s.strike.lead) at.addScaledVector(p.velocity, s.strike.windup * s.strike.lead).setY(goal.y)
        break
      case 'scatter': {
        // The first lands on the target, the rest at even angles around it with uneven distances.
        const ang = start + i * 2.399963
        const r = i === 0 ? 0 : s.radius * Math.sqrt(i / s.count) * me.rng.range(0.8, 1.15)
        at = new Vector3(goal.x + Math.cos(ang) * r, goal.y, goal.z + Math.sin(ang) * r)
        break
      }
      case 'ring': {
        const ang = start + (i / s.count) * Math.PI * 2
        at = new Vector3(from.x + Math.cos(ang) * s.radius, from.y, from.z + Math.sin(ang) * s.radius)
        break
      }
      case 'march': {
        yawToDir(yawOf(goal.x - from.x, goal.z - from.z), v)
        const step = s.radius / s.count
        at = new Vector3().copy(from).addScaledVector(v, step * (i + 1))
        break
      }
      case 'arena': {
        const ang = start + i * 2.399963
        const r = spread * 0.94 * Math.sqrt((i + 0.5) / s.count)
        at = new Vector3(center.x + Math.cos(ang) * r, center.y, center.z + Math.sin(ang) * r)
        break
      }
    }
    at.y = me.ai.floorAt(at.x, at.z, at.y)
    all.push(warn(me, { detached: true, ...s.strike }, a, at, yawOf(goal.x - from.x, goal.z - from.z)))
    if (s.every > 0) yield s.every / me.haste
  }
  while (all.some((x) => x.telegraph.phase === 'warning')) yield
  yield s.recover / me.haste
  return all.some((x) => x.hits > 0)
}

function* shoot(me: Mind, s: Of<'shoot'>): Script {
  if (!me.target) return false
  brace(me)
  me.pose(s.anim, s.windup / me.haste)
  const count = s.count ?? 1
  const together = !s.every
  me.game.events.emit('ai:aim', {
    entity: me.entity,
    target: me.target.entity,
    attack: me.attacking?.id ?? 'shot',
    seconds: s.windup / me.haste,
    count,
    every: (s.every ?? 0) / me.haste,
    look: s.look ?? 'bolt',
  })
  yield s.windup / me.haste
  for (let i = 0; i < count; i++) {
    if (!me.target) break
    const spread = (s.spread ?? 0) * DEG
    const off = count > 1 ? (i / (count - 1) - 0.5) * spread : 0
    me.ai.fire(me, s, off)
    if (!together) yield (s.every ?? 0) / me.haste
  }
  yield s.recover / me.haste
  return true
}

/** Somewhere it can land: near the goal, inside its bounds, on ground that holds. */
function landing(me: Mind, goal: Vector3, max: number, short: number): Vector3 {
  const dx = goal.x - me.at.x
  const dz = goal.z - me.at.z
  const d = Math.hypot(dx, dz) || 1e-6
  let go = clamp(d - short, 0, max)
  const out = new Vector3()
  const { grid } = me.ai
  for (; go > 0.5; go -= 0.8) {
    const x = me.at.x + (dx / d) * go
    const z = me.at.z + (dz / d) * go
    if (!me.ai.inBounds(me, x, z) || !grid.stands(x, z, goal.y, me.legs.ability, 4, 4)) continue
    return out.set(x, me.ai.floorAt(x, z, goal.y), z)
  }
  return out.copy(me.at)
}

function* leap(me: Mind, s: Of<'leap'>, a: AttackDef | null): Script {
  const p = me.target
  if (!p) return false
  brace(me)
  const crouch = 0.22 / me.haste
  const seconds = s.seconds / me.haste
  me.pose(s.anim, crouch + seconds)
  const goal = p.at.clone()
  const lead = s.strike?.lead ?? 0
  goal.x += p.velocity.x * seconds * lead
  goal.z += p.velocity.z * seconds * lead
  const to = landing(me, goal, s.max, s.short)
  const yaw = yawOf(p.at.x - me.at.x, p.at.z - me.at.z)
  const hit = s.strike ? warn(me, { ...s.strike, windup: (crouch + seconds) * me.haste }, a, to.clone(), yaw) : null
  yield crouch
  const m = me.motor
  const from = me.at.clone()
  const velocity = new Vector3((to.x - from.x) / seconds, 0, (to.z - from.z) / seconds)
  const rise = to.y - from.y
  // A parabola through both ends, so it lands exactly where the warning is drawn.
  const speedAt = (t: number) => ((4 * s.height) / seconds) * (1 - (2 * t) / seconds) + rise / seconds
  velocity.y = speedAt(0)
  m.drive = { velocity, left: seconds, gravity: 0 }
  const start = me.now
  while (me.now - start < seconds - 1e-3) {
    velocity.y = speedAt(me.now - start)
    // Something else took over, such as a parry or a pull.
    if (m.drive?.velocity !== velocity) break
    if (me.now - start > 0.12 && m.grounded) break
    yield
  }
  if (m.drive?.velocity === velocity) m.drive = null
  for (let t = 0; t < 1 && !m.grounded; t += 1 / 60) yield
  yield s.recover / me.haste
  return hit ? hit.hits > 0 : true
}

function* rush(me: Mind, s: Of<'rush'>, a: AttackDef | null): Script {
  brace(me)
  const windup = s.windup / me.haste
  const seconds = s.distance / s.speed
  const r = radiusOf(me.being)
  me.pose(`${s.anim}-ready`, windup)
  const hit = warn(
    me,
    {
      area: area.line(s.distance + r, s.width + r * 2),
      windup: s.windup,
      hit: s.hit,
      answer: s.answer,
      active: seconds + 0.1,
      look: 'charge',
      body: s.width / 2 + r,
      lock: 0.25,
    },
    a,
  )
  const { telegraph: t } = hit
  while (t.phase === 'warning') {
    if (t.locked) commit(me, t.yaw)
    yield
  }
  me.pose(s.anim, seconds)
  const m = me.motor
  let yaw = t.yaw
  const velocity = yawToDir(yaw).multiplyScalar(s.speed)
  m.drive = { velocity, left: seconds, gravity: 1 }
  const start = me.now
  let crashed = false
  let into: Entity | null = null
  while (me.now - start < seconds) {
    if (m.drive?.velocity !== velocity) break
    const p = me.target
    if (p && s.turn > 0) {
      const want = yawOf(p.at.x - me.at.x, p.at.z - me.at.z)
      // It can't turn around: once past, it's past.
      if (Math.abs(angleDelta(yaw, want)) < 1.2) yaw = approachAngle(yaw, want, (s.turn * DEG) / 60)
    }
    yawToDir(yaw, velocity).multiplyScalar(s.speed)
    m.intent.face = yaw
    const ahead = r + 0.3 + s.speed * 0.05
    const x = me.at.x + (velocity.x / s.speed) * ahead
    const z = me.at.z + (velocity.z / s.speed) * ahead
    v.copy(velocity).divideScalar(s.speed)
    // Wide bodies feel for walls with their shoulders too.
    for (const side of r > 0.8 ? WIDE : NARROW) {
      w.set(me.at.x - v.z * side * r, me.at.y + Math.min(1, heightOf(me.being) * 0.5), me.at.z + v.x * side * r)
      const wall = me.ai.physics?.raycast(w, v, ahead + 0.2, { layers: SOLID, accept: (e) => !me.ai.belongsTo(e, me.entity) })
      if (!wall || wall.normal.y >= 0.5) continue
      crashed = true
      into = wall.entity
      break
    }
    if (crashed) break
    // In a sealed arena, the edge is a wall.
    if (!me.ai.inBounds(me, x, z) && me.ai.fightOf(me.entity)?.locked) {
      crashed = true
      break
    }
    if (!me.ai.inBounds(me, x, z) || !me.ai.grid.stands(x, z, me.at.y, me.legs.ability, 1.4, 1.4)) break
    yield
  }
  if (m.drive?.velocity === velocity) m.drive = null
  me.ai.strikes.finish(hit)
  if (crashed && s.crash > 0) {
    // Running into something solid is the opening the player was hoping for.
    me.game.events.emit('world:impact', {
      at: me.at.clone(),
      radius: 2,
      power: s.speed,
      element: 'physical',
      direction: v.set(-Math.sin(yaw), 0, -Math.cos(yaw)).clone(),
      source: me.entity,
    })
    // A pillar raised for the fight doesn't survive it.
    if (into !== null) me.ai.fightOf(me.entity)?.fell(into)
    me.pose('dazed', s.crash)
    me.note('dazed', true, s.crash)
    yield s.crash
  } else yield s.recover / me.haste
  return hit.hits > 0
}

function* hop(me: Mind, s: Of<'hop'>): Script {
  const p = me.target
  if (!p) return false
  me.legs.lookAt(p.entity)
  const x = p.at.x - me.at.x
  const z = p.at.z - me.at.z
  const d = Math.hypot(x, z) || 1
  const side = s.direction === 'left' ? 1 : s.direction === 'right' ? -1 : me.rng.sign()
  const [gx, gz] = s.direction === 'back' ? [-x, -z] : s.direction === 'forward' ? [x, z] : [z * side, -x * side]
  const reach = s.direction === 'forward' ? Math.min(s.distance, Math.max(0, me.gap(p) - 0.4)) : s.distance
  if (reach < 0.4) return true
  me.pose(`hop-${s.direction}`, s.seconds)
  if (yield* me.glide(gx / d, gz / d, reach, s.seconds)) return true
  // Blocked that way, so try the other side.
  return yield* me.glide(-gz / d, gx / d, reach, s.seconds)
}

function* blink(me: Mind, s: Of<'blink'>): Script {
  const p = me.target
  if (!p) return false
  me.legs.stand()
  const b = me.ai.crowd.get(p.entity)
  const yaw = b?.motor?.yaw ?? 0
  const r = radiusOf(me.being) + (b ? radiusOf(b) : 0.4) + s.distance
  const goal = new Vector3()
  if (s.to === 'behind') goal.copy(p.at).addScaledVector(yawToDir(yaw + Math.PI, v), r)
  else if (s.to === 'side') goal.copy(p.at).addScaledVector(yawToDir(yaw + (Math.PI / 2) * me.rng.sign(), v), r)
  else if (s.to === 'center') goal.copy(me.bounds?.at ?? me.home)
  else goal.copy(p.at).addScaledVector(yawToDir(yawOf(me.at.x - p.at.x, me.at.z - p.at.z) + me.rng.range(-0.8, 0.8), v), s.distance)
  if (me.bounds) me.ai.clampTo(me, goal)
  const spot = me.legs.ability.fly ? goal.setY(goal.y + me.legs.altitude) : me.ai.grid.nearest(goal, me.legs.ability, 5)
  if (!spot) return false
  const seconds = s.seconds / me.haste
  me.pose('vanish', seconds)
  const body = me.body
  try {
    if (body) body.protected = true
    yield seconds
    me.warp(spot, yawOf(p.at.x - spot.x, p.at.z - spot.z))
  } finally {
    if (body) body.protected = false
  }
  me.pose('appear', 0.2)
  me.legs.lookAt(p.entity)
  yield 0.12
  return true
}

function* summon(me: Mind, s: Of<'summon'>): Script {
  brace(me)
  if (me.ai.minionsOf(me).length >= s.most) return false
  me.pose(s.anim, s.windup / me.haste)
  me.say('summon')
  yield s.windup / me.haste
  const start = me.rng.range(0, Math.PI * 2)
  let i = 0
  for (const kind of s.kinds) {
    if (me.ai.minionsOf(me).length >= s.most) break
    const ang = start + (i++ / s.kinds.length) * Math.PI * 2
    v.set(me.at.x + Math.cos(ang) * s.radius, me.at.y, me.at.z + Math.sin(ang) * s.radius)
    if (me.bounds) me.ai.clampTo(me, v)
    me.ai.summon(me, kind, v)
  }
  yield 0.3 / me.haste
  return true
}

function* grab(me: Mind, s: Of<'grab'>, a: AttackDef | null): Script {
  brace(me)
  const { combat, crowd } = me.ai
  const r = radiusOf(me.being)
  const hit = warn(
    me,
    {
      area: area.cone(s.reach + r, 70),
      windup: s.windup,
      hit: { knockback: 0, poise: 0, tags: ['grab'], ...s.hit },
      answer: 'dodge',
      look: 'grab',
      lock: 0.2,
    },
    a,
  )
  const { telegraph: t } = hit
  me.pose(s.anim, t.seconds)
  while (t.phase === 'warning') {
    if (t.locked) commit(me)
    yield
  }
  const victim: Entity | undefined = [...hit.struck.keys()].find((e) => hit.hits > 0 && !crowd.get(e)?.body?.dead)
  const b = victim === undefined ? undefined : crowd.get(victim)
  if (hit.hits === 0 || !b?.motor || !combat || victim === undefined) {
    yield s.recover / me.haste
    return false
  }
  me.pose('hold', s.hold)
  const held = b.motor
  const until = me.now + s.hold
  let squeezed = false
  const at = new Vector3()
  while (me.now < until && !b.body?.dead) {
    at.copy(me.at).addScaledVector(me.front(v), r + radiusOf(b) + 0.15)
    at.y += heightOf(me.being) * 0.25
    // Carried by velocity, so walls still stop it.
    held.drive = { velocity: at.sub(b.t.position).multiplyScalar(12).clampLength(0, 14).clone(), left: 0.05, gravity: 0 }
    held.control = 0
    if (!squeezed && until - me.now < s.hold * 0.45) {
      squeezed = true
      const spec = hitSpec({
        knockback: 0,
        poise: 5,
        blockable: false,
        parryable: false,
        dodgeable: false,
        ...s.squeeze,
        tags: ['grab', `attack:${a?.id ?? 'grab'}`, ...(s.squeeze.tags ?? [])],
      })
      combat.strike(victim, spec, { attacker: me.entity, at: b.t.position.clone().setY(b.t.position.y + 1), direction: me.front() })
    }
    yield
  }
  held.drive = null
  if (!b.body?.dead)
    launch(
      held,
      me
        .front(v)
        .multiplyScalar(s.throw)
        .setY(s.throw * 0.55),
      0.6,
    )
  me.pose('throw', s.recover)
  yield s.recover / me.haste
  return true
}

/** Farthest an attack's own shapes reach, to check its range against. */
export const attackReach = (a: AttackDef) => {
  let far = 0
  for (const s of a.steps)
    if (typeof s !== 'function' && s.do === 'strike' && (s.on === undefined || s.on === 'self'))
      far = Math.max(far, reachOf(s.area) + (s.ahead ?? 0) + (s.grow ?? 0) * (s.active ?? 0))
  return far
}
