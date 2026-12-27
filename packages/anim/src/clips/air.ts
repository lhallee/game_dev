import { TAU } from '@gf/core'
import { defineClip } from '../clip/clip.ts'
import type { PoseDef } from '../clip/posing.ts'

/** Rising: one knee up, chest lifted, arms thrown for height. */
const RISE: PoseDef = {
  hips: [0, 0.02, 0],
  turn: [6, -6, 0],
  spine: [-6, 8, 0],
  head: [-6, 0, 0],
  legR: { thigh: [0.08, -0.3, 1], shin: [0.02, -1, -0.35], foot: [32, 0, 0] },
  legL: { thigh: [0.06, -1, -0.22], shin: [0.03, -0.9, -0.45], foot: [48, 0, 0] },
  armR: { upper: [0.65, -0.45, -0.55], fore: [0.5, -0.4, -0.25], wrist: [-10, 0, 0], hand: 'open' },
  armL: { upper: [0.55, 0.35, 0.55], fore: [0.15, 0.9, 0.5], wrist: [-10, 0, 0], hand: 'open' },
}
/** Falling: opened up, hair and cloth above, legs reaching for the ground. */
const FALL: PoseDef = {
  hips: [0, 0, 0],
  turn: [10, 5, 0],
  spine: [2, -6, 0],
  head: [16, 0, 0],
  legR: { thigh: [0.16, -1, 0.42], shin: [0.06, -1, -0.28], foot: [26, 0, 0] },
  legL: { thigh: [0.14, -1, 0.02], shin: [0.05, -0.75, -0.75], foot: [40, 0, 0] },
  armR: { upper: [0.95, 0.1, -0.2], fore: [0.65, 0.75, 0.1], wrist: [-14, 0, 0], hand: 'open' },
  armL: { upper: [0.95, 0.0, -0.05], fore: [0.7, 0.65, 0.2], wrist: [-14, 0, 0], hand: 'open' },
}

defineClip({
  name: 'jump',
  length: 0.42,
  lead: 0.03,
  keys: [
    [
      0,
      {
        hips: [0, -0.16, 0],
        turn: [16, 0, 0],
        spine: [14, 0, 0],
        arms: { upper: [0.4, -0.7, -0.8], fore: [0.2, -0.9, -0.3], hand: 'relaxed' },
        legs: { at: [0.09, 0, 0], foot: [18, 0, 0] },
      },
      'quadOut',
    ],
    [
      0.09,
      {
        hips: [0, 0.06, 0],
        turn: [4, -3, 0],
        spine: [-8, 3, 0],
        head: [-10, 0, 0],
        arms: { upper: [0.45, 0.5, 0.5], fore: [0.2, 1, 0.3], hand: 'open' },
        legs: { thigh: [0.06, -1, -0.12], shin: [0.03, -1, -0.12], foot: [62, 0, 0] },
      },
      'cubicOut',
    ],
    [0.42, RISE],
  ],
})

defineClip({
  name: 'rise',
  length: 1,
  loop: true,
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    return { ...RISE, turn: [6 + s, -6, s], legL: { ...RISE.legL, shin: [0.03, -0.9, -0.45 + 0.05 * s] } }
  },
})

defineClip({
  name: 'fall',
  length: 0.8,
  loop: true,
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    const c = Math.cos(TAU * t)
    return {
      ...FALL,
      armR: { ...FALL.armR, upper: [0.95, 0.12 + 0.08 * s, -0.2 + 0.06 * c], fore: [0.65, 0.75 + 0.1 * c, 0.1 + 0.1 * s] },
      armL: { ...FALL.armL, upper: [0.95, 0.02 - 0.08 * s, -0.05 + 0.06 * c], fore: [0.7, 0.65 - 0.1 * c, 0.2 + 0.1 * s] },
      legR: { ...FALL.legR, shin: [0.06, -1, -0.28 + 0.08 * s] },
      legL: { ...FALL.legL, shin: [0.05, -0.75, -0.75 - 0.08 * s] },
    }
  },
})

