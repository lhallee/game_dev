import { clamp, hash01, lerp, mod, smoothstep } from '@gf/core'
import * as THREE from 'three/webgpu'
import { type CloudSettings, type Environment, type FogSettings, sunAndMoonAt } from './environment.ts'
import type { FramePipeline } from './post/pipeline.ts'
import type { GradeProfile, StyleProfile } from './style.ts'

/**
 * What the world looks like at one moment of the story. Everything is
 * optional: whatever a beat leaves out keeps the value the scene started with.
 */
export interface ColorBeat {
  /** Where the beat sits along the script, in any unit the game likes: hours, chapters, meters climbed. */
  at?: number
  /** High sky, low sky, far land, near land, and accent. Only for the swatch strip, to plan and compare beats. */
  palette?: [string, string, string, string, string]
  /** Hour of the day. Leave out `hour`, `sun`, and `moon` when the game has its own clock. */
  hour?: number
  /** Or put the sun and moon exactly where the picture needs them. */
  sun?: SkyPosition
  moon?: SkyPosition
  /** Multiplies all light from above, sun included. White changes nothing. */
  sky?: string
  /** Multiplies the sun or moon alone. */
  light?: string
  /** Brighter or darker, in stops. */
  exposure?: number
  fog?: Partial<Omit<FogSettings, 'color'> & { color: string }>
  clouds?: Partial<Pick<CloudSettings, 'cover' | 'density' | 'cirrus' | 'height'>>
  /** Wetness and snow from 0 to 1, and wind in m/s. */
  weather?: { wetness?: number; snow?: number; wind?: number }
  grade?: Partial<Omit<GradeProfile, 'exposure' | 'toneMap' | 'bloom'>> & { bloom?: Partial<GradeProfile['bloom']> }
}

/** A place in the sky, in degrees. `bearing` turns clockwise from -Z, so 90 is +X. `height` is above the horizon. */
export interface SkyPosition {
  bearing: number
  height: number
}

export type ColorScript<K extends string = string> = Record<K, ColorBeat>

/**
 * The colors of a whole game or act, planned as one piece the way films do it.
 *
 *     const act = defineColorScript({
 *       calm:   { sky: '#ffffff' },
 *       ambush: { sky: '#ff9a8a', fog: { density: 0.01, color: '#4a1420', tint: 0.8 } },
 *     })
 *     const colors = render.playColorScript(act)
 *     colors.goTo('ambush', 4)
 */
export const defineColorScript = <K extends string>(beats: ColorScript<K>): ColorScript<K> => beats

/** Angles, in degrees. NaN means the beat leaves that light alone. */
const ANGLES = ['sunBearing', 'sunHeight', 'moonBearing', 'moonHeight'] as const
const VALUES = [
  'exposure',
  'fogDensity',
  'fogHeight',
  'fogBase',
  'fogTint',
  'shafts',
  'dust',
  'cover',
  'cloudDensity',
  'cirrus',
  'cloudHeight',
  'wetness',
  'snow',
  'wind',
  'contrast',
  'saturation',
  'vibrance',
  'temperature',
  'splitTone',
  'bloomStrength',
  'bloomRadius',
  'bloomThreshold',
  'vignette',
  'grain',
] as const
const COLORS = ['sky', 'light', 'fog', 'shadows', 'highlights'] as const
type Triple = [number, number, number]

/** A beat with every blank filled in, ready to blend. Colors are linear. */
export type Look = Record<(typeof VALUES)[number] | (typeof ANGLES)[number], number> & Record<(typeof COLORS)[number], Triple>

const positionOf = (v: THREE.Vector3): SkyPosition => ({
  bearing: Math.atan2(v.x, -v.z) / DEGREE,
  height: Math.asin(clamp(v.y, -1, 1)) / DEGREE,
})
const pointAt = (v: THREE.Vector3, bearing: number, height: number) => {
  if (Number.isNaN(bearing) || Number.isNaN(height)) return
  const flat = Math.cos(height * DEGREE)
  v.set(Math.sin(bearing * DEGREE) * flat, Math.sin(height * DEGREE), -Math.cos(bearing * DEGREE) * flat)
}
const DEGREE = Math.PI / 180

const linear = (c: string | undefined, or: Triple): Triple => (c === undefined ? or : (scratch.set(c).toArray() as Triple))
const scratch = new THREE.Color()

