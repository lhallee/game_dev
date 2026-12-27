import { type Condition, contentKind, type Effect, effectKind, idOf, type Made, made, type Ref, type Story } from '@gf/story'
import type { Character } from './character.ts'
import { type ItemStack, isEquipment, makeItem, type Rarity, type Slot, UPGRADE_SHARE, worthOf } from './items.ts'
import { rpgOf } from './rpg.ts'
import type { Deal } from './shop.ts'

export interface RecipeDef {
  id: string
  /** The name of what it makes, unless this says otherwise. */
  name?: string
  makes: Ref<'item'>
  count?: number
  /** Ingredients by item id. Money works too. */
  from: Readonly<Record<string, number>>
  /** Where it can be made: 'forge', 'hearth'. Anywhere if left out. */
  station?: string
  /** Known from the start. Others are learned with `learnRecipe`, a skill, or a book. */
  known?: boolean
  level?: number
  if?: Condition
  /** Equipment made this way comes out at this rarity. */
  rarity?: Rarity
  /** How long it takes, for the game to show. */
  seconds?: number
}
export const defineRecipe = (recipe: RecipeDef): Made<'recipe', RecipeDef> => made('recipe', recipe)

declare module '@gf/story' {
  interface ContentKinds {
    recipe: RecipeDef
  }
  interface EffectKinds {
    learnRecipe: { learnRecipe: string }
  }
}
contentKind('recipe', {
  noun: 'recipe',
  visit: (r, v) => {
    v.at('makes', () => v.ref('item', r.makes))
    v.can('item', idOf(r.makes))
    v.condition(r.if)
    for (const [id, n] of Object.entries(r.from)) {
      v.at(`from ${id}`, () => {
        v.ref('item', id)
        v.wants('item', id, n)
        if (!(n > 0)) v.error(`This asks for ${n}.`)
      })
    }
    if (Object.keys(r.from).length === 0) v.warn('This makes something out of nothing. List ingredients in `from`.')
  },
  strings: (r, add) => {
    if (r.name) add(`recipe.${r.id}.name`, r.name)
  },
  unused: (r) =>
    r.known ? null : 'Nobody can learn this recipe. Set `known: true`, or teach it with `learnRecipe(...)`, a skill, or a book.',
})
export const learnRecipe = (recipe: Ref<'recipe'>): Effect => ({ learnRecipe: idOf(recipe) })
effectKind('learnRecipe', {
  apply: (e, story) => rpgOf(story).crafting.learn(e.learnRecipe),
  visit: (e, v) => {
    v.ref('recipe', e.learnRecipe)
    v.can('recipe', e.learnRecipe)
  },
  describe: (e, n) => `Recipe: ${n('recipe', e.learnRecipe)}`,
})

