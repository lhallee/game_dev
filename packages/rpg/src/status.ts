import type { Element } from '@gf/core'
import { type Content, contentKind, idOf, type Made, made, type Ref, refKind } from '@gf/story'
import { type Grant, type StatSheet, visitGrants } from './stats.ts'

/**
 * A lasting condition: burning, frozen, blessed. Blows and spells build it up,
 * and at 100 it takes hold for a while.
 */
export interface StatusDef {
  id: string
  name: string
  about?: string
  icon?: string
  kind: 'buff' | 'debuff'
  element?: Element
  /** How long it lasts once it takes hold. */
  seconds: number
  /** Buildup that fades each second before it takes hold. 12 by default. */
  decay?: number
  /** What another full dose does while it lasts: start the time again, add a stack, or nothing. */
  again?: 'refresh' | 'stack' | 'ignore'
  /** Most stacks. 5 by default for those that stack. */
  stacks?: number
  /** Changes to stats while it lasts, for each stack. */
  gives?: readonly Grant[]
  /** Something that repeats while it lasts, for each stack. Shares are of full health. */
  every?: { seconds: number; damage?: number; damageShare?: number; heal?: number; healShare?: number }
  /** Happens once, as it takes hold. */
  burst?: { damage?: number; poise?: number }
  /** Soaks up this much damage first. A share is of full health. The status ends when it's used up. */
  shield?: { amount?: number; share?: number }
  /** Holds them helpless for this long as it takes hold. Bosses with a lot of poise shake it off faster. */
  stops?: number
  /** Damage they take while it lasts, compared to normal, for each stack. */
  takes?: number
  /** Ends when they're hit by this much damage at once, as ice shatters. */
  breaks?: number
  /** How fast other statuses build up meanwhile: `{ shock: 2, burn: 0 }`. */
  buildup?: Readonly<Record<string, number>>
  /** Other statuses it puts an end to as it takes hold. */
  ends?: readonly string[]
}

/** What happens when one status meets another: lightning on someone soaked, fire on someone frozen. */
export interface ReactionDef {
  id: string
  name: string
  about?: string
  /** The first is already there and the second takes hold. Order doesn't matter unless `inOrder` is set. */
  of: readonly [there: Ref<'status'>, arriving: Ref<'status'>]
  inOrder?: boolean
  damage?: number
  element?: Element
  poise?: number
  stops?: number
  /** Reaches everyone hostile within this many meters. */
  radius?: number
  /** Which of the two are used up. Both by default. */
  uses?: 'both' | 'there' | 'arriving' | 'neither'
  /** Another status that takes hold at once. */
  leaves?: Ref<'status'>
}

export const defineStatus = (status: StatusDef): Made<'status', StatusDef> => made('status', status)
export const defineReaction = (reaction: ReactionDef): Made<'reaction', ReactionDef> => made('reaction', reaction)

declare module '@gf/story' {
  interface ContentKinds {
    status: StatusDef
    reaction: ReactionDef
  }
}

// --- the ones every game can use ---

