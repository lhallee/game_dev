import { angleDelta, clamp, type Entity, lerp, yawOf } from '@gf/core'
import { Layer } from '@gf/physics'
import { Vector3 } from 'three'
import type { Mind } from '../brain/mind.ts'
import { type Being, heightOf, radiusOf } from '../crowd.ts'
import type { Ai } from '../service.ts'
import type { Mood, Noise, NoiseKind } from '../types.ts'
import { type Percept, percept } from './types.ts'

/** How alarming each kind of sound is when an enemy makes it, 0..1. */
const alarming: Record<NoiseKind, number> = {
  step: 0.4,
  land: 0.5,
  fight: 1,
  magic: 1,
  impact: 0.9,
  voice: 0.6,
  alarm: 1,
  thing: 0.55,
}

const near: Being[] = []
const eye = new Vector3()
const spot = new Vector3()

/** Team of animals that harm nobody. They're left alone except by whoever `hunts` them. */
export const WILDLIFE = 'wildlife'

/** Suspicion at which a character stops what it's doing to look, and at which it's certain. */
export const SUSPICIOUS = 0.4

/** What everyone sees, hears, smells, and tells each other. */
export class Perception {
  private readonly ai: Ai
  private readonly news: { when: number; to: Mind; about: Entity; at: Vector3 }[] = []
  /** Where people died lately, for friends to find. */
  readonly fallen: { at: Vector3; team: string; time: number; seen: Set<Entity> }[] = []

  constructor(ai: Ai) {
    this.ai = ai
  }

  /** How a character looks upon someone: an enemy, food, something to run from, or nothing special. */
  regards(me: Mind, b: Being): 'foe' | 'prey' | 'fear' | null {
    const { body } = b
    if (!body?.team || body.dead) return null
    const { team } = body
    // In a crowd, nearly everyone is a friend. Settle that before asking anything slower.
    if (team === me.team && !this.fights(me, b)) return null
    const { fears, hunts } = me.spec
    if (fears?.includes('*') && team !== me.team && team !== 'object') return 'fear'
    // The legs of a giant aren't people. The giant is, even while only its legs can be hurt.
    if (this.ai.ownerOf(b.entity) !== b.entity) return null
    if (body.protected && this.ai.fightOf(b.entity)?.bossOf(b.entity)?.def.shell !== true) return null
    if (fears?.includes(team)) return 'fear'
    // One is enough. Whoever has caught something, or knows that a friend has, leaves the rest in peace.
    if (hunts?.includes(team)) return me.recall('meal') === undefined && me.recall('fed') === undefined ? 'prey' : null
    // Nobody picks a fight with a deer, and a deer picks none with anyone.
    if (team === WILDLIFE || me.team === WILDLIFE) return null
    return this.fights(me, b) ? 'foe' : null
  }

  /** Which teams fight which, as of this step. A few pairs of teams come up thousands of times. */
  private readonly sides = new Map<string, Map<string, boolean>>()
  private fights(me: Mind, b: Being): boolean {
    const team = b.body?.team ?? ''
    let row = this.sides.get(me.team)
    if (!row) this.sides.set(me.team, (row = new Map()))
    let known = row.get(team)
    if (known === undefined) row.set(team, (known = this.ai.hostile(me.being, b)))
    return known
  }

  /** @internal One character looks around. `dt` is the time since it last did. */
  sense(me: Mind, dt: number) {
    const a = me.aware
    const s = me.senses
    a.wary = Math.max(0, a.wary - dt)
    a.moodTime += dt
    const range = Math.max(s.sight * 1.7, s.touch, s.tremor, s.smell * 2)
    this.ai.crowd.near(me.at.x, me.at.z, range, near)
    for (const b of near) {
      if (b.entity === me.entity) continue
      if (this.regards(me, b) === null) continue
      let p = a.others.get(b.entity)
      const known = p !== undefined
      p ??= percept(b.entity)
      this.perceive(me, b, p, dt)
      if (!known && p.suspicion > 0) a.others.set(b.entity, p)
    }
    let best: Percept | null = null
    let top = Number.NEGATIVE_INFINITY
    for (const [e, p] of a.others) {
      const b = this.ai.crowd.get(e)
      if (!b || this.regards(me, b) === null) {
        a.others.delete(e)
        continue
      }
      // Whoever wasn't close enough to be looked at is out of sight.
      if (p.time < me.now - 1e-6 && p.visible && p.checked !== me.now) p.visible = false
      p.grudge = Math.max(0, p.grudge - dt * 0.06)
      if (p.suspicion < 1) {
        if (p.time < me.now - 0.01) p.suspicion -= dt / 7
        if (p.suspicion <= 0) a.others.delete(e)
        continue
      }
      const score =
        (p.visible ? 1 : 0) -
        me.gap(p) / 14 +
        p.grudge * 2.5 +
        (e === a.target?.entity ? 0.45 : 0) -
        this.ai.attention(e, me) * 0.25 +
        (me.prefers?.(p) ?? 0) +
        (me.recall<Entity>('taunted') === e ? 3 : 0) +
        (me.recall<Entity>('quarry') === e ? 1.2 : 0)
      if (score > top) {
        top = score
        best = p
      }
    }
    this.findFallen(me)
    this.feel(me, best)
  }

