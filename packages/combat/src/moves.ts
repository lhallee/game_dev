import { lerp } from '@gf/core'
import { blockstunOf, stunOf } from './state.ts'
import type { ArcVolume, ThrustVolume, Volume } from './swings.ts'
import { type HitSpec, hitSpec } from './types.ts'

/** Attack timings are whole frames of 1/60 second, the unit designers and players both count in. */
export const FRAME = 1 / 60

export type MoveInput = 'light' | 'heavy'
/** A press, optionally with the stick held toward or away from where the character faces. */
export type Branch = MoveInput | `${MoveInput}:forward` | `${MoveInput}:back`

/** What a character is doing when it asks for an attack. Each one can open with a different move. */
export type Situation =
  | 'ground'
  | 'sprint'
  | 'air'
  | 'slide'
  /** Just after a dash or dodge. */
  | 'dash'
  /** On a wall, or just off one. */
  | 'wall'
  /** The attacker who was just parried is open. */
  | 'riposte'
  /** A staggered enemy is within reach. */
  | 'finisher'

export type CancelInto = 'attack' | 'dodge' | 'jump' | 'slide' | 'guard' | 'cast' | 'move'

/** Permission to cut a move short. */
export interface Cancel {
  into: CancelInto[]
  /** Frames from the start of the move. */
  from: number
  to?: number
  /** Only if the move connected, or only if it missed. */
  on?: 'hit' | 'whiff'
}

/** How the attacker travels during a move. */
export interface Lunge {
  /** Meters covered when nobody is in range. */
  distance: number
  /** Extra meters the lunge may add to reach a target. */
  chase: number
  /** Frames the travel happens in. */
  frames: [from: number, to: number]
}

export interface Charge {
  /** The frame where the pose is held while the button stays down. */
  at: number
  /** The longest hold, in frames. */
  max: number
  /** What each level of charge gives, from the shortest hold to the longest. */
  levels: { after: number; damage: number; poise: number; knockback?: number; reach?: number; move?: string }[]
}

export interface Plunge {
  /** Fall speed in m/s. */
  speed: number
  /** Extra strength per meter fallen, up to `most` times. */
  perMeter: number
  most: number
}

export interface Move {
  id: string
  /** Frames before it can hit, while it can hit, and before the attacker is free again. */
  windup: number
  active: number
  recovery: number
  volumes: Volume[]
  hit: HitSpec
  lunge: Lunge | null
  /** Upward speed given to the attacker when the active frames begin, to follow a launcher. */
  rise: number
  /** Gravity while the move plays in the air. Below 1 it hangs. */
  gravity: number
  /** Active frames last until the attacker lands. */
  plunge: Plunge | null
  charge: Charge | null
  /** Keep existing speed instead of stopping to swing. */
  momentum: number
  /** Degrees per second the attacker can turn during the windup. */
  turn: number
  /** How much the stick still steers, 0..1. */
  control: number
  /** Poise damage it shrugs off from windup to the end of the active frames. */
  armor: number
  /** Frames when nothing can hit the attacker. */
  invulnerable: [from: number, to: number] | null
  cancels: Cancel[]
  /** The first frame a follow-up attack may begin. */
  link: number
  next: Partial<Record<Branch, string>>
  /** Shake the ground where the weapon lands, when it lands. */
  quake: { power: number; radius: number } | null
  /** Clip name for the animator. Without one, it builds a swing from `volumes`. */
  anim: string
  trail: string
  sound: string
  tags: string[]
}

type Defaults = 'cancels' | 'lunge' | 'hit' | 'next' | 'link' | 'charge'

/** What you write for a move. Everything except its timing and shape has a sensible default. */
export interface MoveInit<Id extends string = string> extends Partial<Omit<Move, 'id' | Defaults>> {
  windup: number
  active: number
  recovery: number
  volumes: Volume[]
  hit?: Partial<HitSpec>
  /** A number is shorthand for the distance. */
  lunge?: number | Partial<Lunge>
  link?: number
  next?: Partial<Record<Branch, Id>>
  /** Replaces the default cancels. Use `extraCancels` to add to them. */
  cancels?: Cancel[]
  extraCancels?: Cancel[]
  charge?: Omit<Charge, 'levels'> & { levels: (Omit<Charge['levels'][number], 'move'> & { move?: Id })[] }
}

