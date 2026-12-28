import type { HitSpec } from '@gf/combat'
import type { Mind } from '../brain/mind.ts'
import type { Script } from '../brain/script.ts'
import type { Answer, Area } from '../types.ts'

/** Where a strike lands: on the attacker, on its target, in the middle of the arena, or at an offset from the middle. */
export type Spot = 'self' | 'target' | 'arena' | readonly [x: number, z: number]

/**
 * A warned attack on an area: the ground lights up, then it lands. Every
 * number the player has to read is here.
 */
export interface StrikeDef {
  area: Area
  /** Seconds of warning. */
  windup: number
  hit: Partial<HitSpec>
  /** What the player should do about it. Also sets which defenses work, unless `hit` says otherwise. Default 'move'. */
  answer?: Answer
  /** Default 'self'. */
  on?: Spot
  /** Meters ahead of the attacker, for `on: 'self'`. */
  ahead?: number
  /** Degrees added to the way it points. */
  turn?: number
  /** How far to lead a moving target: 0 aims at where it is, 1 at where it will be. */
  lead?: number
  /** Stop following this many seconds before landing. From then on the drawn area is final. Default 0.3. */
  lock?: number
  /** Danger reaches this high above the ground. Default 2.6, or 0.5 when the answer is to jump. */
  height?: number
  /** Seconds it stays dangerous. Default: one instant. */
  active?: number
  /** Hits again every this many seconds while active. Default: once per target. */
  again?: number
  /** While active: meters per second it grows, moves forward, or degrees per second it turns. */
  grow?: number
  travel?: number
  spin?: number
  /** Force on the surroundings, in m/s. See `Impact.power`. */
  quake?: number
  /** Hint for effects, and a sound for when it lands. */
  look?: string
  sound?: string
  /** Play the warning sound for its answer. By default, only bosses do. */
  cue?: boolean
  /** Carries on even if the attacker is stopped. For things already thrown or conjured. */
  detached?: boolean
  /** The danger is the attacker's own body, this wide from its middle. The area only shows where it will go. */
  body?: number
}

export interface ShotDef {
  hit: Partial<HitSpec>
  /** Seconds of visible drawing back or gathering. */
  windup: number
  /** Meters per second. */
  speed: number
  count?: number
  /** Seconds between shots, or 0 for all at once. */
  every?: number
  /** Degrees between the outermost shots. */
  spread?: number
  radius?: number
  /** Meters per second squared. Arrows drop, bolts of light don't. */
  gravity?: number
  /** Degrees per second it can turn toward its target. */
  homing?: number
  seconds?: number
  look?: string
  /** Seconds it stays stuck in whatever it hits. Default 8 for arrows, knives, and javelins, and 0 for the rest. */
  stick?: number
  /** Played as each one is let go. */
  sound?: string
  /** Radius of a burst where it lands. */
  burst?: number
  /** Where it leaves the body, above the feet. */
  from?: number
}

/** One step of an attack. A function is a custom script. */
export type Step =
  | { do: 'move'; move: string }
  | { do: 'cast'; spell: string; hold: number; on: Spot | 'direction' }
  | ({ do: 'strike'; anim: string; recover: number; wait: boolean } & StrikeDef)
  | { do: 'barrage'; anim: string; strike: StrikeDef; count: number; every: number; pattern: Pattern; radius: number; recover: number }
  | ({ do: 'shoot'; anim: string; recover: number } & ShotDef)
  | { do: 'leap'; height: number; seconds: number; max: number; short: number; strike: StrikeDef | null; recover: number; anim: string }
  | {
      do: 'rush'
      windup: number
      speed: number
      distance: number
      width: number
      hit: Partial<HitSpec>
      answer: Answer
      /** Degrees per second it can still correct its course. */
      turn: number
      /** Seconds it's dazed after running into a wall. */
      crash: number
      recover: number
      anim: string
    }
  | { do: 'hop'; direction: 'back' | 'left' | 'right' | 'side' | 'forward'; distance: number; seconds: number }
  | { do: 'blink'; to: 'behind' | 'away' | 'side' | 'center'; distance: number; seconds: number }
  | { do: 'summon'; kinds: string[]; windup: number; radius: number; most: number; anim: string }
  | {
      do: 'grab'
      reach: number
      windup: number
      hold: number
      hit: Partial<HitSpec>
      squeeze: Partial<HitSpec>
      throw: number
      anim: string
      recover: number
    }
  | { do: 'wait'; seconds: number }
  | { do: 'face'; seconds: number }
  | { do: 'pose'; anim: string; seconds: number }
  | { do: 'say'; line: string }
  | ((me: Mind) => Script)

