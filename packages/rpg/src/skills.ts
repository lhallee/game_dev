import { type Condition, type Content, contentKind, idOf, type Made, made, type Ref } from '@gf/story'
import { describeGrant, type Grant, isModifier, type StatSheet, visitGrants } from './stats.ts'

export interface SkillNode<N extends string = string> {
  name: string
  /** What it does. `{moveSpeed}` is replaced with the amount at the current rank. Written from `gives` if left out. */
  about?: string
  /** Position in the tree, in steps: right and down. */
  at: readonly [x: number, y: number]
  /** Needs one of these first, or all of them with `needsAll`. */
  after?: N | readonly N[]
  needsAll?: boolean
  /** How many times it can be taken. 1 by default. Each rank gives the same again. */
  ranks?: number
  /** Points for each rank. 1 by default. */
  cost?: number
  /** Character level needed. */
  level?: number
  if?: Condition
  /** Taking this closes these off. */
  not?: N | readonly N[]
  gives: readonly Grant[]
  icon?: string
  /** Larger node that changes how the character plays. */
  major?: boolean
}
export interface SkillTreeDef<N extends string = string> {
  id: string
  name: string
  about?: string
  nodes: Readonly<Record<N, SkillNode<N>>>
}

export function defineSkillTree<const N extends string>(
  tree: Omit<SkillTreeDef, 'nodes'> & { nodes: Readonly<Record<N, SkillNode<NoInfer<N>>>> },
): Made<'skillTree', SkillTreeDef<N>> {
  return made('skillTree', tree as unknown as SkillTreeDef<N>)
}

declare module '@gf/story' {
  interface ContentKinds {
    skillTree: SkillTreeDef<any>
  }
}
const listOf = (x: string | readonly string[] | undefined): readonly string[] => (x === undefined ? [] : typeof x === 'string' ? [x] : x)

contentKind('skillTree', {
  noun: 'skill tree',
  visit: (raw, v) => {
    const t = raw as SkillTreeDef
    const spots = new Map<string, string>()
    const open = new Set(Object.keys(t.nodes).filter((n) => listOf(t.nodes[n].after).length === 0))
    for (let grew = true; grew; ) {
      grew = false
      for (const [id, n] of Object.entries(t.nodes)) {
        const after = listOf(n.after)
        if (open.has(id) || !(n.needsAll ? after.every((a) => open.has(a)) : after.some((a) => open.has(a)))) continue
        open.add(id)
        grew = true
      }
    }
    for (const [id, n] of Object.entries(t.nodes)) {
      v.at(id, () => {
        for (const other of [...listOf(n.after), ...listOf(n.not)])
          if (!(other in t.nodes)) v.error(`This tree has no node called "${other}".`)
        v.condition(n.if)
        visitGrants(n.gives, v)
        if (n.gives.length === 0) v.warn('This gives nothing.')
        if (!open.has(id)) v.error('Nothing leads here. Every node needs a way in that starts from one without `after`.')
        const spot = n.at.join()
        if (spots.has(spot)) v.warn(`This is drawn on top of "${spots.get(spot)}".`)
        spots.set(spot, id)
      })
    }
  },
  strings: (raw, add) => {
    const t = raw as SkillTreeDef
    add(`skill.${t.id}.name`, t.name)
    if (t.about) add(`skill.${t.id}.about`, t.about)
    for (const [id, n] of Object.entries(t.nodes)) {
      add(`skill.${t.id}.${id}.name`, n.name)
      if (n.about) add(`skill.${t.id}.${id}.about`, n.about)
    }
  },
})

export interface SkillNodeView {
  id: string
  name: string
  about: string
  icon: string | null
  x: number
  y: number
  after: readonly string[]
  rank: number
  ranks: number
  cost: number
  /** `closed` means another choice rules it out. */
  state: 'locked' | 'available' | 'owned' | 'full' | 'closed'
  /** Why it can't be taken now. */
  because: string | null
  major: boolean
}

/** What a skill set needs to know about its owner. */
export interface SkillOwner {
  readonly sheet: StatSheet
  check(c: Condition | undefined): boolean
  describe(c: Condition | undefined): string
  say(key: string, text: string): string
  /** Called when grants from a node change. A scale of 0 takes them away. */
  granted(source: string, label: string, grants: readonly Grant[], scale: number): void
}

/** The skills one character has learned. */
export class Skills {
  points = 0
  private readonly content: Content
  private readonly owner: SkillOwner
  /** Ranks by 'tree/node'. */
  private readonly ranks = new Map<string, number>()

  constructor(content: Content, owner: SkillOwner) {
    this.content = content
    this.owner = owner
  }

  rank(tree: Ref<'skillTree'>, node: string): number {
    return this.ranks.get(`${idOf(tree)}/${node}`) ?? 0
  }
  /** Points spent in one tree, or in all of them. */
  spent(tree?: Ref<'skillTree'>): number {
    let n = 0
    for (const [key, rank] of this.ranks) {
      const [t, node] = key.split('/')
      if (tree === undefined || t === idOf(tree)) n += rank * (this.node(t, node)?.cost ?? 1)
    }
    return n
  }

