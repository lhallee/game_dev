import { hypot, type Impact, Order, tune } from '@gf/core'
import { Vector2, Vector3, Vector4 } from 'three'
import type { Environment } from './environment.ts'
import { noiseAt, noiseAtCpu } from './noise-texture.ts'
import type { RenderService } from './service.ts'
import { exp, type N, positionWorld, sin, uniform, uniformArray, vec2, vec3 } from './tsl.ts'

/** Meters covered by one repeat of the gust pattern. Broad gusts carry smaller ripples. */
const GUST = 256
const RIPPLE = 32
/** Blast waves that can travel at once. A new one replaces the weakest. */
const BLASTS = 4

const feel = tune('wind.blast', {
  /** How fast the front travels, in m/s. Real ones are too fast to see. */
  speed: 34,
  /** Meters from one crest of the wave to the next. */
  width: 15,
  /** Wind at the center for each point of impact power, in m/s. */
  force: 2.2,
  /** Meters over which it loses half its strength. */
  fade: 22,
  /** Seconds a wave lives. */
  life: 3.2,
})

/** Last frame's wind, so motion vectors know how far each leaf has moved. */
export interface PastWind {
  offset: N
  time: N
  /** Add to a position to get where it was in last frame's shader world space. Only matters on frames when the origin moved. */
  shift: N
}

interface Blast {
  x: number
  z: number
  /** Clock time at which it started. */
  born: number
  /** Wind at the center when it started, in m/s. */
  force: number
}

interface WindState {
  past: PastWind
  blasts: Blast[]
  /** One per blast: xz center in shader world space, how far the front has come, strength. */
  now: Vector4[]
  before: Vector4[]
  uNow: N
  uBefore: N
}
const states = new WeakMap<Environment, WindState>()
const tracked = new WeakSet<RenderService>()

function stateOf(env: Environment): WindState {
  let s = states.get(env)
  if (!s) {
    const none = () => Array.from({ length: BLASTS }, () => new Vector4(0, 0, 0, 0))
    const now = none()
    const before = none()
    const past = { offset: uniform(new Vector2()), time: uniform(0), shift: uniform(new Vector3()) }
    s = { past, blasts: [], now, before, uNow: uniformArray(now, 'vec4'), uBefore: uniformArray(before, 'vec4') }
    states.set(env, s)
  }
  return s
}

/** Last frame's wind clock. Stays equal to the current one until `trackWind` is on. */
export const pastWind = (env: Environment): PastWind => stateOf(env).past

/**
 * Keep the wind's memory: where it was last frame, and the blast waves passing
 * through. Anything that sways calls this once; repeats do nothing.
 */
export function trackWind(render: RenderService) {
  if (tracked.has(render)) return
  tracked.add(render)
  const env = render.environment
  const { game } = render
  const s = stateOf(env)
  const p = s.past
  const save = () => {
    p.offset.value.copy(env.u.windOffset.value)
    p.time.value = env.u.time.value
    p.shift.value.set(0, 0, 0)
  }
  save()
  game.events.on('origin:shift', (d) => p.shift.value.set(d.dx, d.dy, d.dz))
  game.events.on('world:impact', (i) => blastWind(env, i))
  game.system('render', Order.render.prepare + 1, 'wind:blasts', () => {
    const now = env.u.time.value
    s.blasts = s.blasts.filter((b) => now >= b.born && now - b.born < feel.life)
    for (let i = 0; i < BLASTS; i++) {
      const b = s.blasts[i]
      write(s.now[i], b, now, game.origin)
      write(s.before[i], b, p.time.value, game.origin)
    }
  })
  game.system('render', Order.render.after, 'wind:remember', save)
}

function write(out: Vector4, b: Blast | undefined, time: number, origin: Vector3) {
  const age = b ? time - b.born : -1
  if (!b || age <= 0) out.set(0, 0, 0, 0)
  else out.set(b.x - origin.x, b.z - origin.z, age * feel.speed, strengthOf(b, age))
}

/** What's left of a wave's force, scaled so that its first crest is the full amount. */
const strengthOf = (b: Blast, age: number) => 1.7 * b.force * Math.max(0, 1 - age / feel.life)