/** Statuses that spells and weapons in the engine build up by name. Define one with the same id to change it. */
export const coreStatuses: Readonly<Record<string, StatusDef>> = Object.fromEntries(
  (
    [
      {
        id: 'burn',
        name: 'Burning',
        about: 'Takes damage over time.',
        kind: 'debuff',
        element: 'fire',
        seconds: 6,
        every: { seconds: 0.5, damage: 2, damageShare: 0.003 },
        ends: ['freeze', 'wet'],
        buildup: { freeze: 0.25 },
      },
      {
        id: 'freeze',
        name: 'Frozen',
        about: 'Held in place until the ice breaks.',
        kind: 'debuff',
        element: 'frost',
        seconds: 4,
        stops: 2.4,
        breaks: 30,
        gives: [{ stat: 'moveSpeed', percent: -60 }],
        ends: ['wet'],
      },
      {
        id: 'shock',
        name: 'Shocked',
        about: 'Takes more damage.',
        kind: 'debuff',
        element: 'lightning',
        seconds: 7,
        stops: 0.5,
        takes: 1.2,
      },
      {
        id: 'wet',
        name: 'Soaked',
        about: 'Freezes and conducts easily. Hard to set alight.',
        kind: 'debuff',
        element: 'water',
        seconds: 12,
        decay: 6,
        ends: ['burn'],
        buildup: { shock: 2, freeze: 2, burn: 0.25 },
      },
      {
        id: 'poison',
        name: 'Poisoned',
        about: 'Takes damage over time and heals less.',
        kind: 'debuff',
        element: 'nature',
        seconds: 12,
        again: 'stack',
        stacks: 3,
        every: { seconds: 1, damage: 2, damageShare: 0.002 },
        gives: [{ stat: 'healing', percent: -15 }],
      },
      {
        id: 'bleed',
        name: 'Bleeding',
        about: 'Loses a share of health at once.',
        kind: 'debuff',
        element: 'physical',
        seconds: 1,
        decay: 4,
        burst: { damage: 18, poise: 15 },
        every: { seconds: 0.25, damageShare: 0.015 },
      },
      {
        id: 'slow',
        name: 'Slowed',
        kind: 'debuff',
        seconds: 4,
        gives: [
          { stat: 'moveSpeed', percent: -35 },
          { stat: 'attackSpeed', percent: -20 },
        ],
      },
      {
        id: 'weaken',
        name: 'Weakened',
        about: 'Deals less damage.',
        kind: 'debuff',
        element: 'void',
        seconds: 8,
        gives: [
          { stat: 'attack', percent: -25 },
          { stat: 'spellPower', percent: -25 },
        ],
      },
      {
        id: 'shaken',
        name: 'Shaken',
        about: 'Easy to knock off balance.',
        kind: 'debuff',
        element: 'earth',
        seconds: 8,
        gives: [{ stat: 'poise', percent: -40 }],
      },
      {
        id: 'curse',
        name: 'Cursed',
        about: 'Heals half as much, and other afflictions build up faster.',
        kind: 'debuff',
        element: 'void',
        seconds: 15,
        gives: [
          { stat: 'healing', percent: -50 },
          { stat: 'statusResist', add: -0.3 },
        ],
      },
      { id: 'regen', name: 'Regenerating', kind: 'buff', element: 'nature', seconds: 10, every: { seconds: 1, healShare: 0.02 } },
      { id: 'shield', name: 'Shielded', about: 'Soaks up damage.', kind: 'buff', element: 'light', seconds: 12, shield: { share: 0.25 } },
      {
        id: 'haste',
        name: 'Hastened',
        kind: 'buff',
        element: 'wind',
        seconds: 10,
        gives: [
          { stat: 'moveSpeed', percent: 20 },
          { stat: 'attackSpeed', percent: 15 },
          { stat: 'cooldown', percent: -20 },
        ],
      },
      {
        id: 'might',
        name: 'Mighty',
        kind: 'buff',
        seconds: 20,
        gives: [
          { stat: 'attack', percent: 20 },
          { stat: 'spellPower', percent: 20 },
        ],
      },
      {
        id: 'refreshed',
        name: 'Refreshed',
        about: 'Recovers faster.',
        kind: 'buff',
        seconds: 60,
        gives: [
          { stat: 'manaRegen', percent: 50 },
          { stat: 'hpRegen', add: 0.5 },
        ],
      },
    ] as StatusDef[]
  ).map((s) => [s.id, s]),
)

export const coreReactions: readonly ReactionDef[] = [
  {
    id: 'surge',
    name: 'Surge',
    about: 'Lightning runs through the water.',
    of: ['wet', 'shock'],
    damage: 26,
    element: 'lightning',
    poise: 30,
    stops: 1,
    radius: 4.5,
    uses: 'there',
  },
  {
    id: 'thermal-crack',
    name: 'Thermal crack',
    about: 'Fire on ice.',
    of: ['freeze', 'burn'],
    damage: 34,
    element: 'fire',
    poise: 45,
    uses: 'both',
  },
  {
    id: 'toxic-blaze',
    name: 'Toxic blaze',
    about: 'Poison catches fire.',
    of: ['poison', 'burn'],
    damage: 22,
    element: 'fire',
    radius: 3.5,
    uses: 'there',
  },
  { id: 'steam', name: 'Steam', about: 'Water on fire.', of: ['burn', 'wet'], inOrder: true, uses: 'both' },
]

