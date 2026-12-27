import { clamp, smoothstep } from '@gf/core'
import { B, BODY_BONES } from '../bones.ts'
import { type Clip, clip as clipOf, Warp } from '../clip/clip.ts'
import { addPose, blendPose, HAND_L, HAND_R, type Pose, restPose } from '../rig/pose.ts'
import { qInvMul, qLerp, qMul } from '../rig/quat.ts'
import { Inertia } from './inertia.ts'

/**
 * Which part of the body a clip plays on. `full` replaces everything, `upper`
 * leaves the legs to whatever they were doing, `right` and `left` are one arm,
 * and `add` layers its motion on top of the rest.
 */
export type Layer = 'full' | 'upper' | 'right' | 'left' | 'add'

export interface PlayOptions {
  layer?: Layer
  /**
   * Seconds for each part between the clip's markers, in order. This is how
   * gameplay timing drives animation: the marked moments land exactly on time.
   */
  phases?: readonly number[]
  /** A time mapping of your own, instead of `phases`. */
  warp?: Warp
  /** Total seconds, when only the whole length matters. */
  seconds?: number
  speed?: number
  /** Seconds to settle into the clip. Default 0.12. */
  fade?: number
  /** Seconds to settle back when it ends. Default 0.22. */
  out?: number
  /** Override the clip's own looping. */
  loop?: boolean
  /** Stay on the last pose until stopped. */
  hold?: boolean
  weight?: number
  /** Clip time to start from, in seconds. */
  from?: number
  /** Called when it finishes or is replaced. */
  done?: (finished: boolean) => void
  /** Keep in step with another playing clip of the same kind, such as a second runner. */
  sync?: Playing
}

/** A clip in progress. */
export class Playing {
  readonly clip: Clip
  /** Change it with `Animator.move`. */
  layer: Layer
  readonly loop: boolean
  readonly hold: boolean
  readonly warp: Warp | null
  readonly out: number
  speed: number
  /** How strongly it shows, 0..1. */
  weight: number
  /** Position in the clip, in seconds. */
  time: number
  /** Seconds since it started, in game time. */
  elapsed = 0
  /** Gameplay said how long it takes, so nothing about the body may hurry or slow it. */
  readonly timed: boolean
  ended = false
  /** Clip time to wait at, or null. */
  private stopAt: number | null = null
  private readonly done?: (finished: boolean) => void
  private readonly sync?: Playing

  constructor(clip: Clip, o: PlayOptions) {
    this.clip = clip
    this.layer = o.layer ?? 'full'
    this.loop = o.loop ?? clip.loop
    this.hold = o.hold ?? false
    this.weight = o.weight ?? 1
    this.out = o.out ?? 0.22
    this.done = o.done
    this.sync = o.sync
    this.time = o.from ?? 0
    this.speed = o.speed ?? 1
    this.warp = o.warp ?? (o.phases ? new Warp(clip, o.phases) : null)
    this.timed = this.warp !== null || (o.seconds !== undefined && !this.loop)
    if (this.warp) this.elapsed = this.warp.when(this.time)
    if (!this.warp && o.seconds !== undefined && !this.loop) this.speed *= clip.length / Math.max(1e-3, o.seconds)
  }

  /** Seconds it takes from start to end, in game time. */
  get length() {
    return this.warp ? this.warp.length / this.speed : this.clip.length / this.speed
  }
  /** 0..1 through the clip. */
  get progress() {
    return this.time / this.clip.length
  }

  /** Wait at a point in the clip, such as the top of a swing being charged. */
  pauseAt(time: number) {
    this.stopAt = time
  }
  resume() {
    this.stopAt = null
  }
  /** Jump to a point in the clip. */
  seek(time: number) {
    this.time = time
    this.elapsed = this.warp ? this.warp.when(time) : time / (this.speed || 1)
  }
  get paused() {
    return this.stopAt !== null && this.time >= this.stopAt - 1e-6
  }

  /** @internal */
  finish(finished: boolean) {
    if (this.ended) return
    this.ended = true
    this.done?.(finished)
  }

