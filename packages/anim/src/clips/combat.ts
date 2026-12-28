import { TAU } from '@gf/core'
import { defineClip } from '../clip/clip.ts'
import { cycleTime, gaitPose } from '../clip/gait.ts'
import { mergePose, type PoseDef } from '../clip/posing.ts'
import { defineSwing } from '../clip/swing.ts'
import { STANCES, type StanceName } from './stances.ts'

/** Everything a fighter does besides hitting. */

// --- guards, one per stance ---------------------------------------------------
const LOW: PoseDef = {
  hips: [0, -0.17, -0.05],
  turn: [6, -26, 0],
  spine: [12, 12, 0],
  head: [5, 0, 0],
  legL: { at: [0.1, 0, 0.27], foot: [0, 8, 0] },
  legR: { at: [0.15, 0, -0.3], foot: [6, 40, 0] },
}
const GUARDS: Record<StanceName, PoseDef> = {
  sword: {
    armR: { reach: [0.2, 1.18, 0.4], elbow: [0.9, -0.5, 0], blade: [-0.86, 0.5, 0.05], edge: [0, 0.1, 1], hand: 'grip' },
    armL: { reach: [0.18, 1.34, 0.36], elbow: [0.8, -0.6, 0], wrist: [-46, 10, 10], hand: 'flat' },
  },
  longsword: {
    armR: { reach: [0.24, 1.12, 0.36], elbow: [0.9, -0.5, 0], blade: [-0.8, 0.58, 0.1], edge: [0, 0.1, 1], hand: 'grip' },
    armL: { reach: [-0.09, 1.02, 0.32], elbow: [0.6, -0.8, 0.2], blade: [-0.8, 0.58, 0.1], edge: [0, 0.1, 1], hand: 'grip' },
  },
  greatsword: {
    armR: { reach: [0.2, 1.02, 0.36], elbow: [0.9, -0.4, 0], blade: [-0.62, 0.78, 0.06], edge: [0, 0.1, 1], hand: 'grip' },
    armL: { reach: [0.26, 1.42, 0.34], elbow: [0.9, -0.4, 0], wrist: [-50, 10, 0], hand: 'flat' },
  },
  dual: {
    armR: { reach: [0.05, 1.22, 0.42], elbow: [1, -0.5, 0], blade: [-0.62, 0.76, 0.18], edge: [0, 0.1, 1], hand: 'grip' },
    armL: { reach: [0.05, 1.18, 0.36], elbow: [1, -0.5, 0], blade: [0.62, 0.76, 0.18], edge: [0, 0.1, 1], hand: 'grip' },
  },
  spear: {
    armR: { reach: [0.3, 1.0, 0.26], elbow: [0.9, -0.5, -0.2], blade: [-0.72, 0.68, 0.1], edge: [0, 0, 1], hand: 'grip' },
    armL: { reach: [0.16, 1.42, 0.36], elbow: [0.9, -0.5, 0], blade: [-0.72, 0.68, 0.1], edge: [0, 0, 1], hand: 'grip' },
  },
  staff: {
    armR: { reach: [0.24, 0.98, 0.34], elbow: [0.9, -0.5, -0.2], blade: [-0.5, 0.86, 0.06], edge: [0, 0, 1], hand: 'grip' },
    armL: { reach: [0.1, 1.4, 0.36], elbow: [0.9, -0.5, 0], blade: [-0.5, 0.86, 0.06], edge: [0, 0, 1], hand: 'grip' },
  },
  shield: {
    hips: [0, -0.22, -0.04],
    armR: { reach: [0.32, 1.12, -0.04], elbow: [0.8, -0.3, -0.9], blade: [-0.16, 0.3, 0.94], edge: [0, -1, 0.1], hand: 'grip' },
    armL: { reach: [0, 1.16, 0.42], elbow: [0.9, -0.6, 0], blade: [0, 1, 0.04], edge: [0, -0.04, 1], hand: 'grip' },
    head: [10, -4, 0],
  },
  unarmed: {
    armR: { reach: [0.09, 1.4, 0.3], elbow: [0.35, -1, 0.3], wrist: [0, 0, 20], hand: 'fist' },
    armL: { reach: [0.09, 1.42, 0.36], elbow: [0.35, -1, 0.3], wrist: [0, 0, 20], hand: 'fist' },
    head: [12, 0, 0],
  },
  bow: {
    armR: { reach: [0.1, 1.12, 0.32], elbow: [1, -0.4, 0], wrist: [0, 0, 0], hand: 'grip' },
    armL: { reach: [0.08, 1.2, 0.42], elbow: [0.9, -0.6, 0], blade: [-0.5, 0.86, 0.1], edge: [0, 0, 1], hand: 'grip' },
  },
}
for (const [name, arms] of Object.entries(GUARDS)) {
  const guard = mergePose(LOW, arms)
  defineClip({
    name: `guard-${name}`,
    length: 1.8,
    loop: true,
    grip: name === 'sword' || name === 'shield' || name === 'unarmed' || name === 'dual' ? 'one' : 'two',
    face: 'focused',
    cycle: (t) => ({
      ...guard,
      hips: [0, (name === 'shield' ? -0.22 : -0.17) + 0.005 * Math.sin(TAU * t), -0.05],
      spine: [12 - 1.4 * Math.sin(TAU * t), 12, 0],
    }),
  })
}

