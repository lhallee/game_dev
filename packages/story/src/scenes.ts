import { clamp } from '@gf/core'
import { type Condition, testCondition } from './conditions.ts'
import { contentKind, idOf, type Made, made, type Ref, type Visitor } from './content.ts'
import {
  type Choice,
  type ChoiceView,
  isLine,
  type Line,
  type LineOptions,
  type SpokenLine,
  speakSeconds,
  textKey,
  textsOf,
} from './dialogue.ts'
import type { Effects } from './effects.ts'
import type { Point } from './places.ts'
import type { Story } from './story.ts'

/** Meters from whatever is being looked at: right, up, and back, as seen by someone facing north. */
export type Offset = readonly [x: number, y: number, z: number]
/** Someone in the cast, 'you', or a place. */
export type Target<C extends string = string> = C | 'you' | Ref<'place'>
/** Wait for this cue before going on: for its own length, or for this many seconds. */
export type Hold = true | number

/** What a scene choice can do. Checks and jumps belong in dialogue. */
export type SceneChoice<C extends string = string> = Pick<Choice, 'say' | 'if' | 'tone' | 'do'> & { then?: readonly Cue<C>[] }

/**
 * One instruction to the stage. A scene is a list of these, read from top to
 * bottom. Lines and `wait` take time. Everything else starts and lets the next
 * cue begin at once, unless it says `hold`.
 */
export type Cue<C extends string = string> =
  | readonly [who: C | 'you' | 'narrator', text: string, how?: Omit<LineOptions, 'interrupt' | 'once'>]
  | { wait: number }
  /**
   * A camera setup: 'wide', 'close', 'two-shot', 'over-shoulder', 'low', 'overhead', or one the game defines.
   * `from` places the camera yourself. With `toward`, its offsets count as if that were straight ahead, so it's
   * in the background wherever the two of them turn out to be.
   */
  | { shot: string; look?: Target<C>; toward?: Target<C>; from?: Offset; to?: Offset; seconds?: number; hold?: Hold; fov?: number }
  | { move: C | 'you'; to: Target<C>; offset?: readonly [x: number, z: number]; pace?: 'walk' | 'run' | 'instant' | number; hold?: Hold }
  | { face: C | 'you'; toward: Target<C> }
  /** An animation clip by name. */
  | { play: string; who: C | 'you'; hold?: Hold }
  /** A visual effect by name. */
  | { effect: string; at?: Target<C>; seconds?: number; hold?: Hold }
  | { sound: string; hold?: Hold }
  | { music: string }
  /** Change the look of the picture to a named grade or color-script beat. */
  | { color: string; seconds?: number; hold?: Hold }
  | { fade: 'in' | 'out'; seconds?: number; hold?: Hold }
  | { title: string; subtitle?: string; seconds?: number; hold?: Hold }
  | { do: Effects }
  /** Start several at once, and go on when the longest is finished. */
  | { together: readonly Cue<C>[] }
  | { if: Condition; then: readonly Cue<C>[]; else?: readonly Cue<C>[] }
  /** Let the player decide something. Skipping stops here. */
  | { choose: readonly SceneChoice<C>[]; seconds?: number; silence?: number }

export interface SceneDef<C extends string = string> {
  id: string
  name?: string
  cast: Readonly<Record<C, Ref<'person'>>>
  /** Where it happens. */
  at?: Ref<'place'>
  /** Hour of the day it takes place. Time moves forward to it. */
  hour?: number
  weather?: string
  /** Some moments must be seen. True by default. */
  skippable?: boolean
  cues: readonly Cue<C>[]
}

export function defineScene<const C extends string>(
  scene: Omit<SceneDef, 'cast' | 'cues'> & { cast: Readonly<Record<C, Ref<'person'>>>; cues: readonly Cue<NoInfer<C>>[] },
): Made<'scene', SceneDef<C>> {
  return made('scene', scene as SceneDef<C>)
}
/** The same as `defineScene`. */
export const defineCutscene = defineScene

