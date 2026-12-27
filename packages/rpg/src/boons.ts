import { type Condition, type Content, contentKind, type Dice, idOf, type Made, made, type Ref } from '@gf/story'
import { type Rarity, rarities } from './items.ts'
import { type Grant, visitGrants } from './stats.ts'

/**
 * A gift that lasts for a run, or for good: a god's favor, a relic, a mutation.
 * Offer a few at a time and let the player choose.
 */
export interface BoonDef {
  id: string
  name: string
  about?: string
  rarity?: Rarity
  /** Families that offers can be limited to: 'water', 'thorns'. */
  tags?: readonly string[]
  gives: readonly Grant[]
  /** How many times it can be taken. 1 by default. */
  stacks?: number
  weight?: number
  if?: Condition
  /** Offered only to someone who has all of these. For combinations. */
  needs?: readonly Ref<'boon'>[]
  /** Never offered to someone who has one of these. */
  not?: readonly Ref<'boon'>[]
  /** Kept after a run ends. */
  lasting?: boolean
  icon?: string
}
export const defineBoon = (boon: BoonDef): Made<'boon', BoonDef> => made('boon', boon)

declare module '@gf/story' {
  interface ContentKinds {
    boon: BoonDef
  }
}
contentKind('boon', {
  noun: 'boon',
  visit: (b, v) => {
    visitGrants(b.gives, v)
    v.condition(b.if)
    for (const r of [...(b.needs ?? []), ...(b.not ?? [])]) v.ref('boon', r)
    if (b.rarity !== undefined && !(b.rarity in rarities))
      v.error(`"${b.rarity}" isn't a rarity. Known ones: ${Object.keys(rarities).join(', ')}.`)
    if (b.gives.length === 0) v.warn('This gives nothing.')
  },
  strings: (b, add) => {
    add(`boon.${b.id}.name`, b.name)
    if (b.about) add(`boon.${b.id}.about`, b.about)
  },
})

/** How often each rarity comes up in an offer, compared to common. */
const chances: Record<string, number> = { common: 1, uncommon: 0.6, rare: 0.3, epic: 0.12, legendary: 0.04 }

export class Boons {
  /** What's on offer right now, waiting for a choice. */
  offered: string[] = []
  private readonly content: Content
  private readonly granted: (source: string, label: string, grants: readonly Grant[], scale: number) => void
  private readonly check: (c: Condition | undefined) => boolean
  private readonly owned = new Map<string, number>()
  /** @internal */
  _changed: (boon: string, stacks: number) => void = () => {}

  constructor(
    content: Content,
    granted: (source: string, label: string, grants: readonly Grant[], scale: number) => void,
    check: (c: Condition | undefined) => boolean,
  ) {
    this.content = content
    this.granted = granted
    this.check = check
  }

  stacks(ref: Ref<'boon'>): number {
    return this.owned.get(idOf(ref)) ?? 0
  }
  all(): { id: string; stacks: number }[] {
    return [...this.owned].map(([id, stacks]) => ({ id, stacks }))
  }

  /** Whether it could turn up in an offer now. */
  fits(b: BoonDef): boolean {
    if (this.stacks(b.id) >= (b.stacks ?? 1)) return false
    if (b.needs?.some((n) => this.stacks(n) === 0) || b.not?.some((n) => this.stacks(n) > 0)) return false
    return this.check(b.if)
  }
  /** Put a few different boons up for choice. Fewer come up when there aren't enough. */
  offer(dice: Dice, o: { count?: number; tag?: string; luck?: number } = {}): string[] {
    const open = this.content.all('boon').filter((b) => (o.tag === undefined || b.tags?.includes(o.tag)) && this.fits(b))
    this.offered = []
    for (let i = 0; i < (o.count ?? 3); i++) {
      const pick = dice.weighted(open, (b) => {
        const r = b.rarity ?? 'common'
        return (b.weight ?? 1) * (chances[r] ?? 0.3) * (1 + (o.luck ?? 0) * (rarities[r]?.rank ?? 0))
      })
      if (!pick) break
      this.offered.push(pick.id)
      open.splice(open.indexOf(pick), 1)
    }
    return this.offered
  }
  /** Take one of those on offer. The rest are gone. */
  choose(id: string): boolean {
    if (!this.offered.includes(id)) return false
    this.offered = []
    this.take(id)
    return true
  }
  take(ref: Ref<'boon'>) {
    const b = this.content.get('boon', ref)
    const n = Math.min(b.stacks ?? 1, this.stacks(b.id) + 1)
    this.owned.set(b.id, n)
    this.granted(`boon:${b.id}`, b.name, b.gives, n)
    this._changed(b.id, n)
  }
  lose(ref: Ref<'boon'>) {
    const b = this.content.get('boon', ref)
    if (!this.owned.delete(b.id)) return
    this.granted(`boon:${b.id}`, b.name, b.gives, 0)
    this._changed(b.id, 0)
  }
  /** Give everything up. `endOfRun` keeps the ones that last. */
  clear(endOfRun = false) {
    this.offered = []
    for (const id of [...this.owned.keys()]) if (!endOfRun || !this.content.get('boon', id).lasting) this.lose(id)
  }

  save() {
    return { owned: Object.fromEntries(this.owned), offered: [...this.offered] }
  }
  load(d: ReturnType<Boons['save']>) {
    this.clear()
    for (const [id, n] of Object.entries(d.owned)) {
      const b = this.content.find('boon', id)
      if (!b) continue
      this.owned.set(id, Math.min(n, b.stacks ?? 1))
      this.granted(`boon:${id}`, b.name, b.gives, this.stacks(id))
    }
    this.offered = d.offered.filter((id) => this.content.has('boon', id))
  }
}
