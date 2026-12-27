import { angleDelta, clamp, hash01, lerp, smoothstep, TAU } from '@gf/core'
import type { MotorData, MoveMode } from '@gf/movement'
import { Vector3 } from 'three'
import { BODY_BONES } from '../bones.ts'
import { clip, findClip } from '../clip/clip.ts'
import { cycleTime, GAIT_STYLE, type GaitStyle, gaitPose, MOVE_STYLES } from '../clip/gait.ts'
import { makePose } from '../clip/posing.ts'
import { blendPose, POSE_SIZE, type Pose, restPose } from '../rig/pose.ts'
import { qLerp } from '../rig/quat.ts'
import { Follow, toward } from '../rig/smooth.ts'

/** Speeds and directions that walking and running are drawn at. Everything between is blended. */
const SPEEDS = [0.5, 1, 1.5, 2.1, 2.9, 4, 5.6, 7.4, 9.4, 12] as const
const TURNS = 8
/** Poses per cycle. Enough for the fastest sprint to stay smooth. */
const FRAMES = 28

/**
 * Walking and running for one way of moving. Cycles are drawn the first time
 * someone needs them and shared by everyone who moves the same way.
 */
export class GaitBank {
  readonly style: GaitStyle
  private readonly cells = new Map<number, Float32Array>()
  constructor(style: Partial<GaitStyle>) {
    this.style = { ...GAIT_STYLE, ...style }
  }

  private cell(speed: number, turn: number, crouch: number): Float32Array {
    const key = speed + turn * 16 + crouch * 256
    let c = this.cells.get(key)
    if (c) return c
    c = new Float32Array(FRAMES * POSE_SIZE)
    const p = restPose()
    for (let i = 0; i < FRAMES; i++) {
      makePose(gaitPose(SPEEDS[speed], i / FRAMES, ((turn > TURNS / 2 ? turn - TURNS : turn) / TURNS) * TAU, this.style, crouch), p)
      c.set(p, i * POSE_SIZE)
    }
    this.cells.set(key, c)
    return c
  }

  /** Pose at a moment of the stride. `angle` is the direction of travel, positive left. */
  sample(speed: number, angle: number, phase: number, crouch: number, out: Pose) {
    let i = 0
    while (i < SPEEDS.length - 2 && SPEEDS[i + 1] < speed) i++
    const s = clamp((speed - SPEEDS[i]) / (SPEEDS[i + 1] - SPEEDS[i]), 0, 1)
    const a = (((angle / TAU) % 1) + 1) % 1
    const j = Math.floor(a * TURNS) % TURNS
    // Mostly one direction or the other: halfway between two strides is neither.
    const r = smoothstep(0.15, 0.85, a * TURNS - Math.floor(a * TURNS))
    const c0 = crouch > 0.5 ? 1 : 0
    this.read(this.cell(i, j, c0), phase, out)
    if (s > 0.02) blendPose(out, out, this.read(this.cell(i + 1, j, c0), phase, A), s)
    if (r > 0.02) {
      const k = (j + 1) % TURNS
      this.read(this.cell(i, k, c0), phase, B)
      if (s > 0.02) blendPose(B, B, this.read(this.cell(i + 1, k, c0), phase, A), s)
      blendPose(out, out, B, r)
    }
  }

  private read(c: Float32Array, phase: number, out: Pose): Pose {
    const f = (((phase % 1) + 1) % 1) * FRAMES
    const a = Math.floor(f) % FRAMES
    const b = (a + 1) % FRAMES
    const t = f - Math.floor(f)
    const i = a * POSE_SIZE
    const j = b * POSE_SIZE
    for (let k = 0; k < BODY_BONES * 4; k += 4) qLerp(out, k, c, i + k, c, j + k, t)
    for (let k = BODY_BONES * 4; k < POSE_SIZE; k++) out[k] = c[i + k] + (c[j + k] - c[i + k]) * t
    return out
  }
}
const A = restPose()
const B = restPose()
const C = restPose()

/** Clip for standing still, for each way of moving that has one of its own. */
export const STANDING: Record<string, string> = { proud: 'idle-proud', heavy: 'idle-crossed', old: 'idle-tired' }