declare module './content.ts' {
  interface ContentKinds {
    scene: SceneDef<any>
  }
}
contentKind('scene', {
  noun: 'scene',
  visit: (raw, v) => {
    const s = raw as SceneDef
    v.ref('place', s.at)
    for (const [name, who] of Object.entries(s.cast)) v.at(`cast ${name}`, () => v.ref('person', who))
    if (s.hour !== undefined && (s.hour < 0 || s.hour >= 24)) v.error(`Hours go from 0 up to 24, not ${s.hour}.`)
    if (s.cues.length === 0) v.warn('This scene has no cues.')
    visitCues(s, s.cues, v)
  },
  strings: (raw, add) => {
    const s = raw as SceneDef
    if (s.name) add(`scene.${s.id}.name`, s.name)
    const walk = (cues: readonly Cue[]) => {
      for (const c of cues) {
        if (isLine(c)) add(textKey(s.id, textsOf(c as Line)[0], c[2]?.key), textsOf(c as Line)[0])
        else if ('title' in c) {
          add(textKey(s.id, c.title), c.title)
          if (c.subtitle) add(textKey(s.id, c.subtitle), c.subtitle)
        } else if ('together' in c) walk(c.together)
        else if ('if' in c) {
          walk(c.then)
          if (c.else) walk(c.else)
        } else if ('choose' in c) {
          for (const o of c.choose) {
            add(textKey(s.id, o.say), o.say)
            if (o.then) walk(o.then)
          }
        }
      }
    }
    walk(s.cues)
  },
  unused: () => 'Nothing plays this scene.',
})

function visitCues(s: SceneDef, cues: readonly Cue[], v: Visitor) {
  const actor = (who: string) => {
    if (who !== 'you' && who !== 'narrator' && !(who in s.cast)) v.error(`"${who}" isn't in the cast.`)
  }
  const target = (t: Target | undefined) => {
    if (t === undefined || t === 'you' || (typeof t === 'string' && t in s.cast)) return
    v.ref('place', t as Ref)
  }
  cues.forEach((c, i) => {
    v.at(`cue ${i + 1}`, () => {
      if (isLine(c)) {
        actor(c[0])
        v.condition(c[2]?.if)
        v.effects(c[2]?.do)
      } else if ('wait' in c) {
        if (!(c.wait > 0)) v.error(`Waiting ${c.wait} seconds does nothing.`)
      } else if ('shot' in c) {
        target(c.look)
        target(c.toward)
        if (c.toward && !c.from) v.error('`toward` turns the offsets of a shot. Give it a `from`, such as [0, 12, 40].')
      } else if ('move' in c) {
        actor(c.move)
        target(c.to)
      } else if ('face' in c) {
        actor(c.face)
        target(c.toward)
      } else if ('play' in c) actor(c.who)
      else if ('effect' in c) target(c.at)
      else if ('do' in c) v.effects(c.do)
      else if ('together' in c) {
        if (c.together.some((x) => !isLine(x) && ('choose' in x || 'if' in x || 'together' in x))) {
          v.error('`together` holds simple cues only. Put choices and conditions outside it.')
        }
        visitCues(s, c.together, v)
      } else if ('if' in c) {
        v.condition(c.if)
        visitCues(s, c.then, v)
        if (c.else) visitCues(s, c.else, v)
      } else if ('choose' in c) {
        for (const o of c.choose) {
          v.condition(o.if)
          v.effects(o.do)
          if (o.then) visitCues(s, o.then, v)
        }
      } else if (!('sound' in c || 'music' in c || 'color' in c || 'fade' in c || 'title' in c))
        v.error(`Unknown cue ${JSON.stringify(c)}.`)
    })
  })
}

// --- what presentation receives ---

/** A target resolved to a spot in the world. Follow `who` if it's set, since people move. */
export interface CuePoint extends Point {
  who: string | null
  place: string | null
}
/**
 * A cue for cameras, animation, effects, and UI to act on. `seconds` 0 means at
 * once: that's how skipped cues arrive, so everything still ends up in place.
 */
