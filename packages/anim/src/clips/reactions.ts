import { TAU } from '@gf/core'
import { defineClip } from '../clip/clip.ts'
import type { PoseDef } from '../clip/posing.ts'

/**
 * Being hit. The first pose lands within two frames, because a blow should
 * look instant; the way back is slower.
 */
const BRACED: PoseDef = {
  hips: [0, -0.08, 0],
  turn: [4, -12, 0],
  spine: [6, 6, 0],
  head: [0, 0, 0],
  arms: { upper: [0.4, -0.9, 0.15], fore: [0.1, -0.35, 0.95], wrist: [0, 0, 0], hand: 'relaxed' },
  legR: { at: [0.11, 0, -0.16], foot: [4, 20, 0] },
  legL: { at: [0.09, 0, 0.14], foot: [0, 6, 0] },
}

/** Struck from the front: head snaps back, hips stay behind. */
defineClip({
  name: 'hit-front',
  length: 0.42,
  lead: 0,
  face: 'pained',
  keys: [
    [
      0,
      {
        hips: [0, -0.07, -0.05],
        turn: [-10, -8, 0],
        spine: [-24, 6, 0],
        head: [-34, 6, 4],
        arms: { upper: [0.75, -0.6, 0.35], fore: [0.45, -0.2, 0.9], hand: 'open' },
        legR: { at: [0.13, 0, -0.26], foot: [6, 24, 0] },
        legL: { at: [0.1, 0, 0.12], foot: [-6, 6, 0] },
      },
      'cubicOut',
    ],
    [
      0.12,
      {
        hips: [0, -0.13, -0.12],
        turn: [6, -10, 0],
        spine: [10, 6, 0],
        head: [-6, 0, 2],
        arms: { upper: [0.6, -0.75, 0.3], fore: [0.2, -0.1, 0.95], hand: 'claw' },
      },
      'cubicInOut',
    ],
    [0.42, BRACED],
  ],
})
/** Struck from behind: chest driven forward, arms left behind. */
defineClip({
  name: 'hit-back',
  length: 0.42,
  lead: 0,
  face: 'pained',
  keys: [
    [
      0,
      {
        hips: [0, -0.08, 0.08],
        turn: [16, 6, 0],
        spine: [-26, -4, 0],
        head: [-22, 0, 0],
        arms: { upper: [0.75, -0.5, -0.75], fore: [0.6, -0.5, -0.3], hand: 'open' },
        legL: { at: [0.1, 0, 0.3], foot: [0, 6, 0] },
        legR: { at: [0.11, 0, -0.12], foot: [30, 10, 0] },
      },
      'cubicOut',
    ],
    [
      0.14,
      {
        hips: [0, -0.17, 0.12],
        turn: [26, 4, 0],
        spine: [14, -4, 0],
        head: [8, 0, 0],
        arms: { upper: [0.6, -0.8, 0.2], fore: [0.3, -0.4, 0.85], hand: 'claw' },
      },
      'cubicInOut',
    ],
    [0.42, BRACED],
  ],
})
/** Struck on the left side: folds around the blow. Mirrored for the right. */
defineClip({
  name: 'hit-left',
  length: 0.42,
  lead: 0,
  face: 'pained',
  keys: [
    [
      0,
      {
        hips: [0.09, -0.08, 0],
        turn: [2, -14, 14],
        spine: [4, -26, -22],
        head: [4, -30, -16],
        armL: { upper: [0.35, -0.95, 0.1], fore: [-0.35, -0.2, 0.95], hand: 'claw' },
        armR: { upper: [0.9, -0.35, 0.2], fore: [0.8, 0.1, 0.5], hand: 'open' },
        legR: { at: [0.24, 0, -0.04], foot: [0, 24, 0] },
        legL: { at: [0.06, 0, 0.08], foot: [14, 0, 0] },
      },
      'cubicOut',
    ],
    [0.13, { hips: [0.12, -0.15, 0], turn: [8, -12, 4], spine: [14, -10, -8], head: [4, -8, -4] }, 'cubicInOut'],
    [0.42, BRACED],
  ],
})
/** A heavy blow: lifted off the heels, three steps to recover. */
defineClip({
  name: 'hit-heavy',
  length: 0.8,
  lead: 0,
  face: 'pained',
  keys: [
    [
      0,
      {
        hips: [0, -0.05, -0.1],
        turn: [18, -4, 0],
        spine: [40, 0, 0],
        head: [38, 0, 0],
        arms: { upper: [0.45, -0.35, 1], fore: [0.2, -0.3, 1], hand: 'open' },
        legs: { at: [0.1, 0.05, 0.2], foot: [30, 0, 0] },
      },
      'cubicOut',
    ],
    [
      0.16,
      {
        hips: [0, -0.18, -0.16],
        turn: [28, -8, 0],
        spine: [34, 4, 0],
        head: [30, 0, 0],
        armR: { upper: [0.3, -0.9, 0.35], fore: [-0.45, 0.05, 0.9], hand: 'claw' },
        armL: { upper: [0.8, -0.5, 0.1], fore: [0.6, 0, 0.6], hand: 'open' },
        legR: { at: [0.14, 0, -0.3], foot: [14, 24, 0] },
        legL: { at: [0.1, 0, 0.16], foot: [-6, 0, 0] },
      },
      'sineInOut',
    ],
    [
      0.42,
      {
        hips: [0.03, -0.24, -0.1],
        turn: [22, -16, 4],
        spine: [26, 8, -4],
        head: [12, 0, 0],
        legL: { at: [0.13, 0, 0.1], foot: [0, 8, 0] },
      },
      'cubicInOut',
    ],
    [0.8, BRACED],
  ],
})
/** Balance broken: knees give, arms hang, wide open. Loops until it ends. */
defineClip({
  name: 'stagger',
  length: 1.5,
  loop: true,
  face: 'pained',
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    const c = Math.cos(TAU * t)
    return {
      hips: [0.05 * s, -0.22 + 0.015 * c, -0.05],
      turn: [16 + 3 * c, -10 + 4 * s, 6 * s],
      spine: [28 - 4 * c, 6 - 6 * s, -5 * s],
      head: [26 + 6 * c, -4 * s, 10 * s],
      armR: { upper: [0.35 + 0.06 * s, -1, 0.05 + 0.15 * c], fore: [0.16, -1, 0.3 + 0.12 * c], wrist: [20, 0, 0], hand: 'relaxed' },
      armL: { upper: [0.4 - 0.06 * s, -1, 0.1 - 0.12 * c], fore: [0.2, -1, 0.35 - 0.1 * c], wrist: [20, 0, 0], hand: 'relaxed' },
      legR: { at: [0.15, 0, -0.16], foot: [8, 22, 0], knee: [-0.05, 0, 1] },
      legL: { at: [0.14, 0, 0.14], foot: [0, 10, 0], knee: [-0.1, 0, 1] },
    }
  },
})
defineClip({
  name: 'guard-break',
  length: 0.9,
  lead: 0,
  face: 'surprised',
  keys: [
    [
      0,
      {
        hips: [0, -0.05, -0.08],
        turn: [-8, 14, 0],
        spine: [-22, 12, 0],
        head: [-16, 0, 0],
        armR: { upper: [0.9, 0.4, -0.3], fore: [0.7, 0.75, -0.2], hand: 'open' },
        armL: { upper: [0.95, 0.1, -0.35], fore: [0.8, 0.4, 0], hand: 'open' },
        legR: { at: [0.14, 0, -0.32], foot: [10, 24, 0] },
        legL: { at: [0.1, 0, 0.08], foot: [-10, 0, 0] },
      },
      'cubicOut',
    ],
    [
      0.35,
      {
        hips: [0, -0.18, -0.1],
        turn: [6, 8, 0],
        spine: [10, 6, 0],
        head: [14, 0, 0],
        arms: { upper: [0.6, -0.8, -0.1], fore: [0.4, -0.7, 0.5], hand: 'relaxed' },
      },
      'sineInOut',
    ],
    [0.9, BRACED],
  ],
})

