import { smoothstep, TAU } from '@gf/core'
import { defineClip } from '../clip/clip.ts'
import type { ArmPose, PoseDef, V3 } from '../clip/posing.ts'

/** Living in the world: talking, resting, eating, praying, dancing. */
const s = (t: number, k = 1, p = 0) => Math.sin(TAU * (t * k + p))
/** Rises, holds, and falls between a and d. */
const hold = (t: number, a: number, b: number, c: number, d: number) => smoothstep(a, b, t) * smoothstep(d, c, t)

const REST_R: ArmPose = { upper: [0.26, -1, -0.04], fore: [0.1, -1, 0.26], wrist: [8, 0, 10], hand: 'relaxed' }
const REST_L: ArmPose = { upper: [0.25, -1, -0.08], fore: [0.1, -1, 0.3], wrist: [10, 0, 14], hand: 'relaxed' }
const EASY: PoseDef = {
  hips: [0.016, -0.014, 0],
  turn: [0, -4, 1.5],
  spine: [2, 2, -1.5],
  head: [0, 0, 0],
  armR: REST_R,
  armL: REST_L,
  legR: { at: [0.08, 0, 0], foot: [0, 7, 0] },
  legL: { at: [0.105, 0, 0.05], foot: [0, 13, 0], knee: [0.2, 0, 1] },
}

