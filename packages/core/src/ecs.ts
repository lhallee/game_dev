/** An entity is just an id. All its data lives in components. */
export type Entity = number

export interface ComponentInit<T extends object = object> {
  readonly def: ComponentDef<T>
  readonly value: T
}

export interface ComponentDef<T extends object> {
  (init?: Partial<T>): ComponentInit<T>
  readonly id: number
  readonly key: string
  readonly make: (init?: Partial<T>) => T
}

type Values<C extends readonly ComponentDef<any>[]> = {
  [K in keyof C]: C[K] extends ComponentDef<infer T> ? T : never
}

let nextComponentId = 0

/**
 * Define a component: a named bag of plain data with defaults.
 *
 *   const Health = defineComponent('Health', () => ({ hp: 100, max: 100 }))
 *   world.spawn(Health({ hp: 40 }), Position())
 */
export function defineComponent<T extends object>(key: string, defaults: () => T): ComponentDef<T> {
  const make = (init?: Partial<T>): T => {
    const v = defaults()
    if (init) for (const k in init) if (init[k] !== undefined) v[k] = init[k] as T[typeof k]
    return v
  }
  const def = ((init?: Partial<T>) => ({ def, value: make(init) })) as unknown as ComponentDef<T>
  Object.defineProperties(def, {
    id: { value: nextComponentId++ },
    key: { value: key },
    make: { value: make },
  })
  return def
}

/** A live list of every entity that has all the given components. */
export class Query {
  readonly defs: readonly ComponentDef<any>[]
  readonly entities: Entity[] = []
  private readonly index = new Map<Entity, number>()
  constructor(defs: readonly ComponentDef<any>[]) {
    this.defs = defs
  }
  get size() {
    return this.entities.length
  }
  has(e: Entity) {
    return this.index.has(e)
  }
  /** @internal */
  _add(e: Entity) {
    if (this.index.has(e)) return
    this.index.set(e, this.entities.length)
    this.entities.push(e)
  }
  /** @internal */
  _remove(e: Entity) {
    const i = this.index.get(e)
    if (i === undefined) return
    const last = this.entities.pop() as Entity
    this.index.delete(e)
    if (last !== e) {
      this.entities[i] = last
      this.index.set(last, i)
    }
  }
  [Symbol.iterator]() {
    // Iterate a snapshot, so systems may spawn, destroy, and re-tag freely.
    return this.entities.slice()[Symbol.iterator]()
  }
}

type Hook = (e: Entity, value: any) => void

const NONE: Map<Entity, any> = new Map()

/** Finds a query by its components, one after the other, without making anything. */
interface Lookup {
  query: Query | null
  next: Map<ComponentDef<any>, Lookup>
}

/** Entities, components, and queries. Systems live in `Game`, not here. */
export class World {
  private next = 1
  private readonly alive = new Set<Entity>()
  private readonly doomed = new Set<Entity>()
  private readonly stores: Map<Entity, any>[] = []
  private readonly defs: ComponentDef<any>[] = []
  private readonly queries = new Map<string, Query>()
  private readonly lookup: Lookup = { query: null, next: new Map() }
  /** Lists for `each` to work from, used again and again. */
  private readonly spare: Entity[][] = []
  private readonly byComponent: Query[][] = []
  private readonly addHooks: Hook[][] = []
  private readonly removeHooks: Hook[][] = []

  spawn(...components: ComponentInit<any>[]): Entity {
    const e = this.next++
    this.alive.add(e)
    // Write all the data first, so hooks and queries only see complete entities.
    for (const c of components) this.store(c.def).set(e, c.value)
    for (const c of components) this.link(e, c.def)
    for (const c of components) for (const h of this.addHooks[c.def.id] ?? []) h(e, c.value)
    return e
  }

  exists(e: Entity | undefined | null): e is Entity {
    return e != null && this.alive.has(e) && !this.doomed.has(e)
  }

  /** Mark for removal. The entity disappears at the next `flush` (end of the current phase). */
  destroy(e: Entity) {
    if (this.alive.has(e)) this.doomed.add(e)
  }

  /** Remove destroyed entities. `Game` calls this between phases. */
  flush() {
    while (this.doomed.size > 0) {
      const batch = [...this.doomed]
      for (const e of batch) {
        for (const def of this.defs) if (def && this.stores[def.id].has(e)) this.remove(e, def)
        this.alive.delete(e)
        this.doomed.delete(e)
      }
    }
  }

  add<T extends object>(e: Entity, c: ComponentInit<T>): T {
    if (!this.alive.has(e)) throw new Error(`Cannot add ${c.def.key}: entity ${e} does not exist`)
    const store = this.store(c.def)
    const isNew = !store.has(e)
    if (!isNew) for (const h of this.removeHooks[c.def.id] ?? []) h(e, store.get(e))
    store.set(e, c.value)
    if (isNew) this.link(e, c.def)
    for (const h of this.addHooks[c.def.id] ?? []) h(e, c.value)
    return c.value
  }

  remove(e: Entity, def: ComponentDef<any>) {
    const store = this.stores[def.id]
    const value = store?.get(e)
    if (value === undefined) return
    for (const h of this.removeHooks[def.id] ?? []) h(e, value)
    for (const q of this.byComponent[def.id] ?? []) q._remove(e)
    store.delete(e)
  }

