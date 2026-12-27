import type { Layer, SoundDef } from '../synth/types.ts'
import { debris, snap, spray, strike, sub, thud, whoosh } from './parts.ts'

/**
 * Blades, blunt things, bows, and what happens when they land. Every hit is
 * built from the same parts: a snap you hear on any speaker, a body that says
 * what was hit, and weight underneath.
 */

/** The weight of a blow, dropping through the chest. `k` is 0 for light and 1 for heavy. */
const drop = (k: number, gain: number): Layer => ({
  kind: 'tone',
  freq: [
    [0, 190 - 40 * k],
    [0.03, 105 - 22 * k],
    [0.16 + 0.08 * k, 58 - 10 * k],
  ],
  env: [0.0015, 0.022 + 0.02 * k, 0.1 + 0.09 * k],
  gain,
  drive: 0.25,
  vary: { pitch: 1.5, gain: 1 },
})

/** Tones shed by the edge of a fast blade, as a wire hums in wind. */
const edge = (seconds: number, low: number, high: number, gain: number): Layer =>
  whoosh({ seconds, low, high, end: low * 1.15, peak: 0.46, q: 9, gain, color: 'white' })

const swings: SoundDef[] = [
  {
    name: 'swing/light',
    loudness: 'soft',
    level: 5,
    variations: 6,
    scatter: 1.2,
    layers: [
      whoosh({ seconds: 0.21, low: 520, high: 2300, end: 900, peak: 0.42, q: 1.2 }),
      edge(0.18, 900, 1900, -9),
      whoosh({ seconds: 0.17, low: 3000, high: 8200, end: 4200, peak: 0.45, q: 0.9, gain: -12 }),
    ],
  },
  {
    name: 'swing/heavy',
    loudness: 'soft',
    level: 9,
    variations: 5,
    scatter: 1,
    layers: [
      whoosh({ seconds: 0.42, low: 170, high: 1050, end: 330, peak: 0.5, q: 1 }),
      edge(0.36, 380, 860, -8),
      whoosh({ seconds: 0.4, low: 70, high: 190, end: 80, peak: 0.52, q: 1.4, gain: 5, color: 'brown' }),
      whoosh({ seconds: 0.32, low: 1800, high: 5600, end: 2400, peak: 0.52, q: 0.9, gain: -13 }),
    ],
  },
  {
    name: 'swing/thrust',
    loudness: 'soft',
    level: 5,
    variations: 5,
    layers: [whoosh({ seconds: 0.17, low: 700, high: 3200, end: 2100, peak: 0.62, q: 1.6 }), edge(0.15, 1500, 2900, -8)],
  },
  {
    name: 'swing/blunt',
    loudness: 'soft',
    level: 7,
    variations: 5,
    layers: [
      whoosh({ seconds: 0.34, low: 150, high: 720, end: 260, peak: 0.5, q: 1.1 }),
      whoosh({ seconds: 0.34, low: 80, high: 200, end: 90, peak: 0.52, gain: 3, color: 'brown' }),
    ],
  },
  {
    name: 'swing/staff',
    loudness: 'soft',
    level: 5,
    variations: 5,
    layers: [
      whoosh({ seconds: 0.27, low: 300, high: 1250, end: 480, peak: 0.45, q: 2.6 }),
      whoosh({ seconds: 0.24, low: 900, high: 2600, end: 1200, gain: -9 }),
    ],
  },
  {
    name: 'swing/fist',
    loudness: 'soft',
    level: 1,
    variations: 5,
    layers: [
      whoosh({ seconds: 0.14, low: 420, high: 1500, end: 700, peak: 0.45 }),
      spray(
        900,
        4200,
        [
          [0, 0],
          [0.03, 1],
          [0.1, 0],
        ],
        { gain: -10, color: 'pink' },
      ),
    ],
  },
  {
    name: 'swing/spin',
    loudness: 'soft',
    level: 8,
    variations: 3,
    stereo: true,
    layers: [0, 0.16, 0.31, 0.45].flatMap((at, i) => [
      whoosh({
        at,
        seconds: 0.28,
        low: 260,
        high: 1500 + i * 160,
        end: 420,
        peak: 0.45,
        q: 1.2,
        gain: -3 + i,
        pan: i % 2 === 0 ? -0.5 : 0.5,
        width: 0.4,
      }),
      { ...edge(0.24, 600, 1300 + i * 120, -11 + i), at },
    ]),
  },
  {
    name: 'swing/giant',
    loudness: 'loud',
    level: -4,
    variations: 3,
    about: 'Something the size of a tree passing overhead.',
    layers: [
      whoosh({ seconds: 0.9, low: 90, high: 520, end: 130, peak: 0.55, q: 0.9 }),
      whoosh({ seconds: 0.9, low: 38, high: 105, end: 44, peak: 0.55, q: 1.6, gain: 7, color: 'brown' }),
      whoosh({ seconds: 0.7, low: 700, high: 2400, end: 900, peak: 0.6, gain: -12 }),
    ],
  },
]