/** Making a point with one hand, then the other. */
defineClip({
  name: 'talk',
  length: 4.2,
  loop: true,
  base: EASY,
  lead: 0.1,
  keys: [
    [0, {}],
    [0.45, { head: [-2, -5, 3], armR: { reach: [0.24, 1.14, 0.27], elbow: [0.8, -0.9, -0.3], wrist: [-6, 0, 62], hand: 'relaxed' } }],
    [
      0.75,
      {
        head: [5, -4, 3],
        spine: [4, 4, -1],
        armR: { reach: [0.25, 1.06, 0.34], elbow: [0.8, -0.9, -0.3], wrist: [-14, 0, 74], hand: 'relaxed' },
      },
    ],
    [1.2, { head: [0, 4, -2], armR: { reach: [0.3, 1.12, 0.3], elbow: [0.8, -0.9, -0.3], wrist: [-10, 0, 78], hand: 'open' } }],
    [
      1.65,
      {
        head: [-1, 7, -4],
        turn: [0, 2, -1],
        hips: [-0.012, -0.014, 0],
        armL: { reach: [0.26, 1.1, 0.29], elbow: [0.8, -0.9, -0.3], wrist: [-10, 0, 70], hand: 'relaxed' },
      },
    ],
    [
      2.0,
      {
        head: [6, 4, -2],
        spine: [5, 0, 1],
        armL: { reach: [0.24, 1.02, 0.34], elbow: [0.8, -0.9, -0.3], wrist: [-16, 0, 80], hand: 'open' },
      },
    ],
    [
      2.5,
      {
        head: [0, 0, 0],
        armR: { reach: [0.17, 1.02, 0.26], elbow: [0.8, -0.9, -0.3], wrist: [0, 0, 40], hand: 'relaxed' },
        armL: { reach: [0.17, 1.0, 0.27], elbow: [0.8, -0.9, -0.3], wrist: [0, 0, 40], hand: 'relaxed' },
      },
    ],
    [3.3, { ...EASY, head: [3, -3, 1] }],
    [3.7, { head: [-1, 2, -1] }],
  ],
})
/** Both hands shape the idea. */
defineClip({
  name: 'talk-explain',
  length: 3.6,
  loop: true,
  lead: 0.08,
  base: { ...EASY, spine: [5, 0, 0], arms: { reach: [0.16, 1.08, 0.31], elbow: [0.9, -0.8, -0.3], wrist: [-4, 0, 20], hand: 'relaxed' } },
  keys: [
    [0, { head: [4, 0, 0] }],
    [
      0.5,
      {
        head: [-2, -4, 2],
        armR: { reach: [0.12, 1.18, 0.34], elbow: [0.9, -0.8, -0.3], wrist: [-8, 0, 0] },
        armL: { reach: [0.12, 1.0, 0.34], elbow: [0.9, -0.8, -0.3], wrist: [-8, 0, 60] },
      },
    ],
    [
      1.0,
      {
        head: [5, 2, -1],
        armR: { reach: [0.14, 1.06, 0.36], elbow: [0.9, -0.8, -0.3], wrist: [-8, 0, 0] },
        armL: { reach: [0.14, 0.98, 0.35], elbow: [0.9, -0.8, -0.3], wrist: [-8, 0, 60] },
      },
    ],
    [1.6, { head: [-3, 5, -3], arms: { reach: [0.34, 1.14, 0.26], elbow: [0.7, -0.9, -0.3], wrist: [-20, 0, 78], hand: 'open' } }],
    [2.1, { head: [3, 0, 0], arms: { reach: [0.3, 1.06, 0.3], elbow: [0.7, -0.9, -0.3], wrist: [-14, 0, 74], hand: 'open' } }],
    [2.8, { head: [0, -3, 1], arms: { reach: [0.1, 1.1, 0.32], elbow: [0.9, -0.8, -0.3], wrist: [0, 0, 8], hand: 'relaxed' } }],
  ],
})
/** Who can say? */
defineClip({
  name: 'shrug',
  length: 1.5,
  lead: 0.05,
  keys: [
    [0, EASY],
    [
      0.35,
      {
        head: [-2, 8, 12],
        spine: [-2, 0, 0],
        arms: { reach: [0.36, 1.12, 0.18], elbow: [0.5, -0.8, -0.6], wrist: [-24, 0, 88], shrug: [22, 2], hand: 'open' },
      },
      'sineInOut',
    ],
    [
      0.85,
      { head: [2, 6, 10], arms: { reach: [0.36, 1.1, 0.18], elbow: [0.5, -0.8, -0.6], wrist: [-24, 0, 88], shrug: [20, 2], hand: 'open' } },
    ],
    [1.5, { ...EASY, arms: { shrug: [0, 0] } }],
  ],
})
defineClip({
  name: 'nod',
  length: 0.8,
  lead: 0.02,
  keys: [
    [0, EASY],
    [0.18, { head: [15, 0, 0], spine: [4, 2, -1.5] }],
    [0.38, { head: [-3, 0, 0] }],
    [0.55, { head: [8, 0, 0] }],
    [0.8, EASY],
  ],
})
defineClip({
  name: 'shake-head',
  length: 1,
  lead: 0.02,
  keys: [
    [0, EASY],
    [0.2, { head: [4, 20, 2] }],
    [0.42, { head: [4, -19, -2] }],
    [0.64, { head: [3, 12, 1] }],
    [1, EASY],
  ],
})
/** Chin in hand. */
defineClip({
  name: 'think',
  length: 4,
  loop: true,
  face: 'focused',
  cycle: (t) => ({
    ...EASY,
    hips: [0.03, -0.016 + 0.003 * s(t), 0],
    turn: [0, -4, 3],
    spine: [3 - s(t), 0, -3],
    head: [7, -10 + 3 * s(t, 1, 0.2), 6],
    armR: { reach: [0.045, 1.345 + 0.003 * s(t), 0.17], elbow: [0.5, -1, 0.1], wrist: [30, 0, 60], hand: [0.3, 0.3, 0.7, 0.8, 0.85, 0.1] },
    armL: { reach: [0.0, 1.06 + 0.003 * s(t), 0.2], elbow: [1, -0.5, 0], wrist: [10, 0, 30], hand: 'relaxed' },
  }),
})
defineClip({
  name: 'wave',
  length: 1.9,
  lead: 0.04,
  face: 'happy',
  keys: [
    [0, EASY],
    [
      0.3,
      {
        head: [-3, -4, 6],
        spine: [-1, 0, -5],
        hips: [0.03, -0.014, 0],
        armR: { reach: [0.36, 1.6, 0.14], elbow: [0.9, -0.8, 0], wrist: [-14, 16, 0], hand: 'open' },
      },
    ],
    [0.52, { armR: { reach: [0.46, 1.56, 0.14], elbow: [0.9, -0.8, 0], wrist: [-14, -26, 0] } }],
    [0.74, { armR: { reach: [0.34, 1.62, 0.14], elbow: [0.9, -0.8, 0], wrist: [-14, 24, 0] } }],
    [0.96, { armR: { reach: [0.46, 1.57, 0.14], elbow: [0.9, -0.8, 0], wrist: [-14, -26, 0] } }],
    [1.18, { armR: { reach: [0.35, 1.61, 0.14], elbow: [0.9, -0.8, 0], wrist: [-14, 22, 0] } }],
    [1.38, { armR: { reach: [0.42, 1.55, 0.15], elbow: [0.9, -0.8, 0], wrist: [-10, -6, 0] } }],
    [1.9, EASY],
  ],
})
/** A formal bow, one hand over the heart. */
defineClip({
  name: 'bow',
  length: 2.1,
  lead: 0.05,
  face: 'gentle',
  keys: [
    [0, EASY],
    [
      0.35,
      {
        hips: [0, -0.01, 0],
        turn: [0, 0, 0],
        spine: [-3, 0, 0],
        head: [-3, 0, 0],
        armR: { reach: [-0.03, 1.22, 0.19], elbow: [0.9, -0.7, 0], wrist: [12, 0, 10], hand: 'flat' },
        armL: { upper: [0.3, -1, -0.35], fore: [0.05, -1, -0.15], hand: 'relaxed' },
        legR: { at: [0.07, 0, 0], foot: [0, 9, 0] },
        legL: { at: [0.07, 0, 0], foot: [0, 9, 0] },
      },
      'sineInOut',
    ],
    [
      0.95,
      {
        hips: [0, -0.02, -0.12],
        turn: [38, 0, 0],
        spine: [20, 0, 0],
        head: [54, 0, 0],
        armR: { reach: [-0.03, 1.02, 0.49], elbow: [0.9, -0.5, -0.4], wrist: [12, 0, 10], hand: 'flat' },
      },
      'sineInOut',
    ],
    [1.35, {}, 'sineInOut'],
    [2.1, EASY],
  ],
})
/** Weight on one knee, head low. */
defineClip({
  name: 'kneel',
  length: 4,
  loop: true,
  cycle: (t) => ({
    hips: [0, -0.4 + 0.003 * s(t), 0],
    turn: [4, 0, 0],
    spine: [12 - s(t), 0, 0],
    head: [22 + s(t, 1, -0.1), 0, 0],
    armR: { reach: [0.14, 0.62, 0.32], elbow: [0.8, 0, -0.6], wrist: [-20, 0, 0], hand: 'relaxed' },
    armL: { upper: [0.3, -1, 0.02], fore: [0.1, -1, 0.2], hand: 'fist' },
    legR: { at: [0.11, 0, 0.26], foot: [0, 8, 0], knee: [0.2, 0, 1] },
    legL: { at: [0.09, 0, -0.3], foot: [62, 4, 0], knee: [0.1, -0.7, 1] },
  }),
})