  /** @internal Move on, and report events passed on the way. */
  advance(dt: number, emit: (name: string, p: Playing) => void) {
    if (this.ended) return
    const before = this.time
    let next: number
    if (this.sync && !this.sync.ended) next = (this.sync.time / this.sync.clip.length) * this.clip.length
    else if (this.warp) {
      if (this.stopAt !== null && before >= this.stopAt - 1e-6) return
      this.elapsed += dt * this.speed
      next = this.warp.at(this.elapsed)
      if (this.stopAt !== null && next > this.stopAt) {
        next = this.stopAt
        this.elapsed = this.warp.when(next)
      }
    } else {
      this.elapsed += dt
      next = before + dt * this.speed
      if (this.stopAt !== null && next > this.stopAt) next = Math.max(before, this.stopAt)
    }
    this.time = next
    const { length } = this.clip
    for (const [t, name] of this.clip.events) {
      // A loop may pass the same moment more than once, but once per frame is plenty.
      if (this.loop) {
        const a = Math.floor((before - t) / length)
        const b = Math.floor((next - t) / length)
        if (b > a) emit(name, this)
      } else if ((t > before || (t === 0 && before === 0 && this.elapsed <= dt * this.speed + 1e-9)) && t <= next) emit(name, this)
    }
    if (this.loop) return
    const over = this.warp ? this.elapsed >= this.warp.length - 1e-6 : next >= length - 1e-6
    if (over && !this.hold) this.finish(true)
  }
}

/** Weight per bone of the layers that cover part of the body. */
const ARM: Record<'left' | 'right', Float32Array> = { left: new Float32Array(BODY_BONES), right: new Float32Array(BODY_BONES) }
for (const s of ['left', 'right'] as const) {
  ARM[s][B[`${s}Shoulder`]] = 0.8
  for (const p of ['UpperArm', 'LowerArm', 'Hand'] as const) ARM[s][B[`${s}${p}`]] = 1
}
const UPPER = new Float32Array(BODY_BONES)
for (let i = B.neck; i <= B.rightHand; i++) UPPER[i] = 1

const chestA = new Float32Array(4)
const chestB = new Float32Array(4)
const tq = new Float32Array(4)

/** Rotation of the top of the chest in character space. */
function chestOf(o: Float32Array, p: Pose) {
  qMul(o, 0, p, 0, p, B.spine * 4)
  qMul(o, 0, o, 0, p, B.chest * 4)
  qMul(o, 0, o, 0, p, B.upperChest * 4)
}

/**
 * Put the top half of `b` on the legs of `a`. The chest is matched in space
 * rather than relative to the hips, so an aimed arm stays on target while the
 * hips swing underneath.
 */
export function blendUpper(o: Pose, a: Pose, b: Pose, w: number) {
  if (w <= 0) {
    if (o !== a) o.set(a)
    return
  }
  chestOf(chestA, a)
  chestOf(chestB, b)
  // Keep some of the legs' own swing in the chest: it would look bolted on without it.
  qLerp(chestA, 0, chestA, 0, chestB, 0, w * 0.86)
  blendPose(o, a, b, w, UPPER)
  qLerp(o, B.spine * 4, a, B.spine * 4, b, B.spine * 4, w * 0.35)
  qLerp(o, B.chest * 4, a, B.chest * 4, b, B.chest * 4, w * 0.7)
  qMul(tq, 0, o, 0, o, B.spine * 4)
  qMul(tq, 0, tq, 0, o, B.chest * 4)
  qInvMul(o, B.upperChest * 4, tq, 0, chestA, 0)
}

const scratch = restPose()

/**
 * Plays clips on one body. Something underneath keeps it moving (`base`,
 * usually locomotion); clips go on top; changes are smoothed by inertia.
 */
export class Animator {
  /** The finished pose, after `update`. */
  readonly pose: Pose = restPose()
  readonly inertia = new Inertia()
  /** What the body does when no clip covers it. */
  base: ((dt: number, out: Pose) => void) | null = null
  /** Hears about footfalls, `hit`, and everything else clips announce. */
  onEvent: ((name: string, playing: Playing) => void) | null = null

  private full: Playing | null = null
  private readonly parts: Record<'upper' | 'right' | 'left', Playing | null> = { upper: null, right: null, left: null }
  private readonly added: { p: Playing; rest: Pose }[] = []

