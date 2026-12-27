import { smoothstep, TAU } from '@gf/core'
import { defineClip } from '../clip/clip.ts'
import { gaitPose } from '../clip/gait.ts'
import type { PoseDef, V3 } from '../clip/posing.ts'

const wave = (t: number, phase = 0) => Math.sin(TAU * (t + phase))
/** A pulse that is up for part of a cycle: 0 at both ends of [a, b], 1 in the middle. */
const during = (t: number, a: number, b: number) => {
  const u = (((t - a) % 1) + 1) % 1
  const w = b - a
  return u < w ? Math.sin((u / w) * Math.PI) : 0
}

// --- low to the ground ---

const LOW: PoseDef = {
  hips: [0, -0.33, -0.06],
  turn: [24, -14, 0],
  spine: [20, 6, 0],
  head: [6, 0, 0],
  armR: { upper: [0.4, -0.95, -0.1], fore: [0.05, -0.45, 1], wrist: [-10, 0, 0], hand: 'relaxed' },
  armL: { upper: [0.35, -0.9, 0.3], fore: [-0.15, -0.35, 1], wrist: [-10, 0, 0], hand: 'relaxed' },
  legR: { at: [0.13, 0, -0.17], foot: [30, 14, 0], knee: [0.25, 0, 1] },
  legL: { at: [0.11, 0, 0.17], foot: [0, 8, 0], knee: [0.3, 0, 1] },
}
defineClip({
  name: 'crouch',
  length: 3,
  loop: true,
  cycle: (t) => ({
    ...LOW,
    hips: [0.008 * wave(t), -0.33 + 0.006 * wave(t, 0.1), -0.06],
    spine: [20 - 1.5 * wave(t), 6, 0],
    head: [6 + wave(t, -0.1), 4 * wave(t), 0],
  }),
})
defineClip({
  name: 'crouch-walk',
  length: 1.1,
  loop: true,
  events: [
    [0, 'step-right'],
    [0.55, 'step-left'],
  ],
  cycle: (t) => gaitPose(1.5, t, 0, { slump: 0.35, lean: 12, bounce: 0.4, arms: 0.7, knees: 1.5, width: 1.5 }, 1),
})

/** Riding a slide: leaned back, lead leg out, one hand skimming the ground. */
const SLIDE: PoseDef = {
  hips: [0.02, -0.6, -0.02],
  turn: [-26, -24, -10],
  spine: [16, 14, 6],
  head: [8, 0, 0],
  legL: { at: [0.1, 0.02, 0.72], foot: [-24, 0, 0], knee: [0.3, 1, 0.3] },
  legR: { at: [0.2, 0, 0.02], foot: [34, 40, 0], knee: [1, 0.5, 0.6] },
  armR: { reach: [0.5, 0.12, -0.42], elbow: [0.6, 0.6, -0.4], wrist: [-50, 0, 0], hand: 'open' },
  armL: { upper: [0.75, -0.3, 0.5], fore: [0.35, 0.4, 0.85], wrist: [-12, 0, 0], hand: 'open' },
}
defineClip({
  name: 'slide',
  length: 0.7,
  loop: true,
  cycle: (t) => ({
    ...SLIDE,
    hips: [0.02, -0.6 + 0.008 * wave(t * 3), -0.02],
    turn: [-26 + wave(t), -24, -10 + 1.5 * wave(t, 0.2)],
    armL: { ...SLIDE.armL, fore: [0.35, 0.4 + 0.08 * wave(t), 0.85] },
  }),
})
defineClip({
  name: 'slide-start',
  length: 0.26,
  lead: 0.03,
  keys: [
    [
      0,
      {
        hips: [0, -0.2, 0.05],
        turn: [8, 10, 0],
        legR: { at: [0.1, 0, -0.35], foot: [45, 0, 0] },
        legL: { at: [0.1, 0.12, 0.35], foot: [-10, 0, 0] },
      },
      'quadOut',
    ],
    [0.26, SLIDE],
  ],
})

// --- quick steps ---