const blades: SoundDef[] = [
  {
    name: 'sword/draw',
    loudness: 'normal',
    level: -3,
    variations: 3,
    about: 'Steel leaving a scabbard, ringing as it clears.',
    layers: [
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.03, 0.35],
          [0.2, 0.75],
          [0.27, 1],
          [0.3, 0],
        ],
        through: { material: 'blade', freq: 620, decay: 0.55 },
        filters: [
          {
            type: 'high',
            freq: [
              [0, 900],
              [0.28, 2600],
            ],
          },
        ],
        gain: -1,
      },
      spray(
        [
          [0, 1600],
          [0.28, 3800],
        ],
        12000,
        [
          [0, 0],
          [0.02, 0.5],
          [0.24, 1],
          [0.29, 0],
        ],
        { gain: -11 },
      ),
      strike('blade', 1240, { at: 0.275, gain: -5, decay: 1.1, hardness: 0.75 }),
      thud(170, { gain: -10 }),
    ],
  },
  {
    name: 'sword/sheath',
    loudness: 'soft',
    level: 5,
    variations: 3,
    layers: [
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.03, 0.6],
          [0.2, 0.5],
          [0.25, 0],
        ],
        through: { material: 'blade', freq: 700, decay: 0.12 },
        filters: [
          {
            type: 'high',
            freq: [
              [0, 2400],
              [0.25, 1000],
            ],
          },
        ],
        gain: -6,
      },
      strike('wood', 420, { at: 0.24, gain: 0, hardness: 0.55 }),
      strike('blade', 1500, { at: 0.245, gain: -13, decay: 0.12, hardness: 0.8 }),
      thud(120, { at: 0.24, gain: -2 }),
    ],
  },
  {
    name: 'sword/clash',
    loudness: 'normal',
    level: 3,
    variations: 5,
    layers: [
      strike('blade', 930, { gain: 0, decay: 0.5, hardness: 0.95 }),
      strike('blade', 1410, { gain: -4, decay: 0.35, hardness: 1 }),
      snap({ gain: -3, low: 2500 }),
      thud(190, { gain: -5, hardness: 0.6 }),
      debris({ seconds: 0.18, density: 130, low: 4500, high: 11000, length: [0.004, 0.02], gain: -14, grain: 'ping' }),
    ],
  },
  {
    name: 'sword/scrape',
    loudness: 'normal',
    level: -2,
    variations: 3,
    layers: [
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.04, 1],
          [0.3, 0.7],
          [0.5, 0],
        ],
        through: { material: 'blade', freq: 780, decay: 0.3 },
        filters: [{ type: 'high', freq: 1500 }],
        tremolo: {
          rate: [
            [0, 60],
            [0.5, 25],
          ],
          depth: 0.6,
          shape: 'random',
        },
      },
      spray(
        3500,
        12000,
        [
          [0, 0],
          [0.05, 1],
          [0.45, 0],
        ],
        { gain: -12 },
      ),
    ],
  },
]

