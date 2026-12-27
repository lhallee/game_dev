import type { HitSpec } from '@gf/combat'

/**
 * Everything one patch of ground can hold. All are 0..1 except `water`, which
 * is 1 where there's open water and 0 on land.
 */
export const CELL_CHANNELS = ['heat', 'char', 'frost', 'wet', 'growth', 'press', 'fuel', 'water', 'metal', 'charge', 'steam'] as const
export type CellChannel = (typeof CELL_CHANNELS)[number]
export type Cell = Record<CellChannel, number>
type Amounts = Partial<Record<CellChannel, number>>

/**
 * What happens when things meet in one place. Rates are per second at full
 * strength, and nothing is ever used up beyond what's there, so a reaction
 * that turns frost into water makes exactly as much water as it melts.
 */
export interface Reaction {
  id: string
  /** Happens only where each of these is at least this much. */
  needs: Amounts
  /** Doesn't happen where any of these is above this much. */
  unless?: Amounts
  /** Change per second. Negative uses it up. */
  change: Amounts
  /** `least` (the default) goes as fast as the scarcest ingredient allows. `flat` always runs at full speed. */
  speed?: 'least' | 'flat'
  /** Tell effects and sound about it. */
  announce?: boolean
  /** For what a table can't say. Runs after `change`. */
  run?(cell: Cell, dt: number): void
}

/** Something that travels from a patch to its neighbors. */
export interface Spread {
  id: string
  spreads: CellChannel
  /** A patch passes it on once it holds this much. */
  from: number
  /** How readily a neighbor takes it: `base` plus these weights times what the neighbor holds, kept within 0..1. */
  into: Amounts & { base?: number }
  /** How fast a willing neighbor fills, per second. */
  rate: number
  /** Share that survives each step outward. Below 1, it dies out with distance. */
  keep?: number
  /** How much wind carries it, 0..1. */
  wind?: number
  /** Positive climbs hills faster, negative runs down them. */
  slope?: number
}

/** What a patch of ground does to someone standing on it. */
export interface Contact {
  id: string
  needs: Amounts
  /** Seconds between hits. */
  every?: number
  /** Damage and the rest, scaled by how strongly the first needed channel is present. */
  hit?: Partial<HitSpec>
  /** Buildup of status effects per second. */
  status?: { name: string; amount: number }[]
  /** Speed multiplier while standing here. */
  slow?: number
  /** Loss of grip, 0..1. Ice is about 0.9. */
  slip?: number
}

export const reactions = new Map<string, Reaction>()
export const spreads = new Map<string, Spread>()
export const contacts = new Map<string, Contact>()

/** Add or replace a rule. Games use this to teach the world new chemistry. */
export function defineReaction<T extends Reaction | Spread>(r: T): T {
  if ('spreads' in r) spreads.set(r.id, r)
  else reactions.set(r.id, r)
  version++
  return r
}
/** Remove a rule by id. */
export function removeReaction(id: string) {
  if (reactions.delete(id) || spreads.delete(id)) version++
}
export function defineContact(c: Contact): Contact {
  contacts.set(c.id, c)
  return c
}

// --- the same rules, packed for the inner loop ---

/** Pairs of channel index and number, laid flat. */
type Pairs = number[]
export interface CompiledReaction {
  id: string
  /** Bits of the channels that must be present at all. */
  mask: number
  needs: Pairs
  unless: Pairs
  change: Pairs
  flat: boolean
  announce: boolean
  run?: Reaction['run']
}
export interface CompiledSpread {
  channel: number
  from: number
  base: number
  into: Pairs
  rate: number
  keep: number
  wind: number
  slope: number
}

let version = 1
const pairs = (o: Amounts | undefined): Pairs =>
  Object.entries(o ?? {}).flatMap(([name, v]) => {
    const c = CELL_CHANNELS.indexOf(name as CellChannel)
    return c < 0 || v === undefined ? [] : [c, v]
  })