/** Layered over whatever the body is doing: the shock of a blow that was blocked or shrugged off. It rests on its last pose. */
defineClip({
  name: 'jolt',
  length: 0.3,
  lead: 0,
  base: LOW,
  keys: [
    [0, { hips: [0, -0.2, -0.12], turn: [-2, -30, 0], spine: [-6, 6, 0], head: [-8, 4, 2] }, 'cubicOut'],
    [0.09, { hips: [0, -0.22, -0.1], turn: [9, -26, 0], spine: [17, 13, 0], head: [8, 0, 0] }, 'cubicInOut'],
    [0.3, LOW],
  ],
})

// A parry is a small, sharp cut that meets the other blade.
for (const weapon of ['sword', 'longsword', 'greatsword', 'dual', 'spear', 'staff'])
  defineSwing({
    name: `parry-${weapon}`,
    weapon,
    volumes: [{ kind: 'arc', tilt: 42, from: 40, to: -70, reach: 1.4, height: 1.2, forward: 0, hand: 'right', ease: 'quadOut' }],
    timing: { windup: 4 / 60, active: 4 / 60, recovery: 18 / 60 },
  })
// A shield is thrown outward instead, and the weapon side opens for the answer.
defineClip({
  name: 'parry-shield',
  length: 0.44,
  lead: 0.02,
  base: LOW,
  markers: { hit: 0.07, end: 0.14 },
  face: 'focused',
  keys: [
    [0, STANCES.shield, 'quadIn'],
    [
      0.07,
      {
        hips: [0, -0.18, 0.05],
        turn: [8, -10, 0],
        spine: [10, 20, 0],
        armL: { reach: [0.12, 1.26, 0.48], elbow: [0.9, -0.4, 0], blade: [0.35, 0.93, 0.1], edge: [0.35, 0, 0.93], hand: 'grip' },
        armR: STANCES.shield.armR,
      },
      'quadOut',
    ],
    [
      0.16,
      {
        hips: [0, -0.16, 0.06],
        turn: [6, 14, 0],
        spine: [6, 26, -4],
        armL: { reach: [0.52, 1.3, 0.24], elbow: [0.8, -0.6, -0.3], blade: [0.5, 0.86, 0], edge: [0.86, 0, 0.5], hand: 'grip' },
        armR: { reach: [0.34, 1.24, -0.12], elbow: [0.8, -0.2, -0.9], blade: [-0.1, 0.3, 0.94], edge: [0, -1, 0.1], hand: 'grip' },
      },
      'sineInOut',
    ],
    [0.44, STANCES.shield],
  ],
})
/** The whole weight goes in behind the shield. */
defineClip({
  name: 'shield-bash',
  length: 0.86,
  base: LOW,
  markers: { hit: 0.34, end: 0.42 },
  face: 'shout',
  keys: [
    [0, STANCES.shield, 'quadOut'],
    [
      0.24,
      {
        hips: [0, -0.24, -0.16],
        turn: [2, 8, 0],
        spine: [12, 26, 0],
        head: [6, -20, 0],
        armL: { reach: [0.12, 1.04, 0.2], elbow: [0.8, -0.4, -0.7], blade: [0.1, 0.98, 0.16], edge: [0.05, -0.14, 1], hand: 'grip' },
        armR: { reach: [0.36, 1.12, 0], elbow: [0.8, -0.3, -0.9], blade: [-0.1, 0.4, 0.9], edge: [0, -1, 0.1], hand: 'grip' },
        legL: { at: [0.1, 0, 0.12], foot: [20, 10, 0] },
        legR: { at: [0.13, 0, -0.32], foot: [8, 42, 0] },
      },
      'cubicIn',
    ],
    [
      0.34,
      {
        hips: [0, -0.2, 0.26],
        turn: [16, -44, 0],
        spine: [14, -14, 0],
        head: [-2, 40, 0],
        armL: { reach: [0.02, 1.24, 0.62], elbow: [0.9, -0.3, 0.1], blade: [0.02, 0.98, 0.2], edge: [0, -0.18, 1], hand: 'grip' },
        armR: { reach: [0.38, 1.02, -0.2], elbow: [0.7, -0.2, -0.9], blade: [0, 0.3, 0.94], edge: [0, -1, 0.1], hand: 'grip' },
        legL: { at: [0.1, 0, 0.5], foot: [0, 6, 0] },
        legR: { at: [0.13, 0, -0.34], foot: [38, 36, 0] },
      },
      'quadOut',
    ],
    [
      0.46,
      {
        hips: [0, -0.22, 0.3],
        turn: [18, -46, 0],
        spine: [16, -16, 0],
        head: [0, 42, 0],
        armL: { reach: [0.04, 1.26, 0.6], elbow: [0.9, -0.3, 0.1], blade: [0.04, 0.96, 0.26], edge: [0, -0.24, 0.97], hand: 'grip' },
        armR: { reach: [0.38, 1.0, -0.2], elbow: [0.7, -0.2, -0.9], blade: [0, 0.3, 0.94], edge: [0, -1, 0.1], hand: 'grip' },
        legL: { at: [0.1, 0, 0.5], foot: [0, 6, 0] },
        legR: { at: [0.13, 0, -0.3], foot: [42, 36, 0] },
      },
      'sineInOut',
    ],
    [0.86, STANCES.shield],
  ],
})
defineClip({
  name: 'parry-unarmed',
  length: 0.42,
  lead: 0.02,
  base: LOW,
  markers: { hit: 0.07, end: 0.14 },
  face: 'focused',
  keys: [
    [0, STANCES.unarmed, 'quadIn'],
    [
      0.07,
      { turn: [6, 6, 0], spine: [10, 16, 0], armL: { reach: [0.02, 1.3, 0.44], elbow: [0.6, -0.9, 0], wrist: [-10, 0, 0], hand: 'flat' } },
      'quadOut',
    ],
    [
      0.15,
      {
        turn: [6, 26, 0],
        spine: [8, 24, -4],
        armL: { reach: [0.36, 1.32, 0.3], elbow: [0.7, -0.9, 0], wrist: [-10, 0, 30], hand: 'flat' },
        armR: { reach: [0.2, 1.16, 0.12], elbow: [0.6, -0.6, -0.7], hand: 'fist' },
      },
      'sineInOut',
    ],
    [0.42, STANCES.unarmed],
  ],
})

