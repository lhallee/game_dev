import { clamp, damp, Rng, Spring, TAU, yawToDir } from '@gf/core'
import { type Builder, makeModel, type V3 } from '@gf/procgen'
import type { Effect } from '@gf/vfx'
import { embers, glints, inflow, motes } from '@gf/vfx/library/particles'
import { crack, shock } from '@gf/vfx/library/phrases'
import * as THREE from 'three/webgpu'
import type { Boss } from '../bosses/fight.ts'
import { type BodyContext, type BossBody, defineBossBody } from './bodies.ts'
import { RigidBody, type RigidPart } from './rigid.ts'

/**
 * The Orrery: a crowned mask above a set of nested rings with a captive star
 * inside, on a skirt of enamel blades. It has no legs, no arms, and no
 * weapons. Two hands float beside it and conduct.
 */

/** Meters above the ground of the star it is built around. */
const HEART = 2.75
const ENAMEL = '#26337e'
const NIGHT = '#141a3c'
const IVORY = '#f3e9d6'

const circle = (r: number, n: number, y = 0): V3[] =>
  Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU) * r, y, -Math.sin((i / n) * TAU) * r] as const)
/** A flat hoop around the vertical axis. `deep` runs outward and `tall` up. */
const hoop = (b: Builder, r: number, deep: number, tall: number, o = {}) =>
  b.sweep(
    circle(r, Math.round(48 + r * 34)),
    [
      [-deep / 2, -tall / 2],
      [deep / 2, -tall / 2],
      [deep / 2, tall / 2],
      [-deep / 2, tall / 2],
    ],
    { loop: true, up: [0, 1, 0], crease: 40, ...o },
  )
const around = (b: Builder, n: number, body: (i: number) => void, from = 0) => {
  for (let i = 0; i < n; i++) b.group({ turn: from + (i / n) * TAU }, () => body(i))
}

/** One ring of the armillary: engraved like an instrument, with a bearing at each end of its axis. */
const ringModel = (r: number, tall: number, marks: number, seed: number) =>
  makeModel(
    (b) => {
      b.use({ surface: 'gold', bevel: 0.006 })
      hoop(b, r, 0.045, tall)
      for (const y of [-tall / 2, tall / 2]) hoop(b, r + 0.012, 0.05, 0.022, { at: [0, y, 0] })
      hoop(b, r + 0.024, 0.006, tall * 0.62, { surface: 'ceramic', tint: ENAMEL })
      around(b, marks, (i) => {
        const long = i % 6 === 0
        b.box([long ? 0.02 : 0.009, tall * (long ? 0.62 : 0.34), 0.012], { at: [0, long ? 0 : -tall * 0.12, r + 0.028], bevel: 0.002 })
      })
      around(
        b,
        marks / 6,
        () => b.ball(0.017, { at: [0, tall * 0.02, r + 0.036], surface: 'crystal', tint: '#ffd9a0', glow: 0.75 }),
        (TAU / marks) * 3,
      )
      // Bearings where it hangs in the ring outside it.
      for (const side of [-1, 1])
        b.group({ at: [side * (r + 0.05), 0, 0], turn: [0, 0, (-side * Math.PI) / 2] }, () => {
          b.lathe(
            [
              [0.07, -0.06],
              [0.085, 0],
              [0.05, 0.03],
              [0.05, 0.07],
              [0.075, 0.09],
              [0.03, 0.13],
              [0, 0.135],
            ],
            { segments: 16 },
          )
        })
    },
    { seed, lods: false, ground: false, collide: 'none' },
  )

const heart = () =>
  makeModel(
    (b) => {
      b.ball(0.2, { surface: 'crystal', tint: '#fff0d0', glow: 1 })
      b.use({ surface: 'gold', bevel: 0.003 })
      // A cage of meridians keeps the star in.
      for (let i = 0; i < 4; i++)
        b.group({ turn: [Math.PI / 2, 0, (i / 4) * Math.PI] }, () => void b.ring(0.33, 0.009, { segments: 40, sides: 6 }))
      b.ring(0.335, 0.014, { segments: 44, sides: 6 })
      for (const side of [-1, 1])
        b.lathe(
          [
            [0.012, 0],
            [0.05, 0.02],
            [0.03, 0.07],
            [0.014, 0.1],
            [0.014, 0.46],
            [0.03, 0.5],
            [0, 0.53],
          ],
          { at: [0, side * 0.32, 0], turn: side > 0 ? 0 : [Math.PI, 0, 0], segments: 14 },
        )
    },
    { seed: 3, lods: false, ground: false, collide: 'none' },
  )

const WORLDS = [
  { r: 0.42, size: 0.05, tint: '#9fd8c8', surface: 'marble' },
  { r: 0.52, size: 0.075, tint: '#d98a4e', surface: 'sandstone' },
  { r: 0.62, size: 0.062, tint: '#5f7fe0', surface: 'marble' },
  { r: 0.73, size: 0.1, tint: '#e6c9a0', surface: 'sandstone', ring: true },
] as const
const world = (w: (typeof WORLDS)[number], seed: number) =>
  makeModel(
    (b) => {
      b.ball(w.size, { at: [0, 0, -w.r], surface: w.surface, tint: w.tint })
      b.use({ surface: 'gold', bevel: 0.002 })
      b.tube(
        [
          [0, -0.36, 0],
          [0, -0.36, -w.r * 0.7],
          [0, -0.2, -w.r],
          [0, -w.size, -w.r],
        ],
        0.008,
        { sides: 6 },
      )
      if ('ring' in w) hoop(b, w.size * 1.7, 0.05, 0.006, { at: [0, 0, -w.r], turn: [0.4, 0, 0.3] })
    },
    { seed, lods: false, ground: false, collide: 'none' },
  )

