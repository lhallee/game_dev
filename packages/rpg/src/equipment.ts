import { type Condition, type Content, idOf } from '@gf/story'
import type { Inventory } from './inventory.ts'
import { grantsOf, type ItemDef, type ItemStack, itemName, type Slot } from './items.ts'
import type { Grant, StatSheet } from './stats.ts'

export const defaultSlots: readonly Slot[] = ['main', 'off', 'head', 'body', 'hands', 'legs', 'feet', 'neck', 'ring', 'ring-2']

/** What equipment needs to know about whoever wears it. */
export interface Wearer {
  readonly sheet: StatSheet
  readonly inventory: Inventory
  check(c: Condition | undefined): boolean
  describe(c: Condition | undefined): string
  granted(source: string, label: string, grants: readonly Grant[], scale: number): void
}

export interface StatChange {
  stat: string
  name: string
  from: number
  to: number
}

/** What a character is wearing, with set bonuses, saved outfits, and side-by-side comparison. */
export class Equipment {
  readonly slots: readonly Slot[]
  private readonly content: Content
  private readonly who: Wearer
  private readonly worn = new Map<Slot, ItemStack>()
  /** Outfits by name: which item was in each slot. */
  private readonly outfits = new Map<string, Partial<Record<Slot, number>>>()
  /** @internal */
  _changed: (slot: Slot) => void = () => {}

  constructor(content: Content, who: Wearer, slots: readonly Slot[] = defaultSlots) {
    this.content = content
    this.who = who
    this.slots = slots
  }

  get(slot: Slot): ItemStack | null {
    return this.worn.get(slot) ?? null
  }
  /** Everything worn, in the order of the slots. */
  all(): { slot: Slot; stack: ItemStack }[] {
    return this.slots.flatMap((slot) => {
      const stack = this.worn.get(slot)
      return stack ? [{ slot, stack }] : []
    })
  }
  has(item: string): boolean {
    return [...this.worn.values()].some((s) => s.item === item)
  }
  /** Tags of the worn weapon, so masteries know what's being used. */
  tagsOf(slot: Slot): readonly string[] {
    const s = this.worn.get(slot)
    return s ? (this.def(s.item).tags ?? []) : []
  }

  /** Slots this item could go in. A second ring slot takes rings too. */
  slotsFor(item: string): Slot[] {
    const d = this.def(item)
    return d.slot === undefined ? [] : this.slots.filter((s) => s === d.slot || s.replace(/-\d+$/, '') === d.slot)
  }
  whyNot(item: string): string | null {
    const d = this.def(item)
    if (this.slotsFor(item).length === 0) return "Can't be worn"
    if (d.level !== undefined && this.who.sheet.level < d.level) return `Requires level ${d.level}`
    if (!this.who.check(d.needs)) return `Requires ${this.who.describe(d.needs)}`
    return null
  }

  /** Put on something from the inventory. What was there goes back in. Returns false if it can't be worn or there's no room. */
  equip(uid: number, slot?: Slot): boolean {
    const { inventory } = this.who
    const s = inventory.find(uid)
    if (!s || this.whyNot(s.item) !== null) return false
    const options = this.slotsFor(s.item)
    const to = slot ?? options.find((o) => !this.worn.has(o)) ?? options[0]
    if (!options.includes(to)) return false
    const d = this.def(s.item)
    // Everything that has to come off: the slot itself, slots this also fills, and anything that fills this slot from elsewhere.
    const off = new Set<Slot>([to, ...(d.alsoFills ?? [])].filter((x) => this.worn.has(x)))
    for (const [other, w] of this.worn) if (this.def(w.item).alsoFills?.includes(to)) off.add(other)
    const taken = inventory.takeStack(uid, 1) as ItemStack
    const removed: [Slot, ItemStack][] = []
    for (const x of off) {
      const old = this.worn.get(x) as ItemStack
      if (!inventory.putStack(old)) {
        // No room, so undo everything.
        for (const [back, st] of removed) {
          inventory.takeStack(st.uid)
          this.wear(back, st)
        }
        inventory.putStack(taken)
        return false
      }
      this.strip(x)
      removed.push([x, old])
    }
    this.wear(to, { ...taken, fresh: false, x: undefined, y: undefined })
    return true
  }
  unequip(slot: Slot): boolean {
    const s = this.worn.get(slot)
    if (!s || !this.who.inventory.putStack(s)) return false
    this.strip(slot)
    return true
  }

  /** @internal Take something off and get rid of it, as when it's handed over. */
  _discard(slot: Slot): ItemStack | null {
    const s = this.worn.get(slot) ?? null
    if (s) this.strip(slot)
    return s
  }
  /** @internal */
  _clear() {
    for (const slot of [...this.worn.keys()]) this.strip(slot)
    this.outfits.clear()
  }

