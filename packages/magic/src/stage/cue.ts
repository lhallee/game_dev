import type { Cast } from '../cast/cast.ts'

/** Where on or around a casting something appears. */
export type Where = 'hand' | 'feet' | 'chest' | 'above' | 'aim' | 'target' | 'sky'

/**
 * One moment of staging: an effect, a sound, a camera move, a beat of slow
 * motion. Cues are listed per phase in a spell's `stage`.
 */
export interface Cue {
  /** Seconds after the phase begins. */
  at?: number
  where?: Where
  /** A named effect from `vfx.define`. It takes the spell's colors and size. */
  effect?: string
  scale?: number
  seconds?: number
  palette?: string
  /** Follow the caster until the phase ends. */
  follow?: boolean
  sound?: string
  volume?: number
  pitch?: number
  /** Camera shake, 0..1. */
  shake?: number
  /** Fill the screen with a color for an instant. Skipped when flashes are turned off. */
  flash?: { color?: string; amount?: number; seconds?: number }
  /** A few frames of stark black and white. For the biggest hits only. */
  impactFrame?: number
  radialBlur?: number
  /** Freeze everything for this long. */
  hitStop?: number
  slowMo?: { seconds: number; scale: number }
  run?(cast: Cast): void
}
