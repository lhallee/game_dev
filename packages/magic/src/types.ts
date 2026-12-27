import { defineComponent, type Element, type Entity } from '@gf/core'
import type { Vector3 } from 'three'
import type { Magic } from './cast/service.ts'

/** What a caster is aiming at. Give whichever parts are known; the service works out the rest. */
export interface Aim {
  /** A point in the world. */
  point?: Vector3
  /** A direction from the caster. */
  direction?: Vector3
  target?: Entity | null
}

export type CastPhase = 'gather' | 'hold' | 'release' | 'channel' | 'recover'

/** Anyone who can use magic. */
export interface CasterData {
  /** Spells this character knows, by id. */
  spells: string[]
  mana: number
  maxMana: number
  /** Mana per second. */
  regen: number
  /** Seconds left before each spell can be cast again. */
  cooldowns: Map<string, number>
  /** The cast in progress, if any. */
  casting: { spell: string; phase: CastPhase; time: number; aim: Aim } | null
  /** Multiplies the strength of everything cast. */
  power: number
  /** Upgrades owned, by spell id. Those under '*' apply to every spell. */
  upgrades: Map<string, string[]>
}

export const Caster = defineComponent<CasterData>('Caster', () => ({
  spells: [],
  mana: 100,
  maxMana: 100,
  regen: 8,
  cooldowns: new Map(),
  casting: null,
  power: 1,
  upgrades: new Map(),
}))

/** The part of magic that other packages rely on. `game.service('magic')` returns all of `Magic`. */
export interface MagicService {
  /** Begin a spell. Held spells keep going until `release`. Returns false if it can't be cast right now. */
  cast(e: Entity, spell: string, aim?: Aim): boolean
  /** Let go of a held or channeled spell. */
  release(e: Entity): void
  /** Stop without releasing, as when a caster is staggered. */
  interrupt(e: Entity): void
  canCast(e: Entity, spell: string): boolean
  /** Keep aiming while a spell is held. */
  aim(e: Entity, aim: Aim): void
}

declare module '@gf/core' {
  interface ServiceMap {
    magic: Magic
  }
  interface GameEvents {
    'magic:cast': { entity: Entity; spell: string; phase: CastPhase; aim: Aim }
    'magic:end': { entity: Entity; spell: string; interrupted: boolean }
    /** A player pressed for a spell and it couldn't be cast. `why` is what `magic.why` said: 'mana', 'cooldown', 'airborne'. */
    'magic:refuse': { entity: Entity; spell: string; why: string }
    /** A ward turned something back. */
    'magic:reflect': { entity: Entity; at: Vector3 }
    /** A weapon took on an element, or lost it again when `seconds` is 0. */
    'magic:imbue': { entity: Entity; element: Element; seconds: number }
    /** Buildings and ground within the radius are being put back together. */
    'magic:mend': { entity: Entity; at: Vector3; radius: number; seconds: number }
    /** Life surges here. Woods add trees, fields add grass, and seeds remember. `strength` is 0..1. */
    'magic:grow': { by: Entity; at: Vector3; radius: number; strength: number }
    /** Something was set on fire. Trees and thatch listen. */
    'magic:fire': { at: Vector3; radius: number; strength: number }
    /** The sky itself changed. People look up, animals flee, music shifts. `dark` is 0..1. */
    'magic:sky': { by: Entity | null; element: Element; dark: number; seconds: number }
  }
}
