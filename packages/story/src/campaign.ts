import { type Condition, testCondition } from './conditions.ts'
import { type Content, contentKind, idOf, type Made, made, type Ref, unknown, type Visitor } from './content.ts'
import type { Effects } from './effects.ts'
import type { Story } from './story.ts'

/** What acts, chapters, and beats have in common. */
export interface PartDef {
  /** Unique within the campaign. */
  id: string
  name?: string
  /** Waits for this before it begins. */
  if?: Condition
  /** Skipped unless this holds when its turn comes. For branches. */
  only?: Condition
  /** Isn't over until this holds. */
  until?: Condition
  enter?: Effects
  leave?: Effects
  /** A color-script beat or grade: how this stretch of the story looks. */
  color?: string
  /** A music mood: how it sounds. */
  music?: string
  weather?: string
  /** A title card to show as it begins. */
  card?: { title: string; subtitle?: string }
  /** Save a place to come back to when it begins. */
  checkpoint?: boolean
  /** Doesn't have to be finished to move on. */
  optional?: boolean
}

/** One thing that happens: a scene, a talk, a fight, or simply waiting for the player to do something. */
export interface BeatDef extends PartDef {
  scene?: Ref<'scene'>
  talk?: Ref<'dialogue'>
  /** Over once this fight is won. It starts with the beat if it's `manual` or the player is already there, and otherwise when they arrive. */
  encounter?: Ref<'encounter'>
  /** Over once this journey is finished. */
  route?: Ref<'route'>
  /** Over once this run is won. */
  run?: Ref<'run'>
  /** Where it happens, for the map and for tools. */
  place?: Ref<'place'>
}

/** The order that parts come in: one after another, or all at once in whatever order the player likes. */
export interface Ordering {
  order?: 'linear' | 'free'
  /** With `order: 'free'`, how many must be finished. All that aren't optional, by default. */
  need?: number
}
export interface ChapterDef extends PartDef, Ordering {
  beats: readonly BeatDef[]
}
export interface ActDef extends PartDef, Ordering {
  chapters: readonly ChapterDef[]
}

export interface EndingDef {
  id: string
  name: string
  about?: string
  if?: Condition
  scene?: Ref<'scene'>
  do?: Effects
}

export interface CampaignDef extends Ordering {
  id: string
  name: string
  about?: string
  begin?: { place?: Ref<'place'>; hour?: number; weather?: string; do?: Effects }
  acts: readonly ActDef[]
  /** The first that fits is the one the player gets, so put the default last, without a condition. */
  endings: readonly EndingDef[]
  /** What carries over into another playthrough. */
  again?: { keep: readonly Keep[]; do?: Effects }
}
export type Keep = 'level' | 'skills' | 'items' | 'money' | 'codex' | 'map' | 'bonds' | 'achievements' | (string & {})

/**
 * Tie everything together: what happens, in what order, and how it can end.
 *
 * - A linear story lists acts, chapters, and beats in order.
 * - A hub gives a chapter `order: 'free'`, so its beats open together.
 * - An open world gives the acts `order: 'free'` and gates them with `if`.
 * - A journey puts a `route` in a beat. See `defineRoute`.
 * - A roguelike puts a `run` in a beat. See `defineRun`.
 */
export const defineCampaign = (campaign: CampaignDef): Made<'campaign', CampaignDef> => made('campaign', campaign)

export type PartKind = 'act' | 'chapter' | 'beat'
interface Node {
  kind: PartKind
  def: PartDef
  parent: Node | null
  children: Node[]
}
export function campaignTree(c: CampaignDef): Node[] {
  const node = (kind: PartKind, def: PartDef, parent: Node | null): Node => {
    const n: Node = { kind, def, parent, children: [] }
    const inner = kind === 'act' ? (def as ActDef).chapters : kind === 'chapter' ? (def as ChapterDef).beats : []
    n.children = inner.map((d) => node(kind === 'act' ? 'chapter' : 'beat', d, n))
    return n
  }
  return c.acts.map((a) => node('act', a, null))
}
export const flatten = (nodes: Node[]): Node[] => nodes.flatMap((n) => [n, ...flatten(n.children)])

