import { clamp, type Element, type Entity, type Game, lerp } from '@gf/core'
import { Color } from 'three'

export interface MoodOptions {
  /** How dark it gets, in camera stops. 1 halves the light, 2 quarters it. */
  dark?: number
  /** Color laid over sunlight and sky. */
  tint?: string
  /** Cloud cover and thickness to move toward. 1 and 2 make a thunderhead. */
  cover?: number
  density?: number
  /** Fog density per meter, and its color. */
  fog?: number
  fogColor?: string
  /** Wind speed in m/s. */
  wind?: number
  /** Seconds to arrive, stay, and leave. Leave `stay` out to hold until released. */
  enter?: number
  stay?: number
  leave?: number
}

interface Mood {
  o: MoodOptions
  tint: Color
  fog: Color | null
  age: number
  /** Age at which it began to leave, or -1. */
  leaving: number
  weight: number
}

/** One environment value that several things may want to change at once. */
class Nudge {
  /** What was added last frame, taken out again before looking at the current value. */
  private added = 0
  private readonly get: () => number
  private readonly set: (v: number) => void
  constructor(get: () => number, set: (v: number) => void) {
    this.get = get
    this.set = set
  }
  to(target: number | null, weight: number) {
    const base = this.get() - this.added
    this.added = target === null ? 0 : (target - base) * weight
    this.set(base + this.added)
  }
  by(amount: number) {
    const base = this.get() - this.added
    this.added = amount
    this.set(base + amount)
  }
}

/**
 * Lets spells change the light, clouds, and wind for everyone, then hands them
 * back. Weather and time of day may keep changing underneath: a mood is laid
 * over whatever is there.
 */
export class SkyMoods {
  private readonly game: Game
  private readonly moods: Mood[] = []
  private nudges: { bias: Nudge; cover: Nudge; density: Nudge; fog: Nudge; fogTint: Nudge; wind: Nudge } | null = null
  private readonly wrote = new Color(1, 1, 1)
  private readonly tint = new Color(1, 1, 1)
  private readonly fog = new Color()
  /** What was added to the fog's color last frame. */
  private readonly fogged = new Color(0, 0, 0)
  /** Darkness right now, in stops. */
  dark = 0

  constructor(game: Game) {
    this.game = game
  }

  /** How many spells are changing the sky now. */
  get active() {
    return this.moods.length
  }

  /** Change the sky. Call the returned function to let it go back early. */
  push(o: MoodOptions, by: Entity | null = null, element: Element = 'void'): (leave?: number) => void {
    const m: Mood = {
      o,
      tint: new Color(o.tint ?? '#ffffff'),
      fog: o.fogColor ? new Color(o.fogColor) : null,
      age: 0,
      leaving: -1,
      weight: 0,
    }
    this.moods.push(m)
    this.game.events.emit('magic:sky', {
      by,
      element,
      dark: clamp((o.dark ?? 0) / 2.5, 0, 1),
      seconds: (o.enter ?? 0.5) + (o.stay ?? 0) + (o.leave ?? 1),
    })
    return (leave) => {
      if (m.leaving >= 0) return
      m.leaving = m.age
      if (leave !== undefined) m.o = { ...m.o, leave }
    }
  }

  update(dt: number) {
    let dark = 0
    const { tint } = this
    tint.setRGB(1, 1, 1)
    let cover: [number, number] | null = null
    let density: [number, number] | null = null
    let fog: [number, number] | null = null
    let fogColor: [Color, number] | null = null
    let wind: [number, number] | null = null
    for (let i = this.moods.length - 1; i >= 0; i--) {
      const m = this.moods[i]
      const { enter = 0.5, stay, leave = 1 } = m.o
      m.age += dt
      if (m.leaving < 0 && stay !== undefined && m.age > enter + stay) m.leaving = m.age
      const up = clamp(m.age / Math.max(1e-3, enter), 0, 1)
      const down = m.leaving < 0 ? 0 : clamp((m.age - m.leaving) / Math.max(1e-3, leave), 0, 1)
      m.weight = smooth(up) * (1 - smooth(down))
      if (down >= 1) {
        this.moods.splice(i, 1)
        continue
      }
      const w = m.weight
      dark += (m.o.dark ?? 0) * w
      tint.r *= 1 + (m.tint.r - 1) * w
      tint.g *= 1 + (m.tint.g - 1) * w
      tint.b *= 1 + (m.tint.b - 1) * w
      if (m.o.cover !== undefined) cover = [m.o.cover, Math.max(w, cover?.[1] ?? 0)]
      if (m.o.density !== undefined) density = [m.o.density, Math.max(w, density?.[1] ?? 0)]
      if (m.o.fog !== undefined) fog = [m.o.fog, Math.max(w, fog?.[1] ?? 0)]
      if (m.fog && w >= (fogColor?.[1] ?? 0)) fogColor = [m.fog, w]
      if (m.o.wind !== undefined) wind = [m.o.wind, Math.max(w, wind?.[1] ?? 0)]
    }
    this.dark = dark
    const env = this.game.maybe('render')?.environment
    if (!env) return
    this.nudges ??= {
      bias: new Nudge(
        () => env.exposureBias,
        (v) => (env.exposureBias = v),
      ),
      cover: new Nudge(
        () => env.clouds.cover,
        (v) => (env.clouds.cover = v),
      ),
      density: new Nudge(
        () => env.clouds.density,
        (v) => (env.clouds.density = v),
      ),
      fog: new Nudge(
        () => env.fog.density,
        (v) => (env.fog.density = v),
      ),
      fogTint: new Nudge(
        () => env.fog.tint,
        (v) => (env.fog.tint = v),
      ),
      wind: new Nudge(
        () => env.wind.speed,
        (v) => (env.wind.speed = v),
      ),
    }
    const n = this.nudges
    n.bias.by(-dark)
    n.cover.to(cover?.[0] ?? null, cover?.[1] ?? 0)
    n.density.to(density?.[0] ?? null, density?.[1] ?? 0)
    n.fog.to(fog?.[0] ?? null, fog?.[1] ?? 0)
    n.fogTint.to(fogColor ? 0.85 : null, fogColor?.[1] ?? 0)
    // Take out last frame's color, then lay this frame's over whatever is there.
    const c = env.fog.color
    const f = this.fogged
    this.fog.setRGB(c.r - f.r, c.g - f.g, c.b - f.b)
    if (fogColor)
      f.setRGB(
        (fogColor[0].r - this.fog.r) * fogColor[1],
        (fogColor[0].g - this.fog.g) * fogColor[1],
        (fogColor[0].b - this.fog.b) * fogColor[1],
      )
    else f.setRGB(0, 0, 0)
    c.setRGB(this.fog.r + f.r, this.fog.g + f.g, this.fog.b + f.b)
    n.wind.to(wind?.[0] ?? null, wind?.[1] ?? 0)
    // Never quite black, or it couldn't be divided back out.
    tint.setRGB(Math.max(0.02, tint.r), Math.max(0.02, tint.g), Math.max(0.02, tint.b))
    const t = env.skyTint
    t.setRGB((t.r / this.wrote.r) * tint.r, (t.g / this.wrote.g) * tint.g, (t.b / this.wrote.b) * tint.b)
    this.wrote.copy(tint)
  }

  /** Give the sky back at once. */
  clear() {
    this.moods.length = 0
    this.update(0)
  }
}

const smooth = (t: number) => lerp(0, 1, t * t * (3 - 2 * t))