/** The second jump: a tight somersault that opens at the top. */
defineClip({
  name: 'air-jump',
  length: 0.52,
  lead: 0.015,
  keys: [
    [0, { ...RISE, turn: [0, 0, 0] }, 'linear'],
    [
      0.07,
      {
        turn: [45, 0, 0],
        spine: [34, 0, 0],
        head: [70, 0, 0],
        legs: { thigh: [0.1, 0.35, 1], shin: [0.04, -1, -0.55], foot: [35, 0, 0] },
        arms: { upper: [0.3, -0.6, 0.85], fore: [-0.15, -0.35, 0.9], hand: 'fist' },
      },
      'linear',
    ],
    [
      0.17,
      {
        turn: [150, 0, 0],
        head: [170, 0, 0],
        spine: [42, 0, 0],
        legs: { thigh: [0.12, 0.5, 1], shin: [0.04, -1, -0.45], foot: [35, 0, 0] },
      },
      'linear',
    ],
    [0.27, { turn: [255, 0, 0], head: [262, 0, 0] }, 'linear'],
    [
      0.36,
      {
        turn: [330, 0, 0],
        head: [342, 0, 0],
        spine: [16, 0, 0],
        legs: { thigh: [0.12, -0.5, 0.8], shin: [0.04, -1, -0.5], foot: [40, 0, 0] },
        arms: { upper: [0.9, -0.2, 0.3], fore: [0.8, 0.3, 0.3], hand: 'open' },
      },
      'quadOut',
    ],
    [0.52, { ...FALL, turn: [366, 0, 0], head: [368, 0, 0] }],
  ],
})

const CROUCHED: PoseDef = {
  hips: [0, -0.3, -0.05],
  turn: [20, 0, 0],
  spine: [16, 0, 0],
  head: [8, 0, 0],
  arms: { upper: [0.62, -0.7, 0.1], fore: [0.3, -0.75, 0.6], wrist: [-20, 0, 0], hand: 'open' },
  legR: { at: [0.13, 0, -0.1], foot: [22, 10, 0], knee: [0.3, 0, 1] },
  legL: { at: [0.12, 0, 0.12], foot: [4, 10, 0], knee: [0.3, 0, 1] },
}
defineClip({
  name: 'land',
  length: 0.4,
  lead: 0.02,
  keys: [
    [
      0,
      {
        hips: [0, -0.06, 0],
        turn: [8, 0, 0],
        spine: [4, 0, 0],
        arms: { upper: [0.85, 0.05, 0], fore: [0.6, 0.5, 0.3], hand: 'open' },
        legR: { at: [0.11, 0, -0.08], foot: [26, 6, 0] },
        legL: { at: [0.1, 0, 0.1], foot: [12, 6, 0] },
      },
      'quadOut',
    ],
    [
      0.075,
      {
        hips: [0, -0.19, -0.02],
        turn: [14, 0, 0],
        spine: [12, 0, 0],
        head: [4, 0, 0],
        arms: { upper: [0.6, -0.75, 0], fore: [0.35, -0.7, 0.5], hand: 'open' },
        legR: { at: [0.11, 0, -0.08], foot: [8, 8, 0] },
        legL: { at: [0.1, 0, 0.1], foot: [0, 8, 0] },
      },
      'cubicOut',
    ],
    [0.4, {}],
  ].map((k, i) =>
    i === 2
      ? ([
          0.4,
          {
            hips: [0, -0.02, 0],
            turn: [2, 0, 0],
            spine: [3, 0, 0],
            head: [0, 0, 0],
            arms: { upper: [0.28, -1, -0.02], fore: [0.12, -1, 0.3], hand: 'relaxed' },
            legR: { at: [0.09, 0, -0.04], foot: [0, 7, 0] },
            legL: { at: [0.09, 0, 0.05], foot: [0, 7, 0] },
          },
        ] as const)
      : k,
  ) as never,
})

/** From a great height: down on one knee, fist to the ground, then up. */
defineClip({
  name: 'land-heavy',
  length: 0.95,
  lead: 0.03,
  keys: [
    [
      0,
      {
        hips: [0, -0.1, 0],
        turn: [8, 0, 0],
        arms: { upper: [0.9, 0.3, 0], fore: [0.6, 0.7, 0.2], hand: 'open' },
        legs: { at: [0.12, 0, 0], foot: [20, 8, 0] },
      },
      'quadOut',
    ],
    [
      0.07,
      {
        ...CROUCHED,
        hips: [0, -0.5, -0.02],
        turn: [30, 10, 0],
        spine: [26, 8, 0],
        head: [24, 0, 0],
        legR: { at: [0.13, 0, -0.34], foot: [58, 10, 0], knee: [0.25, -0.4, 1] },
        legL: { at: [0.12, 0, 0.26], foot: [0, 12, 0], knee: [0.3, 0, 1] },
        armR: { reach: [0.12, 0.07, 0.4], elbow: [0.8, 0.4, -0.2], wrist: [0, 0, 0], hand: 'fist' },
        armL: { upper: [0.9, 0.25, -0.6], fore: [0.7, 0.5, -0.6], wrist: [0, 0, 0], hand: 'open' },
      },
      'expoOut',
    ],
    [0.42, { hips: [0, -0.53, -0.02], turn: [32, 10, 0], head: [10, 0, 0] }, 'cubicInOut'],
    [
      0.95,
      {
        hips: [0, -0.02, 0],
        turn: [2, 0, 0],
        spine: [3, 0, 0],
        head: [0, 0, 0],
        arms: { upper: [0.28, -1, -0.02], fore: [0.12, -1, 0.3], hand: 'relaxed', wrist: [8, 0, 10] },
        legR: { at: [0.09, 0, -0.06], foot: [0, 7, 0] },
        legL: { at: [0.09, 0, 0.07], foot: [0, 7, 0] },
      },
    ],
  ],
})

