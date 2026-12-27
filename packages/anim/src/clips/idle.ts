import { TAU } from '@gf/core'
import { defineClip } from '../clip/clip.ts'
import type { PoseDef, V3 } from '../clip/posing.ts'
import { STANCES } from './stances.ts'

/**
 * Standing still, which is never quite still: weight shifts, the chest rises,
 * and the head follows a moment later. `breaths` is how many fit in the loop.
 */
function alive(base: PoseDef, o: { breaths?: number; sway?: number; depth?: number; bob?: number } = {}) {
  const { breaths = 1, sway = 1, depth = 1, bob = 0 } = o
  const add = (v: V3 | undefined, x: number, y: number, z: number): V3 => [(v?.[0] ?? 0) + x, (v?.[1] ?? 0) + y, (v?.[2] ?? 0) + z]
  const arm = (a: PoseDef['armR'], lift: number, side: number) => {
    if (!a) return a
    if (a.reach) return { ...a, reach: add(a.reach, 0, lift * 0.012 + bob * 0.004 * side, lift * 0.004) }
    return { ...a, upper: add(a.upper, lift * 0.02, 0, 0), fore: add(a.fore, 0, lift * 0.012, 0) }
  }
  return (t: number): PoseDef => {
    const b = Math.sin(TAU * t * breaths)
    const late = Math.sin(TAU * t * breaths - 0.7)
    const s = Math.sin(TAU * t)
    const s2 = Math.sin(TAU * t * 2 + 0.6)
    return {
      ...base,
      hips: add(base.hips ?? [0, -0.012, 0], 0.012 * s * sway, -0.004 * depth + 0.004 * b * depth + bob * 0.012 * s2, 0.003 * s2 * sway),
      turn: add(base.turn, 0, 1.2 * s * sway, 0.8 * s * sway),
      spine: add(base.spine ?? [2, 0, 0], -1.5 * b * depth, -0.8 * s * sway, -1.1 * s * sway),
      head: add(base.head, 0.9 * late * depth, 1.4 * Math.sin(TAU * t - 1) * sway, 0.5 * s * sway),
      armR: arm({ ...base.arms, ...base.armR }, late * depth, 1),
      armL: arm({ ...base.arms, ...base.armL }, late * depth, -1),
    }
  }
}

const EASY: PoseDef = {
  hips: [0.018, -0.014, 0],
  turn: [0, -4, 1.5],
  spine: [2, 2, -1.5],
  armR: { upper: [0.26, -1, -0.06], fore: [0.1, -1, 0.24], wrist: [8, 0, 10], hand: 'relaxed' },
  armL: { upper: [0.25, -1, -0.1], fore: [0.1, -1, 0.3], wrist: [10, 0, 14], hand: 'relaxed' },
  legR: { at: [0.08, 0, 0], foot: [0, 7, 0] },
  legL: { at: [0.105, 0, 0.05], foot: [0, 13, 0], knee: [0.2, 0, 1] },
}

defineClip({ name: 'idle', length: 4, loop: true, cycle: alive(EASY, { breaths: 1 }) })

/** Weight on one hip, looking about. */
defineClip({
  name: 'idle-look',
  length: 6.5,
  lead: 0.12,
  base: EASY,
  keys: [
    [0, {}],
    [0.8, { head: [2, 26, 2], spine: [2, 10, -2] }, 'sineInOut'],
    [1.7, { head: [-3, 34, 2], spine: [1, 13, -2] }],
    [2.6, { hips: [-0.03, -0.02, 0], turn: [0, -2, -3], spine: [2, -4, 3], head: [0, 0, -1] }],
    [3.5, { head: [1, -30, -3], spine: [2, -12, 3] }, 'sineInOut'],
    [4.7, { head: [-4, -34, -3], spine: [1, -14, 3] }],
    [6.5, { ...EASY, head: [0, 0, 0] }],
  ],
})