export interface GuardStyle {
  /** Half-angle covered, in degrees from straight ahead. */
  angle: number
  /** Share of damage that gets through a block. */
  chip: number
  /** Poise damage it takes to break. */
  strength: number
  /** Frames at the start of a guard that parry. */
  parry: number
}

export interface WeaponLook {
  /** What `@gf/procgen` should model, and in which of its styles. */
  type: string
  style?: string
  length: number
  /** How it's carried. */
  grip: 'one-handed' | 'two-handed' | 'dual' | 'none'
}

/** Everything a weapon can do. */
export interface Moveset {
  id: string
  /** The moveset this was made from with `retime`, or its own id. Poses and clips go by this. */
  base: string
  name: string
  /** One line on when to choose it, shown to players and designers. */
  about: string
  weapon: WeaponLook
  moves: Record<string, Move>
  starts: Partial<Record<Situation, Partial<Record<Branch, string>>>>
  guard: GuardStyle
}

export interface MovesetInit<M extends Record<string, MoveInit<string>>> {
  id: string
  name: string
  about: string
  weapon: WeaponLook
  moves: M
  /** Which move each press opens with. `ground` is required; the rest fall back to it or do nothing. */
  starts: { ground: Partial<Record<Branch, keyof M & string>> } & Partial<Record<Situation, Partial<Record<Branch, keyof M & string>>>>
  guard?: Partial<GuardStyle>
}

export const movesets = new Map<string, Moveset>()

/** A move on its own, to share between movesets or build with a function. The moveset that uses it fills in the rest. */
export const defineMove = <const M extends MoveInit<string>>(m: M): M => m

/**
 * Describe a weapon's attacks. Moves refer to each other by key, and the editor
 * completes and checks those names.
 *
 *   defineMoveset({
 *     id: 'cane', name: 'Walking cane', about: 'Quick taps and long sweeps.',
 *     weapon: { type: 'staff', length: 1, grip: 'one-handed' },
 *     moves: {
 *       tap: { windup: 6, active: 3, recovery: 12, volumes: [arc(cuts.downLeft)], next: { light: 'sweep' } },
 *       sweep: { windup: 9, active: 5, recovery: 18, volumes: [arc(cuts.acrossRight)] },
 *     },
 *     starts: { ground: { light: 'tap', heavy: 'sweep' } },
 *   })
 */
export function defineMoveset<const M extends { [K in keyof M]: MoveInit<keyof M & string> }>(init: MovesetInit<M>): Moveset {
  const moves: Record<string, Move> = {}
  for (const [id, m] of Object.entries<MoveInit<string>>(init.moves as Record<string, MoveInit<string>>))
    moves[id] = complete(id, m, init.weapon)
  const set: Moveset = {
    ...init,
    base: init.id,
    moves,
    guard: { angle: 80, chip: 0.12, strength: 100, parry: 10, ...init.guard },
  }
  const problems = checkMoveset(set)
  if (problems.length) throw new Error(`Moveset "${init.id}" has problems:\n  ${problems.join('\n  ')}`)
  movesets.set(set.id, set)
  return set
}

/** The sound a swing makes, by what is swung. Names are from `@gf/audio`'s library. */
function whoosh(m: MoveInit<string>, weapon: WeaponLook, heavy: boolean): string {
  if (m.volumes.some((v) => v.kind === 'shot')) return 'bow/release'
  if (weapon.type === 'unarmed') return 'swing/fist'
  if (weapon.type === 'staff') return 'swing/staff'
  if (weapon.type === 'hammer') return 'swing/blunt'
  if (m.volumes.every((v) => v.kind === 'thrust')) return 'swing/thrust'
  return heavy ? 'swing/heavy' : 'swing/light'
}

