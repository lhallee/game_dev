import { hashString } from '@gf/core'
import { type Condition, describeCondition, testCondition } from './conditions.ts'
import { contentKind, idOf, type Made, made, type Ref, type Visitor } from './content.ts'
import type { Effects } from './effects.ts'
import type { Story } from './story.ts'

export type Mood =
  | 'neutral'
  | 'warm'
  | 'happy'
  | 'amused'
  | 'wry'
  | 'sad'
  | 'tired'
  | 'grim'
  | 'angry'
  | 'bitter'
  | 'cold'
  | 'wary'
  | 'afraid'
  | 'surprised'
  | 'thoughtful'
  | 'proud'
  | 'ashamed'
  | 'determined'
  | (string & {})

/** How a line is delivered. */
export interface LineOptions<N extends string = string> {
  mood?: Mood
  /** Camera setup for this line: 'close', 'over-shoulder', 'two-shot', 'wide', or one the game defines. */
  camera?: string
  /** An animation the speaker plays while talking. */
  gesture?: string
  /** Whom or what the speaker looks at. */
  look?: string
  /** Recorded voice clip. */
  voice?: string
  if?: Condition
  /** Say this only the first time. */
  once?: boolean
  do?: Effects
  /** Lets the player cut in while the line is playing. Times are fractions of its length. */
  interrupt?: { say: string; go: N; from?: number; to?: number; if?: Condition }
  /** Seconds on screen when lines advance by themselves. Estimated from the text if left out. */
  seconds?: number
  /** Fixed translation key. By default the key comes from the text. */
  key?: string
}

/** `[who, what, how]`. Several texts take turns: each conversation uses a different one. */
export type Line<C extends string = string, N extends string = string> = readonly [
  who: C | 'you' | 'narrator',
  text: string | readonly string[],
  how?: LineOptions<N>,
]

/**
 * A test of the player's ability. With only `atLeast`, it's certain either way
 * and the player can see which. With `roll`, a die of that many sides is added.
 */
export interface Check {
  stat: string
  atLeast: number
  roll?: number
}

export interface Choice<C extends string = string, N extends string = string> {
  say: string
  /** Where it leads. Without `go` or `then`, the conversation continues below the choices. */
  go?: N
  /** Steps to play right here before continuing. */
  then?: readonly Step<C, N>[]
  /** Hidden unless this holds. */
  if?: Condition
  /** Visible but unavailable unless this holds. */
  needs?: Condition
  /** Why it's unavailable. Written from `needs` if left out. */
  because?: string
  check?: Check
  pass?: N
  fail?: N
  /** Gone after it's been picked. */
  once?: boolean
  /** A hint of how it will land: 'kind', 'cold', 'threat', 'joke', 'lie'. */
  tone?: string
  do?: Effects
}

export type Step<C extends string = string, N extends string = string> =
  | Line<C, N>
  | { choose: readonly Choice<C, N>[] /** Seconds to decide, and where silence leads. */; seconds?: number; silence?: N }
  | { go: N }
  | { if: Condition; then: readonly Step<C, N>[]; else?: readonly Step<C, N>[] }
  | { check: Check; pass: N; fail: N }
  | { do: Effects }
  /** Plays one of these at random, avoiding repeats. */
  | { pick: readonly (readonly Step<C, N>[])[] }
  /** Plays another dialogue, then comes back. */
  | { call: Ref<'dialogue'>; node?: string }
  | { end: true }

export interface DialogueDef<C extends string = string, N extends string = string> {
  id: string
  /** Talking to this person opens this dialogue. */
  with?: Ref<'person'>
  /** When several dialogues fit, the highest priority wins. Story moments use 10 or more. */
  priority?: number
  if?: Condition
  /** Everyone who speaks, by the short name used in lines. */
  cast: Readonly<Record<C, Ref<'person'>>>
  /** The opening node, or a list: the first entry that fits is used. Defaults to the first node. */
  start?: N | readonly (N | { if: Condition; go: N })[]
  nodes: Readonly<Record<N, readonly Step<C, N>[]>>
  /** Where to go when the talk is broken off. Without an entry, it just ends. */
  interrupted?: { left?: N; attacked?: N }
  /** People talking among themselves. Plays when they're together and the player is in earshot. */
  ambient?: boolean
  /** Hours before an ambient conversation can play again. */
  cooldown?: number
}

export function defineDialogue<const C extends string, const N extends string>(
  dialogue: Omit<DialogueDef, 'cast' | 'nodes' | 'start' | 'interrupted'> & {
    cast: Readonly<Record<C, Ref<'person'>>>
    start?: NoInfer<N> | readonly (NoInfer<N> | { if: Condition; go: NoInfer<N> })[]
    interrupted?: { left?: NoInfer<N>; attacked?: NoInfer<N> }
    nodes: Readonly<Record<N, readonly Step<NoInfer<C>, NoInfer<N>>[]>>
  },
): Made<'dialogue', DialogueDef<C, N>> {
  return made('dialogue', dialogue as DialogueDef<C, N>)
}