/** What each target sounds like when struck. `k` is 0 for light hits and 1 for heavy ones. */
const targets: Record<string, { level: number; body: (k: number) => Layer[] }> = {
  flesh: {
    level: 0,
    body: (k) => [
      drop(k, -2 + 2.5 * k),
      thud(165 - 50 * k, { gain: -1, decay: 1.7, hardness: 0.35 }),
      // Muscle and cloth giving way.
      {
        kind: 'noise',
        color: 'pink',
        env: [0.001, 0.012, 0.085 + 0.05 * k],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 1300],
              [0.05, 480],
              [0.16, 260],
            ],
            q: 0.8,
          },
        ],
        gain: -1,
        vary: { pitch: 3, gain: 1 },
      },
      snap({ low: 1400, seconds: 0.016, gain: -4 }),
      spray(1700, 6500, [0.0006, 0.004, 0.034], { gain: -5 }),
      // A wet edge, late and quiet.
      debris({
        at: 0.018,
        seconds: 0.13 + 0.06 * k,
        density: 260,
        low: 700,
        high: 2600,
        length: [0.004, 0.014],
        grain: 'noise',
        range: 14,
        q: 2.5,
        gain: -14,
      }),
    ],
  },
  metal: {
    level: 2,
    body: (k) => [
      strike('plate', 420 - 130 * k, { gain: 0, decay: 0.8 + 0.5 * k, hardness: 0.85 }),
      strike('blade', 1150, { gain: -7, decay: 0.32, hardness: 0.95 }),
      thud(170 - 40 * k, { gain: -3, hardness: 0.6 }),
      debris({ seconds: 0.16, density: 90, low: 4000, high: 10000, length: [0.004, 0.02], gain: -16, grain: 'ping' }),
    ],
  },
  wood: {
    level: 1,
    body: (k) => [
      strike('wood', 330 - 90 * k, { gain: 0, decay: 1.2, hardness: 0.8 }),
      strike('hollow', 190 - 50 * k, { gain: -2, hardness: 0.5 }),
      thud(120 - 25 * k, { gain: -2, hardness: 0.5 }),
      debris({ seconds: 0.14 + 0.16 * k, density: 90, low: 1200, high: 5500, length: [0.003, 0.014], gain: -11, q: 5, at: 0.01 }),
    ],
  },
  stone: {
    level: 1.5,
    body: (k) => [
      strike('stone', 720 - 210 * k, { gain: 0, decay: 1.3, hardness: 0.95 }),
      strike('stone', 1650, { gain: -6, decay: 0.7, hardness: 1 }),
      thud(140 - 40 * k, { gain: 0, hardness: 0.6 }),
      debris({ seconds: 0.22 + 0.3 * k, density: 90 + 90 * k, low: 1100, high: 5200, length: [0.004, 0.022], gain: -9, q: 5, at: 0.015 }),
    ],
  },
  bone: {
    level: 0,
    body: (k) => [
      strike('bone', 760 - 140 * k, { gain: 0, decay: 1.3, hardness: 0.85 }),
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 500],
          [0.03, 260],
          [0.09 + 0.05 * k, 40],
        ],
        freq: [900, 3600],
        length: [0.002, 0.008],
        q: 6,
        gain: -5,
      },
      thud(130, { gain: -2 }),
    ],
  },
  leather: {
    level: -1,
    body: (k) => [
      drop(k, -4 + 2.5 * k),
      thud(170 - 40 * k, { gain: 1, hardness: 0.5 }),
      { kind: 'noise', color: 'pink', env: [0.0008, 0.004, 0.05], filters: [{ type: 'band', freq: 950, q: 1.4 }], gain: -1 },
      spray(1600, 5000, [0.001, 0.003, 0.04], { gain: -10 }),
    ],
  },
  ice: {
    level: 1.5,
    body: (k) => [
      strike('ice', 1500 - 350 * k, { gain: 0, decay: 1.2, hardness: 0.95 }),
      strike('glass', 2300, { gain: -8, decay: 0.5, hardness: 1 }),
      {
        kind: 'grains',
        grain: 'ping',
        density: [
          [0, 420],
          [0.06, 160],
          [0.3 + 0.2 * k, 8],
        ],
        freq: [2200, 9500],
        length: [0.006, 0.05],
        range: 26,
        gain: -6,
      },
      thud(160 - 40 * k, { gain: -4, hardness: 0.6 }),
    ],
  },
  earth: {
    level: 0,
    body: (k) => [
      thud(95 - 25 * k, { gain: 3, decay: 1.6, hardness: 0.3 }),
      spray(200, 2300, [0.002, 0.016, 0.12 + 0.08 * k], { gain: -5, color: 'pink' }),
      debris({ seconds: 0.25 + 0.2 * k, density: 130, low: 900, high: 4200, length: [0.003, 0.014], gain: -11, at: 0.02 }),
    ],
  },
  water: {
    level: 1,
    body: (k) => [
      thud(140 - 40 * k, { gain: -3 }),
      spray(
        700,
        7500,
        [
          [0, 0],
          [0.006, 1],
          [0.07, 0.4],
          [0.3 + 0.2 * k, 0],
        ],
        { gain: -1 },
      ),
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 60],
          [0.05, 160],
          [0.45, 10],
        ],
        freq: [420, 2200],
        length: [0.01, 0.045],
        sweep: 6,
        gain: -6,
      },
    ],
  },
  glass: {
    level: 0,
    body: (k) => [
      strike('glass', 1700 - 300 * k, { gain: 0, decay: 0.9, hardness: 1 }),
      {
        kind: 'grains',
        grain: 'ping',
        density: [
          [0, 300],
          [0.05, 120],
          [0.3, 10],
        ],
        freq: [3000, 11000],
        length: [0.01, 0.07],
        gain: -8,
      },
    ],
  },
  cloth: {
    level: -4,
    body: () => [thud(130, { gain: 0, hardness: 0.2 }), spray(500, 3200, [0.002, 0.012, 0.08], { gain: -5, color: 'pink' })],
  },
  spirit: {
    level: 1,
    body: (k) => [
      {
        kind: 'tone',
        freq: [
          [0, 720],
          [0.35, 170],
        ],
        fm: {
          ratio: 1.41,
          index: [
            [0, 3],
            [0.3, 0.4],
          ],
        },
        env: [0.002, 0.02, 0.4 + 0.2 * k],
        gain: -5,
        width: 0.6,
      },
      {
        kind: 'voice',
        freq: [
          [0, 420],
          [0.4, 230],
        ],
        vowel: [
          [0, 'e'],
          [0.3, 'o'],
        ],
        breath: 0.75,
        env: [0.01, 0.05, 0.45],
        gain: -3,
      },
      thud(120, { gain: -2 }),
      spray(3000, 11000, [0.002, 0.02, 0.24], { gain: -14 }),
    ],
  },
}

