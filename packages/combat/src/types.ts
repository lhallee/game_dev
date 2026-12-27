import { defineComponent, type Element, type Entity } from '@gf/core'
import type { Vector3 } from 'three'

/**
 * Everything a blow does to a character. Swords, spells, falls, traps, and
 * boss attacks all describe themselves this way and go through `strike`.
 */
export interface HitSpec {
  damage: number
  element: Element
  /** How much it breaks the target's balance. At zero poise the target staggers. */
  poise: number
  /** Push away from the attacker, in m/s. */
  knockback: number
  /** Throw upward, in m/s. Above 4 sends the target airborne. */
  launch: number
  /** Freeze frames, in seconds. Light hits 0.05, heavy hits 0.12. */
  hitStop: number
  /** Camera shake, 0..1. */
  shake: number
  /** Which defenses work against it. */
  blockable: boolean
  parryable: boolean
  dodgeable: boolean
  /** Status effects to build up on the target, by name. */
  status: { name: string; amount: number }[]
  /** Free-form labels for resistances, skills, and quests: 'melee', 'finisher', 'holy'... */
  tags: string[]
}

export const hitSpec = (o: Partial<HitSpec> = {}): HitSpec => ({
  damage: 10,
  element: 'physical',
  poise: 10,
  knockback: 3,
  launch: 0,
  hitStop: 0.05,
  shake: 0.15,
  blockable: true,
  parryable: true,
  dodgeable: true,
  status: [],
  tags: [],
  ...o,
})

export type HitResult =
  | 'hit'
  | 'blocked'
  /** A guard raised at the last moment. Turns the attack back on the attacker. */
  | 'parried'
  /** Avoided with a well-timed dodge. */
  | 'dodged'
  | 'immune'
  | 'killed'

/** Anything that can be hurt. */
export interface CombatantData {
  /** Characters on the same team don't hurt each other. Use `combat.relations` for anything subtler. */
  team: string
  hp: number
  maxHp: number
  /** Balance. It refills after a few seconds without being hit. */
  poise: number
  maxPoise: number
  /** Radius and height of the body for hits, in meters. */
  radius: number
  height: number
  guarding: boolean
  /** Seconds since the guard went up. Below the parry window, a block becomes a parry. */
  guardTime: number
  /** What is left of the guard before it breaks, 0..1. */
  guardStrength: number
  /** Seconds left staggered: can't act, takes extra damage. */
  staggered: number
  /** Seconds left in hit reaction. */
  hitstun: number
  /** Damage multiplier per element. 0 is immune, 2 is weak to it, negative heals. */
  affinity: Partial<Record<Element, number>>
  /** Active status effects and their buildup or time left. */
  status: Map<string, { amount: number; active: number }>
  /** Can't be hurt or targeted, for example in dialogue. */
  protected: boolean
  dead: boolean
  lastAttacker: Entity | null
}

export const Combatant = defineComponent<CombatantData>('Combatant', () => ({
  team: 'neutral',
  hp: 100,
  maxHp: 100,
  poise: 40,
  maxPoise: 40,
  radius: 0.45,
  height: 1.75,
  guarding: false,
  guardTime: 0,
  guardStrength: 1,
  staggered: 0,
  hitstun: 0,
  affinity: {},
  status: new Map(),
  protected: false,
  dead: false,
  lastAttacker: null,
}))

export interface HitEvent {
  target: Entity
  attacker: Entity | null
  spec: HitSpec
  result: HitResult
  /** Damage dealt after every modifier. */
  damage: number
  /** Where it landed and which way the blow was going. */
  at: Vector3
  direction: Vector3
  critical: boolean
}

export type AttackPhase = 'windup' | 'active' | 'recovery'

/** An attack started. Animation plays `anim`, stretched so each phase lasts exactly as long as the rules say. */
export interface AttackEvent {
  entity: Entity
  move: string
  anim: string
  /** Seconds for each phase. */
  timing: Record<AttackPhase, number>
  target: Entity | null
}

/** Where a blow comes from. */
export interface Strike {
  attacker: Entity | null
  /** Point of contact. */
  at: Vector3
  /** Which way the blow travels. */
  direction: Vector3
}

/** A hit on its way in. Modifiers may change it before it lands. */
export interface PendingHit {
  target: Entity
  strike: Strike
  spec: HitSpec
  /** Starts as `spec.damage`. */
  damage: number
  poise: number
  critical: boolean
}

export interface CombatService {
  /** Do these two want to hurt each other? */
  hostile(a: Entity, b: Entity): boolean
  /** Land a blow. This is the only way anything loses health. Returns null if there was nothing to hit. */
  strike(target: Entity, spec: HitSpec, from: Strike): HitEvent | null
  /**
   * Hit every enemy of the attacker within a sphere, each at most once.
   * `falloff` 1 fades damage to nothing at the rim, 0 hits everyone equally.
   */
  strikeArea(at: Vector3, radius: number, spec: HitSpec, o: { attacker: Entity | null; falloff?: number; direction?: Vector3 }): HitEvent[]
  /** Combatants near a point, nearest first. */
  near(at: Vector3, radius: number, accept?: (e: Entity) => boolean): Entity[]
  /** Begin an attack from the character's moveset. Returns false if it can't right now. */
  attack(e: Entity, move: string, target?: Entity | null): boolean
  /** Free to start something new: not staggered, dead, or committed to an attack. */
  canAct(e: Entity): boolean
  /** Raise or lower a guard. */
  guard(e: Entity, up: boolean): void
  heal(e: Entity, amount: number, source?: Entity | null): void
  addStatus(e: Entity, status: string, amount: number, source?: Entity | null): void
  /** Called in order for every hit before it lands. `@gf/rpg` adds stats and equipment here. */
  readonly modifiers: ((hit: PendingHit) => void)[]
}

declare module '@gf/core' {
  interface ServiceMap {
    combat: CombatService
  }
}

declare module '@gf/core' {
  interface GameEvents {
    'combat:hit': HitEvent
    'combat:death': { entity: Entity; killer: Entity | null; spec: HitSpec }
    'combat:stagger': { entity: Entity; attacker: Entity | null }
    'combat:attack': AttackEvent
    'combat:phase': { entity: Entity; move: string; phase: AttackPhase }
    'combat:attackEnd': { entity: Entity; move: string; cancelled: boolean }
    'combat:guard': { entity: Entity; up: boolean }
    'combat:status': { entity: Entity; status: string; active: boolean }
    'combat:lockOn': { entity: Entity; target: Entity | null }
  }
}