/** Thrown through the air. Loops until the ground arrives. */
const THROWN: PoseDef = {
  hips: [0, 0.05, 0],
  turn: [-58, 6, 6],
  spine: [22, 0, 0],
  head: [-10, 0, 0],
  arms: { upper: [0.8, 0.2, 0.7], fore: [0.5, 0.4, 0.8], hand: 'open' },
  legR: { thigh: [0.16, -0.6, 0.9], shin: [0.08, -1, 0.1], foot: [30, 0, 0] },
  legL: { thigh: [0.14, -0.8, 0.65], shin: [0.06, -1, -0.3], foot: [30, 0, 0] },
}
defineClip({
  name: 'thrown',
  length: 0.8,
  loop: true,
  face: 'pained',
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    return {
      ...THROWN,
      turn: [-58 + 4 * s, 6, 6 * s],
      arms: { upper: [0.8, 0.2 + 0.14 * s, 0.7], fore: [0.5, 0.4 + 0.2 * s, 0.8], hand: 'open' },
    }
  },
})

/** Flat on the back. */
const DOWN: PoseDef = {
  hips: [0, -0.78, 0],
  turn: [-88, 8, 0],
  spine: [4, 6, 4],
  head: [-74, 24, 0],
  armR: { upper: [1, -0.5, -0.12], fore: [0.8, 0.5, -0.2], wrist: [0, 0, 60], hand: 'relaxed' },
  armL: { upper: [0.8, -0.9, -0.12], fore: [0.4, -1, -0.1], wrist: [0, 0, 40], hand: 'relaxed' },
  legR: { thigh: [0.18, -1, 0.02], shin: [0.1, -1, -0.02], foot: [40, 20, 0] },
  legL: { thigh: [0.24, -0.85, 0.6], shin: [0.02, -0.8, -0.62], foot: [28, 0, 0] },
}
defineClip({
  name: 'knockdown',
  length: 0.7,
  lead: 0,
  face: 'pained',
  plant: 0,
  keys: [
    [
      0,
      {
        hips: [0, -0.12, -0.05],
        turn: [-30, 4, 0],
        spine: [20, 0, 0],
        head: [-6, 0, 0],
        arms: { upper: [0.8, 0, 0.7], fore: [0.5, 0.2, 0.85], hand: 'open' },
        legR: { at: [0.12, 0.04, 0.3], foot: [-20, 0, 0] },
        legL: { at: [0.12, 0.12, 0.42], foot: [-10, 0, 0] },
      },
      'quadIn',
    ],
    [
      0.22,
      {
        hips: [0, -0.74, 0],
        turn: [-72, 6, 0],
        spine: [16, 0, 0],
        head: [-40, 0, 0],
        arms: { upper: [0.9, 0, 0.3], fore: [0.7, 0.4, 0.4], hand: 'open' },
        legs: { thigh: [0.14, -0.7, 0.9], shin: [0.06, -1, 0.2], foot: [20, 0, 0] },
      },
      'quadOut',
    ],
    [
      0.34,
      {
        hips: [0, -0.7, 0.02],
        turn: [-84, 7, 0],
        spine: [-4, 4, 0],
        head: [-78, 10, 0],
        legR: { thigh: [0.16, -0.8, 0.5], shin: [0.08, -1, 0.1], foot: [30, 0, 0] },
        legL: { thigh: [0.2, -0.7, 0.8], shin: [0.04, -1, -0.3], foot: [30, 0, 0] },
      },
      'quadIn',
    ],
    [0.46, { ...DOWN }, 'cubicOut'],
    [0.7, { hips: [0, -0.785, 0] }],
  ],
})
defineClip({
  name: 'down',
  length: 3,
  loop: true,
  face: 'pained',
  cycle: (t) => ({ ...DOWN, spine: [4 - 2 * Math.sin(TAU * t), 6, 4], head: [-74 + 2 * Math.sin(TAU * t - 0.6), 24, 0] }),
})
defineClip({
  name: 'get-up',
  length: 0.95,
  lead: 0.03,
  plant: 0.3,
  keys: [
    [0, DOWN, 'quadInOut'],
    [
      0.24,
      {
        hips: [0.02, -0.7, 0],
        turn: [-34, -30, 14],
        spine: [26, -10, 0],
        head: [8, -10, 0],
        armR: { reach: [0.42, 0.06, -0.36], elbow: [0.8, 0.4, -0.5], wrist: [-60, 0, 0], hand: 'flat' },
        armL: { upper: [0.7, -0.3, 0.6], fore: [0.4, 0, 0.9], hand: 'open' },
        legL: { at: [0.14, 0, 0.32], foot: [0, 6, 0], knee: [0.2, 0.7, 0.7] },
        legR: { at: [0.16, 0.02, 0.34], foot: [0, 40, 0], knee: [0.8, 0.4, 0.4] },
      },
      'sineInOut',
    ],
    [
      0.52,
      {
        hips: [0, -0.42, 0.06],
        turn: [30, -16, 0],
        spine: [24, 6, 0],
        head: [6, 0, 0],
        armR: { reach: [0.34, 0.16, 0.04], elbow: [0.9, 0.2, -0.4], wrist: [-40, 0, 0], hand: 'flat' },
        armL: { reach: [0.14, 0.52, 0.36], elbow: [0.9, 0.2, 0], wrist: [-30, 0, 0], hand: 'relaxed' },
        legL: { at: [0.12, 0, 0.24], foot: [0, 8, 0], knee: [0.3, 0, 1] },
        legR: { at: [0.12, 0, -0.24], foot: [52, 10, 0], knee: [0.2, -0.3, 1] },
      },
      'sineInOut',
    ],
    [0.95, BRACED],
  ],
})

