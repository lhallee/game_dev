import { defineComponent, type Entity, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Body } from '@gf/physics'
import { Quaternion, Vector3 } from 'three'
import type { Combat } from './combat.ts'
import { Reaction } from './state.ts'
import { Combatant, type HitSpec, hitSpec } from './types.ts'
import { bodyOf, flat, middle } from './util.ts'

/** A place that hurts: spikes, fire pits, spinning blades. Uses the entity's own Transform. */
export interface HazardData {
  /** Half its size in meters, along its own axes. */
  half: Vector3
  hit: HitSpec
  /** Seconds before it can hurt the same body again. */
  every: number
  /** Only hurts bodies moving at least this fast, as spikes on a wall do. 0 always hurts. */
  speed: number
  on: boolean
  /** @internal Seconds left before each body can be hurt again. */
  resting: Map<Entity, number>
}

export const Hazard = defineComponent<HazardData>('Hazard', () => ({
  half: new Vector3(1, 0.5, 1),
  hit: hitSpec({ damage: 18, poise: 30, knockback: 4, blockable: false, parryable: false, dodgeable: false, tags: ['hazard'] }),
  every: 0.8,
  speed: 0,
  on: true,
  resting: new Map(),
}))

/** Blows up when it runs out of health. Give it a `Combatant` on the `object` team. */
export interface ExplosiveData {
  radius: number
  /** Force on the surroundings. See `Impact.power`. */
  power: number
  /** Seconds from breaking to exploding, so chains ripple instead of going off at once. */
  fuse: number
  hit: HitSpec
  /** Seconds left once lit. */
  lit: number | null
  by: Entity | null
}

export const Explosive = defineComponent<ExplosiveData>('Explosive', () => ({
  radius: 4,
  power: 14,
  fuse: 0.18,
  hit: hitSpec({
    damage: 45,
    element: 'fire',
    poise: 60,
    knockback: 11,
    launch: 7.5,
    hitStop: 0.08,
    shake: 0.6,
    blockable: true,
    parryable: false,
    tags: ['blast'],
  }),
  lit: null,
  by: null,
}))

const local = new Vector3()
const turn = new Quaternion()

/** Traps, barrels, and anything loose that was knocked into someone. */
export class Hazards {
  private readonly combat: Combat
  /** Loose objects in flight because of someone, and who they have hit. */
  private readonly flung = new Map<Entity, { by: Entity | null; left: number; struck: Set<Entity> }>()

  constructor(combat: Combat) {
    this.combat = combat
    const { events, world } = combat.game
    events.on('combat:death', ({ entity, killer }) => {
      const x = world.get(entity, Explosive)
      if (!x || x.lit !== null) return
      x.lit = x.fuse
      x.by = killer
    })
    events.on('world:impact', (i) => {
      if (i.power < 4 || i.source === undefined || !world.has(i.source, Combatant)) return
      const reach = i.radius + 0.6
      world.each([Body, Transform], (e, b, t) => {
        if (b.type === 'dynamic' && !world.has(e, Combatant) && t.position.distanceTo(i.at) < reach)
          this.flung.set(e, { by: i.source ?? null, left: 1.4, struck: new Set([i.source as Entity]) })
      })
    })
  }

  /** @internal */
  _step(dt: number) {
    this.traps(dt)
    this.fuses(dt)
    this.missiles(dt)
  }

  private traps(dt: number) {
    const { world } = this.combat.game
    world.each([Hazard, Transform], (_h, h, t) => {
      for (const [e, left] of h.resting) {
        if (left <= dt + 1e-6) h.resting.delete(e)
        else h.resting.set(e, left - dt)
      }
      if (!h.on) return
      const size = h.half.length()
      turn.copy(t.quaternion).invert()
      for (const e of this.combat.near(t.position, size, (e) => !h.resting.has(e))) {
        const body = bodyOf(this.combat.game, e)
        if (!body) continue
        middle(body.at, body.height, local).sub(t.position).applyQuaternion(turn)
        const inside =
          Math.abs(local.x) < h.half.x + body.radius &&
          Math.abs(local.z) < h.half.z + body.radius &&
          Math.abs(local.y) < h.half.y + body.height * 0.5
        if (!inside) continue
        const r = world.get(e, Reaction)
        const v = world.get(e, Motor)?.velocity
        if (h.speed > 0 && Math.max(v?.length() ?? 0, r?.before.length() ?? 0) < h.speed) continue
        h.resting.set(e, h.every)
        // Whoever threw someone into it gets the credit.
        const by = r?.thrown?.by ?? null
        const out = flat({ x: body.at.x - t.position.x, z: body.at.z - t.position.z }) ?? new Vector3(0, 0, 1)
        this.combat.strike(e, h.hit, { attacker: by, at: middle(body.at, body.height), direction: out })
      }
    })
  }

  private fuses(dt: number) {
    const { world } = this.combat.game
    world.each([Explosive, Transform], (e, x, t) => {
      if (x.lit === null) return
      x.lit -= dt
      if (x.lit > 1e-6) return
      x.lit = Number.POSITIVE_INFINITY
      this.explode(t.position.clone().setY(t.position.y + 0.4), x, e)
      world.destroy(e)
    })
  }

  /** Set off a blast anywhere. */
  explode(at: Vector3, x: Pick<ExplosiveData, 'radius' | 'power' | 'hit' | 'by'>, source: Entity | null) {
    const { game } = this.combat
    // Credit goes to whoever set it off, but the blast itself spares no one.
    for (const e of this.combat.near(at, x.radius, (e) => e !== source)) {
      const body = bodyOf(game, e)
      if (!body) continue
      const spec = x.hit
      const k = 1 - 0.65 * Math.min(1, middle(body.at, body.height).distanceTo(at) / (x.radius + body.radius))
      const out = flat({ x: body.at.x - at.x, z: body.at.z - at.z }) ?? new Vector3(0, 0, 1)
      if (!game.service('physics').clear(at, middle(body.at, body.height), { layers: 3, ignore: source ?? undefined })) continue
      const from = x.by !== null && this.combat.canHurt(x.by, e) ? x.by : null
      this.combat.strike(
        e,
        { ...spec, damage: spec.damage * k, poise: spec.poise * k, knockback: spec.knockback * k, launch: spec.launch * k },
        { attacker: from, at: middle(body.at, body.height), direction: out },
      )
    }
    game.service('physics').explode(at, x.radius * 1.2, x.power)
    game.events.emit('world:impact', { at, radius: x.radius, power: x.power, element: x.hit.element, source: source ?? undefined })
  }

  private missiles(dt: number) {
    const { world } = this.combat.game
    for (const [e, f] of this.flung) {
      f.left -= dt
      const b = world.get(e, Body)
      const t = world.get(e, Transform)
      const speed = b?.velocity.length() ?? 0
      if (f.left <= 0 || !b || !t || !world.exists(e)) {
        this.flung.delete(e)
        continue
      }
      if (speed < 5) continue
      for (const o of this.combat.near(t.position, 0.45, (o) => !f.struck.has(o) && (f.by === null || this.combat.canHurt(f.by, o)))) {
        f.struck.add(o)
        const heft = Math.min(3, Math.cbrt((b.rigid?.mass() ?? 10) / 8))
        const spec = hitSpec({
          damage: speed * heft * 1.2,
          poise: speed * heft * 2.5,
          knockback: speed * 0.4 * heft,
          hitStop: 0.04,
          shake: 0.12,
          tags: ['object'],
        })
        this.combat.strike(o, spec, { attacker: f.by, at: t.position.clone(), direction: b.velocity.clone().normalize() })
      }
    }
  }
}