/** One blade of the skirt, hung from the waist at its origin and curving out and down. */
function petal(b: Builder, long: number, wide: number, out: number, dark: boolean) {
  const n = 14
  const m = 6
  const at = (t: number) => [-(0.26 + out * t ** 1.9), -long * (t - 0.06 * Math.sin(t * Math.PI))] as const
  const width = (t: number) =>
    wide *
    (0.32 + 0.68 * Math.sin(Math.min(1, t / 0.66) * Math.PI * 0.5)) *
    (t > 0.66 ? Math.sqrt(Math.max(0, 1 - ((t - 0.66) / 0.34) ** 1.6)) : 1)
  const point = (t: number, u: number, lift = 0): V3 => {
    const [z, y] = at(t)
    const w = width(t)
    // Folded along its middle like a leaf.
    return [u * w, y, z + Math.abs(u) ** 1.5 * w * 0.42 - lift]
  }
  const rows = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => point(i / n, (j / m) * 2 - 1)))
  b.grid(rows, { surface: 'ceramic', tint: dark ? NIGHT : ENAMEL, twoSided: true, crease: 60 })
  b.use({ surface: 'gold' })
  for (const side of [-1, 1])
    b.tube(
      Array.from({ length: n + 1 }, (_, i) => point(i / n, side, 0.004)),
      (t) => 0.007 + 0.011 * t,
      { sides: 5 },
    )
  if (dark) return
  b.tube(
    Array.from({ length: n - 2 }, (_, i) => point((i + 1) / n, 0, 0.012)),
    (t) => 0.011 * (1 - t * 0.6),
    { sides: 5 },
  )
  // Stars set in the enamel.
  for (let i = 0; i < 9; i++) {
    const t = b.rng.range(0.2, 0.92)
    const u = b.rng.range(-0.75, 0.75)
    b.ball(b.rng.range(0.005, 0.011), { at: point(t, u, 0.012), surface: 'crystal', tint: '#ffe9c4', glow: b.rng.range(0.7, 1) })
  }
}

const waist = () =>
  makeModel(
    (b) => {
      b.use({ surface: 'gold', bevel: 0.006 })
      b.lathe(
        [
          [0.05, -1.28],
          [0.09, -1.2],
          [0.05, -1.08],
          [0.13, -0.9],
          [0.16, -0.5],
          [0.24, -0.1],
          [0.34, 0],
          [0.36, 0.06],
          [0.22, 0.12],
          [0.12, 0.3],
          [0.17, 0.36],
          [0.1, 0.42],
        ],
        { segments: 32 },
      )
      around(b, 24, () => b.box([0.022, 0.07, 0.03], { at: [0, 0.03, 0.352], bevel: 0.004 }))
      around(b, 12, () => b.group({ turn: [0, 0, 0] }, () => petal(b, 0.95, 0.17, 0.3, true)), TAU / 24)
      // The point it balances on, just off the ground.
      b.ball(0.05, { at: [0, -1.33, 0], surface: 'crystal', tint: '#ffdca8', glow: 1 })
    },
    { seed: 11, lods: false, ground: false, collide: 'none' },
  )

/** Depth of a calm face at a point on the mask, in meters. */
function face(x: number, y: number): number {
  const g = (dx: number, dy: number, sx: number, sy: number) => Math.exp(-((dx / sx) ** 2) - (dy / sy) ** 2)
  const round = Math.sqrt(Math.max(0, 1 - (x / 0.235) ** 2 - ((y + 0.01) / 0.36) ** 2))
  const ax = Math.abs(x)
  const nose =
    Math.exp(-((x / 0.026) ** 2)) * clamp((0.075 - y) / 0.15, 0, 1) * (y > -0.075 ? 1 : Math.exp(-(((y + 0.075) / 0.018) ** 2))) * 0.062
  return (
    round * 0.17 +
    nose +
    g(x, y - 0.115, 0.13, 0.035) * 0.016 -
    g(ax - 0.083, y - 0.052, 0.052, 0.036) * 0.034 +
    g(ax - 0.083, y - 0.04, 0.036, 0.02) * 0.017 +
    g(ax - 0.1, y + 0.045, 0.06, 0.05) * 0.012 +
    g(x, y + 0.135, 0.045, 0.012) * 0.014 +
    g(x, y + 0.165, 0.036, 0.013) * 0.014 -
    g(x, y + 0.15, 0.05, 0.005) * 0.007 +
    g(x, y + 0.235, 0.05, 0.035) * 0.014
  )
}

const head = () =>
  makeModel(
    (b) => {
      const n = 44
      const m = 34
      const rows = Array.from({ length: n + 1 }, (_, i) => {
        const v = 1 - (i / n) * 2
        const y = v * 0.355
        const w = 0.232 * Math.sqrt(Math.max(0.0004, 1 - v * v)) * (v < 0 ? 1 - 0.2 * v * v : 1)
        return Array.from({ length: m + 1 }, (_, j): V3 => {
          const x = Math.sin(((j / m) * 2 - 1) * Math.PI * 0.5) * w
          return [-x, y, -face(x, y) - 0.03]
        })
      })
      b.grid(rows, { surface: 'ceramic', tint: IVORY, crease: 180, twoSided: true })
      const on = (x: number, y: number, lift = 0.004): V3 => [x, y, -face(x, y) - 0.03 - lift]
      b.use({ surface: 'gold', bevel: 0.002 })
      for (const s of [-1, 1]) {
        // Closed eyes, drawn in gold, and the line of a single tear below each.
        b.tube(
          Array.from({ length: 11 }, (_, i) => on(s * (0.04 + i * 0.0088), 0.036 - Math.sin((i / 10) * Math.PI) * 0.017)),
          (t) => 0.0035 + 0.0035 * Math.sin(t * Math.PI),
          { sides: 5 },
        )
        b.tube(
          Array.from({ length: 12 }, (_, i) => on(s * (0.024 + i * 0.0105), 0.103 + Math.sin((i / 11) * Math.PI * 0.72) * 0.02)),
          (t) => 0.005 * (1 - t * 0.7),
          { sides: 5 },
        )
        b.tube(
          Array.from({ length: 14 }, (_, i) => on(s * 0.084, 0.012 - i * 0.017)),
          (t) => 0.0045 * (1 - t * 0.6),
          { sides: 5 },
        )
      }
      b.tube(
        Array.from({ length: 9 }, (_, i) => on(-0.04 + i * 0.01, -0.151 - Math.cos((i / 4 - 1) * 1.2) * 0.002)),
        0.0025,
        { sides: 5 },
      )
      b.ball(0.02, { at: on(0, 0.215, 0.008), surface: 'crystal', tint: '#ffd9a0', glow: 1 })
      // The hood behind the mask.
      b.lathe(
        [
          [0.04, -0.5],
          [0.09, -0.42],
          [0.13, -0.33],
          [0.23, -0.2],
          [0.265, 0],
          [0.235, 0.2],
          [0.14, 0.34],
          [0, 0.4],
        ],
        { at: [0, 0, 0.02], scale: [1, 1, 0.82], surface: 'ceramic', tint: NIGHT, segments: 36 },
      )
      for (const y of [-0.38, -0.3]) hoop(b, y < -0.35 ? 0.118 : 0.16, 0.02, 0.022, { at: [0, y, 0.02] })
      // A rim around the face, and rays above it.
      b.tube(
        Array.from({ length: 41 }, (_, i): V3 => {
          const a = (i / 40) * TAU
          return [Math.sin(a) * 0.243, Math.cos(a) * 0.37 - 0.004, -0.02]
        }),
        0.015,
        { sides: 8, loop: false },
      )
      const rays = 11
      for (let i = 0; i < rays; i++) {
        const u = (i / (rays - 1)) * 2 - 1
        const a = u * 1.25
        const tall = (i % 2 ? 0.34 : 0.62) * (1.12 - Math.abs(u) * 0.42)
        b.group({ at: [Math.sin(a) * 0.25, Math.cos(a) * 0.37, 0], turn: [0.14, 0, -a * 0.92] }, () => {
          b.box([0.05, tall, 0.018], { from: 'base', top: [0.06, 0.4], bevel: 0.004 })
          if (i % 2 === 0) b.ball(0.014, { at: [0, tall + 0.012, 0], surface: 'crystal', tint: '#ffd9a0', glow: 0.9 })
        })
      }
    },
    { seed: 5, lods: false, ground: false, collide: 'none' },
  )