// --- weapons out and away -------------------------------------------------------
/** The hand finds the hilt, and steel comes free on `draw`. */
defineClip({
  name: 'draw',
  length: 0.62,
  markers: { draw: 0.2 },
  events: [[0.2, 'draw']],
  keys: [
    [0, {}, 'quadOut'],
    [
      0.18,
      {
        hips: [0, -0.1, 0],
        turn: [8, 16, 0],
        spine: [12, 16, 0],
        head: [2, 0, 0],
        armR: { reach: [-0.17, 0.98, 0.2], elbow: [0.6, -0.3, 0.7], blade: [-0.2, -0.72, -0.66], edge: [-0.3, 0.6, -0.6], hand: 'grip' },
        armL: { reach: [0.2, 0.93, 0.02], elbow: [0.7, -0.2, -0.8], hand: 'grip' },
        legR: { at: [0.13, 0, -0.18], foot: [8, 34, 0] },
        legL: { at: [0.1, 0, 0.14], foot: [0, 8, 0] },
      },
      'quadIn',
    ],
    [
      0.3,
      {
        hips: [0.02, -0.13, 0.04],
        turn: [6, -14, 0],
        spine: [8, -10, 0],
        armR: { reach: [0.36, 1.22, 0.42], elbow: [0.8, -0.4, -0.4], blade: [-0.6, 0.3, 0.75], edge: [0.7, 0, 0.6], hand: 'grip' },
      },
      'cubicOut',
    ],
    [
      0.4,
      {
        turn: [5, -28, 0],
        spine: [6, -14, 0],
        armR: { reach: [0.5, 1.14, 0.2], elbow: [0.6, -0.6, -0.6], blade: [0.62, 0.45, 0.62], edge: [0.6, -0.6, 0], hand: 'grip' },
        armL: { upper: [0.5, -0.8, 0.3], fore: [0.1, -0.1, 1], hand: 'relaxed' },
      },
      'sineInOut',
    ],
    [0.62, STANCES.sword],
  ],
})
defineClip({
  name: 'draw-back',
  length: 0.74,
  markers: { draw: 0.24 },
  events: [[0.24, 'draw']],
  grip: 'one',
  keys: [
    [0, {}, 'quadOut'],
    [
      0.22,
      {
        hips: [0, -0.08, 0],
        turn: [6, 14, 0],
        spine: [16, 10, -6],
        head: [6, 0, 4],
        armR: { reach: [0.18, 1.52, -0.08], elbow: [0.6, 0.9, 0.5], blade: [-0.4, -0.86, -0.3], edge: [0, 0.2, 1], hand: 'grip' },
        legR: { at: [0.13, 0, -0.2], foot: [8, 34, 0] },
        legL: { at: [0.1, 0, 0.16], foot: [0, 8, 0] },
      },
      'quadIn',
    ],
    [
      0.38,
      {
        hips: [0, -0.02, 0.02],
        turn: [-4, -6, 0],
        spine: [-10, -8, 0],
        armR: { reach: [0.26, 1.86, 0.1], elbow: [0.8, 0.2, 0.4], blade: [0.1, 0.72, -0.68], edge: [0, 0.6, 0.7], hand: 'grip' },
      },
      'quadOut',
    ],
    [
      0.52,
      {
        hips: [0, -0.18, 0.05],
        turn: [10, -20, 0],
        spine: [16, 10, 0],
        armR: { reach: [0.2, 1.05, 0.46], elbow: [0.8, -0.6, 0], blade: [-0.1, 0.3, 0.95], edge: [0, -0.95, 0.3], hand: 'grip' },
        armL: { reach: [-0.08, 0.92, 0.3], elbow: [0.7, -0.6, -0.2], blade: [-0.1, 0.3, 0.95], edge: [0, -0.95, 0.3], hand: 'grip' },
      },
      'sineInOut',
    ],
    [0.74, STANCES.greatsword],
  ],
})
defineClip({
  name: 'sheathe',
  length: 0.8,
  markers: { sheathe: 0.5 },
  events: [[0.5, 'sheathe']],
  keys: [
    [0, STANCES.sword, 'sineInOut'],
    [
      0.26,
      {
        hips: [0, -0.06, 0],
        turn: [4, 10, 0],
        spine: [8, 14, 0],
        head: [16, 18, 0],
        armR: { reach: [-0.02, 1.16, 0.36], elbow: [0.9, 0, 0.3], blade: [-0.3, -0.5, -0.8], edge: [-0.3, 0.6, -0.4], hand: 'grip' },
        armL: { reach: [0.19, 0.94, 0.06], elbow: [0.7, -0.2, -0.8], hand: 'grip' },
      },
      'quadIn',
    ],
    [
      0.5,
      {
        spine: [12, 18, 0],
        armR: { reach: [-0.17, 0.98, 0.18], elbow: [0.6, -0.3, 0.7], blade: [-0.2, -0.72, -0.66], edge: [-0.3, 0.6, -0.6], hand: 'grip' },
      },
      'quadOut',
    ],
    [
      0.8,
      {
        hips: [0, -0.012, 0],
        turn: [0, 0, 0],
        spine: [2, 0, 0],
        head: [0, 0, 0],
        arms: { upper: [0.24, -1, -0.05], fore: [0.12, -1, 0.26], wrist: [8, 0, 10], hand: 'relaxed' },
        legs: { at: [0.085, 0, 0], foot: [0, 4, 0] },
      },
    ],
  ],
})
/** Up over the shoulder, and down behind it. */
defineClip({
  name: 'sheathe-back',
  length: 0.96,
  markers: { sheathe: 0.58 },
  events: [[0.58, 'sheathe']],
  grip: 'one',
  keys: [
    [0, STANCES.greatsword, 'sineInOut'],
    [
      0.28,
      {
        hips: [0, -0.02, 0],
        turn: [-2, 4, 0],
        spine: [-7, -6, 0],
        head: [2, 8, 0],
        armR: { reach: [0.26, 1.84, 0.12], elbow: [0.8, 0.2, 0.4], blade: [0.1, 0.72, -0.68], edge: [0, 0.6, 0.7], hand: 'grip' },
        armL: { upper: [0.3, -1, 0.06], fore: [0.05, -0.7, 0.7], hand: 'relaxed' },
      },
      'quadIn',
    ],
    [
      0.58,
      {
        turn: [4, 8, 0],
        spine: [12, 8, -5],
        head: [8, 0, 4],
        armR: { reach: [0.18, 1.52, -0.08], elbow: [0.6, 0.9, 0.5], blade: [-0.4, -0.86, -0.3], edge: [0, 0.2, 1], hand: 'grip' },
      },
      'quadOut',
    ],
    [
      0.96,
      {
        hips: [0, -0.012, 0],
        turn: [0, 0, 0],
        spine: [2, 0, 0],
        head: [0, 0, 0],
        arms: { upper: [0.24, -1, -0.05], fore: [0.12, -1, 0.26], wrist: [8, 0, 10], hand: 'relaxed' },
        legs: { at: [0.085, 0, 0], foot: [0, 4, 0] },
      },
    ],
  ],
})

