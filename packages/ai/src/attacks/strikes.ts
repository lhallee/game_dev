import { type HitEvent, type HitSpec, hitSpec } from '@gf/combat'
import { DEG, type Entity, type Game, hypot, yawToDir } from '@gf/core'
import { Vector3 } from 'three'
import { type Being, type Crowd, heightOf, radiusOf } from '../crowd.ts'
import type { Answer, Telegraph } from '../types.ts'
import { answers } from './answers.ts'
import { areaDistance, grown, inArea, reachOf } from './area.ts'
import type { StrikeDef } from './def.ts'

/** A strike on its way: the public warning plus what happens when it lands. */
export interface Strike {
  readonly telegraph: Telegraph
  readonly def: StrikeDef
  readonly spec: HitSpec
  readonly team: string
  /** Fixed position, when it isn't following anyone. */
  readonly follow: 'self' | 'target' | null
  readonly target: Entity | null
  /** Everyone it hit so far, and when it may hit them again. */
  readonly struck: Map<Entity, number>
  hits: number
  onHit: ((h: HitEvent) => void) | null
  cancelled: boolean
}

/** Which defenses work against each kind of warning. */
const defenses: Record<Answer, Partial<HitSpec>> = {
  move: { blockable: true, parryable: false, dodgeable: true },
  dodge: { blockable: false, parryable: false, dodgeable: true },
  // Tagged as a weapon in hand, so turning it aside throws the attacker off balance.
  parry: { blockable: true, parryable: true, dodgeable: true, tags: ['melee'] },
  jump: { blockable: false, parryable: false, dodgeable: true },
  interrupt: { blockable: false, parryable: false, dodgeable: false },
  cover: { blockable: true, parryable: false, dodgeable: false },
}

const found: Being[] = []
const dir = new Vector3()
const eye = new Vector3()
const chest = new Vector3()
const point = new Vector3()

/**
 * Every warned attack in the world. A strike can't hurt anyone without having
 * been announced first, because announcing it is how it's made.
 */
export class Strikes {
  readonly active: Strike[] = []
  /** Whose warnings are always heard. Set by the service: bosses. */
  loud: (source: Entity) => boolean = () => false
  private quietUntil = 0
  private readonly game: Game
  private readonly crowd: Crowd
  private next = 1

  constructor(game: Game, crowd: Crowd) {
    this.game = game
    this.crowd = crowd
  }

  /** Announce a strike. It lands by itself after `windup` seconds, unless cancelled. */
  warn(
    source: Entity,
    def: StrikeDef,
    o: { attack?: string; target?: Entity | null; at?: Vector3; yaw?: number; haste?: number; onHit?: (h: HitEvent) => void } = {},
  ): Strike {
    const me = this.crowd.get(source)
    const answer = def.answer ?? 'move'
    const spec = hitSpec({
      ...defenses[answer],
      knockback: 6,
      poise: 20,
      hitStop: 0.08,
      shake: 0.3,
      ...def.hit,
      tags: ['strike', `attack:${o.attack ?? 'strike'}`, ...(defenses[answer].tags ?? []), ...(def.hit.tags ?? [])],
    })
    const telegraph: Telegraph = {
      id: this.next++,
      source,
      attack: o.attack ?? '',
      area: def.area,
      at: new Vector3(),
      yaw: o.yaw ?? me?.motor?.yaw ?? 0,
      height: def.height ?? (answer === 'jump' ? 0.5 : 2.6),
      answer,
      element: spec.element,
      look: def.look ?? 'slam',
      seconds: def.windup / (o.haste ?? 1),
      time: 0,
      active: def.active ?? 0,
      live: 0,
      phase: 'warning',
      locked: false,
    }
    const follow = o.at ? null : def.on === 'target' ? 'target' : def.on === undefined || def.on === 'self' ? 'self' : null
    const s: Strike = {
      telegraph,
      def,
      spec,
      team: me?.body?.team ?? '',
      follow,
      target: o.target ?? null,
      struck: new Map(),
      hits: 0,
      onHit: o.onHit ?? null,
      cancelled: false,
    }
    if (o.at) telegraph.at.copy(o.at)
    this.aim(s)
    if (o.at) telegraph.locked = true
    this.active.push(s)
    this.game.events.emit('ai:telegraph', telegraph)
    // A volley of ten warns once, not ten times.
    const now = this.game.time.elapsed
    if ((def.cue ?? this.loud(source)) && now >= this.quietUntil) {
      this.quietUntil = now + 0.18
      this.game.events.emit('sound', { name: answers[answer].sound, at: telegraph.at.clone() })
    }
    return s
  }

