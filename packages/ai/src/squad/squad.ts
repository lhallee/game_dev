import { angleDelta, clamp, type Entity, hypot, TAU, tune, yawOf } from '@gf/core'
import { Vector3 } from 'three'
import type { Mind } from '../brain/mind.ts'
import { radiusOf } from '../crowd.ts'
import type { Ai } from '../service.ts'

export const squadTuning = tune('ai.squad', {
  /** Meters between fighters waiting around a target. */
  spacing: 2.4,
  /** How fast places around the target may shift, in degrees per second. */
  swing: 50,
  /** Morale lost when a friend falls, and when it's the leader. */
  friendFalls: 0.14,
  leaderFalls: 0.45,
  /** Morale regained per second. */
  recover: 0.03,
  /** Distance at which strangers on the same side join forces. */
  join: 22,
})

/**
 * Characters fighting together. A squad gives everyone a place around the
 * target, shares what its members know, and keeps up or loses its nerve
 * together.
 */
export class Squad {
  readonly id: string
  readonly members: Mind[] = []
  /** Willingness to go on, 0..1. */
  morale = 1
  target: Entity | null = null
  /** Shared notes: anything members want each other to know. */
  readonly notes = new Map<string, { value: unknown; until: number }>()
  /** Never dissolves, even with nobody in it. For squads a script holds on to. */
  permanent = false
  private readonly angles = new Map<Entity, number>()
  private readonly ai: Ai

  constructor(ai: Ai, id: string) {
    this.ai = ai
    this.id = id
  }

  get leader(): Mind | null {
    return this.members.find((m) => m.role === 'leader' && !m.dead) ?? null
  }
  get living() {
    let n = 0
    for (const m of this.members) if (!m.dead) n++
    return n
  }

  add(m: Mind) {
    if (m.squad === this) return
    m.squad?.remove(m)
    m.squad = this
    this.members.push(m)
  }
  remove(m: Mind) {
    const i = this.members.indexOf(m)
    if (i >= 0) this.members.splice(i, 1)
    if (m.squad === this) m.squad = null
    this.angles.delete(m.entity)
  }

  note(key: string, value: unknown = true, seconds = Number.POSITIVE_INFINITY) {
    this.notes.set(key, { value, until: this.ai.now + seconds })
  }
  recall<T = unknown>(key: string): T | undefined {
    const n = this.notes.get(key)
    return n && n.until >= this.ai.now ? (n.value as T) : undefined
  }

  /** Ask the others to press the attack while this one catches its breath. */
  coverFor(m: Mind, seconds: number) {
    this.note('cover', m.entity, seconds)
    m.say('cover-me')
  }

  /** Raise everyone's spirits, as a howl or a banner does. */
  rally(amount = 0.35) {
    this.morale = clamp(this.morale + amount, 0, 1)
  }

  /** @internal A member died. */
  _fell(m: Mind) {
    const lead = m.role === 'leader'
    this.morale = clamp(this.morale - (lead ? squadTuning.leaderFalls : squadTuning.friendFalls), 0, 1)
    this.angles.delete(m.entity)
    for (const o of this.members) {
      if (o.dead || o === m) continue
      if (lead) {
        o.note('leader-fell', true, 6)
        o.nextThink = Math.min(o.nextThink, this.ai.now + o.rng.range(0.1, 0.5))
      }
    }
    const witness = this.members.find((o) => !o.dead && o !== m && o.gap(m.at) < 14)
    witness?.say(lead ? 'leader-fallen' : 'friend-fallen')
  }

  /** @internal A few times per second. */
  _update(dt: number) {
    for (let i = this.members.length - 1; i >= 0; i--)
      if (this.members[i].dead || !this.ai.game.world.exists(this.members[i].entity)) this.remove(this.members[i])
    this.morale = clamp(this.morale + squadTuning.recover * dt, 0, 1)
    // Everyone goes for whoever most of them are fighting, unless they have their own grudge.
    const votes = new Map<Entity, number>()
    for (const m of this.members) if (m.target && m.mood === 'alert') votes.set(m.target.entity, (votes.get(m.target.entity) ?? 0) + 1)
    let most = 0
    this.target = null
    for (const [e, n] of votes)
      if (n > most) {
        most = n
        this.target = e
      }
    for (const [target] of votes) this.arrange(target, dt)
  }