/** Hands on hips, chest out. */
defineClip({
  name: 'idle-proud',
  length: 4,
  loop: true,
  cycle: alive(
    {
      hips: [0.02, -0.01, 0.01],
      spine: [-4, 0, 0],
      head: [-3, 0, 0],
      arms: { reach: [0.185, 0.96, 0.02], elbow: [1, 0.05, -0.35], wrist: [-30, 20, 40], hand: 'relaxed' },
      legs: { at: [0.15, 0, 0], foot: [0, 14, 0], knee: [0.25, 0, 1] },
    },
    { breaths: 1, sway: 0.5 },
  ),
})

/** Arms folded. */
defineClip({
  name: 'idle-crossed',
  length: 5,
  loop: true,
  cycle: alive(
    {
      hips: [0.03, -0.014, 0],
      turn: [0, 0, 2],
      spine: [0, 0, -2],
      head: [2, 0, 1],
      armR: { reach: [-0.1, 1.16, 0.2], elbow: [0.9, -0.6, 0.3], wrist: [6, 0, 40], hand: 'relaxed' },
      armL: { reach: [-0.08, 1.12, 0.235], elbow: [0.9, -0.6, 0.3], wrist: [10, 0, 60], hand: 'flat' },
      legR: { at: [0.09, 0, 0], foot: [0, 8, 0] },
      legL: { at: [0.12, 0, 0.09], foot: [0, 18, 0], knee: [0.3, 0, 1] },
    },
    { breaths: 1, sway: 0.7 },
  ),
})

/** Out of breath, hands on knees. */
defineClip({
  name: 'idle-tired',
  length: 1.5,
  loop: true,
  cycle: alive(
    {
      hips: [0, -0.12, -0.12],
      turn: [22, 0, 0],
      spine: [26, 0, 0],
      head: [26, 0, 0],
      arms: { reach: [0.17, 0.56, 0.2], elbow: [0.8, 0, -0.6], wrist: [-24, 0, -20], hand: 'relaxed' },
      legs: { at: [0.16, 0, 0], foot: [0, 12, 0], knee: [0.25, 0, 1] },
    },
    { breaths: 1, sway: 0.2, depth: 3 },
  ),
})

/** Hugging against the cold, with a shiver. */
defineClip({
  name: 'idle-cold',
  length: 3,
  loop: true,
  cycle: (t) => {
    const s = Math.sin(TAU * t)
    const shiver = Math.sin(TAU * t * 27) * Math.max(0, Math.sin(TAU * t * 2)) ** 2
    const rub = Math.sin(TAU * t * 5) * Math.max(0, Math.sin(TAU * t - 0.4))
    return {
      hips: [0.012 * s, -0.045 + shiver * 0.0025, 0],
      turn: [4, 0, 0],
      spine: [15 + shiver * 0.7, 1.5 * s, 0],
      head: [12, 3 * s, shiver * 0.6],
      armR: { reach: [-0.15, 1.2 + 0.045 * rub, 0.15], elbow: [0.5, -0.9, 0.6], wrist: [28, 0, 0], shrug: [10, 6], hand: 'relaxed' },
      armL: { reach: [-0.15, 1.14 - 0.045 * rub, 0.19], elbow: [0.5, -0.9, 0.6], wrist: [28, 0, 0], shrug: [10, 6], hand: 'relaxed' },
      legs: { at: [0.06, 0, 0], foot: [0, -4, 0], knee: [-0.05, 0, 1] },
    }
  },
})

/** Ready for a fight, one per kind of weapon: `ready-sword`, `ready-greatsword`... */
for (const [name, pose] of Object.entries(STANCES))
  defineClip({
    name: `ready-${name}`,
    length: 2.4,
    loop: true,
    cycle: alive(pose, { breaths: 1, sway: 0.8, bob: name === 'unarmed' || name === 'dual' ? 1 : 0.4 }),
  })
