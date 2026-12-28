import { clamp, type Game, hashString, hypot, Rng } from '@gf/core'
import { Vector3 } from 'three'
import type { AudioEngine, SoundHandle } from '../engine/service.ts'
import { semitones } from '../synth/dsp.ts'
import { levels } from '../synth/render.ts'
import { type AmbienceMix, type Call, callReach, calmDay, mixAmbience, type Surroundings } from './surroundings.ts'

/** How often the surroundings are looked at again, in seconds. */
const LOOK = 0.25
/** Most one-shots being repeated at once. More than this is a wall of noise. */
const MOST_CALLERS = 14

interface Playing {
  handle: SoundHandle
  level: number
  /** Seconds it has been silent. */
  idle: number
  inside: boolean
}
interface Caller {
  call: Call
  at: Vector3
  left: number
  next: number
  pitch: number
}

/**
 * The sound of the place: wind, weather, water, animals, and people, mixed
 * from a few facts about the surroundings.
 *
 *   ambience.set({ forest: 0.8, hour: 22, temperature: 18 })
 *   ambience.source = () => ({ rain: weather.rain, people: village.crowd })
 *
 * Wind, time of day, trees, and water are read from the sky and the land when
 * those packages are running. `set` and `source` override them.
 */
export class Ambience {
  /** Asked four times a second. Return only what you know. */
  source: ((listener: Vector3) => Partial<Surroundings>) | null = null
  /** Turn it all off, with a fade. */
  enabled = true
  /** Set the echo from the surroundings. */
  setsRoom = true
  /** Called when lightning strikes, so the sky can flash. Thunder follows by itself at the speed of sound. */
  onLightning: ((at: Vector3) => void) | null = null
  /** What it decided last, for debugging. */
  mix: AmbienceMix | null = null

  private readonly audio: AudioEngine
  private readonly game: Game
  private readonly rng: Rng
  private readonly fixed: Partial<Surroundings> = {}
  private readonly beds = new Map<string, Playing>()
  private callers: Caller[] = []
  private outside: { gain: GainNode; filter: BiquadFilterNode } | null = null
  private clock = 0
  private since = LOOK
  private water = { at: new Vector3(Infinity, 0, 0), sea: 0, lake: 0, river: 0, stream: 0, forest: 0, grass: 0, known: false }

  constructor(audio: AudioEngine, game: Game, seed = 1) {
    this.audio = audio
    this.game = game
    this.rng = new Rng(hashString(`ambience:${seed}`))
  }

  /** Fix some facts until they are set again. Null hands one back to the automatic reading. */
  set(facts: { [K in keyof Surroundings]?: Surroundings[K] | null }) {
    for (const [k, v] of Object.entries(facts) as [keyof Surroundings, number | null][]) {
      if (v === null) delete this.fixed[k]
      else (this.fixed as Record<string, number>)[k] = v
    }
    this.since = LOOK
  }

  /** What the surroundings are believed to be. */
  read(): Surroundings {
    const at = this.audio.ears.position
    return { ...calmDay, ...this.readSky(), ...this.readLand(at), ...this.source?.(at), ...this.fixed }
  }

  /** Lightning somewhere: near, far, or at a place you choose. */
  strike(at?: Vector3, storm = 1) {
    const from = this.audio.ears.position
    let p = at
    if (!p) {
      const a = this.rng.range(0, Math.PI * 2)
      const d = 250 + (1 - storm * this.rng.float()) * this.rng.range(400, 3800)
      p = new Vector3(from.x + Math.cos(a) * d, from.y + 200, from.z + Math.sin(a) * d)
    }
    this.onLightning?.(p)
    const d = p.distanceTo(from)
    this.audio.play(d < 900 ? 'thunder/near' : 'thunder/far', {
      at: p,
      bus: 'ambience',
      volume: clamp(1.25 - d / 9000, 0.6, 1.2),
      through: this.outside?.gain,
    })
  }