export type StageCue =
  | { type: 'shot'; shot: string; look: CuePoint | null; from: Offset | null; to: Offset | null; seconds: number; fov: number | null }
  | { type: 'move'; who: string; to: CuePoint; pace: number; seconds: number }
  | { type: 'face'; who: string; toward: CuePoint }
  | { type: 'play'; who: string; clip: string }
  | { type: 'effect'; effect: string; at: CuePoint | null; seconds: number }
  | { type: 'music'; music: string }
  | { type: 'color'; color: string; seconds: number }
  | { type: 'fade'; to: 'in' | 'out'; seconds: number }
  | { type: 'title'; title: string; subtitle: string; seconds: number }

export interface SceneView {
  scene: string
  skippable: boolean
  line: SpokenLine | null
  choices: ChoiceView[]
  timeLeft: number | null
}

/** An offset that counts from the line toward something, as one that counts from north. */
function turned(o: Offset | undefined, look: Point | null, toward: Point | null): Offset | null {
  if (!o || !look || !toward) return o ?? null
  const far = Math.hypot(toward.x - look.x, toward.z - look.z)
  if (far < 0.01) return o
  const [x, z] = [(toward.x - look.x) / far, (toward.z - look.z) / far]
  return [-z * o[0] - x * o[2], o[1], x * o[0] - z * o[2]]
}

interface Frame {
  cues: readonly Cue[]
  i: number
  /** How to find `cues` inside the definition, for saves. */
  path: (string | number)[]
}

const PACE = { walk: 1.4, run: 4.5, instant: Number.POSITIVE_INFINITY }

/** Plays scenes against the clock and sends each cue to whoever can show it. Works the same with nobody watching. */
export class Scenes {
  /** Scenes the player has been shown, including skipped ones. */
  readonly seen = new Set<string>()
  view: SceneView | null = null
  private readonly story: Story
  private def: SceneDef | null = null
  private frames: Frame[] = []
  /** Seconds until the next cue. */
  private wait = 0
  /** Seconds until everything already started has finished. */
  private tail = 0
  private skipping = false
  private readonly queue: string[] = []
  /** Where actors were last sent, so a second walk starts from there. */
  private readonly spots = new Map<string, Point>()

  constructor(story: Story) {
    this.story = story
  }

  get playing(): string | null {
    return this.def?.id ?? null
  }
  /** Playing now or waiting its turn. */
  isPending(ref: Ref<'scene'>): boolean {
    return this.playing === idOf(ref) || this.queue.includes(idOf(ref))
  }

  /** Play a scene, or line it up behind the one that's playing. */
  play(ref: Ref<'scene'>) {
    const def = this.story.content.get('scene', ref) as SceneDef
    if (this.def) {
      this.queue.push(def.id)
      return
    }
    const { clock } = this.story
    this.def = def
    this.frames = [{ cues: def.cues, i: 0, path: [] }]
    this.wait = this.tail = 0
    this.skipping = false
    this.spots.clear()
    if (def.hour !== undefined && Math.abs(def.hour - clock.hour) > 0.01) clock.skipTo(def.hour)
    if (def.weather !== undefined) clock.setWeather(def.weather)
    this.view = { scene: def.id, skippable: def.skippable !== false, line: null, choices: [], timeLeft: null }
    this.story.events.emit('story:scene', { scene: def.id, change: 'start', at: def.at === undefined ? null : idOf(def.at) })
    this.story.touch()
    this._tick(0)
    this.story.settle()
  }

  /** Move on from the current line without waiting for it. */
  next() {
    if (!this.view?.line || this.view.choices.length) return
    this.wait = 0
    this._tick(0)
    this.story.settle()
  }

  /**
   * Jump to the end, or to the next decision. Every change to the story still
   * happens, and everyone ends up where the scene leaves them.
   */
  skip(): boolean {
    if (!this.def || this.def.skippable === false || this.view?.choices.length) return false
    this.skipping = true
    this.wait = 0
    this._tick(0)
    this.story.settle()
    return true
  }