const banks = new Map<string, GaitBank>()
/** The shared cycles for a way of moving, by name from `MOVE_STYLES` or made to measure. */
export function gaitBank(style: string | Partial<GaitStyle>): GaitBank {
  const key = typeof style === 'string' ? style : JSON.stringify(style)
  let b = banks.get(key)
  if (!b) {
    if (typeof style === 'string' && !MOVE_STYLES[style])
      throw new Error(`No way of moving called "${style}". Known: ${Object.keys(MOVE_STYLES).join(', ')}. Add one to MOVE_STYLES.`)
    b = new GaitBank(typeof style === 'string' ? MOVE_STYLES[style] : style)
    banks.set(key, b)
  }
  return b
}

/** The parts of `Motor` that animation reads. Fill one in by hand to animate something that has no motor. */
export type MoveState = Pick<
  MotorData,
  'mode' | 'modeTime' | 'velocity' | 'yaw' | 'grounded' | 'groundNormal' | 'wallNormal' | 'anchor' | 'waterDepth' | 'bodyHeight' | 'height'
>

export const moveState = (): MoveState => ({
  mode: 'ground',
  modeTime: 0,
  velocity: new Vector3(),
  yaw: 0,
  grounded: true,
  groundNormal: new Vector3(0, 1, 0),
  wallNormal: new Vector3(),
  anchor: null,
  waterDepth: 0,
  bodyHeight: 1.75,
  height: 1.75,
})

export interface LocomotionOptions {
  /** Way of moving: a name from `MOVE_STYLES`, or numbers of your own. */
  style?: string | Partial<GaitStyle>
  /** Clip to stand still in. */
  idle?: string
  /** Keeps two characters from moving in step. */
  seed?: number
}

/**
 * Picks and blends the motion that fits how a character is moving: standing,
 * walking in any direction at any speed, falling, climbing, swimming, flying.
 * Strides match the real speed, so feet don't slide.
 */
export class Locomotion {
  bank: GaitBank
  idle: string
  /** Clip for standing ready to fight, or null when at ease. */
  ready: string | null = null
  /** Rotations of the whole body, in radians: forward, and toward its own left. */
  pitch = 0
  roll = 0
  /** Whether the body turns about its feet (0) or its middle (1). */
  pivot = 0
  /** Lean from acceleration, in radians, on top of `pitch` and `roll`. */
  leanForward = 0
  leanLeft = 0
  /** 1 while feet belong on the ground. */
  grounded = 1
  /** Point in the stride, 0..1. The right foot lands at 0 and the left at 0.5. */
  phase = 0
  /** Smoothed speed over the ground, m/s. */
  speed = 0
  /** 0..1 from standing to moving. */
  moving = 0
  /** Called when the motion switches to another kind, with seconds to blend over. */
  onSwitch: ((seconds: number, from: string, to: string) => void) | null = null
  /** Called when a foot lands. */
  onStep: ((side: 'left' | 'right') => void) | null = null

  private key = ''
  private angle = 0
  private readonly was = new Vector3()
  private readonly push = new Vector3()
  private readonly leanF = new Follow()
  private readonly leanS = new Follow()
  private turnRate = 0
  private yaw = 0
  private clock: number
  private local = 0
  private crouch = 0
  private fallen = 0
  private fresh = true
  private readonly seed: number

  constructor(o: LocomotionOptions = {}) {
    this.bank = gaitBank(o.style ?? 'plain')
    this.idle = o.idle ?? 'idle'
    this.seed = o.seed ?? 0
    this.clock = hash01(this.seed, 7) * 40
    this.phase = hash01(this.seed, 3)
  }

  /** What is showing: 'idle', 'move', or the name of a mode. */
  get kind() {
    return this.key
  }

  /** Start again after a teleport. */
  reset() {
    this.fresh = true
  }

