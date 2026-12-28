import { type Entity, type Game, Player, Rng, Transform } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { similarSounds } from '../sounds/index.ts'
import { semitones } from '../synth/dsp.ts'
import { keyRatio } from '../synth/render.ts'
import type { BusName, SoundDef } from '../synth/types.ts'
import { SoundBank, toBuffer } from './bank.ts'
import { defaultVolumes, Mixer, mix, type VolumeSettings } from './mixer.ts'
import type { RoomName } from './rooms.ts'
import { type Carry, carry, dopplerPitch, type Ears, type Placement, place, placement, space, travelTime } from './space.ts'
import { admit, defaultPriority, type VoiceClaim } from './voices.ts'

export interface PlayOptions {
  /** A point in the world. Without `at` or `follow`, the sound has no position. */
  at?: Vector3 | null
  /** Stay with this entity. */
  follow?: Entity | null
  /** 1 is the level it was balanced to. */
  volume?: number
  /** 2 is an octave up. */
  pitch?: number
  /** Seconds to wait first. */
  delay?: number
  fadeIn?: number
  bus?: BusName
  priority?: number
  /** Play it even if it has to be made first and comes late. Interface and voice always do. */
  patient?: boolean
  /** Send it through your own node instead of straight to its bus. Connect that node to `mixer.input(...)`. */
  through?: AudioNode | null
  /** Music and surroundings make room for it. Dialogue sets this. */
  foreground?: boolean
  /** How it fades with distance. Defaults to what suits the sound. */
  carry?: Carry
}

export interface SoundHandle {
  readonly name: string
  readonly playing: boolean
  /** Stop, fading over some seconds. Loops need this; other sounds end by themselves. */
  stop(fade?: number): void
  setVolume(v: number, seconds?: number): void
  setPitch(v: number, seconds?: number): void
  move(at: Vector3): void
}

export interface AudioOptions {
  /** Starting volumes, 0..1. The mix is balanced for `defaultVolumes`. */
  volumes?: Partial<VolumeSettings>
  /** Most sounds at once. */
  maxVoices?: number
  /** Memory for finished sounds, in megabytes. */
  megabytes?: number
  /** Three-dimensional positioning for people wearing headphones. */
  headphones?: boolean
  /**
   * How much stands between two points, 0..1. Defaults to a physics raycast
   * when that package is installed. Return 0 to turn it off.
   */
  occlusion?: (from: Vector3, to: Vector3) => number | boolean
  /** Sounds to make ready while the game loads, such as `['ui/*', 'step/snow-*']`. */
  prepare?: string[]
  /** Threads for making sounds. */
  workers?: number
  /** Run in this context instead of the speakers, for tests and rendering to a file. */
  context?: BaseAudioContext
}

/** Samples per second. Matches most hardware, so nothing is resampled on the way out. */
export const SAMPLE_RATE = 48000

const WORLD: ReadonlySet<BusName> = new Set(['effects', 'ambience', 'voice'])
const BACKGROUND: readonly BusName[] = ['music', 'ambience']
const NOT_EFFECTS: readonly BusName[] = ['music', 'ambience', 'interface']
const MUSIC: readonly BusName[] = ['music']
const AMBIENCE: readonly BusName[] = ['ambience']

/** Quieter than this isn't worth playing. */
const INAUDIBLE = 0.0016
const RAYS_PER_FRAME = 5

interface Voice extends VoiceClaim {
  def: SoundDef
  bus: BusName
  world: boolean
  at: Vector3 | null
  follow: Entity | null
  volume: number
  pitch: number
  /** Random pitch chosen for this play. */
  scatter: number
  /** Shift that puts a tuned sound in the key of the music. */
  key: number
  fadeIn: number
  delay: number
  patient: boolean
  through: AudioNode | null
  foreground: boolean
  carry: Carry
  asked: number
  state: 'waiting' | 'playing' | 'resting' | 'done'
  nodes: {
    src: AudioBufferSourceNode
    gain: GainNode
    filter: BiquadFilterNode | null
    panner: PannerNode | null
    send: GainNode | null
    make: number
  } | null
  spot: Placement
  lastDistance: number
  /** Smoothed speed away from the listener. */
  leaving: number
  blocked: number
  blockedNow: number
  nextRay: number
  ends: number
}