/** Hanging from a glider, legs trailing. */
defineClip({
  name: 'glide',
  length: 2.6,
  loop: true,
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    const c = Math.cos(TAU * t)
    return {
      hips: [0.01 * s, 0.01 * c, -0.06],
      turn: [38 + 2 * s, 2 * c, 2 * s],
      spine: [-12, 0, 0],
      head: [4, 0, 0],
      arms: { reach: [0.27, 1.76, 0.3], elbow: [1, -0.3, 0.1], wrist: [-10, 0, -40], hand: 'grip' },
      legR: { thigh: [0.06, -1, -0.02 + 0.04 * s], shin: [0.03, -0.92, -0.38], foot: [48, 0, 0] },
      legL: { thigh: [0.06, -1, 0.12 - 0.04 * s], shin: [0.03, -0.75, -0.62], foot: [48, 0, 0] },
    }
  },
})

/** Hovering, robes adrift. */
defineClip({
  name: 'hover',
  length: 3.2,
  loop: true,
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    const c = Math.cos(TAU * t)
    return {
      hips: [0, 0.03 * s, 0],
      turn: [4, 0, 1.2 * c],
      spine: [-3 - s, 0, 0],
      head: [4, 0, 0],
      arms: { upper: [0.6, -0.85, -0.05 + 0.04 * c], fore: [0.5, -0.7, 0.35 + 0.05 * s], wrist: [-22 - 5 * s, 0, 10], hand: 'open' },
      legR: { thigh: [0.05, -1, 0.3 + 0.04 * s], shin: [0.02, -1, -0.42 - 0.05 * c], foot: [55, 0, 0] },
      legL: { thigh: [0.05, -1, 0.02 - 0.03 * s], shin: [0.02, -1, -0.2 + 0.04 * c], foot: [60, 0, 0] },
    }
  },
})

/** Fast flight, body level, arms swept back. */
defineClip({
  name: 'fly',
  length: 1.6,
  loop: true,
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    return {
      hips: [0, 0.02 * s, 0],
      turn: [72 + 2 * s, 0, 2 * Math.cos(TAU * t)],
      spine: [-16, 0, 0],
      head: [16, 0, 0],
      armR: { upper: [0.4, -1, -0.35], fore: [0.24, -1, -0.24], wrist: [0, 0, 0], hand: 'flat' },
      armL: { upper: [0.4, -1, -0.35], fore: [0.24, -1, -0.24], wrist: [0, 0, 0], hand: 'flat' },
      legR: { thigh: [0.03, -1, 0.1 + 0.03 * s], shin: [0.01, -1, -0.12], foot: [64, 0, 0] },
      legL: { thigh: [0.03, -1, 0.26 - 0.03 * s], shin: [0.01, -0.85, -0.55], foot: [64, 0, 0] },
    }
  },
})

/** Pulled along by a line in the right hand. */
defineClip({
  name: 'grapple',
  length: 0.9,
  loop: true,
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    return {
      hips: [0, 0, -0.12],
      turn: [32 + 2 * s, 14, 6],
      spine: [-10, 10, 4],
      head: [-6, 0, 0],
      armR: { upper: [0.18, 0.75, 0.75], fore: [0.02, 0.8, 0.7], wrist: [0, 0, 0], shrug: [14, 10], hand: 'grip' },
      armL: { upper: [0.8, -0.45, -0.6], fore: [0.7, -0.3, -0.5], wrist: [-10, 0, 0], hand: 'open' },
      legR: { thigh: [0.08, -1, -0.1 + 0.06 * s], shin: [0.03, -0.8, -0.65], foot: [50, 0, 0] },
      legL: { thigh: [0.08, -0.65, 0.75], shin: [0.03, -1, -0.5 + 0.06 * s], foot: [45, 0, 0] },
    }
  },
})