// --- presence -------------------------------------------------------------------
/** Everything gathers in, then opens all at once on `roar`. */
defineClip({
  name: 'roar',
  length: 1.7,
  markers: { roar: 0.5, end: 1.25 },
  events: [[0.5, 'roar']],
  face: 'shout',
  keys: [
    [0, {}, 'sineInOut'],
    [
      0.42,
      {
        hips: [0, -0.24, -0.02],
        turn: [18, 0, 0],
        spine: [34, 0, 0],
        head: [30, 0, 0],
        arms: { reach: [0.1, 1.08, 0.3], elbow: [1, -0.1, 0.1], wrist: [20, 0, 0], hand: 'fist' },
        legR: { at: [0.2, 0, -0.14], foot: [6, 30, 0] },
        legL: { at: [0.18, 0, 0.14], foot: [0, 16, 0] },
      },
      'cubicIn',
    ],
    [
      0.54,
      {
        hips: [0, -0.1, 0.06],
        turn: [-6, 0, 0],
        spine: [-30, 0, 0],
        head: [-34, 0, 0],
        arms: { upper: [0.9, -0.25, -0.45], fore: [0.75, -0.25, 0.4], wrist: [-10, 0, 50], hand: 'claw' },
      },
    ],
    [0.8, { hips: [0, -0.12, 0.06], turn: [-4, 3, 1], spine: [-33, 2, 0], head: [-38, 5, 3] }],
    [1.05, { hips: [0, -0.11, 0.06], turn: [-5, -3, -1], spine: [-31, -2, 0], head: [-34, -5, -3] }],
    [1.25, { spine: [-28, 0, 0], head: [-26, 0, 0] }, 'sineInOut'],
    [
      1.7,
      {
        hips: [0, -0.1, 0],
        turn: [6, -14, 0],
        spine: [8, 6, 0],
        head: [2, 0, 0],
        arms: { upper: [0.44, -0.9, 0.1], fore: [0.2, -0.6, 0.8], wrist: [0, 0, 10], hand: 'claw' },
      },
    ],
  ],
})
/** Something is there. A start, a look, and the weight comes forward. */
defineClip({
  name: 'notice',
  length: 0.85,
  lead: 0.02,
  face: 'surprised',
  keys: [
    [0, {}, 'quadOut'],
    [
      0.09,
      {
        hips: [0, 0.035, -0.06],
        turn: [-6, -6, 0],
        spine: [-9, -6, 0],
        head: [-8, 0, 0],
        arms: { upper: [0.55, -0.85, 0.1], fore: [0.5, -0.35, 0.8], wrist: [-20, 0, 0], hand: 'open' },
        legs: { at: [0.1, 0, 0], foot: [22, 8, 0] },
      },
      'quadIn',
    ],
    [
      0.24,
      {
        hips: [0, -0.12, 0.02],
        turn: [8, -22, 0],
        spine: [8, 10, 0],
        head: [6, 0, 3],
        arms: { upper: [0.42, -0.9, 0.05], fore: [0.2, -0.4, 0.9], wrist: [0, 0, 0], hand: 'relaxed' },
        legR: { at: [0.12, 0, -0.22], foot: [12, 34, 0] },
        legL: { at: [0.09, 0, 0.2], foot: [0, 8, 0] },
      },
      'cubicOut',
    ],
    [0.85, { hips: [0, -0.1, 0.03], head: [3, 0, 0] }],
  ],
})
/** Shoulders and a step that promise a blow that never comes. */
defineClip({
  name: 'feint',
  length: 0.6,
  lead: 0.03,
  face: 'focused',
  keys: [
    [0, STANCES.sword, 'quadOut'],
    [
      0.14,
      {
        hips: [0, -0.16, 0.12],
        turn: [10, 8, 0],
        spine: [14, 14, 0],
        armR: { reach: [0.3, 1.3, 0.4], elbow: [0.8, -0.4, -0.3], blade: [0.1, 0.9, 0.3], edge: [0, -0.4, 0.9], hand: 'grip' },
        legL: { at: [0.08, 0, 0.36], foot: [0, 6, 0] },
      },
      'backOut',
    ],
    [
      0.34,
      {
        hips: [0, -0.14, -0.08],
        turn: [4, -40, 0],
        spine: [4, 4, 0],
        armR: { reach: [0.32, 1.02, 0.12], elbow: [0.7, -0.5, -0.7], blade: [-0.2, 0.75, 0.62], edge: [0, -0.7, 0.6], hand: 'grip' },
        legL: { at: [0.07, 0, 0.2], foot: [0, 6, 0] },
      },
      'sineInOut',
    ],
    [0.6, STANCES.sword],
  ],
})
/** One hand high and a voice to match. */
defineClip({
  name: 'rally',
  length: 1.5,
  markers: { rally: 0.34 },
  events: [[0.34, 'rally']],
  face: 'shout',
  keys: [
    [0, {}, 'sineInOut'],
    [
      0.22,
      {
        hips: [0, -0.12, -0.02],
        turn: [6, -18, 0],
        spine: [14, -6, 0],
        head: [10, 0, 0],
        armR: { reach: [0.24, 1.08, 0.2], elbow: [0.8, -0.4, -0.6], wrist: [0, 0, 0], hand: 'fist' },
        legR: { at: [0.14, 0, -0.18], foot: [6, 34, 0] },
        legL: { at: [0.12, 0, 0.16], foot: [0, 10, 0] },
      },
      'quadIn',
    ],
    [
      0.36,
      {
        hips: [0.02, 0.0, 0.06],
        turn: [-4, 10, 0],
        spine: [-14, 8, 4],
        head: [-18, 0, 0],
        armR: { reach: [0.2, 1.98, 0.1], elbow: [0.9, 0, 0.3], wrist: [0, 0, 0], hand: 'fist' },
        armL: { upper: [0.5, -0.9, -0.3], fore: [0.3, -0.7, 0.5], hand: 'fist' },
        legR: { at: [0.13, 0, -0.2], foot: [30, 24, 0] },
      },
      'backOut',
    ],
    [0.62, { armR: { reach: [0.22, 1.9, 0.12] } }, 'sineInOut'],
    [0.8, { armR: { reach: [0.2, 1.99, 0.1] } }, 'sineInOut'],
    [1.02, { armR: { reach: [0.21, 1.94, 0.11] } }, 'sineInOut'],
    [
      1.5,
      {
        hips: [0, -0.04, 0],
        turn: [2, -8, 0],
        spine: [2, 4, 0],
        head: [0, 0, 0],
        armR: { upper: [0.28, -1, 0], fore: [0.12, -1, 0.3], hand: 'relaxed' },
        armL: { upper: [0.26, -1, -0.05], fore: [0.12, -1, 0.26], hand: 'relaxed' },
      },
    ],
  ],
})
/** Drawing in power: fists low, everything trembling. */
defineClip({
  name: 'power-up',
  length: 0.8,
  loop: true,
  face: 'shout',
  cycle: (t) => {
    const s = Math.sin(TAU * t * 6)
    const b = Math.sin(TAU * t)
    return {
      hips: [0.003 * s, -0.2 + 0.006 * b, 0],
      turn: [10, 0, 0],
      spine: [12 + 0.6 * s, 0, 0],
      head: [-6 + 1.5 * b, 0, 0],
      arms: { upper: [0.75, -0.8, 0.1 + 0.02 * s], fore: [-0.05, 0.1 + 0.02 * s, 1], wrist: [14, 0, 70], hand: 'fist' },
      legs: { at: [0.26, 0, 0], foot: [0, 24, 0], knee: [0.5, 0, 1] },
    }
  },
})