  /** Why a node can't be taken, or null if it can. */
  whyNot(tree: Ref<'skillTree'>, node: string): string | null {
    const def = this.content.get('skillTree', tree) as SkillTreeDef
    const n = def.nodes[node]
    if (!n) throw new Error(`The skill tree "${def.id}" has no node called "${node}".`)
    const name = (id: string) => this.owner.say(`skill.${def.id}.${id}.name`, def.nodes[id].name)
    const rival = this.rivalOf(def, node)
    if (rival) return `Closed off by ${name(rival)}`
    if (this.rank(def.id, node) >= (n.ranks ?? 1)) return 'Fully learned'
    const after = listOf(n.after)
    const has = (id: string) => this.rank(def.id, id) > 0
    if (after.length && !(n.needsAll ? after.every(has) : after.some(has)))
      return `Learn ${after.map(name).join(n.needsAll ? ' and ' : ' or ')} first`
    if (n.level !== undefined && this.owner.sheet.level < n.level) return `Requires level ${n.level}`
    if (!this.owner.check(n.if)) return `Requires ${this.owner.describe(n.if)}`
    const cost = n.cost ?? 1
    if (this.points < cost) return cost === 1 ? 'No skill points left' : `Costs ${cost} points`
    return null
  }
  private rivalOf(def: SkillTreeDef, node: string): string | undefined {
    const has = (id: string) => this.rank(def.id, id) > 0
    // Saying it on one side is enough.
    return Object.keys(def.nodes).find(
      (id) => has(id) && id !== node && (listOf(def.nodes[id].not).includes(node) || listOf(def.nodes[node].not).includes(id)),
    )
  }

  learn(tree: Ref<'skillTree'>, node: string): boolean {
    if (this.whyNot(tree, node) !== null) return false
    const def = this.content.get('skillTree', tree) as SkillTreeDef
    this.points -= def.nodes[node].cost ?? 1
    this.ranks.set(`${def.id}/${node}`, this.rank(def.id, node) + 1)
    this.give(def, node)
    return true
  }

  /** Take back every point in a tree, or in all trees. */
  respec(tree?: Ref<'skillTree'>) {
    for (const [key, rank] of [...this.ranks]) {
      const [t, node] = key.split('/')
      if (tree !== undefined && t !== idOf(tree)) continue
      const n = this.node(t, node)
      this.points += rank * (n?.cost ?? 1)
      this.ranks.delete(key)
      this.owner.granted(`skill:${key}`, n?.name ?? node, n?.gives ?? [], 0)
    }
  }

  view(tree: Ref<'skillTree'>): SkillNodeView[] {
    const def = this.content.get('skillTree', tree) as SkillTreeDef
    return Object.entries(def.nodes).map(([id, n]) => {
      const rank = this.rank(def.id, id)
      const because = this.whyNot(def.id, id)
      const full = rank >= (n.ranks ?? 1)
      const state = full ? 'full' : this.rivalOf(def, id) ? 'closed' : because === null ? 'available' : rank > 0 ? 'owned' : 'locked'
      const about = n.about
        ? this.fill(this.owner.say(`skill.${def.id}.${id}.about`, n.about), n, Math.max(1, rank))
        : this.summary(n, Math.max(1, rank))
      return {
        id,
        name: this.owner.say(`skill.${def.id}.${id}.name`, n.name),
        about,
        icon: n.icon ?? null,
        x: n.at[0],
        y: n.at[1],
        after: listOf(n.after),
        rank,
        ranks: n.ranks ?? 1,
        cost: n.cost ?? 1,
        state,
        because: full ? null : because,
        major: n.major === true,
      }
    })
  }
  private summary(n: SkillNode, rank: number): string {
    return n.gives.map((g) => describeGrant(g, this.owner.sheet.defs, rank)).join(', ')
  }
  private fill(text: string, n: SkillNode, rank: number): string {
    return text.replace(/\{([\w-]+)\}/g, (all, stat: string) => {
      const g = n.gives.find((x) => isModifier(x) && x.stat === stat)
      // "+6% Speed" without the name, since the sentence says it.
      return g
        ? describeGrant(g, this.owner.sheet.defs, rank)
            .replace(` ${this.owner.sheet.defs[stat]?.name ?? stat}`, '')
            .replace(/^\+/, '')
        : all
    })
  }

  private node(tree: string, node: string): SkillNode | undefined {
    return (this.content.find('skillTree', tree) as SkillTreeDef | undefined)?.nodes[node]
  }
  private give(def: SkillTreeDef, node: string) {
    const n = def.nodes[node]
    this.owner.granted(`skill:${def.id}/${node}`, n.name, n.gives, this.rank(def.id, node))
  }

  save() {
    return { points: this.points, ranks: Object.fromEntries(this.ranks) }
  }
  /** Points in nodes that no longer exist, or have fewer ranks now, are handed back. */
  load(d: ReturnType<Skills['save']>) {
    this.respec()
    this.points = d.points
    for (const [key, rank] of Object.entries(d.ranks)) {
      const [t, node] = key.split('/')
      const def = this.content.find('skillTree', t) as SkillTreeDef | undefined
      const n = def?.nodes[node]
      const kept = n ? Math.min(rank, n.ranks ?? 1) : 0
      this.points += (rank - kept) * (n?.cost ?? 1)
      if (!def || kept === 0) continue
      this.ranks.set(key, kept)
      this.give(def, node)
    }
  }
}
