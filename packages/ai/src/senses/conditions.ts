import { Vector3 } from 'three'

/**
 * What the surroundings do to everyone's senses. The AI doesn't know about
 * rendering or weather, so whoever does (usually `@gf/kit`) replaces these
 * functions. The defaults are a clear day in an open field.
 */
export interface Conditions {
  /** Light on someone standing here: 0 pitch dark, 1 daylight. */
  light: (at: Vector3) => number
  /** How well plants and smoke hide someone here: 0 in the open, 1 hidden. */
  cover: (at: Vector3) => number
  /** How far one can see through the air: 1 clear, 0.2 thick fog or blowing snow. */
  clarity: number
  /** How much rain, wind, or a waterfall drowns out other sounds, 0..1. */
  din: number
  wind: Vector3
  /** How bad the weather is, 0..1. People go indoors when it's too much for them. */
  storm: number
  /** Is this place on the player's screen? Attackers outside it wait longer, and nothing pops into place inside it. */
  seen: (at: Vector3) => boolean
  /** Facts from the story, for bosses whose phases depend on them. */
  fact: (id: string) => boolean
}

export const conditions = (): Conditions => ({
  light: () => 1,
  cover: () => 0,
  clarity: 1,
  din: 0,
  wind: new Vector3(),
  storm: 0,
  seen: () => true,
  fact: () => false,
})
