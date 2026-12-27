import { type Condition, testCondition } from './conditions.ts'
import { type Content, contentKind, idOf, type Made, made, type Ref } from './content.ts'
import type { Effects } from './effects.ts'
import type { Story } from './story.ts'

/** A page of lore: a person, a creature, a place, a letter somebody left behind. */
export interface CodexDef {
  id: string
  title: string
  category: string
  /** Later paragraphs can wait until the player learns more. */
  text: string | readonly (string | { text: string; if: Condition })[]
  /** Unlocks by itself. Leave out for entries that only `reveal(...)` opens. */
  when?: Condition
  art?: string
}
export interface AchievementDef {
  id: string
  name: string
  about: string
  when: Condition
  /** Keep the name and description secret until it's earned. */
  hidden?: boolean
  do?: Effects
}
export const defineCodex = (entry: CodexDef): Made<'codex', CodexDef> => made('codex', entry)
export const defineAchievement = (achievement: AchievementDef): Made<'achievement', AchievementDef> => made('achievement', achievement)

declare module './content.ts' {
  interface ContentKinds {
    codex: CodexDef
    achievement: AchievementDef
  }
}
const parts = (c: CodexDef): readonly (string | { text: string; if: Condition })[] => (typeof c.text === 'string' ? [c.text] : c.text)
contentKind('codex', {
  noun: 'codex entry',
  visit: (c, v) => {
    v.condition(c.when)
    if (c.when !== undefined) v.can('codex', c.id)
    for (const p of parts(c)) if (typeof p !== 'string') v.condition(p.if)
  },
  strings: (c, add) => {
    add(`codex.${c.id}.title`, c.title)
    add(`codex.category.${c.category}`, c.category)
    for (const [i, p] of parts(c).entries()) add(`codex.${c.id}.${i}`, typeof p === 'string' ? p : p.text)
  },
  unused: (c) => (c.when === undefined ? 'Nothing unlocks this entry. Give it a `when`, or use `reveal(...)`.' : null),
})
contentKind('achievement', {
  noun: 'achievement',
  visit: (a, v) => {
    v.condition(a.when)
    v.effects(a.do)
  },
  strings: (a, add) => {
    add(`achievement.${a.id}.name`, a.name)
    add(`achievement.${a.id}.about`, a.about)
  },
})

export interface CodexView {
  id: string
  title: string
  category: string
  paragraphs: string[]
  art: string | null
  unread: boolean
}
export interface AchievementView {
  id: string
  name: string
  about: string
  earned: boolean
  hidden: boolean
}

/** What the player has learned, and what they've accomplished. */
export class Journal {
  private readonly story: Story
  private readonly content: Content
  private readonly open = new Set<string>()
  private readonly unread = new Set<string>()
  private readonly earned = new Set<string>()

  constructor(story: Story) {
    this.story = story
    this.content = story.content
  }

  has(entry: Ref<'codex'>): boolean {
    return this.open.has(idOf(entry))
  }
  unlock(entry: Ref<'codex'>) {
    const def = this.content.get('codex', entry)
    if (this.open.has(def.id)) return
    this.open.add(def.id)
    this.unread.add(def.id)
    this.story.events.emit('story:codex', { entry: def.id, title: this.story.say(`codex.${def.id}.title`, def.title) })
    this.story.signal({ type: 'discover', what: def.id })
    this.story.touch()
  }
  read(entry: Ref<'codex'>) {
    this.unread.delete(idOf(entry))
  }
  /** Unlocked entries in the order they were written. */
  entries(category?: string): CodexView[] {
    return this.content
      .all('codex')
      .filter((c) => this.open.has(c.id) && (category === undefined || c.category === category))
      .map((c) => ({
        id: c.id,
        title: this.story.say(`codex.${c.id}.title`, c.title),
        category: this.story.say(`codex.category.${c.category}`, c.category),
        paragraphs: parts(c).flatMap((p, i) => {
          const text = typeof p === 'string' ? p : testCondition(p.if, this.story) ? p.text : null
          return text === null ? [] : [this.story.say(`codex.${c.id}.${i}`, text)]
        }),
        art: c.art ?? null,
        unread: this.unread.has(c.id),
      }))
  }

  /** How much of the world has been found: places and codex entries, as [found, total]. */
  discovery(): { places: [number, number]; codex: [number, number] } {
    return {
      places: [this.story.places.found.size, this.content.all('place').length],
      codex: [this.open.size, this.content.all('codex').length],
    }
  }