/** The great dial behind its head, standing upright and facing forward. */
const dial = () =>
  makeModel(
    (b) => {
      b.use({ surface: 'gold', bevel: 0.006 })
      b.group({ turn: [Math.PI / 2, 0, 0] }, () => {
        hoop(b, 1.42, 0.1, 0.05)
        hoop(b, 1.42, 0.05, 0.062, { surface: 'ceramic', tint: ENAMEL })
        hoop(b, 1.12, 0.03, 0.03)
        hoop(b, 0.62, 0.035, 0.03)
        around(b, 60, (i) => i % 5 && b.box([0.012, 0.03, 0.075], { at: [0, 0, 1.31], bevel: 0.002 }))
        around(b, 12, (i) => {
          const big = i % 3 === 0
          b.box([0.026, 0.026, 0.26], { at: [0, 0, 1.24], bevel: 0.004 })
          b.box([0.014, 0.016, 0.5], { at: [0, 0, 0.87], bevel: 0.003 })
          // Rays outside the rim.
          b.group({ at: [0, 0, 1.47], turn: [Math.PI / 2, 0, 0] }, () =>
            b.box([0.1, big ? 0.62 : 0.34, 0.022], { from: 'base', top: [0.04, 0.4], bevel: 0.005 }),
          )
          b.ball(big ? 0.036 : 0.022, { at: [0, 0.03, 1.42], surface: 'crystal', tint: '#ffdca8', glow: big ? 1 : 0.7 })
        })
        around(
          b,
          12,
          () =>
            b.group({ at: [0, 0, 1.47], turn: [Math.PI / 2, 0, 0] }, () =>
              b.box([0.05, 0.2, 0.016], { from: 'base', top: [0.04, 0.4], bevel: 0.004 }),
            ),
          TAU / 24,
        )
      })
    },
    { seed: 7, lods: false, ground: false, collide: 'none' },
  )
const pointer = (long: number, moon: boolean) =>
  makeModel(
    (b) => {
      b.use({ surface: moon ? 'steel' : 'gold', tint: moon ? '#cfd8ff' : '#ffffff', bevel: 0.004 })
      b.box([0.06, long, 0.016], { at: [0, -0.16, 0], from: 'base', top: [0.18, 0.5] })
      b.group({ at: [0, long * 0.66, 0], turn: [Math.PI / 2, 0, 0] }, () => {
        b.ring(moon ? 0.085 : 0.07, 0.011, { sides: 6, segments: 28 })
        b.ball(moon ? 0.05 : 0.04, { surface: 'crystal', tint: moon ? '#c9d6ff' : '#ffdca8', glow: 0.9 })
      })
    },
    { seed: 9, lods: false, ground: false, collide: 'none' },
  )

/** A crescent of plates above each shoulder. */
const mantle = (side: number) =>
  makeModel(
    (b) => {
      for (let k = 0; k < 3; k++) {
        const n = 14
        const rows = Array.from({ length: 5 }, (_, i) =>
          Array.from({ length: n + 1 }, (_, j): V3 => {
            const a = (j / n - 0.5) * 2.5
            const u = i / 4
            const r = 0.42 + k * 0.17 + u * (0.24 - k * 0.02)
            const w = Math.cos((j / n - 0.5) * Math.PI) ** 0.5
            return [
              side * (Math.cos(a) * r * 0.9 - 0.3),
              0.1 - k * 0.13 - u * u * 0.2 * w - (1 - w) * 0.05,
              Math.sin(a) * (0.36 + k * 0.05 + u * 0.1 * w),
            ]
          }),
        )
        const flip = side > 0 ? rows : rows.map((r) => [...r].reverse())
        b.grid(flip, { surface: 'ceramic', tint: k === 1 ? NIGHT : ENAMEL, twoSided: true, crease: 70 })
        b.tube(rows[4], 0.012, { surface: 'gold', sides: 6 })
        b.tube(rows[0], 0.009, { surface: 'gold', sides: 6 })
      }
    },
    { seed: 13, lods: false, ground: false, collide: 'none' },
  )

// --- hands: palm down, fingers forward, thumb toward the body ---

const FINGERS = [
  { id: 'index', x: -0.088, z: -0.2, long: 0.2, r: 0.03, fan: 0.1 },
  { id: 'middle', x: -0.03, z: -0.215, long: 0.225, r: 0.031, fan: 0.02 },
  { id: 'ring', x: 0.03, z: -0.205, long: 0.205, r: 0.029, fan: -0.07 },
  { id: 'small', x: 0.085, z: -0.18, long: 0.16, r: 0.025, fan: -0.18 },
] as const

