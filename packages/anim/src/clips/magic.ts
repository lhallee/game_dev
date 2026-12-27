import { TAU } from '@gf/core'
import { defineClip } from '../clip/clip.ts'
import type { ArmPose, PoseDef, V3 } from '../clip/posing.ts'

/**
 * Casting. Loops hold a phase of the spell for as long as it takes; one-shots
 * have a `release` marker, the frame on which the spell leaves the hand.
 *
 * Right-handed casts are mirrored (`cast-point~`) for someone with a weapon in
 * the right hand. The `staff-` set does the same phases with a staff.
 */
const s = (t: number, k = 1, p = 0) => Math.sin(TAU * (t * k + p))

/** Feet apart, left foot leading, weight low. */
const ROOTED: PoseDef = {
  hips: [0, -0.12, 0],
  turn: [5, -24, 0],
  spine: [7, 8, 0],
  legL: { at: [0.1, 0, 0.26], foot: [0, 8, 0] },
  legR: { at: [0.15, 0, -0.26], foot: [8, 38, 0] },
}

/** Shaping power between the palms. */
defineClip({
  name: 'cast-gather',
  length: 2,
  loop: true,
  cycle: (t) => {
    const turn = 0.75 * s(t)
    const gap = 0.145 + 0.012 * s(t, 3)
    const c: V3 = [0.02, 1.17 + 0.012 * s(t, 1, 0.2), 0.32]
    const x = Math.sin(turn) * gap
    const y = Math.cos(turn) * gap
    return {
      ...ROOTED,
      hips: [0.008 * s(t), -0.13 + 0.007 * s(t, 2), 0],
      spine: [11 + 1.5 * s(t, 2), 14 + 3 * s(t), 0],
      head: [12, -2 + 2 * s(t), 2 * s(t, 1, 0.1)],
      armR: { reach: [c[0] + x, c[1] + y, c[2]], elbow: [1, 0.15 + 0.3 * turn, -0.25], wrist: [-8, 0, 6 - 30 * turn], hand: 'cast' },
      armL: { reach: [x - c[0], c[1] - y, c[2]], elbow: [0.7, -0.9, -0.3], wrist: [-14, 0, 66 - 26 * turn], hand: 'cast' },
    }
  },
})

/** The spell is drawn back like a bowstring, the free hand taking aim. */
const DRAWN: PoseDef = {
  hips: [0.02, -0.19, -0.06],
  turn: [2, -44, 0],
  spine: [5, -10, -3],
  head: [2, 0, 2],
  armR: { reach: [0.35, 1.27, -0.2], elbow: [0.9, 0.12, -0.9], wrist: [-46, 0, 6], hand: 'claw' },
  armL: { upper: [0.55, -0.08, 0.95], fore: [0.42, 0.1, 1], wrist: [-46, 0, 0], hand: 'open' },
  legL: { at: [0.09, 0, 0.36], foot: [0, 6, 0] },
  legR: { at: [0.15, 0, -0.33], foot: [4, 48, 0], knee: [0.3, 0, 1] },
}
defineClip({
  name: 'cast-hold',
  length: 1.4,
  loop: true,
  cycle: (t) => {
    const j = 0.004 * s(t, 9) + 0.003 * s(t, 14, 0.3)
    return {
      ...DRAWN,
      hips: [0.02, -0.19 + 0.006 * s(t), -0.06],
      spine: [5, -10 + 1.5 * s(t), -3],
      armR: { ...DRAWN.armR, reach: [0.35 + j, 1.27 - j, -0.2 + 0.01 * s(t)] },
    }
  },
})

