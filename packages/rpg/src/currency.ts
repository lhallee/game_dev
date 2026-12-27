import { type Content, contentKind, type Made, made } from '@gf/story'

export interface CurrencyDef {
  id: string
  name: string
  plural?: string
  icon?: string
  /** The most anyone can hold. */
  max?: number
  /** Belongs to one run of a roguelike, and is gone when the run ends. */
  perRun?: boolean
}
/** Money, or anything else that's only a number: coins, souls, reputation tokens. Give and take it like an item. */
export const defineCurrency = (currency: CurrencyDef): Made<'currency', CurrencyDef> => made('currency', currency)

declare module '@gf/story' {
  interface ContentKinds {
    currency: CurrencyDef
  }
}
contentKind('currency', {
  noun: 'currency',
  strings: (c, add) => {
    add(`currency.${c.id}.name`, c.name)
    if (c.plural) add(`currency.${c.id}.plural`, c.plural)
  },
})

export class Wallet {
  private readonly content: Content
  private readonly purses = new Map<string, number>()
  /** @internal */
  _changed: (currency: string, by: number) => void = () => {}

  constructor(content: Content) {
    this.content = content
  }

  count(currency: string): number {
    return this.purses.get(currency) ?? 0
  }
  give(currency: string, amount: number) {
    const max = this.content.get('currency', currency).max ?? Number.POSITIVE_INFINITY
    const before = this.count(currency)
    const after = Math.min(max, before + Math.round(amount))
    if (after === before) return
    this.purses.set(currency, after)
    this._changed(currency, after - before)
  }
  take(currency: string, amount: number): boolean {
    const have = this.count(currency)
    if (have < amount) return false
    if (amount > 0) {
      this.purses.set(currency, have - amount)
      this._changed(currency, -amount)
    }
    return true
  }
  all(): { id: string; amount: number }[] {
    return this.content.all('currency').map((c) => ({ id: c.id, amount: this.count(c.id) }))
  }

  /** Empty it. `endOfRun` only takes what belonged to the run. */
  clear(endOfRun = false) {
    for (const [id, n] of [...this.purses]) {
      if (endOfRun && !this.content.find('currency', id)?.perRun) continue
      this.purses.delete(id)
      this._changed(id, -n)
    }
  }
  save() {
    return Object.fromEntries(this.purses)
  }
  load(d: Record<string, number>) {
    this.purses.clear()
    for (const [k, v] of Object.entries(d)) if (this.content.has('currency', k)) this.purses.set(k, v)
  }
}