/** Short remarks that people make by themselves: greetings, warnings, comments on the weather. */
export interface BarksDef {
  id: string
  /**
   * Who says them: people, or everyone with a role or faction. The many people
   * of a town who aren't in the story have the role 'townsfolk'.
   */
  who: readonly Ref<'person'>[] | { role: string } | { faction: Ref<'faction'> } | 'anyone'
  lines: readonly {
    /** The moment: one of `barkMoments`, or one that the game triggers with `sayBark`. */
    on: string
    say: string | readonly string[]
    if?: Condition
    mood?: Mood
    voice?: string
    /** Higher priorities silence lower ones. */
    priority?: number
  }[]
  /** Seconds before the same person speaks up again. */
  cooldown?: number
}
export const defineBarks = (barks: BarksDef): Made<'barks', BarksDef> => made('barks', barks)

/** When people speak up by themselves in a game made with @gf/kit. A game that announces more can add them here. */
export const barkMoments: Set<string> = new Set([
  'greet',
  'idle',
  'chat', // with each other
  'play', // children, with each other
  'marvel', // at magic
  'startled',
  'scared',
  'excuse', // someone in their way
  'victory', // after a fight close by
  // Companions: getting an order, going down, being helped up.
  ...['follow', 'stay', 'attack', 'down', 'thanks'],
  // The weather, by its name.
  ...['clear', 'fair', 'overcast', 'fog', 'drizzle', 'rain', 'storm', 'sleet', 'snow', 'blizzard'],
])

/** Someone who speaks in passing without being in the story: one of the many people of a town. */
export interface Passerby {
  id: string
  name: string
  /** Remarks for any of these roles suit them, and so do those for 'anyone'. */
  roles: readonly string[]
  voice?: string
}

export const isLine = (s: unknown): s is Line => Array.isArray(s) && typeof s[0] === 'string'
export const textsOf = (l: Line): readonly string[] => (typeof l[1] === 'string' ? [l[1]] : l[1])

/** Translation key for a piece of text. It depends only on the words, so moving a line doesn't orphan its translation. */
export const textKey = (owner: string, text: string, key?: string): string => `${owner}/${key ?? hashString(text).toString(36)}`

/** How long a line takes to say or read, in seconds. */
export const speakSeconds = (text: string): number => Math.max(1.2, 0.7 + text.split(/\s+/).length * 0.33)

// --- graph, for validation and diagrams ---

export interface DialogueEdge {
  from: string
  to: string
  label: string
  if?: Condition
}

/** Every way from one node to another. */
export function dialogueEdges(d: DialogueDef): DialogueEdge[] {
  const out: DialogueEdge[] = []
  const walk = (node: string, steps: readonly Step[], guard: Condition | undefined) => {
    const both = (c: Condition | undefined): Condition | undefined => (guard && c ? [guard, c] : (guard ?? c))
    for (const s of steps) {
      if (isLine(s)) {
        const cut = s[2]?.interrupt
        if (cut) out.push({ from: node, to: cut.go, label: `cut in: ${cut.say}`, if: both(cut.if) })
      } else if ('choose' in s) {
        for (const c of s.choose) {
          const need = both(c.if && c.needs ? [c.if, c.needs] : (c.if ?? c.needs))
          if (c.go) out.push({ from: node, to: c.go, label: c.say, if: need })
          if (c.pass) out.push({ from: node, to: c.pass, label: `${c.say} (pass)`, if: need })
          if (c.fail) out.push({ from: node, to: c.fail, label: `${c.say} (fail)`, if: need })
          if (c.then) walk(node, c.then, need)
        }
        if (s.silence) out.push({ from: node, to: s.silence, label: 'says nothing', if: guard })
      } else if ('go' in s) out.push({ from: node, to: s.go, label: '', if: guard })
      else if ('if' in s) {
        walk(node, s.then, both(s.if))
        if (s.else) walk(node, s.else, both({ not: s.if }))
      } else if ('check' in s) {
        out.push(
          { from: node, to: s.pass, label: `${s.check.stat} passes`, if: guard },
          { from: node, to: s.fail, label: `${s.check.stat} fails`, if: guard },
        )
      } else if ('pick' in s) for (const p of s.pick) walk(node, p, guard)
    }
  }
  for (const [name, steps] of Object.entries(d.nodes)) walk(name, steps, undefined)
  return out
}

/** Where a dialogue can open. */
export function dialogueStarts(d: DialogueDef): { node: string; if?: Condition }[] {
  if (d.start === undefined)
    return Object.keys(d.nodes)
      .slice(0, 1)
      .map((node) => ({ node }))
  if (typeof d.start === 'string') return [{ node: d.start }]
  return d.start.map((s) => (typeof s === 'string' ? { node: s } : { node: s.go, if: s.if }))
}

