import { type Condition, type Content, contentKind, type Dice, type Effects, idOf, type Made, made, type Ref } from '@gf/story'
import { type Grant, isModifier, type Roll, visitGrants } from './stats.ts'

export type ItemKind = 'weapon' | 'armor' | 'trinket' | 'consumable' | 'material' | 'gem' | 'key' | 'ammo' | 'tool' | 'book' | (string & {})
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | (string & {})
export type Slot = 'main' | 'off' | 'head' | 'body' | 'hands' | 'legs' | 'feet' | 'neck' | 'ring' | (string & {})

export interface RarityInfo {
  name: string
  /** 0 is the most ordinary. Luck favors higher ones, and the UI colors by it. */
  rank: number
  /** Price multiplier. */
  value: number
  /** Extra affixes on equipment of this rarity. */
  affixes: number
}
/** Add to this to make new rarities: `rarities.mythic = { name: 'Mythic', rank: 5, value: 20, affixes: 4 }`. */
export const rarities: Record<string, RarityInfo> = {
  common: { name: 'Common', rank: 0, value: 1, affixes: 0 },
  uncommon: { name: 'Uncommon', rank: 1, value: 1.6, affixes: 0 },
  rare: { name: 'Rare', rank: 2, value: 3, affixes: 1 },
  epic: { name: 'Epic', rank: 3, value: 6, affixes: 2 },
  legendary: { name: 'Legendary', rank: 4, value: 12, affixes: 2 },
}

export interface ItemDef {
  id: string
  name: string
  about?: string
  kind: ItemKind
  rarity?: Rarity
  /** What a shop asks for it before discounts. Things without a value can't be sold. */
  value?: number
  /** How many fit in one stack. Equipment and key items don't stack; everything else holds 99 by default. */
  stack?: number
  weight?: number
  /** Cells it covers in a grid inventory. */
  size?: readonly [width: number, height: number]
  tags?: readonly string[]
  /** What using it does. Consumables are used up. */
  use?: Effects
  /** Seconds before another of its kind can be used. */
  cooldown?: number

  // Equipment
  slot?: Slot
  /** How it's fought with, for weapons: the id of a moveset. */
  moveset?: string
  /** Other slots it fills, such as 'off' for a two-handed weapon. */
  alsoFills?: readonly Slot[]
  gives?: readonly Grant[]
  /** Level and conditions for wearing it. */
  level?: number
  needs?: Condition
  /** How many random affixes it can come with, least and most. */
  affixes?: readonly [min: number, max: number]
  set?: Ref<'itemSet'>
  /** Holes for gems. */
  sockets?: number
  /** Uses before it breaks. Leave out for things that last forever. */
  durability?: number

  /** How far a smith can improve it, and what each step costs: `{ most: 3, each: { iron: 2 } }`. Later steps cost more. */
  upgrades?: { most: number; each: Readonly<Record<string, number>> }
  /** What taking it apart returns, by item id. */
  salvage?: Readonly<Record<string, number>>
  /** Belongs to one run of a roguelike, and is gone when the run ends. */
  perRun?: boolean
  icon?: string
  model?: string
}

/** Bonuses for wearing several pieces that belong together, by how many. */
export interface ItemSetDef {
  id: string
  name: string
  bonuses: Readonly<Record<number, readonly Grant[]>>
}

/** A random extra on equipment: "Keen ash staff". */
export interface AffixDef {
  id: string
  name: string
  /** Kinds, slots, or tags it can appear on. */
  on: readonly string[]
  gives: readonly (Grant | Roll)[]
  weight?: number
  /** Item levels it appears at. */
  level?: readonly [from: number, to: number]
  /** Only one affix from the same group can be on an item. */
  group?: string
  /** 'after' for names like "Ash staff of the heron". */
  place?: 'before' | 'after'
}

export const defineItem = (item: ItemDef): Made<'item', ItemDef> => made('item', item)
export const defineItemSet = (set: ItemSetDef): Made<'itemSet', ItemSetDef> => made('itemSet', set)
export const defineAffix = (affix: AffixDef): Made<'affix', AffixDef> => made('affix', affix)