/** Everything goes into one open palm. */
const THRUST: PoseDef = {
  hips: [0, -0.2, 0.13],
  turn: [13, 22, 0],
  spine: [5, 26, 3],
  head: [2, 0, 0],
  armR: { upper: [0.02, 0.0, 1], fore: [-0.28, 0.06, 1], wrist: [-64, 0, 0], shrug: [0, 14], hand: 'open' },
  armL: { upper: [0.75, -0.55, -0.55], fore: [0.65, -0.2, -0.15], wrist: [0, 0, 0], hand: 'claw' },
  legL: { at: [0.1, 0, 0.4], foot: [0, 5, 0] },
  legR: { at: [0.13, 0, -0.42], foot: [38, 28, 0] },
}
defineClip({
  name: 'cast-point',
  length: 0.75,
  markers: { release: 0.13 },
  lead: 0.045,
  face: 'focused',
  keys: [
    [0, DRAWN, 'quadIn'],
    [0.13, THRUST, 'cubicOut'],
    [
      0.2,
      { hips: [0, -0.2, 0.16], turn: [16, 26, 0], armR: { upper: [0.02, 0.05, 1], fore: [-0.3, 0.14, 1], wrist: [-70, 0, 0] } },
      'sineInOut',
    ],
    [0.42, { hips: [0, -0.19, 0.12], armR: { upper: [0.04, 0.02, 1], fore: [-0.22, 0.12, 1], wrist: [-58, 0, 0] } }, 'cubicInOut'],
    [
      0.75,
      {
        ...ROOTED,
        armR: { upper: [0.35, -0.9, 0.2], fore: [0.05, -0.2, 1], wrist: [0, 0, 0], shrug: [0, 0], hand: 'relaxed' },
        armL: { upper: [0.35, -0.9, 0.2], fore: [0, -0.3, 1], hand: 'relaxed' },
      },
    ],
  ],
})

/** A steady stream from both palms, pushing back hard. */
defineClip({
  name: 'cast-channel',
  length: 0.8,
  loop: true,
  face: 'focused',
  cycle: (t) => {
    const j = 0.006 * s(t, 7) + 0.004 * s(t, 11, 0.2)
    const arm = (side: number): ArmPose => ({
      reach: [0.085 + j * side, 1.29 + j, 0.5 - 0.012 * s(t, 5)],
      elbow: [0.9, -0.6, -0.2],
      wrist: [-66, 0, -14],
      shrug: [4, 12],
      hand: 'open',
    })
    return {
      ...ROOTED,
      hips: [0, -0.2 + j * 0.5, 0.05 - 0.01 * s(t, 5)],
      turn: [12, -14, 0],
      spine: [10 + 1.2 * s(t, 5), 10, 0],
      head: [5, 0, 0],
      armR: arm(1),
      armL: arm(-1),
      legL: { at: [0.11, 0, 0.36], foot: [0, 8, 0] },
      legR: { at: [0.15, 0, -0.38], foot: [26, 36, 0] },
    }
  },
})