declare module './content.ts' {
  interface ContentKinds {
    dialogue: DialogueDef<any, any>
    barks: BarksDef
  }
}
contentKind('dialogue', {
  noun: 'dialogue',
  visit: (raw, v) => {
    const d = raw as DialogueDef
    v.ref('person', d.with)
    v.condition(d.if)
    for (const [name, who] of Object.entries(d.cast)) v.at(`cast ${name}`, () => v.ref('person', who))
    const node = (n: string | undefined) => {
      if (n !== undefined && !(n in d.nodes)) v.error(`No node is called "${n}" here.`)
    }
    for (const s of dialogueStarts(d)) {
      node(s.node)
      v.condition(s.if)
    }
    node(d.interrupted?.left)
    node(d.interrupted?.attacked)
    if (d.ambient && !Object.keys(d.cast).length) v.error('An ambient conversation needs people in its cast.')
    for (const [name, steps] of Object.entries(d.nodes)) v.at(name, () => visitSteps(d, steps, v, node))
  },
  strings: (raw, add) => {
    const d = raw as DialogueDef
    const walk = (steps: readonly Step[]) => {
      for (const s of steps) {
        if (isLine(s)) {
          for (const t of textsOf(s)) add(textKey(d.id, t, textsOf(s).length === 1 ? s[2]?.key : undefined), t)
          if (s[2]?.interrupt) add(textKey(d.id, s[2].interrupt.say), s[2].interrupt.say)
        } else if ('choose' in s) {
          for (const c of s.choose) {
            add(textKey(d.id, c.say), c.say)
            if (c.because) add(textKey(d.id, c.because), c.because)
            if (c.then) walk(c.then)
          }
        } else if ('if' in s) {
          walk(s.then)
          if (s.else) walk(s.else)
        } else if ('pick' in s) s.pick.forEach(walk)
      }
    }
    Object.values(d.nodes).forEach(walk)
  },
})
contentKind('barks', {
  noun: 'bark set',
  visit: (b, v) => {
    if (Array.isArray(b.who)) for (const p of b.who as readonly Ref<'person'>[]) v.ref('person', p)
    else if (typeof b.who === 'object' && 'faction' in b.who) v.ref('faction', b.who.faction)
    for (const [i, l] of b.lines.entries()) v.at(`line ${i + 1}`, () => v.condition(l.if))
  },
  strings: (b, add) => {
    for (const l of b.lines) for (const t of typeof l.say === 'string' ? [l.say] : l.say) add(textKey(b.id, t), t)
  },
})

function visitSteps(d: DialogueDef, steps: readonly Step[], v: Visitor, node: (n: string | undefined) => void) {
  let over = false
  steps.forEach((s, i) => {
    v.at(isLine(s) ? `"${short(textsOf(s)[0] ?? '')}"` : `step ${i + 1}`, () => {
      if (over) {
        v.warn('Nothing reaches this step, because the one before it always leaves.')
        over = false
      }
      if (isLine(s)) {
        const [who, , how] = s
        if (who !== 'you' && who !== 'narrator' && !(who in d.cast)) v.error(`"${who}" isn't in the cast.`)
        v.condition(how?.if)
        v.effects(how?.do)
        v.condition(how?.interrupt?.if)
        node(how?.interrupt?.go)
      } else if ('choose' in s) {
        if (s.choose.length === 0) v.error('There is nothing to choose.')
        node(s.silence)
        for (const c of s.choose) {
          v.at(`choice "${short(c.say)}"`, () => {
            v.condition(c.if)
            v.condition(c.needs)
            v.effects(c.do)
            node(c.go)
            node(c.pass)
            node(c.fail)
            if (c.check) {
              v.ref('stat', c.check.stat)
              if (!c.pass || !c.fail) v.error('A check needs both `pass` and `fail`.')
            } else if (c.pass || c.fail) v.error('`pass` and `fail` need a `check` to decide between them.')
            if (c.go && c.then) v.warn('This has both `go` and `then`. `then` plays first; put the `go` inside it to make that clear.')
            if (c.then) visitSteps(d, c.then, v, node)
          })
        }
        if (s.choose.every((c) => c.once || c.if || c.needs) && !s.silence) {
          const last = i === steps.length - 1
          if (last) v.warn('Every choice here can become unavailable. Add one that always shows, or steps below for when none do.')
        }
      } else if ('go' in s) {
        node(s.go)
        over = true
      } else if ('if' in s) {
        v.condition(s.if)
        visitSteps(d, s.then, v, node)
        if (s.else) visitSteps(d, s.else, v, node)
      } else if ('check' in s) {
        v.ref('stat', s.check.stat)
        node(s.pass)
        node(s.fail)
        over = true
      } else if ('do' in s) v.effects(s.do)
      else if ('pick' in s) for (const p of s.pick) visitSteps(d, p, v, node)
      else if ('call' in s) {
        v.ref('dialogue', s.call)
        if (s.node) v.ref('dialogue node', `${idOf(s.call)}/${s.node}`)
        v.can('dialogue', s.node ? `${idOf(s.call)}/${s.node}` : idOf(s.call))
      } else if ('end' in s) over = true
      else v.error(`Unknown step ${JSON.stringify(s)}.`)
    })
  })
}
const short = (t: string) => (t.length > 40 ? `${t.slice(0, 37)}...` : t)

