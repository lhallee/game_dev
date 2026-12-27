import { clamp, lerp, smoothstep, TAU } from '@gf/core'
import type { ArmPose, LegPose, PoseDef, V3 } from './posing.ts'

/** How someone walks and runs. Every number is a multiple or an offset of the usual, so 0 or 1 changes nothing. */
export interface GaitStyle {
  /** Extra forward lean in degrees. Negative leans back, proud or lazy. */
  lean: number
  /** Up-and-down motion. */
  bounce: number
  /** Side-to-side sway and hip swing. */
  sway: number
  /** Arm swing. */
  arms: number
  /** Elbow bend while running, in degrees. */
  elbows: number
  /** Arms stream behind while sprinting, 0..1. */
  streaming: number
  /** Distance between the feet. */
  width: number
  /** How long each step is. Quick short steps are below 1. */
  stride: number
  /** Knee lift. */
  knees: number
  /** Head and chest drop, 0..1: tired, old, or sneaking. */
  slump: number
}

export const GAIT_STYLE: GaitStyle = {
  lean: 0,
  bounce: 1,
  sway: 1,
  arms: 1,
  elbows: 95,
  streaming: 0,
  width: 1,
  stride: 1,
  knees: 1,
  slump: 0,
}

/** Ways of moving, by name. A character's `manner` picks one. */
export const MOVE_STYLES: Record<string, Partial<GaitStyle>> = {
  plain: {},
  graceful: { sway: 1.25, bounce: 0.75, arms: 0.8, width: 0.5, lean: -1, elbows: 80 },
  proud: { lean: -4, bounce: 0.8, arms: 0.8, width: 1.1, stride: 1.08 },
  heavy: { bounce: 1.15, sway: 1.5, arms: 0.75, width: 1.6, stride: 0.88, knees: 0.8, lean: 3 },
  eager: { bounce: 1.6, arms: 1.35, knees: 1.25, stride: 0.86, lean: 3 },
  swift: { streaming: 1, lean: 7, bounce: 0.6, stride: 1.12 },
  old: { slump: 0.8, bounce: 0.5, arms: 0.45, stride: 0.66, knees: 0.6, width: 1.3, lean: 5 },
  sneaky: { slump: 0.6, bounce: 0.3, arms: 0.5, lean: 9, knees: 1.2, stride: 0.85 },
}

/** Seconds for two steps at a speed. Legs swing faster at higher speeds, but strides lengthen much more. */
export function cycleTime(speed: number, stride = 1): number {
  const s = Math.max(0.3, speed)
  const steps = s < 2.2 ? lerp(1.35, 1.95, clamp((s - 0.6) / 1.4, 0, 1)) : lerp(2.55, 3.55, clamp((s - 2.6) / 8, 0, 1))
  return 2 / (steps / stride)
}

/**
 * One moment of walking or running, for a 1.7 m adult.
 *
 * `t` is the point in the cycle: the right foot lands at 0 and the left at
 * 0.5. `angle` is the direction of travel relative to the hips, in radians;
 * 0 is forward and positive is left.
 */