  /**
   * Give everyone around a target their own direction to come from. They stay
   * near where they already are and push each other apart, so a surround forms
   * by itself. Flankers drift toward the target's back.
   */
  private arrange(target: Entity, dt: number) {
    const b = this.ai.crowd.get(target)
    if (!b) return
    const c = b.t.position
    const ring = this.members.filter((m) => m.target?.entity === target && m.mood === 'alert')
    if (ring.length === 0) return
    const facing = b.motor?.yaw ?? 0
    const swing = (squadTuning.swing * Math.PI * dt) / 180
    for (const m of ring) {
      const now = yawOf(m.at.x - c.x, m.at.z - c.z)
      let a = this.angles.get(m.entity)
      // Start from wherever it stands, and again if it was knocked far from its place.
      if (a === undefined || Math.abs(angleDelta(a, now)) > 1.6) a = now
      if (m.role === 'flanker') {
        const back = facing + Math.PI
        const off = angleDelta(a, back)
        // Behind, a little to the side it's already on.
        if (Math.abs(off) > 0.7) a += Math.sign(off) * swing
      } else if (m.role === 'front' || m.role === 'leader') {
        const off = angleDelta(a, facing)
        if (Math.abs(off) > 1.1 && ring.length > 2) a += Math.sign(off) * swing * 0.4
      }
      this.angles.set(m.entity, a)
    }
    for (let pass = 0; pass < 2; pass++)
      for (let i = 0; i < ring.length; i++)
        for (let j = i + 1; j < ring.length; j++) {
          const p = ring[i]
          const q = ring[j]
          if ((p.role === 'ranged') !== (q.role === 'ranged')) continue
          const pa = this.angles.get(p.entity) as number
          const qa = this.angles.get(q.entity) as number
          const r = Math.max(2, (p.temper.spacing + q.temper.spacing) / 2 + radiusOf(b))
          const want = Math.min((TAU / ring.length) * 0.9, (squadTuning.spacing + radiusOf(p.being) + radiusOf(q.being)) / r)
          let d = angleDelta(pa, qa)
          if (Math.abs(d) >= want) continue
          if (d === 0) d = 1e-3
          const push = Math.min(swing * 1.5, (want - Math.abs(d)) / 2) * Math.sign(d)
          this.angles.set(p.entity, pa - push)
          this.angles.set(q.entity, qa + push)
        }
  }

  /** Where a member should wait: its own direction from the target, at its own distance. */
  placeFor(m: Mind, out = new Vector3(), distance = m.temper.spacing): Vector3 | null {
    const p = m.target
    if (!p) return null
    const b = this.ai.crowd.get(p.entity)
    const r = distance + radiusOf(m.being) + (b ? radiusOf(b) : 0.4)
    const a = this.angles.get(m.entity) ?? yawOf(m.at.x - p.at.x, m.at.z - p.at.z)
    // Look for open ground, first where it belongs and then to either side.
    for (const turn of TURNS) {
      const x = p.at.x - Math.sin(a + turn) * r
      const z = p.at.z - Math.cos(a + turn) * r
      if (!this.ai.grid.stands(x, z, p.at.y, m.legs.ability, 3, 3)) continue
      out.set(x, this.ai.grid.floor(x, z, p.at.y, 3, 3) ?? p.at.y, z)
      return out
    }
    return out.set(p.at.x - Math.sin(a) * r, p.at.y, p.at.z - Math.cos(a) * r)
  }
}
const TURNS = [0, 0.35, -0.35, 0.8, -0.8, 1.4, -1.4]

/** All squads. Characters on the same side who end up in the same fight become one. */
export class Squads {
  readonly all: Squad[] = []
  private readonly ai: Ai
  private next = 1
  private wait = 0

  constructor(ai: Ai) {
    this.ai = ai
  }

  create(id = `squad-${this.next++}`): Squad {
    const s = new Squad(this.ai, id)
    this.all.push(s)
    return s
  }
  /** The squad with this name, made if it doesn't exist yet. */
  named(id: string): Squad {
    return this.all.find((s) => s.id === id) ?? this.create(id)
  }

  /** @internal */
  _update(dt: number) {
    this.wait -= dt
    if (this.wait > 0) return
    this.wait += 0.2
    for (const s of this.all) s._update(0.2)
    for (let i = this.all.length - 1; i >= 0; i--) if (this.all[i].members.length === 0 && !this.all[i].permanent) this.all.splice(i, 1)
    for (const m of this.ai.minds) {
      if (m.squad || m.dead || m.mood !== 'alert' || !m.target || m.spec.role === undefined) continue
      let best: Squad | null = null
      let near: number = squadTuning.join
      for (const s of this.all)
        for (const o of s.members) {
          if (o.team !== m.team) break
          const d = hypot(o.at.x - m.at.x, o.at.z - m.at.z)
          if (d < near) {
            near = d
            best = s
          }
        }
      ;(best ?? this.create()).add(m)
    }
  }
}