// --- what the UI shows ---

export interface SpokenLine {
  /** The person's id, 'you', or 'narrator'. */
  who: string
  name: string
  title: string
  text: string
  mood: Mood
  camera: string | null
  gesture: string | null
  look: string | null
  voice: string | null
  /** How long it takes to say. */
  seconds: number
  /** Translation key. */
  key: string
}
export interface ChoiceView {
  index: number
  text: string
  tone: string | null
  available: boolean
  /** Why it isn't available. */
  because: string | null
  /** Picked in an earlier conversation. */
  seen: boolean
  check: { stat: string; need: number; have: number /** Odds of passing, 0 to 1. */; chance: number } | null
}
/** Everything a dialogue screen needs for one moment of a conversation. */
export interface DialogueView {
  dialogue: string
  node: string
  /** Who the player is talking to. */
  with: string | null
  line: SpokenLine | null
  /** Empty when the player just continues. */
  choices: ChoiceView[]
  /** The player may cut in between these fractions of the line. */
  interrupt: { text: string; from: number; to: number } | null
  /** Seconds left to choose, if there's a limit. */
  timeLeft: number | null
}

interface Frame {
  def: DialogueDef
  node: string
  steps: readonly Step[]
  i: number
  /** Set on the frame that a `call` started, so `go` and `end` stay inside it. */
  base: boolean
  /** How to find `steps` inside the definition, for saves. */
  path: (string | number)[]
}
interface SavedTalk {
  dialogue: string
  frames: { dialogue: string; node: string; i: number; base: boolean; path: (string | number)[] }[]
  view: DialogueView | null
  lastLine: SpokenLine | null
}

/** One conversation in progress. */
export class Conversation {
  readonly def: DialogueDef
  readonly story: Story
  view: DialogueView | null = null
  over = false
  private readonly frames: Frame[] = []
  private readonly how: 'line' | 'bark'
  private pending: Extract<Step, { choose: any }> | null = null
  private cut: NonNullable<LineOptions['interrupt']> | null = null
  private lineAge = 0
  private lastLine: SpokenLine | null = null

  /** Call `begin` next, or pass what a save held to pick up from there. */
  constructor(story: Story, def: DialogueDef, how: 'line' | 'bark' = 'line', saved?: SavedTalk) {
    this.story = story
    this.def = def
    this.how = how
    if (saved) this.restore(saved)
  }

  begin(node?: string): this {
    this.enter(this.def, node ?? pickStart(this.story, this.def), true)
    this.run()
    return this
  }

  /** @internal */
  _save(): SavedTalk {
    const frames = this.frames.map((f) => ({ dialogue: f.def.id, node: f.node, i: f.i, base: f.base, path: f.path }))
    return { dialogue: this.def.id, frames, view: this.view, lastLine: this.lastLine }
  }
  private restore(s: SavedTalk) {
    for (const f of s.frames) {
      const def = this.story.content.find('dialogue', f.dialogue) as DialogueDef | undefined
      const steps = f.path.reduce((o: any, k) => o?.[k], def?.nodes) as readonly Step[] | undefined
      // The writing has changed since the save. Ending here is safe; the player can talk again.
      if (!def || !Array.isArray(steps)) return this.finish()
      this.frames.push({ def, node: f.node, steps, i: f.i, base: f.base, path: f.path })
    }
    this.view = s.view && { ...s.view }
    this.lastLine = s.lastLine
    const top = this.frames[this.frames.length - 1]
    const last = top?.steps[top.i - 1]
    if (last && !isLine(last) && 'choose' in last) this.pending = last
    const line = this.pending ? top?.steps[top.i - 2] : last
    if (s.view?.interrupt && line && isLine(line)) this.cut = line[2]?.interrupt ?? null
  }

  /** Continue past the current line. Does nothing while a choice is waiting. */
  next() {
    if (this.over || this.view?.choices.length) return
    this.run()
  }

  choose(index: number) {
    const shown = this.view?.choices.find((c) => c.index === index)
    const step = this.pending
    if (!step || !shown) return
    if (!shown.available) return
    const c = step.choose[index]
    const f = this.frames[this.frames.length - 1]
    this.story.dialogue._remember(`${f.def.id}/${textKey('choice', c.say)}`)
    this.pending = null
    this.story.dialogue._said(
      { ...blank, who: 'you', name: this.story.nameOf('you'), text: shown.text, seconds: speakSeconds(shown.text) },
      'choice',
    )
    this.story.apply(c.do)
    if (c.check) this.goto(this.roll(c.check) ? (c.pass as string) : (c.fail as string))
    else if (c.then) {
      if (c.go) this.goto(c.go)
      // After a `go`, the steps still belong to the node that offered the choice.
      this.frames.push({ ...f, steps: c.then, i: 0, base: false, path: [...f.path, f.i - 1, 'choose', index, 'then'] })
    } else if (c.go) this.goto(c.go)
    this.run()
  }