declare module './content.ts' {
  interface ContentKinds {
    campaign: CampaignDef
  }
}
contentKind('campaign', {
  noun: 'campaign',
  visit: (c, v) => {
    v.at('begin', () => {
      v.ref('place', c.begin?.place)
      v.effects(c.begin?.do)
    })
    const ids = new Set<string>()
    const part = (n: Node, v: Visitor) => {
      const d = n.def as BeatDef & Partial<ChapterDef> & Partial<ActDef>
      v.at(`${n.kind} ${d.id}`, () => {
        if (ids.has(d.id)) v.error(`Another part of this campaign is also called "${d.id}". Give each its own id.`)
        ids.add(d.id)
        v.condition(d.if)
        v.condition(d.only)
        v.condition(d.until)
        v.effects(d.enter)
        v.effects(d.leave)
        v.ref('scene', d.scene)
        if (d.scene) v.can('scene', idOf(d.scene))
        v.ref('dialogue', d.talk)
        if (d.talk) v.can('dialogue', idOf(d.talk))
        v.ref('encounter', d.encounter)
        if (d.encounter) v.can('encounter', idOf(d.encounter))
        v.ref('route', d.route)
        if (d.route) v.can('route', idOf(d.route))
        v.ref('run', d.run)
        if (d.run) v.can('run', idOf(d.run))
        v.ref('place', d.place)
        if (n.kind !== 'beat') {
          const required = n.children.filter((k) => !k.def.optional).length
          if (n.children.length === 0) v.warn(`This ${n.kind} is empty.`)
          if (d.need !== undefined && d.order !== 'free') v.warn("`need` only matters with order: 'free'.")
          if (d.need !== undefined && d.need > n.children.length)
            v.error(`This needs ${d.need} parts finished but only has ${n.children.length} (${required} required).`)
        }
        for (const k of n.children) part(k, v)
      })
    }
    for (const a of campaignTree(c)) part(a, v)
    if (c.endings.length === 0) v.error('A campaign needs at least one ending.')
    c.endings.forEach((e, i) => {
      v.at(`ending ${e.id}`, () => {
        v.condition(e.if)
        v.ref('scene', e.scene)
        if (e.scene) v.can('scene', idOf(e.scene))
        v.effects(e.do)
        if (e.if === undefined && i < c.endings.length - 1)
          v.error('This ending always fits, so the ones after it can never happen. Move it to the end.')
      })
    })
    const last = c.endings[c.endings.length - 1]
    if (last?.if !== undefined)
      v.at('endings', () =>
        v.warn('The last ending has a condition. If no ending fits, the story stops without one. Leave the last one open.'),
      )
    v.effects(c.again?.do)
  },
  strings: (c, add) => {
    add(`campaign.${c.id}.name`, c.name)
    if (c.about) add(`campaign.${c.id}.about`, c.about)
    for (const n of flatten(campaignTree(c))) {
      if (n.def.name) add(`campaign.${c.id}.${n.def.id}.name`, n.def.name)
      if (n.def.card) add(`campaign.${c.id}.${n.def.id}.card`, n.def.card.title)
      if (n.def.card?.subtitle) add(`campaign.${c.id}.${n.def.id}.subtitle`, n.def.card.subtitle)
    }
    for (const e of c.endings) add(`campaign.${c.id}.ending.${e.id}`, e.name)
  },
})

type PartState = 'active' | 'done' | 'skipped'
export interface PartView {
  id: string
  kind: PartKind
  name: string
  state: 'waiting' | PartState
}

/** Moves the story from beat to beat and brings it to an ending. */
export class Campaign {
  /** Times the story has been finished before this playthrough. */
  cycle = 0
  /** Endings reached so far, across every playthrough. */
  readonly endings = new Set<string>()
  /** The ending of this playthrough, once there is one. */
  ended: string | null = null
  private readonly story: Story
  private readonly content: Content
  private def: CampaignDef | null = null
  private tree: Node[] = []
  private byId = new Map<string, Node>()
  private readonly states = new Map<string, PartState>()
  private closing: EndingDef | null = null
  private opening = false
  private look: { color: string | null; music: string | null } = { color: null, music: null }

  constructor(story: Story) {
    this.story = story
    this.content = story.content
  }

  get current(): CampaignDef | null {
    return this.def
  }
  /** Start a campaign from the beginning. Uses the only one there is if none is named. */
  begin(ref?: Ref<'campaign'>) {
    const def = ref === undefined ? this.content.all('campaign')[0] : this.content.get('campaign', ref)
    if (!def) throw new Error('There is no campaign to begin. Define one with defineCampaign.')
    this.setDef(def)
    this.states.clear()
    this.ended = null
    this.closing = null
    const { story } = this
    const b = def.begin
    if (b?.hour !== undefined) story.clock.set(1, b.hour)
    if (b?.weather !== undefined) story.clock.setWeather(b.weather)
    if (b?.place !== undefined) {
      const at = story.places.standAt(b.place)
      story.checkpoints.set(b.place)
      story.events.emit('story:respawn', { x: at.x, z: at.z, place: idOf(b.place), why: 'begin' })
      story.places.movePlayer(at.x, at.z)
    }
    story.people._update(true)
    story.apply(b?.do)
    story.touch()
    story.settle()
  }

