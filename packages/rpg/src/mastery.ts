import { type Content, contentKind, idOf, type Made, made, type Ref } from '@gf/story'
import { type XpCurve, xpForLevel } from './levels.ts'
import { type Grant, visitGrants } from './stats.ts'

/**
 * Getting better at something by doing it: swords, fire magic, herb picking.
 * Use it instead of levels, or beside them.
 */
export interface MasteryDef {
  id: string
  name: string
  about?: string
  /**
   * What trains it. Any of: labels on a hit ('melee', 'spell'), an element
   * ('fire'), a tag of the weapon in hand ('staff'), or an activity: 'gather',
   * 'craft', 'trade'. Games can add words of their own with `practice`.
   */
  trains: readonly string[]
  /** Highest rank. 10 by default. */
  ranks?: number
  /** Practice each rank takes. 'gentle' by default. */
  curve?: XpCurve
  /** What each rank gives. */
  gives?: readonly Grant[]
  /** Extra gifts at certain ranks. */
  at?: Readonly<Record<number, readonly Grant[]>>
}
export const defineMastery = (mastery: MasteryDef): Made<'mastery', MasteryDef> => made('mastery', mastery)

declare module '@gf/story' {
  interface ContentKinds {
    mastery: MasteryDef
  }
}
contentKind('mastery', {
  noun: 'mastery',
  visit: (m, v) => {
    visitGrants(m.gives, v)
    if (m.trains.length === 0) v.error("Nothing trains this. List what does, such as ['melee'] or ['gather'].")
    for (const [rank, gives] of Object.entries(m.at ?? {})) {
      v.at(`rank ${rank}`, () => {
        visitGrants(gives, v)
        if (Number(rank) > (m.ranks ?? 10)) v.error(`It only goes up to rank ${m.ranks ?? 10}.`)
      })
    }
  },
  strings: (m, add) => {
    add(`mastery.${m.id}.name`, m.name)
    if (m.about) add(`mastery.${m.id}.about`, m.about)
  },
})

export interface MasteryView {
  id: string
  name: string
  rank: number
  ranks: number
  /** Progress to the next rank, 0 to 1. */
  progress: number
}

export class Masteries {
  private readonly content: Content
  private readonly granted: (source: string, label: string, grants: readonly Grant[], scale: number) => void
  private readonly state = new Map<string, { rank: number; xp: number }>()
  /** @internal */
  _onRank: (mastery: string, rank: number) => void = () => {}

  constructor(content: Content, granted: (source: string, label: string, grants: readonly Grant[], scale: number) => void) {
    this.content = content
    this.granted = granted
  }

  rank(ref: Ref<'mastery'>): number {
    return this.state.get(idOf(ref))?.rank ?? 0
  }

  /** Train everything that one of these words belongs to. */
  practice(words: readonly string[], amount: number) {
    for (const m of this.content.all('mastery')) if (m.trains.some((t) => words.includes(t))) this.gain(m, amount)
  }
  gain(ref: Ref<'mastery'>, amount: number) {
    const m = this.content.get('mastery', ref)
    let s = this.state.get(m.id)
    if (!s) this.state.set(m.id, (s = { rank: 0, xp: 0 }))
    const most = m.ranks ?? 10
    if (s.rank >= most || !(amount > 0)) return
    s.xp += amount
    let rose = false
    while (s.rank < most) {
      const need = xpForLevel(m.curve ?? 'gentle', s.rank + 1)
      if (s.xp < need) break
      s.xp -= need
      s.rank++
      rose = true
    }
    if (s.rank >= most) s.xp = 0
    if (!rose) return
    this.give(m, s.rank)
    this._onRank(m.id, s.rank)
  }
  private give(m: MasteryDef, rank: number) {
    this.granted(`mastery:${m.id}`, m.name, m.gives ?? [], rank)
    for (const [at, gives] of Object.entries(m.at ?? {})) this.granted(`mastery:${m.id}/${at}`, m.name, gives, rank >= Number(at) ? 1 : 0)
  }

  view(): MasteryView[] {
    return this.content.all('mastery').map((m) => {
      const s = this.state.get(m.id) ?? { rank: 0, xp: 0 }
      const ranks = m.ranks ?? 10
      return {
        id: m.id,
        name: m.name,
        rank: s.rank,
        ranks,
        progress: s.rank >= ranks ? 1 : s.xp / xpForLevel(m.curve ?? 'gentle', s.rank + 1),
      }
    })
  }

  reset() {
    for (const [id] of this.state) this.give(this.content.get('mastery', id), 0)
    this.state.clear()
  }
  save() {
    return Object.fromEntries([...this.state].map(([k, v]) => [k, { ...v }]))
  }
  load(d: ReturnType<Masteries['save']>) {
    this.reset()
    for (const [id, s] of Object.entries(d)) {
      const m = this.content.find('mastery', id)
      if (!m) continue
      const rank = Math.min(s.rank, m.ranks ?? 10)
      this.state.set(id, { rank, xp: s.xp })
      this.give(m, rank)
    }
  }
}