function complete(id: string, m: MoveInit<string>, weapon: WeaponLook): Move {
  const { extraCancels = [], cancels, lunge, hit, ...rest } = m
  const end = m.windup + m.active
  const total = end + m.recovery
  const link = m.link ?? Math.round(end + m.recovery * 0.3)
  const l = typeof lunge === 'number' ? { distance: lunge } : lunge
  const weight = hit?.poise ?? 10
  const heavy = weight >= 25
  return {
    rise: 0,
    gravity: 1,
    plunge: null,
    momentum: 0,
    turn: heavy ? 200 : 320,
    control: 0.12,
    armor: 0,
    invulnerable: null,
    next: {},
    quake: null,
    anim: '',
    trail: weapon.type,
    sound: whoosh(m, weapon, heavy),
    tags: [],
    ...rest,
    id,
    link,
    charge: (m.charge as Charge | undefined) ?? null,
    hit: hitSpec({ ...hit, tags: ['melee', ...(hit?.tags ?? [])] }),
    lunge: l
      ? {
          distance: 0,
          chase: 1.4,
          // Travel ends just as the blow lands, so the step carries the swing.
          frames: [Math.max(0, Math.round(m.windup * 0.35)), Math.min(total, m.windup + Math.ceil(m.active * 0.6))],
          ...l,
        }
      : null,
    cancels: cancels ?? [
      // Change your mind early, before the swing is committed.
      { into: ['dodge', 'guard', 'slide'], from: 0, to: Math.max(1, Math.floor(m.windup * (heavy ? 0.35 : 0.6))) },
      // Landing a hit buys freedom sooner.
      { into: ['dodge', 'jump', 'slide', 'cast'], from: end, on: 'hit' },
      { into: ['dodge', 'guard', 'slide'], from: Math.round(end + m.recovery * (heavy ? 0.35 : 0.15)) },
      { into: ['jump', 'cast'], from: link },
      { into: ['move'], from: Math.round(end + m.recovery * 0.65) },
      ...extraCancels,
    ],
  }
}

/** Everything wrong with a moveset, in words. Empty when it's sound. */
export function checkMoveset(set: Moveset): string[] {
  const out: string[] = []
  const known = Object.keys(set.moves)
  const named = (id: string | undefined, where: string) => {
    if (id !== undefined && !set.moves[id]) out.push(`${where} leads to "${id}", which isn't a move. Moves: ${known.join(', ')}`)
  }
  for (const [situation, table] of Object.entries(set.starts))
    for (const [branch, id] of Object.entries(table ?? {})) named(id, `starts.${situation}.${branch}`)
  for (const m of Object.values(set.moves)) {
    for (const [branch, id] of Object.entries(m.next)) named(id, `${m.id}.next.${branch}`)
    for (const l of m.charge?.levels ?? []) named(l.move, `${m.id}.charge`)
    for (const k of ['windup', 'active', 'recovery'] as const)
      if (!Number.isInteger(m[k]) || m[k] < 1) out.push(`${m.id}.${k} is ${m[k]}; use a whole number of frames, 1 or more`)
    const total = m.windup + m.active + m.recovery
    if (m.link < m.windup + m.active) out.push(`${m.id}.link is ${m.link}, before the move has finished hitting at ${m.windup + m.active}`)
    if (m.link > total) out.push(`${m.id}.link is ${m.link}, after the move ends at ${total}`)
    if (m.volumes.length === 0) out.push(`${m.id} has no volumes, so it can never hit anything`)
    for (const v of m.volumes) {
      if (v.frames && (v.frames[0] < 0 || v.frames[1] > m.active || v.frames[0] >= v.frames[1]))
        out.push(`${m.id} has a volume on active frames ${v.frames.join(' to ')}, outside 0 to ${m.active}`)
    }
    if (m.charge && (m.charge.at < 1 || m.charge.at > m.windup)) out.push(`${m.id}.charge.at must be within the windup (1 to ${m.windup})`)
    if (m.lunge && (m.lunge.frames[0] >= m.lunge.frames[1] || m.lunge.frames[1] > total))
      out.push(`${m.id}.lunge.frames are out of order or past the end`)
  }
  // A move nobody can reach is a typo or a leftover.
  const seen = new Set<string>()
  const visit = (id: string | undefined) => {
    if (!id || seen.has(id) || !set.moves[id]) return
    seen.add(id)
    for (const n of Object.values(set.moves[id].next)) visit(n)
    for (const l of set.moves[id].charge?.levels ?? []) visit(l.move)
  }
  for (const table of Object.values(set.starts)) for (const id of Object.values(table ?? {})) visit(id)
  for (const id of known) if (!seen.has(id)) out.push(`${id} can't be reached from any start or combo`)
  return out
}

export const movesetById = (id: string): Moveset => {
  const m = movesets.get(id)
  if (!m) throw new Error(`No moveset named "${id}". Known: ${[...movesets.keys()].join(', ') || 'none yet'}`)
  return m
}