/** @internal "a forge", "an oven". */
export const withA = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`

export interface RecipeView {
  id: string
  name: string
  makes: string
  count: number
  parts: { id: string; name: string; need: number; have: number }[]
  /** Why it can't be made now, or null. */
  because: string | null
}

/** Making things, and working on things already made. */
export class Crafting {
  private readonly story: Story
  private readonly learned = new Set<string>()

  constructor(story: Story) {
    this.story = story
  }

  knows(ref: Ref<'recipe'>, who?: Character): boolean {
    const r = this.story.content.get('recipe', ref)
    return r.known === true || this.learned.has(r.id) || who?.knows('recipe', r.id) === true
  }
  learn(ref: Ref<'recipe'>) {
    const r = this.story.content.get('recipe', ref)
    if (this.learned.has(r.id)) return
    this.learned.add(r.id)
    this.story.events.emit('rpg:recipe', { recipe: r.id })
    this.story.touch()
  }

  /** Recipes known at a station, or everywhere. */
  list(who: Character, station?: string): RecipeView[] {
    return this.story.content
      .all('recipe')
      .filter((r) => this.knows(r.id, who) && (station === undefined || r.station === undefined || r.station === station))
      .map((r) => ({
        id: r.id,
        name: r.name ? this.story.say(`recipe.${r.id}.name`, r.name) : this.story.nameOf(idOf(r.makes), 'item'),
        makes: idOf(r.makes),
        count: r.count ?? 1,
        parts: Object.entries(r.from).map(([id, need]) => ({ id, name: this.story.nameOf(id), need, have: who.count(id) })),
        because: this.whyNot(r.id, who, station ?? r.station),
      }))
  }
  whyNot(ref: Ref<'recipe'>, who: Character, station?: string, count = 1): string | null {
    const { story } = this
    const r = story.content.get('recipe', ref)
    if (!this.knows(r.id, who)) return "You don't know how"
    if (r.station !== undefined && station !== r.station) return `Needs ${withA(r.station)}`
    if (r.level !== undefined && who.level < r.level) return `Requires level ${r.level}`
    if (!who.check(r.if)) return `Requires ${story.describe(r.if)}`
    const short = this.missing(who, r.from, count)
    if (short) return short
    if (who.inventory.room(r.makes) < (r.count ?? 1) * count) return 'No room to carry it'
    return null
  }
  private missing(who: Character, from: Readonly<Record<string, number>>, times = 1): string | null {
    for (const [id, n] of Object.entries(from)) {
      const lack = n * times - who.count(id)
      if (lack > 0) return `Needs ${lack} more ${this.story.nameOf(id)}`
    }
    return null
  }

  craft(
    ref: Ref<'recipe'>,
    who: Character,
    o: { station?: string; count?: number } = {},
  ): { ok: true; made: string; count: number } | { ok: false; because: string } {
    const { story } = this
    const { count = 1 } = o
    const r = story.content.get('recipe', ref)
    const because = this.whyNot(r.id, who, o.station, count)
    if (because !== null) return { ok: false, because }
    for (const [id, n] of Object.entries(r.from)) who.take(id, n * count)
    const def = story.content.get('item', r.makes)
    const total = (r.count ?? 1) * count
    if (isEquipment(def)) {
      for (let i = 0; i < total; i++)
        who.inventory.add(def.id, 1, makeItem(story.content, def.id, { dice: story.dice, level: who.level, rarity: r.rarity }))
    } else who.inventory.add(def.id, total)
    who.masteries.practice(['craft', ...(r.station ? [r.station] : [])], 20 * count)
    story.events.emit('rpg:craft', { recipe: r.id, item: def.id, count: total })
    return { ok: true, made: def.id, count: total }
  }

  // --- working on one item ---

  /** Find a piece in the bag or on the body. */
  private piece(who: Character, uid: number): { stack: ItemStack; slot: Slot | null } | null {
    const stack = who.inventory.find(uid)
    if (stack) return { stack, slot: null }
    return who.equipment.all().find((w) => w.stack.uid === uid) ?? null
  }
  private worked(who: Character, p: { stack: ItemStack; slot: Slot | null }, what: 'upgrade' | 'socket' | 'enchant' | 'repair') {
    if (p.slot !== null) who.equipment.refresh(p.slot)
    this.story.events.emit('rpg:worked', { item: p.stack.item, uid: p.stack.uid, what })
  }

  /** What the next improvement costs, or null when it can't be improved further. */
  upgradeCost(who: Character, uid: number): Record<string, number> | null {
    const p = this.piece(who, uid)
    const up = p && this.story.content.get('item', p.stack.item).upgrades
    if (!p || !up) return null
    const done = p.stack.make?.upgrades ?? 0
    if (done >= up.most) return null
    return Object.fromEntries(Object.entries(up.each).map(([id, n]) => [id, n * (done + 1)]))
  }
  /** Improve a piece by one step. Each adds a tenth of what the item itself gives. */
  upgrade(who: Character, uid: number): Deal {
    const p = this.piece(who, uid)
    const cost = this.upgradeCost(who, uid)
    if (!p || !cost) return { ok: false, because: 'Can’t be improved further' }
    const short = this.missing(who, cost)
    if (short) return { ok: false, because: short }
    for (const [id, n] of Object.entries(cost)) who.take(id, n)
    const make = (p.stack.make ??= { level: who.level, affixes: [], gems: [], upgrades: 0 })
    make.upgrades++
    this.worked(who, p, 'upgrade')
    return { ok: true, price: 0 }
  }

  /** Put a gem into an empty socket. */
  socket(who: Character, uid: number, gemUid: number): Deal {
    const p = this.piece(who, uid)
    const gem = who.inventory.find(gemUid)
    if (!p || !gem) return { ok: false, because: 'No longer there' }
    if (this.story.content.get('item', gem.item).kind !== 'gem') return { ok: false, because: "That isn't a gem" }
    const make = (p.stack.make ??= { level: who.level, affixes: [], gems: [], upgrades: 0 })
    if (make.gems.length >= (this.story.content.get('item', p.stack.item).sockets ?? 0)) return { ok: false, because: 'No empty socket' }
    who.inventory.takeStack(gemUid, 1)
    make.gems.push(gem.item)
    this.worked(who, p, 'socket')
    return { ok: true, price: 0 }
  }
  /** Take a gem back out. */
  unsocket(who: Character, uid: number, index: number): Deal {
    const p = this.piece(who, uid)
    const gem = p?.stack.make?.gems[index]
    if (!p || gem === undefined) return { ok: false, because: 'Nothing in that socket' }
    if (who.inventory.room(gem) < 1) return { ok: false, because: 'No room to carry it' }
    p.stack.make?.gems.splice(index, 1)
    who.inventory.add(gem)
    this.worked(who, p, 'socket')
    return { ok: true, price: 0 }
  }

  /** Roll a piece's affixes again, for a price in items or money. */
  enchant(who: Character, uid: number, cost: Readonly<Record<string, number>>): Deal {
    const p = this.piece(who, uid)
    if (!p?.stack.make || !this.story.content.get('item', p.stack.item).affixes) return { ok: false, because: "Can't be enchanted" }
    const short = this.missing(who, cost)
    if (short) return { ok: false, because: short }
    for (const [id, n] of Object.entries(cost)) who.take(id, n)
    const { level, rarity } = p.stack.make
    p.stack.make.affixes = makeItem(this.story.content, p.stack.item, { dice: this.story.dice, level, rarity }).affixes
    this.worked(who, p, 'enchant')
    return { ok: true, price: 0 }
  }

  /** What mending it fully costs, in the game's first currency. */
  repairCost(who: Character, uid: number): number {
    const p = this.piece(who, uid)
    const most = p && this.story.content.get('item', p.stack.item).durability
    if (!p?.stack.make || !most || p.stack.make.wear === undefined) return 0
    const worn = 1 - p.stack.make.wear / most
    const whole = { item: p.stack.item, make: { ...p.stack.make, wear: most } }
    return worn <= 0 ? 0 : Math.max(1, Math.round(worthOf(this.story.content, whole) * 0.5 * worn))
  }
  repair(who: Character, uid: number): Deal {
    const p = this.piece(who, uid)
    const price = this.repairCost(who, uid)
    if (!p?.stack.make || price === 0) return { ok: false, because: "Doesn't need mending" }
    const [money] = this.story.content.ids('currency')
    if (money !== undefined && !who.wallet.take(money, price)) return { ok: false, because: "Can't afford it" }
    p.stack.make.wear = this.story.content.get('item', p.stack.item).durability
    this.worked(who, p, 'repair')
    return { ok: true, price }
  }

  /** Take something apart for its materials. */
  salvage(who: Character, uid: number): { ok: true; got: Record<string, number> } | { ok: false; because: string } {
    const stack = who.inventory.find(uid)
    const parts = stack && this.story.content.get('item', stack.item).salvage
    if (!stack || !parts) return { ok: false, because: "Can't be taken apart" }
    if (stack.kept) return { ok: false, because: 'Marked as a favorite' }
    who.inventory.takeStack(uid, 1)
    // Improvements give back part of what went into them.
    const extra = 1 + (stack.make?.upgrades ?? 0) * UPGRADE_SHARE * 2
    const got = Object.fromEntries(Object.entries(parts).map(([id, n]) => [id, Math.floor(n * extra)]))
    for (const [id, n] of Object.entries(got)) who.give(id, n)
    return { ok: true, got }
  }

  reset() {
    this.learned.clear()
  }
  save() {
    return [...this.learned]
  }
  load(d: string[]) {
    this.learned.clear()
    for (const id of d) if (this.story.content.has('recipe', id)) this.learned.add(id)
  }
}

declare module '@gf/core' {
  interface GameEvents {
    'rpg:recipe': { recipe: string }
    'rpg:craft': { recipe: string; item: string; count: number }
    /** A piece of equipment was improved, given a gem, enchanted, or mended. */
    'rpg:worked': { item: string; uid: number; what: 'upgrade' | 'socket' | 'enchant' | 'repair' }
  }
}