/** Fill in what a beat leaves out. */
export function resolveBeat(b: ColorBeat, base: Look): Look {
  const { fog = {}, clouds = {}, weather = {}, grade = {} } = b
  const { bloom = {} } = grade
  const clock = b.hour === undefined ? null : sunAndMoonAt(b.hour)
  const sun = b.sun ?? (clock ? positionOf(clock.sun) : { bearing: base.sunBearing, height: base.sunHeight })
  const moon = b.moon ?? (clock ? positionOf(clock.moon) : { bearing: base.moonBearing, height: base.moonHeight })
  return {
    sunBearing: sun.bearing,
    sunHeight: sun.height,
    moonBearing: moon.bearing,
    moonHeight: moon.height,
    exposure: b.exposure ?? base.exposure,
    fogDensity: fog.density ?? base.fogDensity,
    fogHeight: fog.height ?? base.fogHeight,
    fogBase: fog.base ?? base.fogBase,
    fogTint: fog.tint ?? base.fogTint,
    shafts: fog.shafts ?? base.shafts,
    dust: fog.dust ?? base.dust,
    cover: clouds.cover ?? base.cover,
    cloudDensity: clouds.density ?? base.cloudDensity,
    cirrus: clouds.cirrus ?? base.cirrus,
    cloudHeight: clouds.height ?? base.cloudHeight,
    wetness: weather.wetness ?? base.wetness,
    snow: weather.snow ?? base.snow,
    wind: weather.wind ?? base.wind,
    contrast: grade.contrast ?? base.contrast,
    saturation: grade.saturation ?? base.saturation,
    vibrance: grade.vibrance ?? base.vibrance,
    temperature: grade.temperature ?? base.temperature,
    splitTone: grade.splitTone ?? base.splitTone,
    bloomStrength: bloom.strength ?? base.bloomStrength,
    bloomRadius: bloom.radius ?? base.bloomRadius,
    bloomThreshold: bloom.threshold ?? base.bloomThreshold,
    vignette: grade.vignette ?? base.vignette,
    grain: grade.grain ?? base.grain,
    sky: linear(b.sky, base.sky),
    light: linear(b.light, base.light),
    fog: linear(fog.color, base.fog),
    shadows: linear(grade.shadows, base.shadows),
    highlights: linear(grade.highlights, base.highlights),
  }
}

/** The look `t` of the way from one to another. */
export function mixLooks(a: Look, b: Look, t: number): Look {
  const out = {} as Look
  for (const k of VALUES) out[k] = lerp(a[k], b[k], t)
  // Fog spans a factor of a hundred, so blend how many times thicker it is, not how much.
  for (const k of ['fogDensity', 'dust'] as const) out[k] = Math.exp(lerp(Math.log(a[k] + 1e-6), Math.log(b[k] + 1e-6), t)) - 1e-6
  for (const k of ANGLES) out[k] = Number.isNaN(a[k]) ? b[k] : Number.isNaN(b[k]) ? a[k] : a[k] + (mod(b[k] - a[k] + 180, 360) - 180) * t
  for (const k of COLORS) out[k] = mixColors(a[k], b[k], t)
  return out
}

