import { clamp, tune } from '@gf/core'
import { type Condition, contentKind, idOf, type Made, made, type Ref, type Story } from '@gf/story'
import type { Character } from './character.ts'
import { type ItemKind, type ItemStack, isEquipment, makeItem, worthOf } from './items.ts'

export interface ShopItem {
  item: Ref<'item'>
  /** How many there are. Leave out for as many as anyone wants. */
  count?: number
  /** Hours until sold stock is replaced. Without it, once it's gone it's gone. */
  restock?: number
  /** Fixed price. Otherwise it follows the item's value. */
  price?: number
  if?: Condition
}
export interface ShopDef {
  id: string
  name: string
  /** Who runs it. It's open while they work there, and their opinion of the player moves the prices. */
  keeper?: Ref<'person'>
  at?: Ref<'place'>
  stock: readonly ShopItem[]
  /** Kinds of things it buys. Nothing by default. */
  buys?: readonly ItemKind[]
  /** The first currency by default. */
  currency?: Ref<'currency'>
  /** Prices compared to value. 1.2 for a harbor town, 0.9 for a market. */
  markup?: number
  /** Share of an item's value paid to the player. 0.4 by default. */
  pays?: number
  /** Open when this holds, instead of following the keeper's day. */
  open?: Condition
}
export const defineShop = (shop: ShopDef): Made<'shop', ShopDef> => made('shop', shop)

declare module '@gf/story' {
  interface ContentKinds {
    shop: ShopDef
  }
}
contentKind('shop', {
  noun: 'shop',
  visit: (s, v) => {
    v.ref('person', s.keeper)
    v.ref('place', s.at)
    v.ref('currency', s.currency)
    v.condition(s.open)
    s.stock.forEach((x) => {
      v.at(idOf(x.item), () => {
        v.ref('item', x.item)
        v.can('item', idOf(x.item))
        v.condition(x.if)
        if (x.count !== undefined && x.count < 1) v.error(`There are ${x.count} for sale. Leave \`count\` out for unlimited stock.`)
      })
    })
    if (s.stock.length === 0 && !s.buys?.length) v.warn('This shop neither sells nor buys anything.')
  },
  strings: (s, add) => add(`shop.${s.id}.name`, s.name),
  unused: (s) =>
    `Nothing opens this shop. Use \`openShop(...)\` in a dialogue. If code opens it, say so with content.fromCode('shop', '${s.id}').`,
})

const settings = tune('rpg.shop', {
  /** Most that a friend takes off the price, and most that someone hostile adds. */
  friendDiscount: 0.2,
  dislikeMarkup: 0.35,
  /** Things sold can be bought back for a while. */
  buybackSlots: 8,
})

export interface ShopLine {
  index: number
  item: string
  price: number
  /** Null when there's no limit. */
  left: number | null
  affordable: boolean
}
interface ShopState {
  /** Sold since the last restock, by index. */
  sold: Record<number, number>
  /** When the first of those was sold. */
  since: Record<number, number>
  buyback: { stack: ItemStack; price: number }[]
}

export type Deal = { ok: true; price: number } | { ok: false; because: string }

/** Buying and selling. */
export class Shops {
  private readonly story: Story
  private readonly states = new Map<string, ShopState>()

  constructor(story: Story) {
    this.story = story
  }

  /** Why a shop is closed, or null if it's open. */
  whyClosed(ref: Ref<'shop'>): string | null {
    const { story } = this
    const s = story.content.get('shop', ref)
    if (s.open !== undefined) return story.check(s.open) ? null : 'Closed'
    if (s.keeper === undefined) return null
    const name = story.nameOf(idOf(s.keeper))
    if (!story.people.is(s.keeper, 'alive')) return `${name} is gone`
    if (story.people.attitude(s.keeper) === 'hostile') return `${name} refuses to deal with you`
    const at = story.people.state(s.keeper)
    if (at.doing !== 'work' || (s.at !== undefined && at.place !== idOf(s.at))) return `Closed while ${name} is away`
    return null
  }
  currencyOf(ref: Ref<'shop'>): string {
    const s = this.story.content.get('shop', ref)
    const id = s.currency === undefined ? this.story.content.ids('currency')[0] : idOf(s.currency)
    if (!id) throw new Error(`The shop "${s.id}" has no money to trade in. Define one with defineCurrency.`)
    return id
  }
  /** What opinion does to prices: 0.8 for a close friend, 1 for a stranger, 1.35 for someone disliked. */
  priceFactor(ref: Ref<'shop'>): number {
    const { story } = this
    const s = story.content.get('shop', ref)
    if (s.keeper === undefined) return 1
    const faction = story.content.get('person', s.keeper).faction
    const mood = clamp((story.people.bond(s.keeper) * 0.6 + (faction === undefined ? 0 : story.people.standing(faction) * 0.4)) / 80, -1, 1)
    return mood >= 0 ? 1 - mood * settings.friendDiscount : 1 - mood * settings.dislikeMarkup
  }