const palm = (side: number) =>
  makeModel(
    (b) => {
      b.group(side < 0 ? { mirror: 'x' } : {}, () => {
        b.use({ surface: 'ceramic', tint: IVORY, bevel: 0.02 })
        b.box([0.25, 0.085, 0.24], { at: [0, 0, -0.08], bevel: 0.034 })
        b.box([0.18, 0.08, 0.14], { at: [0, 0.002, 0.07], bevel: 0.03 })
        b.ball(0.055, { at: [-0.09, -0.024, -0.01], squash: 0.8 })
        b.use({ surface: 'gold', bevel: 0.004 })
        for (const f of FINGERS) b.ball(f.r * 1.2, { at: [f.x, 0.004, f.z] })
        b.box([0.1, 0.012, 0.1], { at: [0, 0.046, -0.08], bevel: 0.005 })
        b.ball(0.026, { at: [0, 0.055, -0.08], surface: 'crystal', tint: '#ffdca8', glow: 1, squash: 0.7 })
        // A flared cuff.
        b.group({ at: [0, 0, 0.13], turn: [Math.PI / 2, 0, 0] }, () => {
          b.lathe(
            [
              [0.075, -0.02],
              [0.095, 0],
              [0.09, 0.05],
              [0.13, 0.2],
              [0.21, 0.36],
              [0.2, 0.365],
              [0.12, 0.2],
              [0.07, 0.05],
            ],
            { caps: false, segments: 28, surface: 'ceramic', tint: ENAMEL, crease: 60 },
          )
          hoop(b, 0.096, 0.02, 0.03, { at: [0, 0.02, 0] })
          hoop(b, 0.206, 0.018, 0.02, { at: [0, 0.362, 0] })
          around(b, 10, () => b.box([0.02, 0.16, 0.008], { at: [0, 0.44, 0.215], turn: [-0.2, 0, 0], top: [0.1, 0.4], bevel: 0.002 }))
        })
      })
    },
    { seed: 17, lods: false, ground: false, collide: 'none' },
  )
const phalanx = (long: number, r: number, tip: boolean) =>
  makeModel(
    (b) => {
      b.group({ turn: [-Math.PI / 2, 0, 0] }, () => {
        const end = tip ? 0.004 : r * 0.86
        b.lathe(
          [
            [0, -r * 0.8],
            [r * 0.8, -r * 0.4],
            [r, r * 0.4],
            [r * 0.9, long * 0.5],
            [tip ? r * 0.62 : r * 0.94, long * 0.8],
            [end, long],
            ...(tip ? [] : [[0, long + r * 0.5] as const]),
          ],
          { surface: 'ceramic', tint: IVORY, segments: 14, bevel: 0, crease: 180, caps: false },
        )
        if (tip)
          b.lathe(
            [
              [r * 0.88, long * 0.52],
              [r * 0.74, long * 0.8],
              [0.002, long * 1.22],
            ],
            { surface: 'gold', segments: 12, bevel: 0, crease: 180, caps: false },
          )
        else hoop(b, r * 0.98, 0.008, 0.016, { at: [0, long * 0.9, 0], surface: 'gold' })
      })
    },
    { seed: 19, lods: false, ground: false, collide: 'none' },
  )

// --- posing ---

interface Hand {
  at: THREE.Vector3
  /** Radians: pitch raises the fingers, yaw turns outward, roll turns the palm inward. */
  pitch: number
  yaw: number
  roll: number
  /** 0 is flat and 1 a fist. */
  curl: number
  /** The first finger alone, for pointing. */
  point: number
}
interface Stance {
  left: Hand
  right: Hand
  /** Turns per second of the rings. */
  spin: number
  /** 0 lets the rings tumble, and 1 lays them all in one plane. */
  align: number
  /** Radians that plane leans forward. 0 is flat. */
  plane: number
  /** Size of the rings. */
  size: number
  /** Meters above where it normally floats. */
  lift: number
  lean: number
  /** Brightness of the star. */
  core: number
  /** Radians the skirt opens. */
  petals: number
  /** Raises the face when positive. */
  chin: number
  dial: number
  /** Size of the dial. */
  halo: number
}

const hand = (x: number, y: number, z: number, pitch: number, yaw: number, roll: number, curl: number, point = 0): Hand => ({
  at: new THREE.Vector3(x, y, z),
  pitch,
  yaw,
  roll,
  curl,
  point,
})
/** Heights are measured from the star. x is the distance to the side for either hand. */
const REST: Stance = {
  left: hand(1.42, -0.12, -0.72, 0.1, 0.25, 0.35, 0.3),
  right: hand(1.42, -0.12, -0.72, 0.1, 0.25, 0.35, 0.3),
  spin: 0.12,
  align: 0,
  plane: 0,
  size: 1,
  lift: 0,
  lean: 0,
  core: 1,
  petals: 0,
  chin: 0,
  dial: 1,
  halo: 1,
}

