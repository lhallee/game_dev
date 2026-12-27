import type { Content, Ref } from '@gf/story'
import { idOf, unknown } from '@gf/story'
import { type ItemDef, type ItemMake, type ItemStack, maxStack, rarityOf } from './items.ts'

/**
 * How much can be carried.
 *
 * - `list`: everything. For story games.
 * - `slots`: a number of stacks.
 * - `weight`: a total weight. `limit` can follow a stat.
 * - `grid`: a board where larger things take more cells.
 */
export type BagRules =
  | { mode: 'list' }
  | { mode: 'slots'; slots: number }
  | { mode: 'weight'; limit: number | (() => number) }
  | { mode: 'grid'; width: number; height: number }

/** What someone is carrying. */
export class Inventory {
  readonly rules: BagRules
  readonly stacks: ItemStack[] = []
  private readonly content: Content
  private nextUid = 1
  /** @internal */
  _changed: (item: string) => void = () => {}

  constructor(content: Content, rules: BagRules = { mode: 'list' }) {
    this.content = content
    this.rules = rules
  }

  private def(id: string): ItemDef {
    const d = this.content.find('item', id)
    if (!d) throw new Error(`${unknown('item', id, this.content.ids('item'))} Define it with defineItem.`)
    return d
  }

  count(item: Ref<'item'>): number {
    const id = idOf(item)
    let n = 0
    for (const s of this.stacks) if (s.item === id) n += s.count
    return n
  }
  find(uid: number): ItemStack | undefined {
    return this.stacks.find((s) => s.uid === uid)
  }
  ofKind(kind: string): ItemStack[] {
    return this.stacks.filter((s) => this.def(s.item).kind === kind)
  }
  get weight(): number {
    return this.stacks.reduce((w, s) => w + (this.def(s.item).weight ?? 0) * s.count, 0)
  }
  /** Stacks that take up a slot. Key items never do. */
  private get slotted(): number {
    return this.stacks.filter((s) => this.def(s.item).kind !== 'key').length
  }
  /** How full it is, or null when there's no limit. */
  get burden(): { value: number; max: number } | null {
    const r = this.rules
    if (r.mode === 'slots') return { value: this.slotted, max: r.slots }
    if (r.mode === 'weight') return { value: this.weight, max: typeof r.limit === 'number' ? r.limit : r.limit() }
    if (r.mode === 'grid') return { value: this.stacks.reduce((n, s) => n + area(this.def(s.item)), 0), max: r.width * r.height }
    return null
  }

  /** How many more of this would fit. */
  room(item: Ref<'item'>): number {
    const def = this.def(idOf(item))
    const r = this.rules
    if (r.mode === 'list') return Number.POSITIVE_INFINITY
    // Key items always fit, so a full bag can't stop the story.
    if (def.kind === 'key') return Number.POSITIVE_INFINITY
    if (r.mode === 'weight') {
      const each = def.weight ?? 0
      return each === 0 ? Number.POSITIVE_INFINITY : Math.max(0, Math.floor(((this.burden?.max ?? 0) - this.weight) / each + 1e-9))
    }
    const top = maxStack(def)
    let n = 0
    if (top > 1) for (const s of this.stacks) if (s.item === def.id && !s.make) n += top - s.count
    if (r.mode === 'slots') return n + Math.max(0, r.slots - this.slotted) * top
    const taken = this.cells()
    for (;;) {
      const at = this.freeCell(def, taken)
      if (!at) return n
      this.fill(taken, at.x, at.y, def, 0)
      n += top
    }
  }

  /** Put things in. Returns how many didn't fit. */
  add(item: Ref<'item'>, count = 1, make?: ItemMake): number {
    const def = this.def(idOf(item))
    const top = maxStack(def)
    let left = Math.min(count, this.room(def.id))
    const over = count - left
    const total = left
    if (!make && top > 1) {
      for (const s of this.stacks) {
        if (left === 0) break
        if (s.item !== def.id || s.make || s.count >= top) continue
        const n = Math.min(left, top - s.count)
        s.count += n
        left -= n
      }
    }
    while (left > 0) {
      const n = Math.min(left, top)
      const s: ItemStack = { uid: this.nextUid++, item: def.id, count: n, fresh: true }
      if (make) s.make = structuredClone(make)
      this.place(s, def)
      this.stacks.push(s)
      left -= n
    }
    if (total > 0) this._changed(def.id)
    return over
  }

