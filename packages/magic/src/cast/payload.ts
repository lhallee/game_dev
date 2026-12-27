import { type HitEvent, type HitSpec, hitSpec } from '@gf/combat'
import type { Element, Entity } from '@gf/core'
import { Vector3 } from 'three'
import type { CellChannel } from '../elements/table.ts'
import type { Cue } from '../stage/cue.ts'
import type { Cast } from './cast.ts'
import type { Delivery } from './deliver.ts'

/**
 * What a spell does where it lands: to people, to the ground, and to
 * everything built or growing there. Lengths grow with the spell's size, and
 * amounts with its power.
 */
export interface Payload {
  /** Meters. Leave out to touch only what was hit. */
  radius?: number
  /** A blow to every enemy in the radius. The element and tags are filled in from the spell. */
  hit?: Partial<HitSpec>
  /** Share of the damage lost at the rim, 0..1. */
  falloff?: number
  /** Allies are hurt too. The caster never is. */
  everyone?: boolean
  /** Buildup of the element's own status: burning, freezing, shock, and so on. */
  status?: number
  /**
   * How strongly the element marks the ground, 0..1: fire burns, frost
   * freezes, water soaks, nature grows, lightning runs through anything wet.
   */
  mark?: number
  /** Radius of the mark, if it differs from `radius`. */
  markRadius?: number
  /** Other changes to the ground. */
  ground?: Partial<Record<CellChannel, number>> & { push?: 'out' }
  /** Force on the world in m/s: 5 rocks a barrel, 15 breaks a fence, 40 levels a house. */
  impact?: number
  /** Dig a hole: radius and depth in meters. */
  crater?: [radius: number, depth: number]
  /** Wind strength. Carries fire and clears smoke and fog. */
  gust?: number
  /** Health given to allies in the radius, the caster included. */
  heal?: number
  /** Effects, sound, and camera, placed where it lands. */
  show?: Cue[]
  /** More deliveries that start where it landed. */
  then?: Delivery[]
  run?(cast: Cast, landing: Landing): void
}

/** One landing of a payload. */
export interface Landing {
  at: Vector3
  /** Which way it was travelling. */
  direction: Vector3
  /** Surface normal, when it hit something solid. */
  normal: Vector3
  /** The body it touched directly. */
  target: Entity | null
  /** Who gets the credit. Differs from the caster after a reflection. */
  owner: Entity
  /** Multiplies damage and force: ticks, bounces, and falloff along a chain. */
  strength: number
  /** Goes through wards. */
  unstoppable: boolean
  hits: HitEvent[]
}

/** The status each element builds up, by name. `@gf/rpg` defines what they do. */
export const elementStatus: Partial<Record<Element, string>> = {
  fire: 'burn',
  frost: 'freeze',
  lightning: 'shock',
  water: 'wet',
  nature: 'snare',
  void: 'hollow',
  light: 'dazzle',
}

const UP = new Vector3(0, 1, 0)

/** Apply a payload at a point. Everything a spell does to the world goes through here. */
export function land(cast: Cast, p: Payload, at: Vector3, o: Partial<Omit<Landing, 'at' | 'hits'>> = {}): Landing {
  const { magic, scale } = cast
  const landing: Landing = {
    at: at.clone(),
    direction: (o.direction ?? cast.direction).clone(),
    normal: (o.normal ?? UP).clone(),
    target: o.target ?? null,
    owner: o.owner ?? cast.caster,
    strength: o.strength ?? 1,
    unstoppable: o.unstoppable ?? false,
    hits: [],
  }
  const power = cast.power * landing.strength
  const radius = (p.radius ?? 0) * scale

  if (p.hit || p.status) landing.hits = strikeAll(cast, p, landing, radius, power)
  if (p.heal) magic.healAround(landing.owner, at, radius, p.heal * power)
  if (p.mark) mark(cast, at, (p.markRadius ?? p.radius ?? 1) * scale, p.mark, landing)
  if (p.ground) magic.paint(at.x, at.z, Math.max(radius, 0.6), p.ground, landing.owner)
  if (p.gust) magic.gust(at, Math.max(radius, 2), landing.direction, p.gust * power, landing.owner)
  if (p.impact)
    magic.impact({
      at: landing.at,
      radius: Math.max(radius, 0.8),
      power: p.impact * power ** 0.6,
      element: cast.element,
      source: landing.owner,
      direction: p.radius ? undefined : landing.direction,
    })
  if (p.crater) magic.crater(at, p.crater[0] * scale, p.crater[1] * scale)
  // A lingering spell leaves a patch of its element wherever it lands with some force.
  if (cast.mods.linger > 0 && (p.radius || p.mark) && landing.strength > 0.3 && cast.mayLinger(at))
    magic.linger(cast, landing, Math.max(1.6, radius * 0.7))
  for (const c of p.show ?? []) magic.stage.cue(cast, c, landing)
  if (p.then) cast.branch(landing).deliver(p.then)
  p.run?.(cast, landing)
  return landing
}