type Pose = Partial<Omit<Stance, 'left' | 'right'>> & { left?: Hand; right?: Hand; both?: Hand }
/** What each act looks like, as a function of its progress and the seconds since it began. */
const acts: Record<string, (k: number, t: number) => Pose> = {
  sleep: () => ({
    both: hand(0.2, 0.34, -0.72, 1.1, -0.3, 1.35, 0.5),
    spin: 0,
    align: 1,
    plane: Math.PI / 2,
    size: 0.92,
    lift: -0.22,
    core: 0.05,
    petals: -0.12,
    chin: -0.5,
    dial: 0,
    halo: 0.8,
  }),
  awaken: (k) => ({
    both: k < 0.35 ? hand(0.5, 0.4, -0.8, 1.1, -0.2, 1.2, 0.4) : hand(1.9, 0.75, -0.3, 0.7, 0.7, -0.4, 0.05),
    spin: k * 1.2,
    align: 1 - k,
    plane: Math.PI / 2,
    size: 1 + k * 0.16,
    lift: k * 0.45,
    core: 0.1 + k * k * 2.6,
    petals: k * 0.35,
    chin: k * 0.35 - 0.2,
    dial: k * 6,
    halo: 0.8 + k * 0.3,
  }),
  clock: (k) => ({
    both: hand(1.95, -0.75, -0.1, 0, 1.45, 0.1, 0, 0),
    spin: 0.75,
    align: 1,
    plane: 0,
    size: 1.16,
    lift: 0.1,
    core: 1.7,
    petals: 0.3,
    chin: -0.1,
    dial: 14 * (k < 1 ? 1 : 0.2),
    halo: 1.08,
  }),
  collapse: (k) =>
    k < 0.96
      ? {
          both: hand(0.72 - k * 0.3, 0.05, -0.75, 0.5, -0.75, 1.25, 0.45 + k * 0.3),
          spin: 0.6 + k * 3.4,
          align: 0,
          size: 1 - k * 0.34,
          lift: k * 0.25,
          lean: -0.1,
          core: 1 - k * 0.9,
          petals: -0.16,
          chin: -0.25,
          dial: -10 * k,
          halo: 0.9,
        }
      : {
          both: hand(2.2, 0.35, -0.4, 0.3, 1.1, -0.6, 0),
          spin: 2,
          align: 0,
          size: 1.35,
          lift: 0.3,
          core: 3.4,
          petals: 0.55,
          chin: 0.3,
          halo: 1.15,
        },
  eclipse: (k) => ({
    both: hand(1.1 - k * 0.25, 2.5 + k * 0.35, -0.35, 1.35, 0.2, 2.6, 0.16),
    spin: 0.3 + k,
    align: 1,
    plane: Math.PI / 2,
    size: 1.08,
    lift: 0.25 + k * 0.35,
    lean: -0.12,
    core: 0.6,
    petals: 0.12,
    chin: 0.62,
    dial: 3,
    halo: 1.12,
  }),
  raise: (k) => ({
    both: hand(1.75, -1.1 + k * 1.9, -0.75, 0.15 + k * 0.5, 0.35, 3.0, 0.42),
    spin: 0.3,
    align: 0.4,
    plane: 0,
    size: 1,
    lift: k * 0.25,
    core: 1.4,
    petals: 0.16,
    chin: -0.12,
    dial: 2,
  }),
  zodiac: (_k, t) => ({
    both: hand(1.35 + Math.sin(t * 4.6) * 0.2, 0.8, -1.05, 0.6, 0.35, 0.5, 0.75, 1),
    spin: 0.5,
    align: 1,
    plane: 0.12,
    size: 1.24,
    lift: 0.4,
    core: 1.9,
    petals: 0.34,
    chin: 0.1,
    dial: 8,
    halo: 1.16,
  }),
  supernova: (k) => ({
    both: hand(1.5 - k * 0.42, 0.1 + k * 0.3, -0.35, 0.65, -1.05, 1.5, 0.12),
    spin: 0.5 + k * k * 4.5,
    align: 0,
    size: 1 + k * 0.42,
    lift: 0.3 + k * 0.85,
    core: 1 + k * k * 5,
    petals: k * 0.75,
    chin: 0.2 + k * 0.4,
    dial: 4 + k * 30,
    halo: 1 + k * 0.32,
  }),
  conduct: (_k, t) => {
    // One flick of the raised hand for every star.
    const beat = (t / 0.42) % 1
    return {
      right: hand(
        1.25,
        1.45 - 0.55 * Math.exp(-beat * 5),
        -0.8 - 0.35 * Math.exp(-beat * 5),
        1.05 - 1.1 * Math.exp(-beat * 5),
        0.15,
        0.2,
        0.75,
        1,
      ),
      left: hand(0.8, 0.1, -0.85, 0.5, -0.4, 1.1, 0.35),
      spin: 0.3,
      core: 1.5,
      petals: 0.1,
      chin: 0.26,
      dial: 3,
    }
  },
  tide: (k) => ({
    both: k < 0.62 ? hand(1.2, 0.85, -0.7, 0.75, 0.2, 0.1, 0.1) : hand(1.55, -1.3, -1.0, -0.15, 0.3, 0, 0),
    spin: 0.8,
    align: 0.9,
    plane: 0,
    size: 1.1,
    lift: k < 0.62 ? 0.35 : -0.18,
    core: 1.7,
    petals: k < 0.62 ? 0 : 0.5,
    chin: -0.2,
    dial: 2,
  }),
  comets: (k) => ({
    left: hand(1.0, 0.75, -1.3, 0.35, 0, 0.3, 0.05),
    right: hand(1.75, 0.9 + k * 0.3, 0.2, 1.1, 0.3, 0.4, 0.5),
    spin: 0.5,
    core: 1.8,
    size: 1.05,
    petals: 0.12,
    chin: 0.05,
    lean: 0.06,
    dial: 2,
  }),
  'moon-left': (k) => swipe(k, 1),
  'moon-right': (k) => swipe(k, -1),
  unwind: (k, t) => ({
    both: hand(1.5 + Math.sin(t * 23) * 0.08, 0.5 + Math.sin(t * 19) * 0.1, -0.5, 0.8, 0.3, -0.4, 0.55),
    spin: 1 + k * 4,
    align: 0,
    size: 1 + k * 0.2 + Math.sin(t * 31) * 0.05,
    lift: 0.3 + Math.sin(t * 27) * 0.04,
    lean: Math.sin(t * 9) * 0.08,
    core: 1.4 + k * 1.8 + Math.sin(t * 40) * 0.5,
    petals: 0.3 + Math.sin(t * 25) * 0.1,
    chin: 0.3,
    dial: -40 * k,
    halo: 1.1,
  }),
  stagger: (_k, t) => ({
    both: hand(1.15, -1.75, -0.6, -0.5, 0.2, 0.2, 0.55),
    spin: 0.05,
    align: 0.75,
    plane: 0.5 + Math.sin(t * 1.7) * 0.12,
    size: 0.94,
    lift: -0.3,
    lean: 0.24,
    core: 0.25 + Math.max(0, Math.sin(t * 13)) * 0.35,
    petals: -0.05,
    chin: -0.55,
    dial: 0.1,
    halo: 0.92,
  }),
}
/** One hand draws a crescent across the front, while the other balances it. */
function swipe(k: number, side: 1 | -1): Pose {
  const cut = k > 0.66
  const from = hand(1.9, 0.35, -0.1, 0.35, 0.9, 0.9, 0)
  const to = hand(-0.75, -0.35, -1.55, 0, -0.9, 0.9, 0)
  const other = hand(1.45, 0.2, 0.15, 0.2, 0.7, 0.2, 0.4)
  const main = cut ? to : from
  return {
    ...(side > 0 ? { right: main, left: other } : { left: main, right: other }),
    spin: 0.5,
    lean: cut ? 0.12 : -0.05,
    core: 1.6,
    petals: 0.1,
    chin: 0,
    size: 1.02,
  }
}

/** Every number of a stance as a spring, so whatever comes next starts from wherever it is now. */
class Sprung {
  private readonly springs = new Map<string, Spring>()
  get(id: string, target: number, dt: number, freq = 1.7, zeta = 0.62): number {
    let s = this.springs.get(id)
    if (!s) {
      s = new Spring(target, freq, zeta)
      this.springs.set(id, s)
    }
    s.freq = freq
    s.target = target
    return s.update(dt)
  }
  push(id: string, v: number) {
    const s = this.springs.get(id)
    if (s) s.velocity += v
  }
}