  private perceive(me: Mind, b: Being, p: Percept, dt: number) {
    const s = me.senses
    const { difficulty } = this.ai
    p.checked = me.now
    const seen = this.look(me, b)
    const pos = b.t.position
    const d = Math.hypot(pos.x - me.at.x, pos.z - me.at.z)
    const gap = d - radiusOf(b) - radiusOf(me.being)
    p.visible = seen > 0
    let certain = p.suspicion >= 1
    if (seen > 0) {
      const close = 1 + 4 * clamp(1 - d / 7, 0, 1)
      p.suspicion += ((seen * 1.6 * dt) / s.notice) * close * (me.aware.wary > 0 ? 2 : 1) * difficulty.senses
    } else if (gap < s.touch && Math.abs(pos.y - me.at.y) < 2 && this.sightline(me, b.entity)) {
      // Close enough to feel someone's presence, whichever way it's looking. Sneaking helps.
      p.suspicion += dt * (heightOf(b) < 1.4 ? 0.8 : 3)
    } else {
      const v = b.motor?.velocity
      const moving = b.motor?.grounded === true && v !== undefined && Math.hypot(v.x, v.z) > (heightOf(b) < 1.4 ? 3 : 0.6)
      const wind = this.ai.conditions.wind
      // Scent travels downwind: from the other toward the nose.
      const downwind =
        wind.lengthSq() > 0.25 ? ((me.at.x - pos.x) * wind.x + (me.at.z - pos.z) * wind.z) / (Math.max(d, 0.1) * wind.length()) : 0
      if (s.tremor > 0 && d < s.tremor && moving) p.suspicion += dt * 2.2
      else if (s.smell > 0 && d < s.smell * (1 + 0.9 * downwind)) {
        // Smell says that someone is near, but never exactly where.
        if (p.suspicion < 0.85) p.suspicion = Math.min(0.85, p.suspicion + dt * 0.35)
        if (me.now - p.time > 1.5) this.guess(me, p, pos, 3)
        return
      } else {
        // In a chase, footsteps nearby give someone away for a moment after they slip out of sight.
        if (certain && moving && d < 9 * s.hearing) {
          this.guess(me, p, pos, 1)
        }
        return
      }
    }
    certain = p.suspicion >= 1
    if (certain) p.suspicion = 1
    p.at.copy(pos)
    if (b.motor) p.velocity.copy(b.motor.velocity)
    p.time = me.now
    p.error = 0
  }

  private guess(me: Mind, p: Percept, pos: Vector3, error: number) {
    p.at.set(pos.x + me.rng.gauss(0, error * 0.5), pos.y, pos.z + me.rng.gauss(0, error * 0.5))
    p.time = me.now
    p.error = error
  }

  /** How clearly it sees someone: 0 not at all, 1 plainly. */
  look(me: Mind, b: Being): number {
    const s = me.senses
    if (s.sight <= 0 || me.asleep) return 0
    const { conditions: c, difficulty } = this.ai
    const pos = b.t.position
    const dx = pos.x - me.at.x
    const dz = pos.z - me.at.z
    const d = Math.hypot(dx, pos.y - me.at.y, dz)
    const hunting = me.aware.mood === 'alert' || me.aware.mood === 'searching'
    if (d > s.sight * 1.7) return 0
    const size = clamp(heightOf(b) / 1.7, 0.4, 1.6)
    const v = b.motor?.velocity
    const speed = v ? Math.hypot(v.x, v.z) : 0
    // Movement draws the eye, and standing still helps to blend in.
    const motion = 0.8 + 0.3 * clamp(speed / 6, 0, 1)
    const light = lerp(s.nightSight, 1, clamp(c.light(pos), 0, 1))
    const hidden = clamp(c.cover(pos), 0, 1) * (size < 0.8 ? 0.9 : 0.5)
    let range = s.sight * c.clarity * light * (0.5 + 0.5 * size) * motion * (1 - hidden) * difficulty.senses
    // Knowing what to look for makes it much easier to keep track of.
    if (hunting && me.aware.target?.entity === b.entity) range *= 1.6
    if (d > range) return 0
    const off = (Math.abs(angleDelta(me.motor.yaw, yawOf(dx, dz))) * 180) / Math.PI
    const half = s.fov / 2
    let view: number
    if (hunting) view = off <= Math.max(half, 100) ? 1 : d < 9 ? 0.8 : 0.25
    else view = off <= half ? 1 : off <= half + 30 ? 0.35 : 0
    if (view === 0 || !this.sightline(me, b.entity)) return 0
    return view * (0.25 + 0.75 * (1 - d / range))
  }

