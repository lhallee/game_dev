import { type Content, Dice, idOf, type Ref, Story } from '@gf/story'
import type { Character } from './character.ts'
import { workOutDamage } from './damage.ts'
import { type FoeDef, foeAtLevel, xpShare } from './foes.ts'
import { isEquipment, worthOf } from './items.ts'
import { xpForLevel } from './levels.ts'
import { mergeDrops, rollLoot } from './loot.ts'
import { Rpg } from './rpg.ts'

/**
 * Tools for balancing numbers without playing. Each returns plain data, and
 * `formatTable` prints it:
 *
 *   console.log(formatTable(timeToKill(content, { levels: [1, 5, 10] })))
 */

export interface Table {
  title: string
  columns: string[]
  rows: (string | number)[][]
  /** Things worth a second look. */
  notes: string[]
}

/** A table as aligned text, for a terminal or a log. */
export function formatTable(t: Table): string {
  const cell = (v: string | number) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(Math.abs(v) < 10 ? 2 : 1)) : v)
  const all = [t.columns, ...t.rows.map((r) => r.map(cell))]
  const widths = t.columns.map((_, i) => Math.max(...all.map((r) => (r[i] ?? '').length)))
  const line = (r: string[]) =>
    r
      .map((c, i) => (typeof t.rows[0]?.[i] === 'number' ? c.padStart(widths[i]) : c.padEnd(widths[i])))
      .join('  ')
      .trimEnd()
  return [
    t.title,
    line(t.columns),
    widths.map((w) => '-'.repeat(w)).join('  '),
    ...all.slice(1).map(line),
    ...t.notes.map((n) => `! ${n}`),
  ].join('\n')
}

/** How a character fights, on average. */
export interface FightingStyle {
  /** Damage of a typical blow before stats, and seconds between blows. */
  damage: number
  every: number
  tags?: readonly string[]
  /** Share of the time spent hitting rather than dodging or walking. */
  uptime?: number
  /** Share of enemy blows that land. */
  hitBy?: number
}
const usual: Required<FightingStyle> = { damage: 14, every: 0.6, tags: ['melee'], uptime: 0.6, hitBy: 0.35 }

/** Set up a hero for a trial: level, gear, skills. */
export function trialHero(
  content: Content,
  o: { level?: number; gear?: readonly Ref<'item'>[]; skills?: readonly [tree: string, node: string][]; seed?: number } = {},
): Character {
  const rpg = new Rpg(new Story({ content, seed: o.seed ?? 1 }))
  const { hero } = rpg
  hero.levels.jumpTo(o.level ?? 1)
  for (const [tree, node] of o.skills ?? []) hero.skills.learn(tree, node)
  for (const g of o.gear ?? []) hero.give(idOf(g))
  hero.wearBest()
  return hero
}

export interface TimeToKillOptions {
  levels?: readonly number[]
  gear?: readonly Ref<'item'>[] | ((level: number) => readonly Ref<'item'>[])
  skills?: readonly [tree: string, node: string][]
  foes?: readonly Ref<'foe'>[]
  /** Raise enemies to the hero's level, instead of keeping their own. */
  matchLevel?: boolean
  style?: FightingStyle
  /** Fights to average over. */
  trials?: number
  seed?: number
}

