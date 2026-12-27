import type { Element } from '@gf/core'
import { type Condition, contentKind, type Made, made, refKind } from '@gf/story'

export interface StatDef {
  name: string
  about?: string
  /** Value at level 1. */
  base: number
  /** Added for each level after the first, or a function of the level that gives the whole growth. */
  perLevel?: number | ((level: number) => number)
  /** Adds to the base from other stats: `{ strength: 2 }` is 2 for each point of strength. */
  from?: Readonly<Record<string, number>>
  min?: number
  max?: number
  /** Past this value, each further point is worth only a share: `{ above: 100, worth: 0.5 }`. */
  soft?: { above: number; worth: number }
  /** Round to whole numbers. */
  whole?: boolean
  /** How to write it: 5, 5%, or 5 seconds. Percent stats hold fractions: 0.05 is 5%. */
  as?: 'number' | 'percent' | 'seconds' | 'per-second'
  /** Heading on the character screen. */
  group?: string
}

/** A change to one stat. `add` is points, `percent` is percentage points of a shared pool, and `times` multiplies on its own. */
export type Modifier =
  | { stat: string; add: number }
  | { stat: string; percent: number }
  | { stat: string; times: number }
  /** Forces the stat to this value, whatever else applies. The highest wins if several do. */
  | { stat: string; set: number }

/** A modifier whose size is decided when an item is made. */
export interface Roll {
  stat: string
  roll: readonly [low: number, high: number]
  as: 'add' | 'percent'
}

/**
 * What a skill, item, set, boon, status, or mastery gives. Every source uses
 * the same shape, so the character sheet can explain where each number is from.
 */
export type Grant =
  | Modifier
  /** Opens up a spell, a move, a recipe, or anything else the game knows by name. */
  | { unlock: 'spell' | 'move' | 'recipe' | (string & {}); id: string }
  /** Improves something already known. `with` names the improvement; the package that owns it knows what it does. */
  | { upgrade: 'spell' | 'move' | (string & {}); id: string; with: string }
  /** Something only the game's own code understands. */
  | { custom: string; [detail: string]: unknown }

export const isModifier = (g: Grant | Roll): g is Modifier => 'stat' in g && !('roll' in g)

/**
 * A set of stats, and typed ways to change and ask about them.
 *
 *   export const stats = defineStats({ ...coreStats, insight: { name: 'Insight', base: 2 } })
 *   gives: [stats.add('attack', 8), stats.percent('maxHp', 10)]
 */
export class StatBook<S extends Record<string, StatDef> = Record<string, StatDef>> {
  readonly id: string
  readonly defs: S
  constructor(defs: S) {
    this.defs = defs
    this.id = Object.keys(defs)
      .filter((k) => !(k in coreStats))
      .join(',')
  }
  /** Points added to the base, before any percentages. */
  add(stat: keyof S & string, points: number): Modifier {
    return { stat, add: points }
  }
  /** Percentage points. They add up with each other first, so two of 10% make 20%. */
  percent(stat: keyof S & string, points: number): Modifier {
    return { stat, percent: points }
  }
  /** Multiplies everything so far. Rare and strong: two of 1.5 make 2.25. */
  times(stat: keyof S & string, factor: number): Modifier {
    return { stat, times: factor }
  }
  set(stat: keyof S & string, value: number): Modifier {
    return { stat, set: value }
  }
  /** For affixes: a number between these, chosen when the item is made. */
  roll(stat: keyof S & string, range: readonly [low: number, high: number], as: 'add' | 'percent' = 'add'): Roll {
    return { stat, roll: range, as }
  }
  atLeast(stat: (keyof S & string) | 'level', n: number): Condition {
    return { stat, atLeast: n }
  }
}