  hasEarned(achievement: Ref<'achievement'>): boolean {
    return this.earned.has(idOf(achievement))
  }
  achievements(): AchievementView[] {
    return this.content.all('achievement').map((a) => {
      const earned = this.earned.has(a.id)
      const secret = a.hidden === true && !earned
      return {
        id: a.id,
        name: secret ? '???' : this.story.say(`achievement.${a.id}.name`, a.name),
        about: secret ? '' : this.story.say(`achievement.${a.id}.about`, a.about),
        earned,
        hidden: a.hidden === true,
      }
    })
  }

  /** @internal */
  _settle() {
    for (const c of this.content.all('codex'))
      if (c.when !== undefined && !this.open.has(c.id) && testCondition(c.when, this.story)) this.unlock(c.id)
    for (const a of this.content.all('achievement')) {
      if (this.earned.has(a.id) || !testCondition(a.when, this.story)) continue
      this.earned.add(a.id)
      this.story.events.emit('story:achievement', { achievement: a.id, name: this.story.say(`achievement.${a.id}.name`, a.name) })
      this.story.apply(a.do)
      this.story.touch()
    }
  }

  reset(keep: readonly string[] = []) {
    if (!keep.includes('codex')) {
      this.open.clear()
      this.unread.clear()
    }
  }
  save() {
    return { open: [...this.open], unread: [...this.unread], earned: [...this.earned] }
  }
  /** Achievements belong to the person rather than the save, so loading never takes one away. */
  load(d: ReturnType<Journal['save']>) {
    this.reset()
    for (const e of d.open) if (this.content.has('codex', e)) this.open.add(e)
    for (const e of d.unread) if (this.open.has(e)) this.unread.add(e)
    for (const a of d.earned) this.earned.add(a)
  }
}

/** What happens when the player falls. */
export interface RespawnRules {
  /** Where to come back: the last checkpoint, the nearest safe place that's been found, or where the story began. */
  at: 'checkpoint' | 'nearest-safe' | 'start'
  /** Hours lost. */
  hours: number
  /** What it costs. */
  cost?: Effects
  /** Falling ends a roguelike run instead of returning to a checkpoint. */
  endsRun: boolean
}
interface Checkpoint {
  place: string | null
  x: number
  z: number
}

/** Remembers safe spots and brings the player back to them. */
export class Checkpoints {
  readonly rules: RespawnRules = { at: 'checkpoint', hours: 0, endsRun: true }
  private readonly story: Story
  private last: Checkpoint | null = null
  private first: Checkpoint | null = null
  /** How often the player has fallen. */
  falls = 0

  constructor(story: Story) {
    this.story = story
  }

  get current(): Readonly<Checkpoint> | null {
    return this.last
  }

  /** Remember this place, or where the player is standing. */
  set(at?: Ref<'place'>) {
    const { places } = this.story
    const here = places.at()
    const p = at === undefined ? { x: places.player.x, z: places.player.z } : places.positionOf(at)
    if (Number.isNaN(p.x)) return
    this.last = { place: at === undefined ? (here?.id ?? null) : idOf(at), x: p.x, z: p.z }
    this.first ??= this.last
    this.story.events.emit('story:checkpoint', { place: this.last.place, x: p.x, z: p.z })
  }

  /** Bring the player back after a defeat. Unfinished fights are called off so they can be tried again. */
  respawn(): { x: number; z: number; place: string | null } | null {
    const { story, rules } = this
    this.falls++
    for (const id of story.encounters.active) story.encounters.cancel(id)
    if (story.run.active && rules.endsRun) story.run.lose()
    let to = rules.at === 'start' ? this.first : this.last
    if (rules.at === 'nearest-safe') {
      const safe = story.places.nearest(story.places.player, (p) => p.safe === true && story.places.found.has(p.id))
      if (safe) to = { place: safe.id, ...story.places.positionOf(safe.id) }
    }
    if (!to) return null
    if (rules.hours > 0) story.clock.advance(rules.hours)
    story.apply(rules.cost)
    story.events.emit('story:respawn', { ...to, why: 'fell' })
    story.places.movePlayer(to.x, to.z)
    story.encounters._retry()
    story.settle()
    return to
  }

  reset() {
    this.last = this.first = null
    this.falls = 0
  }
  save() {
    return { last: this.last, first: this.first, falls: this.falls }
  }
  load(d: ReturnType<Checkpoints['save']>) {
    this.last = d.last
    this.first = d.first
    this.falls = d.falls
  }
}

declare module '@gf/core' {
  interface GameEvents {
    'story:codex': { entry: string; title: string }
    'story:achievement': { achievement: string; name: string }
    'story:checkpoint': { place: string | null; x: number; z: number }
    /** Put the player here: at the start of a story, after a defeat, or after loading a save. */
    'story:respawn': { x: number; z: number; place: string | null; why: 'begin' | 'fell' | 'load' }
  }
}