  /** Can it see any part of someone, or is something in the way? */
  sightline(me: Mind, e: Entity): boolean {
    const b = this.ai.crowd.get(e)
    if (!b) return false
    const { physics, land } = this.ai
    eye.set(me.at.x, me.at.y + me.eyes, me.at.z)
    const h = heightOf(b)
    const p = b.t.position
    if (land) {
      // Hills hide people even where the ground has no collision loaded.
      const d = Math.hypot(p.x - eye.x, p.z - eye.z)
      const n = Math.min(10, Math.floor(d / 6))
      for (let i = 1; i < n; i++) {
        const k = i / n
        if (land.heightAt(eye.x + (p.x - eye.x) * k, eye.z + (p.z - eye.z) * k) > eye.y + (p.y + h * 0.9 - eye.y) * k + 0.1) return false
      }
    }
    if (!physics) return true
    const filter = {
      layers: Layer.terrain | Layer.static,
      accept: (x: Entity | null) => x !== e && x !== me.entity && !this.ai.belongsTo(x, me.entity) && !this.ai.belongsTo(x, e),
    }
    if (physics.clear(eye, spot.set(p.x, p.y + h * 0.65, p.z), filter)) return true
    return physics.clear(eye, spot.set(p.x, p.y + h * 0.95, p.z), filter)
  }

  /** @internal Tell everyone in earshot about a sound. */
  hear(n: Noise) {
    const { ai } = this
    const { conditions: c, difficulty } = ai
    const reach = n.loudness * (1 - 0.7 * clamp(c.din, 0, 1)) * difficulty.senses
    const source = n.source === null ? undefined : ai.crowd.get(n.source)
    for (const me of ai.minds) {
      if (me.entity === n.source || me.senses.hearing <= 0 || me.dead) continue
      const range = reach * me.senses.hearing * (me.asleep ? 0.35 : 1)
      const dx = n.at.x - me.at.x
      const dz = n.at.z - me.at.z
      const d = Math.hypot(dx, dz)
      if (d > range) continue
      const view = source ? this.regards(me, source) : null
      const friend = source?.body !== undefined && view === null
      // Friends' footsteps are nothing. Friends fighting or shouting are.
      if (friend && n.kind !== 'alarm' && n.kind !== 'fight' && n.kind !== 'impact') continue
      const strength = (1 - d / range) * alarming[n.kind]
      const a = me.aware
      if (view !== null && source) {
        let p = a.others.get(source.entity)
        if (!p) a.others.set(source.entity, (p = percept(source.entity)))
        if (!p.visible) {
          // Hearing alone never makes it certain. It has to look.
          if (p.suspicion < 1) p.suspicion = Math.min(0.95, p.suspicion + strength * (a.wary > 0 ? 1.3 : 0.8))
          this.guess(me, p, n.at, Math.min(6, d * 0.12))
        }
      }
      if (strength < 0.12 || a.mood === 'alert') continue
      if (friend && source?.mind?.target && n.kind === 'alarm') continue
      const err = Math.min(5, d * 0.1)
      if (!a.lead || strength > 0.3 || me.now - a.lead.time > 2)
        a.lead = {
          at: new Vector3(n.at.x + me.rng.gauss(0, err * 0.5), n.at.y, n.at.z + me.rng.gauss(0, err * 0.5)),
          time: me.now,
          kind: n.kind,
        }
      me.nextThink = Math.min(me.nextThink, me.now + me.reflex)
    }
  }

  /** @internal Being hurt tells it exactly who did it. */
  hurt(me: Mind, by: Entity | null, share: number) {
    if (by === null || by === me.entity) return
    const b = this.ai.crowd.get(by)
    if (!b?.body || b.body.dead) return
    if (this.regards(me, b) === null) return
    let p = me.aware.others.get(by)
    if (!p) me.aware.others.set(by, (p = percept(by)))
    p.suspicion = 1
    p.at.copy(b.t.position)
    p.time = me.now
    p.error = 0
    p.grudge = Math.min(2, p.grudge + share * 3 + 0.1)
    me.nextThink = Math.min(me.nextThink, me.now)
  }