type ElementStats = { [E in Element as `${E}Bonus` | `${E}Resist`]: StatDef }
const elements: readonly Element[] = ['physical', 'fire', 'frost', 'lightning', 'wind', 'water', 'earth', 'nature', 'light', 'void']
const elementStats = Object.fromEntries(
  elements.flatMap((e) => {
    const name = e[0].toUpperCase() + e.slice(1)
    return [
      [`${e}Bonus`, { name: `${name} damage`, base: 0, as: 'percent', group: 'elements', max: 3 }],
      [`${e}Resist`, { name: `${name} resistance`, base: 0, as: 'percent', group: 'elements', min: -1, max: 0.8 }],
    ]
  }),
) as ElementStats

/** The stats that combat, magic, and movement understand. Games add their own beside them. */
export const coreStats = {
  maxHp: { name: 'Health', base: 100, perLevel: 9, whole: true, min: 1, group: 'vitals' },
  hpRegen: { name: 'Health recovery', base: 0, as: 'per-second', group: 'vitals' },
  maxMana: { name: 'Mana', base: 100, perLevel: 4, whole: true, min: 0, group: 'vitals' },
  manaRegen: { name: 'Mana recovery', base: 8, perLevel: 0.2, as: 'per-second', group: 'vitals' },

  attack: { name: 'Attack', about: 'Strength of weapon blows.', base: 10, perLevel: 1, group: 'offense' },
  spellPower: { name: 'Spell power', about: 'Strength of magic.', base: 10, perLevel: 1, group: 'offense' },
  critChance: { name: 'Critical chance', base: 0.05, as: 'percent', min: 0, max: 0.75, group: 'offense' },
  critDamage: { name: 'Critical damage', base: 1.5, as: 'percent', min: 1, group: 'offense' },
  attackSpeed: {
    name: 'Attack speed',
    about: 'How fast weapons swing.',
    base: 1,
    as: 'percent',
    min: 0.5,
    max: 1.8,
    soft: { above: 1.4, worth: 0.5 },
    group: 'offense',
  },
  cooldown: {
    name: 'Cooldowns',
    about: 'How long spells take to come back. Lower is faster.',
    base: 1,
    as: 'percent',
    min: 0.4,
    group: 'offense',
  },
  /** Share of damage dealt that returns as health. */
  lifesteal: { name: 'Life steal', base: 0, as: 'percent', max: 0.3, group: 'offense' },

  defense: { name: 'Defense', about: 'Softens every kind of blow.', base: 0, perLevel: 0.6, min: 0, group: 'defense' },
  poise: { name: 'Poise', about: 'How hard it is to knock you off balance.', base: 40, perLevel: 0.5, group: 'defense' },
  statusResist: {
    name: 'Fortitude',
    about: 'Slows the buildup of burns, frost, poison, and the like.',
    base: 0,
    as: 'percent',
    min: -1,
    max: 0.8,
    group: 'defense',
  },
  healing: { name: 'Healing received', base: 1, as: 'percent', min: 0, group: 'defense' },

  moveSpeed: { name: 'Speed', base: 1, as: 'percent', min: 0.3, max: 1.6, soft: { above: 1.35, worth: 0.5 }, group: 'travel' },
  luck: { name: 'Luck', about: 'Better finds.', base: 0, as: 'percent', min: 0, group: 'travel' },
  xpGain: { name: 'Experience gained', base: 1, as: 'percent', min: 0, group: 'travel' },
  goldGain: { name: 'Coin found', base: 1, as: 'percent', min: 0, group: 'travel' },
  carry: { name: 'Carrying capacity', base: 60, perLevel: 1, group: 'travel' },
  ...elementStats,
} as const satisfies Record<string, StatDef>
export type CoreStat = keyof typeof coreStats

/** Declare the stats this game uses. Start from `...coreStats` to keep the ones the engine knows. */
export function defineStats<const S extends Record<string, StatDef>>(stats: S): Made<'stats', StatBook<S>> {
  return made('stats', new StatBook(stats))
}

