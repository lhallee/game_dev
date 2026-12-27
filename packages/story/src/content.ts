import type { Condition } from './conditions.ts'
import type { Effects } from './effects.ts'

/**
 * Every kind of content, keyed by the word for one of them. Packages and games
 * add kinds by extending this interface and calling `contentKind`.
 */
export interface ContentKinds {}
export type ContentKind = keyof ContentKinds & string

declare const brand: unique symbol
/** Marks what a definition is, so a place can't be passed where a person belongs. Exists only in types. */
export type Made<K extends string, D> = D & { readonly [brand]?: K }
/** Points at a piece of content: the definition itself, or its id. Use the id when importing would go in a circle. */
export type Ref<K extends string = string> = string | { readonly id: string; readonly [brand]?: K }

export const idOf = (ref: Ref<any>): string => (typeof ref === 'string' ? ref : ref.id)

const kindOf = new WeakMap<object, ContentKind>()

/** Record what kind of content a definition is. Every `define...` function ends with this. */
export function made<K extends ContentKind, D extends object>(kind: K, def: D): Made<K, D> {
  kindOf.set(def, kind)
  return def
}

/**
 * Collect a definition's mentions of other content. The validator passes one of
 * these to every kind, so each kind only has to say what it refers to.
 */
export interface Visitor {
  /** Name the part being looked at, for messages: `at('stage ask', () => ...)`. */
  at(part: string, inside: () => void): void
  /** Mention other content that must exist. */
  ref(kind: string, ref: Ref<any> | undefined): void
  condition(c: Condition | undefined): void
  effects(e: Effects | undefined): void
  /** Say that playing this content can cause something, such as `can('item', 'bread')`. */
  can(what: string, id: string, amount?: number | string | boolean): void
  /** Say that something here depends on this happening, and how much of it there must be. */
  wants(what: string, id: string, amount?: number): void
  error(message: string): void
  warn(message: string): void
}

export interface KindInfo<D> {
  /** What to call one in a message. */
  noun: string
  visit?(def: D, v: Visitor): void
  /** Report text the player reads, with a stable key, so it can be translated. */
  strings?(def: D, add: (key: string, text: string) => void): void
  /**
   * What to tell the author when nothing brings one of these into play, or null
   * if this one is there regardless. Whatever uses it says so with
   * `can(kind, id)`. What an unused one would give doesn't count as available:
   * a loot table nobody drops gives nothing.
   */
  unused?(def: D): string | null
}
const kinds = new Map<string, KindInfo<any>>()

export function contentKind<K extends ContentKind>(kind: K, info: KindInfo<ContentKinds[K]>) {
  kinds.set(kind, info)
}
export const kindInfo = (kind: string): KindInfo<any> => kinds.get(kind) ?? { noun: kind }
export const allKinds = (): ContentKind[] => [...kinds.keys()] as ContentKind[]

/** How to check mentions of things that aren't simply the id of a definition, such as a quest's stage. */
export interface RefInfo {
  noun: string
  /** Every valid id. Return null when that can't be known, so nothing gets reported. */
  known(content: Content): Iterable<string> | null
  /** What players call it, for things without a definition of their own, such as a single stat. */
  name?(content: Content, id: string): string | undefined
}
const refs = new Map<string, RefInfo>()
/** Describe a kind of mention for the validator. Kinds of content work without this. */
export function refKind(name: string, info: RefInfo) {
  refs.set(name, info)
}
export function refInfo(name: string): RefInfo {
  return refs.get(name) ?? { noun: kindInfo(name).noun, known: (c) => c.ids(name) }
}

/** Everything a game's writers and designers have made, indexed by kind and id. */
export class Content {
  /** Things that game code causes. See `fromCode`. */
  readonly code = new Set<string>()
  private readonly lists = new Map<string, any[]>()
  private readonly index = new Map<string, Map<string, any>>()
  /** Ids defined more than once. The first definition wins. */
  readonly duplicates: { kind: string; id: string }[] = []

