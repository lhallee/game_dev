import type { Vector3 } from 'three'
import { defineComponent, type Entity } from './ecs.ts'

/**
 * Vocabulary that several packages share. It lives here so gameplay code can
 * ask for sound, camera shake, or destruction without depending on the package
 * that provides it. If that package isn't installed, nothing happens.
 */

/** Marks an entity that a person controls. */
export const Player = defineComponent('Player', () => ({ slot: 0 }))

/** What the UI and dialogue call an entity. */
export const Name = defineComponent('Name', () => ({ name: '', title: '' }))

/** The forces that magic, weapons, and weather are made of. Games may add their own. */
export interface Elements {
  physical: true
  fire: true
  frost: true
  lightning: true
  wind: true
  water: true
  earth: true
  nature: true
  light: true
  void: true
}
export type Element = keyof Elements

/**
 * A force landing on the world: an explosion, a spell, a ground slam, a gust.
 * Buildings break, grass flattens, water ripples, and fires start in response.
 * Damage to characters is separate; see `strike` in `@gf/combat`.
 */
export interface Impact {
  at: Vector3
  radius: number
  /** Speed given to loose objects at the center, in m/s. 5 rocks a barrel, 15 breaks a fence, 40 levels a house. */
  power: number
  element: Element
  /** Which way the force travels. Leave out for a blast that pushes outward. */
  direction?: Vector3
  source?: Entity
}

declare module './events.ts' {
  interface GameEvents {
    'world:impact': Impact
    /** Play a sound by name. `at` places it in the world; without it, the sound has no position. */
    sound: { name: string; at?: Vector3; volume?: number; pitch?: number }
    /** Shake the camera. Strength 1 is a heavy explosion nearby. With `at`, it fades with distance. */
    'camera:shake': { strength: number; seconds?: number; at?: Vector3 }
    /** The player character was created or replaced, for example after a respawn. */
    'player:spawn': { entity: Entity }
  }
}