  is(part: string, what: 'active' | 'done'): boolean {
    const s = this.states.get(part)
    if (!this.byId.has(part) && this.def) throw new Error(unknown('beat, chapter, or act', part, [...this.byId.keys()]))
    return what === 'active' ? s === 'active' : s === 'done'
  }
  /** What's going on now, from act to beat. */
  now(): PartView[] {
    return [...this.byId.values()].filter((n) => this.states.get(n.def.id) === 'active').map((n) => this.viewOf(n))
  }
  /** Every part and how far along it is, for tools and chapter-select screens. */
  outline(): PartView[] {
    return [...this.byId.values()].map((n) => this.viewOf(n))
  }
  /** Fraction of the required beats that are finished or were skipped. */
  get progress(): number {
    const beats = [...this.byId.values()].filter((n) => n.kind === 'beat' && !n.def.optional)
    const done = beats.filter((n) => this.over(n))
    return beats.length ? done.length / beats.length : 0
  }
  /** How the current moment should look and sound. The innermost part that says so wins. */
  get mood(): { color: string | null; music: string | null } {
    return this.look
  }

  private viewOf(n: Node): PartView {
    const name = n.def.name ? this.story.say(`campaign.${this.def?.id}.${n.def.id}.name`, n.def.name) : ''
    return { id: n.def.id, kind: n.kind, name, state: this.states.get(n.def.id) ?? 'waiting' }
  }
  private over(n: Node): boolean {
    const s = this.states.get(n.def.id)
    return s === 'done' || s === 'skipped'
  }

  /** @internal */
  _settle() {
    if (!this.def || this.ended) return
    if (this.closing) {
      this.close()
      return
    }
    if (this.advance(this.tree, this.def)) this.finish()
  }

  /** Move a list of parts along. Returns true once enough of them are over. */
  private advance(nodes: Node[], rule: Ordering): boolean {
    if (rule.order === 'free') {
      for (const n of nodes) this.step(n)
      if (rule.need !== undefined) return nodes.filter((n) => this.over(n)).length >= rule.need
      // Branches that don't apply right now don't hold anything up, though they may still open later.
      return nodes.every((n) => this.over(n) || n.def.optional || (!this.states.has(n.def.id) && !testCondition(n.def.only, this.story)))
    }
    for (const n of nodes) {
      this.step(n)
      if (!this.over(n) && !n.def.optional) return false
    }
    return true
  }

  private step(n: Node) {
    const { id } = n.def
    const { story } = this
    if (this.over(n)) return
    if (!this.states.has(id)) {
      if (n.def.only !== undefined && !testCondition(n.def.only, story)) {
        // In a free chapter, a branch that doesn't fit yet may still open later.
        const free = n.parent ? (n.parent.def as ChapterDef).order === 'free' : this.def?.order === 'free'
        if (!free) this.states.set(id, 'skipped')
        return
      }
      if (!testCondition(n.def.if, story)) return
      this.enter(n)
    }
    const inner = n.children.length ? this.advance(n.children, n.def as ChapterDef) : this.beatDone(n.def as BeatDef)
    if (!inner || this.states.get(id) !== 'active' || !testCondition(n.def.until, story)) return
    this.states.set(id, 'done')
    // Side parts that were still going end with the part they belong to.
    for (const k of flatten(n.children)) if (this.states.get(k.def.id) === 'active') this.states.set(k.def.id, 'skipped')
    story.apply(n.def.leave)
    this.updateMood()
    story.events.emit('story:beat', { part: this.viewOf(n), change: 'end', card: null, mood: this.look })
    story.touch()
  }

  private enter(n: Node) {
    const { story } = this
    const d = n.def as BeatDef
    this.states.set(d.id, 'active')
    if (d.weather !== undefined) story.clock.setWeather(d.weather)
    this.updateMood()
    const text = (key: string, t: string) => story.say(`campaign.${this.def?.id}.${d.id}.${key}`, t)
    const card = d.card ? { title: text('card', d.card.title), subtitle: d.card.subtitle ? text('subtitle', d.card.subtitle) : '' } : null
    story.events.emit('story:beat', { part: this.viewOf(n), change: 'start', card, mood: this.look })
    if (d.checkpoint) story.checkpoints.set(d.place)
    story.apply(d.enter)
    if (d.scene !== undefined) story.scenes.play(d.scene)
    if (d.talk !== undefined) story.dialogue.start(d.talk)
    if (d.route !== undefined) story.journey.begin(d.route)
    if (d.run !== undefined) story.run.begin(d.run)
    story.touch()
  }