  /** Play a clip by name, or one you made. Whatever was on the same layer gives way. */
  play(what: string | Clip, o: PlayOptions = {}): Playing {
    const c = typeof what === 'string' ? clipOf(what) : what
    const p = new Playing(c, o)
    if (p.layer === 'add') {
      const rest = restPose()
      // Its last pose is where it comes to rest, so the difference from that is the motion.
      c.sample(c.loop ? 0 : c.length, rest)
      this.added.push({ p, rest })
      return p
    }
    const before = this.on(p.layer)
    if (p.layer === 'full') this.full = p
    else this.parts[p.layer] = p
    before?.finish(false)
    this.inertia.start(o.fade ?? 0.12)
    return p
  }

  /** What is playing on a layer now. */
  on(layer: Layer): Playing | null {
    const p = layer === 'full' ? this.full : layer === 'add' ? (this.added[this.added.length - 1]?.p ?? null) : this.parts[layer]
    return p && !p.ended ? p : null
  }

  /** Carry on playing a clip on another part of the body: a wave that began standing goes on while walking. */
  move(p: Playing, layer: 'full' | 'upper', fade = 0.18) {
    if (p.ended || p.layer === layer || this.on(p.layer) !== p) return
    const before = this.on(layer)
    if (p.layer === 'full') this.full = null
    else if (p.layer !== 'add') this.parts[p.layer] = null
    p.layer = layer
    if (layer === 'full') this.full = p
    else this.parts.upper = p
    before?.finish(false)
    this.inertia.start(fade)
  }

  /** End what a layer is playing and settle back over `fade` seconds. */
  stop(layer: Layer = 'full', fade = 0.22) {
    if (layer === 'add') {
      for (const a of this.added) a.p.finish(false)
      this.added.length = 0
      return
    }
    const p = this.on(layer)
    if (!p) return
    if (layer === 'full') this.full = null
    else this.parts[layer] = null
    this.inertia.start(fade)
    p.finish(false)
  }

  /** The base motion is about to jump to something else. */
  settle(seconds: number) {
    if (!this.on('full')) this.inertia.start(seconds)
  }

  /** `haste` is how fast this body moves by nature: more than 1 for small ones. It leaves clips with a set length alone. */
  update(dt: number, haste = 1) {
    const { pose } = this
    const emit = (name: string, p: Playing) => this.onEvent?.(name, p)
    const own = (p: Playing) => (p.timed ? dt : dt * haste)
    this.full?.advance(own(this.full), emit)
    if (this.full?.ended) {
      this.inertia.start(this.full.out)
      this.full = null
    }
    const f = this.full
    // Legs under a full-strength clip still need to know where they are, but the pose is thrown away.
    this.base?.(dt * haste, pose)
    if (f) {
      f.clip.sample(f.time, scratch)
      if (f.weight >= 1) pose.set(scratch)
      else blendPose(pose, pose, scratch, f.weight)
    }
    for (const k of ['upper', 'right', 'left'] as const) {
      const p = this.parts[k]
      if (!p) continue
      p.advance(own(p), emit)
      if (p.ended) {
        this.inertia.start(p.out)
        this.parts[k] = null
        continue
      }
      p.clip.sample(p.time, scratch)
      if (k === 'upper') blendUpper(pose, pose, scratch, p.weight)
      else blendPose(pose, pose, scratch, p.weight, ARM[k])
    }
    for (let i = this.added.length - 1; i >= 0; i--) {
      const { p, rest } = this.added[i]
      p.advance(own(p), emit)
      if (p.ended) {
        this.added.splice(i, 1)
        continue
      }
      p.clip.sample(p.time, scratch)
      // Come in and leave without a jump.
      const edge = p.loop ? smoothstep(0, 0.15, p.elapsed) : 1
      addPose(pose, scratch, rest, p.weight * edge)
    }
    this.inertia.apply(pose, f?.timed ? dt : dt * haste)
  }

  /** Start over from the current motion with no blending, after a teleport or a cut. */
  reset() {
    this.inertia.reset()
  }
}

/** Curl the fingers of one hand into a grip, or let them go. */
export function setHand(pose: Pose, s: 'left' | 'right', shape: readonly number[], w = 1) {
  const o = s === 'left' ? HAND_L : HAND_R
  for (let i = 0; i < 6; i++) pose[o + i] += (shape[i] - pose[o + i]) * clamp(w, 0, 1)
}
