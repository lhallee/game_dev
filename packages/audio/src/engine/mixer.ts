import { clamp, damp, tune } from '@gf/core'
import type { BusName } from '../synth/types.ts'
import { type Room, type RoomName, rooms } from './rooms.ts'

/** What the player can turn up and down, 0..1. */
export interface VolumeSettings {
  master: number
  music: number
  effects: number
  voice: number
  ambience: number
  interface: number
}

export const mix = tune('audio.mix', {
  /** How far music and ambience drop while someone speaks, in decibels. */
  speechDipMusic: 8,
  speechDipAmbience: 5,
  /** And when something enormous happens. */
  bigDipMusic: 5,
  bigDipAmbience: 7,
  bigDipSeconds: 0.7,
  /** Hit stop hushes everything but the hit. */
  hitStopDip: 5,
  /** Pitch follows slow motion to this power. 1 is a tape machine, 0 ignores it. */
  slowPitch: 0.35,
  /** Low-pass at the slowest, in Hz. */
  slowCutoff: 1500,
  /** Music under the pause menu: decibels and Hz. */
  pauseDip: 7,
  pauseCutoff: 900,
})

const db = (v: number) => 10 ** (v / 20)

/** Where the sliders start. The mix is balanced for these positions, and they match the settings menu in `@gf/ui`. */
export const defaultVolumes: Readonly<VolumeSettings> = { master: 0.8, music: 0.7, effects: 0.9, voice: 1, ambience: 0.8, interface: 0.7 }
/** Loudness multiplier for a slider: 1 at its starting position. Following the square makes sliders feel even. */
export const sliderGain = (name: keyof VolumeSettings, v: number) => (clamp(v, 0, 1) / defaultVolumes[name]) ** 2

interface Dip {
  buses: readonly BusName[]
  gain: number
  hold: number
}

const BUSES: readonly BusName[] = ['effects', 'ambience', 'voice', 'music', 'interface']

/**
 * The mixing desk.
 *
 *   effects, ambience, voice → world → slow motion, water, pause ─┐
 *                      echo → world                               ├→ master → limiter → speakers
 *   music → its own filter ───────────────────────────────────────┤
 *   interface ────────────────────────────────────────────────────┘
 */
export class Mixer {
  readonly ctx: BaseAudioContext
  readonly settings: VolumeSettings = { ...defaultVolumes }
  /** Send sounds here to hear them echo in the current room. */
  readonly echo: GainNode
  readonly output: AudioNode
  private readonly buses: Record<BusName, GainNode>
  private readonly ducks: Record<BusName, GainNode>
  private readonly duckNow: Record<BusName, number> = { effects: 1, ambience: 1, voice: 1, music: 1, interface: 1 }
  private readonly world: GainNode
  private readonly worldFilter: BiquadFilterNode
  private readonly musicFilter: BiquadFilterNode
  private readonly master: GainNode
  private readonly dips: Dip[] = []
  private readonly convolvers: { node: ConvolverNode; gain: GainNode }[] = []
  private readonly impulses = new Map<string, AudioBuffer>()
  private active = 0
  private roomNow = ''
  private roomWanted: RoomName | string = 'field'
  private readonly loadRoom: (name: string, room: Room) => Promise<AudioBuffer | null>
  /** Even out loud and quiet, for playing at night or on small speakers. */
  gentle = false
  /** Same sound in both ears, for people who hear with one. */
  mono = false
  private slow = 1
  private quiet = 0
  private readonly evener: DynamicsCompressorNode
  private readonly dry: GainNode
  private readonly even: GainNode
  private readonly mixdown: GainNode

