import { angleDelta, approachAngle, DEG, type Entity, hypot, Player, TAU, Transform, tune, yawOf } from '@gf/core'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import type { Combat } from './combat.ts'

/** How groups share a target. */
export const crowdRules = tune('combat.crowd', {
  /** How many may attack one target at the same time, up close and from range. */
  melee: 2,
  ranged: 1,
  /** Seconds between one turn starting and the next, so blows arrive one after another. */
  gap: 0.5,
  /** An attacker the player can't see waits this long after the warning, and only this many may do it at once. */
  unseenDelay: 0.8,
  unseen: 1,
  /** Degrees to either side of where the player looks that count as in view. */
  view: 52,
  /** A turn nobody uses is given up after this many seconds. */
  patience: 2.5,
  /** One turn is good for a combo this long, in seconds. After that it's someone else's go. */
  longest: 2.6,
})

interface Turn {
  holder: Entity
  ranged: boolean
  unseen: boolean
  /** Seconds until it may be used, and seconds it has gone unused. */
  wait: number
  idle: number
  attacking: boolean
  /** Seconds since its first attack. */
  used: number
  /** Its attack is over. Another one means asking again and waiting in line. */
  spent: boolean
}

interface Front {
  turns: Turn[]
  /** Everyone who asked lately, and how long they have been waiting. */
  asking: Map<Entity, { ranged: boolean; waited: number; fresh: number }>
  gap: number
  places: Map<Entity, { angle: number; left: number }>
}

/**
 * Turn-taking. Anyone may circle a target, but only a few hold a turn to
 * attack it at any moment, and one the player can't see announces itself first.
 */
export class Crowd {
  /** Multiplies how many may attack at once. Difficulty settings write it. */
  attackers = 1
  /** Is this entity on screen? By default it goes by where the player is looking. A camera can give a better answer. */
  visible: ((e: Entity) => boolean) | null = null

  private readonly combat: Combat
  private readonly fronts = new Map<Entity, Front>()

  constructor(combat: Combat) {
    this.combat = combat
    const { events } = combat.game
    events.on('combat:attack', ({ entity }) => {
      const t = this.turnOf(entity)
      if (t) {
        t.attacking = true
        t.spent = false
        t.idle = 0
      }
    })
    events.on('combat:attackEnd', ({ entity }) => {
      const t = this.turnOf(entity)
      if (!t) return
      t.attacking = false
      t.spent = true
      // A moment's grace, so a combo can carry on.
      t.idle = Math.max(t.idle, crowdRules.patience - 0.15)
    })
    events.on('combat:stagger', ({ entity }) => this.release(entity))
    events.on('combat:death', ({ entity }) => {
      this.release(entity)
      this.fronts.delete(entity)
    })
  }

  limit(ranged: boolean) {
    return Math.max(1, Math.round((ranged ? crowdRules.ranged : crowdRules.melee) * this.attackers))
  }

  /** May this one attack now? Keep asking: turns come free as others finish. */
  request(e: Entity, target: Entity, o: { ranged?: boolean } = {}): boolean {
    const { ranged = false } = o
    const front = this.front(target)
    const mine = front.turns.find((t) => t.holder === e)
    if (mine && !mine.spent) {
      if (!mine.attacking) mine.idle = Math.min(mine.idle, crowdRules.patience * 0.5)
      return mine.wait <= 0 && mine.used < crowdRules.longest
    }
    let ask = front.asking.get(e)
    if (!ask) front.asking.set(e, (ask = { ranged, waited: 0, fresh: 0 }))
    ask.ranged = ranged
    ask.fresh = 0.25
    if (mine || front.gap > 0 || front.turns.filter((t) => t.ranged === ranged).length >= this.limit(ranged)) return false
    // Whoever has waited longest goes first, so the same two don't do all the fighting.
    for (const [o, a] of front.asking) if (o !== e && a.ranged === ranged && a.waited > ask.waited + 1e-6) return false
    const unseen = !this.sees(target, e)
    if (unseen && front.turns.filter((t) => t.unseen).length >= crowdRules.unseen) return false
    this.release(e)
    front.asking.delete(e)
    const turn: Turn = {
      holder: e,
      ranged,
      unseen,
      wait: unseen ? crowdRules.unseenDelay : 0,
      idle: 0,
      attacking: false,
      used: 0,
      spent: false,
    }
    front.turns.push(turn)
    front.gap = crowdRules.gap
    if (unseen) this.combat.game.events.emit('combat:warning', { target, attacker: e, seconds: turn.wait, ranged })
    return turn.wait <= 0
  }