const v = new THREE.Vector3()
const ahead = new THREE.Vector3()
const q = new THREE.Quaternion()
const e = new THREE.Euler()

class OrreryBody implements BossBody {
  readonly object = new THREE.Group()
  private readonly body: RigidBody
  private readonly s = new Sprung()
  private readonly rng = new Rng(5)
  private name = 'sleep'
  private since = 0
  private seconds = Number.POSITIVE_INFINITY
  private time = 0
  /** Radians each ring has turned. */
  private readonly turned = [0, 1.1, 2.3]
  private readonly drop = new Map<string, { v: THREE.Vector3; w: THREE.Vector3 }>()
  private readonly last = new THREE.Vector3()
  private readonly drift = new THREE.Vector3()
  private hands = 0
  private hit = 0
  private readonly star: Effect
  private readonly lamp: Effect
  private readonly glow = { core: 1 }
  private fresh = true
  private readonly unhook: () => void
  private readonly ctx: BodyContext

  constructor(ctx: BodyContext, boss: Boss) {
    this.ctx = ctx
    const { game, render, vfx } = ctx
    const rings = [ringModel(1.02, 0.15, 72, 21), ringModel(0.88, 0.12, 60, 22), ringModel(0.75, 0.095, 48, 23)]
    const blade = [0, 1, 2].map((i) =>
      makeModel((b) => petal(b, 1.42, 0.24, 0.6, false), { seed: 30 + i, lods: false, ground: false, collide: 'none' }),
    )
    const parts: RigidPart[] = [
      { id: 'root', at: [0, HEART, 0] },
      { id: 'waist', parent: 'root', at: [0, -1.12, 0], model: waist() },
      ...Array.from({ length: 12 }, (_, i): RigidPart => ({ id: `petal${i}`, parent: 'waist', at: [0, 0.02, 0], model: blade[i % 3] })),
      { id: 'heart', parent: 'root', model: heart() },
      ...WORLDS.map((w, i): RigidPart => ({ id: `world${i}`, parent: 'root', model: world(w, 40 + i) })),
      { id: 'ring0', parent: 'root', model: rings[0] },
      { id: 'ring1', parent: 'ring0', model: rings[1] },
      { id: 'ring2', parent: 'ring1', model: rings[2] },
      { id: 'chest', parent: 'root', at: [0, 1.12, 0.02] },
      { id: 'mantle1', parent: 'chest', at: [0.34, 0, 0], model: mantle(1) },
      { id: 'mantle-1', parent: 'chest', at: [-0.34, 0, 0], model: mantle(-1) },
      { id: 'head', parent: 'chest', at: [0, 0.52, -0.04], model: head() },
      { id: 'dial', parent: 'chest', at: [0, 0.42, 0.5], model: dial() },
      { id: 'hour', parent: 'dial', at: [0, 0, -0.05], model: pointer(0.8, false) },
      { id: 'minute', parent: 'dial', at: [0, 0, -0.08], model: pointer(1.2, true) },
    ]
    for (const side of [1, -1]) {
      const h = side > 0 ? 'right' : 'left'
      parts.push({ id: h, parent: 'root', model: palm(side) })
      for (const f of FINGERS) {
        parts.push({ id: `${h}-${f.id}`, parent: h, at: [f.x * side, 0, f.z], model: phalanx(f.long * 0.52, f.r, false) })
        parts.push({
          id: `${h}-${f.id}-tip`,
          parent: `${h}-${f.id}`,
          at: [0, 0, -f.long * 0.52],
          model: phalanx(f.long * 0.56, f.r * 0.9, true),
        })
      }
      parts.push({ id: `${h}-thumb`, parent: h, at: [-0.12 * side, -0.02, -0.02], model: phalanx(0.11, 0.034, false) })
      parts.push({ id: `${h}-thumb-tip`, parent: `${h}-thumb`, at: [0, 0, -0.11], model: phalanx(0.12, 0.03, true) })
    }
    this.body = new RigidBody({ parts, lib: game.service('surfaces'), env: render.environment, reach: 12, traits: { rim: 0.55 } })
    this.object.add(this.body)

    const forever = { quiet: true, seconds: Number.POSITIVE_INFINITY, at: boss.at, palette: 'light' }
    const { glow } = this
    const dim = (k: number) =>
      [
        [0, k],
        [1, k],
      ] as const
    this.star = vfx.spawn(forever)
    const halo = this.star.flare({ style: 'glow', size: 2.6, glow: 0.7 }).shapes.at(-1)
    const rays = this.star.flare({ style: 'star', size: 2.2, spin: 0.06, glow: 0.8 }).shapes.at(-1)
    this.star.stream(embers, 14, undefined, { spread: 1.2, size: 0.7 }).stream(motes, 12, undefined, { spread: 2.4 })
    this.lamp = vfx.spawn(forever).light({ bright: dim(1), reach: 13, priority: 1 })
    const lamp = this.lamp.shapes.at(-1)
    this.star.tick(() => {
      const k = Math.max(0, glow.core)
      if (halo) Object.assign(halo.o, { size: 1.2 + k * 0.7, glow: 0.06 + Math.min(0.8, k * 0.17) })
      if (rays) Object.assign(rays.o, { size: 0.8 + k * 1.1, glow: 0.1 + Math.min(1.1, k * 0.26) })
      if (lamp) Object.assign(lamp.o, { bright: 0.04 + k * 0.14, reach: 10 + k * 3 })
    })
    this.unhook = game.events.on('combat:hit', (h) => {
      if (h.target !== boss.entity || h.damage <= 0) return
      this.hit = Math.min(1, this.hit + 0.35 + h.damage / 160)
      const way = h.direction ? Math.sign(h.direction.x || 1) : 1
      this.s.push('lean', -0.5)
      this.s.push('roll', way * 0.7)
      this.s.push('wobble', way * 4)
      this.s.push('size', 0.6)
    })
  }

  act(act: string | null, seconds: number) {
    if (this.name === 'fall-apart') return
    this.name = act ?? ''
    this.since = 0
    this.seconds = seconds
    if (act === 'fall-apart') this.shatter()
  }