  choose(index: number) {
    const f = this.frames[this.frames.length - 1]
    const cue = f?.cues[f.i - 1]
    const shown = this.view?.choices.find((c) => c.index === index)
    if (!this.view || !cue || isLine(cue) || !('choose' in cue) || !shown?.available) return
    const c = cue.choose[index]
    this.view = { ...this.view, line: null, choices: [], timeLeft: null }
    this.skipping = false
    this.story.apply(c.do)
    if (c.then) this.frames.push({ cues: c.then, i: 0, path: [...f.path, f.i - 1, 'choose', index, 'then'] })
    this._tick(0)
    this.story.settle()
  }

  /** @internal */
  _tick(dt: number) {
    if (!this.def) return
    this.tail = Math.max(0, this.tail - dt)
    if (this.view?.choices.length) {
      this.countDown(dt)
      return
    }
    this.wait -= dt
    while (this.def && this.wait <= 0 && !this.view?.choices.length) {
      const f = this.frames[this.frames.length - 1]
      if (!f) {
        // Let the last fade or camera move finish.
        if (this.tail > 0 && !this.skipping) {
          this.wait = this.tail
          this.tail = 0
          continue
        }
        this.finish()
        return
      }
      if (f.i >= f.cues.length) {
        this.frames.pop()
        continue
      }
      const over = this.wait
      const cue = f.cues[f.i++]
      if (this.view?.line) this.view = { ...this.view, line: null }
      // Time left over from the last cue counts toward this one, so long frames don't slow a scene down.
      const hold = this.run(cue, f)
      this.wait = this.skipping ? 0 : over + hold
    }
  }

  /** Start a cue. Returns how long to hold before the next one, or how long it lasts if `whole` is set. */
  private run(cue: Cue, f: Frame, whole = false): number {
    const { story } = this
    if (isLine(cue)) return this.speak(cue as Line)
    if ('wait' in cue) return cue.wait
    if ('do' in cue) {
      story.apply(cue.do)
      return 0
    }
    if ('if' in cue) {
      const yes = testCondition(cue.if, story)
      const cues = yes ? cue.then : cue.else
      if (cues) this.frames.push({ cues, i: 0, path: [...f.path, f.i - 1, yes ? 'then' : 'else'] })
      return 0
    }
    if ('together' in cue) {
      return Math.max(0, ...cue.together.map((c) => this.run(c, f, true)))
    }
    if ('choose' in cue) {
      this.offer(cue)
      return 0
    }
    // Measured first, because a walk is over in no time once they've been sent there.
    const length = this.lengthOf(cue)
    if ('sound' in cue) {
      if (!this.skipping) story.events.emit('sound', { name: cue.sound })
    } else {
      const stage = this.resolve(cue)
      // Camera moves, one-shot animations, and effects have no meaning once they're over.
      if (
        stage &&
        !(this.skipping && (stage.type === 'shot' || stage.type === 'play' || stage.type === 'effect' || stage.type === 'title'))
      ) {
        if (this.skipping && 'seconds' in stage) stage.seconds = 0
        story.events.emit('story:cue', { scene: this.def?.id as string, cue: stage })
      }
    }
    this.tail = Math.max(this.tail, length)
    const hold = 'hold' in cue ? cue.hold : undefined
    return whole || hold === true ? length : (hold ?? 0)
  }