declare module '@gf/story' {
  interface ContentKinds {
    stats: StatBook<any>
  }
}
contentKind('stats', {
  noun: 'stat list',
  visit: (book, v) => {
    const defs = book.defs as Record<string, StatDef>
    for (const [id, d] of Object.entries(defs)) {
      v.at(id, () => {
        for (const other of Object.keys(d.from ?? {})) v.ref('stat', other)
        if (d.min !== undefined && d.max !== undefined && d.min > d.max)
          v.error(`The least it can be (${d.min}) is more than the most (${d.max}).`)
        if (dependsOn(defs, id, id)) v.error(`"${id}" is worked out from itself, by way of its \`from\`.`)
      })
    }
  },
  strings: (book, add) => {
    for (const [id, d] of Object.entries(book.defs as Record<string, StatDef>)) {
      add(`stat.${id}.name`, d.name)
      if (d.about) add(`stat.${id}.about`, d.about)
    }
  },
})
refKind('stat', {
  noun: 'stat',
  known: (c) => [
    'level',
    ...Object.keys(coreStats),
    ...c.all('stats').flatMap((b) => Object.keys(b.defs)),
    ...c.all('facts').flatMap((b) => Object.keys(b.specs)),
  ],
  name: (c, id) => {
    if (id === 'level') return 'Level'
    const own = c.all('stats').find((b) => id in b.defs)?.defs as Record<string, StatDef> | undefined
    return (own?.[id] ?? (coreStats as Record<string, StatDef>)[id])?.name
  },
})

function dependsOn(defs: Record<string, StatDef>, from: string, target: string, seen = new Set<string>()): boolean {
  for (const next of Object.keys(defs[from]?.from ?? {})) {
    if (next === target) return true
    if (seen.has(next)) continue
    seen.add(next)
    if (dependsOn(defs, next, target, seen)) return true
  }
  return false
}

interface Source {
  id: string
  label: string
  modifiers: Modifier[]
  /** Seconds left, or Infinity. */
  left: number
  /** Multiplies its size, for stacks and ranks. */
  scale: number
}

/** Where a number comes from, line by line. */
export interface Breakdown {
  stat: string
  name: string
  total: number
  /** The total as the player should see it. */
  text: string
  lines: { label: string; text: string; value: number }[]
}

/**
 * A character's stats and everything that changes them.
 *
 * A value is worked out in this order:
 *   (base + growth + stats it depends on + points) × (1 + percentages) × multipliers,
 *   then any fixed value, the soft cap, and the limits.
 */
export class StatSheet {
  readonly defs: Readonly<Record<string, StatDef>>
  private readonly sources = new Map<string, Source>()
  private readonly cache = new Map<string, number>()
  private readonly watchers = new Set<() => void>()
  private _level: number

  constructor(defs: Readonly<Record<string, StatDef>> = coreStats, level = 1) {
    this.defs = defs
    this._level = level
  }

  get level() {
    return this._level
  }
  set level(n: number) {
    if (n === this._level) return
    this._level = n
    this.changed()
  }

  get(stat: CoreStat | (string & {})): number {
    const known = this.cache.get(stat)
    if (known !== undefined) return known
    const v = this.compute(stat).total
    this.cache.set(stat, v)
    return v
  }
  has(stat: string): boolean {
    return stat in this.defs
  }

  /**
   * Apply everything one source gives. Applying the same source again replaces
   * what it gave before, so equipment and statuses can simply re-apply.
   */
  apply(source: string, grants: readonly Grant[], o: { label?: string; seconds?: number; scale?: number } = {}) {
    const modifiers = grants.filter(isModifier)
    if (modifiers.length === 0) {
      this.remove(source)
      return
    }
    for (const m of modifiers)
      if (!(m.stat in this.defs))
        throw new Error(`"${o.label ?? source}" changes the stat "${m.stat}", which isn't defined. Add it with defineStats.`)
    this.sources.set(source, {
      id: source,
      label: o.label ?? source,
      modifiers,
      left: o.seconds ?? Number.POSITIVE_INFINITY,
      scale: o.scale ?? 1,
    })
    this.changed()
  }
  remove(source: string): boolean {
    const had = this.sources.delete(source)
    if (had) this.changed()
    return had
  }
  /** Remove every source whose id starts with this. */
  removeAll(prefix: string) {
    let had = false
    for (const id of [...this.sources.keys()]) if (id.startsWith(prefix)) had = this.sources.delete(id) || had
    if (had) this.changed()
  }
  hasSource(source: string): boolean {
    return this.sources.has(source)
  }
  /** Count down temporary sources. */
  tick(dt: number) {
    let had = false
    for (const [id, s] of this.sources) {
      if (s.left === Number.POSITIVE_INFINITY) continue
      s.left -= dt
      if (s.left <= 0) had = this.sources.delete(id) || had
    }
    if (had) this.changed()
  }