  private wear(slot: Slot, s: ItemStack) {
    this.worn.set(slot, s)
    this.refresh(slot)
    this.refreshSets()
    this._changed(slot)
  }
  private strip(slot: Slot) {
    this.worn.delete(slot)
    this.refresh(slot)
    this.refreshSets()
    this._changed(slot)
  }
  /** Re-apply what a slot gives, after an upgrade or a new gem. */
  refresh(slot: Slot) {
    const s = this.worn.get(slot)
    this.who.granted(`gear:${slot}`, s ? itemName(this.content, s) : slot, s ? grantsOf(this.content, s) : [], s ? 1 : 0)
  }
  private refreshSets() {
    for (const [set, n] of this.setCounts()) {
      const def = this.content.get('itemSet', set)
      const gives = Object.entries(def.bonuses).flatMap(([need, g]) => (n >= Number(need) ? g : []))
      this.who.granted(`set:${set}`, def.name, gives, gives.length ? 1 : 0)
    }
  }
  /** Pieces worn of each set, including sets with none left. */
  private setCounts(): Map<string, number> {
    const out = new Map<string, number>(this.content.all('itemSet').map((s) => [s.id, 0]))
    for (const id of new Set([...this.worn.values()].map((w) => w.item))) {
      const { set } = this.def(id)
      if (set !== undefined) out.set(idOf(set), (out.get(idOf(set)) ?? 0) + 1)
    }
    return out
  }
  /** Progress on each set the character has begun. */
  sets(): { id: string; name: string; worn: number; bonuses: { need: number; active: boolean }[] }[] {
    return [...this.setCounts()]
      .filter(([, n]) => n > 0)
      .map(([id, worn]) => {
        const def = this.content.get('itemSet', id)
        return { id, name: def.name, worn, bonuses: Object.keys(def.bonuses).map((k) => ({ need: Number(k), active: worn >= Number(k) })) }
      })
  }

  /** How stats would change by wearing this instead of what's in the slot. Only stats that differ are listed. */
  compare(s: Pick<ItemStack, 'item' | 'make'>, slot?: Slot): StatChange[] {
    const to = slot ?? this.slotsFor(s.item)[0]
    if (to === undefined) return []
    const d = this.def(s.item)
    const changes = [{ source: `gear:${to}`, grants: grantsOf(this.content, s) }]
    for (const x of d.alsoFills ?? []) changes.push({ source: `gear:${x}`, grants: [] })
    // Work out set bonuses as they would be.
    const after = new Map(this.worn)
    after.set(to, s as ItemStack)
    for (const x of d.alsoFills ?? []) after.delete(x)
    for (const def of this.content.all('itemSet')) {
      const n = new Set([...after.values()].filter((w) => w && idOfSet(this.def(w.item)) === def.id).map((w) => w.item)).size
      changes.push({ source: `set:${def.id}`, grants: Object.entries(def.bonuses).flatMap(([need, g]) => (n >= Number(need) ? g : [])) })
    }
    const { sheet } = this.who
    const stats = Object.keys(sheet.defs)
    const next = sheet.preview(changes, stats)
    return stats
      .filter((k) => Math.abs(next[k] - sheet.get(k)) > 1e-6)
      .map((k) => ({ stat: k, name: sheet.defs[k].name, from: sheet.get(k), to: next[k] }))
  }

  /** Remember what's worn now under a name. */
  saveOutfit(name: string) {
    this.outfits.set(name, Object.fromEntries([...this.worn].map(([slot, s]) => [slot, s.uid])))
  }
  /** Change into a saved outfit. Pieces that are gone leave their slot as it is. */
  wearOutfit(name: string): boolean {
    const o = this.outfits.get(name)
    if (!o) return false
    for (const slot of this.slots) {
      const uid = o[slot]
      if (uid !== undefined && this.worn.get(slot)?.uid !== uid) this.equip(uid, slot)
      else if (uid === undefined && this.worn.has(slot)) this.unequip(slot)
    }
    return true
  }
  get outfitNames(): string[] {
    return [...this.outfits.keys()]
  }

  /** Wear down what's in a slot. Something that breaks stays on but gives nothing until it's repaired. Returns true if it broke now. */
  use(slot: Slot, amount = 1): boolean {
    const s = this.worn.get(slot)
    if (!s?.make || s.make.wear === undefined || s.make.wear <= 0) return false
    s.make.wear = Math.max(0, s.make.wear - amount)
    if (s.make.wear > 0) return false
    this.refresh(slot)
    this._changed(slot)
    return true
  }

  private def(item: string): ItemDef {
    return this.content.get('item', item)
  }

  save() {
    return { worn: Object.fromEntries([...this.worn].map(([k, v]) => [k, structuredClone(v)])), outfits: Object.fromEntries(this.outfits) }
  }
  load(d: ReturnType<Equipment['save']>) {
    this._clear()
    for (const [slot, s] of Object.entries(d.worn))
      if (this.content.has('item', s.item) && this.slots.includes(slot)) this.wear(slot, structuredClone(s))
    for (const [k, v] of Object.entries(d.outfits)) this.outfits.set(k, v)
  }
}
const idOfSet = (d: ItemDef) => (d.set === undefined ? undefined : idOf(d.set))