/** Gathered low, then thrown open to the sky. */
defineClip({
  name: 'cast-sky',
  length: 1.7,
  markers: { release: 0.72 },
  lead: 0.08,
  keys: [
    [
      0,
      {
        hips: [0, -0.08, 0],
        turn: [6, 0, 0],
        spine: [8, 0, 0],
        arms: { reach: [0.16, 1.02, 0.3], elbow: [1, -0.5, -0.2], wrist: [0, 0, 80], hand: 'cup' },
        legs: { at: [0.13, 0, 0], foot: [0, 12, 0] },
      },
    ],
    [
      0.48,
      {
        hips: [0, -0.3, -0.05],
        turn: [20, 0, 0],
        spine: [26, 0, 0],
        head: [16, 0, 0],
        arms: { reach: [0.13, 0.74, 0.3], elbow: [1, -0.4, -0.3], wrist: [4, 0, 84], hand: 'cup' },
      },
      'quadIn',
    ],
    [
      0.72,
      {
        hips: [0, 0.035, 0.05],
        turn: [-3, 0, 0],
        spine: [-20, 0, 0],
        head: [-36, 0, 0],
        arms: { upper: [0.42, 1, 0.12], fore: [0.3, 1, -0.02], wrist: [-26, 0, 20], shrug: [12, 0], hand: 'open' },
        legs: { at: [0.12, 0, 0], foot: [24, 12, 0] },
      },
      'cubicOut',
    ],
    [
      1.22,
      {
        hips: [0, -0.01, 0.04],
        spine: [-17, 0, 0],
        head: [-32, 0, 0],
        arms: { upper: [0.52, 0.95, 0.08], fore: [0.42, 1, 0], wrist: [-20, 0, 20], shrug: [10, 0], hand: 'open' },
        legs: { at: [0.12, 0, 0], foot: [6, 12, 0] },
      },
      'cubicInOut',
    ],
    [
      1.7,
      {
        hips: [0, -0.05, 0],
        turn: [2, 0, 0],
        spine: [4, 0, 0],
        head: [0, 0, 0],
        arms: { upper: [0.42, -0.9, 0.1], fore: [0.3, -0.8, 0.5], wrist: [-6, 0, 10], shrug: [0, 0], hand: 'relaxed' },
        legs: { at: [0.11, 0, 0], foot: [0, 10, 0] },
      },
    ],
  ],
})
defineClip({
  name: 'cast-sky-hold',
  length: 1.6,
  loop: true,
  cycle: (t) => ({
    hips: [0, -0.01 + 0.012 * s(t), 0.04],
    turn: [-3, 2 * s(t), 0],
    spine: [-17 - 1.5 * s(t), 0, 0],
    head: [-32, 0, 0],
    armR: {
      upper: [0.5, 0.95, 0.08 + 0.04 * s(t)],
      fore: [0.4, 1, 0.06 * s(t, 1, 0.25)],
      wrist: [-20 + 4 * s(t, 2), 0, 20],
      shrug: [10, 0],
      hand: 'open',
    },
    armL: {
      upper: [0.5, 0.95, 0.08 - 0.04 * s(t)],
      fore: [0.4, 1, -0.06 * s(t, 1, 0.25)],
      wrist: [-20 - 4 * s(t, 2), 0, 20],
      shrug: [10, 0],
      hand: 'open',
    },
    legs: { at: [0.13, 0, 0], foot: [8, 12, 0] },
  }),
})

/** Up on the toes, then a palm to the earth. */
defineClip({
  name: 'cast-slam',
  length: 1.25,
  markers: { release: 0.5 },
  lead: 0.05,
  face: 'focused',
  keys: [
    [0, ROOTED],
    [
      0.3,
      {
        hips: [0, 0.03, 0],
        turn: [-8, -28, 0],
        spine: [-18, -12, 0],
        head: [-6, 0, 0],
        armR: { upper: [0.4, 0.95, -0.3], fore: [-0.05, 0.9, -0.55], wrist: [-10, 0, 0], shrug: [14, 0], hand: 'claw' },
        armL: { upper: [0.45, 0.25, 0.9], fore: [0.2, 0.7, 0.7], wrist: [-20, 0, 0], hand: 'open' },
        legL: { at: [0.12, 0.1, 0.24], foot: [24, 8, 0], knee: [0.3, 0, 1] },
        legR: { at: [0.13, 0, -0.14], foot: [34, 30, 0] },
      },
      'quadIn',
    ],
    [
      0.5,
      {
        hips: [0, -0.52, 0.02],
        turn: [34, 20, 0],
        spine: [30, 14, 0],
        head: [10, 0, 0],
        armR: { reach: [0.06, 0.09, 0.52], elbow: [0.9, 0.5, -0.1], wrist: [-72, 0, 0], shrug: [0, 14], hand: 'open' },
        armL: { upper: [0.85, 0.15, -0.6], fore: [0.7, 0.45, -0.4], wrist: [0, 0, 0], hand: 'claw' },
        legL: { at: [0.13, 0, 0.3], foot: [0, 10, 0], knee: [0.45, 0, 1] },
        legR: { at: [0.13, 0, -0.36], foot: [60, 14, 0], knee: [0.3, -0.4, 1] },
      },
      'expoOut',
    ],
    [0.82, { hips: [0, -0.54, 0.02], turn: [36, 20, 0], head: [2, 0, 0] }, 'cubicInOut'],
    [
      1.25,
      {
        ...ROOTED,
        armR: { upper: [0.35, -0.9, 0.2], fore: [0.05, -0.2, 1], wrist: [0, 0, 0], shrug: [0, 0], hand: 'relaxed' },
        armL: { upper: [0.35, -0.9, 0.2], fore: [0, -0.3, 1], hand: 'relaxed' },
      },
    ],
  ],
})