  /** What the stat would be if a source were added, replaced, or (with no grants) removed. */
  preview(changes: { source: string; grants: readonly Grant[]; scale?: number }[], stats: readonly string[]): Record<string, number> {
    const trial = new StatSheet(this.defs, this._level)
    for (const [id, s] of this.sources) trial.sources.set(id, s)
    for (const c of changes) {
      trial.sources.delete(c.source)
      if (c.grants.length) trial.apply(c.source, c.grants, { scale: c.scale })
    }
    return Object.fromEntries(stats.map((s) => [s, trial.get(s)]))
  }

  /** Show the work: each source and what it contributes. */
  explain(stat: CoreStat | (string & {})): Breakdown {
    const { total, lines } = this.compute(stat)
    return { stat, name: this.defs[stat].name, total, text: formatStat(this.defs[stat], total), lines }
  }

  onChange(fn: () => void): () => void {
    this.watchers.add(fn)
    return () => this.watchers.delete(fn)
  }

  private changed() {
    this.cache.clear()
    for (const fn of [...this.watchers]) fn()
  }

  private compute(stat: string): { total: number; lines: Breakdown['lines'] } {
    const d = this.defs[stat]
    if (!d) throw new Error(`There is no stat called "${stat}". Known stats: ${Object.keys(this.defs).join(', ')}.`)
    const lines: Breakdown['lines'] = [{ label: 'Base', text: formatStat(d, d.base), value: d.base }]
    let points = d.base
    const more = (label: string, value: number) => {
      if (value === 0) return
      points += value
      lines.push({ label, text: signed(d, value), value })
    }
    if (this._level > 1 && d.perLevel !== undefined) {
      more(`Level ${this._level}`, typeof d.perLevel === 'number' ? d.perLevel * (this._level - 1) : d.perLevel(this._level))
    }
    for (const [other, k] of Object.entries(d.from ?? {})) more(this.defs[other]?.name ?? other, this.get(other) * k)

    let percent = 0
    let times = 1
    let fixed: number | null = null
    let fixedBy = ''
    const after: Breakdown['lines'] = []
    for (const s of this.sources.values()) {
      for (const m of s.modifiers) {
        if (m.stat !== stat) continue
        if ('add' in m) more(s.label, m.add * s.scale)
        else if ('percent' in m) {
          const share = m.percent * s.scale
          percent += share
          after.push({ label: s.label, text: `${share >= 0 ? '+' : '−'}${trim(Math.abs(share))}%`, value: share })
        } else if ('times' in m) {
          const k = m.times ** s.scale
          times *= k
          after.push({ label: s.label, text: `×${trim(k)}`, value: k })
        } else if (fixed === null || m.set > fixed) {
          fixed = m.set
          fixedBy = s.label
        }
      }
    }
    lines.push(...after)
    let total = points * Math.max(0, 1 + percent / 100) * times
    if (fixed !== null) {
      total = fixed
      lines.push({ label: fixedBy, text: `fixed at ${formatStat(d, fixed)}`, value: fixed })
    }
    if (d.soft && total > d.soft.above) {
      const lost = (total - d.soft.above) * (1 - d.soft.worth)
      total -= lost
      lines.push({ label: `Less effective above ${formatStat(d, d.soft.above)}`, text: signed(d, -lost), value: -lost })
    }
    if (d.max !== undefined && total > d.max) {
      total = d.max
      lines.push({ label: 'Highest possible', text: formatStat(d, d.max), value: d.max })
    }
    if (d.min !== undefined && total < d.min) {
      total = d.min
      lines.push({ label: 'Lowest possible', text: formatStat(d, d.min), value: d.min })
    }
    if (d.whole) total = Math.round(total)
    return { total, lines }
  }