  /** Take the current line's offer to interrupt. */
  cutIn(): boolean {
    if (!this.cut || !this.view?.interrupt) return false
    const cut = this.cut
    this.story.dialogue._said(
      { ...blank, who: 'you', name: this.story.nameOf('you'), text: this.view.interrupt.text, seconds: 1 },
      'choice',
    )
    this.goto(cut.go)
    this.run()
    return true
  }

  /** The player walked away or was attacked. Returns true if the speaker had something to say about it. */
  breakOff(why: 'left' | 'attacked'): boolean {
    const node = this.def.interrupted?.[why]
    if (node === undefined || this.over) {
      this.finish()
      return false
    }
    this.frames.length = 0
    this.pending = null
    this.enter(this.def, node, true)
    this.run()
    return true
  }

  /** @internal Count down timed choices. */
  _tick(dt: number) {
    this.lineAge += dt
    const v = this.view
    if (!v || v.timeLeft === null || !this.pending) return
    v.timeLeft = Math.max(0, v.timeLeft - dt)
    if (v.timeLeft > 0) return
    const { silence } = this.pending
    this.pending = null
    if (silence !== undefined) this.goto(silence)
    this.run()
  }
  /** Fraction of the current line that has been spoken. */
  get lineProgress(): number {
    const seconds = this.view?.line?.seconds
    return seconds ? Math.min(1, this.lineAge / seconds) : 1
  }

  finish() {
    if (this.over) return
    this.over = true
    this.view = null
    this.frames.length = 0
  }

  private enter(def: DialogueDef, node: string, base: boolean) {
    const steps = def.nodes[node]
    if (!steps) throw new Error(`The dialogue "${def.id}" has no node called "${node}".`)
    this.story.dialogue._remember(def.id)
    this.story.dialogue._remember(`${def.id}/${node}`)
    this.frames.push({ def, node, steps, i: 0, base, path: [node] })
  }
  private goto(node: string) {
    const def = this.frames[this.frames.length - 1].def
    while (this.frames.length && !this.frames[this.frames.length - 1].base) this.frames.pop()
    this.frames.pop()
    this.enter(def, node, true)
  }
  private roll(c: Check): boolean {
    const bonus = c.roll ? this.story.dice.int(1, c.roll) : 0
    const pass = this.story.stat(c.stat) + bonus >= c.atLeast
    this.story.events.emit('story:check', { stat: c.stat, need: c.atLeast, rolled: bonus, pass })
    return pass
  }

  /** Run steps until there is something to show. */
  private run() {
    this.view = null
    this.cut = null
    for (let guard = 0; !this.over; guard++) {
      const f = this.frames[this.frames.length - 1]
      if (!f) return this.finish()
      if (guard > 2000) throw new Error(`The dialogue "${f.def.id}" goes around in circles near "${f.node}" without saying anything.`)
      if (f.i >= f.steps.length) {
        this.frames.pop()
        continue
      }
      const s = f.steps[f.i++]
      if (isLine(s)) {
        if (this.speak(f, s)) return
      } else if ('choose' in s) {
        if (this.offer(f, s, this.lastLine)) return
      } else if ('go' in s) this.goto(s.go)
      else if ('if' in s) {
        const yes = testCondition(s.if, this.story)
        const branch = yes ? s.then : s.else
        if (branch) this.frames.push({ ...f, steps: branch, i: 0, base: false, path: [...f.path, f.i - 1, yes ? 'then' : 'else'] })
      } else if ('check' in s) this.goto(this.roll(s.check) ? s.pass : s.fail)
      else if ('do' in s) this.story.apply(s.do)
      else if ('pick' in s) {
        const n = this.story.dialogue._rotate(`${f.def.id}/${f.node}/${f.i}`, s.pick.length)
        this.frames.push({ ...f, steps: s.pick[n], i: 0, base: false, path: [...f.path, f.i - 1, 'pick', n] })
      } else if ('call' in s) {
        const def = this.story.content.get('dialogue', s.call)
        this.enter(def, s.node ?? pickStart(this.story, def), true)
      } else {
        while (this.frames.length && !this.frames[this.frames.length - 1].base) this.frames.pop()
        this.frames.pop()
      }
    }
  }