  add(kind: ContentKind, def: any): this {
    let list = this.lists.get(kind)
    let byId = this.index.get(kind)
    if (!list || !byId) {
      this.lists.set(kind, (list = []))
      this.index.set(kind, (byId = new Map()))
    }
    if (list.includes(def)) return this
    if (byId.has(def.id)) {
      this.duplicates.push({ kind, id: def.id })
      return this
    }
    list.push(def)
    byId.set(def.id, def)
    return this
  }

  /**
   * Tell the tools about things that code does rather than content, so they
   * aren't reported as missing: `content.fromCode('signal', 'bell-rung')`,
   * `content.fromCode('fact', 'swam-the-lake')`, or
   * `content.fromCode('scene', 'title-screen')` for one that code plays.
   */
  fromCode(what: ContentKind | 'signal' | 'fact' | (string & {}), ...ids: string[]): this {
    for (const id of ids) this.code.add(`${what} ${id}`)
    return this
  }

  all<K extends ContentKind>(kind: K): readonly ContentKinds[K][] {
    return this.lists.get(kind) ?? []
  }
  find<K extends ContentKind>(kind: K, ref: Ref<K>): ContentKinds[K] | undefined {
    return this.index.get(kind)?.get(idOf(ref))
  }
  /** Look something up, or explain what's wrong with the id. */
  get<K extends ContentKind>(kind: K, ref: Ref<K>): ContentKinds[K] {
    const def = this.find(kind, ref)
    if (!def) throw new Error(unknown(kindInfo(kind).noun, idOf(ref), this.ids(kind)))
    return def
  }
  has(kind: string, ref: Ref<any>): boolean {
    return this.index.get(kind)?.has(idOf(ref)) === true
  }
  ids(kind: string): string[] {
    return [...(this.index.get(kind)?.keys() ?? [])]
  }
  /**
   * The display name of something, or its id if it has none. Money can be given
   * wherever items can, so a kind that doesn't have the id falls back to others.
   */
  nameOf(kind: string, ref: Ref<any>, count = 1): string {
    const id = idOf(ref)
    const own = refs.get(kind)?.name?.(this, id)
    if (own !== undefined) return own
    let def = this.index.get(kind)?.get(id)
    if (!def) for (const m of this.index.values()) def ??= m.get(id)
    return (count === 1 ? undefined : def?.plural) ?? def?.name ?? def?.title ?? id
  }
}

/**
 * Gather definitions into one set. Pass whole modules, single definitions, or
 * other sets; anything that isn't content is ignored.
 *
 *   import * as people from './people.ts'
 *   import * as quests from './quests.ts'
 *   export const content = collectContent(people, quests)
 *
 * With Vite, every file in a folder at once:
 *
 *   collectContent(...Object.values(import.meta.glob('./content/*.ts', { eager: true })))
 */
export function collectContent(...sources: readonly unknown[]): Content {
  const out = new Content()
  const visit = (v: unknown, deep: boolean) => {
    if (v === null || typeof v !== 'object') return
    if (v instanceof Content) {
      for (const k of allKinds()) for (const d of v.all(k)) out.add(k, d)
      for (const s of v.code) out.code.add(s)
      out.duplicates.push(...v.duplicates)
      return
    }
    const kind = kindOf.get(v)
    if (kind) out.add(kind, v)
    else if (deep) for (const inner of Object.values(v)) visit(inner, Array.isArray(inner))
  }
  for (const s of sources) visit(s, true)
  return out
}

/** "No person has the id "marne". Did you mean "maren"?" */
export function unknown(noun: string, id: string, known: readonly string[]): string {
  const near = closest(id, known)
  const hint = near ? ` Did you mean "${near}"?` : known.length === 0 ? ` No ${noun} has been defined yet.` : ''
  return `No ${noun} has the id "${id}".${hint}`
}

/** The known word nearest to a misspelled one, if any is close enough to be a typo. */
export function closest(word: string, known: readonly string[]): string | undefined {
  let best: string | undefined
  let bestDistance = Math.max(2, Math.floor(word.length / 3)) + 1
  for (const k of known) {
    const d = editDistance(word, k)
    if (d < bestDistance) {
      bestDistance = d
      best = k
    }
  }
  return best
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    row = next
  }
  return row[b.length]
}