/** To the knees, then the ground. */
defineClip({
  name: 'death',
  length: 1.7,
  lead: 0.04,
  face: 'dead',
  plant: 0.2,
  keys: [
    [
      0,
      {
        hips: [0, -0.06, -0.06],
        turn: [-6, 4, 0],
        spine: [-24, 0, 0],
        head: [-26, 0, 0],
        arms: { upper: [0.8, -0.4, 0.2], fore: [0.6, 0, 0.6], hand: 'open' },
        legR: { at: [0.12, 0, -0.2], foot: [10, 20, 0] },
        legL: { at: [0.1, 0, 0.1], foot: [0, 6, 0] },
      },
      'cubicOut',
    ],
    [
      0.28,
      {
        hips: [0, -0.16, -0.02],
        turn: [10, 0, 2],
        spine: [16, 0, 4],
        head: [30, 0, 6],
        arms: { upper: [0.35, -1, 0.05], fore: [0.18, -1, 0.3], hand: 'relaxed' },
      },
      'quadIn',
    ],
    [
      0.62,
      {
        hips: [0, -0.46, 0.04],
        turn: [-2, 0, 0],
        spine: [18, 0, 4],
        head: [36, 6, 8],
        legs: { at: [0.12, 0, -0.42], foot: [80, 8, 0], knee: [0.16, -1, 0.6] },
        arms: { upper: [0.28, -1, -0.02], fore: [0.14, -1, 0.12], hand: 'relaxed' },
      },
      'sineInOut',
    ],
    [0.86, { hips: [0, -0.47, 0.05], turn: [2, 0, 1], spine: [22, 0, 5], head: [44, 8, 8] }, 'quadIn'],
    [
      1.2,
      {
        hips: [-0.06, -0.76, 0.32],
        turn: [84, 0, 10],
        spine: [2, 4, 0],
        head: [80, 58, 0],
        armR: { upper: [0.7, 0.75, 0.12], fore: [0.4, 1, 0], wrist: [0, 0, 0], hand: 'relaxed' },
        armL: { upper: [0.5, -1, 0.05], fore: [0.25, -1, 0], wrist: [0, 0, 0], hand: 'relaxed' },
        legR: { thigh: [0.12, -1, -0.02], shin: [0.06, -1, -0.06], foot: [70, 0, 0] },
        legL: { thigh: [0.18, -1, 0.1], shin: [0.1, -1, -0.24], foot: [70, 0, 0] },
      },
      'quadOut',
    ],
    [1.7, { hips: [-0.06, -0.785, 0.32], turn: [87, 0, 8] }],
  ],
})
/** Blown off their feet, for finishing blows. */
defineClip({
  name: 'death-back',
  length: 1.2,
  lead: 0,
  face: 'dead',
  plant: 0,
  keys: [
    [
      0,
      {
        hips: [0, 0, -0.1],
        turn: [-26, 6, 0],
        spine: [30, 0, 0],
        head: [20, 0, 0],
        arms: { upper: [0.5, -0.1, 1], fore: [0.3, 0, 1], hand: 'open' },
        legs: { at: [0.12, 0.1, 0.35], foot: [20, 0, 0] },
      },
      'quadOut',
    ],
    [0.2, THROWN, 'quadIn'],
    [0.46, { hips: [0, -0.74, 0], turn: [-80, 8, 0], spine: [12, 0, 0], head: [-60, 0, 0] }, 'quadOut'],
    [0.6, { hips: [0, -0.68, 0], turn: [-86, 8, 0], spine: [-6, 0, 0], head: [-86, 10, 0] }, 'quadIn'],
    [0.76, { ...DOWN, head: [-70, 40, 6] }, 'cubicOut'],
    [1.2, {}],
  ],
})