  /** Take some out, from the smallest stacks first. Returns false, taking nothing, when there aren't enough. */
  remove(item: Ref<'item'>, count = 1): boolean {
    const id = idOf(item)
    if (this.count(id) < count) return false
    let left = count
    const own = this.stacks
      .filter((s) => s.item === id)
      .sort((a, b) => Number(a.kept ?? false) - Number(b.kept ?? false) || a.count - b.count)
    for (const s of own) {
      const n = Math.min(left, s.count)
      s.count -= n
      left -= n
      if (s.count === 0) this.stacks.splice(this.stacks.indexOf(s), 1)
      if (left === 0) break
    }
    if (count > 0) this._changed(id)
    return true
  }
  /** Take from one particular stack. Returns what was taken. */
  takeStack(uid: number, count = Number.POSITIVE_INFINITY): ItemStack | null {
    const s = this.find(uid)
    if (!s) return null
    const n = Math.min(count, s.count)
    const out: ItemStack = { ...s, count: n }
    s.count -= n
    if (s.count === 0) this.stacks.splice(this.stacks.indexOf(s), 1)
    this._changed(s.item)
    return out
  }
  /** Put back a stack that was taken out, keeping what makes it special. Returns false if there's no room. */
  putStack(s: ItemStack): boolean {
    if (this.room(s.item) < s.count) return false
    const def = this.def(s.item)
    if (!s.make && maxStack(def) > 1) return this.add(s.item, s.count) === 0
    const back = { ...s, uid: this.find(s.uid) ? this.nextUid++ : s.uid }
    this.place(back, def)
    this.stacks.push(back)
    this._changed(s.item)
    return true
  }
  /** Divide a stack in two. Returns the new one, or null if there's no room. */
  split(uid: number, count: number): ItemStack | null {
    const s = this.find(uid)
    const def = s && this.def(s.item)
    if (!s || !def || count < 1 || count >= s.count) return null
    if (this.rules.mode === 'slots' && def.kind !== 'key' && this.slotted >= this.rules.slots) return null
    const half: ItemStack = { ...s, uid: this.nextUid++, count }
    if (this.rules.mode === 'grid' && !this.place(half, def)) return null
    s.count -= count
    this.stacks.splice(this.stacks.indexOf(s) + 1, 0, half)
    this._changed(s.item)
    return half
  }
  /** Move a stack: to a cell of a grid, or before another stack. Trades places or merges when something is there. */
  move(uid: number, to: { x: number; y: number } | { before: number | null }): boolean {
    const s = this.find(uid)
    if (!s) return false
    if ('before' in to) {
      this.stacks.splice(this.stacks.indexOf(s), 1)
      const at = to.before === null ? -1 : this.stacks.findIndex((o) => o.uid === to.before)
      if (at < 0) this.stacks.push(s)
      else this.stacks.splice(at, 0, s)
      this._changed(s.item)
      return true
    }
    if (this.rules.mode !== 'grid') return false
    const def = this.def(s.item)
    const cells = this.cells(s.uid)
    const hit = this.fits(cells, to.x, to.y, def)
    if (hit === null) return false
    if (hit.length > 1) return false
    const other = hit.length ? (this.find(hit[0]) as ItemStack) : null
    if (other) {
      const top = maxStack(def)
      if (other.item === s.item && !other.make && !s.make && other.count < top) {
        const n = Math.min(s.count, top - other.count)
        other.count += n
        s.count -= n
        if (s.count === 0) this.stacks.splice(this.stacks.indexOf(s), 1)
        this._changed(s.item)
        return true
      }
      // Trade places if the other one fits where this one was.
      const without = this.cells(s.uid, other.uid)
      this.fill(without, to.x, to.y, def, s.uid)
      const back = this.fits(without, s.x ?? 0, s.y ?? 0, this.def(other.item))
      if (!back || back.length) return false
      other.x = s.x
      other.y = s.y
    }
    s.x = to.x
    s.y = to.y
    this._changed(s.item)
    return true
  }

