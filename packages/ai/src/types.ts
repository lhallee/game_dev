import type { Element, Entity } from '@gf/core'
import type { Vector3 } from 'three'

/**
 * How hard the AI plays, as multipliers. 1 is normal. Difficulty settings
 * write these; the AI reads them at the moment of use, so they can change live.
 */
export interface Difficulty {
  /** Time enemies need to react. Higher is slower and kinder. */
  reaction: number
  /** How eagerly they attack: shorter pauses between attacks. */
  aggression: number
  /** How well ranged attackers lead a moving target. */
  accuracy: number
  /** Multiplies how many may attack one target at once. At 1, that is two up close and one from range. */
  attackers: number
  /** How far they see and hear. */
  senses: number
  /** How often they block, parry, dodge, and punish mistakes. */
  skill: number
}

export type NoiseKind = 'step' | 'land' | 'fight' | 'magic' | 'impact' | 'voice' | 'alarm' | 'thing'

/** A sound that characters can hear and react to. Separate from audio, which is for the player. */
export interface Noise {
  at: Vector3
  /** Distance at which a listener with ordinary hearing would just notice it, in meters. */
  loudness: number
  kind: NoiseKind
  source: Entity | null
}

/**
 * How a character feels about its surroundings.
 *
 *   calm → suspicious → alert → searching → calm
 */
export type Mood = 'calm' | 'suspicious' | 'alert' | 'searching'

/** What a warning asks of the player. Each answer has its own color, sound, and icon everywhere in the game. */
export type Answer =
  /** Get out of the marked area. */
  | 'move'
  /** Too fast or too wide to outrun: dodge through it. */
  | 'dodge'
  /** Can be parried or blocked. */
  | 'parry'
  /** Low to the ground: jump over it. */
  | 'jump'
  /** Stop it before it finishes. */
  | 'interrupt'
  /** Only cover or a ward helps. */
  | 'cover'

/** The shape of an area on the ground. Angles are in degrees, lengths in meters. Yaw 0 faces -Z. */
export type Area =
  | { kind: 'circle'; radius: number }
  | { kind: 'ring'; inner: number; outer: number }
  | { kind: 'cone'; radius: number; angle: number; inner: number }
  /** Starts at the position and runs forward. */
  | { kind: 'line'; length: number; width: number }
  /** Lines running out from the middle, evenly spaced. */
  | { kind: 'star'; length: number; width: number; arms: number }
  /** Everywhere inside `radius` except the safe circles. Their centers are offsets from the position, before turning. */
  | { kind: 'except'; radius: number; safe: readonly { x: number; z: number; radius: number }[] }

/** A warning that something is about to land, and then the danger itself. */
export interface Telegraph {
  id: number
  source: Entity
  /** Which attack it belongs to. */
  attack: string
  area: Area
  at: Vector3
  yaw: number
  /** How far above the ground the danger reaches. A low one can be jumped. */
  height: number
  answer: Answer
  element: Element
  /** Free-form hint for effects: 'slam', 'beam', 'stars'... */
  look: string
  /** Seconds of warning, and how many have passed. */
  seconds: number
  time: number
  /** Seconds it stays dangerous after landing, and how many have passed. */
  active: number
  live: number
  phase: 'warning' | 'live' | 'over'
  /** No longer follows anyone. From here on, where it is drawn is where it lands. */
  locked: boolean
}

/** A moment when someone has left themselves open. */
export type OpeningKind = 'whiff' | 'heal' | 'cast' | 'stagger' | 'back'

declare module '@gf/core' {
  interface GameEvents {
    /** Anything can make noise for the AI to hear. Footsteps, fights, spells, and impacts are reported automatically. */
    'ai:noise': Noise
    'ai:mood': { entity: Entity; mood: Mood; from: Mood; target: Entity | null }
    /** A character says or shouts something. `line` is a key such as 'spotted', 'lost', 'hurt', or 'fallen-friend'. */
    'ai:bark': { entity: Entity; line: string; to: Entity | null }
    /** What a character is visibly doing, for animation: 'sit', 'hammer', 'sleep', 'roar'. Null returns to normal. */
    'ai:act': { entity: Entity; act: string | null; seconds: number }
    /** Emit this when someone starts drinking a potion or doing anything else that leaves them open. Skilled enemies notice. */
    'ai:opening': { entity: Entity; kind: OpeningKind; seconds: number }
    'ai:spawn': { entity: Entity; kind: string; how: string }
    /** An enemy began an attack from its list. */
    'ai:attack': { entity: Entity; attack: string; target: Entity | null }
    'ai:attackEnd': { entity: Entity; attack: string; finished: boolean }
    /** Someone is about to loose `count` shots at someone, starting in `seconds`. The place for a glint, a line of sight, or a gathering light. */
    'ai:aim': { entity: Entity; target: Entity; attack: string; seconds: number; count: number; every: number; look: string }
    /** A warning appeared. The object stays up to date until `ai:telegraphEnd`, so effects can read it every frame. */
    'ai:telegraph': Telegraph
    /** The warning is over and the danger is real. */
    'ai:land': Telegraph
    'ai:telegraphEnd': { telegraph: Telegraph; landed: boolean }
  }
}