/** The whole arm draws a circle in the air, then pushes through it. */
defineClip({
  name: 'cast-circle',
  length: 1.35,
  markers: { release: 0.8 },
  lead: 0.07,
  keys: [
    [
      0,
      {
        ...ROOTED,
        turn: [6, 8, 0],
        spine: [8, 18, 0],
        head: [2, 0, 0],
        armR: { reach: [-0.2, 0.92, 0.34], elbow: [0.9, -0.4, 0], wrist: [-10, 0, 0], hand: 'two' },
        armL: { upper: [0.5, -0.8, -0.35], fore: [0.3, -0.3, 0.9], wrist: [0, 0, 0], hand: 'relaxed' },
      },
    ],
    [
      0.17,
      {
        turn: [4, 4, -3],
        spine: [4, 16, -4],
        head: [-2, 6, 0],
        armR: { reach: [-0.3, 1.34, 0.36], elbow: [0.9, -0.2, 0], wrist: [-14, 0, 0] },
      },
    ],
    [
      0.32,
      {
        hips: [0, -0.05, 0],
        turn: [0, -8, 0],
        spine: [-4, 0, 0],
        head: [-10, 0, 0],
        armR: { reach: [0.08, 1.76, 0.3], elbow: [1, 0, 0], wrist: [-18, 0, 0] },
        legR: { at: [0.15, 0, -0.24], foot: [22, 34, 0] },
      },
    ],
    [
      0.46,
      {
        hips: [0.03, -0.11, 0],
        turn: [4, -24, 3],
        spine: [4, -14, 6],
        head: [-2, -8, 0],
        armR: { reach: [0.56, 1.36, 0.16], elbow: [0.5, -0.5, -0.6], wrist: [-20, 0, 0] },
      },
    ],
    [
      0.6,
      {
        hips: [0.02, -0.2, -0.04],
        turn: [10, -32, 0],
        spine: [12, -14, 0],
        head: [4, 0, 0],
        armR: { reach: [0.36, 0.98, -0.02], elbow: [0.8, 0, -0.9], wrist: [-46, 0, 20], hand: 'claw' },
        armL: { upper: [0.4, -0.3, 0.9], fore: [0.2, 0.2, 1], wrist: [-30, 0, 0], hand: 'open' },
        legR: { at: [0.15, 0, -0.3], foot: [4, 44, 0] },
      },
      'quadIn',
    ],
    [0.8, THRUST, 'cubicOut'],
    [1.02, { hips: [0, -0.2, 0.15], turn: [15, 25, 0] }, 'cubicInOut'],
    [
      1.35,
      {
        ...ROOTED,
        armR: { upper: [0.35, -0.9, 0.2], fore: [0.05, -0.2, 1], wrist: [0, 0, 0], shrug: [0, 0], hand: 'relaxed' },
        armL: { upper: [0.35, -0.9, 0.2], fore: [0, -0.3, 1], hand: 'relaxed' },
      },
    ],
  ],
})