  /** Once per frame, with real seconds. */
  update(dt: number) {
    this.clock += dt
    this.since += dt
    const mixer = this.audio.mixer
    if (!mixer) return
    if (!this.outside) {
      const gain = new GainNode(mixer.ctx, { gain: 1 })
      const filter = new BiquadFilterNode(mixer.ctx, { type: 'lowpass', frequency: 20000, Q: -3 })
      gain.connect(filter).connect(mixer.input('ambience'))
      this.outside = { gain, filter }
    }
    if (this.since >= LOOK) this.look(this.since)
    this.since %= LOOK
    if (!this.game.time.paused) this.repeat()
  }

  dispose() {
    for (const b of this.beds.values()) b.handle.stop(0.1)
    this.beds.clear()
    this.callers = []
  }

  private look(dt: number) {
    const s = this.read()
    // Wind rises and falls on several clocks at once, so it never settles into a pattern.
    const t = this.clock
    const wander = 0.5 + 0.28 * Math.sin(t * 0.31) + 0.17 * Math.sin(t * 0.83 + 1.7) + 0.12 * Math.sin(t * 1.9 + 0.6)
    s.wind *= 1 + s.gusts * (wander - 0.42) * 1.1
    const mix = mixAmbience(s)
    this.mix = mix
    const ctx = this.outside?.gain.context
    if (ctx && this.outside) {
      this.outside.filter.frequency.setTargetAtTime(mix.cutoff, ctx.currentTime, 0.35)
      this.outside.gain.gain.setTargetAtTime(10 ** (-mix.loss / 20), ctx.currentTime, 0.35)
    }
    if (this.setsRoom && this.enabled) this.audio.setRoom(mix.room)

    if (this.enabled)
      for (const [name, b] of mix.beds) {
        if (this.beds.has(name)) continue
        const handle = this.audio.play(name, { bus: 'ambience', volume: 0, fadeIn: 0.05, through: b.inside ? null : this.outside?.gain })
        this.beds.set(name, { handle, level: 0, idle: 0, inside: b.inside })
      }
    for (const [name, b] of this.beds) {
      const want = this.enabled ? (mix.beds.get(name)?.level ?? 0) : 0
      // Weather changes over seconds. Arriving somewhere new is quicker.
      b.level += (want - b.level) * Math.min(1, dt / (b.level < 0.02 ? 0.6 : 1.4))
      b.handle.setVolume(b.level < 0.004 ? 0 : b.level)
      b.idle = b.level < 0.004 && want === 0 ? b.idle + dt : 0
      if (b.idle > 6) {
        b.handle.stop(0.2)
        this.beds.delete(name)
      }
    }

    if (!this.enabled || this.game.time.paused) return
    for (const { call, perMinute } of mix.calls) {
      if (this.callers.length >= MOST_CALLERS || !this.rng.chance((perMinute * dt) / 60)) continue
      this.callers.push({
        call,
        at: this.somewhere(call),
        left: call.repeat ? this.rng.int(call.repeat[0], call.repeat[1]) : 1,
        next: this.clock,
        pitch: semitones(this.rng.range(-1, 1) * (call.voices ?? 1)),
      })
    }
    if (s.storm > 0 && this.rng.chance((7 * s.storm ** 1.3 * dt) / 60)) this.strike(undefined, s.storm)
  }

  private repeat() {
    this.callers = this.callers.filter((c) => {
      if (this.clock < c.next) return true
      const from = this.audio.ears.position
      // The listener moved on, so whoever was calling is behind them now.
      if (c.at.distanceTo(from) > c.call.away[1] * 1.6 + 20) return false
      const def = this.audio.bank.find(c.call.sound)
      const reach = callReach(c.call, def ? levels[def.loudness] + (def.level ?? 0) : -30)
      this.audio.play(c.call.sound, {
        at: c.at,
        bus: 'ambience',
        carry: reach.carry,
        volume: reach.volume * this.rng.range(0.8, 1.1),
        pitch: c.pitch * semitones(this.rng.range(-0.15, 0.15)),
        priority: 1.5,
        patient: true,
        through: c.call.inside ? null : this.outside?.gain,
      })
      c.next = this.clock + (c.call.gap ? this.rng.range(c.call.gap[0], c.call.gap[1]) : 1)
      return --c.left > 0
    })
  }