/** On a seat 0.45 m high. */
const SEATED: PoseDef = {
  hips: [0, -0.4, -0.02],
  turn: [-3, 0, 0],
  spine: [6, 0, 0],
  head: [1, 0, 0],
  legs: { at: [0.11, 0, 0.4], foot: [0, 8, 0], knee: [0.15, 0.6, 1] },
  armR: { reach: [0.13, 0.62, 0.24], elbow: [0.9, 0.1, -0.7], wrist: [6, 0, -4], hand: 'relaxed' },
  armL: { reach: [0.12, 0.63, 0.27], elbow: [0.9, 0.1, -0.7], wrist: [6, 0, -4], hand: 'relaxed' },
}
defineClip({
  name: 'sit',
  length: 4.5,
  loop: true,
  seat: 0.45,
  cycle: (t) => ({ ...SEATED, spine: [6 - 1.4 * s(t), 1.5 * s(t, 1, 0.3), 0], head: [1 + s(t, 1, -0.1), 4 * s(t, 1, 0.3), s(t)] }),
})
defineClip({
  name: 'sit-down',
  length: 1,
  lead: 0.03,
  seat: 0.45,
  keys: [
    [0, EASY],
    [
      0.45,
      {
        hips: [0, -0.2, -0.1],
        turn: [26, 0, 0],
        spine: [14, 0, 0],
        head: [8, 0, 0],
        arms: { reach: [0.17, 0.68, 0.18], elbow: [0.9, 0.1, -0.7], wrist: [-10, 0, 0], hand: 'relaxed' },
        legs: { at: [0.11, 0, 0.34], foot: [0, 8, 0], knee: [0.15, 0.4, 1] },
      },
      'sineInOut',
    ],
    [0.8, { ...SEATED, hips: [0, -0.42, -0.03], turn: [2, 0, 0] }],
    [1, SEATED],
  ],
})
/** Cross-legged on the ground. */
defineClip({
  name: 'sit-ground',
  length: 4.5,
  loop: true,
  cycle: (t) => ({
    hips: [0, -0.8, 0],
    turn: [-8, 0, 0],
    spine: [20 - 1.4 * s(t), s(t, 1, 0.3), 0],
    head: [4 + s(t, 1, -0.1), 4 * s(t, 1, 0.3), 0],
    armR: { reach: [0.27, 0.26, 0.24], elbow: [0.9, 0.2, -0.5], wrist: [0, 0, 20], hand: 'relaxed' },
    armL: { reach: [0.27, 0.26, 0.24], elbow: [0.9, 0.2, -0.5], wrist: [0, 0, 20], hand: 'relaxed' },
    legR: { at: [-0.05, 0.03, 0.3], foot: [50, 60, 70], knee: [1, 0.3, 0.4], plant: 0 },
    legL: { at: [-0.05, 0.05, 0.2], foot: [50, 60, 70], knee: [1, 0.3, 0.4], plant: 0 },
  }),
})
/** Asleep on the back, one hand on the chest. */
defineClip({
  name: 'sleep',
  length: 5,
  loop: true,
  face: 'asleep',
  cycle: (t) => ({
    hips: [0, -0.8, 0],
    turn: [-90, 0, 0],
    spine: [3 - 1.6 * s(t), 0, 0],
    head: [-80, 14, 0],
    armR: { reach: [-0.02, 0.29 + 0.01 * s(t), -0.2], elbow: [1, 0.2, 0.2], wrist: [10, 0, 0], hand: 'relaxed' },
    armL: { upper: [0.5, -1, -0.06], fore: [0.3, -1, 0.02], wrist: [0, 0, 30], hand: 'relaxed' },
    legR: { thigh: [0.1, -1, 0.02], shin: [0.06, -1, 0.0], foot: [30, 16, 0] },
    legL: { thigh: [0.14, -1, 0.28], shin: [0.0, -1, -0.3], foot: [26, 10, 0] },
  }),
})