  /** Merge partial stacks and put everything in order. */
  sort(by: 'kind' | 'name' | 'rarity' | 'value' | 'newest' = 'kind') {
    const plain = new Map<string, number>()
    const special: ItemStack[] = []
    for (const s of this.stacks) {
      if (!s.make && !s.kept && maxStack(this.def(s.item)) > 1) plain.set(s.item, (plain.get(s.item) ?? 0) + s.count)
      else special.push(s)
    }
    const merged: ItemStack[] = [...special]
    for (const [item, n] of plain) {
      const top = maxStack(this.def(item))
      const olds = this.stacks.filter((s) => s.item === item && !s.make && !s.kept)
      for (let left = n, i = 0; left > 0; left -= top, i++) merged.push({ ...olds[i], count: Math.min(top, left) })
    }
    const key = (s: ItemStack): (string | number)[] => {
      const d = this.def(s.item)
      const rank = -rarityOf(d, s.make).rank
      if (by === 'name') return [d.name]
      if (by === 'rarity') return [rank, d.kind, d.name]
      if (by === 'value') return [-(d.value ?? 0), d.name]
      if (by === 'newest') return [-s.uid]
      return [d.kind, rank, d.name]
    }
    merged.sort((a, b) => {
      const ka = key(a)
      const kb = key(b)
      for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1
      return a.uid - b.uid
    })
    const before = this.stacks.map((s) => ({ ...s }))
    this.stacks.length = 0
    if (this.rules.mode === 'grid') {
      // Largest first packs best. If it still doesn't fit, leave everything as it was.
      const order = [...merged].sort((a, b) => area(this.def(b.item)) - area(this.def(a.item)))
      for (const s of order) {
        s.x = s.y = undefined
        if (!this.place(s, this.def(s.item))) {
          this.stacks.splice(0, this.stacks.length, ...before)
          return
        }
        this.stacks.push(s)
      }
    } else this.stacks.push(...merged)
    this._changed('')
  }

  // --- the grid ---

  /** Which stack covers each cell. 0 is free. */
  private cells(...except: number[]): Int32Array {
    const r = this.rules as Extract<BagRules, { mode: 'grid' }>
    const out = new Int32Array(r.width * r.height)
    for (const s of this.stacks) {
      if (s.x === undefined || s.y === undefined || except.includes(s.uid)) continue
      this.fill(out, s.x, s.y, this.def(s.item), s.uid)
    }
    return out
  }
  private fill(cells: Int32Array, x: number, y: number, def: ItemDef, uid: number) {
    const { width } = this.rules as Extract<BagRules, { mode: 'grid' }>
    const [w, h] = def.size ?? [1, 1]
    // Zero means free, so mark a cell that has no stack yet with -1.
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) cells[(y + j) * width + x + i] = uid || -1
  }
  /** Stacks in the way, or null when it would stick out over the edge. */
  private fits(cells: Int32Array, x: number, y: number, def: ItemDef): number[] | null {
    const { width, height } = this.rules as Extract<BagRules, { mode: 'grid' }>
    const [w, h] = def.size ?? [1, 1]
    if (x < 0 || y < 0 || x + w > width || y + h > height) return null
    const hit = new Set<number>()
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (cells[(y + j) * width + x + i]) hit.add(cells[(y + j) * width + x + i])
    return [...hit]
  }
  private freeCell(def: ItemDef, cells: Int32Array): { x: number; y: number } | null {
    const { width, height } = this.rules as Extract<BagRules, { mode: 'grid' }>
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (this.fits(cells, x, y, def)?.length === 0) return { x, y }
    return null
  }
  private place(s: ItemStack, def: ItemDef): boolean {
    if (this.rules.mode !== 'grid') return true
    const at = this.freeCell(def, this.cells())
    // Key items are carried even when there's no cell for them.
    if (!at) return def.kind === 'key'
    s.x = at.x
    s.y = at.y
    return true
  }

  clear() {
    this.stacks.length = 0
    this._changed('')
  }
  save() {
    return { next: this.nextUid, stacks: structuredClone(this.stacks) }
  }
  /** Items that no longer exist are dropped. */
  load(d: ReturnType<Inventory['save']>) {
    this.stacks.length = 0
    this.nextUid = d.next
    for (const s of d.stacks) if (this.content.has('item', s.item)) this.stacks.push(structuredClone(s))
  }
}
const area = (d: ItemDef) => (d.size ? d.size[0] * d.size[1] : 1)