declare module '@gf/story' {
  interface ContentKinds {
    item: ItemDef
    itemSet: ItemSetDef
    affix: AffixDef
  }
}
contentKind('item', {
  noun: 'item',
  visit: (i, v) => {
    v.condition(i.needs)
    v.effects(i.use)
    v.ref('itemSet', i.set)
    if (i.set) v.can('itemSet', idOf(i.set))
    visitGrants(i.gives, v)
    for (const id of Object.keys(i.salvage ?? {})) {
      v.ref('item', id)
      v.can('item', id)
    }
    for (const [id, n] of Object.entries(i.upgrades?.each ?? {})) {
      v.ref('item', id)
      v.wants('item', id, n)
    }
    if (i.rarity !== undefined && !(i.rarity in rarities))
      v.error(`"${i.rarity}" isn't a rarity. Known ones: ${Object.keys(rarities).join(', ')}.`)
    if (i.stack !== undefined && i.stack < 1) v.error(`A stack of ${i.stack} holds nothing.`)
    if (i.slot === undefined && (i.affixes || i.sockets || i.set))
      v.error("This has equipment features but no `slot`, so it can't be worn.")
    if (i.slot === undefined && i.gives && i.kind !== 'gem')
      v.warn('`gives` only works on equipment and gems. Add a `slot`, or use `use` for something that happens once.')
    if (i.kind === 'consumable' && i.use === undefined) v.warn('Using this does nothing. Give it a `use`.')
    if (i.kind === 'key' && i.value) v.warn('Key items can’t be sold, so a value has no effect.')
    if (i.affixes && i.affixes[0] > i.affixes[1]) v.error(`The affix range is backward: ${i.affixes.join(' to ')}.`)
  },
  strings: (i, add) => {
    add(`item.${i.id}.name`, i.name)
    if (i.about) add(`item.${i.id}.about`, i.about)
  },
  unused: () => 'Nothing gives, sells, drops, or makes this item, so players will never see it.',
})
contentKind('itemSet', {
  noun: 'item set',
  visit: (s, v) => {
    for (const [n, gives] of Object.entries(s.bonuses)) v.at(`${n} pieces`, () => visitGrants(gives, v))
  },
  strings: (s, add) => add(`itemSet.${s.id}.name`, s.name),
  unused: () => 'No item belongs to this set.',
})
contentKind('affix', {
  noun: 'affix',
  visit: (a, v) => {
    visitGrants(a.gives, v)
    if (a.on.length === 0) v.error('This can’t appear on anything. List kinds, slots, or tags in `on`.')
  },
  strings: (a, add) => add(`affix.${a.id}.name`, a.name),
})

/** What makes one piece of equipment different from another of the same kind. */
export interface ItemMake {
  level: number
  /** Raised by luck or by crafting. */
  rarity?: Rarity
  affixes: { id: string; values: number[] }[]
  /** Gems in its sockets. */
  gems: string[]
  /** Times it has been improved at a forge. */
  upgrades: number
  /** Uses left before it breaks. */
  wear?: number
}
/** Some number of one item. Equipment comes one at a time and may have a `make`. */
export interface ItemStack {
  /** Unique within an inventory. */
  uid: number
  item: string
  count: number
  make?: ItemMake
  /** Not yet looked at. */
  fresh?: boolean
  /** Protected from being sold or taken apart. */
  kept?: boolean
  /** Cell in a slot or grid inventory. */
  x?: number
  y?: number
}

export const isEquipment = (d: ItemDef) => d.slot !== undefined
export const maxStack = (d: ItemDef) => d.stack ?? (isEquipment(d) || d.kind === 'key' ? 1 : 99)
export const rarityOf = (d: ItemDef, make?: ItemMake): RarityInfo => rarities[make?.rarity ?? d.rarity ?? 'common'] ?? rarities.common