  private somewhere(call: Call): Vector3 {
    const from = this.audio.ears.position
    const [near, far] = call.away
    const a = this.rng.range(0, Math.PI * 2)
    // Spread over the area, not the radius, or most of them would sit in your ear.
    const d = Math.sqrt(this.rng.range(near * near, far * far))
    const x = from.x + Math.cos(a) * d
    const z = from.z + Math.sin(a) * d
    const ground = this.game.maybe('land' as never) as { heightAt(x: number, z: number): number } | undefined
    const [low, high] = call.up ?? [0, 2]
    return new Vector3(x, (ground?.heightAt(x, z) ?? from.y - 1.7) + this.rng.range(low, high), z)
  }

  /** Time and wind from the sky, when there is one. */
  private readSky(): Partial<Surroundings> {
    const env = (this.game.maybe('render' as never) as { environment?: Sky } | undefined)?.environment
    if (!env?.sunDirection || !env.wind) return {}
    const sun = env.sunDirection
    const snowy = Number(env.u?.snow?.value ?? 0)
    return {
      // East is +X, so the sun tells morning from evening.
      hour: ((Math.atan2(sun.y, sun.x) / Math.PI) * 12 + 6 + 24) % 24,
      dark: clamp(0.5 - sun.y * 6, 0, 1),
      wind: env.wind.speed,
      gusts: env.wind.gust,
      temperature: snowy > 0.15 ? -4 : 14,
    }
  }

  /** Trees and water from the land, when there is one. Looked up again after moving a few steps. */
  private readLand(at: Vector3): Partial<Surroundings> {
    const land = this.game.maybe('land' as never) as { sampleAt(x: number, z: number): Ground } | undefined
    if (!land) return {}
    const w = this.water
    if (w.known && hypot(at.x - w.at.x, at.z - w.at.z) < 6) return pick(w)
    w.at.copy(at)
    w.known = true
    let trees = 0
    let grass = 0
    let samples = 0
    let nearest = Infinity
    let wetFar = 0
    let level = 0
    for (const [ring, r] of [0, 9, 24, 55, 110].entries()) {
      const spokes = ring === 0 ? 1 : 8
      for (let i = 0; i < spokes; i++) {
        const a = ((i + ring * 0.5) / spokes) * Math.PI * 2
        const g = land.sampleAt(at.x + Math.cos(a) * r, at.z + Math.sin(a) * r)
        const wet = g.water !== null && g.water > g.height
        if (wet) {
          if (r < nearest) level = g.water as number
          nearest = Math.min(nearest, r)
          if (ring >= 3) wetFar++
        }
        if (ring < 4) {
          samples++
          trees += g.treeCover
          if (!wet && (g.kind === 'grass' || g.kind === 'meadow' || g.kind === 'crops' || g.kind === 'reed')) grass++
        }
      }
    }
    const near = nearest === Infinity ? 0 : clamp(1.1 - nearest / 120, 0, 1)
    const open = wetFar / 16
    w.sea = open > 0.3 && Math.abs(level) < 2.5 ? near : 0
    w.lake = open > 0.3 && w.sea === 0 ? near : 0
    w.river = open > 0.08 && open <= 0.3 ? near : 0
    w.stream = open <= 0.08 ? near : 0
    w.forest = clamp((trees / samples) * 1.3, 0, 1)
    w.grass = grass / samples
    return pick(w)
  }
}

const pick = ({
  sea,
  lake,
  river,
  stream,
  forest,
  grass,
}: {
  sea: number
  lake: number
  river: number
  stream: number
  forest: number
  grass: number
}) => ({ sea, lake, river, stream, forest, grass })

/** The parts of the sky and the land that matter here. Both packages are optional. */
interface Sky {
  sunDirection: Vector3
  wind: { speed: number; gust: number }
  u?: { snow?: { value: unknown } }
}
interface Ground {
  height: number
  water: number | null
  kind: string
  treeCover: number
}