// --- hands on -------------------------------------------------------------------
/** Both hands shoot out and close on `hit`. */
defineClip({
  name: 'grab',
  length: 0.75,
  markers: { hit: 0.26 },
  events: [[0.26, 'grab']],
  face: 'angry',
  keys: [
    [0, {}, 'quadOut'],
    [
      0.14,
      {
        hips: [0, -0.16, -0.08],
        turn: [2, -10, 0],
        spine: [-6, 0, 0],
        head: [2, 0, 0],
        arms: { reach: [0.42, 1.24, 0.14], elbow: [0.9, -0.3, -0.7], wrist: [-30, 0, 0], hand: 'claw' },
        legR: { at: [0.14, 0, -0.26], foot: [14, 30, 0] },
        legL: { at: [0.11, 0, 0.2], foot: [0, 8, 0] },
      },
      'cubicIn',
    ],
    [
      0.26,
      {
        hips: [0, -0.24, 0.2],
        turn: [18, 0, 0],
        spine: [22, 0, 0],
        head: [0, 0, 0],
        arms: { reach: [0.16, 1.18, 0.76], elbow: [0.9, -0.4, 0], wrist: [-14, 0, 0], hand: 'claw' },
        legL: { at: [0.12, 0, 0.44], foot: [0, 6, 0] },
        legR: { at: [0.13, 0, -0.34], foot: [40, 16, 0] },
      },
      'quadOut',
    ],
    [0.36, { spine: [18, 0, 0], arms: { reach: [0.1, 1.16, 0.62], elbow: [1, -0.3, 0], wrist: [10, 0, 0], hand: 'fist' } }, 'sineInOut'],
    [
      0.75,
      {
        hips: [0, -0.14, 0.02],
        turn: [6, -10, 0],
        spine: [8, 4, 0],
        arms: { reach: [0.14, 1.12, 0.4], elbow: [0.9, -0.6, 0], wrist: [0, 0, 0], hand: 'fist' },
        legL: { at: [0.11, 0, 0.22], foot: [0, 8, 0] },
        legR: { at: [0.14, 0, -0.22], foot: [8, 30, 0] },
      },
    ],
  ],
})
/** Holding someone or something struggling at arm's length. */
defineClip({
  name: 'hold',
  length: 1.1,
  loop: true,
  face: 'angry',
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    const j = Math.sin(TAU * t * 3 + 1)
    return {
      hips: [0.01 * s, -0.16, 0],
      turn: [2, -8 + 2 * s, 0],
      spine: [-4 + 1.5 * j, 2, 0],
      head: [-8, 0, 0],
      arms: { reach: [0.09, 1.5 + 0.015 * j, 0.48], elbow: [1, -0.5, 0], wrist: [-10, 0, 0], hand: 'claw' },
      legR: { at: [0.16, 0, -0.24], foot: [4, 32, 0] },
      legL: { at: [0.13, 0, 0.22], foot: [0, 10, 0] },
    }
  },
})
defineSwing({
  name: 'throw',
  weapon: 'sword',
  volumes: [{ kind: 'shot', height: 1.4, forward: 0.5, hand: 'right' }],
  timing: { windup: 0.3, active: 0.04, recovery: 0.4 },
})
defineSwing({
  name: 'bow-shoot',
  weapon: 'bow',
  volumes: [{ kind: 'shot', height: 1.4, forward: 0.5, hand: 'right' }],
  timing: { windup: 0.55, active: 0.03, recovery: 0.42 },
})
/** At full draw. */
defineClip({
  name: 'bow-aim',
  length: 2,
  loop: true,
  grip: 'two',
  face: 'focused',
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    return {
      hips: [0, -0.1, 0.01],
      turn: [2, -80, 0],
      spine: [-2 - 0.6 * s, 4, 0],
      head: [0, -2, 0],
      armL: {
        reach: [0.06, 1.35 + 0.003 * s, 0.57],
        elbow: [0.9, -0.7, 0],
        blade: [-0.16, 1, 0],
        edge: [0, 0.1, 1],
        shrug: [0, 6],
        hand: 'grip',
      },
      armR: { reach: [0.07, 1.4 + 0.003 * s, -0.06], elbow: [1, 0.25, -0.6], wrist: [0, 0, 0], hand: 'pinch' },
      legL: { at: [0.08, 0, 0.28], foot: [0, 10, 0] },
      legR: { at: [0.1, 0, -0.28], foot: [0, 74, 0] },
    }
  },
})
/** Crouch, spring, and come down hard. `jump` leaves the ground, `land` returns to it. */
defineClip({
  name: 'leap',
  length: 1.3,
  markers: { jump: 0.24, land: 0.84 },
  events: [
    [0.24, 'jump'],
    [0.84, 'slam'],
  ],
  face: 'shout',
  keys: [
    [0, {}, 'quadOut'],
    [
      0.18,
      {
        hips: [0, -0.4, 0],
        turn: [30, 0, 0],
        spine: [22, 0, 0],
        head: [-4, 0, 0],
        arms: { upper: [0.3, -0.5, -0.9], fore: [0.2, -0.6, -0.8], hand: 'open' },
        legs: { at: [0.13, 0, 0.02], foot: [12, 12, 0], knee: [0.35, 0, 1] },
      },
      'quadIn',
    ],
    [
      0.28,
      {
        hips: [0, 0.06, 0.04],
        turn: [12, 0, 0],
        spine: [-12, 0, 0],
        head: [-10, 0, 0],
        arms: { upper: [0.4, 0.9, 0.5], fore: [0.2, 1, 0.3], hand: 'open' },
        legR: { at: [0.1, 0.02, -0.1], foot: [62, 0, 0] },
        legL: { at: [0.1, 0.04, -0.06], foot: [60, 0, 0] },
      },
    ],
    [
      0.55,
      {
        hips: [0, 0.08, 0],
        turn: [6, -8, 0],
        spine: [-20, -4, 0],
        head: [10, 0, 0],
        arms: { reach: [0.12, 1.92, -0.06], elbow: [1, 0.2, 0.3], hand: 'fist' },
        legR: { thigh: [0.16, -0.7, 0.5], shin: [0.05, -0.7, -0.9], foot: [34, 0, 0] },
        legL: { thigh: [0.14, -0.35, 0.95], shin: [0.05, -0.8, -0.6], foot: [30, 0, 0] },
      },
      'sineInOut',
    ],
    [
      0.76,
      {
        turn: [24, 0, 0],
        spine: [6, 0, 0],
        head: [20, 0, 0],
        arms: { reach: [0.12, 1.7, 0.36], elbow: [1, 0, 0.2], hand: 'fist' },
        legs: { thigh: [0.18, -0.9, 0.5], shin: [0.05, -1, -0.2], foot: [16, 0, 0] },
      },
      'quadIn',
    ],
    [
      0.86,
      {
        hips: [0, -0.46, 0.02],
        turn: [34, 0, 0],
        spine: [34, 0, 0],
        head: [22, 0, 0],
        arms: { reach: [0.2, 0.14, 0.42], elbow: [1, 0.2, -0.2], hand: 'fist' },
        legR: { at: [0.17, 0, -0.2], foot: [40, 20, 0], knee: [0.5, 0, 1] },
        legL: { at: [0.17, 0, 0.18], foot: [0, 16, 0], knee: [0.5, 0, 1] },
      },
      'sineInOut',
    ],
    [
      1.3,
      {
        hips: [0, -0.1, 0],
        turn: [6, -14, 0],
        spine: [8, 6, 0],
        head: [2, 0, 0],
        arms: { upper: [0.4, -0.9, 0.1], fore: [0.2, -0.6, 0.8], hand: 'relaxed' },
        legR: { at: [0.13, 0, -0.18], foot: [6, 28, 0] },
        legL: { at: [0.11, 0, 0.16], foot: [0, 8, 0] },
      },
    ],
  ],
})