/** Make one piece of equipment, rolling its affixes. */
export function makeItem(content: Content, ref: Ref<'item'>, o: { dice: Dice; level?: number; rarity?: Rarity }): ItemMake {
  const def = content.get('item', ref)
  const level = o.level ?? 1
  const make: ItemMake = { level, affixes: [], gems: [], upgrades: 0 }
  if (o.rarity !== undefined && o.rarity !== def.rarity) make.rarity = o.rarity
  if (def.durability !== undefined) make.wear = def.durability
  if (def.affixes) {
    const [min, max] = def.affixes
    const wanted = o.dice.int(min, max) + rarityOf(def, make).affixes
    const taken = new Set<string>()
    for (let i = 0; i < wanted; i++) {
      const open = content.all('affix').filter((a) => {
        if (taken.has(a.id) || (a.group !== undefined && taken.has(`group ${a.group}`))) return false
        if (a.level && (level < a.level[0] || level > a.level[1])) return false
        return a.on.some((x) => x === def.kind || x === def.slot || def.tags?.includes(x))
      })
      const pick = o.dice.weighted(open, (a) => a.weight ?? 1)
      if (!pick) break
      taken.add(pick.id)
      if (pick.group !== undefined) taken.add(`group ${pick.group}`)
      make.affixes.push({
        id: pick.id,
        values: pick.gives.map((g) => ('roll' in g ? neat(o.dice.range(...(g as Roll).roll), g as Roll) : 0)),
      })
    }
  }
  return make
}
/** Round to a number that looks intended: whole when the range is large, two digits when it's small. */
const neat = (v: number, r: Roll) => {
  const span = Math.max(Math.abs(r.roll[0]), Math.abs(r.roll[1]))
  const unit = span >= 5 ? 1 : span >= 0.5 ? 0.1 : 0.001
  return Math.round(Math.round(v / unit) * unit * 1000) / 1000
}

/** Each upgrade at a forge adds this share to what the item itself gives. */
export const UPGRADE_SHARE = 0.1

/** Everything one piece gives: its own stats with upgrades, its affixes, and its gems. */
export function grantsOf(content: Content, stack: Pick<ItemStack, 'item' | 'make'>): Grant[] {
  const def = content.get('item', stack.item)
  const { make } = stack
  if (make?.wear !== undefined && make.wear <= 0) return []
  const k = 1 + (make?.upgrades ?? 0) * UPGRADE_SHARE
  const out: Grant[] = (def.gives ?? []).map((g) =>
    isModifier(g) && 'add' in g ? { stat: g.stat, add: Math.round(g.add * k * 1000) / 1000 } : g,
  )
  for (const a of make?.affixes ?? []) {
    const affix = content.find('affix', a.id)
    affix?.gives.forEach((g, i) => {
      if ('roll' in g) {
        const r = g as Roll
        out.push(r.as === 'percent' ? { stat: r.stat, percent: a.values[i] } : { stat: r.stat, add: a.values[i] })
      } else out.push(g as Grant)
    })
  }
  for (const gem of make?.gems ?? []) out.push(...(content.find('item', gem)?.gives ?? []))
  return out
}

/** The name with its affixes: "Keen ash staff +2". */
export function itemName(
  content: Content,
  stack: Pick<ItemStack, 'item' | 'make'>,
  say: (key: string, text: string) => string = (_, t) => t,
): string {
  const def = content.get('item', stack.item)
  let name = say(`item.${def.id}.name`, def.name)
  for (const a of stack.make?.affixes ?? []) {
    const affix = content.find('affix', a.id)
    if (!affix) continue
    const word = say(`affix.${affix.id}.name`, affix.name)
    // "Keen ash staff", but "Keen Maren's staff": only an ordinary first word loses its capital.
    name =
      affix.place === 'after'
        ? `${name} ${word}`
        : `${word} ${/^[A-Z][a-z]+ [a-z]/.test(name) || /^[A-Z][a-z]+$/.test(name) ? name[0].toLowerCase() + name.slice(1) : name}`
  }
  return stack.make?.upgrades ? `${name} +${stack.make.upgrades}` : name
}

/** What one is worth, with rarity, affixes, gems, and wear. */
export function worthOf(content: Content, stack: Pick<ItemStack, 'item' | 'make'>): number {
  const def = content.get('item', stack.item)
  const { make } = stack
  let v = def.value ?? 0
  if (make) {
    v *= rarityOf(def, make).value / rarityOf(def).value
    v *= 1 + make.affixes.length * 0.35 + make.upgrades * 0.3
    for (const g of make.gems) v += (content.find('item', g)?.value ?? 0) * 0.5
    if (make.wear !== undefined && def.durability) v *= 0.4 + 0.6 * Math.max(0, make.wear / def.durability)
  }
  return Math.round(v)
}
