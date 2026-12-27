import { defineComponent, type Entity, lerp, saturate, tune } from '@gf/core'
import type { MotorData, MoveMode } from '@gf/movement'
import { Vector3 } from 'three'
import type { Move, MoveInput, Moveset } from './moves.ts'
import type { HitBody, Stance } from './swings.ts'
import type { AttackPhase } from './types.ts'

/** The rules of a fight. Times are in seconds, angles in degrees. */
export const rules = tune('combat.rules', {
  /** Damage multiplier for blows from behind or on a staggered target. */
  critical: 1.5,
  /** How far from straight behind still counts as behind. */
  backAngle: 55,
  staggerTime: 1.7,
  guardBreakTime: 1.9,
  /** Poise damage a parry deals back. Attackers with less than this stagger at once; bosses take several. */
  parryPoise: 100,
  parryStagger: 1.8,
  /** How long a parry leaves the attacker reeling when its poise holds. */
  parryRecoil: 0.55,
  riposteTime: 1.4,
  /** Raising the guard again within this time halves the parry window, so mashing it doesn't work. */
  guardSpam: 0.4,
  guardSpeed: 0.5,
  /**
   * A dodge this fresh turns an avoided blow into a perfect dodge. For just as
   * long, a blow that lands where the dodge began counts too, so a fast dodge
   * that is well clear in time still earns its reward.
   */
  perfectDodge: 0.17,
  counterTime: 1.3,
  counterDamage: 1.6,
  /** Seconds without being hit before poise comes back, and the share regained per second. */
  poiseDelay: 3,
  poiseRefill: 0.6,
  guardDelay: 0.8,
  guardRefill: 0.45,
  /** A blow interrupts its target if it deals at least this share of the target's full poise. */
  flinchShare: 0.2,
  stunLight: 0.3,
  stunHeavy: 0.58,
  /** Ground knockback at or above this speed throws the target through the air instead. */
  throwSpeed: 9,
  /** Upward speed that keeps an airborne target up, and the share of it left after each further hit. */
  juggleLift: 5.2,
  juggleFade: 0.9,
  /** Gravity on a body being juggled, as a share of normal. */
  juggleGravity: 0.62,
  /** After this many hits in the air, a target drops and can't be lifted again until it lands. */
  juggleMax: 10,
  downTime: 0.65,
  /** Dodge or jump after this long on the ground to spring up early. */
  techAfter: 0.12,
  riseTime: 0.45,
  /** Protection that starts as a character begins to get up. */
  riseSafety: 0.7,
  /** The longest a player can be kept from acting before they break free. */
  helplessMax: 1.35,
  /**
   * Everyone else powers through after this long, or once a stagger is over:
   * for a while blows still hurt, but no longer interrupt. It keeps anything
   * that outlives one combo from being mashed to death.
   */
  resolveAfter: 1.5,
  resolveTime: 2.2,
  /** A body thrown into something hits it if it loses at least this much speed, in m/s. */
  splatSpeed: 5,
  /** Damage per m/s when a thrown body meets a wall or another body. */
  wallDamage: 1.1,
  bodyDamage: 0.9,
  /** Thrown bodies are hurt by landings faster than this, by `fallDamage` per m/s above it. */
  fallFrom: 13,
  fallDamage: 2,
  /** How well archers other than the player allow for a moving target. Below 1, running sideways at long range is safe. */
  enemyLead: 0.85,
  /** Memory of the last attack, so a chain survives a dodge or a short pause. */
  comboMemory: 0.5,
  /** Seconds a press waits for its moment. */
  buffer: 0.3,
  /** Gravity during attacks in the air, before each move's own multiplier. */
  airGravity: 20,
  /** Upward nudge from an attack in the air, and how much of that and the hang time each attack in the same jump loses. */
  airHop: 2.6,
  airFatigue: 0.16,
})

/** Seconds a blow of this weight interrupts someone. */
export const stunOf = (poise: number) => lerp(rules.stunLight, rules.stunHeavy, saturate((poise - 8) / 30))
/** Seconds it holds someone who blocked it. */
export const blockstunOf = (poise: number) => lerp(0.08, 0.26, saturate(poise / 50))