contentKind('status', {
  noun: 'status',
  visit: (s, v) => {
    visitGrants(s.gives, v)
    for (const id of [...Object.keys(s.buildup ?? {}), ...(s.ends ?? [])]) v.ref('status', id)
    if (!(s.seconds > 0)) v.error(`It lasts ${s.seconds} seconds. Make it longer than 0.`)
    if (s.stacks !== undefined && s.again !== 'stack') v.warn("`stacks` only matters with `again: 'stack'`.")
    if (s.every && !(s.every.seconds > 0)) v.error('`every.seconds` has to be more than 0.')
    for (const g of s.gives ?? [])
      if ('unlock' in g || 'upgrade' in g) v.warn('A status can only change stats. Unlocks and upgrades need a skill, an item, or a boon.')
  },
  strings: (s, add) => {
    add(`status.${s.id}.name`, s.name)
    if (s.about) add(`status.${s.id}.about`, s.about)
  },
})
contentKind('reaction', {
  noun: 'reaction',
  visit: (r, v) => {
    for (const s of r.of) v.ref('status', s)
    v.ref('status', r.leaves)
  },
  strings: (r, add) => {
    add(`reaction.${r.id}.name`, r.name)
    if (r.about) add(`reaction.${r.id}.about`, r.about)
  },
})
refKind('status', { noun: 'status', known: (c) => [...Object.keys(coreStatuses), ...c.ids('status')] })

/** The statuses and reactions a game has: the engine's, with its own on top. */
export class StatusRules {
  readonly statuses = new Map<string, StatusDef>(Object.entries(coreStatuses))
  readonly reactions: ReactionDef[] = []
  constructor(content?: Content) {
    for (const s of content?.all('status') ?? []) this.statuses.set(s.id, s)
    const own = content?.all('reaction') ?? []
    this.reactions.push(...own, ...coreReactions.filter((r) => !own.some((o) => o.id === r.id)))
  }
  get(id: string): StatusDef {
    // Something only a game's code knows about still builds up and wears off.
    return this.statuses.get(id) ?? { id, name: id, kind: 'debuff', seconds: 6 }
  }
  between(there: string, arriving: string): ReactionDef | undefined {
    return this.reactions.find((r) => {
      const [a, b] = r.of.map(idOf)
      return (a === there && b === arriving) || (!r.inOrder && b === there && a === arriving)
    })
  }
}

/** Buildup and time left, in the shape `Combatant.status` uses. */
export type StatusMap = Map<string, { amount: number; active: number }>

/** The body a set of statuses acts on. */
export interface StatusHost {
  readonly map: StatusMap
  readonly sheet: StatSheet
  readonly maxHp: number
  /** Something else counts the time down, as combat does in a game. */
  readonly driven: boolean
  hurt(amount: number, element: Element, status: string, poise: number, source: number | null): void
  heal(amount: number): void
  stop(seconds: number): void
  /** A reaction went off. Reaching others nearby is up to the host. */
  react(reaction: ReactionDef, source: number | null): void
  announce(status: string, active: boolean): void
}

export interface StatusView {
  id: string
  name: string
  about: string
  kind: 'buff' | 'debuff'
  element: Element | null
  /** Seconds left, or 0 while it's still building up. */
  left: number
  seconds: number
  stacks: number
  /** 0 to 1 before it takes hold. */
  buildup: number
}

interface Extra {
  stacks: number
  /** Seconds until `every` happens next. */
  next: number
  shield: number
  source: number | null
}