  private beatDone(d: BeatDef): boolean {
    const { story } = this
    if (d.scene !== undefined && (story.scenes.isPending(d.scene) || !story.scenes.seen.has(idOf(d.scene)))) return false
    if (d.talk !== undefined && (story.dialogue.active || !story.dialogue.seen.has(idOf(d.talk)))) return false
    if (d.encounter !== undefined && !story.encounters.won.has(idOf(d.encounter))) {
      const def = story.content.get('encounter', d.encounter)
      const { encounters } = story
      // A fight that was called off waits for the player to come back, rather than starting again by itself.
      const fresh = !encounters.isActive(def.id) && !encounters.unfinished.has(def.id)
      if (fresh && (def.trigger === 'manual' || story.places.isInside(def.at))) encounters.start(def.id)
      return false
    }
    if (d.route !== undefined && !story.journey.finished.has(idOf(d.route))) return false
    if (d.run !== undefined && !story.run.won.has(idOf(d.run))) return false
    return true
  }

  private updateMood() {
    let color: string | null = null
    let music: string | null = null
    for (const n of this.byId.values()) {
      if (this.states.get(n.def.id) !== 'active') continue
      color = n.def.color ?? color
      music = n.def.music ?? music
    }
    if (color === this.look.color && music === this.look.music) return
    this.look = { color, music }
    this.story.events.emit('story:mood', this.look)
  }

  /** True while an ending plays, from its choice to the last word. */
  get ending(): boolean {
    return this.closing !== null
  }
  /** Everything has happened: pick the ending. */
  private finish() {
    const ending = this.def?.endings.find((e) => testCondition(e.if, this.story))
    if (ending) this.end(ending.id)
  }
  /** Bring the story to an end now. */
  end(id: string) {
    if (!this.def || this.ended || this.closing) return
    const ending = this.def.endings.find((e) => e.id === id)
    if (!ending)
      throw new Error(
        unknown(
          'ending',
          id,
          this.def.endings.map((e) => e.id),
        ),
      )
    this.closing = ending
    // `do` can settle the story halfway through this, before the scene has begun.
    this.opening = true
    this.story.apply(ending.do)
    if (ending.scene !== undefined) this.story.scenes.play(ending.scene)
    this.opening = false
    this.story.touch()
  }
  /** Once the last scene is over and everyone has finished speaking. */
  private close() {
    const e = this.closing as EndingDef
    if (this.opening || this.story.busy) return
    this.closing = null
    this.ended = e.id
    this.endings.add(e.id)
    this.story.events.emit('story:ending', { ending: e.id, name: this.story.say(`campaign.${this.def?.id}.ending.${e.id}`, e.name) })
    this.story.touch()
  }

  /** Play the same campaign again, keeping what `again` says to keep. */
  again() {
    const def = this.def
    if (!def) return
    const next = this.cycle + 1
    const reached = [...this.endings]
    this.story.reset(def.again?.keep ?? [])
    this.cycle = next
    for (const e of reached) this.endings.add(e)
    this.begin(def.id)
    this.story.apply(def.again?.do)
    this.story.settle()
  }

  private setDef(def: CampaignDef | null) {
    this.def = def
    this.tree = def ? campaignTree(def) : []
    this.byId = new Map(flatten(this.tree).map((n) => [n.def.id, n]))
  }

  reset() {
    this.setDef(null)
    this.states.clear()
    this.cycle = 0
    this.endings.clear()
    this.ended = null
    this.closing = null
    this.look = { color: null, music: null }
  }
  save() {
    return {
      campaign: this.def?.id ?? null,
      cycle: this.cycle,
      endings: [...this.endings],
      ended: this.ended,
      closing: this.closing?.id ?? null,
      states: Object.fromEntries(this.states),
    }
  }
  load(d: ReturnType<Campaign['save']>) {
    this.reset()
    this.cycle = d.cycle
    this.ended = d.ended
    for (const e of d.endings) this.endings.add(e)
    const def = d.campaign === null ? undefined : this.content.find('campaign', d.campaign)
    if (!def) return
    this.setDef(def)
    for (const [k, v] of Object.entries(d.states)) if (this.byId.has(k)) this.states.set(k, v)
    this.closing = def.endings.find((e) => e.id === d.closing) ?? null
    this.updateMood()
  }
}

declare module '@gf/core' {
  interface GameEvents {
    /** An act, chapter, or beat began or ended. Show `card` as a title when there is one. */
    'story:beat': {
      part: PartView
      change: 'start' | 'end'
      card: { title: string; subtitle: string } | null
      mood: { color: string | null; music: string | null }
    }
    /** The look and sound of the story should change. */
    'story:mood': { color: string | null; music: string | null }
    'story:ending': { ending: string; name: string }
  }
}