export interface FrameData {
  move: string
  windup: number
  active: number
  recovery: number
  total: number
  /** First frame a follow-up can start. */
  link: number
  damage: number
  poise: number
  /** Farthest distance it reaches from a standstill, including the lunge and chase. */
  range: number
  /** Frames the attacker can act before (+) or after (-) someone it hit, and someone who blocked it. */
  onHit: number
  onBlock: number
}

/** A move's numbers, for tables, AI, and tests. */
export function framesOf(m: Move): FrameData {
  const total = m.windup + m.active + m.recovery
  let damage = 0
  let poise = 0
  let heaviest = 0
  for (const v of m.volumes) {
    const n = v.kind === 'shot' ? v.count : 1
    const each = v.hit?.poise ?? m.hit.poise
    damage += (v.hit?.damage ?? m.hit.damage) * n
    poise += each * n
    heaviest = Math.max(heaviest, each)
  }
  // Measured from the middle of the last swing.
  const landed = m.windup + Math.max(...m.volumes.map((v) => ((v.frames?.[0] ?? 0) + (v.frames?.[1] ?? m.active)) / 2))
  const lead = (stun: number) => Math.round(stun / FRAME - (m.link - landed))
  return {
    move: m.id,
    windup: m.windup,
    active: m.active,
    recovery: m.recovery,
    total,
    link: m.link,
    damage,
    poise,
    range: rangeOf(m).max,
    onHit: lead(stunOf(heaviest)),
    onBlock: lead(blockstunOf(heaviest)),
  }
}

/** How close and how far a target can be for a move to make sense. AI picks attacks with this. */
export function rangeOf(m: Move): { min: number; max: number } {
  let reach = 0
  for (const v of m.volumes) {
    if (v.kind === 'arc' || v.kind === 'thrust') reach = Math.max(reach, v.reach + v.forward)
    else if (v.kind === 'burst') reach = Math.max(reach, v.radius + v.forward)
    else reach = Math.max(reach, 30)
  }
  const lunge = m.lunge && m.lunge.distance >= 0 ? m.lunge.distance + m.lunge.chase : 0
  return { min: 0, max: reach + Math.max(0, lunge) }
}

/** How quickly speed from before the attack fades during it, per second. */
export const brakes = (m: Move) => lerp(16, 1.2, m.momentum)

/** The part of a move that swings, for trails and generated animation. */
export const bladesOf = (m: Move): (ArcVolume | ThrustVolume)[] => m.volumes.filter((v) => v.kind === 'arc' || v.kind === 'thrust')

/**
 * The same moves at a different tempo. Enemies borrow the player's movesets with
 * longer windups, so their attacks can be read and answered.
 */
export function retime(
  set: Moveset,
  id: string,
  o: { name?: string; windup?: number; recovery?: number; damage?: number; poise?: number; armor?: number },
): Moveset {
  const { windup = 1, recovery = 1, damage = 1, poise = 1, armor } = o
  const moves: Record<string, Move> = {}
  for (const m of Object.values(set.moves)) {
    const w = Math.max(1, Math.round(m.windup * windup))
    const rec = Math.max(1, Math.round(m.recovery * recovery))
    // Everything timed from the start moves with the phase it belongs to.
    const at = (f: number) => {
      if (f <= m.windup) return Math.round((f / m.windup) * w)
      const end = m.windup + m.active
      return f <= end ? w + (f - m.windup) : w + m.active + Math.round(((f - end) / m.recovery) * rec)
    }
    moves[m.id] = {
      ...m,
      windup: w,
      recovery: rec,
      link: at(m.link),
      cancels: m.cancels.map((c) => ({ ...c, from: at(c.from), to: c.to === undefined ? undefined : at(c.to) })),
      lunge: m.lunge && { ...m.lunge, frames: [at(m.lunge.frames[0]), at(m.lunge.frames[1])] },
      charge: m.charge && { ...m.charge, at: Math.max(1, at(m.charge.at)) },
      invulnerable: m.invulnerable && [at(m.invulnerable[0]), at(m.invulnerable[1])],
      armor: armor ?? m.armor,
      hit: { ...m.hit, damage: m.hit.damage * damage, poise: m.hit.poise * poise },
      volumes: m.volumes.map((v) => {
        if (!v.hit) return v
        const h = { ...v.hit }
        if (h.damage !== undefined) h.damage *= damage
        if (h.poise !== undefined) h.poise *= poise
        return { ...v, hit: h }
      }),
    }
  }
  const out = { ...set, id, name: o.name ?? set.name, moves }
  movesets.set(id, out)
  return out
}