/** How a barrage spreads its strikes. */
export type Pattern =
  /** On the target, again and again. */
  | 'chase'
  /** Scattered around the target, the first one right on it. */
  | 'scatter'
  /** Around the attacker in a circle. */
  | 'ring'
  /** Outward from the attacker toward the target. */
  | 'march'
  /** All over the arena. */
  | 'arena'

const strikeStep = { anim: 'strike', recover: 0.6, wait: true }

/**
 * Builds the steps of an attack:
 *
 *   steps: [
 *     step.leap({ seconds: 0.8, strike: { area: area.circle(3), windup: 0.8, hit: { damage: 24 } } }),
 *     step.strike({ area: area.ring(0, 1), grow: 12, active: 1, windup: 0.2, answer: 'jump', hit: { damage: 14 } }),
 *   ]
 */
export const step = {
  /** An attack from the character's moveset. */
  move: (move: string): Step => ({ do: 'move', move }),
  cast: (spell: string, o: { hold?: number; on?: Spot | 'direction' } = {}): Step => ({ do: 'cast', spell, hold: 0, on: 'target', ...o }),
  strike: (o: StrikeDef & { anim?: string; recover?: number; wait?: boolean }): Step => ({ do: 'strike', ...strikeStep, ...o }),
  barrage: (o: {
    strike: StrikeDef
    count: number
    every: number
    pattern?: Pattern
    /** How far they spread. */
    radius?: number
    recover?: number
    anim?: string
  }): Step => ({ do: 'barrage', pattern: 'chase', radius: 6, recover: 0.6, anim: 'cast', ...o }),
  shoot: (o: ShotDef & { recover?: number; anim?: string }): Step => ({ do: 'shoot', recover: 0.5, anim: 'shoot', ...o }),
  /** Jump at the target. `short` lands that many meters before it. */
  leap: (
    o: { seconds?: number; height?: number; max?: number; short?: number; strike?: StrikeDef; recover?: number; anim?: string } = {},
  ): Step => ({
    do: 'leap',
    seconds: 0.75,
    height: 2.5,
    max: 12,
    short: 0.6,
    recover: 0.6,
    anim: 'leap',
    ...o,
    strike: o.strike ?? null,
  }),
  /** Run straight at the target and through it. */
  rush: (o: {
    windup: number
    speed: number
    distance: number
    hit: Partial<HitSpec>
    width?: number
    answer?: Answer
    turn?: number
    crash?: number
    recover?: number
    anim?: string
  }): Step => ({ do: 'rush', width: 1.4, answer: 'move', turn: 25, crash: 1.6, recover: 0.7, anim: 'charge', ...o }),
  hop: (direction: 'back' | 'left' | 'right' | 'side' | 'forward', distance = 3, seconds = 0.3): Step => ({
    do: 'hop',
    direction,
    distance,
    seconds,
  }),
  /** Vanish and appear elsewhere. */
  blink: (to: 'behind' | 'away' | 'side' | 'center', o: { distance?: number; seconds?: number } = {}): Step => ({
    do: 'blink',
    to,
    distance: 3,
    seconds: 0.35,
    ...o,
  }),
  summon: (kinds: string[], o: { windup?: number; radius?: number; most?: number; anim?: string } = {}): Step => ({
    do: 'summon',
    kinds,
    windup: 1,
    radius: 3,
    most: 6,
    anim: 'summon',
    ...o,
  }),
  /** Seize the target, hold it while hurting it, and throw it. Staggering the grabber frees the victim. */
  grab: (o: {
    reach: number
    windup: number
    hold?: number
    hit?: Partial<HitSpec>
    squeeze?: Partial<HitSpec>
    throw?: number
    anim?: string
    recover?: number
  }): Step => ({
    do: 'grab',
    hold: 1.2,
    hit: { damage: 6 },
    squeeze: { damage: 14 },
    throw: 9,
    anim: 'grab',
    recover: 0.9,
    ...o,
  }),
  wait: (seconds: number): Step => ({ do: 'wait', seconds }),
  /** Turn to the target for a moment. */
  face: (seconds = 0.3): Step => ({ do: 'face', seconds }),
  pose: (anim: string, seconds: number): Step => ({ do: 'pose', anim, seconds }),
  say: (line: string): Step => ({ do: 'say', line }),
}