  private speak(f: Frame, l: Line): boolean {
    const [who, , how = {}] = l
    const { story } = this
    const texts = textsOf(l)
    const memory = `${f.def.id}/${textKey('once', texts[0])}`
    if (how.once && story.dialogue.seen.has(memory)) return false
    if (!testCondition(how.if, story)) return false
    if (how.once) story.dialogue._remember(memory)
    const text = texts.length === 1 ? texts[0] : texts[story.dialogue._rotate(`${f.def.id}/${texts[0]}`, texts.length)]
    const id = who === 'you' || who === 'narrator' ? who : idOf(f.def.cast[who] ?? who)
    const key = textKey(f.def.id, text, texts.length === 1 ? how.key : undefined)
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
      seconds: how.seconds ?? speakSeconds(said),
      key,
    }
    story.apply(how.do)
    this.lineAge = 0
    const cut = how.interrupt && testCondition(how.interrupt.if, story) ? how.interrupt : null
    this.cut = cut
    this.view = {
      dialogue: f.def.id,
      node: f.node,
      with: this.partner(),
      line,
      choices: [],
      interrupt: cut ? { text: story.say(textKey(f.def.id, cut.say), cut.say), from: cut.from ?? 0.15, to: cut.to ?? 1 } : null,
      timeLeft: null,
    }
    this.lastLine = line
    story.dialogue._said(line, this.how)
    // Show choices together with the line they answer.
    const next = f.steps[f.i]
    if (next && !isLine(next) && 'choose' in next) {
      f.i++
      if (!this.offer(f, next, line)) return true
    }
    return true
  }

  private offer(f: Frame, s: Extract<Step, { choose: any }>, line: SpokenLine | null): boolean {
    const { story } = this
    const choices: ChoiceView[] = []
    s.choose.forEach((c, index) => {
      const seen = story.dialogue.seen.has(`${f.def.id}/${textKey('choice', c.say)}`)
      if ((c.once && seen) || !testCondition(c.if, story)) return
      const available = testCondition(c.needs, story)
      const because = available
        ? null
        : c.because
          ? story.say(textKey(f.def.id, c.because), c.because)
          : `Requires ${describeCondition(c.needs, (k, id) => story.content.nameOf(k, id))}`
      const have = c.check ? story.stat(c.check.stat) : 0
      choices.push({
        index,
        text: story.say(textKey(f.def.id, c.say), c.say),
        tone: c.tone ?? null,
        available,
        because,
        seen,
        check: c.check ? { stat: c.check.stat, need: c.check.atLeast, have, chance: odds(have, c.check) } : null,
      })
    })
    if (choices.length === 0) return false
    this.pending = s
    const base = this.view ?? { dialogue: f.def.id, node: f.node, with: this.partner(), line, interrupt: null }
    this.view = { ...base, choices, timeLeft: s.seconds ?? null }
    return true
  }
  private partner(): string | null {
    if (this.def.with !== undefined) return idOf(this.def.with)
    const first = Object.values(this.def.cast)[0] as Ref | undefined
    return first === undefined ? null : idOf(first)
  }
}

/** Chance of passing, from 0 to 1. */
export const odds = (have: number, c: Check): number =>
  c.roll ? Math.max(0, Math.min(1, (have + c.roll - c.atLeast + 1) / c.roll)) : have >= c.atLeast ? 1 : 0

function pickStart(story: Story, def: DialogueDef): string {
  const open = dialogueStarts(def).find((s) => testCondition(s.if, story))
  if (!open) throw new Error(`Nothing in the \`start\` list of "${def.id}" fits right now. End the list with a node name that always does.`)
  return open.node
}
const canOpen = (story: Story, def: DialogueDef) => dialogueStarts(def).some((s) => testCondition(s.if, story))

const blank: SpokenLine = {
  who: '',
  name: '',
  title: '',
  text: '',
  mood: 'neutral',
  camera: null,
  gesture: null,
  look: null,
  voice: null,
  seconds: 1,
  key: '',
}

/** Runs the player's conversations and remembers what has been said. */
export class Dialogue {
  current: Conversation | null = null
  /** Dialogues, nodes, lines, and choices the player has come across. */
  readonly seen = new Set<string>()
  /** What was said lately, newest last. For a backlog screen. */
  readonly history: { who: string; name: string; text: string }[] = []
  /** Advance lines by themselves, at reading speed. */
  auto = false
  private readonly story: Story
  private readonly turns = new Map<string, number>()
  private queued: { id: string; node?: string }[] = []

  constructor(story: Story) {
    this.story = story
  }

  get view(): DialogueView | null {
    return this.current?.view ?? null
  }
  get active(): boolean {
    return this.current !== null
  }

  /** The dialogue that talking to someone would open now. */
  available(person: Ref<'person'>): DialogueDef | null {
    const id = idOf(person)
    let best: DialogueDef | null = null
    for (const d of this.story.content.all('dialogue') as readonly DialogueDef[]) {
      if (d.ambient || d.with === undefined || idOf(d.with) !== id) continue
      if ((best && (d.priority ?? 0) <= (best.priority ?? 0)) || !testCondition(d.if, this.story) || !canOpen(this.story, d)) continue
      best = d
    }
    return best
  }