  /** Call it off. Does nothing once it has landed. */
  cancel(s: Strike) {
    if (s.telegraph.phase === 'warning') s.cancelled = true
  }

  /** End it now, even though it could have stayed dangerous for longer. */
  finish(s: Strike) {
    if (s.telegraph.phase === 'warning') s.cancelled = true
    else s.telegraph.phase = 'over'
  }

  /** Remove everything from one attacker, or everything. */
  clear(source?: Entity) {
    for (const s of this.active) if (source === undefined || s.telegraph.source === source) s.cancelled = true
    this.sweep()
  }

  /** @internal */
  _update(dt: number) {
    for (const s of this.active) {
      const t = s.telegraph
      if (s.cancelled) continue
      if (t.phase === 'warning') {
        t.time = Math.min(t.seconds, t.time + dt)
        if (!t.locked) {
          this.aim(s)
          if (t.seconds - t.time <= (s.def.lock ?? 0.3)) t.locked = true
        }
        if (t.time >= t.seconds - 1e-6) this.land(s)
      } else {
        t.live += dt
        if (s.def.grow) t.area = grown(s.def.area, s.def.grow * t.live)
        if (s.def.spin) t.yaw += s.def.spin * DEG * dt
        if (s.def.travel) t.at.addScaledVector(yawToDir(t.yaw, dir), s.def.travel * dt)
        this.hit(s)
      }
      if (t.phase === 'live' && t.live >= t.active) t.phase = 'over'
    }
    this.sweep()
  }