/** Speaking the words: two fingers at the lips, eyes lowered, everything else still. */
defineClip({
  name: 'cast-chant',
  length: 3,
  loop: true,
  face: 'gentle',
  cycle: (t) => ({
    hips: [0.006 * s(t), -0.02, 0],
    turn: [0, -6 + s(t), 0],
    spine: [3 - 1.2 * s(t), 3, 0],
    head: [9 + 1.5 * s(t, 1, -0.1), 2, 0],
    armR: { reach: [0.015, 1.33 + 0.006 * s(t), 0.21], elbow: [0.75, -0.9, 0.2], blade: [0, 0.3, 1], edge: [-0.1, 1, 0], hand: 'two' },
    armL: { reach: [0.02, 1.08 + 0.004 * s(t), 0.24], elbow: [1, -0.6, 0], wrist: [0, 0, 40], hand: 'flat' },
    legs: { at: [0.075, 0, 0], foot: [0, 8, 0] },
  }),
})

/** Hardly worth looking up for. */
defineClip({
  name: 'cast-flick',
  length: 0.55,
  markers: { release: 0.13 },
  lead: 0.03,
  keys: [
    [0, { turn: [0, -10, 0], armR: { reach: [0.2, 1.16, 0.2], elbow: [0.8, -0.8, -0.2], wrist: [34, 0, 0], hand: 'relaxed' } }, 'quadIn'],
    [
      0.13,
      { turn: [2, 4, 0], spine: [3, 8, 0], armR: { reach: [0.16, 1.27, 0.46], elbow: [0.8, -0.8, 0], wrist: [-34, 0, 0], hand: 'two' } },
      'cubicOut',
    ],
    [0.28, { armR: { reach: [0.17, 1.25, 0.45], elbow: [0.8, -0.8, 0], wrist: [-26, 0, 0] } }, 'cubicInOut'],
    [
      0.55,
      { turn: [0, 0, 0], spine: [2, 0, 0], armR: { upper: [0.26, -1, -0.02], fore: [0.1, -1, 0.3], wrist: [8, 0, 10], hand: 'relaxed' } },
    ],
  ],
})

/** A sweep of the arm from left to right, for waves and walls. */
defineClip({
  name: 'cast-wave',
  length: 0.85,
  markers: { release: 0.26 },
  lead: 0.06,
  keys: [
    [
      0,
      {
        ...ROOTED,
        turn: [6, 22, 0],
        spine: [8, 34, 0],
        head: [2, 4, 0],
        hips: [-0.03, -0.15, 0],
        armR: { reach: [-0.28, 1.2, 0.24], elbow: [0.7, -0.2, 0.6], wrist: [16, 0, 20], hand: 'cast' },
        armL: { upper: [0.5, -0.85, -0.25], fore: [0.3, -0.4, 0.8], hand: 'relaxed' },
      },
      'quadIn',
    ],
    [
      0.26,
      {
        hips: [0.02, -0.16, 0.05],
        turn: [8, -8, 0],
        spine: [6, 0, 0],
        armR: { upper: [0.5, 0, 0.95], fore: [0.38, 0.04, 1], wrist: [-38, 0, 10], hand: 'open' },
      },
      'quadOut',
    ],
    [
      0.44,
      {
        hips: [0.04, -0.13, 0.03],
        turn: [4, -34, 0],
        spine: [2, -28, 0],
        armR: { upper: [1, 0.08, 0.05], fore: [1, 0.12, -0.12], wrist: [-34, 0, 10], hand: 'open' },
      },
      'cubicInOut',
    ],
    [0.85, { ...ROOTED, armR: { upper: [0.35, -0.9, 0.2], fore: [0.05, -0.2, 1], wrist: [0, 0, 0], hand: 'relaxed' } }],
  ],
})