  /** Talk to someone. Returns false if they have nothing to say. */
  talkTo(person: Ref<'person'>): boolean {
    const def = this.available(person)
    if (!def || this.current) return false
    this.start(def.id)
    // After opening, so `not(npcIs(someone, 'met'))` can pick a first-meeting node.
    this.story.people.meet(person)
    return true
  }
  /** Open a dialogue directly. If one is running, this follows it. */
  start(dialogue: Ref<'dialogue'>, node?: string): boolean {
    const def = this.story.content.get('dialogue', dialogue) as DialogueDef
    if (this.current) {
      this.queued.push({ id: def.id, node })
      return true
    }
    // Current before it says anything, so that a talk started by its first line waits for this one to end.
    this.current = new Conversation(this.story, def)
    this.current.begin(node)
    this.changed()
    return true
  }

  next() {
    this.current?.next()
    this.changed()
  }
  choose(index: number) {
    this.current?.choose(index)
    this.changed()
  }
  cutIn() {
    if (this.current?.cutIn()) this.changed()
  }
  /** End early, letting the speaker react if the dialogue allows for it. */
  leave(why: 'left' | 'attacked' = 'left') {
    this.current?.breakOff(why)
    this.changed()
  }

  /** @internal */
  _tick(dt: number) {
    const c = this.current
    if (!c) return
    const before = c.view
    c._tick(dt)
    if (c.view !== before) this.changed()
    else if (this.auto && c.view && c.view.choices.length === 0 && c.lineProgress >= 1) this.next()
  }

  private changed() {
    const c = this.current
    if (c?.over) {
      this.current = null
      const partner = c.def.with !== undefined ? [c.def.with] : (Object.values(c.def.cast) as Ref<'person'>[])
      this.story.events.emit('story:dialogue', { view: null })
      for (const p of partner) this.story.signal({ type: 'talk', person: idOf(p) })
      this.story.settle()
      const next = this.queued.shift()
      if (next && !this.current) this.start(next.id, next.node)
      return
    }
    if (c) this.story.events.emit('story:dialogue', { view: c.view })
    this.story.settle()
  }

  /** @internal */
  _remember(key: string) {
    if (this.seen.has(key)) return
    this.seen.add(key)
    this.story.touch()
  }
  /** @internal Take turns through `n` variants in an order that never repeats back to back. */
  _rotate(key: string, n: number): number {
    const turn = this.turns.get(key) ?? 0
    this.turns.set(key, turn + 1)
    // Each time through starts somewhere else, but never on the one that was just used.
    let start = hashString(`${key}:0`) % n
    for (let lap = 1; lap <= Math.floor(turn / n); lap++) {
      const last = (start + n - 1) % n
      start = hashString(`${key}:${lap}`) % n
      if (start === last) start = (start + 1) % n
    }
    return (start + (turn % n)) % n
  }
  /** @internal */
  _said(line: SpokenLine, how: 'line' | 'choice' | 'bark' | 'scene') {
    if (how !== 'bark') {
      this.history.push({ who: line.who, name: line.name, text: line.text })
      if (this.history.length > 200) this.history.shift()
    }
    this.story.events.emit('story:line', { line, how })
  }

  reset() {
    this.current = null
    this.queued = []
    this.seen.clear()
    this.turns.clear()
    this.history.length = 0
  }
  save() {
    return { seen: [...this.seen], turns: Object.fromEntries(this.turns), talk: this.current?._save() ?? null, queued: this.queued }
  }
  load(d: ReturnType<Dialogue['save']>) {
    this.reset()
    for (const s of d.seen) this.seen.add(s)
    for (const [k, v] of Object.entries(d.turns)) this.turns.set(k, v)
    this.queued = d.queued.filter((q) => this.story.content.has('dialogue', q.id))
    const def = d.talk && (this.story.content.find('dialogue', d.talk.dialogue) as DialogueDef | undefined)
    if (!def || !d.talk) return
    const talk = new Conversation(this.story, def, 'line', d.talk)
    if (!talk.over) this.current = talk
    this.story.events.emit('story:dialogue', { view: this.view })
  }
}

/** Remarks and overheard conversations: speech that doesn't stop the player. */
export class Barks {
  private readonly story: Story
  /** Real seconds until each person may speak again. */
  private readonly quiet = new Map<string, number>()
  private overheard: { talk: Conversation; wait: number } | null = null
  private readonly played = new Map<string, number>()

  constructor(story: Story) {
    this.story = story
  }

