import type { Condition } from './conditions.ts'
import { type Content, contentKind, type Made, made, unknown } from './content.ts'
import type { Effect } from './effects.ts'

export type FactValue = boolean | number | string

/** One of a fixed set of words. Starts as the first. */
export interface FactOptions<T extends string = string> {
  readonly options: readonly T[]
}
export const oneOf = <const T extends string>(options: readonly T[]): FactOptions<T> => ({ options })

export type FactSpec = FactValue | FactOptions
type ValueOf<S> = S extends FactOptions<infer T> ? T : S extends boolean ? boolean : S extends number ? number : string
type KeysOf<F, T> = { [K in keyof F]: ValueOf<F[K]> extends T ? K : never }[keyof F] & string

/**
 * A list of facts, and typed ways to ask about and change them.
 *
 *   const facts = defineFacts({ 'met-elder': false, wolves: 0, gate: oneOf(['shut', 'open']) })
 *   if: facts.is('gate', 'open')
 *   do: facts.add('wolves')
 */
export class FactBook<F extends Record<string, FactSpec> = Record<string, FactSpec>> {
  readonly id: string
  readonly specs: F
  constructor(specs: F) {
    this.specs = specs
    this.id = Object.keys(specs).join(',')
  }

  /** True, above zero, or not empty. */
  has(fact: keyof F & string): Condition {
    return { fact }
  }
  not(fact: keyof F & string): Condition {
    return { not: { fact } }
  }
  is<K extends keyof F & string>(fact: K, value: ValueOf<F[K]>): Condition {
    return { fact, is: value as FactValue }
  }
  isNot<K extends keyof F & string>(fact: K, value: ValueOf<F[K]>): Condition {
    return { fact, isNot: value as FactValue }
  }
  atLeast(fact: KeysOf<F, number>, n: number): Condition {
    return { fact, atLeast: n }
  }
  /** Strictly less than. */
  below(fact: KeysOf<F, number>, n: number): Condition {
    return { not: { fact, atLeast: n } }
  }
  /** Set a fact. A yes-or-no fact becomes true unless told otherwise. */
  set<K extends keyof F & string>(fact: K, ...value: ValueOf<F[K]> extends boolean ? [value?: boolean] : [value: ValueOf<F[K]>]): Effect {
    return { set: fact, to: (value[0] as FactValue | undefined) ?? true }
  }
  add(fact: KeysOf<F, number>, by = 1): Effect {
    return { add: fact, by }
  }
  /** Point at a fact itself, for objectives such as `decide(facts.ref('gate'), ...)`. */
  ref(fact: keyof F & string): Made<'fact', { readonly id: string }> {
    return { id: fact }
  }
}

export function defineFacts<const F extends Record<string, FactSpec>>(facts: F): Made<'facts', FactBook<F>> {
  return made('facts', new FactBook(facts))
}

export const startValue = (spec: FactSpec): FactValue => (typeof spec === 'object' ? spec.options[0] : spec)

declare module './content.ts' {
  interface ContentKinds {
    facts: FactBook<any>
  }
}
contentKind('facts', {
  noun: 'fact list',
  visit: (book, v) => {
    for (const [name, spec] of Object.entries(book.specs as Record<string, FactSpec>)) {
      if (typeof spec === 'object' && spec.options.length < 2) v.at(name, () => v.warn('A choice needs at least two options.'))
    }
  },
})

type Watcher = (value: FactValue, before: FactValue, fact: string) => void

/** What is true in the story. Saved with the game; only changes are stored. */
export class Facts {
  private readonly specs = new Map<string, FactSpec>()
  private readonly values = new Map<string, FactValue>()
  private readonly watchers = new Map<string, Set<Watcher>>()

  constructor(content: Content) {
    for (const book of content.all('facts')) for (const [k, v] of Object.entries(book.specs)) this.specs.set(k, v as FactSpec)
  }

  get keys(): string[] {
    return [...this.specs.keys()]
  }
  get(fact: string): FactValue {
    const v = this.values.get(fact)
    return v !== undefined ? v : startValue(this.spec(fact))
  }
  num(fact: string): number {
    return Number(this.get(fact))
  }

  /** Set it. Without a value, it becomes true. */
  set(fact: string, value: FactValue = true) {
    const spec = this.spec(fact)
    const start = startValue(spec)
    if (typeof value !== typeof start) {
      throw new Error(`The fact "${fact}" holds a ${typeof start}, but was set to ${JSON.stringify(value)}.`)
    }
    if (typeof spec === 'object' && !spec.options.includes(value as string)) {
      throw new Error(`The fact "${fact}" can be ${spec.options.map((o) => `"${o}"`).join(', ')}, but was set to "${value}".`)
    }
    const before = this.get(fact)
    if (before === value) return
    if (value === start) this.values.delete(fact)
    else this.values.set(fact, value)
    for (const key of [fact, '*']) for (const fn of [...(this.watchers.get(key) ?? [])]) fn(value, before, fact)
  }
  add(fact: string, by = 1) {
    const v = this.get(fact)
    if (typeof v !== 'number') throw new Error(`The fact "${fact}" isn't a number, so nothing can be added to it.`)
    this.set(fact, v + by)
  }

  /** Watch one fact, or '*' for all of them. */
  on(fact: string, fn: Watcher): () => void {
    let set = this.watchers.get(fact)
    if (!set) this.watchers.set(fact, (set = new Set()))
    set.add(fn)
    return () => set.delete(fn)
  }

  save(): Record<string, FactValue> {
    return Object.fromEntries(this.values)
  }
  /** Facts that no longer exist are dropped, so old saves survive changes to the story. */
  load(data: Record<string, FactValue>) {
    this.values.clear()
    for (const [k, v] of Object.entries(data ?? {})) {
      const spec = this.specs.get(k)
      if (spec === undefined || typeof v !== typeof startValue(spec)) continue
      if (typeof spec === 'object' && !spec.options.includes(v as string)) continue
      this.values.set(k, v)
    }
  }

  private spec(fact: string): FactSpec {
    const s = this.specs.get(fact)
    if (s === undefined) throw new Error(`${unknown('fact', fact, this.keys)} Declare it with defineFacts.`)
    return s
  }
}
