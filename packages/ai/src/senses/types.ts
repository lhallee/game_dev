import type { Entity } from '@gf/core'
import { Vector3 } from 'three'
import type { Mood } from '../types.ts'

/** What a creature can perceive. Distances in meters. */
export interface SensesDef {
  /** How far it makes out a standing person in daylight. */
  sight: number
  /** Full width of its field of view, in degrees. */
  fov: number
  /** Notices anything this close, in any direction. */
  touch: number
  /** Multiplies how far away it hears. 0 is deaf. */
  hearing: number
  /** Feels footsteps through the ground within this distance, even through walls. */
  tremor: number
  /** Smells living things within this distance, and twice as far downwind. */
  smell: number
  /** How well it sees in the dark, 0..1. */
  nightSight: number
  /** Seconds of a clear view at middle distance before it's certain. */
  notice: number
  /** Seconds it keeps looking after losing its target. */
  search: number
  /** How far its call for help carries. */
  call: number
}

export const senses = (o: Partial<SensesDef> = {}): SensesDef => ({
  sight: 32,
  fov: 130,
  touch: 2.2,
  hearing: 1,
  tremor: 0,
  smell: 0,
  nightSight: 0.35,
  notice: 0.9,
  search: 14,
  call: 24,
  ...o,
})

/** Everything one character knows about another. */
export interface Percept {
  entity: Entity
  /** 0 is unaware, 1 is certain. */
  suspicion: number
  visible: boolean
  /** Where it was last perceived, and which way it was going. */
  at: Vector3
  velocity: Vector3
  /** When it was last seen, heard, or felt. Game seconds. */
  time: number
  /** How precise `at` is, in meters. 0 when seen, more when only heard. */
  error: number
  /** Anger from being hurt, on top of distance. Fades. */
  grudge: number
  /** @internal When it was last looked for. */
  checked: number
}

export const percept = (entity: Entity): Percept => ({
  entity,
  suspicion: 0,
  visible: false,
  at: new Vector3(),
  velocity: new Vector3(),
  time: -99,
  error: 0,
  grudge: 0,
  checked: -1,
})

/** What a character is aware of. Lives on its mind. */
export interface Awareness {
  mood: Mood
  /** Seconds in this mood. */
  moodTime: number
  /** The one it's dealing with. */
  target: Percept | null
  others: Map<Entity, Percept>
  /** Somewhere worth a look: a noise, a glimpse, a friend's shout. */
  lead: { at: Vector3; time: number; kind: string } | null
  /** Seconds of raised attention after a scare. Notices twice as fast. */
  wary: number
  /** Has already called friends during this scare. */
  called: boolean
}
