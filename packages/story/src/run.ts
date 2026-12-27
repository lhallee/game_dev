import { type Condition, testCondition } from './conditions.ts'
import { contentKind, idOf, type Made, made, type Ref } from './content.ts'
import { Dice } from './dice.ts'
import type { Effects } from './effects.ts'
import type { Signal } from './signals.ts'
import type { Story } from './story.ts'

export type RoomKind = 'fight' | 'elite' | 'boss' | 'treasure' | 'shop' | 'rest' | 'event' | (string & {})

export interface RoomDef {
  kind: RoomKind
  name?: string
  /** How often it's offered compared to others. 1 by default. */
  weight?: number
  /** The first and last depth it appears at. The first room is depth 1. */
  depth?: readonly [from: number, to: number]
  /** At most this many in one run. */
  most?: number
  if?: Condition
  /** Cleared when this is won. */
  encounter?: Ref<'encounter'>
  /** Cleared when these are defeated. */
  spawn?: Readonly<Record<string, number>>
  scene?: Ref<'scene'>
  talk?: Ref<'dialogue'>
  enter?: Effects
  /** What clearing it is worth. Without this, the door promises something from the run's `rewards`. */
  reward?: string | null
}
export interface RewardDef {
  name: string
  do: Effects
  weight?: number
  depth?: readonly [from: number, to: number]
  if?: Condition
}
export interface RunDef<R extends string = string, P extends string = string> {
  id: string
  name: string
  about?: string
  /** How many rooms, including the last. */
  length: number
  rooms: Readonly<Record<R, RoomDef>>
  /**
   * Rooms that always come at a certain depth: `{ 5: 'shop', 10: 'boss' }`.
   * They come nowhere else, unless they have a `depth` of their own as well.
   */
  fixed?: Readonly<Record<number, R>>
  rewards?: Readonly<Record<P, RewardDef>>
  /** Doors to choose from after each room. 2 by default. */
  doors?: number
  begin?: Effects
  win?: Effects
  lose?: Effects
}

/** A run through rooms in random order, as in a roguelike: choose a door, clear the room, take the reward, go deeper. */
export function defineRun<const R extends string, const P extends string = never>(
  run: Omit<RunDef, 'rooms' | 'fixed' | 'rewards'> & {
    rooms: Readonly<Record<R, RoomDef & { reward?: NoInfer<P> | null }>>
    fixed?: Readonly<Record<number, NoInfer<R>>>
    rewards?: Readonly<Record<P, RewardDef>>
  },
): Made<'run', RunDef<R, P>> {
  return made('run', run as unknown as RunDef<R, P>)
}

declare module './content.ts' {
  interface ContentKinds {
    run: RunDef<any, any>
  }
}
const covers = (d: readonly [number, number] | undefined, depth: number) => d === undefined || (depth >= d[0] && depth <= d[1])
/** Whether a room can turn up behind a door at this depth. Nobody wants the final boss in the first room. */
const canTurnUp = (r: RunDef, id: string, depth: number) => {
  const own = r.rooms[id].depth
  return own ? covers(own, depth) : !Object.values(r.fixed ?? {}).includes(id)
}

contentKind('run', {
  noun: 'run',
  visit: (raw, v) => {
    const r = raw as RunDef
    v.effects(r.begin)
    v.effects(r.win)
    v.effects(r.lose)
    for (const [id, room] of Object.entries(r.rooms)) {
      v.at(`room ${id}`, () => {
        v.condition(room.if)
        v.ref('encounter', room.encounter)
        if (room.encounter) v.can('encounter', idOf(room.encounter))
        for (const [foe, n] of Object.entries(room.spawn ?? {})) {
          v.ref('foe', foe)
          v.can('foe', foe, n)
        }
        v.ref('scene', room.scene)
        if (room.scene) v.can('scene', idOf(room.scene))
        v.ref('dialogue', room.talk)
        if (room.talk) v.can('dialogue', idOf(room.talk))
        v.effects(room.enter)
        if (room.reward && !(room.reward in (r.rewards ?? {}))) v.error(`This run has no reward called "${room.reward}".`)
      })
    }
    for (const [id, x] of Object.entries(r.rewards ?? {})) {
      v.at(`reward ${id}`, () => {
        v.condition(x.if)
        v.effects(x.do)
      })
    }
    for (const [depth, id] of Object.entries(r.fixed ?? {}))
      if (!(id in r.rooms)) v.error(`Depth ${depth} asks for a room called "${id}", but there isn't one.`)
    for (let d = 1; d <= r.length; d++) {
      if (
        r.fixed?.[d] === undefined &&
        !Object.entries(r.rooms).some(([id, x]) => x.most === undefined && x.if === undefined && canTurnUp(r, id, d))
      ) {
        v.error(
          `Nothing is certain to be available at depth ${d}, so a run could get stuck there. Add a room without \`if\` or \`most\` that covers it.`,
        )
        break
      }
    }
  },
  strings: (raw, add) => {
    const r = raw as RunDef
    add(`run.${r.id}.name`, r.name)
    if (r.about) add(`run.${r.id}.about`, r.about)
    for (const [id, x] of Object.entries(r.rooms)) if (x.name) add(`run.${r.id}.room.${id}`, x.name)
    for (const [id, x] of Object.entries(r.rewards ?? {})) add(`run.${r.id}.reward.${id}`, x.name)
  },
  unused: (r) =>
    `Nothing begins this run. Give it to a beat or use \`startRun(...)\`. If code begins it, say so with content.fromCode('run', '${r.id}').`,
})

