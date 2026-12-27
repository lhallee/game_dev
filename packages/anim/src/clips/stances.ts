import type { PoseDef } from '../clip/posing.ts'

/**
 * Ready stances: how someone stands with each kind of weapon, about to act.
 * Attacks start from and return to these.
 */
export const STANCES = {
  /** Blade up in the right hand, left hand free to balance, point, or cast. */
  sword: {
    hips: [0.01, -0.1, 0],
    turn: [5, -30, 0],
    spine: [7, 8, 0],
    armR: { reach: [0.27, 0.98, 0.26], elbow: [0.7, -0.7, -0.5], blade: [-0.16, 0.6, 0.78], edge: [0, -0.7, 0.6], hand: 'grip' },
    armL: { upper: [0.34, -0.9, 0.3], fore: [-0.25, 0.1, 1], wrist: [-14, 0, -20], hand: 'relaxed' },
    legL: { at: [0.06, 0, 0.23], foot: [0, 6, 0] },
    legR: { at: [0.11, 0, -0.25], foot: [10, 38, 0] },
  },
  /** Both hands on a long hilt, blade rising in front. */
  greatsword: {
    hips: [0, -0.13, -0.02],
    turn: [6, -34, 0],
    spine: [10, 14, 0],
    armR: { reach: [0.12, 0.98, 0.32], elbow: [0.8, -0.6, -0.2], blade: [-0.12, 0.72, 0.62], edge: [0, -0.6, 0.7], hand: 'grip' },
    armL: { reach: [-0.13, 0.83, 0.22], elbow: [0.7, -0.6, -0.2], blade: [-0.12, 0.72, 0.62], edge: [0, -0.6, 0.7], hand: 'grip' },
    legL: { at: [0.09, 0, 0.26], foot: [0, 8, 0] },
    legR: { at: [0.14, 0, -0.28], foot: [8, 42, 0] },
  },
  /** A lighter two-handed blade: hilt at the hip, point toward the eyes. */
  longsword: {
    hips: [0, -0.1, -0.01],
    turn: [5, -30, 0],
    spine: [8, 14, 0],
    armR: { reach: [0.12, 1.02, 0.3], elbow: [0.8, -0.7, -0.2], blade: [-0.13, 0.5, 0.86], edge: [0, -0.85, 0.5], hand: 'grip' },
    armL: { reach: [-0.09, 0.93, 0.16], elbow: [0.7, -0.6, -0.4], blade: [-0.13, 0.5, 0.86], edge: [0, -0.85, 0.5], hand: 'grip' },
    legL: { at: [0.08, 0, 0.24], foot: [0, 8, 0] },
    legR: { at: [0.12, 0, -0.25], foot: [10, 40, 0] },
  },
  /** One blade forward, one low behind. */
  dual: {
    hips: [0, -0.14, 0],
    turn: [10, -32, 0],
    spine: [10, 6, 0],
    armR: { reach: [0.36, 0.92, 0.02], elbow: [0.6, -0.4, -0.8], blade: [0.35, 0.25, 0.9], edge: [0.1, -0.9, 0.2], hand: 'grip' },
    armL: { reach: [0.14, 1.12, 0.4], elbow: [0.9, -0.5, -0.1], blade: [0.5, 0.62, 0.6], edge: [0, -0.6, 0.6], hand: 'grip' },
    legL: { at: [0.08, 0, 0.28], foot: [0, 6, 0] },
    legR: { at: [0.13, 0, -0.3], foot: [18, 40, 0] },
  },
  /** Point toward the enemy, rear hand by the hip. */
  spear: {
    hips: [0, -0.12, -0.02],
    turn: [5, -52, 0],
    spine: [6, 12, 0],
    armR: { reach: [0.25, 0.93, -0.12], elbow: [0.6, -0.1, -1], blade: [-0.2, 0.1, 0.97], edge: [0, -1, 0], hand: 'grip' },
    armL: { reach: [0.06, 1.04, 0.42], elbow: [0.6, -1, 0], blade: [-0.2, 0.1, 0.97], edge: [0, -1, 0], hand: 'grip' },
    legL: { at: [0.06, 0, 0.3], foot: [0, 4, 0] },
    legR: { at: [0.12, 0, -0.3], foot: [6, 55, 0] },
  },
  /** A staff held upright and a little forward, the other hand ready to cast. */
  staff: {
    hips: [0, -0.05, 0],
    turn: [2, -22, 0],
    spine: [3, 8, 0],
    armR: { reach: [0.32, 1.06, 0.24], elbow: [0.7, -0.8, -0.3], blade: [0.04, 0.98, 0.14], edge: [0, -0.1, 1], hand: 'grip' },
    armL: { upper: [0.3, -0.92, 0.2], fore: [0.05, -0.1, 1], wrist: [-20, 0, 30], hand: 'cast' },
    legL: { at: [0.07, 0, 0.16], foot: [0, 8, 0] },
    legR: { at: [0.1, 0, -0.16], foot: [4, 32, 0] },
  },
  /** A shield in front, the weapon drawn back beside the shoulder to go over the rim. */
  shield: {
    hips: [0.01, -0.14, -0.01],
    turn: [7, -34, 0],
    spine: [9, 12, 0],
    armR: { reach: [0.33, 1.2, -0.05], elbow: [0.8, -0.3, -0.9], blade: [-0.2, 0.24, 0.95], edge: [0, -1, 0.1], hand: 'grip' },
    armL: { reach: [0.05, 1.12, 0.42], elbow: [0.9, -0.6, -0.1], blade: [0.06, 1, 0.08], edge: [0.08, -0.08, 1], hand: 'grip' },
    legL: { at: [0.08, 0, 0.28], foot: [0, 6, 0] },
    legR: { at: [0.13, 0, -0.29], foot: [8, 42, 0] },
  },
  /** Fists up, light on the feet. */
  unarmed: {
    hips: [0, -0.11, 0],
    turn: [8, -34, 0],
    spine: [10, 6, 0],
    armR: { reach: [0.1, 1.24, 0.22], elbow: [0.6, -0.9, -0.2], wrist: [0, 0, -10], hand: 'fist' },
    armL: { reach: [0.12, 1.28, 0.42], elbow: [0.6, -0.9, 0], wrist: [0, 0, -14], hand: 'fist' },
    legL: { at: [0.08, 0, 0.24], foot: [4, 8, 0] },
    legR: { at: [0.12, 0, -0.26], foot: [16, 38, 0] },
  },
  /** Bow in the left hand, arrow hand near the string. */
  bow: {
    hips: [0, -0.07, 0],
    turn: [3, -62, 0],
    spine: [2, 6, 0],
    armL: { reach: [0.12, 1.06, 0.4], elbow: [0.8, -0.6, 0], blade: [0.25, 0.95, 0.2], edge: [0, -0.2, 1], hand: 'grip' },
    armR: { reach: [0.16, 1.04, 0.2], elbow: [1, -0.3, -0.4], wrist: [10, 0, 0], hand: 'pinch' },
    legL: { at: [0.08, 0, 0.24], foot: [0, 6, 0] },
    legR: { at: [0.1, 0, -0.24], foot: [0, 60, 0] },
  },
} satisfies Record<string, PoseDef>
export type StanceName = keyof typeof STANCES