/** @internal Pass the last result back to avoid work when nothing changed. */
export function compileRules(last?: { version: number; reactions: CompiledReaction[]; spreads: CompiledSpread[] }) {
  if (last?.version === version) return last
  return {
    version,
    reactions: [...reactions.values()].map(
      (r): CompiledReaction => ({
        id: r.id,
        mask: pairs(r.needs).reduce((m, c, i) => (i % 2 ? m : m | (1 << c)), 0),
        needs: pairs(r.needs),
        unless: pairs(r.unless),
        change: pairs(r.change),
        flat: r.speed === 'flat',
        announce: r.announce ?? false,
        run: r.run,
      }),
    ),
    spreads: [...spreads.values()].map(
      (s): CompiledSpread => ({
        channel: CELL_CHANNELS.indexOf(s.spreads),
        from: s.from,
        base: s.into.base ?? 0,
        into: pairs(s.into),
        rate: s.rate,
        keep: s.keep ?? 1,
        wind: s.wind ?? 0,
        slope: s.slope ?? 0,
      }),
    ),
  }
}

// --- what travels ---

defineReaction({
  id: 'fire-spreads',
  spreads: 'heat',
  from: 0.32,
  into: { fuel: 1, growth: 0.7, wet: -1.9, frost: -1.6, water: -9, char: -0.5 },
  rate: 0.36,
  wind: 1,
  slope: 1.4,
})
defineReaction({
  id: 'ice-creeps',
  spreads: 'frost',
  from: 0.5,
  into: { wet: 0.9, water: 1, heat: -4 },
  rate: 1.5,
  keep: 0.984,
})
defineReaction({
  id: 'roots-creep',
  spreads: 'growth',
  from: 0.6,
  into: { base: 0.25, wet: 0.6, heat: -5, frost: -1.5, water: -9, char: 0.2 },
  rate: 0.16,
  keep: 0.93,
})

// --- what meets what ---

defineReaction({ id: 'fire-boils-water', needs: { heat: 0.05, wet: 0.04 }, change: { heat: -2.6, wet: -2.2, steam: 1.8 }, announce: true })
defineReaction({
  id: 'fire-melts-frost',
  needs: { heat: 0.05, frost: 0.03 },
  change: { heat: -2.4, frost: -2.8, wet: 1.2, steam: 0.7 },
  announce: true,
})
defineReaction({ id: 'water-drowns-fire', needs: { heat: 0.02, water: 1 }, change: { heat: -4, steam: 1.6 }, announce: true })
defineReaction({ id: 'frost-locks-water', needs: { frost: 0.2, wet: 0.05 }, unless: { heat: 0.1 }, change: { wet: -0.5, frost: 0.25 } })
defineReaction({ id: 'growth-heals-char', needs: { growth: 0.1, char: 0.01 }, unless: { heat: 0.1 }, change: { char: -0.35, fuel: 0.2 } })
defineReaction({ id: 'growth-drinks', needs: { growth: 0.05, wet: 0.1 }, unless: { heat: 0.05 }, change: { wet: -0.1, growth: 0.12 } })
defineReaction({ id: 'growth-burns', needs: { heat: 0.2, growth: 0.02 }, change: { growth: -0.4, heat: 0.8, char: 0.2 }, announce: true })
defineReaction({ id: 'frost-wilts', needs: { frost: 0.6, growth: 0.02 }, change: { growth: -0.06 } })

// --- what it does to people ---

defineContact({
  id: 'burning-ground',
  needs: { heat: 0.35 },
  every: 0.5,
  hit: { damage: 7, element: 'fire', poise: 0, knockback: 0, hitStop: 0, shake: 0, blockable: false, parryable: false, tags: ['ground'] },
  status: [{ name: 'burn', amount: 45 }],
})
defineContact({ id: 'ice', needs: { frost: 0.45 }, slip: 0.88, status: [{ name: 'freeze', amount: 6 }] })
defineContact({ id: 'puddle', needs: { wet: 0.35 }, status: [{ name: 'wet', amount: 60 }] })
defineContact({ id: 'open-water', needs: { water: 1 }, status: [{ name: 'wet', amount: 200 }] })
defineContact({
  id: 'live-ground',
  needs: { charge: 0.2 },
  every: 0.45,
  hit: {
    damage: 8,
    element: 'lightning',
    poise: 14,
    knockback: 0,
    hitStop: 0.03,
    shake: 0.05,
    blockable: false,
    parryable: false,
    dodgeable: false,
    tags: ['ground'],
  },
  status: [{ name: 'shock', amount: 60 }],
})
defineContact({ id: 'tangled', needs: { growth: 0.55 }, slow: 0.62 })