  moment(moment: string, _seconds: number) {
    const { vfx } = this.ctx
    if (moment === 'break') {
      this.act('stagger', Number.POSITIVE_INFINITY)
      const fx = vfx.spawn({ at: this.where('heart', v), palette: 'light', seconds: 1 })
      crack(fx, 4)
      shock(fx, 5, 0.5)
      fx.burst(glints, 16, { spread: 3 }).shake(0.5, 0.5)
    } else if (moment === 'recover' && this.name === 'stagger') this.act(null, 0)
    else if (moment === 'phase' || moment === 'enrage') {
      this.s.push('size', 3)
      this.s.push('halo', 2)
      const fx = vfx.spawn({ at: this.object.position, palette: 'gold', seconds: 1.6 })
      shock(fx, 9, 0.8, { height: 1.2 })
      fx.dome({
        radius: [
          [0, 0.5],
          [1, 8, 'expoOut'],
        ],
        life: 0.7,
        erode: [
          [0, 0.1],
          [1, 1],
        ],
      })
        .rune({ design: 'dial', radius: 6, ground: true, life: 1.5 })
        .burst(embers, 60, { at: [0, HEART, 0], spread: 5, speed: 1.6 })
        .shake(0.7, 0.8)
        .flash(0.25, 0.3)
    } else if (moment === 'defeat') this.shatter()
    else if (moment === 'start' && this.name === 'sleep') this.act(null, 0)
  }

  /** Where a part is in the world. */
  where(part: string, out = new THREE.Vector3()): THREE.Vector3 {
    // Bones live in the group's space, which is offset by the render origin.
    this.object.updateWorldMatrix(true, true)
    return this.body.part[part].getWorldPosition(out).add(this.ctx.game.origin)
  }