  private speak(cue: Line): number {
    const { story } = this
    const def = this.def as SceneDef
    const [who, , how = {}] = cue
    if (!testCondition(how.if, story)) return 0
    story.apply(how.do)
    const text = textsOf(cue)[0]
    const id = who === 'you' || who === 'narrator' ? who : idOf(def.cast[who])
    const key = textKey(def.id, text, how.key)
    const said = story.say(key, text)
    const line: SpokenLine = {
      who: id,
      name: story.nameOf(id),
      title: story.titleOf(id),
      text: said,
      mood: how.mood ?? 'neutral',
      camera: how.camera ?? null,
      gesture: how.gesture ?? null,
      look: how.look ?? null,
      voice: how.voice ?? null,
      seconds: how.seconds ?? speakSeconds(said) + 0.4,
      key,
    }
    if (this.skipping) return 0
    this.view = { ...(this.view as SceneView), line }
    story.dialogue._said(line, 'scene')
    return line.seconds
  }

  private offer(cue: Extract<Cue, { choose: any }>) {
    const { story } = this
    const def = this.def as SceneDef
    const choices: ChoiceView[] = []
    cue.choose.forEach((c: SceneChoice, index: number) => {
      if (!testCondition(c.if, story)) return
      choices.push({
        index,
        text: story.say(textKey(def.id, c.say), c.say),
        tone: c.tone ?? null,
        available: true,
        because: null,
        seen: false,
        check: null,
      })
    })
    if (choices.length === 0) return
    this.skipping = false
    this.view = { ...(this.view as SceneView), choices, timeLeft: cue.seconds ?? null }
    story.events.emit('story:scene', { scene: def.id, change: 'choice', at: null })
  }
  private countDown(dt: number) {
    const v = this.view as SceneView
    if (v.timeLeft === null) return
    v.timeLeft = Math.max(0, v.timeLeft - dt)
    if (v.timeLeft > 0) return
    const f = this.frames[this.frames.length - 1]
    const cue = f.cues[f.i - 1] as Extract<Cue, { choose: any }>
    this.choose(v.choices.find((c) => c.index === cue.silence)?.index ?? v.choices[v.choices.length - 1].index)
  }

  /** How long a cue lasts by itself. */
  private lengthOf(cue: Cue): number {
    if (isLine(cue)) return 0
    if ('move' in cue) return this.walk(cue).seconds
    if ('seconds' in cue && cue.seconds !== undefined) return cue.seconds
    if ('hold' in cue && typeof cue.hold === 'number') return cue.hold
    return 'play' in cue ? 1 : 'title' in cue ? 3 : 'fade' in cue ? 1 : 0
  }

  private resolve(cue: Cue): StageCue | null {
    const c = cue as Exclude<Cue, Line>
    const seconds = this.lengthOf(cue)
    if ('shot' in c) {
      const look = this.locate(c.look ?? this.def?.at)
      const toward = this.locate(c.toward)
      return {
        type: 'shot',
        shot: c.shot,
        look,
        from: turned(c.from, look, toward),
        to: turned(c.to, look, toward),
        seconds,
        fov: c.fov ?? null,
      }
    }
    if ('move' in c) {
      const w = this.walk(c)
      this.spots.set(w.who, w.to)
      return { type: 'move', who: w.who, to: w.to, pace: w.pace, seconds: w.seconds }
    }
    if ('face' in c) return { type: 'face', who: this.who(c.face), toward: this.locate(c.toward) as CuePoint }
    if ('play' in c) return { type: 'play', who: this.who(c.who), clip: c.play }
    if ('effect' in c) return { type: 'effect', effect: c.effect, at: this.locate(c.at ?? this.def?.at), seconds }
    if ('music' in c) return { type: 'music', music: c.music }
    if ('color' in c) return { type: 'color', color: c.color, seconds }
    if ('fade' in c) return { type: 'fade', to: c.fade, seconds }
    if ('title' in c) {
      const id = this.def?.id as string
      const say = (t: string) => this.story.say(textKey(id, t), t)
      return { type: 'title', title: say(c.title), subtitle: c.subtitle ? say(c.subtitle) : '', seconds }
    }
    return null
  }