export interface DoorView {
  index: number
  room: string
  kind: RoomKind
  name: string
  /** What clearing the room gives, or null when it isn't said. */
  reward: { id: string; name: string } | null
}
export interface RunView {
  run: string
  name: string
  seed: string
  depth: number
  length: number
  state: 'choosing' | 'inside' | 'won' | 'lost'
  room: { id: string; kind: RoomKind; name: string } | null
  doors: DoorView[]
}

interface RunState {
  id: string
  seed: string
  depth: number
  state: RunView['state']
  room: string | null
  reward: string | null
  /** The fight that clears the room. */
  fight: string | null
  doors: { room: string; reward: string | null }[]
  visits: Record<string, number>
}

export class Run {
  /** Runs finished successfully at least once. */
  readonly won = new Set<string>()
  /** Attempts at each run. */
  readonly attempts: Record<string, number> = {}
  private readonly story: Story
  /** Separate dice, so the same seed gives the same doors whatever else happens. */
  private readonly dice = new Dice()
  private s: RunState | null = null

  constructor(story: Story) {
    this.story = story
  }

  private get def(): RunDef {
    return this.story.content.get('run', this.s?.id ?? '') as RunDef
  }
  get active(): boolean {
    return this.s !== null && this.s.state !== 'won' && this.s.state !== 'lost'
  }

  /** Start over from the first room. Share the seed to share the run. */
  begin(ref: Ref<'run'>, seed?: string) {
    const def = this.story.content.get('run', ref) as RunDef
    const s = seed ?? this.story.dice.int(0, 0x7fffffff).toString(36)
    this.dice.reseed(`${def.id}:${s}`)
    this.attempts[def.id] = (this.attempts[def.id] ?? 0) + 1
    this.s = { id: def.id, seed: s, depth: 0, state: 'choosing', room: null, reward: null, fight: null, doors: [], visits: {} }
    // Announced first, so whatever is left of an abandoned run is gone before this one gives anything.
    this.announce('begin')
    this.story.apply(def.begin)
    this.offer()
  }

  /** Go through one of the doors. */
  open(index: number) {
    const s = this.s
    const door = s?.doors[index]
    if (s?.state !== 'choosing' || !door) return
    const { story } = this
    const room = this.def.rooms[door.room]
    s.state = 'inside'
    s.depth++
    s.room = door.room
    s.reward = door.reward
    s.doors = []
    s.visits[door.room] = (s.visits[door.room] ?? 0) + 1
    s.fight = null
    this.announce('enter')
    story.apply(room.enter)
    if (room.scene !== undefined) story.scenes.play(room.scene)
    if (room.talk !== undefined) story.dialogue.start(room.talk)
    if (room.encounter !== undefined) {
      s.fight = idOf(room.encounter)
      story.encounters.start(room.encounter)
    } else if (room.spawn) s.fight = story.encounters.improvise(room.spawn, { name: door.room })
    story.touch()
    story.settle()
  }

  /** The room is dealt with. Fights, scenes, and talks do this by themselves; shops and rests need a call. */
  clear() {
    const s = this.s
    if (s?.state !== 'inside') return
    const { def } = this
    const reward = s.reward === null ? undefined : def.rewards?.[s.reward]
    s.fight = null
    this.announce('clear')
    this.story.apply(reward?.do)
    if (s.depth < def.length) {
      this.offer()
      return
    }
    s.state = 'won'
    this.won.add(def.id)
    this.announce('won')
    this.story.apply(def.win)
    this.story.touch()
    this.story.settle()
  }