// --- the worse for wear -----------------------------------------------------------
/** On one knee, breathing hard. */
defineClip({
  name: 'spent',
  length: 1.6,
  loop: true,
  face: 'pained',
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    return {
      hips: [0, -0.44 + 0.008 * s, 0],
      turn: [16, -6, 0],
      spine: [26 - 4 * s, 4, 2],
      head: [24 - 5 * Math.sin(TAU * t - 0.6), 0, 3],
      armR: { reach: [0.24, 0.62, 0.42], elbow: [0.9, 0.2, 0], blade: [0.1, -0.98, 0.1], edge: [0, 0, 1], hand: 'grip' },
      armL: { reach: [0.13, 0.52, 0.34], elbow: [1, 0.2, 0], wrist: [-20, 0, 0], hand: 'relaxed' },
      legL: { at: [0.13, 0, 0.26], foot: [0, 10, 0], knee: [0.25, 0, 1] },
      legR: { at: [0.13, 0, -0.26], foot: [60, 10, 0], knee: [0.2, -0.4, 1] },
    }
  },
})
/** Seeing stars. */
defineClip({
  name: 'dazed',
  length: 2.2,
  loop: true,
  face: 'sleepy',
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    const c = Math.cos(TAU * t)
    return {
      hips: [0.06 * s, -0.12, 0.03 * c],
      turn: [6 + 5 * c, -8, 8 * s],
      spine: [10 + 5 * c, 0, -4 * s],
      head: [16 + 9 * Math.cos(TAU * t - 0.8), 8 * s, 14 * Math.sin(TAU * t - 0.8)],
      armR: { upper: [0.3, -1, 0.05 - 0.1 * c], fore: [0.18, -1, 0.35 - 0.1 * c], hand: 'relaxed' },
      armL: { reach: [0.06 + 0.02 * s, 1.52 - 0.02 * c, 0.16], elbow: [1, -0.2, 0.4], wrist: [30, 0, 0], hand: 'relaxed' },
      legR: { at: [0.15, 0, -0.1], foot: [4, 22, 0] },
      legL: { at: [0.13, 0, 0.1], foot: [0, 10, 0] },
    }
  },
})
/** Flattened against a wall, then sliding down it. */
defineClip({
  name: 'wall-splat',
  length: 0.9,
  lead: 0,
  face: 'pained',
  keys: [
    [
      0,
      {
        hips: [0, 0.02, -0.1],
        turn: [-4, 0, 0],
        spine: [-8, 0, 0],
        head: [-22, 14, 0],
        arms: { upper: [1, 0.1, -0.15], fore: [0.8, 0.5, -0.1], wrist: [-20, 0, 0], hand: 'open' },
        legs: { at: [0.12, 0.08, 0.02], foot: [34, 10, 0] },
      },
      'quadOut',
    ],
    [0.16, { spine: [4, 0, 0], head: [4, 10, 0] }, 'sineInOut'],
    [
      0.9,
      {
        hips: [0.02, -0.3, -0.06],
        turn: [10, 0, 2],
        spine: [22, 0, 0],
        head: [28, 6, 4],
        arms: { upper: [0.4, -0.95, 0], fore: [0.2, -0.9, 0.4], wrist: [10, 0, 0], hand: 'relaxed' },
        legs: { at: [0.13, 0, 0.14], foot: [0, 12, 0] },
      },
    ],
  ],
})