export interface AttackRun {
  move: Move
  moveset: Moveset
  /** The button that started it, which charging watches. */
  input: MoveInput | null
  /** Frames played so far. Fractional when the attacker's tempo isn't 1. */
  frame: number
  phase: AttackPhase
  /** Set once the attack has had its turn this step, so it advances exactly one step at a time. */
  live: boolean
  /** The frame is held: charging, or falling in a plunge. */
  paused: boolean
  target: Entity | null
  /** Heading asked for with the stick when the attack began. */
  aim: number | null
  /** What each part of the move has already touched. Nothing is hit twice by one swing. */
  struck: Set<Entity>[]
  /** Loose objects already struck, whether the weapon has rung off a wall, and which shots are away. */
  props: Set<Entity>
  clanged: boolean
  fired: Set<number>
  /** The ground has been shaken. */
  quaked: boolean
  connected: 'none' | 'hit' | 'blocked' | 'parried'
  /** Frames held so far, and the charge level reached. -1 is uncharged. */
  charging: boolean
  charged: number
  level: number
  /** Which way the lunge goes. */
  heading: number
  /** Meters the lunge covers in all, how many it has covered, and how many more than usual it may add to reach its target. */
  distance: number
  went: number
  chase: number
  /** Level speed left over from before the attack. */
  carry: Vector3
  /** Upward speed while in the air, and the share of normal gravity pulling on it. */
  lift: number
  gravity: number
  air: boolean
  /** It began in the air, so landing during its recovery ends it. */
  fromAir: boolean
  /** How far above the landing the plunge began. */
  fellFrom: number
  landed: boolean
  /** Poise damage it can still shrug off. */
  armor: number
  /** Position and facing at the end of the last step. */
  last: Stance
  /** Multiplies damage and poise, as after a perfect dodge. */
  power: number
  drive: MotorData['drive']
  /** Position in the chain, starting at 0. */
  step: number
}

/** Anyone who can attack. */
export interface FighterData {
  /** Movesets carried, by id. */
  weapons: string[]
  /** Which one is in hand. */
  weapon: number
  /** Attack speed. 1.2 plays moves 20% faster. */
  tempo: number
  attack: AttackRun | null
  lockOn: Entity | null
  /** A press waiting for its moment. */
  queued: { input: MoveInput; left: number } | null
  /** Buttons held right now, for charging. */
  holding: Record<MoveInput, boolean>
  /** The last attack, remembered briefly so its chain can continue. `step` counts attacks in the chain. */
  chain: { move: Move; moveset: Moveset; left: number; step: number; air: boolean } | null
  /** Attacks used since leaving the ground. Ones that connect count half. */
  airMoves: number
  /** Whoever was just dodged at the last moment, and how long there is left to counter. */
  counter: { target: Entity; left: number } | null
  /** Someone just parried, who is open to a riposte. */
  riposte: { target: Entity; left: number } | null
  /** Movement asked for while committed, and how long each request stays valid. */
  waiting: { dodge: number; jump: number; slide: number }
  slideHeld: boolean
  sinceDash: number
  sinceWall: number
  /** Weapon to change to at the next chance. */
  switchTo: number | null
}

export const Fighter = defineComponent<FighterData>('Fighter', () => ({
  weapons: ['unarmed'],
  weapon: 0,
  tempo: 1,
  attack: null,
  lockOn: null,
  queued: null,
  holding: { light: false, heavy: false },
  chain: null,
  airMoves: 0,
  counter: null,
  riposte: null,
  waiting: { dodge: 0, jump: 0, slide: 0 },
  slideHeld: false,
  sinceDash: 99,
  sinceWall: 99,
  switchTo: null,
}))

export type ReactionKind =
  | 'none'
  | 'flinch'
  /** Balance broken: helpless and open to a finisher. */
  | 'stagger'
  /** Knocked into the air. */
  | 'airborne'
  | 'down'
  | 'rising'

/** How a body is answering the blows it took. Added to every combatant automatically. */
export interface ReactionData {
  kind: ReactionKind
  time: number
  /** Which way the last blow was going. */
  direction: Vector3
  /** Fixed steps left held still by hit stop, and whether this step is one of them. */
  frozen: number
  still: boolean
  /** The motor's mode, put aside while it is held still. */
  held: { mode: MoveMode; time: number } | null
  /** Ground knockback in progress. */
  push: { velocity: Vector3; left: number; length: number; drive: MotorData['drive'] } | null
  /** Coming to a stop while stunned. */
  skid: MotorData['drive']
  /** Seconds stuck behind a guard after blocking. */
  blockstun: number
  /** Seconds of protection after getting up. */
  safe: number
  /** Hits taken since leaving the ground. */
  juggle: number
  /** Flying because of a blow: hurts whatever it runs into. */
  thrown: { by: Entity | null; struck: Set<Entity> } | null
  sinceHit: number
  sinceDodge: number
  /** This dodge already earned its counter. */
  perfect: boolean
  /** Where the body stood when the dodge began, for as long as a blow landing there would make it perfect. */
  image: { body: HitBody; left: number } | null
  /** Seconds since the guard came down. */
  sinceGuard: number
  parryWindow: number
  /** Seconds without control of the body. */
  helpless: number
  /** Seconds left of not being interrupted by blows. */
  resolve: number
  /** Velocity going into the last movement step, to notice collisions. */
  before: Vector3
  wasGrounded: boolean
}

export const Reaction = defineComponent<ReactionData>('Reaction', () => ({
  kind: 'none',
  time: 0,
  direction: new Vector3(0, 0, 1),
  frozen: 0,
  still: false,
  held: null,
  push: null,
  skid: null,
  blockstun: 0,
  safe: 0,
  juggle: 0,
  thrown: null,
  sinceHit: 99,
  sinceDodge: 99,
  perfect: false,
  image: null,
  sinceGuard: 99,
  parryWindow: 0,
  helpless: 0,
  resolve: 0,
  before: new Vector3(),
  wasGrounded: true,
}))