/** A cup from the table to the lips and back. The cup is in the right hand. */
defineClip({
  name: 'drink',
  length: 3.4,
  loop: true,
  cycle: (t) => {
    const up = hold(t, 0.12, 0.3, 0.62, 0.8)
    const tip = hold(t, 0.28, 0.4, 0.54, 0.64)
    const k = (a: number, b: number) => a + (b - a) * up
    return {
      ...EASY,
      spine: [2 - 4 * tip, 2, -1.5],
      head: [2 - 16 * tip, 0, 0],
      armR: {
        reach: [k(0.17, 0.035), k(1.08, 1.375 + 0.02 * tip), k(0.3, 0.215)],
        elbow: [0.8, -0.8, 0.1],
        blade: [-0.1, 1 - 0.55 * tip, 0.05 - 0.9 * tip],
        edge: [-0.4, 0, 1],
        hand: 'grip',
      },
    }
  },
})
/** Hand to mouth, then chewing. */
defineClip({
  name: 'eat',
  length: 2.8,
  loop: true,
  cycle: (t) => {
    const up = hold(t, 0.08, 0.26, 0.38, 0.56)
    const chew = hold(t, 0.4, 0.5, 0.9, 1) * s(t, 7)
    const k = (a: number, b: number) => a + (b - a) * up
    return {
      ...EASY,
      spine: [4 + 4 * up, 0, 0],
      head: [6 - 2 * up + 1.2 * chew, 2 * s(t), 0],
      armR: { reach: [k(0.12, 0.03), k(1.02, 1.36), k(0.3, 0.2)], elbow: [0.8, -0.8, 0.1], wrist: [k(0, 40), 0, 50], hand: 'pinch' },
      armL: { reach: [0.08, 1.0, 0.3], elbow: [0.8, -0.8, 0], wrist: [0, 0, 80], hand: 'cup' },
    }
  },
})
/** Palms out to the fire, then rubbed together. */
defineClip({
  name: 'warm-hands',
  length: 4,
  loop: true,
  cycle: (t) => {
    const rub = hold(t, 0.52, 0.6, 0.9, 0.98)
    const r = s(t, 13) * rub
    const k = (a: number, b: number) => a + (b - a) * rub
    const arm = (side: number): ArmPose => ({
      reach: [k(0.12, 0.022), k(0.98, 1.08), k(0.46, 0.33) + 0.028 * r * side],
      elbow: [0.8, -0.8, -0.2],
      wrist: [k(-58, 0), 0, k(0, 0)],
      hand: rub > 0.5 ? 'flat' : 'open',
    })
    return {
      hips: [0.006 * s(t), -0.05, -0.02],
      turn: [6, 0, 0],
      spine: [14 + s(t), 0, 0],
      head: [12, 3 * s(t, 1, 0.2), 0],
      armR: arm(1),
      armL: arm(-1),
      legs: { at: [0.1, 0, 0], foot: [0, 10, 0] },
    }
  },
})
/** On both knees, hands together. */
defineClip({
  name: 'pray',
  length: 4.5,
  loop: true,
  face: 'gentle',
  cycle: (t) => ({
    hips: [0, -0.61, 0.02],
    turn: [-4, 0, 0],
    spine: [14 - 1.2 * s(t), 0, 0],
    head: [26 + 1.5 * s(t, 1, -0.1), 0, 0],
    arms: { reach: [0.016, 0.585 + 0.003 * s(t), 0.235], elbow: [1, -0.35, -0.1], blade: [0, 0.25, 1], edge: [0, 1, 0.1], hand: 'flat' },
    legs: { at: [0.09, 0.02, -0.4], foot: [78, 2, 0], knee: [0.12, -0.6, 1] },
  }),
})
/** Shaking with it. */
defineClip({
  name: 'laugh',
  length: 1.6,
  loop: true,
  face: 'joy',
  cycle: (t) => {
    const j = Math.abs(s(t, 3)) * (0.7 + 0.3 * s(t))
    return {
      ...EASY,
      hips: [0.01, -0.03 - 0.008 * j, -0.01],
      spine: [-8 + 5 * j + 3 * s(t), 0, 0],
      head: [-20 + 6 * j + 5 * s(t), 6, 4],
      armR: { reach: [-0.02, 1.02 - 0.01 * j, 0.19], elbow: [0.9, -0.5, 0], wrist: [16, 0, 10], shrug: [6 * j, 4], hand: 'relaxed' },
      armL: { upper: [0.45, -0.95, 0.1], fore: [0.3, -0.7, 0.6], wrist: [0, 0, 40], shrug: [6 * j, 0], hand: 'relaxed' },
    }
  },
})
/** Face in the hands. */
defineClip({
  name: 'cry',
  length: 2.4,
  loop: true,
  face: 'crying',
  cycle: (t) => {
    const sob = Math.max(0, s(t, 3)) * hold(t, 0.05, 0.2, 0.7, 0.9)
    return {
      hips: [0, -0.03, 0],
      turn: [3, 0, 0],
      spine: [16 - 3 * sob, 2 * s(t), 0],
      head: [30 - 4 * sob, 2 * s(t), 3],
      arms: { reach: [0.05, 1.33 + 0.012 * sob, 0.235], elbow: [0.6, -1, 0.1], wrist: [16, 0, 86], shrug: [8 + 8 * sob, 6], hand: 'cup' },
      legs: { at: [0.065, 0, 0], foot: [0, -3, 0], knee: [0, 0, 1] },
    }
  },
})
/** Down on the heels with the arms over the head, shaking. */
defineClip({
  name: 'cower',
  length: 2.4,
  loop: true,
  face: 'afraid',
  cycle: (t) => {
    const shake = 0.005 * s(t, 17) + 0.004 * s(t, 23)
    // Every so often a look up between the arms, and down again.
    const peek = hold(t, 0.55, 0.62, 0.74, 0.8)
    const arm = (side: number): ArmPose => ({
      reach: [0.095 + 0.05 * peek, 1.0 + shake * side, 0.33 + 0.03 * peek],
      elbow: [0.55, -0.7, 0.75],
      // Palms on the crown, fingers toward the back of the head.
      blade: [1, 0.2, 0],
      edge: [-0.3, 0.45, -1],
      shrug: [16, 8],
      hand: 'cup',
    })
    return {
      hips: [shake, -0.47, -0.05],
      turn: [16, 2, 0],
      spine: [40 - 8 * peek, 1, 0],
      head: [26 - 34 * peek, 5 * peek, 3],
      armR: arm(1),
      armL: arm(-1),
      legR: { at: [0.1, 0, -0.1], foot: [24, 14, 0], knee: [0.12, 0, 1] },
      legL: { at: [0.09, 0, 0.14], foot: [0, 6, 0], knee: [0.05, 0, 1] },
    }
  },
})
/** Jump out of one's skin, then see that it was nothing. */
defineClip({
  name: 'startle',
  length: 1,
  base: EASY,
  lead: 0.015,
  face: 'surprised',
  keys: [
    [0, {}, 'quadOut'],
    [
      0.08,
      {
        hips: [0, 0.03, -0.09],
        turn: [-7, 12, 0],
        spine: [-13, 8, 0],
        head: [-9, -8, 0],
        arms: { reach: [0.17, 1.3, 0.27], elbow: [0.9, -0.5, -0.3], wrist: [-46, 0, 20], shrug: [16, 4], hand: 'open' },
        legR: { at: [0.1, 0, -0.18], foot: [26, 16, 0] },
        legL: { at: [0.1, 0, 0.06], foot: [8, 6, 0] },
      },
      'cubicOut',
    ],
    [
      0.3,
      {
        hips: [0, -0.05, -0.12],
        turn: [2, 14, 0],
        spine: [5, 6, 0],
        head: [2, -10, 4],
        arms: { reach: [0.15, 1.2, 0.27], elbow: [0.9, -0.7, -0.3], wrist: [-30, 0, 30], shrug: [12, 4], hand: 'open' },
        legR: { at: [0.1, 0, -0.18], foot: [4, 22, 0] },
        legL: { at: [0.1, 0, 0.06], foot: [0, 6, 0] },
      },
    ],
    [0.62, { hips: [0, -0.03, -0.1], spine: [6, 4, 0], head: [6, -6, 2] }, 'sineInOut'],
    [1, EASY],
  ],
})
defineClip({
  name: 'point',
  length: 1.7,
  lead: 0.06,
  keys: [
    [0, EASY],
    [
      0.16,
      { spine: [2, -8, -2], armR: { reach: [0.26, 1.16, 0.12], elbow: [0.8, -0.6, -0.5], wrist: [20, 0, 0], hand: 'point' } },
      'quadIn',
    ],
    [
      0.32,
      {
        spine: [4, 14, 0],
        head: [-2, -2, 0],
        armR: { upper: [0.05, 0.08, 1], fore: [-0.18, 0.12, 1], wrist: [-4, 0, 0], shrug: [0, 8], hand: 'point' },
      },
      'cubicOut',
    ],
    [1.15, { spine: [3, 11, 0], armR: { upper: [0.07, 0.05, 1], fore: [-0.16, 0.12, 1], wrist: [-4, 0, 0], hand: 'point' } }],
    [1.7, EASY],
  ],
})
/** Come here. */
defineClip({
  name: 'beckon',
  length: 1.5,
  lead: 0.04,
  keys: [
    [0, EASY],
    [0.3, { head: [-3, 0, -4], armR: { reach: [0.26, 1.2, 0.42], elbow: [0.7, -0.9, -0.2], wrist: [-26, 0, 84], hand: 'open' } }],
    [0.55, { armR: { reach: [0.24, 1.26, 0.3], elbow: [0.7, -0.9, -0.2], wrist: [40, 0, 84], hand: 'relaxed' } }],
    [0.78, { armR: { reach: [0.26, 1.2, 0.4], elbow: [0.7, -0.9, -0.2], wrist: [-22, 0, 84], hand: 'open' } }],
    [1.02, { armR: { reach: [0.24, 1.26, 0.28], elbow: [0.7, -0.9, -0.2], wrist: [42, 0, 84], hand: 'relaxed' } }],
    [1.5, EASY],
  ],
})
/** Both fists to the sky. */
defineClip({
  name: 'cheer',
  length: 1.3,
  lead: 0.04,
  face: 'happy',
  keys: [
    [0, EASY],
    [
      0.22,
      {
        hips: [0, -0.16, 0],
        turn: [12, 0, 0],
        spine: [12, 0, 0],
        head: [4, 0, 0],
        arms: { reach: [0.2, 1.08, 0.2], elbow: [0.7, -0.8, -0.4], hand: 'fist' },
        legs: { at: [0.11, 0, 0], foot: [0, 10, 0] },
      },
      'quadIn',
    ],
    [
      0.38,
      {
        hips: [0, 0.1, 0],
        turn: [-2, 0, 0],
        spine: [-12, 0, 0],
        head: [-14, 0, 0],
        arms: { upper: [0.4, 1, 0.1], fore: [0.22, 1, 0.02], shrug: [16, 0], hand: 'fist' },
        legR: { at: [0.1, 0.1, -0.06], foot: [50, 6, 0] },
        legL: { at: [0.1, 0.14, 0.04], foot: [40, 6, 0], knee: [0.1, 0, 1] },
      },
      'quadOut',
    ],
    [0.6, { hips: [0, -0.07, 0], turn: [4, 0, 0], spine: [-4, 0, 0], legs: { at: [0.11, 0, 0], foot: [0, 10, 0] } }],
    [0.9, { hips: [0, -0.02, 0], arms: { upper: [0.5, 0.85, 0.15], fore: [0.1, 1, 0.1], shrug: [10, 0], hand: 'fist' } }],
    [1.3, EASY],
  ],
})
defineClip({
  name: 'clap',
  length: 0.5,
  loop: true,
  face: 'happy',
  events: [[0.25, 'clap']],
  cycle: (t) => {
    const o = 0.5 + 0.5 * Math.cos(TAU * t)
    return {
      ...EASY,
      hips: [0.016, -0.014 - 0.004 * o, 0],
      arms: { reach: [0.02 + 0.13 * o ** 0.7, 1.16 + 0.02 * o, 0.31], elbow: [0.8, -0.8, -0.2], wrist: [-4, 0, 20], hand: 'flat' },
    }
  },
})
/** A soldier's salute. */
defineClip({
  name: 'salute',
  length: 1.6,
  lead: 0.02,
  keys: [
    [0, EASY],
    [
      0.2,
      {
        hips: [0, -0.004, 0],
        turn: [0, 0, 0],
        spine: [-4, 0, 0],
        head: [-3, 0, 0],
        armR: { reach: [-0.06, 1.24, 0.17], elbow: [1, -0.2, 0], wrist: [6, 0, 0], hand: 'fist' },
        armL: { upper: [0.14, -1, -0.02], fore: [0.05, -1, 0.06], hand: 'flat' },
        legs: { at: [0.06, 0, 0], foot: [0, 16, 0] },
      },
      'cubicOut',
    ],
    [1.1, {}, 'sineInOut'],
    [1.6, EASY],
  ],
})
/** Two bars of a folk dance: step, turn of the shoulders, clap overhead. */
defineClip({
  name: 'dance',
  length: 2,
  loop: true,
  face: 'happy',
  events: [
    [0, 'step-right'],
    [0.5, 'step-left'],
    [1, 'step-right'],
    [1.5, 'step-left'],
  ],
  cycle: (t) => {
    const beat = t * 4
    const b = 0.5 - 0.5 * Math.cos(TAU * beat)
    const side = s(t, 2)
    const open = 0.5 + 0.5 * s(t, 1, -0.1)
    const lift = (phase: number) => Math.max(0, s(t, 2, phase)) ** 1.4
    const arm = (k: number): ArmPose => {
      const o = k > 0 ? open : 1 - open
      return {
        upper: [0.75 + 0.1 * o, -0.35 + 1.05 * o, 0.25],
        fore: [0.05 + 0.25 * (1 - o), 0.15 + 0.85 * o, 0.75 - 0.6 * o],
        wrist: [-18 + 24 * side * k, 0, 20],
        hand: 'relaxed',
      }
    }
    return {
      hips: [0.05 * side, -0.075 + 0.05 * b, 0],
      turn: [2, 14 * s(t, 1), 5 * side],
      spine: [-2, -20 * s(t, 1, 0.03), -8 * side],
      head: [-3 + 4 * b, -4 * s(t, 1), 6 * side],
      armR: arm(1),
      armL: arm(-1),
      legR: { at: [0.1, 0.13 * lift(0.5), 0.1 * lift(0.5)], foot: [26 * lift(0.5), 12, 0], knee: [0.35, 0, 1] },
      legL: { at: [0.1, 0.13 * lift(0), 0.1 * lift(0)], foot: [26 * lift(0), 12, 0], knee: [0.35, 0, 1] },
    }
  },
})
/** A book open in the left hand. */
defineClip({
  name: 'read',
  length: 5,
  loop: true,
  cycle: (t) => {
    const flip = hold(t, 0.62, 0.68, 0.74, 0.82)
    return {
      ...EASY,
      spine: [6 - s(t), 0, -1],
      head: [24 + 2 * s(t, 2), 5 * s(t, 3), 0],
      armL: { reach: [0.04, 1.08 + 0.003 * s(t), 0.29], elbow: [0.8, -0.9, -0.1], wrist: [-6, 0, 78], hand: 'cup' },
      armR: {
        reach: [0.12 - 0.14 * flip, 1.05 + 0.08 * flip, 0.27],
        elbow: [0.9, -0.8, -0.1],
        wrist: [10, 0, 60 - 60 * flip],
        hand: 'pinch',
      },
    }
  },
})
/** Playing a pipe or flute held to the right. */
defineClip({
  name: 'play-flute',
  length: 3,
  loop: true,
  face: 'gentle',
  cycle: (t) => {
    const f = (p: number) => 0.18 + 0.28 * Math.max(0, s(t, 9, p))
    return {
      ...EASY,
      hips: [0.02 * s(t), -0.02, 0],
      turn: [0, 0, 3 * s(t)],
      spine: [2 + 3 * s(t, 1, 0.2), 6, -4 * s(t)],
      head: [8 + 3 * s(t, 1, 0.2), -10, 8],
      armR: {
        reach: [0.31, 1.34, 0.18],
        elbow: [0.8, -0.8, -0.4],
        blade: [-1, 0.06, 0.05],
        edge: [0, 0, 1],
        hand: [0.4, f(0), f(0.3), f(0.6), f(0.8), 0],
      },
      armL: {
        reach: [-0.09, 1.37, 0.23],
        elbow: [0.9, -0.9, 0.2],
        blade: [1, -0.06, 0.05],
        edge: [0, 0, 1],
        hand: [0.4, f(0.2), f(0.5), f(0.7), f(0.1), 0],
      },
    }
  },
})
export const SEAT: V3 = [0, 0.45, 0]