  /** @internal Temporary sources, for saves. Lasting ones are rebuilt from what the character owns. */
  _saveTimed() {
    return [...this.sources.values()].filter((s) => s.left !== Number.POSITIVE_INFINITY)
  }
  /** @internal Replaces every temporary source. */
  _loadTimed(list: Source[]) {
    for (const [id, s] of this.sources) if (s.left !== Number.POSITIVE_INFINITY) this.sources.delete(id)
    for (const s of list) if (s.modifiers.every((m) => m.stat in this.defs)) this.sources.set(s.id, { ...s })
    this.changed()
  }
}

const trim = (n: number) => String(Math.round(n * 100) / 100)

/** Write a stat the way players read it: `0.05` as "5%". */
export function formatStat(d: StatDef, value: number): string {
  if (d.as === 'percent') return `${trim(value * 100)}%`
  if (d.as === 'seconds') return `${trim(value)} s`
  if (d.as === 'per-second') return `${trim(value)}/s`
  return d.whole ? String(Math.round(value)) : trim(value)
}
const signed = (d: StatDef, value: number) => `${value >= 0 ? '+' : '−'}${formatStat(d, Math.abs(value))}`

/** One line for a tooltip: "+8 Attack", "+10% Health", "Unlocks storm step". */
export function describeGrant(
  g: Grant | Roll,
  defs: Readonly<Record<string, StatDef>> = coreStats,
  scale = 1,
  nameOf: (kind: string, id: string) => string = (_, id) => id,
): string {
  if ('unlock' in g) return `Unlocks ${nameOf(g.unlock as string, g.id as string)}`
  if ('upgrade' in g) return `Improves ${nameOf(g.upgrade as string, g.id as string)}`
  if ('custom' in g) return typeof g.text === 'string' ? g.text : ''
  const d = defs[g.stat] ?? { name: g.stat, base: 0 }
  if ('roll' in g) {
    const [lo, hi] = g.roll
    return g.as === 'percent' ? `+${trim(lo)}–${trim(hi)}% ${d.name}` : `+${formatStat(d, lo)}–${formatStat(d, hi)} ${d.name}`
  }
  if ('add' in g) return `${signed(d, g.add * scale)} ${d.name}`
  if ('percent' in g) return `${g.percent * scale >= 0 ? '+' : '−'}${trim(Math.abs(g.percent * scale))}% ${d.name}`
  if ('times' in g) return `×${trim(g.times ** scale)} ${d.name}`
  return `${d.name} is ${formatStat(d, g.set)}`
}

/** Shared by everything that gives grants: check that the stats they mention exist. */
export function visitGrants(grants: readonly (Grant | Roll)[] | undefined, v: import('@gf/story').Visitor) {
  for (const g of grants ?? []) {
    if ('stat' in g) {
      v.ref('stat', g.stat as string)
      if ('roll' in g && (g.roll as readonly number[])[0] > (g.roll as readonly number[])[1])
        v.error(`The range for "${g.stat}" is backward: ${(g.roll as readonly number[]).join(' to ')}.`)
      if ('percent' in g && Math.abs(g.percent as number) > 0 && Math.abs(g.percent as number) < 1) {
        v.warn(`${g.percent}% is tiny. \`percent\` takes whole percentage points, so 10 means 10%.`)
      }
    } else if ('unlock' in g) {
      v.can('learned', `${g.unlock}/${g.id}`)
      if (g.unlock !== 'recipe') continue
      v.ref('recipe', g.id as string)
      v.can('recipe', g.id as string)
    }
  }
}
