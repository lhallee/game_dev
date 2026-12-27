import { type Condition, type Content, contentKind, type Dice, idOf, type Made, made, type Ref } from '@gf/story'
import { type ItemMake, isEquipment, makeItem, type Rarity, rarities, rarityOf } from './items.ts'

export type LootEntry =
  | {
      item: Ref<'item' | 'currency'>
      /** Chance compared to the other entries. Not needed in `always`. */
      weight?: number
      count?: number | readonly [min: number, max: number]
      /** Guaranteed after this many tries without it, counting the last one. */
      pity?: number
      if?: Condition
      /** Forces a rarity on equipment. Otherwise it may come out better than usual, with luck. */
      rarity?: Rarity
    }
  | { nothing: true; weight: number; if?: Condition }
  /** Rolls on another table. */
  | { table: Ref<'loot'>; weight?: number; if?: Condition }

export interface LootDef {
  id: string
  /** Everything here drops each time. */
  always?: readonly LootEntry[]
  /** One of these is picked for each roll. */
  table?: readonly LootEntry[]
  /** How many picks. 1 by default. */
  rolls?: number | readonly [min: number, max: number]
}
export const defineLoot = (loot: LootDef): Made<'loot', LootDef> => made('loot', loot)

declare module '@gf/story' {
  interface ContentKinds {
    loot: LootDef
  }
}
contentKind('loot', {
  noun: 'loot table',
  visit: (l, v) => {
    const entries = (list: readonly LootEntry[] | undefined, weighted: boolean) => {
      list?.forEach((e, i) => {
        v.at(`entry ${i + 1}`, () => {
          v.condition(e.if)
          if ('item' in e) {
            v.ref('item', e.item)
            v.can('item', idOf(e.item))
            if (weighted && e.weight === undefined) v.error('This needs a `weight`. Put it in `always` if it should drop every time.')
            if (Array.isArray(e.count) && e.count[0] > e.count[1]) v.error(`The count is backward: ${e.count.join(' to ')}.`)
          } else if ('table' in e) {
            v.ref('loot', e.table)
            v.can('loot', idOf(e.table))
          }
        })
      })
    }
    entries(l.always, false)
    entries(l.table, true)
    if (!l.always?.length && !l.table?.length) v.warn('This table is empty.')
    if (l.table?.length && l.table.every((e) => (e.weight ?? 0) <= 0)) v.error('Every weight is zero, so nothing can be picked.')
  },
  unused: () => 'Nobody drops this. Name it as the `loot` of an enemy or a gathering spot, or use `giveLoot(...)`.',
})

export interface Drop {
  item: string
  count: number
  /** For equipment: its rolled affixes. */
  make?: ItemMake
}
export interface RollOptions {
  dice: Dice
  /** From the character's luck. 0.5 makes rare things half again as likely per step of rarity. */
  luck?: number
  /** Level for equipment that drops. */
  level?: number
  check?: (c: Condition | undefined) => boolean
  /** Tries since each unlucky entry last dropped. Keep this between rolls for `pity` to work. */
  pity?: Map<string, number>
}

/** Roll on a loot table. The same dice give the same drops. */
export function rollLoot(content: Content, ref: Ref<'loot'>, o: RollOptions, depth = 0): Drop[] {
  const def = content.get('loot', ref)
  if (depth > 8) throw new Error(`The loot table "${def.id}" leads back to itself.`)
  const { dice, luck = 0, check = () => true } = o
  const out: Drop[] = []
  const amount = (n: number | readonly [number, number] | undefined) =>
    n === undefined ? 1 : typeof n === 'number' ? n : dice.int(n[0], n[1])

  const take = (e: LootEntry) => {
    if ('nothing' in e) return
    if ('table' in e) {
      out.push(...rollLoot(content, e.table, o, depth + 1))
      return
    }
    const item = content.find('item', e.item as Ref<'item'>)
    const count = amount(e.count)
    if (item && isEquipment(item)) {
      const rarity = e.rarity ?? betterRarity(item.rarity ?? 'common', luck, dice)
      for (let i = 0; i < count; i++)
        out.push({ item: item.id, count: 1, make: makeItem(content, item.id, { dice, level: o.level, rarity }) })
    } else out.push({ item: idOf(e.item), count })
  }

  for (const e of def.always ?? []) if (check(e.if)) take(e)
  const open = (def.table ?? []).filter((e) => check(e.if))
  if (open.length === 0) return out
  const rolls = amount(def.rolls)
  for (let i = 0; i < rolls; i++) {
    const key = (e: LootEntry) => `${def.id}/${def.table?.indexOf(e)}`
    const due = open.find((e) => 'item' in e && e.pity !== undefined && (o.pity?.get(key(e)) ?? 0) >= e.pity - 1)
    const pick = due ?? dice.weighted(open, (e) => (e.weight ?? 0) * favor(content, e, luck))
    for (const e of open) {
      if (!('item' in e) || e.pity === undefined || !o.pity) continue
      if (e === pick) o.pity.delete(key(e))
      else o.pity.set(key(e), (o.pity.get(key(e)) ?? 0) + 1)
    }
    if (pick) take(pick)
  }
  return out
}

/** Luck makes rare things likelier and empty results less so. */
function favor(content: Content, e: LootEntry, luck: number): number {
  if ('nothing' in e) return 1 / (1 + luck)
  if (!('item' in e)) return 1
  const d = content.find('item', e.item as Ref<'item'>)
  return d ? 1 + luck * rarityOf(d).rank : 1
}
/** Equipment sometimes comes out a step better than usual. */
function betterRarity(usual: Rarity, luck: number, dice: Dice): Rarity {
  const next = Object.keys(rarities).find((k) => rarities[k].rank === (rarities[usual]?.rank ?? 0) + 1)
  return next !== undefined && dice.chance(Math.min(0.5, 0.08 * (1 + luck * 2))) ? next : usual
}

/** Add up drops of the same thing, for pickup messages. */
export function mergeDrops(drops: readonly Drop[]): Drop[] {
  const out: Drop[] = []
  for (const d of drops) {
    const same = d.make ? undefined : out.find((x) => x.item === d.item && !x.make)
    if (same) same.count += d.count
    else out.push({ ...d })
  }
  return out
}