export interface AttackDef {
  id: string
  /** Distance to the target when it makes sense, in meters between their edges. */
  range: readonly [min: number, max: number]
  /** How far off its front the target may be, in degrees to either side. Default 70. */
  arc?: number
  /** How often it's picked compared with others. Default 1. */
  weight?: number
  /** Seconds before it can be used again. A pair picks a time between the two. */
  cooldown?: number | readonly [min: number, max: number]
  when?: (me: Mind) => boolean
  /** Set to false for attacks that never wait their turn, such as a distant howl or an exploding body. */
  turn?: boolean
  /** Needs a clear line to the target. Default: true when the range reaches past 6 meters. */
  sight?: boolean
  steps: readonly Step[]
  /** Attacks that may follow without a pause. `chance` is 0..1, `on` limits it to when this one hit or missed. */
  next?: readonly { attack: string; chance?: number; on?: 'hit' | 'miss' }[]
  /** Seconds it's left open afterward. This is when the player gets to hit back. */
  rest?: number
  /** Poise damage it shrugs off before a blow can interrupt it. Default 0. */
  armor?: number
  /** Only ever used once. */
  once?: boolean
  /** Only used as a follow-up or by a script, never picked. */
  hidden?: boolean
}

export const defineAttack = (a: AttackDef): AttackDef => a

/** Every strike in an attack, for tools and checks. */
export function strikesOf(a: AttackDef): StrikeDef[] {
  const out: StrikeDef[] = []
  for (const s of a.steps) {
    if (typeof s === 'function') continue
    if (s.do === 'strike') out.push(s)
    else if (s.do === 'barrage') out.push(s.strike)
    else if (s.do === 'leap' && s.strike) out.push(s.strike)
  }
  return out
}

/** Problems that would make an attack unfair or broken, in words. */
export function checkAttack(a: AttackDef, known: (id: string) => boolean = () => true): string[] {
  const out: string[] = []
  const say = (text: string) => out.push(`Attack "${a.id}": ${text}`)
  if (!(a.range[0] < a.range[1])) say(`its range runs from ${a.range[0]} to ${a.range[1]}, so nothing is ever in range`)
  if (a.steps.length === 0) say('it has no steps, so it does nothing')
  for (const s of strikesOf(a)) {
    if (s.windup < 0.15)
      say(`a strike lands after ${s.windup} s, faster than anyone can react. Give it at least 0.15 s, or 0.35 s if it opens the attack`)
    if ((s.lock ?? 0.3) > s.windup) say('a strike locks before it appears, so it never aims. Make `lock` shorter than `windup`')
    if (s.grow && !s.active) say('a strike grows but is only dangerous for an instant. Set `active`')
  }
  for (const s of a.steps) {
    if (typeof s === 'function') continue
    if ((s.do === 'rush' || s.do === 'grab') && s.windup < 0.35)
      say(`a ${s.do} starts after ${s.windup} s. Give it at least 0.35 s of warning`)
    if (s.do === 'shoot' && s.windup < 0.25) say(`a shot leaves after ${s.windup} s. Give it at least 0.25 s of warning`)
  }
  for (const t of a.next ?? []) if (!known(t.attack)) say(`it continues with "${t.attack}", which isn't one of this character's attacks`)
  return out
}