  update(dt: number, m: MoveState, out: Pose) {
    this.clock += dt
    const v = m.velocity
    if (this.fresh) {
      this.fresh = false
      this.was.copy(v)
      this.yaw = m.yaw
      this.speed = Math.hypot(v.x, v.z)
    }
    // --- how the motion is changing ---
    if (dt > 1e-5) {
      const k = 1 - 0.5 ** (dt / 0.07)
      this.push.x += ((v.x - this.was.x) / dt - this.push.x) * k
      this.push.z += ((v.z - this.was.z) / dt - this.push.z) * k
      this.turnRate += (angleDelta(this.yaw, m.yaw) / dt - this.turnRate) * k
      this.was.copy(v)
      this.yaw = m.yaw
    }
    const sin = Math.sin(m.yaw)
    const cos = Math.cos(m.yaw)
    const ahead = -v.x * sin - v.z * cos
    const left = -v.x * cos + v.z * sin
    const flat = Math.hypot(ahead, left)
    this.speed = toward(this.speed, flat, 0.045, dt)
    const s = this.speed
    if (flat > 0.3) {
      const to = Math.atan2(left, ahead)
      this.angle += angleDelta(this.angle, to) * (1 - 0.5 ** (dt / 0.06))
    }

    // --- pick a kind of motion ---
    let key: string = m.mode
    if (m.mode === 'ground' || m.mode === 'locked') key = s > (this.key === 'move' ? 0.22 : 0.45) && m.mode === 'ground' ? 'move' : 'idle'
    if (m.mode === 'dash') key = 'dash'
    const crouching = m.bodyHeight < m.height * 0.86 && (key === 'idle' || key === 'move')
    if (key !== this.key) {
      const from = this.key
      if (from) this.onSwitch?.(blendTime(from, key), from, key)
      // Step off with the foot that suits, already half a stride in.
      if (key === 'move' && from === 'idle') this.phase = this.angle > 0.4 ? 0.36 : 0.86
      this.local = 0
      this.key = key
    }
    this.local += dt
    this.moving = toward(this.moving, key === 'move' ? 1 : 0, 0.06, dt)
    this.crouch = toward(this.crouch, crouching ? 1 : 0, 0.05, dt)
    let pitch = 0
    let roll = 0
    let pivot = 0
    let grounded = 1

    switch (key as MoveMode | 'idle' | 'move') {
      case 'move': {
        const { style } = this.bank
        // Above the fastest drawn stride, legs simply turn over quicker.
        const before = this.phase
        const top = SPEEDS[SPEEDS.length - 1]
        const stride = cycleTime(Math.min(s, top), style.stride * (crouching ? 0.8 : 1))
        this.phase += (dt / stride) * Math.max(1, s / top)
        this.bank.sample(s, this.angle, this.phase, this.crouch, out)
        if (Math.floor(this.phase) > Math.floor(before)) this.onStep?.('right')
        if (Math.floor(this.phase + 0.5) > Math.floor(before + 0.5)) this.onStep?.('left')
        if (this.phase > 1) this.phase -= Math.floor(this.phase)
        // A fighter keeps the weapon up while circling, and lets it trail when running.
        if (this.ready) {
          const w = smoothstep(4.6, 2.6, s) * 0.92
          if (w > 0.01) this.arms(this.ready, out, w)
        }
        break
      }
      case 'slide':
        play('slide', this.local, out)
        break
      case 'air': {
        const u = smoothstep(2.5, -5, v.y)
        play('rise', this.clock, out)
        if (u > 0.01) blendPose(out, out, play('fall', this.clock, A), u)
        // Tilt into the direction of travel.
        pitch = clamp(ahead * 0.022, -0.2, 0.34) * smoothstep(-14, 2, v.y)
        roll = clamp(left * 0.02, -0.2, 0.2)
        pivot = 1
        grounded = 0
        break
      }
      case 'climb': {
        const up = Math.hypot(v.x, v.y, v.z) * Math.sign(v.y || 1)
        this.fallen += up * dt
        play('climb', this.fallen * 0.72, out)
        grounded = 0
        break
      }
      case 'wallrun': {
        // Which side the wall is on, from its normal and our facing.
        const right = m.wallNormal.x * cos - m.wallNormal.z * sin
        play(right < 0 ? 'wall-run' : 'wall-run~', this.local * clamp(s / 8, 0.7, 1.5), out)
        grounded = 0
        break
      }
      case 'mantle':
        play('mantle', this.local, out)
        grounded = 0
        break
      case 'dash':
        play('dash', this.local, out)
        grounded = m.grounded ? 1 : 0
        break
      case 'glide':
        play('glide', this.clock, out)
        pitch = clamp(ahead * 0.012, 0, 0.25)
        roll = clamp(this.turnRate * 0.35, -0.5, 0.5)
        pivot = 1
        grounded = 0
        break
      case 'grapple': {
        play('grapple', this.clock, out)
        // Stretch out along the way we are going.
        const fast = smoothstep(4, 16, v.length())
        pitch = fast * clamp(Math.atan2(Math.hypot(ahead, 0.01), Math.max(v.y, -4) + 9), 0, 1.15)
        pivot = 1
        grounded = 0
        break
      }
      case 'fly': {
        const u = smoothstep(3, 12, v.length())
        play('hover', this.clock, out)
        if (u > 0.01) blendPose(out, out, play('fly', this.clock, A), u)
        pitch = (1 - u) * clamp(ahead * 0.06, -0.3, 0.4) - u * clamp(v.y * 0.05, -0.7, 0.9)
        roll = clamp(this.turnRate * 0.3 * u + left * 0.03 * (1 - u), -0.7, 0.7)
        pivot = 1
        grounded = 0
        break
      }
      case 'swim': {
        const u = smoothstep(0.35, 1.4, v.length())
        play('tread-water', this.clock, out)
        if (u > 0.01) blendPose(out, out, play('swim', this.clock, A), u)
        pitch = -u * clamp(v.y * 0.4, -1, 1)
        pivot = 1
        grounded = 0
        break
      }
      default: {
        play(this.ready ?? this.idle, this.clock, out)
        if (this.crouch > 0.02) blendPose(out, out, play('crouch', this.clock, A), this.crouch)
      }
    }

    // --- lean into changes of speed and direction ---
    const onFoot = key === 'move' || key === 'idle' || key === 'dash'
    const pushF = -this.push.x * sin - this.push.z * cos
    const pushL = -this.push.x * cos + this.push.z * sin
    // Real bodies lean by acceleration over gravity; a share of that reads best.
    const f = this.leanF.to(onFoot ? clamp(pushF * 0.018, -0.24, 0.3) : 0, 2.6, 0.7, dt)
    const l = this.leanS.to(onFoot ? clamp(pushL * 0.02 + this.turnRate * s * 0.012, -0.34, 0.34) : 0, 2.6, 0.75, dt)
    // Uphill, weight goes forward; downhill, back.
    const n = m.groundNormal
    const slope = onFoot && m.grounded && n.y > 0.3 ? (n.x * sin + n.z * cos) / n.y : 0
    const k = 1 - 0.5 ** (dt / 0.05)
    this.pitch += (pitch + slope * lerp(0.12, 0.3, smoothstep(1, 5, s)) - this.pitch) * k
    this.roll += (roll - this.roll) * k
    this.leanForward = f
    this.leanLeft = l
    this.pivot = pivot
    this.grounded = toward(this.grounded, grounded, grounded ? 0.02 : 0.012, dt)
  }