/** How long fights last at each level, and how much of the hero's health they cost. */
export function timeToKill(content: Content, o: TimeToKillOptions = {}): Table {
  const style = { ...usual, ...o.style }
  const trials = o.trials ?? 200
  const dice = new Dice(o.seed ?? 1)
  const foes = (o.foes?.map((f) => content.get('foe', f)) ?? content.all('foe')) as readonly FoeDef[]
  const t: Table = {
    title: 'Time to kill',
    columns: ['Enemy', 'Level', 'Hero', 'Blows', 'Seconds', 'Health lost', 'Hero lasts'],
    rows: [],
    notes: [],
  }
  for (const level of o.levels ?? [1, 5, 10, 20]) {
    const gear = typeof o.gear === 'function' ? o.gear(level) : (o.gear ?? [])
    const hero = trialHero(content, { level, gear, skills: o.skills, seed: o.seed })
    for (const f of foes) {
      const foe = foeAtLevel(f, o.matchLevel ? level : f.level)
      const foeSide = { level: foe.level, sheet: null }
      let blows = 0
      let taken = 0
      for (let i = 0; i < trials; i++) {
        for (let hp = foe.hp; hp > 0; blows++) {
          hp -= workOutDamage({ damage: style.damage, tags: style.tags }, { sheet: hero.sheet, level }, foeSide, dice.float()).damage
          if (blows > 1e6) throw new Error(`"${f.id}" can't be beaten. Does anything deal damage to it?`)
        }
        taken += workOutDamage({ damage: foe.damage }, foeSide, { sheet: hero.sheet, level }, dice.float()).damage
      }
      blows /= trials
      const seconds = (blows * style.every) / style.uptime
      const perSecond = ((taken / trials) * style.hitBy) / f.every
      const lost = perSecond * seconds
      const max = hero.sheet.get('maxHp')
      t.rows.push([
        f.name,
        foe.level,
        level,
        round(blows),
        round(seconds),
        `${Math.round((lost / max) * 100)}%`,
        `${Math.round(max / perSecond)} s`,
      ])
      if (lost > max && !f.tags?.includes('boss'))
        t.notes.push(`A level ${level} hero usually loses to one ${f.name} (level ${foe.level}).`)
    }
  }
  return t
}
const round = (n: number) => Math.round(n * 10) / 10

export interface XpPacingOptions {
  /** Enemies beaten in an hour of play, by id. */
  foesPerHour: Readonly<Record<string, number>>
  /** Experience from quests and discoveries in an hour. */
  questsPerHour?: number
  toLevel?: number
  /** Raise enemies to the hero's level. */
  matchLevel?: boolean
}

/** Hours of play that each level takes. */
export function xpPacing(content: Content, o: XpPacingOptions): Table {
  const def = content.all('levels')[0]
  const curve = def?.curve ?? 'steady'
  const top = Math.min(o.toLevel ?? 20, def?.max ?? 50)
  const t: Table = { title: 'Experience pacing', columns: ['Level', 'Needed', 'Per hour', 'Hours', 'In total'], rows: [], notes: [] }
  let total = 0
  let before = 0
  for (let level = 1; level < top; level++) {
    let rate = o.questsPerHour ?? 0
    for (const [id, n] of Object.entries(o.foesPerHour)) {
      const f = content.get('foe', id)
      const at = foeAtLevel(f, o.matchLevel ? level : f.level)
      rate += n * at.xp * xpShare(level, at.level)
    }
    const need = xpForLevel(curve, level)
    const hours = need / rate
    total += hours
    t.rows.push([level + 1, need, Math.round(rate), hours, total])
    // The first few levels fly by, so a jump there means nothing.
    if (before > 0.5 && hours > before * 2)
      t.notes.push(`Level ${level + 1} takes ${round(hours / before)} times as long as the one before it.`)
    before = hours
  }
  return t
}

export interface LootOptions {
  rolls?: number
  luck?: number
  level?: number
  seed?: number
}

/** What a loot table really gives, over many rolls. */
export function lootDistribution(content: Content, table: Ref<'loot'>, o: LootOptions = {}): Table {
  const rolls = o.rolls ?? 10000
  const dice = new Dice(o.seed ?? 1)
  const pity = new Map<string, number>()
  const seen = new Map<string, { times: number; count: number; since: number; longest: number }>()
  let worth = 0
  let empty = 0
  for (let i = 0; i < rolls; i++) {
    const drops = mergeDrops(rollLoot(content, table, { dice, luck: o.luck, level: o.level, pity }))
    if (drops.length === 0) empty++
    const now = new Set<string>()
    for (const d of drops) {
      const s = seen.get(d.item) ?? { times: 0, count: 0, since: i, longest: i }
      seen.set(d.item, s)
      s.count += d.count
      if (!now.has(d.item)) s.times++
      now.add(d.item)
      worth += content.has('item', d.item) ? worthOf(content, d) * d.count : d.count
    }
    for (const [id, s] of seen) {
      if (!now.has(id)) continue
      s.longest = Math.max(s.longest, i - s.since)
      s.since = i
    }
  }
  const t: Table = {
    title: `Loot from ${idOf(table)}, ${rolls} rolls`,
    columns: ['Item', 'Chance', 'Average count', 'Longest wait'],
    rows: [],
    notes: [],
  }
  for (const [id, s] of [...seen].sort((a, b) => b[1].times - a[1].times)) {
    t.rows.push([
      content.has('item', id) ? content.nameOf('item', id) : content.nameOf('currency', id),
      `${((s.times / rolls) * 100).toFixed(1)}%`,
      s.count / s.times,
      s.longest,
    ])
  }
  if (empty) t.rows.push(['(nothing)', `${((empty / rolls) * 100).toFixed(1)}%`, 0, 0])
  t.notes.push(`Worth ${round(worth / rolls)} per roll.`)
  return t
}