  constructor(ctx: BaseAudioContext, loadRoom: (name: string, room: Room) => Promise<AudioBuffer | null>) {
    this.ctx = ctx
    this.loadRoom = loadRoom
    const gain = (v = 1) => new GainNode(ctx, { gain: v })
    const low = () => new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: -3 })
    this.world = gain()
    this.worldFilter = low()
    this.musicFilter = low()
    this.master = gain(sliderGain('master', this.settings.master))
    this.buses = Object.fromEntries(BUSES.map((b) => [b, gain(sliderGain(b, this.settings[b]))])) as Record<BusName, GainNode>
    this.ducks = Object.fromEntries(BUSES.map((b) => [b, gain()])) as Record<BusName, GainNode>
    for (const b of BUSES) this.buses[b].connect(this.ducks[b])
    for (const b of ['effects', 'ambience', 'voice'] as const) this.ducks[b].connect(this.world)
    this.world.connect(this.worldFilter).connect(this.master)
    this.ducks.music.connect(this.musicFilter).connect(this.master)
    this.ducks.interface.connect(this.master)

    this.echo = gain()
    // Low end in an echo only makes mud.
    const thin = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 140, Q: -3 })
    this.echo.connect(thin)
    for (let i = 0; i < 2; i++) {
      const node = new ConvolverNode(ctx, { disableNormalization: true })
      const g = gain(0)
      node.connect(g).connect(this.world)
      this.convolvers.push({ node, gain: g })
      thin.connect(node)
    }

    // Browsers' compressors add make-up gain on their own. Undo it, so quiet passages stay as they were.
    const threshold = -4
    const ratio = 20
    const reduction = threshold - threshold / ratio
    const limiter = new DynamicsCompressorNode(ctx, { threshold, ratio, knee: 0, attack: 0.002, release: 0.16 })
    const undo = gain(db(reduction * 0.6))
    // Rounds off anything the limiter was too slow to catch.
    const points = new Float32Array(2049)
    for (let i = 0; i < points.length; i++) {
      const x = i / 1024 - 1
      const a = Math.abs(x)
      points[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18))
    }
    const safety = new WaveShaperNode(ctx, { curve: points, oversample: 'none' })
    this.mixdown = gain()
    this.dry = gain()
    this.even = gain(0)
    this.evener = new DynamicsCompressorNode(ctx, { threshold: -34, ratio: 4, knee: 12, attack: 0.008, release: 0.3 })
    this.master.connect(this.dry).connect(this.mixdown)
    this.master.connect(this.evener).connect(this.even).connect(this.mixdown)
    this.mixdown.connect(limiter).connect(undo).connect(safety)
    this.output = safety
    safety.connect(ctx.destination)
  }

  input(bus: BusName): AudioNode {
    return this.buses[bus]
  }

  /** Lower some buses for a moment so something else can be heard. */
  dip(buses: readonly BusName[], decibels: number, seconds: number) {
    const gain = db(-decibels)
    const same = this.dips.find((d) => d.gain === gain && d.buses === buses)
    if (same) same.hold = Math.max(same.hold, seconds)
    else this.dips.push({ buses, gain, hold: seconds })
  }

  /** Change the echo. It fades from the old room to the new one. */
  setRoom(name: RoomName | string) {
    this.roomWanted = name
  }
  get room() {
    return this.roomNow
  }

  /** Once per frame, on real time. `scale` is the speed of the game clock. */
  update(dt: number, state: { scale: number; hitStop: boolean; paused: boolean }) {
    const t = this.ctx.currentTime
    const set = (p: AudioParam, v: number, time = 0.03) => {
      p.setTargetAtTime(v, t, time)
    }
    set(this.master.gain, sliderGain('master', this.settings.master))
    set(this.dry.gain, this.gentle ? 0 : 1)
    set(this.even.gain, this.gentle ? db(-7) : 0)
    if ((this.mixdown.channelCount === 1) !== this.mono) {
      this.mixdown.channelCountMode = this.mono ? 'explicit' : 'max'
      this.mixdown.channelCount = this.mono ? 1 : 2
    }
    for (const b of BUSES) set(this.buses[b].gain, sliderGain(b, this.settings[b]))

    for (let i = this.dips.length - 1; i >= 0; i--) {
      this.dips[i].hold -= dt
      if (this.dips[i].hold <= 0) this.dips.splice(i, 1)
    }
    for (const b of BUSES) {
      let g = 1
      for (const d of this.dips) if (d.buses.includes(b)) g = Math.min(g, d.gain)
      // Get out of the way quickly, come back slowly.
      this.duckNow[b] = damp(this.duckNow[b], g, g < this.duckNow[b] ? 22 : 2.6, dt)
      set(this.ducks[b].gain, this.duckNow[b])
    }

    // Hit stop is too short for a pitch bend. Only real slow motion counts.
    this.slow = damp(this.slow, state.hitStop || state.paused ? this.slow : clamp(state.scale, 0.05, 1), 9, dt)
    this.quiet = damp(this.quiet, state.paused ? 1 : 0, 9, dt)
    const muffle = (rooms as Record<string, Room>)[this.roomNow]?.muffle ?? 20000
    const slowness = clamp((1 - this.slow) / 0.75, 0, 1)
    set(this.worldFilter.frequency, Math.min(muffle, 20000 * (mix.slowCutoff / 20000) ** slowness))
    set(this.world.gain, 1 - this.quiet)
    set(this.musicFilter.frequency, 20000 * (mix.pauseCutoff / 20000) ** this.quiet)
    set(this.ducks.music.gain, this.duckNow.music * db(-mix.pauseDip * this.quiet))

    if (this.roomWanted !== this.roomNow) this.switchRoom(this.roomWanted)
  }

  /** Pitch multiplier for everything in the world while time is slowed. */
  get worldPitch() {
    return this.slow ** mix.slowPitch
  }

  private switchRoom(name: string) {
    const room = (rooms as Record<string, Room>)[name]
    this.roomNow = name
    if (!room) {
      if (name !== 'none') console.warn(`Audio: no room called "${name}". Choose from: ${Object.keys(rooms).join(', ')}, none.`)
      this.fadeTo(null, 0)
      return
    }
    const ready = this.impulses.get(name)
    if (ready) this.fadeTo(ready, db(room.level))
    else
      this.loadRoom(name, room).then((b) => {
        if (!b) return
        this.impulses.set(name, b)
        if (this.roomNow === name) this.fadeTo(b, db(room.level))
      })
  }

  private fadeTo(buffer: AudioBuffer | null, level: number) {
    const t = this.ctx.currentTime
    this.convolvers[this.active].gain.gain.setTargetAtTime(0, t, 0.35)
    this.active = 1 - this.active
    const next = this.convolvers[this.active]
    next.node.buffer = buffer
    next.gain.gain.setTargetAtTime(buffer ? level : 0, t, 0.35)
  }
}