/** Look up a service from a package this one doesn't depend on. */
const soft = <T>(game: Game, name: string) => (game as unknown as { maybe(n: string): unknown }).maybe(name) as T | undefined

/**
 * Plays sounds.
 *
 *   const audio = game.service('audio')
 *   audio.play('fire/impact', { at: point })
 *   const hum = audio.play('fire/loop', { follow: staff })
 *   hum.stop()
 *
 * Code that shouldn't depend on this package emits the `sound` event instead.
 */
export class AudioEngine {
  readonly game: Game
  readonly bank: SoundBank
  readonly ears: Ears = { position: new Vector3(), quaternion: new Quaternion(), center: new Vector3() }
  /** Volumes chosen by the player. Change them freely; they apply on the next frame. */
  readonly volumes: VolumeSettings
  /** Set to place the listener yourself. Otherwise it follows the camera. */
  listener: ((ears: Ears) => void) | null = null
  headphones: boolean
  /** Go silent while the page is in the background. */
  muteInBackground = true
  /** Called for every sound that starts, for captions and debugging. */
  onPlay: ((name: string, at: Vector3 | null) => void) | null = null
  /** Return false to drop a sound that an event asked for. */
  accept: ((name: string) => boolean) | null = null
  /** Pitch class of the music's home note, 0..11 from C. Magic and menus are tuned to it. The music sets it. */
  tonic: number | null = null
  mixer: Mixer | null = null

  private readonly options: AudioOptions
  private readonly rng = new Rng(7)
  private readonly active: Voice[] = []
  private readonly lastPlayed = new Map<string, number>()
  private readonly warned = new Set<string>()
  private readonly ready: (() => void)[] = []
  private readonly passing: { handle: SoundHandle; until: number }[] = []
  private room: RoomName | string = 'field'
  private clock = 0
  private wasHit = false
  private readonly off: (() => void)[] = []

  constructor(game: Game, options: AudioOptions = {}) {
    this.game = game
    this.options = options
    this.headphones = options.headphones ?? false
    this.volumes = { ...defaultVolumes, ...options.volumes }
    this.bank = new SoundBank({
      rate: options.context?.sampleRate ?? SAMPLE_RATE,
      megabytes: options.megabytes ?? 110,
      workers: options.workers ?? 1,
    })
    if (options.context) this.open(options.context)
    else this.waitForPlayer()
    this.off.push(game.events.on('sound', (e) => this.announce(e)))
  }

  /** True once the browser allows sound, which needs a click or key press. */
  get unlocked() {
    return this.mixer !== null
  }
  /** Run something as soon as sound is allowed. */
  whenUnlocked(fn: () => void) {
    if (this.mixer) fn()
    else this.ready.push(fn)
  }
  /** Seconds on the audio clock, for scheduling. */
  get now() {
    return this.mixer?.ctx.currentTime ?? 0
  }
  get voiceCount() {
    return this.active.length
  }

  /** Render sounds ahead of time. Patterns look like `'fire/*'`. */
  prepare(...patterns: string[]): Promise<void> {
    return this.bank.prepare(patterns)
  }

  /** Echo of the surroundings. The ambience sets it unless you do. */
  setRoom(name: RoomName | string) {
    this.room = name
    this.mixer?.setRoom(name)
  }

  /** Lower music and ambience for a moment, or any other buses. */
  duck(decibels: number, seconds: number, buses: readonly BusName[] = BACKGROUND) {
    this.mixer?.dip(buses, decibels, seconds)
  }