/**
 * The statuses on one body. In a game, combat counts them down and this gives
 * them their effects. Alone, as in tests and simulations, it does both.
 */
export class Statuses {
  private readonly rules: StatusRules
  private readonly host: StatusHost
  private readonly extra = new Map<string, Extra>()

  constructor(rules: StatusRules, host: StatusHost) {
    this.rules = rules
    this.host = host
  }

  has(id: string): boolean {
    return (this.host.map.get(id)?.active ?? 0) > 0
  }
  stacks(id: string): number {
    return this.has(id) ? (this.extra.get(id)?.stacks ?? 1) : 0
  }
  /** Damage that shields can still soak up. */
  get shield(): number {
    let n = 0
    for (const x of this.extra.values()) n += x.shield
    return n
  }
  /** Damage taken compared to normal. */
  get takes(): number {
    let k = 1
    for (const [id] of this.extra) k *= (this.rules.get(id).takes ?? 1) ** this.stacks(id)
    return k
  }

  /** Build one up. At 100 it takes hold. Returns true if it did. */
  add(id: string, amount: number, source: number | null = null): boolean {
    const def = this.rules.get(id)
    const { map, sheet } = this.host
    let k = 1
    if (def.kind === 'debuff' && sheet.has('statusResist')) k -= sheet.get('statusResist')
    for (const [other, s] of map) if (s.active > 0) k *= this.rules.get(other).buildup?.[id] ?? 1
    if (!(amount * k > 0)) return false
    let s = map.get(id)
    if (!s) map.set(id, (s = { amount: 0, active: 0 }))
    if (s.active > 0 && def.again === 'ignore') return false
    s.amount += amount * k
    if (s.amount < 100) return false
    s.amount = 0
    this.takeHold(def, s, source)
    return true
  }
  /** Make one take hold now, whatever the resistance. For potions, blessings, and curses. */
  apply(id: string, source: number | null = null) {
    let s = this.host.map.get(id)
    if (!s) this.host.map.set(id, (s = { amount: 0, active: 0 }))
    s.amount = 0
    this.takeHold(this.rules.get(id), s, source)
  }

  private takeHold(def: StatusDef, s: { amount: number; active: number }, source: number | null) {
    const { host } = this
    const known = this.extra.get(def.id)
    if (s.active > 0 && known) {
      s.active = Math.max(s.active, def.seconds)
      known.source = source
      if (def.again === 'stack') known.stacks = Math.min(def.stacks ?? 5, known.stacks + 1)
      known.shield = Math.max(known.shield, this.shieldOf(def))
      this.give(def, known.stacks)
      return
    }
    for (const [other, o] of [...host.map]) {
      if (other === def.id || o.active <= 0) continue
      const r = this.rules.between(other, def.id)
      if (!r) continue
      const uses = r.uses ?? 'both'
      if (uses === 'both' || uses === 'there') this.end(other)
      host.react(r, source)
      if (r.leaves !== undefined) this.apply(idOf(r.leaves), source)
      if (uses === 'both' || uses === 'arriving') {
        host.map.delete(def.id)
        return
      }
    }
    for (const other of def.ends ?? []) this.end(other)
    // Whatever a reaction did may have finished them.
    host.map.set(def.id, s)
    s.active = def.seconds
    this.extra.set(def.id, { stacks: 1, next: def.every?.seconds ?? 0, shield: this.shieldOf(def), source })
    this.give(def, 1)
    host.announce(def.id, true)
    if (def.stops) host.stop(def.stops)
    if (def.burst) host.hurt(def.burst.damage ?? 0, def.element ?? 'physical', def.id, def.burst.poise ?? 0, source)
  }
  private shieldOf(def: StatusDef): number {
    return def.shield ? (def.shield.amount ?? 0) + (def.shield.share ?? 0) * this.full : 0
  }
  /** What shares are taken of. Parts of a boss that can't break have no limit to their health, and a share of that means nothing. */
  private get full(): number {
    const { maxHp } = this.host
    return Number.isFinite(maxHp) ? maxHp : 0
  }
  private give(def: StatusDef, stacks: number) {
    this.host.sheet.apply(`status:${def.id}`, def.gives ?? [], { label: def.name, scale: stacks })
  }