/** A roll over the right shoulder that ends running. */
defineClip({
  name: 'roll',
  length: 0.62,
  lead: 0.01,
  plant: 0,
  keys: [
    [
      0,
      {
        hips: [0, -0.24, 0.1],
        turn: [38, 0, 0],
        spine: [22, 0, 0],
        head: [48, 0, 0],
        arms: { upper: [0.3, -0.7, 0.9], fore: [0, -0.7, 0.8], hand: 'open' },
        legR: { at: [0.1, 0, -0.32], foot: [50, 0, 0] },
        legL: { at: [0.1, 0, 0.14], foot: [16, 0, 0] },
      },
      'linear',
    ],
    [
      0.1,
      {
        hips: [0, -0.52, 0.12],
        turn: [118, 0, 0],
        spine: [44, 0, 0],
        head: [168, 0, 0],
        arms: { upper: [0.35, -0.1, 1], fore: [-0.15, -0.6, 0.7], hand: 'open' },
        legs: { thigh: [0.1, -0.5, 1], shin: [0.04, -1, -0.5], foot: [40, 0, 0] },
      },
      'linear',
    ],
    [
      0.22,
      {
        hips: [0, -0.62, 0.02],
        turn: [215, 0, 0],
        spine: [52, 0, 0],
        head: [262, 0, 0],
        legs: { thigh: [0.12, 0.3, 1], shin: [0.04, -1, -0.5], foot: [40, 0, 0] },
      },
      'linear',
    ],
    [
      0.34,
      {
        hips: [0, -0.62, -0.06],
        turn: [305, 0, 0],
        spine: [46, 0, 0],
        head: [346, 0, 0],
        legs: { thigh: [0.12, 0.35, 1], shin: [0.05, -1, -0.6], foot: [30, 0, 0] },
      },
      'linear',
    ],
    [
      0.45,
      {
        hips: [0, -0.4, -0.02],
        turn: [388, 0, 0],
        spine: [26, 0, 0],
        head: [374, 0, 0],
        arms: { upper: [0.6, -0.6, 0.3], fore: [0.3, -0.3, 0.9], hand: 'open' },
        legR: { at: [0.11, 0, -0.22], foot: [44, 0, 0] },
        legL: { at: [0.11, 0, 0.12], foot: [4, 0, 0] },
      },
      'quadOut',
    ],
    [
      0.62,
      {
        hips: [0, -0.08, 0],
        turn: [370, 0, 0],
        spine: [6, 0, 0],
        head: [362, 0, 0],
        arms: { upper: [0.3, -0.95, 0], fore: [0.1, -0.6, 0.7], hand: 'relaxed' },
        legR: { at: [0.1, 0, -0.1], foot: [8, 8, 0] },
        legL: { at: [0.1, 0, 0.1], foot: [0, 8, 0] },
      },
    ],
  ],
})

/** Springing back off both feet, eyes on the threat. */
defineClip({
  name: 'dodge-back',
  length: 0.45,
  lead: 0.02,
  plant: 0,
  keys: [
    [0, { hips: [0, -0.14, -0.05], turn: [16, 0, 0], spine: [12, 0, 0], legs: { at: [0.11, 0, 0.05], foot: [14, 0, 0] } }, 'quadOut'],
    [
      0.1,
      {
        hips: [0, -0.05, -0.12],
        turn: [-8, -14, 0],
        spine: [26, 8, 0],
        head: [4, 0, 0],
        arms: { upper: [0.7, -0.45, 0.55], fore: [0.3, 0.05, 1], hand: 'open' },
        legR: { at: [0.12, 0.12, 0.02], foot: [30, 6, 0] },
        legL: { at: [0.12, 0.14, 0.4], foot: [22, 0, 0] },
      },
      'sineInOut',
    ],
    [
      0.26,
      {
        hips: [0, -0.24, 0.02],
        turn: [22, -22, 0],
        spine: [12, 12, 0],
        legR: { at: [0.14, 0, -0.32], foot: [26, 24, 0] },
        legL: { at: [0.12, 0, 0.24], foot: [0, 6, 0] },
        armR: { upper: [0.55, -0.8, -0.35], fore: [0.3, -0.6, 0.6], hand: 'relaxed' },
        armL: { upper: [0.5, -0.6, 0.5], fore: [0, 0.05, 1], hand: 'open' },
      },
      'quadOut',
    ],
    [
      0.45,
      {
        hips: [0, -0.1, 0],
        turn: [6, -20, 0],
        spine: [6, 10, 0],
        legR: { at: [0.11, 0, -0.2], foot: [6, 20, 0] },
        legL: { at: [0.09, 0, 0.16], foot: [0, 6, 0] },
      },
    ],
  ],
})