  get<T extends object>(e: Entity, def: ComponentDef<T>): T | undefined {
    return this.stores[def.id]?.get(e)
  }

  /** Like `get`, but throws when the component is missing. */
  need<T extends object>(e: Entity, def: ComponentDef<T>): T {
    const v = this.stores[def.id]?.get(e)
    if (v === undefined) throw new Error(`Entity ${e} has no ${def.key}`)
    return v
  }

  has(e: Entity, ...defs: ComponentDef<any>[]): boolean {
    return defs.every((d) => this.stores[d.id]?.has(e) === true)
  }

  query(...defs: ComponentDef<any>[]): Query {
    return this.find(defs)
  }

  private find(defs: readonly ComponentDef<any>[]): Query {
    let at = this.lookup
    // Looping by index here and in `each`, because an iterator would be garbage.
    for (let i = 0; i < defs.length; i++) {
      let next = at.next.get(defs[i])
      if (!next) at.next.set(defs[i], (next = { query: null, next: new Map() }))
      at = next
    }
    return (at.query ??= this.make(defs))
  }

  /** The same components in another order share one query. */
  private make(defs: readonly ComponentDef<any>[]): Query {
    const key = defs
      .map((d) => d.id)
      .sort((a, b) => a - b)
      .join(',')
    let q = this.queries.get(key)
    if (!q) {
      q = new Query(defs)
      this.queries.set(key, q)
      for (const d of defs) {
        this.store(d)
        ;(this.byComponent[d.id] ??= []).push(q)
      }
      for (const e of this.alive) if (this.has(e, ...defs)) q._add(e)
    }
    return q
  }

  /**
   * Run `fn` for each entity with all the components, skipping destroyed ones.
   * `fn` may spawn, destroy, and re-tag freely. This runs hundreds of times a
   * frame, so it leaves nothing behind for the garbage collector.
   */
  each<const C extends readonly ComponentDef<any>[]>(defs: C, fn: (e: Entity, ...values: Values<C>) => void) {
    const { entities } = this.find(defs)
    const count = entities.length
    if (count === 0) return
    const list = this.spare.pop() ?? []
    for (let i = 0; i < count; i++) list[i] = entities[i]
    const { stores, doomed } = this
    const run = fn as (e: Entity, ...values: any[]) => void
    const size = defs.length
    const a = size > 0 ? stores[defs[0].id] : NONE
    const b = size > 1 ? stores[defs[1].id] : NONE
    const c = size > 2 ? stores[defs[2].id] : NONE
    const d = size > 3 ? stores[defs[3].id] : NONE
    for (let i = 0; i < count; i++) {
      const e = list[i]
      if (doomed.has(e)) continue
      // An earlier turn of this loop may have taken a component away.
      const x = a.get(e)
      const y = b.get(e)
      const z = c.get(e)
      const w = d.get(e)
      if ((size > 0 && !x) || (size > 1 && !y) || (size > 2 && !z) || (size > 3 && !w)) continue
      if (size === 1) run(e, x)
      else if (size === 2) run(e, x, y)
      else if (size === 3) run(e, x, y, z)
      else if (size === 4) run(e, x, y, z, w)
      else {
        const values = defs.map((k) => stores[k.id].get(e))
        if (!values.includes(undefined)) run(e, ...values)
      }
    }
    this.spare.push(list)
  }

  /** The first match, for singletons such as the player. */
  first(...defs: ComponentDef<any>[]): Entity | undefined {
    const { entities } = this.find(defs)
    for (let i = 0; i < entities.length; i++) if (!this.doomed.has(entities[i])) return entities[i]
    return undefined
  }

  onAdd<T extends object>(def: ComponentDef<T>, fn: (e: Entity, value: T) => void) {
    ;(this.addHooks[def.id] ??= []).push(fn)
    this.store(def)
  }

  onRemove<T extends object>(def: ComponentDef<T>, fn: (e: Entity, value: T) => void) {
    ;(this.removeHooks[def.id] ??= []).push(fn)
    this.store(def)
  }

  get count() {
    return this.alive.size - this.doomed.size
  }

  /** Every living entity. For debugging tools; systems should use queries. */
  all(): Entity[] {
    return [...this.alive].filter((e) => !this.doomed.has(e))
  }

  /** Every component on an entity, by name. For debugging and tests. */
  inspect(e: Entity): Record<string, object> {
    const out: Record<string, object> = {}
    for (const d of this.defs) if (d && this.stores[d.id].has(e)) out[d.key] = this.stores[d.id].get(e)
    return out
  }

  clear() {
    for (const e of this.alive) this.doomed.add(e)
    this.flush()
  }

  private store<T extends object>(def: ComponentDef<T>): Map<Entity, T> {
    let s = this.stores[def.id]
    if (!s) {
      s = this.stores[def.id] = new Map()
      this.defs[def.id] = def
    }
    return s
  }

  private link(e: Entity, def: ComponentDef<any>) {
    for (const q of this.byComponent[def.id] ?? []) if (this.has(e, ...q.defs)) q._add(e)
  }
}