  /** Have someone react to a moment. Returns what they said, or null if they kept quiet. */
  say(person: Ref<'person'> | Passerby, on: string, force = false): SpokenLine | null {
    const { story } = this
    const stranger = isPasserby(person) ? person : null
    const id = stranger ? stranger.id : idOf(person as Ref<'person'>)
    if (!force && ((this.quiet.get(id) ?? 0) > 0 || (!stranger && !story.people.is(id, 'awake')))) return null
    const best = this.remarks(person, on)
    if (best.length === 0) return null
    const { set, line } = best[story.dialogue._rotate(`bark/${id}/${on}/${best.length}`, best.length)]
    const texts = typeof line.say === 'string' ? [line.say] : line.say
    const text = texts[story.dialogue._rotate(`bark/${set.id}/${texts[0]}`, texts.length)]
    const key = textKey(set.id, text)
    const said = story.say(key, text)
    const spoken: SpokenLine = {
      ...blank,
      who: id,
      name: stranger ? stranger.name : story.nameOf(id),
      title: stranger ? '' : story.titleOf(id),
      text: said,
      mood: line.mood ?? 'neutral',
      voice: line.voice ?? stranger?.voice ?? null,
      seconds: speakSeconds(said),
      key,
    }
    this.quiet.set(id, set.cooldown ?? 12)
    story.dialogue._said(spoken, 'bark')
    return spoken
  }
  /** Whether they would have anything to say. */
  has(person: Ref<'person'> | Passerby, on: string): boolean {
    return this.remarks(person, on).length > 0
  }
  /** Everything that suits someone and the moment, only the most important kind. */
  private remarks(person: Ref<'person'> | Passerby, on: string) {
    const { story } = this
    const def = isPasserby(person) ? person : story.content.get('person', idOf(person))
    let best: { set: BarksDef; line: BarksDef['lines'][number] }[] = []
    let top = Number.NEGATIVE_INFINITY
    for (const set of story.content.all('barks')) {
      if (!speaks(set.who, def)) continue
      for (const line of set.lines) {
        const p = line.priority ?? 0
        if (line.on !== on || p < top || !testCondition(line.if, story)) continue
        if (p > top) {
          top = p
          best = []
        }
        best.push({ set, line })
      }
    }
    return best
  }

  /** The conversation playing in the background, if any. */
  get ambient(): string | null {
    return this.overheard?.talk.def.id ?? null
  }

  /** @internal */
  _tick(dt: number) {
    for (const [id, t] of this.quiet) {
      if (t <= dt) this.quiet.delete(id)
      else this.quiet.set(id, t - dt)
    }
    const o = this.overheard
    if (o) {
      o.wait -= dt
      if (o.wait > 0) return
      o.talk.next()
      if (o.talk.over) this.overheard = null
      else o.wait = (o.talk.view?.line?.seconds ?? 1) + 0.4
      return
    }
    if (this.story.busy) return
    const { clock, people, content } = this.story
    for (const d of content.all('dialogue') as readonly DialogueDef[]) {
      if (!d.ambient) continue
      const last = this.played.get(d.id)
      if (last !== undefined && clock.total - last < (d.cooldown ?? 24)) continue
      const cast = Object.values(d.cast).map((r) => idOf(r as Ref))
      const place = people.state(cast[0]).place
      if (!place || !cast.every((c) => people.is(c, 'here') && people.is(c, 'awake') && people.state(c).place === place)) continue
      if (cast.some((c) => people.position(c)?.moving) || !testCondition(d.if, this.story) || !canOpen(this.story, d)) continue
      this.played.set(d.id, clock.total)
      const talk = new Conversation(this.story, d, 'bark').begin()
      if (!talk.over) this.overheard = { talk, wait: (talk.view?.line?.seconds ?? 1) + 0.4 }
      return
    }
  }

  reset() {
    this.quiet.clear()
    this.played.clear()
    this.overheard = null
  }
  save() {
    return { played: Object.fromEntries(this.played) }
  }
  load(d: ReturnType<Barks['save']>) {
    this.reset()
    for (const [k, v] of Object.entries(d.played)) this.played.set(k, v)
  }
}

const isPasserby = (p: Ref<'person'> | Passerby): p is Passerby => typeof p === 'object' && 'roles' in p

function speaks(who: BarksDef['who'], p: { id: string; role?: string; faction?: Ref<'faction'> } | Passerby): boolean {
  if (who === 'anyone') return true
  if ('roles' in p) return !Array.isArray(who) && 'role' in who && p.roles.includes(who.role)
  if (Array.isArray(who)) return (who as readonly Ref[]).some((w) => idOf(w) === p.id)
  const w = who as { role?: string; faction?: Ref<'faction'> }
  return w.role !== undefined
    ? w.role === p.role
    : w.faction !== undefined && p.faction !== undefined && idOf(w.faction) === idOf(p.faction)
}

declare module '@gf/core' {
  interface GameEvents {
    /** The conversation moved on. Null when it ends. */
    'story:dialogue': { view: DialogueView | null }
    /** Someone said something, in a conversation, a scene, or passing by. For subtitles, voices, and lip sync. */
    'story:line': { line: SpokenLine; how: 'line' | 'choice' | 'bark' | 'scene' }
    'story:check': { stat: string; need: number; rolled: number; pass: boolean }
  }
}