/** Blend linear colors the way the eye sees them (Oklab), so the middle of red and blue isn't mud. */
export function mixColors(a: Triple, b: Triple, t: number): Triple {
  const p = toLab(a)
  const q = toLab(b)
  return fromLab([lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)])
}
function toLab([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
function fromLab([L, a, b]: Triple): Triple {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    Math.max(0, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    Math.max(0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    Math.max(0, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

/** The two beats around a position on the script, and how far it is from one to the next. `loop` is the length of a script that repeats, such as 24 for a day. */
export function beatsAround<K extends string>(
  script: ColorScript<K>,
  position: number,
  loop?: number,
): { from: K; to: K; t: number } | null {
  const marks = (Object.keys(script) as K[])
    .filter((k) => script[k].at !== undefined)
    .sort((a, b) => (script[a].at as number) - (script[b].at as number))
  if (marks.length === 0) return null
  const at = (i: number) => script[marks[i]].at as number
  const last = marks.length - 1
  const p = loop ? mod(position, loop) : position
  if (p < at(0) || p >= at(last)) {
    if (!loop) return p < at(0) ? { from: marks[0], to: marks[0], t: 0 } : { from: marks[last], to: marks[last], t: 0 }
    const gap = at(0) + loop - at(last)
    return { from: marks[last], to: marks[0], t: gap > 0 ? smoothstep(0, 1, mod(p - at(last), loop) / gap) : 0 }
  }
  let i = 0
  while (p >= at(i + 1)) i++
  return { from: marks[i], to: marks[i + 1], t: smoothstep(0, 1, (p - at(i)) / Math.max(1e-6, at(i + 1) - at(i))) }
}

/** What the director needs from the render service. */
interface Stage {
  readonly environment: Environment
  readonly pipeline: FramePipeline
  readonly style: StyleProfile
}

/** Plays a color script: jumps, fades, or follows the game's own progress. Make one with `render.playColorScript`. */
export class ColorDirector<K extends string = string> {
  readonly script: ColorScript<K>
  /** The beat on show, or the one being faded to. Null while following the script's timeline. */
  current: K | null = null
  private readonly stage: Stage
  private readonly start: Look
  private base: Look
  private style: StyleProfile
  private from: Look
  private look: Look
  private follower: { position: () => number; loop?: number } | null = null
  private age = 0
  private length = 0
  private sleeping = true

  /** @internal */
  constructor(stage: Stage, script: ColorScript<K>) {
    this.stage = stage
    this.script = script
    this.style = stage.style
    this.start = currentLook(stage)
    this.base = this.start
    this.from = this.look = this.start
  }

  /** Move to a beat over some seconds. 0 cuts to it. */
  goTo(beat: K, seconds = 0) {
    if (!this.script[beat]) throw new Error(`This color script has no beat "${beat}". It has: ${Object.keys(this.script).join(', ')}`)
    this.current = beat
    this.follower = null
    this.begin(seconds)
  }

  /**
   * Let the game decide where the script is, every frame: the hour, the
   * chapter, a boss's health. Only beats with `at` take part. Set `loop` to 24
   * to follow the hour of the day around the clock.
   */
  follow(position: () => number, { seconds = 2, loop }: { seconds?: number; loop?: number } = {}) {
    this.current = null
    this.follower = { position, loop }
    this.begin(seconds)
  }

  /** Go back to how the scene looked before the script. */
  reset(seconds = 0) {
    this.current = null
    this.follower = null
    this.begin(seconds)
  }

  /** @internal */
  _update(dt: number) {
    if (this.stage.style !== this.style) {
      this.style = this.stage.style
      this.base = { ...this.start, ...gradeLook(this.style.grade) }
      this.sleeping = false
    }
    if (this.sleeping) return
    this.age += dt
    const t = this.length > 0 ? clamp(this.age / this.length, 0, 1) : 1
    const goal = this.goal()
    this.look = t < 1 ? mixLooks(this.from, goal, smoothstep(0, 1, t)) : goal
    applyLook(this.stage, this.look)
    // Once a fade is over nothing changes, so leave the values alone for the game to use.
    if (t >= 1 && !this.follower) this.sleeping = true
  }

  private begin(seconds: number) {
    this.from = this.look
    this.age = 0
    this.length = seconds
    this.sleeping = false
    if (seconds > 0) return
    this._update(0)
    this.stage.environment.rebuildSky()
  }

  private goal(): Look {
    if (this.current !== null) return resolveBeat(this.script[this.current], this.base)
    const f = this.follower
    const at = f && beatsAround(this.script, f.position(), f.loop)
    if (!at) return this.base
    return mixLooks(resolveBeat(this.script[at.from], this.base), resolveBeat(this.script[at.to], this.base), at.t)
  }
}

function gradeLook(g: GradeProfile) {
  return {
    contrast: g.contrast,
    saturation: g.saturation,
    vibrance: g.vibrance,
    temperature: g.temperature,
    splitTone: g.splitTone,
    bloomStrength: g.bloom.strength,
    bloomRadius: g.bloom.radius,
    bloomThreshold: g.bloom.threshold,
    vignette: g.vignette,
    grain: g.grain,
    shadows: linear(g.shadows, [0, 0, 0]),
    highlights: linear(g.highlights, [1, 1, 1]),
  }
}

function currentLook({ environment: e, style }: Stage): Look {
  return {
    sunBearing: Number.NaN,
    sunHeight: Number.NaN,
    moonBearing: Number.NaN,
    moonHeight: Number.NaN,
    exposure: e.exposureBias,
    fogDensity: e.fog.density,
    fogHeight: e.fog.height,
    fogBase: e.fog.base,
    fogTint: e.fog.tint,
    shafts: e.fog.shafts,
    dust: e.fog.dust,
    cover: e.clouds.cover,
    cloudDensity: e.clouds.density,
    cirrus: e.clouds.cirrus,
    cloudHeight: e.clouds.height,
    wetness: e.u.wetness.value,
    snow: e.u.snow.value,
    wind: e.wind.speed,
    sky: e.skyTint.toArray() as Triple,
    light: e.lightTint.toArray() as Triple,
    fog: e.fog.color.toArray() as Triple,
    ...gradeLook(style.grade),
  }
}

function applyLook({ environment: e, pipeline }: Stage, l: Look) {
  pointAt(e.sunDirection, l.sunBearing, l.sunHeight)
  pointAt(e.moonDirection, l.moonBearing, l.moonHeight)
  e.exposureBias = l.exposure
  Object.assign(e.fog, {
    density: Math.max(0, l.fogDensity),
    height: l.fogHeight,
    base: l.fogBase,
    tint: l.fogTint,
    shafts: l.shafts,
    dust: Math.max(0, l.dust),
  })
  Object.assign(e.clouds, { cover: l.cover, density: l.cloudDensity, cirrus: l.cirrus, height: l.cloudHeight })
  e.setWeather(l)
  e.wind.speed = l.wind
  e.skyTint.setRGB(...l.sky)
  e.lightTint.setRGB(...l.light)
  e.fog.color.setRGB(...l.fog)
  const g = pipeline.grade
  g.contrast.value = l.contrast
  g.saturation.value = l.saturation
  g.vibrance.value = l.vibrance
  g.temperature.value = l.temperature
  g.splitTone.value = l.splitTone
  g.bloomStrength.value = l.bloomStrength
  g.bloomRadius.value = l.bloomRadius
  g.bloomThreshold.value = l.bloomThreshold
  g.vignette.value = l.vignette
  g.grain.value = l.grain
  g.shadows.value.setRGB(...l.shadows)
  g.highlights.value.setRGB(...l.highlights)
}

/**
 * Draw a script as a row of small paintings, the way film artists pin one to a
 * wall. Returns SVG text for a page, a tool, or a design document. Each panel
 * has `data-beat` with its name.
 */
export function colorScriptStrip(script: ColorScript, { width = 1200, height = 150, gap = 8, current = '' } = {}): string {
  const names = Object.keys(script)
  const w = (width - gap * (names.length - 1)) / names.length
  const h = height - 26
  const ridge = (seed: number, y: number, rise: number, steps: number) => {
    let d = `M0 ${h}`
    for (let i = 0; i <= steps; i++) {
      const v = hash01(seed, i) * 0.65 + hash01(seed, i >> 1) * 0.35
      d += ` L${((i / steps) * w).toFixed(1)} ${(y - v * rise).toFixed(1)}`
    }
    return `${d} L${w.toFixed(1)} ${h}Z`
  }
  const panels = names.map((name, i) => {
    const b = script[name]
    const [high, low, far, near, accent] = b.palette ?? [
      b.sky ?? '#7fa6d8',
      b.fog?.color ?? '#e6e0cf',
      b.grade?.shadows ?? '#6b7a94',
      '#3d4a3a',
      b.light ?? '#d8653f',
    ]
    const cx = w * (0.2 + hash01(i, 3) * 0.6)
    const cy = h * (0.24 + hash01(i, 4) * 0.26)
    const fx = w * (0.3 + hash01(i, 5) * 0.4)
    const man = h * 0.13
    const on = name === current
    return `<g data-beat="${asText(name)}" transform="translate(${(i * (w + gap)).toFixed(1)} 0)" style="cursor:pointer">
<defs><linearGradient id="cs-s${i}" x2="0" y2="1"><stop stop-color="${high}"/><stop offset=".68" stop-color="${low}"/></linearGradient><linearGradient id="cs-n${i}" x2="0" y2="1"><stop stop-color="${near}"/><stop offset="1" stop-color="${near}" stop-opacity=".82"/></linearGradient><clipPath id="cs-c${i}"><rect width="${w.toFixed(1)}" height="${h}" rx="5"/></clipPath></defs>
<g clip-path="url(#cs-c${i})"><rect width="${w.toFixed(1)}" height="${h}" fill="url(#cs-s${i})"/><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(h * 0.2).toFixed(1)}" fill="${low}" opacity=".35"/><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(h * 0.085).toFixed(1)}" fill="${low}"/>
<path d="${ridge(i * 7 + 1, h * 0.66, h * 0.32, 9)}" fill="${far}" opacity=".55"/><path d="${ridge(i * 7 + 2, h * 0.78, h * 0.24, 13)}" fill="${far}"/><path d="${ridge(i * 7 + 3, h * 0.9, h * 0.07, 7)}" fill="url(#cs-n${i})"/>
<path d="M${(fx - man * 0.3).toFixed(1)} ${(h * 0.93).toFixed(1)}l${(man * 0.18).toFixed(1)} ${(-man).toFixed(1)}h${(man * 0.24).toFixed(1)}l${(man * 0.18).toFixed(1)} ${man.toFixed(1)}z" fill="${accent}"/><circle cx="${fx.toFixed(1)}" cy="${(h * 0.93 - man * 1.12).toFixed(1)}" r="${(man * 0.17).toFixed(1)}" fill="${low}"/></g>
<rect x="-1.5" y="-1.5" width="${(w + 3).toFixed(1)}" height="${h + 3}" rx="6.5" fill="none" stroke="#fff" stroke-width="${on ? 3 : 0}"/>
<text x="${(w / 2).toFixed(1)}" y="${height - 6}" text-anchor="middle" fill="#fff" fill-opacity="${on ? 1 : 0.72}" font-family="system-ui, sans-serif" font-size="13" font-weight="${on ? 700 : 500}">${asText(name)}</text></g>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 ${width + 6} ${height + 6}" width="${width}" height="${height}">${panels.join('\n')}</svg>`
}

const asText = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
