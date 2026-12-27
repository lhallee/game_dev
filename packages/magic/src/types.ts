import { defineComponent, type Entity } from '@gf/core'
import type { Vector3 } from 'three'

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
  /** Multiplies the size and strength of everything cast. */
  power: number
}

export const Caster = defineComponent<CasterData>('Caster', () => ({
  spells: [],
  mana: 100,
  maxMana: 100,
  regen: 8,
  cooldowns: new Map(),
  casting: null,
  power: 1,
}))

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
    magic: MagicService
  }
  interface GameEvents {
    'magic:cast': { entity: Entity; spell: string; phase: CastPhase; aim: Aim }
    'magic:end': { entity: Entity; spell: string; interrupted: boolean }
  }
}