/** Holding a barrier: one palm out, the other hand bracing the wrist. */
defineClip({
  name: 'cast-ward',
  length: 1.2,
  loop: true,
  cycle: (t) => {
    const j = 0.003 * s(t, 8)
    return {
      ...ROOTED,
      hips: [0, -0.2 + 0.005 * s(t), 0.02],
      turn: [10, 14, 0],
      spine: [8, 18, 0],
      head: [3, 0, 0],
      armR: { reach: [0.04 + j, 1.34 + j, 0.52], elbow: [0.9, -0.7, 0], wrist: [-74, 0, 0], shrug: [4, 12], hand: 'open' },
      armL: { reach: [0.0 + j, 1.27 + j, 0.4], elbow: [0.9, -0.7, 0], wrist: [0, 0, 20], hand: 'grip' },
      legL: { at: [0.1, 0, 0.32], foot: [0, 8, 0] },
      legR: { at: [0.15, 0, -0.36], foot: [20, 38, 0] },
    }
  },
})

// --- with a staff in the right hand ---

defineClip({
  name: 'staff-gather',
  length: 2.2,
  loop: true,
  cycle: (t) => ({
    ...ROOTED,
    hips: [0.006 * s(t), -0.1 + 0.006 * s(t, 2), 0],
    turn: [3, -16, 0],
    spine: [5, 10, 0],
    head: [6, -4, 0],
    armR: {
      reach: [0.19, 1.16 + 0.014 * s(t), 0.36],
      elbow: [0.9, -0.7, -0.2],
      blade: [-0.05 + 0.05 * s(t, 1, 0.25), 1, 0.1 + 0.05 * s(t)],
      edge: [0, 0, 1],
      hand: 'grip',
    },
    armL: { reach: [0.1 + 0.03 * s(t, 1, 0.25), 1.24 + 0.04 * s(t), 0.36], elbow: [0.9, -0.7, -0.1], wrist: [-34, 0, 10], hand: 'cast' },
  }),
})
const STAFF_BACK: PoseDef = {
  ...ROOTED,
  hips: [0.02, -0.17, -0.05],
  turn: [2, -44, 0],
  spine: [4, -8, 0],
  head: [2, 0, 0],
  armR: { reach: [0.36, 1.08, -0.18], elbow: [0.7, 0, -1], blade: [-0.12, 0.2, 1], edge: [0, -1, 0.1], hand: 'grip' },
  armL: { upper: [0.5, -0.1, 0.95], fore: [0.36, 0.08, 1], wrist: [-40, 0, 0], hand: 'open' },
  legL: { at: [0.09, 0, 0.34], foot: [0, 6, 0] },
  legR: { at: [0.15, 0, -0.3], foot: [4, 46, 0] },
}
defineClip({
  name: 'staff-hold',
  length: 1.4,
  loop: true,
  cycle: (t) => ({
    ...STAFF_BACK,
    hips: [0.02, -0.17 + 0.006 * s(t), -0.05],
    spine: [4, -8 + 1.5 * s(t), 0],
    armR: { ...STAFF_BACK.armR, blade: [-0.12 + 0.006 * s(t, 9), 0.2 + 0.006 * s(t, 7), 1] },
  }),
})
defineClip({
  name: 'staff-point',
  length: 0.8,
  markers: { release: 0.13 },
  lead: 0.045,
  face: 'focused',
  keys: [
    [0, STAFF_BACK, 'quadIn'],
    [
      0.13,
      {
        hips: [0, -0.19, 0.12],
        turn: [11, 22, 0],
        spine: [4, 22, 3],
        head: [2, 0, 0],
        armR: {
          reach: [0.09, 1.31, 0.55],
          elbow: [0.8, -0.8, 0],
          blade: [-0.06, 0.3, 1],
          edge: [0, -1, 0.2],
          shrug: [0, 12],
          hand: 'grip',
        },
        armL: { upper: [0.75, -0.6, -0.5], fore: [0.6, -0.3, -0.1], wrist: [0, 0, 0], hand: 'open' },
        legL: { at: [0.1, 0, 0.38], foot: [0, 5, 0] },
        legR: { at: [0.13, 0, -0.4], foot: [34, 30, 0] },
      },
      'cubicOut',
    ],
    [
      0.22,
      { hips: [0, -0.19, 0.14], armR: { reach: [0.09, 1.34, 0.55], elbow: [0.8, -0.8, 0], blade: [-0.06, 0.42, 1], edge: [0, -1, 0.2] } },
      'sineInOut',
    ],
    [0.45, { armR: { reach: [0.1, 1.31, 0.54], elbow: [0.8, -0.8, 0], blade: [-0.06, 0.34, 1], edge: [0, -1, 0.2] } }, 'cubicInOut'],
    [
      0.8,
      {
        ...ROOTED,
        hips: [0, -0.06, 0],
        turn: [2, -20, 0],
        spine: [4, 8, 0],
        armR: {
          reach: [0.32, 1.06, 0.24],
          elbow: [0.7, -0.8, -0.3],
          blade: [0.04, 0.98, 0.14],
          edge: [0, -0.1, 1],
          shrug: [0, 0],
          hand: 'grip',
        },
        armL: { upper: [0.3, -0.92, 0.2], fore: [0.05, -0.1, 1], wrist: [-10, 0, 20], hand: 'relaxed' },
      },
    ],
  ],
})
defineClip({
  name: 'staff-channel',
  length: 0.8,
  loop: true,
  grip: 'two',
  face: 'focused',
  cycle: (t) => {
    const j = 0.006 * s(t, 7) + 0.004 * s(t, 11, 0.2)
    return {
      ...ROOTED,
      hips: [0, -0.2 + j * 0.5, 0.04 - 0.01 * s(t, 5)],
      turn: [11, -30, 0],
      spine: [8, 6, 0],
      head: [4, 0, 0],
      armR: {
        reach: [0.2, 1.05 + j, 0.02 - 0.012 * s(t, 5)],
        elbow: [0.8, 0, -1],
        blade: [-0.1, 0.24 + j, 1],
        edge: [0, -1, 0.2],
        hand: 'grip',
      },
      armL: {
        reach: [-0.12, 1.16 + j, 0.45 - 0.012 * s(t, 5)],
        elbow: [0.8, -0.8, 0],
        blade: [-0.1, 0.24 + j, 1],
        edge: [0, -1, 0.2],
        hand: 'grip',
      },
      legL: { at: [0.11, 0, 0.36], foot: [0, 8, 0] },
      legR: { at: [0.15, 0, -0.38], foot: [24, 40, 0] },
    }
  },
})
/** The staff thrust to the sky. */
defineClip({
  name: 'staff-sky',
  length: 1.6,
  markers: { release: 0.62 },
  lead: 0.07,
  keys: [
    [
      0,
      {
        ...ROOTED,
        armR: { reach: [0.3, 1.04, 0.24], elbow: [0.7, -0.8, -0.3], blade: [0.04, 0.98, 0.14], edge: [0, -0.1, 1], hand: 'grip' },
        armL: { upper: [0.35, -0.9, 0.2], fore: [0.05, -0.1, 1], hand: 'cast' },
      },
    ],
    [
      0.4,
      {
        hips: [0, -0.25, -0.03],
        turn: [14, -20, 0],
        spine: [18, 6, 0],
        head: [10, 0, 0],
        armR: { reach: [0.24, 0.84, 0.28], elbow: [0.9, -0.5, -0.4], blade: [0.02, 0.98, 0.2], edge: [0, -0.1, 1] },
      },
      'quadIn',
    ],
    [
      0.62,
      {
        hips: [0, 0.03, 0.04],
        turn: [-3, -8, 0],
        spine: [-18, 6, 0],
        head: [-32, 0, 0],
        armR: { reach: [0.17, 1.86, 0.12], elbow: [1, -0.1, 0.2], blade: [-0.05, 1, 0.05], edge: [0, 0, 1], shrug: [20, 0] },
        armL: { upper: [0.8, 0.1, -0.35], fore: [0.7, 0.4, -0.1], wrist: [-20, 0, 0], hand: 'open' },
        legL: { at: [0.1, 0, 0.18], foot: [14, 8, 0] },
        legR: { at: [0.13, 0, -0.18], foot: [26, 34, 0] },
      },
      'cubicOut',
    ],
    [
      1.12,
      {
        hips: [0, -0.01, 0.03],
        spine: [-15, 6, 0],
        head: [-28, 0, 0],
        legL: { at: [0.1, 0, 0.18], foot: [0, 8, 0] },
        legR: { at: [0.13, 0, -0.18], foot: [10, 34, 0] },
      },
      'cubicInOut',
    ],
    [
      1.6,
      {
        ...ROOTED,
        hips: [0, -0.06, 0],
        turn: [2, -20, 0],
        spine: [4, 8, 0],
        head: [0, 0, 0],
        armR: { reach: [0.32, 1.06, 0.24], elbow: [0.7, -0.8, -0.3], blade: [0.04, 0.98, 0.14], edge: [0, -0.1, 1], shrug: [0, 0] },
        armL: { upper: [0.3, -0.92, 0.2], fore: [0.05, -0.1, 1], wrist: [-10, 0, 20], hand: 'relaxed' },
      },
    ],
  ],
})
/** The butt of the staff driven into the ground. */
defineClip({
  name: 'staff-slam',
  length: 1.15,
  markers: { release: 0.42 },
  lead: 0.05,
  face: 'focused',
  grip: 'two',
  keys: [
    [
      0,
      {
        ...ROOTED,
        armR: { reach: [0.2, 1.1, 0.34], elbow: [0.9, -0.6, -0.2], blade: [0, 1, 0.08], edge: [0, 0, 1], hand: 'grip' },
        armL: { reach: [-0.12, 1.32, 0.35], elbow: [0.9, -0.6, 0], blade: [0, 1, 0.08], edge: [0, 0, 1], hand: 'grip' },
      },
    ],
    [
      0.26,
      {
        hips: [0, 0.02, 0],
        turn: [-6, -14, 0],
        spine: [-14, 0, 0],
        head: [-8, 0, 0],
        armR: { reach: [0.14, 1.5, 0.3], elbow: [1, -0.3, 0], blade: [0, 1, 0.05], edge: [0, 0, 1] },
        armL: { reach: [-0.06, 1.72, 0.3], elbow: [1, -0.3, 0], blade: [0, 1, 0.05], edge: [0, 0, 1] },
        legL: { at: [0.1, 0, 0.22], foot: [18, 8, 0] },
        legR: { at: [0.14, 0, -0.18], foot: [34, 34, 0] },
      },
      'quadIn',
    ],
    [
      0.42,
      {
        hips: [0, -0.26, 0.02],
        turn: [16, -10, 0],
        spine: [20, 6, 0],
        head: [6, 0, 0],
        armR: { reach: [0.14, 0.86, 0.42], elbow: [0.9, -0.4, -0.4], blade: [0, 1, 0.02], edge: [0, 0, 1] },
        armL: { reach: [-0.06, 1.08, 0.42], elbow: [0.9, -0.4, -0.2], blade: [0, 1, 0.02], edge: [0, 0, 1] },
        legL: { at: [0.13, 0, 0.26], foot: [0, 10, 0], knee: [0.3, 0, 1] },
        legR: { at: [0.15, 0, -0.26], foot: [12, 40, 0], knee: [0.3, 0, 1] },
      },
      'expoOut',
    ],
    [0.75, {}, 'cubicInOut'],
    [
      1.15,
      {
        ...ROOTED,
        hips: [0, -0.06, 0],
        turn: [2, -20, 0],
        spine: [4, 8, 0],
        head: [0, 0, 0],
        armR: { reach: [0.32, 1.06, 0.24], elbow: [0.7, -0.8, -0.3], blade: [0.04, 0.98, 0.14], edge: [0, -0.1, 1] },
        armL: { upper: [0.3, -0.92, 0.2], fore: [0.05, -0.1, 1], wrist: [-10, 0, 20], hand: 'relaxed' },
      },
    ],
  ],
})