  update(dt: number, boss: Boss) {
    const { part } = this.body
    const { t } = boss
    this.time += dt
    this.since += dt
    this.object.position.copy(t.viewPosition)
    this.object.quaternion.copy(t.viewQuaternion)
    if (this.fresh) this.last.copy(t.viewPosition)
    // How fast it's going, in its own frame, smoothed.
    v.copy(t.viewPosition).sub(this.last).divideScalar(Math.max(dt, 1e-3)).applyQuaternion(q.copy(t.viewQuaternion).invert())
    this.last.copy(t.viewPosition)
    for (const k of ['x', 'z'] as const) this.drift[k] = damp(this.drift[k], clamp(v[k], -9, 9), 5, dt)

    if (this.since > this.seconds && !['stagger', 'fall-apart', 'sleep'].includes(this.name)) this.name = ''
    if (boss.broken && this.name === '') this.act('stagger', Number.POSITIVE_INFINITY)
    const k = this.seconds > 0 && Number.isFinite(this.seconds) ? Math.min(1, this.since / this.seconds) : 0
    const pose = acts[this.name]?.(k, this.since) ?? {}
    const g = (id: Exclude<keyof Stance, 'left' | 'right'>, freq?: number, zeta?: number) =>
      this.s.get(id, pose[id] ?? REST[id], dt, freq, zeta)

    if (this.drop.size) this.fall(dt)
    else {
      const float = Math.sin(this.time * 1.3) * 0.06
      const root = part.root
      root.position.set(0, HEART + g('lift', 1.3) + float, 0)
      e.set(-g('lean') + this.drift.z * 0.022, Math.sin(this.time * 0.6) * 0.04, -this.drift.x * 0.022 + this.s.get('roll', 0, dt, 2, 0.35))
      root.quaternion.setFromEuler(e)

      const spin = g('spin', 1.1, 0.9)
      const align = clamp(g('align', 1.4, 0.8), 0, 1)
      const size = g('size', 2.4, 0.42)
      const wobble = this.s.get('wobble', 0, dt, 2.6, 0.22)
      const plane = g('plane', 1.2, 0.8)
      const rates = [1, -1.45, 2.1]
      for (let i = 0; i < 3; i++) {
        this.turned[i] += spin * rates[i] * TAU * dt
        const free = this.turned[i]
        // Out of line, every ring turns about its own bearings. In line, they all spin in one plane.
        const tilt = i === 0 ? plane : 0
        const a = (1 - align) * (i === 0 ? 1.05 + Math.sin(free * 0.31) * 0.5 : free * 0.6) + align * tilt
        e.set(
          a + wobble * 0.08 * (i + 1),
          i === 0 ? free * (1 - align * 0.4) : align * free * 0.4,
          i === 0 ? wobble * 0.1 : (1 - align) * (Math.PI / 2) * (i % 2 ? 0.6 : 1),
          'YXZ',
        )
        part[`ring${i}`].quaternion.setFromEuler(e)
      }
      part.ring0.scale.setScalar(size)
      WORLDS.forEach((_, i) => {
        const p = part[`world${i}`]
        p.rotation.y += dt * TAU * (0.09 + spin * 0.5) * (1.5 - i * 0.3)
        p.scale.setScalar(0.7 + size * 0.3)
      })
      part.heart.rotation.y -= dt * (0.5 + spin * 2)
      const core = g('core', 1.8, 0.8)
      this.glow.core = core
      part.heart.scale.setScalar(clamp(0.82 + core * 0.13, 0.6, 1.6))

      const open = g('petals', 1.8, 0.4)
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU
        // They trail behind it as it moves, and breathe a little.
        const lag = Math.sin(a) * this.drift.x * 0.035 + Math.cos(a) * this.drift.z * 0.035
        e.set(open + clamp(lag, -0.3, 0.4) + Math.sin(this.time * 1.7 + i * 1.3) * 0.025, a, 0, 'YXZ')
        part[`petal${i}`].quaternion.setFromEuler(e)
      }
      part.waist.rotation.y += dt * spin * 0.7

      const chin = g('chin', 1.5, 0.7)
      e.set(chin, Math.sin(this.time * 0.43) * 0.12, Math.sin(this.time * 0.7) * 0.03)
      part.head.quaternion.setFromEuler(e)
      for (const side of [1, -1])
        part[`mantle${side}`].rotation.z = side * (0.1 + open * 0.5 + Math.sin(this.time * 1.3 + 0.6) * 0.03 - (size - 1) * 0.4)
      this.ticking(g('dial', 1, 1), dt)
      part.dial.scale.setScalar(g('halo', 1.8, 0.4))
      this.pointer('left', -1, pose.left ?? pose.both ?? REST.left, dt)
      this.pointer('right', 1, pose.right ?? pose.both ?? REST.right, dt)
    }
    this.hit = damp(this.hit, 0, 11, dt)
    this.body.shine('#ffe2b0', this.hit * 0.5)
    this.fresh = false
    // Effects are given in world space.
    this.where('heart', v)
    this.star.move(v)
    // A light inside the rings would burn out everything near it. From above the crown it reaches the whole body.
    this.lamp.move(v.addScaledVector(yawToDir(boss.mind.motor.yaw, ahead), 1.6).setY(v.y + 2.9))
  }

  /** Clock hands move in steps when calm, and race when it's working. */
  private ticking(rate: number, dt: number) {
    const { part } = this.body
    this.hands += dt * rate
    const step = Math.floor(this.hands) + Math.min(1, (this.hands % 1) * 7)
    const at =
      Math.abs(rate) < 2
        ? step + Math.sin(Math.min(1, (this.hands % 1) * 3) * Math.PI * 3) * 0.08 * Math.exp(-(this.hands % 1) * 6)
        : this.hands
    part.minute.rotation.z = (at / 60) * TAU * 2
    part.hour.rotation.z = (at / 720) * TAU * 2 - 2.1
  }

  private pointer(id: 'left' | 'right', side: number, h: Hand, dt: number) {
    const { part } = this.body
    const p = part[id]
    const phase = side * 0.9
    const f = this.name.startsWith('moon') ? 3.4 : 1.9
    const g = (key: string, target: number, zeta = 0.55) => this.s.get(id + key, target, dt, f, zeta)
    // Every hand trails a little when the body moves.
    p.position.set(
      side * g('x', h.at.x) - this.drift.x * 0.05,
      g('y', h.at.y) + Math.sin(this.time * 1.5 + phase) * 0.05,
      g('z', h.at.z) - this.drift.z * 0.05 + Math.cos(this.time * 1.1 + phase) * 0.03,
    )
    e.set(g('pitch', h.pitch), -side * g('yaw', h.yaw), side * g('roll', h.roll), 'YXZ')
    p.quaternion.setFromEuler(e)
    const curl = g('curl', h.curl, 0.7)
    const point = g('point', h.point, 0.7)
    FINGERS.forEach((x, i) => {
      const c = curl * (i === 0 ? 1 - point : 1) + Math.sin(this.time * 1.9 + i * 0.7 + phase) * 0.03
      e.set(-c * 1.35, side * x.fan * (1 - c * 0.7), 0, 'YXZ')
      part[`${id}-${x.id}`].quaternion.setFromEuler(e)
      part[`${id}-${x.id}-tip`].rotation.x = -0.08 - c * 1.5
    })
    e.set(-0.35 - curl * 0.4, side * (0.85 - curl * 0.7), 0, 'YXZ')
    part[`${id}-thumb`].quaternion.setFromEuler(e)
    part[`${id}-thumb-tip`].rotation.x = -0.1 - curl * 0.8
  }

  // --- the end ---

  /** Let go of everything. The rings ring as they land. */
  private shatter() {
    if (this.drop.size) return
    this.name = 'fall-apart'
    const { rng } = this
    for (const id of [
      'ring0',
      'ring1',
      'ring2',
      'left',
      'right',
      'head',
      'dial',
      'mantle1',
      'mantle-1',
      ...WORLDS.map((_, i) => `world${i}`),
      ...Array.from({ length: 12 }, (_, i) => `petal${i}`),
    ]) {
      const p = this.body.part[id]
      // From here on each part moves by itself.
      this.object.updateWorldMatrix(true, true)
      this.body.attach(p)
      const a = rng.range(0, TAU)
      const speed = rng.range(0.6, 2.6)
      this.drop.set(id, {
        v: new THREE.Vector3(Math.cos(a) * speed, rng.range(1, 4), Math.sin(a) * speed),
        w: new THREE.Vector3(rng.range(-3, 3), rng.range(-3, 3), rng.range(-3, 3)),
      })
    }
    const fx = this.ctx.vfx.spawn({ at: this.where('heart', v), palette: 'light', seconds: 6 })
    fx.stream(inflow, 80, 2.4, { spread: 5, size: 1.6 })
      .flare({
        style: 'star',
        size: [
          [0, 3],
          [0.6, 12, 'quadIn'],
          [0.62, 26],
          [1, 0],
        ],
        life: 4.2,
        spin: 0.1,
      })
      .at(2.6, () => {
        crack(fx, 14)
        shock(fx, 14, 1)
        fx.dome({
          radius: [
            [0, 1],
            [1, 15, 'expoOut'],
          ],
          life: 1,
          erode: [
            [0, 0.1],
            [1, 1],
          ],
        })
          .burst(embers, 140, { spread: 10, speed: 1.8 })
          .flash(0.7, 0.8)
          .shake(1, 1)
      })
  }

  private fall(dt: number) {
    this.glow.core = damp(this.glow.core, this.since < 2.6 ? 2.5 : 0, 2, dt)
    const root = this.body.part.root
    if (this.since > 2.6) root.position.y = Math.max(1.36, root.position.y - (this.since - 2.6) * 7 * dt)
    for (const [id, d] of this.drop) {
      const p = this.body.part[id]
      // Held in the air around the dying star until it goes out.
      const free = this.since > 2.6 ? 1 : 0.06
      d.v.y -= 9.81 * free * dt
      if (free < 1) d.v.multiplyScalar(Math.exp(-1.6 * dt))
      p.position.addScaledVector(d.v, dt)
      const floor = id.startsWith('ring') || id === 'dial' ? 0.12 : 0.1
      if (p.position.y < floor) {
        p.position.y = floor
        d.v.y = Math.abs(d.v.y) > 1 ? -d.v.y * 0.32 : 0
        d.v.x *= 0.6
        d.v.z *= 0.6
        d.w.multiplyScalar(0.5)
        // Rings settle flat.
        if (id.startsWith('ring')) p.quaternion.slerp(q.setFromAxisAngle(v.set(0, 1, 0), 0), 1 - Math.exp(-7 * dt))
      }
      q.setFromEuler(e.set(d.w.x * dt, d.w.y * dt, d.w.z * dt))
      p.quaternion.premultiply(q)
    }
  }

  crumble(k: number) {
    this.body.crumble(k, (at, size) => {
      const fx = this.ctx.vfx.spawn({ at, palette: 'light', seconds: 1.4 })
      fx.burst(glints, Math.round(5 + size * 9), { spread: size * 0.8 }).burst(embers, Math.round(4 + size * 9), { spread: size })
    })
  }

  dispose() {
    this.unhook()
    this.star.stop(0.3)
    this.lamp.stop(0.3)
    this.body.dispose()
  }
}

defineBossBody('orrery', (ctx, boss) => new OrreryBody(ctx, boss))