  /** Play a sound by name, or one described on the spot. */
  play(sound: string | SoundDef, o: PlayOptions = {}): SoundHandle {
    const name = typeof sound === 'string' ? sound : sound.name
    const def = typeof sound === 'string' ? this.bank.find(sound) : sound
    if (!def) {
      this.warnMissing(name)
      return silent(name)
    }
    const bus = o.bus ?? def.bus ?? (def.loudness === 'ui' ? 'interface' : 'effects')
    const looping = (def.loop ?? 0) > 0
    // Before the first click nothing can play. Loops are remembered; the rest would be long over.
    if (!this.mixer && !looping) return silent(name)
    const last = this.lastPlayed.get(def.name) ?? -1
    if (!looping && !o.delay && this.clock - last < (def.cooldown ?? 0.03)) return silent(name)

    const positioned = !!(o.at || (o.follow !== undefined && o.follow !== null)) && def.loudness !== 'ui'
    const v: Voice = {
      name: def.name,
      def,
      bus,
      world: WORLD.has(bus),
      at: positioned ? new Vector3() : null,
      follow: positioned ? (o.follow ?? null) : null,
      volume: o.volume ?? 1,
      pitch: o.pitch ?? 1,
      scatter: looping ? 1 : semitones(this.rng.range(-1, 1) * (def.scatter ?? (def.tuned ? 0 : 0.6))),
      key: def.tuned && this.tonic !== null ? keyRatio(this.tonic) : 1,
      fadeIn: o.fadeIn ?? (looping ? 0.08 : 0),
      delay: o.delay ?? 0,
      patient: o.patient ?? (looping || bus === 'interface' || bus === 'voice'),
      through: o.through ?? null,
      foreground: o.foreground ?? false,
      carry: o.carry ?? carry[def.carry ?? def.loudness],
      asked: this.clock,
      state: 'waiting',
      nodes: null,
      spot: placement(),
      lastDistance: -1,
      leaving: 0,
      blocked: 0,
      blockedNow: 0,
      nextRay: 0,
      ends: Infinity,
      priority: o.priority ?? def.priority ?? defaultPriority[def.loudness],
      gain: 0,
      started: this.clock,
      limit: def.limit ?? 6,
    }
    if (v.at) {
      if (o.at) v.at.copy(o.at)
      this.locate(v)
      if (v.spot.distance < v.carry.far) {
        v.blockedNow = v.blocked = this.occlusion(v.at)
        place(this.ears, v.at, v.carry, v.blocked, v.spot)
      }
    }
    v.gain = v.at ? v.spot.gain * v.volume : v.volume
    if (!looping && v.gain < INAUDIBLE) return silent(name)
    // A distant loop waits until it can be heard.
    if (looping && v.gain < INAUDIBLE) v.state = 'resting'
    else {
      const verdict = admit(
        this.active.filter((x) => x.state !== 'resting'),
        v,
        this.options.maxVoices ?? 48,
      )
      if (!verdict.play) {
        if (!looping) return silent(name)
        v.state = 'resting'
      } else if (verdict.steal >= 0) {
        const victim = this.active.filter((x) => x.state !== 'resting')[verdict.steal]
        if ((victim.def.loop ?? 0) > 0) this.rest(victim)
        else this.end(victim, 0.03)
      }
    }
    this.active.push(v)
    this.lastPlayed.set(def.name, this.clock)
    if (v.state === 'waiting') this.launch(v)
    return this.handle(v)
  }

  /**
   * Play what an event asked for. Nobody holds on to a sound from an event, so
   * nobody could stop a loop: it plays for a few seconds and fades away.
   */
  private announce(e: { name: string; at?: Vector3; volume?: number; pitch?: number }) {
    if (this.accept && !this.accept(e.name)) return
    const loop = this.bank.find(e.name)?.loop ?? 0
    if (loop <= 0) return this.play(e.name, e)
    if (!this.mixer) return
    const h = this.play(e.name, { ...e, fadeIn: 0.4 })
    this.passing.push({ handle: h, until: this.clock + Math.min(7, Math.max(2.5, loop)) })
  }

  /** Stop everything whose name matches, such as every sound of a spell. */
  stopAll(prefix = '', fade = 0.2) {
    for (const v of [...this.active]) if (v.name.startsWith(prefix)) this.end(v, fade)
  }