  /** The player fell. */
  lose() {
    if (!this.active || !this.s) return
    if (this.s.fight) this.story.encounters.cancel(this.s.fight, false)
    this.s.state = 'lost'
    this.s.doors = []
    this.announce('lost')
    this.story.apply(this.def.lose)
    this.story.touch()
    this.story.settle()
  }

  view(): RunView | null {
    const { s, story } = this
    if (!s) return null
    const { def } = this
    const roomName = (id: string) => (def.rooms[id]?.name ? story.say(`run.${def.id}.room.${id}`, def.rooms[id].name as string) : '')
    return {
      run: def.id,
      name: story.say(`run.${def.id}.name`, def.name),
      seed: s.seed,
      depth: s.depth,
      length: def.length,
      state: s.state,
      room: s.room === null ? null : { id: s.room, kind: def.rooms[s.room].kind, name: roomName(s.room) },
      doors: s.doors.map((d, index) => ({
        index,
        room: d.room,
        kind: def.rooms[d.room].kind,
        name: roomName(d.room),
        reward:
          d.reward === null
            ? null
            : { id: d.reward, name: story.say(`run.${def.id}.reward.${d.reward}`, def.rewards?.[d.reward]?.name ?? d.reward) },
      })),
    }
  }

  private offer() {
    const s = this.s as RunState
    const { def, story } = this
    const depth = s.depth + 1
    s.state = 'choosing'
    s.room = null
    const fixed = def.fixed?.[depth]
    const rooms: string[] = []
    if (fixed !== undefined) rooms.push(fixed)
    else {
      const pool = Object.keys(def.rooms).filter((id) => {
        const r = def.rooms[id]
        return canTurnUp(def, id, depth) && (r.most === undefined || (s.visits[id] ?? 0) < r.most) && testCondition(r.if, story)
      })
      const wanted = def.doors ?? 2
      while (rooms.length < wanted) {
        const fresh = pool.filter((id) => !rooms.includes(id))
        const pick = this.dice.weighted(fresh.length ? fresh : pool, (id) => def.rooms[id].weight ?? 1)
        if (pick === undefined) break
        rooms.push(pick)
      }
    }
    const taken = new Set<string>()
    s.doors = rooms.map((room) => {
      const own = def.rooms[room].reward
      if (own !== undefined) return { room, reward: own }
      const open = Object.entries(def.rewards ?? {}).filter(
        ([id, r]) => !taken.has(id) && covers(r.depth, depth) && testCondition(r.if, story),
      )
      const pick = this.dice.weighted(open, ([, r]) => r.weight ?? 1)
      if (pick) taken.add(pick[0])
      return { room, reward: pick?.[0] ?? null }
    })
    this.announce('doors')
    story.touch()
    story.settle()
  }

  /** @internal */
  _signal(sig: Signal) {
    if (sig.type === 'won' && this.s?.state === 'inside' && this.s.fight === sig.encounter) this.clear()
  }
  /** @internal Rooms that are only a scene or a talk are over when it is. */
  _settle() {
    const s = this.s
    if (s?.state !== 'inside' || s.fight !== null || s.room === null) return
    const room = this.def.rooms[s.room]
    if ((room.scene === undefined && room.talk === undefined) || this.story.busy) return
    this.clear()
  }

  private announce(change: 'begin' | 'doors' | 'enter' | 'clear' | 'won' | 'lost') {
    this.story.events.emit('story:run', { change, view: this.view() as RunView })
  }

  reset() {
    this.s = null
    this.won.clear()
    for (const k of Object.keys(this.attempts)) delete this.attempts[k]
  }
  save() {
    return { run: this.s, dice: this.dice.save(), won: [...this.won], attempts: { ...this.attempts } }
  }
  load(d: ReturnType<Run['save']>) {
    this.reset()
    for (const w of d.won) this.won.add(w)
    Object.assign(this.attempts, d.attempts)
    this.dice.load(d.dice)
    if (!d.run) return
    const def = this.story.content.find('run', d.run.id) as RunDef | undefined
    if (!def || (d.run.room !== null && !(d.run.room in def.rooms)) || d.run.doors.some((x) => !(x.room in def.rooms))) return
    this.s = structuredClone(d.run)
    // Improvised fights aren't saved, so an unfinished one starts over.
    const spawn = this.s?.state === 'inside' && this.s.room ? def.rooms[this.s.room].spawn : undefined
    if (this.s && spawn && this.s.fight) this.s.fight = this.story.encounters.improvise(spawn, { name: this.s.room as string })
  }
}

declare module '@gf/core' {
  interface GameEvents {
    'story:run': { change: 'begin' | 'doors' | 'enter' | 'clear' | 'won' | 'lost'; view: RunView }
  }
}