  /** Put the arms and chest of a stance on top of the legs. */
  private arms(name: string, out: Pose, w: number) {
    play(name, this.clock, C)
    // The chest keeps swinging with the legs; only the arms are borrowed.
    for (let i = ARMS_FROM * 4; i < ARMS_TO * 4; i += 4) qLerp(out, i, out, i, C, i, w)
    for (let i = HANDS; i < HANDS + 12; i++) out[i] += (C[i] - out[i]) * w
  }
}
const ARMS_FROM = 9
const ARMS_TO = 17
const HANDS = BODY_BONES * 4 + 3

function play(name: string, time: number, out: Pose): Pose {
  return clip(name).sample(time, out)
}

/** Seconds to blend from one kind of motion to another. Being thrown into the air is sudden; stopping isn't. */
function blendTime(from: string, to: string): number {
  if (to === 'air') return from === 'wallrun' || from === 'climb' ? 0.16 : 0.12
  if (from === 'air') return to === 'move' ? 0.16 : 0.2
  if (to === 'slide' || to === 'dash') return 0.1
  if (from === 'slide') return 0.24
  if (to === 'mantle' || to === 'climb') return 0.14
  if (to === 'idle') return 0.3
  if (from === 'idle') return 0.18
  return 0.2
}

/** The stance clip for a weapon, falling back through names that exist. */
export function readyClip(stance: string): string {
  for (const n of [`ready-${stance}`, `ready-${stance === 'longsword' ? 'greatsword' : 'sword'}`]) if (findClip(n)) return n
  return 'idle'
}