  stock(ref: Ref<'shop'>, who: Character): ShopLine[] {
    const s = this.story.content.get('shop', ref)
    const state = this.state(s.id)
    const money = who.wallet.count(this.currencyOf(s.id))
    return s.stock.flatMap((x, index) => {
      if (!who.check(x.if)) return []
      this.restock(s, state, index)
      const left = x.count === undefined ? null : x.count - (state.sold[index] ?? 0)
      const price = this.priceToBuy(s.id, index)
      return [{ index, item: idOf(x.item), price, left, affordable: money >= price }]
    })
  }
  priceToBuy(ref: Ref<'shop'>, index: number): number {
    const s = this.story.content.get('shop', ref)
    const x = s.stock[index]
    const base = x.price ?? (this.story.content.get('item', x.item).value ?? 0) * (s.markup ?? 1)
    return Math.max(1, Math.round(base * this.priceFactor(s.id)))
  }
  priceToSell(ref: Ref<'shop'>, stack: Pick<ItemStack, 'item' | 'make'>): number {
    const s = this.story.content.get('shop', ref)
    // Friends pay better, but never as much as they charge.
    const share = Math.min(0.75, (s.pays ?? 0.4) * (2 - this.priceFactor(s.id)))
    return Math.floor(worthOf(this.story.content, stack) * share)
  }

  buy(ref: Ref<'shop'>, index: number, who: Character, count = 1): Deal {
    const s = this.story.content.get('shop', ref)
    const closed = this.whyClosed(s.id)
    if (closed) return { ok: false, because: closed }
    const line = this.stock(s.id, who).find((l) => l.index === index)
    if (!line) return { ok: false, because: 'Not for sale' }
    if (line.left !== null && line.left < count) return { ok: false, because: line.left === 0 ? 'Sold out' : `Only ${line.left} left` }
    const price = line.price * count
    const money = this.currencyOf(s.id)
    if (who.wallet.count(money) < price) return { ok: false, because: "Can't afford it" }
    if (who.inventory.room(line.item) < count) return { ok: false, because: 'No room to carry it' }
    who.wallet.take(money, price)
    const def = this.story.content.get('item', line.item)
    if (isEquipment(def)) {
      for (let i = 0; i < count; i++)
        who.inventory.add(def.id, 1, makeItem(this.story.content, def.id, { dice: this.story.dice, level: who.level }))
    } else who.inventory.add(def.id, count)
    const state = this.state(s.id)
    state.sold[index] = (state.sold[index] ?? 0) + count
    state.since[index] ??= this.story.clock.total
    this.story.events.emit('rpg:trade', { shop: s.id, item: def.id, count, price: -price })
    return { ok: true, price }
  }

  sell(ref: Ref<'shop'>, uid: number, who: Character, count = 1): Deal {
    const s = this.story.content.get('shop', ref)
    const closed = this.whyClosed(s.id)
    if (closed) return { ok: false, because: closed }
    const stack = who.inventory.find(uid)
    if (!stack || stack.count < count) return { ok: false, because: "You don't have that many" }
    const def = this.story.content.get('item', stack.item)
    if (stack.kept) return { ok: false, because: 'Marked as a favorite' }
    if (def.kind === 'key') return { ok: false, because: 'Too important to sell' }
    if (!s.buys?.includes(def.kind)) return { ok: false, because: `${this.story.say(`shop.${s.id}.name`, s.name)} doesn't buy these` }
    const each = this.priceToSell(s.id, stack)
    if (each <= 0) return { ok: false, because: 'Not worth anything here' }
    const sold = who.inventory.takeStack(uid, count) as ItemStack
    who.wallet.give(this.currencyOf(s.id), each * count)
    const state = this.state(s.id)
    state.buyback.unshift({ stack: sold, price: each * count })
    state.buyback.length = Math.min(state.buyback.length, settings.buybackSlots)
    this.story.events.emit('rpg:trade', { shop: s.id, item: def.id, count, price: each * count })
    return { ok: true, price: each * count }
  }
  /** Things the player sold here lately, which they can have back for the same money. */
  buyback(ref: Ref<'shop'>): readonly { stack: ItemStack; price: number }[] {
    return this.state(idOf(ref)).buyback
  }
  undoSale(ref: Ref<'shop'>, index: number, who: Character): Deal {
    const state = this.state(idOf(ref))
    const b = state.buyback[index]
    if (!b) return { ok: false, because: 'No longer here' }
    const money = this.currencyOf(ref)
    if (who.wallet.count(money) < b.price) return { ok: false, because: "Can't afford it" }
    if (!who.inventory.putStack(b.stack)) return { ok: false, because: 'No room to carry it' }
    who.wallet.take(money, b.price)
    state.buyback.splice(index, 1)
    return { ok: true, price: b.price }
  }

  private restock(s: ShopDef, state: ShopState, index: number) {
    const every = s.stock[index].restock
    const since = state.since[index]
    if (every === undefined || since === undefined || this.story.clock.total - since < every) return
    delete state.sold[index]
    delete state.since[index]
  }
  private state(id: string): ShopState {
    let s = this.states.get(id)
    if (!s) this.states.set(id, (s = { sold: {}, since: {}, buyback: [] }))
    return s
  }

  reset() {
    this.states.clear()
  }
  save() {
    return Object.fromEntries(structuredClone([...this.states]))
  }
  load(d: ReturnType<Shops['save']>) {
    this.reset()
    for (const [k, v] of Object.entries(d)) if (this.story.content.has('shop', k)) this.states.set(k, structuredClone(v))
  }
}

declare module '@gf/core' {
  interface GameEvents {
    /** Money changed hands. A negative price is money the player spent. */
    'rpg:trade': { shop: string; item: string; count: number; price: number }
    /** Open or close the shop screen. */
    'rpg:shop': { shop: string; open: boolean }
  }
}