  private sweep() {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const s = this.active[i]
      const t = s.telegraph
      if (!s.cancelled && t.phase !== 'over') continue
      const landed = t.phase !== 'warning'
      t.phase = 'over'
      this.active.splice(i, 1)
      this.game.events.emit('ai:telegraphEnd', { telegraph: t, landed })
    }
  }

  private aim(s: Strike) {
    const t = s.telegraph
    const { def } = s
    if (s.follow === 'self') {
      const me = this.crowd.get(t.source)
      if (!me) return
      t.yaw = (me.motor?.yaw ?? t.yaw) + (def.turn ?? 0) * DEG
      t.at.copy(me.t.position)
      if (def.ahead) t.at.addScaledVector(yawToDir(me.motor?.yaw ?? t.yaw, dir), def.ahead)
    } else if (s.follow === 'target' && s.target !== null) {
      const b = this.crowd.get(s.target)
      const me = this.crowd.get(t.source)
      if (!b) return
      t.at.copy(b.t.position)
      // Someone in the air will be standing below by the time it lands.
      if (b.motor && !b.motor.grounded && me) t.at.y = Math.min(t.at.y, this.groundUnder(t.at, me.t.position.y))
      if (def.lead && b.motor) {
        const left = t.seconds - t.time
        t.at.x += b.motor.velocity.x * left * def.lead
        t.at.z += b.motor.velocity.z * left * def.lead
      }
      if (me) {
        const dx = t.at.x - me.t.position.x
        const dz = t.at.z - me.t.position.z
        if (dx * dx + dz * dz > 0.01) t.yaw = Math.atan2(-dx, -dz) + (def.turn ?? 0) * DEG
      }
    }
  }

  private groundUnder(at: Vector3, fallback: number): number {
    const land = this.game.maybe('land')
    if (land) return Math.max(land.heightAt(at.x, at.z), fallback - 8)
    const hit = this.game.maybe('physics')?.raycast(point.copy(at).setY(at.y + 0.3), dir.set(0, -1, 0), 20)
    return hit ? hit.point.y : fallback
  }

  private land(s: Strike) {
    const t = s.telegraph
    t.phase = 'live'
    t.locked = true
    this.game.events.emit('ai:land', t)
    if (s.def.quake) {
      this.game.events.emit('world:impact', {
        at: t.at.clone(),
        radius: reachOf(t.area),
        power: s.def.quake,
        element: s.spec.element,
        source: t.source,
      })
    }
    if (s.def.sound) this.game.events.emit('sound', { name: s.def.sound, at: t.at.clone() })
    this.hit(s)
  }

  /** Who can this strike hurt right now? Everyone hostile inside the area who isn't above it or behind cover. */
  private hit(s: Strike) {
    const combat = this.game.maybe('combat')
    if (!combat) return
    const t = s.telegraph
    const source = this.crowd.get(t.source)
    this.crowd.near(t.at.x, t.at.z, reachOf(t.area) + 1, found)
    // The order people joined, so that results never depend on where they stand in memory.
    found.sort((a, b) => a.entity - b.entity)
    for (const b of found) {
      if (b.entity === t.source || !b.body || b.body.dead || b.body.protected) continue
      if (source?.body ? !combat.hostile(t.source, b.entity) : b.body.team === s.team) continue
      const ready = s.struck.get(b.entity)
      if (ready !== undefined && (s.def.again === undefined || t.live < ready)) continue
      const p = b.t.position
      if (s.def.body !== undefined) {
        const o = source?.t.position
        if (!o || hypot(p.x - o.x, p.z - o.z) > s.def.body + radiusOf(b)) continue
      } else if (!inArea(t.area, t.at, t.yaw, p.x, p.z, radiusOf(b))) continue
      if (p.y > t.at.y + t.height || p.y + heightOf(b) < t.at.y - 1.5) {
        // On a slope, "above" means above the ground they're over, not above the attacker.
        if (p.y < t.at.y || t.height > 2 || b.motor?.grounded !== true || b.motor.groundEntity !== null) continue
      }
      if (t.answer === 'cover' && source && this.sheltered(source, b)) continue
      s.struck.set(b.entity, t.live + (s.def.again ?? Number.POSITIVE_INFINITY))
      dir.set(p.x - t.at.x, 0, p.z - t.at.z)
      if ((t.area.kind === 'line' && s.def.body === undefined) || s.def.travel || dir.lengthSq() < 0.01) yawToDir(t.yaw, dir)
      dir.normalize()
      const at = new Vector3(p.x - dir.x * radiusOf(b), p.y + heightOf(b) * 0.55, p.z - dir.z * radiusOf(b))
      const h = combat.strike(b.entity, s.spec, { attacker: t.source, at, direction: dir.clone() })
      if (!h) continue
      if (h.result === 'hit' || h.result === 'killed') s.hits++
      s.onHit?.(h)
    }
  }

  private sheltered(from: Being, b: Being): boolean {
    const physics = this.game.maybe('physics')
    if (!physics) return false
    eye.copy(from.t.position)
    eye.y += heightOf(from) * 0.8
    chest.copy(b.t.position)
    chest.y += heightOf(b) * 0.6
    return !physics.clear(eye, chest, { ignore: b.entity, accept: (e) => e !== from.entity })
  }

  /**
   * Seconds until a strike touches a point, up to `within`. Looks ahead at
   * waves that spread, beams that turn, and shapes that travel. Null if it
   * never does.
   */
  arrival(s: Strike, x: number, z: number, radius: number, within: number): number | null {
    const t = s.telegraph
    const { def } = s
    const left = t.phase === 'warning' ? t.seconds - t.time : 0
    if (left > within) return null
    const moving = t.active > 0 && (def.grow || def.spin || def.travel)
    const inside = (after: number) => {
      const live = t.live + after
      const shape = def.grow ? grown(def.area, def.grow * live) : t.area
      const yaw = t.yaw + (def.spin ?? 0) * DEG * after
      if (def.travel) {
        yawToDir(t.yaw, dir)
        point.copy(t.at).addScaledVector(dir, def.travel * after)
      } else point.copy(t.at)
      return areaDistance(shape, point, yaw, x, z) < radius * 0.5
    }
    if (inside(0)) return left
    if (!moving) return null
    const end = Math.min(within - left, t.active - t.live)
    for (let after = 0.04; after <= end; after += 0.04) if (inside(after)) return left + after
    return null
  }

  /**
   * The most pressing danger to someone standing at a point: which strike, how
   * far to safety, and how long until it lands. Used by anyone smart enough to
   * step out of a marked area.
   */
  threatTo(who: Being, x: number, z: number, within = 3): { strike: Strike; depth: number; seconds: number } | null {
    let best: { strike: Strike; depth: number; seconds: number } | null = null
    const combat = this.game.maybe('combat')
    for (const s of this.active) {
      const t = s.telegraph
      if (t.source === who.entity) continue
      const hostile =
        combat && this.crowd.get(t.source)?.body && who.body ? combat.hostile(t.source, who.entity) : s.team !== (who.body?.team ?? '')
      if (!hostile) continue
      const seconds = this.arrival(s, x, z, radiusOf(who), within)
      if (seconds === null || (best && seconds >= best.seconds)) continue
      best = { strike: s, depth: Math.max(0, -areaDistance(t.area, t.at, t.yaw, x, z)), seconds }
    }
    return best
  }
}