  private who(name: string): string {
    return name === 'you' || name === 'narrator' ? name : idOf((this.def as SceneDef).cast[name])
  }
  private spot(who: string): Point | null {
    const known = this.spots.get(who)
    if (known) return known
    const { places, people } = this.story
    if (who === 'you') return Number.isNaN(places.player.x) ? null : { x: places.player.x, z: places.player.z }
    return people.position(who)
  }
  /** Find a target in the world: where to look, or where someone going there should stand. */
  private locate(t: Target | undefined, stand = false): CuePoint | null {
    if (t === undefined) return null
    const def = this.def as SceneDef
    if (t === 'you' || (typeof t === 'string' && t in def.cast)) {
      const who = this.who(t)
      const at = this.spot(who) ?? (def.at === undefined ? { x: 0, z: 0 } : this.story.places.positionOf(def.at))
      return { who, place: null, x: at.x, z: at.z }
    }
    const { places } = this.story
    const p = stand ? places.standAt(t as Ref<'place'>) : places.positionOf(t as Ref<'place'>)
    return { who: null, place: idOf(t as Ref), x: p.x, z: p.z }
  }
  private walk(c: Extract<Cue, { move: any }>) {
    const who = this.who(c.move)
    const goal = this.locate(c.to, true) as CuePoint
    const to = { ...goal, x: goal.x + (c.offset?.[0] ?? 0), z: goal.z + (c.offset?.[1] ?? 0) }
    const from = this.spot(who)
    const pace = typeof c.pace === 'number' ? c.pace : PACE[c.pace ?? 'walk']
    // Nobody wants to watch a two-minute walk; the camera cuts away and they arrive.
    const seconds = from && Number.isFinite(pace) ? clamp(Math.hypot(to.x - from.x, to.z - from.z) / pace, 0, 12) : 0
    return { who, to, pace, seconds }
  }

  private finish() {
    const def = this.def as SceneDef
    this.def = null
    this.view = null
    this.frames = []
    this.seen.add(def.id)
    this.story.events.emit('story:scene', { scene: def.id, change: this.skipping ? 'skip' : 'end', at: null })
    this.skipping = false
    this.story.touch()
    const next = this.queue.shift()
    if (next) this.play(next)
  }

  reset() {
    this.def = null
    this.view = null
    this.frames = []
    this.queue.length = 0
    this.seen.clear()
    this.spots.clear()
  }
  save() {
    return {
      seen: [...this.seen],
      queue: [...this.queue],
      playing: this.def && {
        scene: this.def.id,
        frames: this.frames.map((f) => ({ path: f.path, i: f.i })),
        wait: this.wait,
        tail: this.tail,
        spots: Object.fromEntries(this.spots),
        view: this.view,
      },
    }
  }
  /** A scene saved partway through picks up at the same cue, or ends if it has changed since. */
  load(d: ReturnType<Scenes['save']>) {
    this.reset()
    for (const s of d.seen) this.seen.add(s)
    this.queue.push(...d.queue.filter((q) => this.story.content.has('scene', q)))
    const p = d.playing
    const def = p && (this.story.content.find('scene', p.scene) as SceneDef | undefined)
    if (!p || !def) return
    const frames: Frame[] = []
    for (const f of p.frames) {
      const cues = f.path.reduce((o: any, k) => o?.[k], def.cues) as readonly Cue[] | undefined
      if (!Array.isArray(cues)) {
        this.seen.add(def.id)
        return
      }
      frames.push({ cues, i: f.i, path: f.path })
    }
    this.def = def
    this.frames = frames
    this.wait = p.wait
    this.tail = p.tail
    this.view = p.view
    for (const [who, at] of Object.entries(p.spots)) this.spots.set(who, at as Point)
    this.story.events.emit('story:scene', { scene: def.id, change: 'start', at: def.at === undefined ? null : idOf(def.at) })
  }
}

declare module '@gf/core' {
  interface GameEvents {
    /** A scene began or ended. `at` is where to stage it. On 'end' and 'skip', give the camera and controls back. */
    'story:scene': { scene: string; change: 'start' | 'choice' | 'end' | 'skip'; at: string | null }
    'story:cue': { scene: string; cue: StageCue }
  }
}
