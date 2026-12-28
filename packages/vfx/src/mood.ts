import type { Environment } from '@gf/render'
import { Color, type ColorRepresentation } from 'three'
import type { ShapeOptions, StripKind } from './shape.ts'
import type { Track } from './track.ts'

/** How fast light follows an effect for players who asked for fewer flashes: most of the way in half a second. */
export const SWELL = 4

/**
 * Lets big effects change the light of the whole world: a red sky, a sudden
 * dusk. Changes are relative to what's there, so several can overlap, and
 * weather or a color script can keep working underneath.
 */
export class Mood {
  private readonly env: Environment
  private readonly tint = new Color(1, 1, 1)
  private readonly had = new Color(1, 1, 1)
  private stops = 0
  private hadStops = 0

  constructor(env: Environment) {
    this.env = env
  }

  begin() {
    this.tint.setRGB(1, 1, 1)
    this.stops = 0
  }

  /** `amount` runs 0..1. `tint` multiplies the light, and `stops` brightens or darkens. */
  add(amount: number, tint: Color, stops: number) {
    this.tint.r *= 1 + (tint.r - 1) * amount
    this.tint.g *= 1 + (tint.g - 1) * amount
    this.tint.b *= 1 + (tint.b - 1) * amount
    this.stops += stops * amount
  }

  /** `steady` lets the light swell and fade instead of jumping. */
  end(dt = 0, steady = false) {
    const { env, tint, had } = this
    if (steady) {
      const k = 1 - Math.exp(-dt * SWELL)
      tint.lerpColors(had, tint, k)
      this.stops = this.hadStops + (this.stops - this.hadStops) * k
    }
    // Never quite black, or the light could not be brought back by dividing.
    tint.setRGB(Math.max(tint.r, 0.02), Math.max(tint.g, 0.02), Math.max(tint.b, 0.02))
    if (!tint.equals(had)) {
      const t = env.skyTint
      t.setRGB((t.r / had.r) * tint.r, (t.g / had.g) * tint.g, (t.b / had.b) * tint.b)
      had.copy(tint)
    }
    if (this.stops !== this.hadStops) {
      env.exposureBias += this.stops - this.hadStops
      this.hadStops = this.stops
    }
  }
}

export interface MoodOptions extends ShapeOptions {
  /** Color laid over sunlight and sky. */
  tint?: ColorRepresentation
  /** Camera stops. -1 halves the light. */
  stops?: number
  amount?: Track
}

/** Changes the light of the whole world for a while. */
export const mood: StripKind<MoodOptions> = {
  name: 'mood',
  defaults: {
    stops: 0,
    amount: [
      [0, 0],
      [0.15, 1, 'sineOut'],
      [0.6, 1],
      [1, 0, 'sineInOut'],
    ],
    enter: 0.6,
    exit: 1.2,
  },
  draw(s, _strips, at) {
    const tint: Color = (s.state ??= new Color(s.o.tint ?? '#ffffff'))
    at.gpu.mood.add(s.value(s.o.amount, 1), tint, s.o.stops ?? 0)
  },
}