  /** Once per frame, with real seconds. */
  update(dt: number) {
    this.clock += dt
    this.hear()
    const m = this.mixer
    if (!m) return
    for (let i = this.passing.length - 1; i >= 0; i--) {
      if (this.clock < this.passing[i].until) continue
      this.passing[i].handle.stop(1.2)
      this.passing.splice(i, 1)
    }
    const time = this.game.time
    if (time.inHitStop && !this.wasHit) m.dip(NOT_EFFECTS, mix.hitStopDip, 0.12)
    this.wasHit = time.inHitStop
    Object.assign(m.settings, this.volumes)
    m.update(dt, { scale: time.scale, hitStop: time.inHitStop, paused: time.paused })

    const t = m.ctx.currentTime
    let speaking = false
    let rays = 0
    for (let i = this.active.length - 1; i >= 0; i--) {
      const v = this.active[i]
      if (v.state === 'done' || t > v.ends) {
        this.release(v)
        this.active.splice(i, 1)
        continue
      }
      if (v.at) {
        this.locate(v)
        if (v.state === 'playing' && this.clock > v.nextRay && rays < RAYS_PER_FRAME) {
          rays++
          v.nextRay = this.clock + 0.22
          v.blocked = this.occlusion(v.at)
        }
        v.blockedNow += (v.blocked - v.blockedNow) * Math.min(1, dt * 7)
        place(this.ears, v.at, v.carry, v.blockedNow, v.spot)
        v.gain = v.spot.gain * v.volume
        const speed = v.lastDistance < 0 || dt <= 0 ? 0 : (v.spot.distance - v.lastDistance) / dt
        v.lastDistance = v.spot.distance
        // A jump that fast is a teleport, not motion.
        v.leaving += ((Math.abs(speed) > 150 ? 0 : speed) - v.leaving) * Math.min(1, dt * 10)
      }
      if (v.state === 'resting') {
        if (v.gain > INAUDIBLE * 1.6) {
          v.state = 'waiting'
          v.fadeIn = 0.4
          this.launch(v)
        }
        continue
      }
      if (!v.nodes) continue
      if ((v.def.loop ?? 0) > 0 && v.at && v.gain < INAUDIBLE) {
        this.rest(v)
        continue
      }
      if (v.foreground && t >= v.started - 0.05) speaking = true
      this.apply(v, t, 0.035)
    }
    if (speaking) {
      m.dip(MUSIC, mix.speechDipMusic, 0.25)
      m.dip(AMBIENCE, mix.speechDipAmbience, 0.25)
    }
  }

  dispose() {
    for (const f of this.off) f()
    for (const v of this.active) this.release(v)
    this.active.length = 0
    this.bank.dispose()
    const ctx = this.mixer?.ctx
    // An offline context has nothing to close, and Node has neither kind.
    if (ctx && 'close' in ctx && ctx.state !== 'closed') void (ctx as AudioContext).close()
    this.mixer = null
  }

  // --- voices ---

  private launch(v: Voice) {
    const urgent = v.priority >= 6 || v.bus === 'interface' ? 0 : 1
    const buffer = this.bank.take(v.def, urgent)
    if (buffer) return this.start(v, buffer)
    this.bank.wait(v.def, urgent).then((b) => {
      if (v.state !== 'waiting') return
      // A footstep that arrives a moment late is worse than none. A loop is welcome whenever it comes.
      if (!b || ((v.def.loop ?? 0) <= 0 && this.clock - v.asked > (v.patient ? 4 : 0.13))) {
        v.state = 'done'
        return
      }
      this.start(v, b)
    })
  }

