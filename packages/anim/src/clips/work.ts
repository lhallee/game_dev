import { smoothstep, TAU } from '@gf/core'
import { defineClip } from '../clip/clip.ts'
import type { PoseDef, V3 } from '../clip/posing.ts'

/** Work loops. Each names the moment of contact as an event, so sparks and sounds land on it. */
const s = (t: number, k = 1, p = 0) => Math.sin(TAU * (t * k + p))
const mix = (a: number, b: number, k: number) => a + (b - a) * k
const mix3 = (a: V3, b: V3, k: number): V3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)]
const LEGS = { legL: { at: [0.13, 0, 0.16], foot: [0, 10, 0] }, legR: { at: [0.15, 0, -0.14], foot: [0, 26, 0] } } satisfies PoseDef

/** Splitting wood: up over the head, straight down, work the blade free. */
defineClip({
  name: 'chop',
  length: 1.7,
  loop: true,
  grip: 'two',
  lead: 0.06,
  markers: { hit: 0.86 },
  events: [[0.86, 'chop']],
  base: { ...LEGS, armR: { hand: 'grip' }, armL: { hand: 'grip' } },
  keys: [
    [
      0,
      {
        hips: [0, -0.14, -0.02],
        turn: [22, 0, 0],
        spine: [20, 0, 0],
        head: [18, 0, 0],
        armR: { reach: [0.08, 0.86, 0.4], elbow: [0.8, -0.2, -0.6], blade: [0, 0.2, 1], edge: [0, -1, 0.2] },
        armL: { reach: [-0.05, 0.8, 0.26], elbow: [0.8, -0.2, -0.6], blade: [0, 0.2, 1], edge: [0, -1, 0.2] },
      },
    ],
    [
      0.3,
      {
        hips: [0.02, -0.08, 0],
        turn: [8, -14, 0],
        spine: [8, -10, 0],
        head: [10, 0, 0],
        armR: { reach: [0.26, 1.12, 0.26], elbow: [0.9, -0.4, -0.4], blade: [0.2, 0.8, 0.5], edge: [0, -0.5, 1] },
        armL: { reach: [0.0, 0.94, 0.27], elbow: [0.8, -0.5, -0.3], blade: [0.2, 0.8, 0.5], edge: [0, -0.5, 1] },
      },
    ],
    [
      0.62,
      {
        hips: [0, 0.0, 0.02],
        turn: [-6, 0, 0],
        spine: [-16, 0, 0],
        head: [2, 0, 0],
        armR: { reach: [0.08, 1.74, 0.06], elbow: [0.9, 0.2, 0.4], blade: [0, 0.3, -1], edge: [0, 1, 0.3] },
        armL: { reach: [-0.07, 1.68, 0.12], elbow: [0.9, 0.2, 0.4], blade: [0, 0.3, -1], edge: [0, 1, 0.3] },
        legL: { at: [0.13, 0, 0.16], foot: [8, 10, 0] },
        legR: { at: [0.15, 0, -0.14], foot: [14, 26, 0] },
      },
      'quadIn',
    ],
    [
      0.86,
      {
        hips: [0, -0.18, -0.04],
        turn: [28, 0, 0],
        spine: [26, 0, 0],
        head: [20, 0, 0],
        armR: { reach: [0.06, 0.82, 0.48], elbow: [0.8, -0.2, -0.6], blade: [0, -0.1, 1], edge: [0, -1, -0.1] },
        armL: { reach: [-0.05, 0.84, 0.33], elbow: [0.8, -0.2, -0.6], blade: [0, -0.1, 1], edge: [0, -1, -0.1] },
        ...LEGS,
      },
      'expoOut',
    ],
    [1.15, {}, 'sineInOut'],
    [
      1.4,
      {
        hips: [0, -0.17, -0.06],
        turn: [24, 0, 0],
        armR: { reach: [0.07, 0.9, 0.42], elbow: [0.8, -0.2, -0.6], blade: [0, 0.35, 1], edge: [0, -1, 0.2] },
        armL: { reach: [-0.05, 0.8, 0.29], elbow: [0.8, -0.2, -0.6], blade: [0, 0.35, 1], edge: [0, -1, 0.2] },
      },
    ],
  ],
})
/** At the anvil: the left hand holds the piece, the right strikes. */
defineClip({
  name: 'hammer',
  length: 0.95,
  loop: true,
  lead: 0.05,
  markers: { hit: 0.5 },
  events: [[0.5, 'hammer']],
  base: {
    hips: [0, -0.07, 0],
    turn: [12, -10, 0],
    spine: [12, 0, 0],
    head: [22, 4, 0],
    ...LEGS,
    armL: { reach: [0.0, 0.92, 0.42], elbow: [0.9, -0.4, -0.3], wrist: [0, 0, 0], hand: 'grip' },
    armR: { hand: 'grip' },
  },
  keys: [
    [
      0,
      { spine: [10, -4, 0], armR: { reach: [0.2, 1.08, 0.38], elbow: [0.9, -0.5, -0.3], blade: [-0.2, 0.7, 0.7], edge: [0, -0.7, 0.7] } },
    ],
    [
      0.3,
      {
        hips: [0, -0.05, -0.02],
        turn: [6, -18, 0],
        spine: [2, -12, 0],
        armR: { reach: [0.32, 1.52, 0.06], elbow: [0.9, 0.0, 0.3], blade: [0.1, 0.8, -0.6], edge: [0, 0.6, 0.8] },
      },
      'quadIn',
    ],
    [
      0.5,
      {
        hips: [0, -0.09, 0],
        turn: [15, -6, 0],
        spine: [18, 8, 0],
        armR: { reach: [0.12, 0.98, 0.4], elbow: [0.9, -0.3, -0.5], blade: [-0.25, 0.05, 1], edge: [0, -1, 0] },
      },
      'quadOut',
    ],
    [0.64, { armR: { reach: [0.14, 1.06, 0.38], elbow: [0.9, -0.3, -0.5], blade: [-0.25, 0.35, 1], edge: [0, -1, 0.2] } }],
  ],
})
/** A broom in both hands, side to side. */
defineClip({
  name: 'sweep',
  length: 1.7,
  loop: true,
  grip: 'two',
  events: [[0.25, 'sweep']],
  cycle: (t) => {
    const a = Math.cos(TAU * t)
    const l = s(t)
    const lift = Math.max(0, -l)
    return {
      hips: [0.03 * a, -0.05, 0],
      turn: [8, 12 * a - 6, 2 * a],
      spine: [14, 14 * a, 0],
      head: [22, -4 * a, 0],
      armR: {
        reach: [0.14 - 0.1 * a, 1.22, 0.24],
        elbow: [0.9, -0.5, -0.2],
        blade: [0.2 * a - 0.1, 1, -0.22 - 0.1 * lift],
        edge: [0, -0.3, 1],
        hand: 'grip',
      },
      armL: {
        reach: [0.02 + 0.16 * a, 0.92 + 0.04 * lift, 0.36],
        elbow: [0.9, -0.5, -0.3],
        blade: [0.2 * a - 0.1, 1, -0.22 - 0.1 * lift],
        edge: [0, -0.3, 1],
        hand: 'grip',
      },
      legL: { at: [0.13, 0, 0.12], foot: [0, 10, 0] },
      legR: { at: [0.13, 0, -0.12], foot: [6, 20, 0] },
    }
  },
})
/** Holding a crate or armful. Play it on the upper body while walking. */
defineClip({
  name: 'carry',
  length: 2,
  loop: true,
  cycle: (t) => ({
    hips: [0, -0.03, -0.01],
    turn: [-3, 0, 0],
    spine: [-7 + 0.6 * s(t), 0, 0],
    head: [3, 0, 0],
    arms: { reach: [0.19, 1.0 + 0.004 * s(t), 0.36], elbow: [0.8, -0.8, -0.4], wrist: [-8, 0, 70], hand: 'cup' },
    legs: { at: [0.1, 0, 0], foot: [0, 8, 0] },
  }),
})
/** Spade in, back, and over the shoulder. */
defineClip({
  name: 'dig',
  length: 2.2,
  loop: true,
  grip: 'two',
  lead: 0.08,
  markers: { hit: 0.45 },
  events: [
    [0.45, 'dig'],
    [1.5, 'toss'],
  ],
  base: { ...LEGS, armR: { hand: 'grip' }, armL: { hand: 'grip' } },
  keys: [
    [
      0,
      {
        hips: [0, -0.06, 0],
        turn: [10, 0, 0],
        spine: [12, 0, 0],
        head: [20, 0, 0],
        armR: { reach: [0.12, 1.12, 0.3], elbow: [0.9, -0.4, -0.3], blade: [0.1, 0.9, -0.35], edge: [0, -0.3, -1] },
        armL: { reach: [-0.03, 0.82, 0.42], elbow: [0.9, -0.4, -0.3], blade: [0.1, 0.9, -0.35], edge: [0, -0.3, -1] },
      },
      'quadIn',
    ],
    [
      0.45,
      {
        hips: [0, -0.18, 0.02],
        turn: [22, 0, 0],
        spine: [24, 0, 0],
        head: [24, 0, 0],
        armR: { reach: [0.12, 0.86, 0.36], elbow: [0.9, -0.2, -0.5], blade: [0.1, 0.92, -0.4], edge: [0, -0.4, -1] },
        armL: { reach: [-0.03, 0.56, 0.5], elbow: [0.9, -0.2, -0.5], blade: [0.1, 0.92, -0.4], edge: [0, -0.4, -1] },
      },
      'cubicOut',
    ],
    [
      0.85,
      {
        hips: [0, -0.24, -0.08],
        turn: [26, 0, 0],
        armR: { reach: [0.14, 0.66, 0.2], elbow: [0.9, 0, -0.7], blade: [0.1, 0.5, -0.9], edge: [0, -0.9, -0.5] },
        armL: { reach: [-0.04, 0.52, 0.46], elbow: [0.9, -0.1, -0.6], blade: [0.1, 0.5, -0.9], edge: [0, -0.9, -0.5] },
      },
    ],
    [
      1.25,
      {
        hips: [0.02, -0.12, 0],
        turn: [10, 16, 0],
        spine: [12, 14, 0],
        head: [10, 12, 0],
        armR: { reach: [0.02, 0.96, 0.26], elbow: [0.9, -0.2, -0.5], blade: [0.7, -0.1, -0.7], edge: [0, -1, 0] },
        armL: { reach: [0.2, 0.94, 0.4], elbow: [0.9, -0.4, -0.3], blade: [0.7, -0.1, -0.7], edge: [0, -1, 0] },
      },
      'quadIn',
    ],
    [
      1.5,
      {
        hips: [-0.03, -0.05, 0],
        turn: [2, 34, 0],
        spine: [2, 34, 0],
        head: [2, 40, 0],
        armR: { reach: [-0.2, 1.1, 0.24], elbow: [0.6, -0.4, 0.2], blade: [0.9, -0.5, -0.1], edge: [0.3, -0.4, -0.9] },
        armL: { reach: [0.4, 1.24, 0.14], elbow: [0.9, -0.6, -0.2], blade: [0.9, -0.5, -0.1], edge: [0.3, -0.4, -0.9] },
      },
    ],
  ],
})
/** Round and round the pot. */
defineClip({
  name: 'stir',
  length: 1.4,
  loop: true,
  cycle: (t) => {
    const x = Math.cos(TAU * t)
    const y = Math.sin(TAU * t)
    return {
      hips: [0.008 * x, -0.05, 0],
      turn: [10, 0, 0],
      spine: [16 + 1.5 * y, 2 * x, 0],
      head: [20, 0, 0],
      armR: {
        reach: [0.06 + 0.07 * x, 1.0, 0.38 + 0.07 * y],
        elbow: [0.9, -0.3, -0.3],
        blade: [0.12 * x, 1, 0.14 * y - 0.05],
        edge: [0, 0, 1],
        hand: 'grip',
      },
      armL: { reach: [0.17, 0.92, 0.32], elbow: [0.9, -0.4, -0.3], wrist: [0, 0, 0], hand: 'relaxed' },
      ...LEGS,
    }
  },
})
/** Hauling a rope hand over hand. */
defineClip({
  name: 'haul',
  length: 1.5,
  loop: true,
  events: [
    [0, 'haul'],
    [0.75, 'haul'],
  ],
  cycle: (t) => {
    const pull = (p: number) => {
      const u = (t + p) % 1
      return u < 0.6 ? smoothstep(0, 0.6, u) : 1 - smoothstep(0.6, 1, u)
    }
    const r = pull(0)
    const l = pull(0.5)
    return {
      hips: [0, -0.17, -0.1 - 0.02 * s(t, 2)],
      turn: [-8, 8 * (l - r), 0],
      spine: [6 - 5 * s(t, 2), 12 * (l - r), 0],
      head: [2, 0, 0],
      armR: {
        reach: [mix(0.02, 0.14, r), mix(1.24, 1.02, r), mix(0.6, 0.16, r)],
        elbow: [0.8, -0.5, -0.6],
        wrist: [0, 0, 0],
        hand: 'grip',
      },
      armL: {
        reach: [mix(0.02, 0.14, l), mix(1.24, 1.02, l), mix(0.6, 0.16, l)],
        elbow: [0.8, -0.5, -0.6],
        wrist: [0, 0, 0],
        hand: 'grip',
      },
      legL: { at: [0.12, 0, 0.32], foot: [-4, 8, 0] },
      legR: { at: [0.14, 0, -0.2], foot: [0, 30, 0] },
    }
  },
})
/** Kneeling to gather plants: reach, pull, into the basket. */
defineClip({
  name: 'gather',
  length: 2.4,
  loop: true,
  events: [[0.9, 'pick']],
  cycle: (t) => {
    const out = smoothstep(0.05, 0.3, t) * smoothstep(0.62, 0.42, t)
    const put = smoothstep(0.5, 0.68, t) * smoothstep(0.98, 0.82, t)
    const rest: V3 = [0.16, 0.6, 0.3]
    const a = mix3(mix3(rest, [0.08, 0.14, 0.52], out), [0.0, 0.5, 0.26], put)
    return {
      hips: [0, -0.42 - 0.05 * out, 0],
      turn: [10 + 16 * out, 0, 0],
      spine: [14 + 12 * out, 6 * out - 4 * put, 0],
      head: [26 + 8 * out, -6 * out + 8 * put, 0],
      armR: { reach: a, elbow: [0.9, 0, -0.5], wrist: [10, 0, 0], hand: out > 0.8 || put > 0.1 ? 'pinch' : 'relaxed' },
      armL: { reach: [0.12, 0.56, 0.24], elbow: [0.9, 0, -0.5], wrist: [0, 0, 60], hand: 'cup' },
      legL: { at: [0.11, 0, 0.26], foot: [0, 8, 0], knee: [0.3, 0, 1] },
      legR: { at: [0.09, 0, -0.3], foot: [62, 4, 0], knee: [0.15, -0.7, 1] },
    }
  },
})
/** Turning a crank or grindstone. */
defineClip({
  name: 'crank',
  length: 1.2,
  loop: true,
  cycle: (t) => {
    const x = Math.cos(TAU * t)
    const y = Math.sin(TAU * t)
    return {
      hips: [0, -0.1 - 0.03 * y, 0.02 * x],
      turn: [12 + 3 * x, 0, 0],
      spine: [14 - 6 * y, 6 * x, 0],
      head: [14, 0, 0],
      armR: { reach: [0.16, 1.0 + 0.15 * y, 0.36 + 0.13 * x], elbow: [0.9, -0.3, -0.5], wrist: [0, 0, 0], hand: 'grip' },
      armL: { reach: [0.16, 0.96, 0.32], elbow: [0.9, -0.3, -0.5], wrist: [-10, 0, 0], hand: 'relaxed' },
      ...LEGS,
    }
  },
})
/** Rowing, seated. */
defineClip({
  name: 'row',
  length: 2,
  loop: true,
  events: [[0.2, 'splash']],
  cycle: (t) => {
    const p = 0.5 - 0.5 * Math.cos(TAU * t)
    const up = s(t)
    return {
      hips: [0, -0.42, 0],
      turn: [16 - 34 * p, 0, 0],
      spine: [20 - 26 * p, 0, 0],
      head: [6 - 6 * p, 0, 0],
      arms: { reach: [0.17, mix(0.88, 0.94, p) + 0.06 * up, mix(0.56, 0.14, p)], elbow: [0.7, -0.4, -0.8], wrist: [0, 0, 0], hand: 'grip' },
      legs: { at: [0.13, 0.04, 0.52], foot: [-20, 6, 0], knee: [0.25, 0.8, 0.6] },
    }
  },
})