export function gaitPose(speed: number, t: number, angle = 0, style: Partial<GaitStyle> = {}, crouch = 0): PoseDef {
  const s: GaitStyle = { ...GAIT_STYLE, ...style }
  const run = smoothstep(2, 3.1, speed)
  const sprint = smoothstep(5.5, 9, speed)
  const back = smoothstep(1.7, 2.3, Math.abs(angle))
  const T = cycleTime(speed, s.stride)
  // Share of the cycle each foot spends on the ground.
  const duty = lerp(lerp(0.66, 0.6, clamp(speed / 1.8, 0, 1)), lerp(0.36, 0.25, sprint), run)
  const contact = speed * T * duty
  const fz = Math.cos(angle)
  const fx = -Math.sin(angle)
  // Runners land with the foot nearly under them and push far behind.
  const ahead = lerp(0.5, lerp(0.38, 0.33, sprint), run)
  const w = TAU * t

  const foot = (side: number): { leg: LegPose; at: V3 } => {
    const q = (((side > 0 ? t : t + 0.5) % 1) + 1) % 1
    const wide = lerp(0.075, lerp(0.05, 0.03, sprint), run) * s.width
    let along: number
    let up = 0
    let pitch: number
    let toe = 0
    if (q < duty) {
      const u = q / duty
      along = contact * (ahead - u)
      // Heel first when walking, then flat, then up on the ball. Sprinters never put the heel down.
      const strike = lerp(-20, lerp(-6, 14, sprint), run) * (1 - back)
      const flat = lerp(0, 10 * sprint, run)
      const off = lerp(38, lerp(52, 60, sprint), run) * (1 - back * 0.7)
      pitch = lerp(strike, flat, smoothstep(0, lerp(0.16, 0.22, run), u))
      pitch = lerp(pitch, off, smoothstep(lerp(0.58, 0.42, run), 1, u) ** 1.35)
    } else {
      const u = (q - duty) / (1 - duty)
      const from = contact * (ahead - 1)
      const to = contact * ahead
      // The leg folds, whips through, reaches past the landing spot, and settles back onto it.
      const reach = lerp(0.02, lerp(0.1, 0.2, sprint), run) * (1 - back)
      const e = lerp(u, smoothstep(0, 1, u), 0.75)
      along = lerp(from, to, e) + reach * Math.sin(smoothstep(0.5, 1, u) * Math.PI)
      const lift = lerp(0.095 * s.knees, lerp(0.36, 0.5, sprint) * lerp(1, s.knees, 0.4), run) * (1 - back * 0.5)
      const peak = lerp(0.36, 0.34, run)
      const bump =
        u < peak ? Math.sin((u / peak) * (Math.PI / 2)) : Math.cos(((u - peak) / (1 - peak)) * (Math.PI / 2)) ** lerp(1.2, 1.35, run)
      up = lift * bump + 0.012 * Math.sin(u * Math.PI)
      // Drive the knee forward and up at speed.
      along += run * lerp(0.02, 0.1, sprint) * Math.sin(smoothstep(0.3, 0.85, u) * Math.PI) * (1 - back)
      const off = lerp(38, lerp(52, 60, sprint), run) * (1 - back * 0.7)
      const hang = lerp(18, lerp(62, 74, sprint), run) * (1 - back * 0.6)
      const strike = lerp(-20, lerp(-6, 14, sprint), run) * (1 - back)
      pitch = u < 0.3 ? lerp(off, hang, smoothstep(0, 0.3, u)) : lerp(hang, strike, smoothstep(0.3, 0.92, u))
      toe = -8 * smoothstep(0.5, 0.8, u) * (1 - run)
    }
    const at: V3 = [wide + along * fx * side, up, along * fz]
    return {
      at,
      leg: { at, foot: [pitch, lerp(7, 2, run) * s.width, 0], knee: [0.1 + 0.1 * (s.width - 1), 0, 1], toe, plant: q < duty ? 1 : 0 },
    }
  }
  const R = foot(1)
  const L = foot(-1)

  // --- hips ---
  // Walking vaults over a straight leg; running sinks into each landing and flies between them.
  const landing = duty * 0.42
  const bob = lerp(-0.017 * Math.cos(2 * w - 0.5), 0.034 * -Math.cos(2 * (w - TAU * landing)), run) * s.bounce
  const drop = lerp(0.028, lerp(0.065, 0.1, sprint), run) + crouch * 0.24 + s.slump * 0.03
  const sway = lerp(0.022, 0.012, run) * s.sway * Math.sin(w + 0.5)
  const swing = lerp(5.5, lerp(9, 13, sprint), run) * s.sway * clamp(speed / 1.2, 0.3, 1)
  const hipYaw = swing * Math.cos(w - 0.15) * fz
  const hipRoll = lerp(3, 4, run) * s.sway * Math.sin(w + 0.25)
  const lean = (lerp(1.5, lerp(11, 27, sprint), run) + s.lean * lerp(0.4, 1, run)) * lerp(1, -0.35, back)

  // --- arms swing against the legs ---
  const arm = (side: number): ArmPose => {
    const c = Math.cos(w + (side > 0 ? Math.PI : 0) - 0.12)
    const amount = lerp(21 * clamp(speed / 1.4, 0.35, 1.3), lerp(40, 58, sprint), run) * s.arms
    const mid = lerp(2, lerp(-12, -14, sprint), run)
    const a = ((mid + c * amount) * Math.PI) / 180
    const spread = lerp(0.2, 0.26, run) * lerp(1, 1.25, (s.width - 1) * 0.6)
    const upper: V3 = [spread + 0.06 * run * Math.max(0, -c), -Math.cos(a), Math.sin(a)]
    // The elbow opens as the arm goes back and closes as it comes forward.
    const bend = lerp(lerp(12, 24, 0.5 + 0.5 * c), lerp(s.elbows - 14, s.elbows + 16, 0.5 + 0.5 * c), run)
    const b = a + (bend * Math.PI) / 180
    // Hands cross toward the middle in front.
    const inward = lerp(0.03, 0.3, run) * smoothstep(-0.4, 1, c)
    const fore: V3 = [spread * lerp(0.6, 0.35, run) - inward, -Math.cos(b), Math.sin(b)]
    const out: ArmPose = {
      upper,
      fore,
      wrist: [lerp(6, 4, run) - 10 * run * c, 0, lerp(12, 34, run)],
      hand: run > 0.5 ? [0.5, 0.52, 0.6, 0.66, 0.7, 0] : 'relaxed',
    }
    const st = s.streaming * run * smoothstep(4, 7, speed)
    if (st > 0) {
      const mixv = (p: V3, q: V3): V3 => [lerp(p[0], q[0], st), lerp(p[1], q[1], st), lerp(p[2], q[2], st)]
      const flap = 0.06 * Math.sin(2 * w + side)
      out.upper = mixv(upper, [0.42, -0.38 + flap, -0.95])
      out.fore = mixv(fore, [0.22, -0.2 + flap, -1])
      out.wrist = [lerp(out.wrist![0], -8, st), 0, lerp(34, -20, st)]
      out.hand = 'open'
    }
    return out
  }

  // The chest turns against the hips, so the shoulders counter the legs.
  const twist = -(hipYaw * lerp(1.55, 1.75, run))
  const chestRoll = -hipRoll * 1.1
  return {
    hips: [sway, -drop + bob, 0.01 * run],
    turn: [lean * 0.55, hipYaw, hipRoll],
    spine: [lean * 0.45 + s.slump * 14 + crouch * 16, twist, chestRoll],
    head: [s.slump * 16 + lean * 0.12 + lerp(0.8, 2.5, run) * Math.cos(2 * w), (hipYaw + twist) * 0.12, 0],
    armR: arm(1),
    armL: arm(-1),
    legR: R.leg,
    legL: L.leg,
  }
}