const hits: SoundDef[] = Object.entries(targets).flatMap(([name, t]) => [
  {
    name: `hit/${name}`,
    loudness: 'normal' as const,
    level: t.level,
    variations: 5,
    priority: 6,
    scatter: 0.9,
    stereo: name === 'spirit',
    reverb: name === 'spirit' ? { decay: 1.1, mix: 0.25 } : undefined,
    layers: [snap({ gain: name === 'cloth' || name === 'spirit' ? -16 : -6 }), ...t.body(0)],
  },
  {
    name: `hit/${name}-heavy`,
    loudness: 'loud' as const,
    level: t.level - 2,
    variations: 4,
    priority: 8,
    scatter: 0.7,
    drive: 0.25,
    stereo: name === 'spirit',
    reverb: name === 'spirit' ? { decay: 1.4, mix: 0.3 } : undefined,
    layers: [
      snap({ gain: -3, low: 1100, seconds: 0.035 }),
      ...t.body(1),
      sub(120, 42, 0.2, { gain: 1 }),
      {
        kind: 'noise' as const,
        color: 'brown' as const,
        env: [0.001, 0.01, 0.14] as const,
        filters: [{ type: 'low' as const, freq: 500 }],
        gain: 6,
      },
    ],
  },
])

const defense: SoundDef[] = [
  {
    name: 'guard/raise',
    loudness: 'soft',
    level: 2,
    variations: 4,
    layers: [
      spray(600, 3600, [0.01, 0.03, 0.09], { color: 'pink', gain: -3 }),
      strike('plate', 800, { at: 0.05, gain: -11, decay: 0.12, hardness: 0.5 }),
      thud(150, { at: 0.05, gain: -4 }),
    ],
  },
  {
    name: 'block/metal',
    loudness: 'normal',
    level: 3,
    variations: 5,
    priority: 7,
    layers: [
      strike('plate', 300, { gain: 0, decay: 0.7, hardness: 0.8 }),
      strike('blade', 860, { gain: -5, decay: 0.3, hardness: 0.95 }),
      snap({ gain: -5, low: 2000 }),
      thud(120, { gain: 0, decay: 1.4, hardness: 0.5 }),
      debris({ seconds: 0.2, density: 90, low: 4000, high: 11000, grain: 'ping', length: [0.004, 0.02], gain: -15 }),
    ],
  },
  {
    name: 'block/wood',
    loudness: 'normal',
    level: 2,
    variations: 4,
    priority: 7,
    layers: [
      strike('hollow', 160, { gain: 2, decay: 1.2, hardness: 0.6 }),
      strike('wood', 420, { gain: -3, hardness: 0.85 }),
      snap({ gain: -8 }),
      thud(110, { gain: 0, hardness: 0.5 }),
    ],
  },
  {
    name: 'parry/ring',
    loudness: 'loud',
    level: -1,
    variations: 4,
    priority: 10,
    scatter: 0.25,
    stereo: true,
    reverb: { decay: 1.8, mix: 0.16, damp: 9000 },
    about: 'A perfect parry. Bright, clean, and long: the reward you listen for.',
    layers: [
      strike('blade', 1174.7, { gain: 0, decay: 2.1, hardness: 1, vary: { pitch: 0.15 }, width: 0.5 }),
      strike('blade', 1760, { gain: -5, decay: 1.7, hardness: 1, vary: { pitch: 0.15 }, width: 0.7 }),
      strike('bell', 2349.3, { gain: -10, decay: 0.5, hardness: 0.9, vary: { pitch: 0.1 }, width: 0.8 }),
      snap({ gain: 0, low: 2600, seconds: 0.03 }),
      sub(170, 55, 0.22, { gain: 3 }),
      thud(210, { gain: 0, hardness: 0.7 }),
      debris({ seconds: 0.4, density: 150, low: 5000, high: 13000, grain: 'ping', length: [0.006, 0.05], gain: -13, width: 1 }),
    ],
  },
  {
    name: 'parry/deflect',
    loudness: 'normal',
    level: 4,
    variations: 4,
    priority: 9,
    stereo: true,
    reverb: { decay: 0.9, mix: 0.12 },
    layers: [
      strike('blade', 1320, { gain: 0, decay: 0.9, hardness: 1, width: 0.5 }),
      { ...edge(0.3, 1800, 3600, -4), at: 0.01 },
      snap({ gain: -3, low: 2600 }),
      thud(180, { gain: -2, hardness: 0.6 }),
    ],
  },
  {
    name: 'guard/break',
    loudness: 'loud',
    level: 0,
    variations: 3,
    priority: 10,
    stereo: true,
    drive: 0.2,
    reverb: { decay: 1.2, mix: 0.14 },
    layers: [
      strike('plate', 210, { gain: 2, decay: 1.3, hardness: 0.9, width: 0.4 }),
      snap({ gain: 1, low: 900, seconds: 0.05 }),
      sub(150, 36, 0.4, { gain: 4 }),
      debris({ seconds: 0.7, density: 170, low: 1500, high: 8000, grain: 'ping', length: [0.01, 0.07], gain: -7, width: 1 }),
      {
        kind: 'tone',
        wave: 'saw',
        freq: [
          [0, 330],
          [0.5, 70],
        ],
        env: [0.002, 0.03, 0.5],
        filters: [{ type: 'low', freq: 1500 }],
        gain: -10,
      },
    ],
  },
  {
    name: 'shield/bash',
    loudness: 'loud',
    level: -2,
    variations: 3,
    priority: 8,
    layers: [
      strike('hollow', 120, { gain: 3, decay: 1.3, hardness: 0.5 }),
      strike('plate', 260, { gain: -3, decay: 0.5, hardness: 0.7 }),
      thud(85, { gain: 4, decay: 2 }),
      snap({ gain: -4 }),
    ],
  },
]