  /** End one early, as a cure does. */
  end(id: string) {
    const s = this.host.map.get(id)
    if (!s) return
    this.host.map.delete(id)
    if (s.active > 0) {
      this._ended(id)
      this.host.announce(id, false)
    }
  }
  /** End every affliction, or only some of them. */
  cure(ids?: readonly string[]) {
    for (const id of [...this.host.map.keys()]) if (ids ? ids.includes(id) : this.rules.get(id).kind === 'debuff') this.end(id)
  }
  clear() {
    for (const id of [...this.host.map.keys()]) this.end(id)
  }
  /** @internal Combat counted one down to nothing. */
  _ended(id: string) {
    this.extra.delete(id)
    this.host.sheet.remove(`status:${id}`)
  }

  /** Shields take what they can. Returns the damage that's left. */
  absorb(damage: number): number {
    let left = damage
    for (const [id, x] of [...this.extra]) {
      if (left <= 0) break
      if (x.shield <= 0) continue
      const n = Math.min(left, x.shield)
      x.shield -= n
      left -= n
      if (x.shield <= 0) this.end(id)
    }
    return left
  }
  /** A blow landed: ice shatters. */
  struck(damage: number) {
    for (const [id] of [...this.extra]) {
      const { breaks } = this.rules.get(id)
      if (breaks !== undefined && damage >= breaks) this.end(id)
    }
  }

  tick(dt: number) {
    for (const [id, x] of [...this.extra]) {
      const def = this.rules.get(id)
      const { every } = def
      if (!every || !this.has(id)) continue
      x.next -= dt
      // The allowance keeps the last beat from being lost to rounding.
      while (x.next <= 1e-6 && this.extra.get(id) === x) {
        x.next += every.seconds
        const { full } = this
        const damage = ((every.damage ?? 0) + (every.damageShare ?? 0) * full) * x.stacks
        const heal = ((every.heal ?? 0) + (every.healShare ?? 0) * full) * x.stacks
        if (damage > 0) this.host.hurt(damage, def.element ?? 'physical', id, 0, x.source)
        if (heal > 0) this.host.heal(heal)
      }
    }
    if (this.host.driven) return
    for (const [id, s] of [...this.host.map]) {
      if (s.active > 0) {
        s.active -= dt
        if (s.active <= 1e-6) {
          s.active = 1e-6
          this.end(id)
        }
      } else {
        s.amount -= (this.rules.get(id).decay ?? 12) * dt
        if (s.amount <= 0) this.host.map.delete(id)
      }
    }
  }

  view(say: (key: string, text: string) => string = (_, t) => t): StatusView[] {
    return [...this.host.map].map(([id, s]) => {
      const d = this.rules.get(id)
      return {
        id,
        name: say(`status.${id}.name`, d.name),
        about: d.about ? say(`status.${id}.about`, d.about) : '',
        kind: d.kind,
        element: d.element ?? null,
        left: Math.max(0, s.active),
        seconds: d.seconds,
        stacks: this.stacks(id),
        buildup: s.active > 0 ? 1 : Math.min(1, s.amount / 100),
      }
    })
  }

  save() {
    return [...this.extra].map(([id, x]) => ({ id, left: this.host.map.get(id)?.active ?? 0, stacks: x.stacks, shield: x.shield }))
  }
  load(d: ReturnType<Statuses['save']>) {
    this.clear()
    for (const s of d) {
      if (!(s.left > 0) || !this.rules.statuses.has(s.id)) continue
      const def = this.rules.get(s.id)
      this.host.map.set(s.id, { amount: 0, active: s.left })
      this.extra.set(s.id, { stacks: s.stacks, next: def.every?.seconds ?? 0, shield: s.shield, source: null })
      this.give(def, s.stacks)
      this.host.announce(s.id, true)
    }
  }
}