// --- small acts -------------------------------------------------------------------
defineClip({
  name: 'pick-up',
  length: 1.15,
  markers: { take: 0.5 },
  events: [[0.5, 'take']],
  keys: [
    [0, {}, 'sineInOut'],
    [
      0.5,
      {
        hips: [0, -0.42, 0.02],
        turn: [34, -8, 0],
        spine: [30, -10, 0],
        head: [34, -6, 0],
        armR: { reach: [0.14, 0.1, 0.42], elbow: [0.8, 0.2, -0.3], wrist: [10, 0, 20], hand: 'open' },
        armL: { reach: [0.18, 0.5, 0.26], elbow: [0.9, 0.2, 0], wrist: [-20, 0, 0], hand: 'relaxed' },
        legR: { at: [0.11, 0, -0.18], foot: [44, 12, 0], knee: [0.3, 0, 1] },
        legL: { at: [0.12, 0, 0.2], foot: [0, 10, 0], knee: [0.3, 0, 1] },
      },
      'sineInOut',
    ],
    [0.62, { armR: { hand: 'grip' } }, 'sineInOut'],
    [
      1.15,
      {
        hips: [0, -0.012, 0],
        turn: [0, 0, 0],
        spine: [2, 0, 0],
        head: [6, 0, 0],
        armR: { reach: [0.2, 1.02, 0.3], elbow: [0.6, -0.9, -0.3], wrist: [0, 0, 60], hand: 'cup' },
        armL: { upper: [0.24, -1, -0.05], fore: [0.12, -1, 0.26], wrist: [8, 0, 10], hand: 'relaxed' },
        legs: { at: [0.085, 0, 0], foot: [0, 4, 0] },
      },
    ],
  ],
})
defineClip({
  name: 'offer',
  length: 1.6,
  markers: { give: 0.6 },
  events: [[0.6, 'give']],
  face: 'gentle',
  keys: [
    [0, {}, 'sineInOut'],
    [0.3, { armR: { reach: [0.16, 1.02, 0.26], elbow: [0.6, -0.9, -0.3], wrist: [0, 0, 70], hand: 'cup' }, head: [10, 0, 0] }, 'sineInOut'],
    [
      0.62,
      {
        hips: [0, -0.03, 0.05],
        turn: [6, 8, 0],
        spine: [6, 6, 0],
        head: [2, 0, 5],
        armR: { reach: [0.14, 1.1, 0.6], elbow: [0.5, -0.9, 0], wrist: [-8, 0, 84], hand: 'flat' },
        legR: { at: [0.09, 0, 0.12], foot: [0, 6, 0] },
        legL: { at: [0.09, 0, -0.08], foot: [6, 8, 0] },
      },
    ],
    [1.05, { head: [0, 0, 6] }, 'sineInOut'],
    [
      1.6,
      {
        hips: [0, -0.012, 0],
        turn: [0, 0, 0],
        spine: [2, 0, 0],
        head: [0, 0, 0],
        armR: { upper: [0.24, -1, -0.05], fore: [0.12, -1, 0.26], wrist: [8, 0, 10], hand: 'relaxed' },
        legs: { at: [0.085, 0, 0], foot: [0, 4, 0] },
      },
    ],
  ],
})
/** Leaning into something heavy. */
defineClip({
  name: 'push',
  length: 1.2,
  loop: true,
  face: 'focused',
  cycle: (t) => {
    const g = gaitPose(0.8, t, 0, { stride: 0.7, knees: 0.6 })
    return {
      ...g,
      hips: [0, -0.24 + 0.01 * Math.sin(TAU * t * 2), 0.1],
      turn: [26, 0, 0],
      spine: [10, 0, 0],
      head: [6, 0, 0],
      arms: { reach: [0.2, 1.12, 0.66], elbow: [0.8, -0.6, 0], wrist: [-66, 0, 0], hand: 'flat' },
    }
  },
})

// --- moving in a fight -------------------------------------------------------------
const PACES: [string, number, number][] = [
  ['walk-back', 1.3, Math.PI],
  ['jog-back', 2.8, Math.PI],
  ['strafe-left', 2.6, Math.PI / 2],
  ['strafe-right', 2.6, -Math.PI / 2],
]
for (const [name, speed, angle] of PACES) {
  const length = cycleTime(speed, 0.8)
  defineClip({
    name,
    length,
    loop: true,
    cycle: (t) => gaitPose(speed, t, angle, { stride: 0.8 }),
    events: [
      [0, 'step-right'],
      [length / 2, 'step-left'],
    ],
  })
}