const ranged: SoundDef[] = [
  {
    name: 'bow/draw',
    loudness: 'soft',
    level: 1,
    variations: 3,
    layers: [
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 20],
          [0.4, 60],
          [0.75, 90],
        ],
        freq: [420, 1500],
        length: [0.004, 0.014],
        q: 8,
        range: 16,
      },
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.2, 0.5],
          [0.7, 1],
          [0.8, 0],
        ],
        through: { material: 'wood', freq: 260, decay: 0.7 },
        tremolo: {
          rate: [
            [0, 14],
            [0.8, 34],
          ],
          depth: 0.9,
        },
        gain: -3,
      },
    ],
  },
  {
    name: 'bow/release',
    loudness: 'normal',
    level: -2,
    variations: 4,
    layers: [
      { kind: 'pluck', freq: 98, decay: 0.3, bright: 0.65, position: 0.3, gain: 0, vary: { pitch: 1 } },
      snap({ gain: -8 }),
      thud(180, { gain: -4 }),
      whoosh({ at: 0.01, seconds: 0.24, low: 1800, high: 4200, end: 2600, peak: 0.25, q: 2.4, gain: -7 }),
    ],
  },
  {
    name: 'arrow/fly',
    loudness: 'soft',
    level: 5,
    variations: 4,
    layers: [
      whoosh({ seconds: 0.42, low: 1500, high: 3400, end: 1500, peak: 0.5, q: 7 }),
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.2, 1],
          [0.4, 0],
        ],
        filters: [{ type: 'band', freq: 2600, q: 1 }],
        tremolo: { rate: 62, depth: 0.8 },
        gain: -6,
      },
    ],
  },
  {
    name: 'arrow/hit',
    loudness: 'normal',
    level: -1,
    variations: 5,
    layers: [
      strike('wood', 410, { gain: 0, hardness: 0.85 }),
      thud(160, { gain: 0, hardness: 0.6 }),
      snap({ gain: -5 }),
      {
        kind: 'tone',
        wave: 'triangle',
        freq: [
          [0, 210],
          [0.3, 165],
        ],
        env: [0.002, 0.01, 0.32],
        tremolo: { rate: 27, depth: 0.7 },
        gain: -10,
        vary: { pitch: 2 },
      },
    ],
  },
  {
    name: 'arrow/ricochet',
    loudness: 'normal',
    level: -1,
    variations: 4,
    layers: [
      strike('stone', 1500, { gain: -3, hardness: 1 }),
      snap({ gain: -4, low: 2500 }),
      {
        kind: 'tone',
        freq: [
          [0, 2900],
          [0.35, 1250],
        ],
        env: [0.004, 0.03, 0.4],
        vibrato: { rate: 38, depth: 0.5 },
        gain: -9,
        vary: { pitch: 3 },
      },
    ],
  },
]