/** Send a wave of air outward from a point. Happens by itself for every `world:impact`. */
export function blastWind(env: Environment, i: Pick<Impact, 'at' | 'power'>) {
  if (i.power < 3) return
  const { blasts } = stateOf(env)
  const wave = { x: i.at.x, z: i.at.z, born: env.u.time.value, force: Math.min(110, i.power * feel.force) }
  if (blasts.length < BLASTS) {
    blasts.push(wave)
    return
  }
  const strength = (b: Blast) => strengthOf(b, wave.born - b.born)
  let weakest = 0
  for (let k = 1; k < BLASTS; k++) if (strength(blasts[k]) < strength(blasts[weakest])) weakest = k
  if (strength(blasts[weakest]) < wave.force) blasts[weakest] = wave
}

/** Air pushes out as the front passes, then falls back the other way. */
function blastsAt(env: Environment, xz: N, before: boolean): N {
  const s = stateOf(env)
  const rows = before ? s.uBefore : s.uNow
  let sum: N = vec2(0, 0)
  for (let i = 0; i < BLASTS; i++) {
    const b: N = rows.element(i)
    const away = xz.sub(b.xy)
    const r = away.length().add(0.01)
    const passed = b.z.sub(r).max(0).div(feel.width)
    const push = sin(passed.mul(Math.PI * 2)).mul(exp(passed.mul(-2.4)))
    sum = sum.add(away.div(r).mul(push.mul(b.w).div(r.div(feel.fade).add(1))))
  }
  return sum
}

/**
 * Wind at a point, for anything that sways. Returns a node: xy is velocity
 * along world X and Z in m/s, z is gust strength 0..1.
 *
 * Grass, trees, cloth, smoke, and snow all read this same field, so a gust
 * visibly travels across the whole scene instead of each thing wobbling alone,
 * and a blast sends a ring through all of them. `pos` is a position in shader
 * world space; use the plant's root rather than the vertex, so a plant bends as
 * one. `before` gives last frame's wind.
 */
export function windAt(env: Environment, pos: N = positionWorld, before = false): N {
  const { wind, originNoise } = env.u
  const offset = before ? pastWind(env).offset : env.u.windOffset
  const p = pos.xz.add(originNoise.xz).sub(offset)
  const broad = noiseAt(p.div(GUST), 0).x
  const ripple = noiseAt(p.div(RIPPLE), 0).y
  const gust = broad.mul(1.7).sub(0.35).clamp(0, 1).mul(0.72).add(ripple.mul(0.28))
  const strength = gust.mul(2).sub(0.75).mul(wind.w).add(1).max(0.05)
  // The direction wanders a little, or everything leans like a comb.
  const turn = ripple.sub(0.5).mul(1.1).mul(wind.w)
  const dir = vec2(wind.x.sub(wind.y.mul(turn)), wind.y.add(wind.x.mul(turn)))
  return vec3(
    dir
      .mul(wind.z)
      .mul(strength)
      .add(blastsAt(env, pos.xz, before)),
    gust,
  )
}

/** The same wind on the CPU, for hair, cloth, projectiles, and sound. `x` and `z` are world coordinates. */
export function windAtCpu(env: Environment, x: number, z: number, out: Vector3): Vector3 {
  const w = env.u.wind.value
  const o = env.u.windOffset.value
  const px = x - o.x
  const pz = z - o.y
  const broad = noiseAtCpu(px / GUST, pz / GUST, 0)
  const ripple = noiseAtCpu(px / RIPPLE, pz / RIPPLE, 1)
  const gust = Math.max(0, Math.min(1, broad * 1.7 - 0.35)) * 0.72 + ripple * 0.28
  const strength = Math.max(0.05, (gust * 2 - 0.75) * w.w + 1) * w.z
  const turn = (ripple - 0.5) * 1.1 * w.w
  out.set((w.x - w.y * turn) * strength, 0, (w.y + w.x * turn) * strength)
  for (const b of stateOf(env).blasts) {
    const age = env.u.time.value - b.born
    const dx = x - b.x
    const dz = z - b.z
    const r = hypot(dx, dz) + 0.01
    const passed = (age * feel.speed - r) / feel.width
    if (age <= 0 || age >= feel.life || passed <= 0) continue
    const push = (Math.sin(passed * Math.PI * 2) * Math.exp(passed * -2.4) * strengthOf(b, age)) / (r / feel.fade + 1) / r
    out.x += dx * push
    out.z += dz * push
  }
  return out
}