function strikeAll(cast: Cast, p: Payload, l: Landing, radius: number, power: number): HitEvent[] {
  const { magic } = cast
  const combat = magic.combat
  if (!combat) return []
  const own = elementStatus[cast.element]
  const damage = (p.hit?.damage ?? 0) * power
  const spec = hitSpec({
    poise: (p.hit?.damage ?? 0) * 0.8,
    knockback: radius > 0 ? 4 : 2,
    ...p.hit,
    damage,
    element: p.hit?.element === undefined || p.hit.element === cast.spell.element ? cast.element : p.hit.element,
    status: [...(p.hit?.status ?? []), ...(p.status && own ? [{ name: own, amount: p.status * Math.min(1.5, l.strength) }] : [])],
    tags: ['spell', cast.spell.id, ...(l.unstoppable ? ['unstoppable'] : []), ...(cast.spell.tags ?? []), ...(p.hit?.tags ?? [])],
  })
  const out: HitEvent[] = []
  if (l.target !== null && (p.everyone || combat.hostile(l.owner, l.target))) {
    const h = combat.strike(l.target, spec, { attacker: l.owner, at: l.at.clone(), direction: l.direction.clone() })
    if (h) out.push(h)
  }
  if (radius <= 0) return out
  for (const e of combat.near(l.at, radius)) {
    if (e === l.target || e === l.owner || (!p.everyone && !combat.hostile(l.owner, e))) continue
    const b = magic.bodyOf(e)
    if (!b) continue
    const away = new Vector3(b.x - l.at.x, 0, b.z - l.at.z)
    const dist = Math.max(0, away.length() - b.radius)
    if (away.lengthSq() < 1e-6) away.copy(l.direction).setY(0)
    if (away.lengthSq() < 1e-6) away.set(0, 0, 1)
    const fade = 1 - (p.falloff ?? 0) * Math.min(1, dist / radius)
    const h = combat.strike(
      e,
      { ...spec, damage: damage * fade, knockback: spec.knockback * (0.5 + 0.5 * fade), launch: spec.launch * (0.5 + 0.5 * fade) },
      { attacker: l.owner, at: new Vector3(b.x, b.y + b.height * 0.55, b.z), direction: away.normalize() },
    )
    if (h) out.push(h)
  }
  return out
}

/** Leave the element's own mark on the ground. */
export function mark(cast: Cast, at: Vector3, radius: number, amount: number, l?: Landing) {
  const { magic } = cast
  const by = l?.owner ?? cast.caster
  // Something bursting high in the air doesn't touch the ground.
  if (at.y - magic.surfaceAt(at.x, at.z, at.y) > radius + 1) return
  switch (cast.element) {
    case 'fire':
      return magic.paint(at.x, at.z, radius, { heat: amount, char: amount * 0.35, push: 'out' }, by)
    case 'frost':
      return magic.paint(at.x, at.z, radius, { frost: amount }, by)
    case 'water':
      return magic.paint(at.x, at.z, radius, { wet: amount, press: amount * 0.3 }, by)
    case 'nature':
      return magic.paint(at.x, at.z, radius, { growth: amount, char: -amount * 0.5 }, by)
    case 'lightning':
      magic.shock(at, amount, Math.max(6, radius * 5), by)
      return
    case 'wind':
      return magic.gust(at, radius, l?.direction ?? cast.direction, amount, by)
    case 'light':
      return magic.paint(at.x, at.z, radius, { char: -amount * 0.4, frost: -amount * 0.5 }, by)
    default:
      return magic.paint(
        at.x,
        at.z,
        radius,
        { char: cast.element === 'void' ? amount * 0.6 : 0, press: amount, growth: -amount * 0.5, push: 'out' },
        by,
      )
  }
}