/** Slipping to the left, low and fast. Mirrored for the right. */
defineClip({
  name: 'dodge-left',
  length: 0.42,
  lead: 0.02,
  plant: 0,
  keys: [
    [0, { hips: [0.05, -0.16, 0], turn: [12, 6, 6], legs: { at: [0.12, 0, 0], foot: [10, 0, 0] } }, 'quadOut'],
    [
      0.09,
      {
        hips: [-0.06, -0.13, 0],
        turn: [14, 26, -20],
        spine: [8, -14, 8],
        head: [4, 4, -4],
        armR: { upper: [0.75, 0, 0.35], fore: [0.45, 0.35, 0.85], hand: 'open' },
        armL: { upper: [0.5, -0.9, -0.3], fore: [0.3, -0.6, 0.5], hand: 'open' },
        legR: { at: [0.42, 0.04, -0.04], foot: [36, 20, 0], knee: [0.2, 0, 1] },
        legL: { at: [0.22, 0.12, 0.1], foot: [14, 10, 0], knee: [0.5, 0, 1] },
      },
      'sineInOut',
    ],
    [
      0.23,
      {
        hips: [0.02, -0.27, 0],
        turn: [16, 12, 10],
        spine: [10, -6, -8],
        head: [4, 0, 2],
        legL: { at: [0.32, 0, 0.06], foot: [0, 16, 0], knee: [0.5, 0, 1] },
        legR: { at: [0.1, 0, -0.08], foot: [24, 14, 0] },
        armR: { upper: [0.6, -0.7, 0.3], fore: [0.1, -0.2, 1], hand: 'relaxed' },
        armL: { upper: [0.75, -0.55, 0], fore: [0.5, 0, 0.7], hand: 'open' },
      },
      'quadOut',
    ],
    [
      0.42,
      {
        hips: [0, -0.1, 0],
        turn: [6, 0, 0],
        spine: [6, 0, 0],
        head: [0, 0, 0],
        legs: { at: [0.11, 0, 0], foot: [0, 8, 0] },
        arms: { upper: [0.4, -0.95, 0.1], fore: [0.1, -0.5, 0.8], hand: 'relaxed' },
      },
    ],
  ],
})

/** A burst of speed: the body becomes one long line. */
defineClip({
  name: 'dash',
  length: 0.36,
  lead: 0.015,
  plant: 0,
  keys: [
    [
      0,
      {
        hips: [0, -0.2, 0.02],
        turn: [34, -16, 0],
        spine: [16, 10, 0],
        head: [6, 0, 0],
        legR: { at: [0.1, 0, -0.5], foot: [58, 0, 0] },
        legL: { at: [0.1, 0.16, 0.16], foot: [30, 0, 0] },
      },
      'quadOut',
    ],
    [
      0.08,
      {
        hips: [0, -0.2, 0.06],
        turn: [58, -10, 0],
        spine: [4, 6, 0],
        head: [2, 0, 0],
        armR: { upper: [0.4, -0.75, -0.8], fore: [0.25, -0.7, -0.75], wrist: [-10, 0, 0], hand: 'open' },
        armL: { upper: [0.4, -0.75, -0.8], fore: [0.25, -0.7, -0.75], wrist: [-10, 0, 0], hand: 'open' },
        legR: { thigh: [0.05, -1, -0.12], shin: [0.02, -1, -0.12], foot: [62, 0, 0] },
        legL: { thigh: [0.06, -0.8, 0.8], shin: [0.02, -1, -0.65], foot: [45, 0, 0] },
      },
      'sineInOut',
    ],
    [0.36, { turn: [52, -6, 0], hips: [0, -0.16, 0.04] }],
  ],
})

// --- starting, stopping, turning ---