const moments: SoundDef[] = [
  {
    name: 'combat/critical',
    loudness: 'loud',
    level: -1,
    variations: 3,
    priority: 9,
    stereo: true,
    reverb: { decay: 1, mix: 0.12 },
    drive: 0.2,
    about: 'Layer over any hit to mark it as special.',
    layers: [
      snap({ gain: 2, low: 900, seconds: 0.05 }),
      sub(190, 38, 0.34, { gain: 5 }),
      strike('glass', 1600, { gain: -8, decay: 0.7, hardness: 1, width: 0.8 }),
      {
        kind: 'noise',
        env: [0.001, 0.02, 0.24],
        filters: [
          {
            type: 'low',
            freq: [
              [0, 9000],
              [0.2, 500],
            ],
          },
        ],
        gain: -2,
        width: 0.6,
      },
    ],
  },
  {
    name: 'combat/stagger',
    loudness: 'normal',
    level: 3,
    variations: 3,
    priority: 8,
    stereo: true,
    reverb: { decay: 0.9, mix: 0.12 },
    layers: [
      sub(110, 44, 0.32, { gain: 2 }),
      strike('bell', 293.7, { gain: -9, decay: 0.28, hardness: 0.4, width: 0.6 }),
      {
        kind: 'noise',
        color: 'pink',
        env: [0.002, 0.03, 0.2],
        filters: [
          {
            type: 'low',
            freq: [
              [0, 2600],
              [0.2, 260],
            ],
          },
        ],
        gain: 0,
      },
    ],
  },
  {
    name: 'combat/finisher',
    loudness: 'loud',
    level: 3,
    variations: 2,
    priority: 10,
    stereo: true,
    drive: 0.3,
    reverb: { decay: 2.4, mix: 0.2, damp: 4000 },
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.16, 0.2],
          [0.27, 1],
          [0.285, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 300],
              [0.28, 3500],
            ],
            q: 1,
          },
        ],
        gain: -3,
        width: 0.8,
      },
      snap({ at: 0.29, gain: 3, low: 700, seconds: 0.07 }),
      sub(170, 28, 0.9, { at: 0.29, gain: 8 }),
      strike('blade', 740, { at: 0.29, gain: -6, decay: 1.2, hardness: 1, width: 0.7 }),
      {
        kind: 'noise',
        color: 'brown',
        env: [0.002, 0.05, 0.7],
        filters: [
          {
            type: 'low',
            freq: [
              [0, 1800],
              [0.6, 120],
            ],
          },
        ],
        at: 0.29,
        gain: 9,
        width: 0.5,
      },
    ],
  },
  {
    name: 'combat/lock-on',
    loudness: 'ui',
    level: -1,
    variations: 1,
    scatter: 0,
    stereo: true,
    tuned: true,
    layers: [
      strike('crystal', 1174.7, { gain: 0, decay: 0.07, hardness: 0.6 }),
      strike('crystal', 1760, { at: 0.055, gain: -2, decay: 0.09, hardness: 0.6 }),
      spray(2500, 8000, [0.001, 0.004, 0.03], { gain: -12 }),
    ],
  },
  {
    name: 'combat/lock-off',
    loudness: 'ui',
    level: -4,
    variations: 1,
    scatter: 0,
    stereo: true,
    tuned: true,
    layers: [
      strike('crystal', 1174.7, { gain: 0, decay: 0.06, hardness: 0.4 }),
      strike('crystal', 880, { at: 0.05, gain: -2, decay: 0.07, hardness: 0.4 }),
    ],
  },
]

export const weaponSounds: SoundDef[] = [...swings, ...blades, ...hits, ...defense, ...ranged, ...moments]
