import type { SoundDef } from '../synth/types.ts'
import { D, debris, notes, pad, snap, sparkle, spray, strike, sub, thud, whoosh } from './parts.ts'

/** Bodies in motion: jumps, dashes, cloth, armor, gliding, and climbing. */
export const moveSounds: SoundDef[] = [
  {
    name: 'move/jump',
    loudness: 'soft',
    level: 1,
    variations: 4,
    layers: [
      whoosh({ seconds: 0.26, low: 260, high: 1100, end: 700, peak: 0.3, gain: 0 }),
      thud(90, { gain: -6, hardness: 0.2 }),
      spray(
        700,
        4200,
        [
          [0, 0],
          [0.02, 1],
          [0.06, 0.2],
          [0.13, 0.5],
          [0.2, 0],
        ],
        { gain: -10, color: 'pink' },
      ),
    ],
  },
  {
    name: 'move/airjump',
    loudness: 'soft',
    level: 5,
    variations: 3,
    stereo: true,
    tuned: true,
    reverb: { decay: 0.8, mix: 0.18, damp: 7000 },
    about: 'A second jump that pushes off the air itself.',
    layers: [
      whoosh({ seconds: 0.34, low: 380, high: 2100, end: 5200, peak: 0.22, q: 1.4, width: 0.8 }),
      sub(130, 58, 0.16, { gain: -4 }),
      {
        kind: 'tone',
        freq: [
          [0, D.d5],
          [0.12, D.d5 * 1.5],
        ],
        env: [0.004, 0.02, 0.3],
        gain: -17,
        fm: {
          ratio: 2,
          index: [
            [0, 1.6],
            [0.15, 0],
          ],
        },
        width: 0.5,
      },
      sparkle({ seconds: 0.3, density: 40, low: 3000, high: 8000, gain: -20, length: [0.06, 0.2] }),
    ],
  },
  {
    name: 'move/walljump',
    loudness: 'soft',
    level: 3,
    variations: 3,
    layers: [
      thud(110, { gain: 0, hardness: 0.45 }),
      strike('stone', 620, { gain: -12, hardness: 0.5 }),
      whoosh({ seconds: 0.28, low: 300, high: 1300, end: 800, peak: 0.35, at: 0.02, gain: -2 }),
      debris({ seconds: 0.2, density: 90, low: 1500, high: 5000, gain: -16 }),
    ],
  },
  {
    name: 'move/dash',
    loudness: 'normal',
    level: -3,
    variations: 4,
    stereo: true,
    about: 'A burst of speed: air tears, then closes behind.',
    layers: [
      whoosh({ seconds: 0.4, low: 240, high: 1900, end: 420, peak: 0.2, q: 0.9, width: 0.7 }),
      whoosh({ seconds: 0.3, low: 1500, high: 6500, end: 3000, peak: 0.24, q: 0.8, gain: -9, width: 0.9 }),
      sub(150, 46, 0.24, { gain: -1 }),
      spray(300, 1400, [0.002, 0.01, 0.09], { gain: -6, color: 'pink' }),
    ],
  },
  {
    name: 'move/dodge',
    loudness: 'soft',
    level: 4,
    variations: 4,
    layers: [
      whoosh({ seconds: 0.27, low: 320, high: 1700, end: 600, peak: 0.28 }),
      spray(
        900,
        5200,
        [
          [0, 0],
          [0.03, 1],
          [0.08, 0.3],
          [0.15, 0.6],
          [0.24, 0],
        ],
        { gain: -9, color: 'pink' },
      ),
      thud(82, { gain: -8, at: 0.19 }),
    ],
  },
  {
    name: 'move/roll',
    loudness: 'soft',
    level: 3,
    variations: 3,
    layers: [
      thud(86, { gain: -1 }),
      thud(70, { at: 0.13, gain: 0 }),
      thud(92, { at: 0.29, gain: -3 }),
      spray(
        500,
        3600,
        [
          [0, 0],
          [0.04, 0.8],
          [0.12, 0.4],
          [0.2, 1],
          [0.34, 0.4],
          [0.46, 0],
        ],
        { gain: -7, color: 'pink', tremolo: { rate: 14, depth: 0.5, shape: 'random' } },
      ),
    ],
  },
  {
    name: 'move/climb',
    loudness: 'soft',
    variations: 5,
    layers: [
      thud(120, { gain: 0, hardness: 0.4 }),
      spray(700, 4200, [0.006, 0.02, 0.1], { gain: -10, color: 'pink' }),
      debris({ seconds: 0.16, density: 60, low: 1500, high: 5000, gain: -14, at: 0.03 }),
    ],
  },
  {
    name: 'move/mantle',
    loudness: 'soft',
    level: 2,
    variations: 3,
    layers: [
      thud(105, { gain: 0, hardness: 0.35 }),
      spray(
        400,
        3200,
        [
          [0, 0],
          [0.08, 0.5],
          [0.2, 1],
          [0.34, 0],
        ],
        { gain: -8, color: 'pink' },
      ),
      thud(78, { at: 0.24, gain: -2 }),
    ],
  },
  {
    name: 'move/wallrun',
    loudness: 'soft',
    level: 3,
    variations: 1,
    loop: 1.4,
    layers: [
      whoosh({ seconds: 3, low: 600, high: 700, end: 600, peak: 0.5, gain: -40 }),
      {
        kind: 'noise',
        color: 'pink',
        env: 'hold',
        filters: [{ type: 'band', freq: 900, q: 0.7 }],
        tremolo: { rate: 7, depth: 0.5, shape: 'random' },
      },
    ],
  },
  {
    name: 'move/glide-open',
    loudness: 'soft',
    level: 6,
    variations: 3,
    about: 'Cloth snapping taut as a glider or cloak catches the wind.',
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [0.001, 0.012, 0.09],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 700],
              [0.05, 320],
            ],
            q: 0.8,
          },
        ],
      },
      thud(130, { gain: -2, at: 0.004 }),
      whoosh({ seconds: 0.5, low: 260, high: 950, end: 600, peak: 0.3, at: 0.03, gain: -5 }),
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.02, 1],
          [0.3, 0],
        ],
        filters: [
          { type: 'high', freq: 1500 },
          { type: 'low', freq: 5000 },
        ],
        tremolo: { rate: 32, depth: 0.9 },
        at: 0.05,
        gain: -13,
      },
    ],
  },
  {
    name: 'move/glide',
    loudness: 'soft',
    level: 3,
    variations: 1,
    loop: 5,
    stereo: true,
    release: 0.4,
    about: 'Wind streaming past while airborne. Raise pitch and volume with speed.',
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: 'hold',
        filters: [{ type: 'band', freq: 520, q: 0.55 }],
        tremolo: { rate: 1.6, depth: 0.45, shape: 'random' },
        width: 0.8,
      },
      {
        kind: 'noise',
        env: 'hold',
        filters: [{ type: 'band', freq: 2300, q: 0.6 }],
        tremolo: { rate: 2.7, depth: 0.7, shape: 'random' },
        gain: -15,
        width: 0.9,
      },
      {
        kind: 'noise',
        color: 'pink',
        env: 'hold',
        filters: [{ type: 'low', freq: 700 }],
        tremolo: { rate: 13, depth: 0.8, shape: 'random' },
        gain: -7,
      },
    ],
  },
  {
    name: 'move/grapple-throw',
    loudness: 'soft',
    level: 5,
    variations: 3,
    layers: [
      whoosh({ seconds: 0.36, low: 500, high: 2600, end: 1600, peak: 0.3, q: 2 }),
      strike('blade', 1900, { gain: -20, decay: 0.2, hardness: 0.8 }),
      spray(1200, 6000, [0.01, 0.12, 0.2], { gain: -14, tremolo: { rate: 44, depth: 0.9 } }),
    ],
  },
  {
    name: 'move/grapple-hit',
    loudness: 'soft',
    level: 7,
    variations: 3,
    layers: [
      strike('blade', 1350, { gain: -8, decay: 0.16, hardness: 0.95 }),
      strike('stone', 900, { gain: -4, hardness: 0.8 }),
      snap({ gain: -8 }),
      thud(130, { gain: -3 }),
      {
        kind: 'tone',
        freq: [
          [0, 240],
          [0.18, 175],
        ],
        wave: 'triangle',
        env: [0.002, 0.02, 0.24],
        gain: -14,
        vibrato: { rate: 34, depth: 0.6 },
      },
    ],
  },
  {
    name: 'move/grapple-reel',
    loudness: 'soft',
    level: 1,
    variations: 1,
    loop: 1.2,
    layers: [
      { kind: 'grains', grain: 'noise', density: 46, freq: [1600, 2600], length: [0.004, 0.009], q: 6, range: 5 },
      {
        kind: 'noise',
        color: 'pink',
        env: 'hold',
        filters: [{ type: 'band', freq: 800, q: 1.2 }],
        gain: -8,
        tremolo: { rate: 23, depth: 0.6 },
      },
    ],
  },
  {
    name: 'move/swim',
    loudness: 'soft',
    level: 2,
    variations: 4,
    layers: [
      spray(
        [
          [0, 260],
          [0.5, 700],
        ],
        [
          [0, 2600],
          [0.25, 4200],
          [0.6, 1800],
        ],
        [
          [0, 0],
          [0.14, 0.7],
          [0.26, 1],
          [0.45, 0.35],
          [0.7, 0],
        ],
        { color: 'pink' },
      ),
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 20],
          [0.25, 90],
          [0.7, 14],
        ],
        freq: [330, 1600],
        length: [0.014, 0.06],
        sweep: 6,
        gain: -7,
      },
    ],
  },
  {
    name: 'move/splash',
    loudness: 'normal',
    level: -2,
    variations: 3,
    layers: [
      sub(140, 60, 0.18, { gain: -5 }),
      spray(
        [
          [0, 400],
          [0.4, 1400],
        ],
        [
          [0, 9000],
          [0.5, 4200],
        ],
        [
          [0, 0],
          [0.01, 1],
          [0.08, 0.75],
          [0.25, 0.3],
          [0.7, 0],
        ],
        {},
      ),
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 30],
          [0.06, 170],
          [0.4, 60],
          [0.9, 8],
        ],
        freq: [350, 2300],
        length: [0.01, 0.05],
        sweep: 6,
        gain: -5,
      },
    ],
  },
  {
    name: 'move/splash-big',
    loudness: 'loud',
    level: -3,
    variations: 3,
    stereo: true,
    reverb: { decay: 0.9, mix: 0.08 },
    layers: [
      sub(120, 38, 0.4, { gain: 0 }),
      spray(
        [
          [0, 250],
          [0.8, 1300],
        ],
        [
          [0, 8000],
          [1, 3500],
        ],
        [
          [0, 0],
          [0.012, 1],
          [0.12, 0.8],
          [0.4, 0.42],
          [1.3, 0],
        ],
        { width: 0.8 },
      ),
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 40],
          [0.1, 260],
          [0.7, 110],
          [1.7, 8],
        ],
        freq: [260, 2400],
        length: [0.012, 0.06],
        sweep: 6,
        gain: -5,
        width: 0.9,
      },
      debris({ at: 0.35, seconds: 1.2, density: 160, low: 2500, high: 8000, length: [0.003, 0.012], gain: -11, width: 1, start: 0.25 }),
    ],
  },
  {
    name: 'move/updraft',
    loudness: 'soft',
    level: 6,
    variations: 2,
    stereo: true,
    layers: [
      whoosh({ seconds: 1.1, low: 200, high: 1500, end: 2400, peak: 0.55, q: 1.6, width: 0.8 }),
      whoosh({ seconds: 1, low: 90, high: 260, end: 200, peak: 0.45, gain: 2, color: 'brown' }),
    ],
  },
  {
    name: 'move/plunge',
    loudness: 'normal',
    level: 1,
    variations: 2,
    stereo: true,
    about: 'Diving straight down, faster and faster.',
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.3, 0.35],
          [0.75, 1],
          [0.86, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 380],
              [0.8, 2400],
            ],
            q: 1.2,
          },
        ],
        width: 0.7,
      },
      {
        kind: 'tone',
        wave: 'saw',
        freq: [
          [0, 72],
          [0.8, 190],
        ],
        env: [
          [0, 0],
          [0.75, 1],
          [0.86, 0],
        ],
        unison: 3,
        detune: 30,
        filters: [
          {
            type: 'low',
            freq: [
              [0, 200],
              [0.8, 1300],
            ],
          },
        ],
        gain: -13,
      },
    ],
  },
  {
    name: 'cloth/rustle',
    loudness: 'whisper',
    level: 2,
    variations: 6,
    layers: [
      spray(
        700,
        5200,
        [
          [0, 0],
          [0.04, 1],
          [0.09, 0.25],
          [0.16, 0.7],
          [0.26, 0],
        ],
        { color: 'pink', tremolo: { rate: 26, depth: 0.5, shape: 'random' }, vary: { pitch: 4, gain: 2 } },
      ),
    ],
  },
  {
    name: 'cloth/flap',
    loudness: 'whisper',
    level: 5,
    variations: 5,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [0.004, 0.015, 0.1],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 520],
              [0.1, 260],
            ],
            q: 0.7,
          },
        ],
        vary: { pitch: 4, gain: 2 },
      },
      spray(1500, 5200, [0.002, 0.006, 0.05], { gain: -11 }),
    ],
  },
  {
    name: 'armor/rattle',
    loudness: 'soft',
    level: -2,
    variations: 6,
    layers: [
      {
        kind: 'grains',
        grain: 'ping',
        density: [
          [0, 160],
          [0.05, 90],
          [0.2, 14],
        ],
        freq: [1700, 6200],
        length: [0.02, 0.11],
        range: 20,
      },
      strike('plate', 720, { gain: -8, decay: 0.16, hardness: 0.6 }),
      thud(150, { gain: -8 }),
    ],
  },
  {
    name: 'armor/chain',
    loudness: 'soft',
    level: -4,
    variations: 5,
    layers: [
      {
        kind: 'grains',
        grain: 'ping',
        density: [
          [0, 240],
          [0.09, 420],
          [0.26, 30],
        ],
        freq: [3000, 9500],
        length: [0.008, 0.04],
        range: 22,
      },
      spray(2500, 9000, [0.01, 0.05, 0.1], { gain: -16 }),
    ],
  },
  {
    name: 'move/speed',
    loudness: 'soft',
    level: 7,
    variations: 2,
    stereo: true,
    tuned: true,
    reverb: { decay: 1, mix: 0.14 },
    about: 'Momentum paying off: a chain of moves reaches a new top speed.',
    layers: [
      whoosh({ seconds: 0.55, low: 500, high: 3600, end: 6000, peak: 0.4, width: 0.9 }),
      pad(
        [
          [0, D.d3],
          [0.3, D.d4],
        ],
        notes.open,
        [
          [0, 0],
          [0.2, 0.7],
          [0.32, 1],
          [0.6, 0],
        ],
        {
          bright: [
            [0, 500],
            [0.35, 3200],
          ],
          gain: -9,
        },
      ),
    ],
  },
]