defineClip({
  name: 'run-start',
  length: 0.3,
  lead: 0.03,
  plant: 0.5,
  keys: [
    [
      0,
      {
        hips: [0, -0.1, 0.02],
        turn: [14, 0, 0],
        spine: [10, 0, 0],
        legR: { at: [0.08, 0, -0.1], foot: [16, 0, 0] },
        legL: { at: [0.08, 0, 0.04], foot: [0, 0, 0] },
      },
      'quadOut',
    ],
    [
      0.14,
      {
        hips: [0, -0.13, 0.08],
        turn: [26, 12, 0],
        spine: [12, -16, 0],
        head: [2, 0, 0],
        legR: { at: [0.08, 0, -0.52], foot: [56, 0, 0] },
        legL: { at: [0.07, 0.24, 0.2], foot: [24, 0, 0] },
        armR: { upper: [0.25, -0.6, 0.8], fore: [-0.1, 0.3, 1], hand: 'fist' },
        armL: { upper: [0.35, -0.6, -0.85], fore: [0.2, -0.9, 0.2], hand: 'fist' },
      },
      'sineInOut',
    ],
    [0.3, gaitPose(5.6, 0.48)],
  ],
})
/** Heels in, body thrown back, then weight settles. */
defineClip({
  name: 'run-stop',
  length: 0.62,
  lead: 0.03,
  keys: [
    [0, gaitPose(5.6, 0.95), 'quadOut'],
    [
      0.11,
      {
        hips: [0, -0.2, -0.16],
        turn: [-14, -22, 0],
        spine: [16, 14, 0],
        head: [6, 0, 0],
        legR: { at: [0.1, 0, 0.42], foot: [-14, 12, 0] },
        legL: { at: [0.13, 0, -0.14], foot: [26, 24, 0] },
        armR: { upper: [0.65, -0.65, -0.2], fore: [0.4, -0.2, 0.8], hand: 'open' },
        armL: { upper: [0.75, -0.3, 0.4], fore: [0.4, 0.1, 0.9], hand: 'open' },
      },
      'cubicOut',
    ],
    [
      0.34,
      {
        hips: [0, -0.08, 0.04],
        turn: [6, -8, 0],
        spine: [6, 6, 0],
        legR: { at: [0.09, 0, 0.12], foot: [0, 8, 0] },
        legL: { at: [0.1, 0, -0.06], foot: [6, 10, 0] },
        arms: { upper: [0.35, -0.95, 0.1], fore: [0.15, -0.8, 0.55], hand: 'relaxed' },
      },
      'cubicInOut',
    ],
    [
      0.62,
      {
        hips: [0, -0.014, 0],
        turn: [0, 0, 0],
        spine: [2, 0, 0],
        head: [0, 0, 0],
        arms: { upper: [0.26, -1, -0.05], fore: [0.1, -1, 0.26], hand: 'relaxed' },
        legR: { at: [0.085, 0, 0.02], foot: [0, 7, 0] },
        legL: { at: [0.09, 0, -0.02], foot: [0, 9, 0] },
      },
    ],
  ],
})
/** Plant and pivot half a turn to the left at a run. */
defineClip({
  name: 'turn-back',
  length: 0.42,
  lead: 0.05,
  travel: [
    [0, 0, 0, 0, 0],
    [0.06, 0, 0, 0, 20],
    [0.3, 0, 0, 0, 170],
    [0.42, 0, 0, 0, 180],
  ],
  keys: [
    [
      0,
      {
        hips: [0, -0.2, -0.1],
        turn: [-10, 26, -6],
        spine: [14, 12, 4],
        legR: { at: [0.12, 0, 0.32], foot: [0, -20, 0] },
        legL: { at: [0.12, 0.06, -0.08], foot: [20, 20, 0] },
        arms: { upper: [0.7, -0.5, 0.2], fore: [0.4, -0.1, 0.9], hand: 'open' },
      },
      'quadOut',
    ],
    [
      0.2,
      {
        hips: [0, -0.24, 0],
        turn: [12, 10, -8],
        spine: [12, 16, 4],
        legR: { at: [0.16, 0, -0.18], foot: [34, 10, 0] },
        legL: { at: [0.12, 0, 0.1], foot: [0, 10, 0] },
      },
      'sineInOut',
    ],
    [0.42, gaitPose(5.6, 0.45)],
  ],
})