  /** Shout for friends. Those in earshot learn where the target is, one after another, as word spreads. */
  call(me: Mind) {
    const p = me.target
    if (!p) return
    me.aware.called = true
    this.ai.noise({ at: me.at.clone(), loudness: me.senses.call, kind: 'alarm', source: me.entity })
    for (const o of this.ai.minds) {
      if (o === me || o.dead || o.team !== me.team || o.mood === 'alert') continue
      const d = Math.hypot(o.at.x - me.at.x, o.at.z - me.at.z)
      const mates = me.squad !== null && me.squad === o.squad
      if (d > me.senses.call * o.senses.hearing * (mates ? 1.6 : 1)) continue
      this.news.push({ when: me.now + 0.2 + d * 0.02 + me.rng.range(0, 0.35), to: o, about: p.entity, at: p.at.clone() })
    }
  }

  /** Tell one character about someone. */
  tell(to: Mind, about: Entity, at: Vector3) {
    let p = to.aware.others.get(about)
    if (!p) to.aware.others.set(about, (p = percept(about)))
    if (p.visible) return
    p.suspicion = 1
    p.at.copy(at)
    p.time = to.now
    p.error = 2
    to.nextThink = Math.min(to.nextThink, to.now)
  }

  /** @internal */
  _update(now: number) {
    this.sides.clear()
    for (let i = this.news.length - 1; i >= 0; i--) {
      const n = this.news[i]
      if (n.when > now) continue
      this.news.splice(i, 1)
      if (this.ai.game.world.exists(n.to.entity) && !n.to.dead && this.ai.game.world.exists(n.about)) this.tell(n.to, n.about, n.at)
    }
    while (this.fallen.length > 0 && now - this.fallen[0].time > 90) this.fallen.shift()
  }

  private findFallen(me: Mind) {
    if (me.mood === 'alert') return
    for (const f of this.fallen) {
      if (f.team !== me.team || f.seen.has(me.entity)) continue
      const dx = f.at.x - me.at.x
      const dz = f.at.z - me.at.z
      if (Math.hypot(dx, dz) > me.senses.sight * 0.5 || me.offFront(f.at) > me.senses.fov / 2) continue
      if (
        this.ai.physics &&
        !this.ai.physics.clear(eye.set(me.at.x, me.at.y + me.eyes, me.at.z), spot.set(f.at.x, f.at.y + 0.4, f.at.z), {
          layers: Layer.terrain | Layer.static,
        })
      )
        continue
      f.seen.add(me.entity)
      me.aware.lead = { at: f.at.clone(), time: me.now, kind: 'fallen' }
      me.aware.wary = 90
      me.say('fallen-friend')
    }
  }

  // --- moods ---

  private feel(me: Mind, best: Percept | null) {
    const a = me.aware
    let doubt = 0
    let closest: Percept | null = null
    for (const p of a.others.values())
      if (p.suspicion < 1 && p.suspicion > doubt) {
        doubt = p.suspicion
        closest = p
      }
    if (best) {
      a.target = best
      const age = me.now - best.time
      if (a.mood === 'alert') {
        // Lost: nothing at the place it was last seen, or too long without a trace.
        const there = me.gap(best.at) < 1.6
        if (!best.visible && (age > 7 || (age > 1.6 && there))) this.turn(me, 'searching')
      } else if (a.mood === 'searching') {
        if (age < 0.4) this.turn(me, 'alert')
        else if (a.moodTime > me.senses.search) {
          a.others.clear()
          a.target = null
          a.wary = 45
          me.say('gave-up')
          this.turn(me, 'calm')
        }
      } else this.turn(me, 'alert')
      return
    }
    a.target = null
    if (a.mood === 'alert' || a.mood === 'searching') {
      a.wary = 45
      this.turn(me, 'calm')
      return
    }
    if (doubt >= SUSPICIOUS && closest)
      a.lead = {
        at: (a.lead?.at ?? new Vector3()).copy(closest.at),
        time: me.now,
        kind: closest.visible ? 'glimpse' : (a.lead?.kind ?? 'glimpse'),
      }
    if (a.lead) {
      if (a.mood === 'calm') this.turn(me, 'suspicious')
    } else if (a.mood === 'suspicious' && a.moodTime > 1) this.turn(me, 'calm')
  }

  private turn(me: Mind, mood: Mood) {
    const a = me.aware
    const from = a.mood
    if (from === mood) return
    a.mood = mood
    a.moodTime = 0
    if (mood === 'alert') {
      a.lead = null
      if (from !== 'searching') a.called = false
    }
    this.ai.game.events.emit('ai:mood', { entity: me.entity, mood, from, target: a.target?.entity ?? null })
  }

  /** Forget everything and calm down. */
  reset(me: Mind) {
    const a = me.aware
    a.others.clear()
    a.target = null
    a.lead = null
    a.wary = 0
    this.turn(me, 'calm')
  }
}