  release(e: Entity) {
    for (const f of this.fronts.values()) {
      const i = f.turns.findIndex((t) => t.holder === e)
      if (i >= 0) f.turns.splice(i, 1)
    }
  }

  holds(e: Entity): boolean {
    const t = this.turnOf(e)
    return t !== undefined && t.wait <= 0
  }

  /** Everyone who holds a turn against a target. */
  attackersOf(target: Entity): Entity[] {
    return this.fronts.get(target)?.turns.map((t) => t.holder) ?? []
  }

  /**
   * Somewhere to stand at `distance` from a target, chosen so a group spreads
   * around it. Keep calling it: places shift as others come and go.
   */
  place(e: Entity, target: Entity, distance: number, out = new Vector3()): Vector3 {
    const { world } = this.combat.game
    const center = world.get(target, Transform)?.position
    if (!center) return out
    const { places } = this.front(target)
    let p = places.get(e)
    if (!p) places.set(e, (p = { angle: this.bearing(target, e), left: 0 }))
    p.left = 1
    return out.set(center.x - Math.sin(p.angle) * distance, center.y, center.z - Math.cos(p.angle) * distance)
  }

  /** @internal */
  _step(dt: number) {
    const { world } = this.combat.game
    for (const [target, f] of this.fronts) {
      if (!world.exists(target)) {
        this.fronts.delete(target)
        continue
      }
      f.gap = Math.max(0, f.gap - dt)
      for (const [e, a] of f.asking) {
        a.waited += dt
        a.fresh -= dt
        if (a.fresh <= 0) f.asking.delete(e)
      }
      f.turns = f.turns.filter((t) => {
        if (!world.exists(t.holder)) return false
        if (t.wait > 0) t.wait -= dt
        else if (!t.attacking) t.idle += dt
        if (t.attacking) t.used += dt
        return t.idle < crowdRules.patience
      })
      this.spread(target, f, dt)
    }
  }

  /** Places push each other apart, and each drifts toward where its owner already is so nobody has to cross the ring. */
  private spread(target: Entity, f: Front, dt: number) {
    for (const [e, p] of f.places) if ((p.left -= dt) <= 0 || !this.combat.game.world.exists(e)) f.places.delete(e)
    const all = [...f.places]
    const room = Math.min((TAU / Math.max(1, all.length)) * 0.85, 62 * DEG)
    for (const [e, p] of all) p.angle = approachAngle(p.angle, this.bearing(target, e), 0.7 * dt)
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i][1]
        const b = all[j][1]
        const gap = angleDelta(a.angle, b.angle)
        const lack = room - Math.abs(gap)
        if (lack <= 0) continue
        const push = Math.min(lack / 2, 2.6 * dt) * (gap >= 0 ? 1 : -1)
        a.angle -= push
        b.angle += push
      }
  }

  private bearing(target: Entity, e: Entity): number {
    const { world } = this.combat.game
    const a = world.get(target, Transform)?.position
    const b = world.get(e, Transform)?.position
    return a && b ? yawOf(b.x - a.x, b.z - a.z) : 0
  }

  private sees(target: Entity, e: Entity): boolean {
    const { world } = this.combat.game
    if (!world.has(target, Player)) return true
    if (this.visible) return this.visible(e)
    const look = world.get(target, Motor)?.intent.look
    if (!look || hypot(look.x, look.z) < 1e-3) return true
    return Math.abs(angleDelta(yawOf(look.x, look.z), this.bearing(target, e))) < crowdRules.view * DEG
  }

  private turnOf(e: Entity): Turn | undefined {
    for (const f of this.fronts.values()) {
      const t = f.turns.find((t) => t.holder === e)
      if (t) return t
    }
    return undefined
  }

  private front(target: Entity): Front {
    let f = this.fronts.get(target)
    if (!f) this.fronts.set(target, (f = { turns: [], asking: new Map(), gap: 0, places: new Map() }))
    return f
  }
}