// --- walls and ledges ---

/** Up a wall hand over hand. The wall is 0.32 m ahead. */
defineClip({
  name: 'climb',
  length: 0.95,
  loop: true,
  events: [
    [0.05, 'hand-right'],
    [0.52, 'hand-left'],
  ],
  cycle: (t) => {
    const limb = (phase: number) => {
      const u = (((t + phase) % 1) + 1) % 1
      // Pull down for most of the cycle, then snatch the next hold.
      const down = u < 0.62 ? u / 0.62 : 1 - smoothstep(0.62, 1, u)
      const off = u < 0.62 ? 0 : Math.sin(((u - 0.62) / 0.38) * Math.PI)
      return { down, off }
    }
    const r = limb(0)
    const l = limb(0.5)
    const fr = limb(0.5)
    const fl = limb(0)
    const s = Math.cos(TAU * t)
    return {
      hips: [0.035 * s, -0.04 + 0.02 * Math.cos(2 * TAU * t), -0.02],
      turn: [4, 9 * s, 5 * s],
      spine: [4, -7 * s, -6 * s],
      head: [-24, -5 * s, 0],
      armR: { reach: [0.18, 1.78 - 0.48 * r.down, 0.3 - 0.06 * r.off], elbow: [1, -0.6, -0.25], wrist: [-34, 0, 0], hand: 'claw' },
      armL: { reach: [0.18, 1.78 - 0.48 * l.down, 0.3 - 0.06 * l.off], elbow: [1, -0.6, -0.25], wrist: [-34, 0, 0], hand: 'claw' },
      legR: { at: [0.15, 0.5 - 0.42 * fr.down, 0.22 - 0.05 * fr.off], foot: [18, 24, 0], knee: [0.9, 0, 0.7], plant: 0 },
      legL: { at: [0.15, 0.5 - 0.42 * fl.down, 0.22 - 0.05 * fl.off], foot: [18, 24, 0], knee: [0.9, 0, 0.7], plant: 0 },
    }
  },
})

/** Over a ledge: pull, press, swing a leg over, stand. Feet start against the wall. */
defineClip({
  name: 'mantle',
  length: 0.6,
  lead: 0.03,
  plant: 0,
  keys: [
    [
      0,
      {
        hips: [0, -0.05, -0.05],
        turn: [4, 0, 0],
        head: [-26, 0, 0],
        arms: { reach: [0.2, 1.72, 0.34], elbow: [1, -0.6, 0], wrist: [-40, 0, 0], hand: 'flat' },
        legR: { at: [0.13, 0.36, 0.2], foot: [20, 14, 0], knee: [0.7, 0, 1] },
        legL: { at: [0.12, 0.02, 0.12], foot: [34, 6, 0] },
      },
      'cubicOut',
    ],
    [
      0.2,
      {
        hips: [0, 0.02, 0.04],
        turn: [28, -10, 0],
        spine: [18, 0, 0],
        head: [6, 0, 0],
        arms: { reach: [0.24, 0.86, 0.34], elbow: [0.8, 0.2, -0.8], wrist: [-70, 0, 0], hand: 'flat' },
        legR: { thigh: [0.4, -0.3, 1], shin: [0.1, -1, -0.45], foot: [20, 0, 0] },
        legL: { thigh: [0.06, -1, 0], shin: [0.02, -1, -0.3], foot: [50, 0, 0] },
      },
      'sineInOut',
    ],
    [
      0.38,
      {
        hips: [0, -0.28, 0.08],
        turn: [34, -6, 0],
        spine: [18, 0, 0],
        head: [2, 0, 0],
        arms: { reach: [0.26, 0.6, 0.28], elbow: [0.9, 0.2, -0.6], wrist: [-50, 0, 0], hand: 'flat' },
        legR: { at: [0.12, 0, 0.22], foot: [0, 8, 0] },
        legL: { at: [0.1, 0.12, -0.3], foot: [52, 0, 0] },
      },
      'sineInOut',
    ],
    [
      0.6,
      {
        hips: [0, -0.03, 0],
        turn: [6, 0, 0],
        spine: [4, 0, 0],
        head: [0, 0, 0],
        arms: { upper: [0.3, -0.98, 0], fore: [0.12, -0.9, 0.4], wrist: [6, 0, 10], hand: 'relaxed' },
        legR: { at: [0.09, 0, 0.08], foot: [0, 7, 0] },
        legL: { at: [0.09, 0, -0.06], foot: [8, 7, 0] },
      },
    ],
  ],
})