export interface EconomyOptions {
  hours?: number
  /** Enemies beaten in an hour, by id. */
  foesPerHour: Readonly<Record<string, number>>
  /** Money from quests in an hour. */
  questsPerHour?: number
  /** Things used up in an hour, by item id, such as potions. */
  usesPerHour?: Readonly<Record<string, number>>
  /** Share of finds that get sold. */
  sells?: number
  seed?: number
}

/** Money in and out over time, and when each thing in the shops becomes affordable. */
export function economyFlow(content: Content, o: EconomyOptions): Table {
  const hours = o.hours ?? 10
  const dice = new Dice(o.seed ?? 1)
  const pity = new Map<string, number>()
  const [money] = content.ids('currency')
  let income = (o.questsPerHour ?? 0) * hours
  for (const [id, n] of Object.entries(o.foesPerHour)) {
    const f = content.get('foe', id)
    if (f.loot === undefined) continue
    for (let i = 0; i < n * hours; i++) {
      for (const d of rollLoot(content, f.loot, { dice, pity, level: f.level })) {
        if (d.item === money) income += d.count
        else if (content.has('item', d.item)) income += worthOf(content, d) * d.count * 0.4 * (o.sells ?? 0.8)
      }
    }
  }
  let spent = 0
  for (const [id, n] of Object.entries(o.usesPerHour ?? {})) spent += (content.get('item', id).value ?? 0) * n * hours
  const perHour = (income - spent) / hours
  const t: Table = {
    title: `Money over ${hours} hours`,
    columns: ['Item', 'Price', 'Hours of saving'],
    rows: [],
    notes: [`Earns ${Math.round(income / hours)} and spends ${Math.round(spent / hours)} an hour, leaving ${Math.round(perHour)}.`],
  }
  const prices = new Map<string, number>()
  for (const s of content.all('shop')) {
    for (const x of s.stock) {
      const def = content.get('item', x.item)
      const price = Math.round(x.price ?? (def.value ?? 0) * (s.markup ?? 1))
      prices.set(def.id, Math.min(prices.get(def.id) ?? Number.POSITIVE_INFINITY, price))
    }
  }
  for (const [id, price] of [...prices].sort((a, b) => a[1] - b[1]))
    t.rows.push([content.nameOf('item', id), price, perHour > 0 ? price / perHour : 'never'])
  if (perHour <= 0) t.notes.push('Players lose money over time. Raise rewards or lower the price of what they use up.')
  // Buying something and selling it straight back should never pay.
  for (const s of content.all('shop')) {
    if ((s.pays ?? 0.4) >= (s.markup ?? 1) * 0.8)
      t.notes.push(`"${s.id}" pays almost as much as it charges, so a friend of the keeper could profit by trading in circles.`)
  }
  for (const r of content.all('recipe')) {
    const def = content.get('item', r.makes)
    const cost = Object.entries(r.from).reduce((sum, [id, n]) => sum + (content.find('item', id)?.value ?? 0) * n, 0)
    const gain = (def.value ?? 0) * (r.count ?? 1) * 0.4
    if (cost > 0 && gain > cost && Object.keys(r.from).every((id) => prices.has(id)) && !isEquipment(def)) {
      t.notes.push(`Making "${def.name}" from bought parts earns ${Math.round(gain - cost)} each time, without end.`)
    }
  }
  return t
}