  private start(v: Voice, buffer: AudioBuffer) {
    const m = this.mixer
    if (!m) return
    const { ctx } = m
    const looping = (v.def.loop ?? 0) > 0
    const src = new AudioBufferSourceNode(ctx, { buffer, loop: looping })
    const gain = new GainNode(ctx, { gain: 0 })
    let filter: BiquadFilterNode | null = null
    let panner: PannerNode | null = null
    let send: GainNode | null = null
    // Panning splits one channel across two speakers, which costs 3 dB.
    const make = v.at && buffer.numberOfChannels === 1 ? Math.SQRT2 : 1
    const out = v.through ?? m.input(v.bus)
    if (v.at) {
      filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: v.spot.cutoff, Q: -3 })
      panner = new PannerNode(ctx, {
        panningModel: this.headphones ? 'HRTF' : 'equalpower',
        rolloffFactor: 0,
        positionX: v.spot.x,
        positionY: v.spot.y,
        positionZ: this.ahead(v.spot.x, v.spot.z),
      })
      send = new GainNode(ctx, { gain: v.spot.wet })
      src.connect(filter).connect(gain).connect(panner).connect(out)
      gain.connect(send).connect(m.echo)
    } else src.connect(gain).connect(out)
    v.nodes = { src, gain, filter, panner, send, make }
    v.state = 'playing'
    const late = v.at && !looping ? travelTime(v.def.loudness, v.spot.distance) : 0
    const t = ctx.currentTime + v.delay + late
    v.started = t
    const level = v.gain * make
    if (v.fadeIn > 0) gain.gain.setValueAtTime(0, t).linearRampToValueAtTime(level, t + v.fadeIn)
    else gain.gain.setValueAtTime(level, t)
    src.playbackRate.value = this.rate(v)
    // Loops start somewhere random, so two of the same don't line up.
    src.start(t, looping ? this.rng.float() * buffer.duration : 0)
    src.onended = () => {
      if (v.nodes?.src === src) v.state = 'done'
    }
    if (v.def.loudness === 'huge' && !looping) {
      m.dip(MUSIC, mix.bigDipMusic, late + mix.bigDipSeconds)
      m.dip(AMBIENCE, mix.bigDipAmbience, late + mix.bigDipSeconds)
    }
    this.onPlay?.(v.name, v.at)
  }

  private rate(v: Voice): number {
    const m = this.mixer as Mixer
    if (v.world && this.game.time.paused) return 0
    return Math.max(0.05, v.pitch * v.scatter * v.key * (v.world ? m.worldPitch : 1) * (v.at ? dopplerPitch(v.leaving) : 1))
  }

  /**
   * Plain stereo panning puts a sound beside you into one ear only, which no
   * real sound does and which tires people wearing headphones. Pull it forward
   * so the far ear always hears something, about 14 dB down.
   */
  private ahead(x: number, z: number) {
    return this.headphones ? z : -Math.abs(z) - 0.42 * Math.abs(x)
  }

  private apply(v: Voice, t: number, smooth: number) {
    const n = v.nodes
    if (!n) return
    n.src.playbackRate.setTargetAtTime(this.rate(v), t, 0.03)
    if (t < v.started + v.fadeIn) return
    n.gain.gain.setTargetAtTime(v.gain * n.make, t, smooth)
    if (!n.panner || !n.filter || !n.send) return
    n.filter.frequency.setTargetAtTime(v.spot.cutoff, t, 0.05)
    const { x, y } = v.spot
    n.panner.positionX.setTargetAtTime(x, t, smooth)
    n.panner.positionY.setTargetAtTime(y, t, smooth)
    n.panner.positionZ.setTargetAtTime(this.ahead(x, v.spot.z), t, smooth)
    n.send.gain.setTargetAtTime(v.spot.wet, t, 0.1)
  }

  /** Fade out and finish. */
  private end(v: Voice, fade: number) {
    if (v.state === 'done') return
    if (!v.nodes || !this.mixer) {
      v.state = 'done'
      return
    }
    const t = this.mixer.ctx.currentTime
    const tail = Math.max(0.006, fade)
    v.nodes.gain.gain.cancelScheduledValues(t)
    v.nodes.gain.gain.setTargetAtTime(0, t, tail / 4)
    v.nodes.src.stop(t + tail * 1.3)
    v.ends = t + tail * 1.4
    v.volume = 0
  }

  /** A loop nobody can hear gives up its nodes until someone can. */
  private rest(v: Voice) {
    this.release(v)
    v.state = 'resting'
  }

  private release(v: Voice) {
    const n = v.nodes
    v.nodes = null
    if (!n) return
    n.src.onended = null
    try {
      n.src.stop()
    } catch {
      // It never started.
    }
    n.src.disconnect()
    n.gain.disconnect()
    n.filter?.disconnect()
    n.panner?.disconnect()
    n.send?.disconnect()
  }

  private handle(v: Voice): SoundHandle {
    return {
      name: v.name,
      get playing() {
        return v.state !== 'done' && v.ends === Infinity
      },
      stop: (fade) => this.end(v, fade ?? v.def.release ?? 0.05),
      setVolume: (x) => {
        if (v.ends === Infinity) v.volume = x
        if (!v.at) v.gain = v.volume
      },
      setPitch: (x) => {
        v.pitch = x
      },
      move: (p) => {
        v.at?.copy(p)
        v.follow = null
      },
    }
  }

  // --- where things are ---

  private locate(v: Voice) {
    if (v.follow === null || !v.at) return
    const t = this.game.world.get(v.follow, Transform)
    if (t) v.at.copy(t.viewPosition)
    else {
      // Whatever it followed is gone. Loops end with it; other sounds finish where it was.
      v.follow = null
      if ((v.def.loop ?? 0) > 0) this.end(v, 0.3)
    }
  }

  private hear() {
    const e = this.ears
    if (this.listener) return this.listener(e)
    const view = soft<{ view: { position: Vector3; quaternion: Quaternion } }>(this.game, 'render')?.view
    if (view) {
      e.position.copy(view.position)
      e.quaternion.copy(view.quaternion)
    }
    e.center.copy(e.position)
    for (const p of this.game.world.query(Player, Transform)) {
      const t = this.game.world.get(p, Transform)
      if (!t) continue
      if (!view) e.position.copy(t.viewPosition)
      // When the camera is off showing something else, listen from there.
      if (e.position.distanceToSquared(t.viewPosition) < 60 * 60) e.center.lerpVectors(e.position, t.viewPosition, space.playerBias)
      break
    }
  }

  private occlusion(at: Vector3): number {
    const from = this.ears.center
    if (this.options.occlusion) return Number(this.options.occlusion(from, at))
    const physics = soft<{ clear?(a: Vector3, b: Vector3, o: { stale: boolean }): boolean }>(this.game, 'physics')
    if (!physics?.clear) return 0
    const d = from.distanceTo(at)
    if (d < 2.5 || d > 150) return 0
    // Stop short of both ends, so the player and the thing making noise don't count as walls.
    A.copy(at).sub(from).normalize()
    B.copy(from).addScaledVector(A, 1)
    C.copy(at).addScaledVector(A, -1)
    // A wall that went up or down this very instant doesn't matter, and falling rubble makes many sounds at once.
    return physics.clear(B, C, { stale: true }) ? 0 : 1
  }

  // --- starting up ---

  private open(ctx: BaseAudioContext) {
    this.mixer = new Mixer(ctx, (name, room) => this.bank.queue.run({ kind: 'room', name, room, rate: ctx.sampleRate }, 2).then(toBuffer))
    this.mixer.setRoom(this.room)
    if (this.options.prepare?.length) this.bank.prepare(this.options.prepare)
    for (const v of this.active) if (v.state === 'waiting' && !v.nodes) this.launch(v)
    for (const fn of this.ready.splice(0)) fn()
  }

  /** Browsers stay silent until the person clicks, taps, or presses a key. */
  private waitForPlayer() {
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return
    const gestures = ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const
    const begin = () => {
      if (!this.mixer) this.open(new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' }))
      const ctx = this.mixer?.ctx as AudioContext
      if (ctx.state !== 'running' && !document.hidden) ctx.resume()
    }
    for (const g of gestures) window.addEventListener(g, begin, { capture: true, passive: true })
    const visible = () => {
      const ctx = this.mixer?.ctx as AudioContext | undefined
      if (!ctx) return
      if (!document.hidden) ctx.resume()
      else if (this.muteInBackground) ctx.suspend()
    }
    document.addEventListener('visibilitychange', visible)
    this.off.push(() => {
      for (const g of gestures) window.removeEventListener(g, begin, { capture: true })
      document.removeEventListener('visibilitychange', visible)
    })
    if (navigator.userActivation?.hasBeenActive) begin()
  }

  private warnMissing(name: string) {
    if (this.warned.has(name)) return
    this.warned.add(name)
    const near = similarSounds(name)
    console.warn(
      `Audio: there is no sound called "${name}".${near.length > 0 ? ` Close matches: ${near.join(', ')}.` : ''} Add it with registerSounds or aliasSound.`,
    )
  }
}

const A = new Vector3()
const B = new Vector3()
const C = new Vector3()

const silent = (name: string): SoundHandle => ({ name, playing: false, stop() {}, setVolume() {}, setPitch() {}, move() {} })