/** Running along a wall on the right side, leaning away from it. Mirrored for the left. */
defineClip({
  name: 'wall-run',
  length: 0.52,
  loop: true,
  events: [
    [0, 'step-right'],
    [0.26, 'step-left'],
  ],
  cycle: (t) => {
    const g = gaitPose(7.5, t, 0, { arms: 0.75 })
    const shift = (l: PoseDef['legR'], side: number): PoseDef['legR'] => ({
      ...l,
      at: [(l?.at?.[0] ?? 0) + side * 0.16, l?.at?.[1] ?? 0, l?.at?.[2] ?? 0] as V3,
    })
    return {
      ...g,
      turn: [(g.turn as V3)[0] * 0.7, (g.turn as V3)[1], -24],
      hips: [-0.05, -0.12, 0],
      head: [0, -4, -6],
      armR: { upper: [0.85, 0.15, 0.25], fore: [0.8, 0.5, 0.3], wrist: [-46, 0, 0], hand: 'open' },
      legR: shift(g.legR, 1),
      legL: shift(g.legL, -1),
    }
  },
})

// --- water ---

/** Breaststroke with a frog kick. The body floats level just under the surface. */
defineClip({
  name: 'swim',
  length: 1.3,
  loop: true,
  cycle: (t) => {
    const pull = during(t, 0.05, 0.5)
    const reach = 1 - smoothstep(0.02, 0.4, t) + smoothstep(0.55, 0.85, t)
    const kick = during(t, 0.42, 0.72)
    const fold = during(t, 0.18, 0.62)
    const a = reach
    return {
      hips: [0, 0.05 * pull, 0],
      turn: [66 - 12 * pull, 0, 0],
      spine: [-14 - 12 * pull, 0, 0],
      head: [10 - 18 * pull, 0, 0],
      arms: {
        upper: [0.25 + 0.75 * pull, 0.95 * a - 0.35 * (1 - a), 0.45 + 0.1 * a],
        fore: [0.02 + 0.5 * pull - 0.45 * (1 - a) * (1 - pull), 1 * a - 0.1 * (1 - a), 0.5 + 0.5 * (1 - a)],
        wrist: [10 * pull, 0, 20],
        hand: 'flat',
      },
      legs: {
        thigh: [0.08 + 0.4 * fold + 0.22 * kick, -1, 0.05 + 0.75 * fold],
        shin: [0.03 + 0.25 * kick - 0.05 * fold, -1, -0.1 - 0.95 * fold],
        foot: [60 - 60 * fold, 20 * fold, 0],
      },
    }
  },
})
defineClip({
  name: 'tread-water',
  length: 1.8,
  loop: true,
  cycle: (t) => {
    const s = wave(t)
    const c = wave(t, 0.25)
    return {
      hips: [0, 0.02 * wave(t * 2), 0],
      turn: [12, 3 * s, 0],
      spine: [-4, 0, 0],
      head: [-6, 0, 0],
      armR: { upper: [0.75, -0.55, 0.35 + 0.2 * s], fore: [0.6 + 0.35 * c, -0.15, 0.8], wrist: [0, 0, 20 * s], hand: 'flat' },
      armL: { upper: [0.75, -0.55, 0.35 + 0.2 * s], fore: [0.6 + 0.35 * c, -0.15, 0.8], wrist: [0, 0, 20 * s], hand: 'flat' },
      legR: { thigh: [0.25, -1, 0.35 + 0.3 * s], shin: [0.1 + 0.1 * c, -1, -0.35 - 0.3 * c], foot: [40, 0, 0] },
      legL: { thigh: [0.25, -1, 0.35 - 0.3 * s], shin: [0.1 - 0.1 * c, -1, -0.35 + 0.3 * c], foot: [40, 0, 0] },
    }
  },
})
