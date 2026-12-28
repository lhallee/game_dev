import type { Layer, SoundDef, VoiceLayer } from '../synth/types.ts'
import { debris, snap, spray, strike, sub, thud, whoosh } from './parts.ts'

/** Throats, wings, hooves, birds, and the small sounds of being alive. */

type V = Partial<VoiceLayer> & Pick<VoiceLayer, 'freq' | 'env'>
const throat = (o: V): VoiceLayer => ({ kind: 'voice', vowel: 'uh', breath: 0.2, rasp: 0.3, vary: { pitch: 1.5 }, ...o })

const beasts: SoundDef[] = [
  {
    name: 'creature/growl',
    loudness: 'normal',
    level: -4,
    variations: 5,
    layers: [
      throat({
        freq: [
          [0, 74],
          [0.5, 88],
          [1.3, 66],
        ],
        env: [
          [0, 0],
          [0.15, 0.7],
          [0.6, 1],
          [1.4, 0],
        ],
        vowel: [
          [0, 'mm'],
          [0.4, 'uh'],
          [1.2, 'o'],
        ],
        rasp: 0.95,
        breath: 0.35,
        size: 1.4,
        tremolo: { rate: 27, depth: 0.55 },
      }),
      throat({
        freq: [
          [0, 112],
          [0.5, 131],
          [1.3, 98],
        ],
        env: [
          [0, 0],
          [0.2, 0.6],
          [0.7, 1],
          [1.4, 0],
        ],
        vowel: 'uh',
        rasp: 0.9,
        breath: 0.5,
        size: 1.1,
        gain: -7,
      }),
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.5, 1],
          [1.4, 0],
        ],
        filters: [{ type: 'band', freq: 700, q: 0.8 }],
        tremolo: { rate: 27, depth: 0.8 },
        gain: -9,
      },
    ],
  },
  {
    name: 'creature/growl-big',
    loudness: 'loud',
    level: -6,
    variations: 4,
    layers: [
      throat({
        freq: [
          [0, 38],
          [0.8, 46],
          [2, 33],
        ],
        env: [
          [0, 0],
          [0.3, 0.7],
          [0.9, 1],
          [2.1, 0],
        ],
        vowel: [
          [0, 'mm'],
          [0.8, 'uh'],
          [2, 'o'],
        ],
        rasp: 0.95,
        breath: 0.3,
        size: 2.3,
        tremolo: { rate: 19, depth: 0.6 },
      }),
      throat({
        freq: [
          [0, 77],
          [0.8, 93],
          [2, 65],
        ],
        env: [
          [0, 0],
          [0.4, 0.6],
          [1, 1],
          [2.1, 0],
        ],
        rasp: 0.9,
        breath: 0.45,
        size: 1.8,
        gain: -4,
      }),
      {
        kind: 'noise',
        color: 'brown',
        env: [
          [0, 0],
          [0.8, 1],
          [2.1, 0],
        ],
        filters: [{ type: 'low', freq: 340 }],
        tremolo: { rate: 19, depth: 0.8 },
        gain: 0,
      },
    ],
    drive: 0.25,
  },
  {
    name: 'creature/snarl',
    loudness: 'normal',
    level: 0,
    variations: 5,
    drive: 0.2,
    layers: [
      throat({
        freq: [
          [0, 92],
          [0.12, 168],
          [0.42, 110],
        ],
        env: [
          [0, 0],
          [0.06, 0.8],
          [0.16, 1],
          [0.48, 0],
        ],
        vowel: [
          [0, 'uh'],
          [0.12, 'ae'],
          [0.42, 'uh'],
        ],
        rasp: 0.95,
        breath: 0.4,
        size: 1.15,
      }),
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.1, 1],
          [0.44, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 900],
              [0.12, 1900],
              [0.44, 800],
            ],
            q: 0.9,
          },
        ],
        tremolo: { rate: 34, depth: 0.7 },
        gain: -5,
      },
    ],
  },
  {
    name: 'creature/bark',
    loudness: 'loud',
    level: -4,
    variations: 5,
    layers: [
      throat({
        freq: [
          [0, 230],
          [0.03, 390],
          [0.16, 190],
        ],
        env: [0.006, 0.05, 0.11],
        vowel: [
          [0, 'u'],
          [0.03, 'a'],
          [0.14, 'uh'],
        ],
        rasp: 0.6,
        breath: 0.25,
        size: 0.95,
      }),
      snap({ gain: -14, low: 900 }),
      thud(150, { gain: -8 }),
    ],
  },
  {
    name: 'creature/bleat',
    loudness: 'normal',
    level: -3,
    variations: 5,
    about: 'Sheep, goats, and startled deer.',
    layers: [
      throat({
        freq: [
          [0, 300],
          [0.08, 345],
          [0.55, 310],
          [0.72, 250],
        ],
        env: [
          [0, 0],
          [0.05, 1],
          [0.5, 0.8],
          [0.74, 0],
        ],
        vowel: [
          [0, 'mm'],
          [0.07, 'e'],
          [0.6, 'uh'],
        ],
        rasp: 0.42,
        breath: 0.2,
        size: 0.88,
        // The shake in the voice is what makes it a bleat.
        vibrato: { rate: 11, depth: 1.3 },
      }),
    ],
  },
  {
    name: 'creature/snort',
    loudness: 'normal',
    level: -5,
    variations: 4,
    about: 'Air blown through a big nose: horses, cattle, and deer giving warning.',
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.02, 1],
          [0.12, 0.55],
          [0.34, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 1500],
              [0.3, 520],
            ],
            q: 0.8,
          },
        ],
        tremolo: { rate: 27, depth: 0.65 },
      },
      thud(120, { gain: -12 }),
    ],
  },
  {
    name: 'creature/whimper',
    loudness: 'soft',
    level: 3,
    variations: 4,
    layers: [
      throat({
        freq: [
          [0, 620],
          [0.12, 830],
          [0.4, 540],
        ],
        env: [
          [0, 0],
          [0.06, 1],
          [0.24, 0.7],
          [0.42, 0],
        ],
        vowel: 'i',
        rasp: 0.05,
        breath: 0.2,
        size: 0.8,
        vibrato: { rate: 9, depth: 0.4 },
      }),
    ],
  },
  {
    name: 'creature/howl',
    loudness: 'loud',
    level: 0,
    variations: 4,
    stereo: true,
    reverb: { decay: 3.2, size: 1.5, mix: 0.22, damp: 3500 },
    about: 'A wolf across a valley.',
    layers: [
      throat({
        freq: [
          [0, 270],
          [0.35, 420],
          [0.7, 520],
          [2.2, 505],
          [3.1, 380],
        ],
        env: [
          [0, 0],
          [0.25, 0.6],
          [0.8, 1],
          [2.2, 0.9],
          [3.2, 0],
        ],
        vowel: [
          [0, 'u'],
          [0.7, 'o'],
          [2.2, 'o'],
          [3, 'u'],
        ],
        rasp: 0.04,
        breath: 0.08,
        size: 0.9,
        vibrato: { rate: 5.2, depth: 0.12, delay: 1.1 },
        drift: 0.12,
      }),
      throat({
        freq: [
          [0, 540],
          [0.35, 840],
          [0.7, 1040],
          [2.2, 1010],
          [3.1, 760],
        ],
        env: [
          [0, 0],
          [0.7, 1],
          [2.2, 0.7],
          [3, 0],
        ],
        vowel: 'u',
        breath: 0.1,
        rasp: 0,
        gain: -16,
      }),
    ],
  },
  {
    name: 'creature/howl-pack',
    loudness: 'loud',
    level: 0,
    variations: 2,
    stereo: true,
    reverb: { decay: 4, size: 1.6, mix: 0.35, damp: 2800 },
    layers: [0, 0.7, 1.25, 2.1].map((at, i) =>
      throat({
        at,
        pan: [-0.6, 0.5, -0.1, 0.8][i],
        gain: -i * 2,
        freq: [
          [0, 250 + i * 34],
          [0.5, 460 + i * 45],
          [1.9, 440 + i * 52],
          [2.7, 330 + i * 20],
        ],
        env: [
          [0, 0],
          [0.5, 0.9],
          [1.9, 0.9],
          [2.8, 0],
        ],
        vowel: [
          [0, 'u'],
          [0.6, 'o'],
          [2.5, 'u'],
        ],
        rasp: 0.04,
        breath: 0.1,
        size: 0.88 + i * 0.05,
        vibrato: { rate: 5 + i * 0.4, depth: 0.15, delay: 0.8 },
        drift: 0.2,
      }),
    ),
  },
  {
    name: 'creature/roar',
    loudness: 'loud',
    level: 1,
    variations: 4,
    stereo: true,
    drive: 0.35,
    reverb: { decay: 1.8, mix: 0.14 },
    layers: [
      throat({
        freq: [
          [0, 88],
          [0.18, 164],
          [0.7, 138],
          [1.5, 72],
        ],
        env: [
          [0, 0],
          [0.08, 0.8],
          [0.25, 1],
          [0.8, 0.85],
          [1.6, 0],
        ],
        vowel: [
          [0, 'uh'],
          [0.2, 'a'],
          [0.9, 'a'],
          [1.5, 'o'],
        ],
        rasp: 0.85,
        breath: 0.3,
        size: 1.7,
        width: 0.4,
      }),
      throat({
        freq: [
          [0, 180],
          [0.18, 330],
          [0.7, 270],
          [1.4, 150],
        ],
        env: [
          [0, 0],
          [0.15, 0.9],
          [0.8, 0.6],
          [1.5, 0],
        ],
        vowel: 'ae',
        rasp: 0.9,
        breath: 0.4,
        size: 1.35,
        gain: -6,
        width: 0.6,
      }),
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.12, 1],
          [0.8, 0.7],
          [1.5, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 700],
              [0.2, 1500],
              [1.5, 500],
            ],
            q: 0.7,
          },
        ],
        tremolo: { rate: 31, depth: 0.75, shape: 'random' },
        gain: -5,
        width: 0.7,
      },
      sub(96, 44, 0.9, { gain: 0 }),
    ],
  },
  {
    name: 'creature/roar-big',
    loudness: 'huge',
    level: 0,
    variations: 2,
    stereo: true,
    drive: 0.4,
    reverb: { decay: 4, size: 1.6, mix: 0.2, damp: 2800 },
    priority: 10,
    about: 'A dragon, or something that eats them.',
    layers: [
      throat({
        freq: [
          [0, 44],
          [0.4, 78],
          [1.6, 64],
          [3, 35],
        ],
        env: [
          [0, 0],
          [0.2, 0.8],
          [0.5, 1],
          [1.8, 0.9],
          [3.2, 0],
        ],
        vowel: [
          [0, 'mm'],
          [0.3, 'uh'],
          [0.6, 'a'],
          [2, 'a'],
          [3, 'u'],
        ],
        rasp: 0.9,
        breath: 0.25,
        size: 2.7,
        gain: 3,
        width: 0.4,
      }),
      throat({
        freq: [
          [0, 97],
          [0.4, 172],
          [1.6, 141],
          [3, 78],
        ],
        env: [
          [0, 0],
          [0.3, 0.9],
          [1.7, 0.8],
          [3, 0],
        ],
        vowel: [
          [0, 'uh'],
          [0.5, 'a'],
          [2.6, 'o'],
        ],
        rasp: 0.85,
        breath: 0.35,
        size: 2,
        gain: 0,
        width: 0.6,
      }),
      {
        kind: 'tone',
        wave: 'saw',
        freq: [
          [0, 300],
          [0.4, 760],
          [1.4, 610],
          [2.8, 210],
        ],
        fm: {
          ratio: 0.503,
          index: [
            [0, 2],
            [0.5, 5],
            [2.6, 2],
          ],
        },
        env: [
          [0, 0],
          [0.35, 0.8],
          [1.5, 0.6],
          [2.8, 0],
        ],
        filters: [{ type: 'band', freq: 1500, q: 0.6 }],
        gain: -12,
        width: 0.9,
      },
      {
        kind: 'noise',
        color: 'brown',
        env: [
          [0, 0],
          [0.4, 1],
          [1.9, 0.8],
          [3.2, 0],
        ],
        filters: [
          {
            type: 'low',
            freq: [
              [0, 200],
              [0.5, 1100],
              [3, 160],
            ],
          },
        ],
        tremolo: { rate: 23, depth: 0.8, shape: 'random' },
        gain: 6,
        width: 0.7,
      },
      sub(70, 27, 2.2, { gain: 4 }),
    ],
  },
  {
    name: 'creature/screech',
    loudness: 'loud',
    level: 1,
    variations: 4,
    stereo: true,
    reverb: { decay: 1.8, mix: 0.16 },
    layers: [
      {
        kind: 'tone',
        wave: 'saw',
        freq: [
          [0, 1250],
          [0.09, 2150],
          [0.5, 1850],
          [0.95, 900],
        ],
        fm: {
          ratio: 0.51,
          index: [
            [0, 1],
            [0.1, 4],
            [0.9, 2],
          ],
        },
        vibrato: { rate: 27, depth: 0.6 },
        env: [
          [0, 0],
          [0.04, 1],
          [0.5, 0.8],
          [1, 0],
        ],
        filters: [{ type: 'high', freq: 700 }],
        gain: -4,
        width: 0.5,
      },
      throat({
        freq: [
          [0, 420],
          [0.1, 760],
          [0.9, 380],
        ],
        env: [
          [0, 0],
          [0.05, 1],
          [0.6, 0.7],
          [1, 0],
        ],
        vowel: 'ae',
        rasp: 0.85,
        breath: 0.4,
        size: 0.7,
        gain: 0,
      }),
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.05, 1],
          [0.9, 0],
        ],
        filters: [{ type: 'band', freq: 3600, q: 1 }],
        tremolo: { rate: 48, depth: 0.7, shape: 'random' },
        gain: -9,
        width: 0.8,
      },
    ],
  },
  {
    name: 'creature/hiss',
    loudness: 'normal',
    level: -4,
    variations: 4,
    layers: [
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.08, 1],
          [0.6, 0.7],
          [1, 0],
        ],
        filters: [
          { type: 'high', freq: 2300 },
          { type: 'peak', freq: 5200, q: 1.4, gain: 7 },
        ],
        tremolo: { rate: 38, depth: 0.35, shape: 'random' },
      },
      throat({
        freq: 95,
        env: [
          [0, 0],
          [0.1, 1],
          [0.9, 0],
        ],
        breath: 0.8,
        rasp: 0.8,
        gain: -8,
      }),
    ],
  },
  {
    name: 'creature/chitter',
    loudness: 'soft',
    level: 5,
    variations: 6,
    layers: [
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 30],
          [0.1, 60],
          [0.45, 38],
          [0.6, 5],
        ],
        freq: [1100, 3400],
        length: [0.006, 0.022],
        sweep: -8,
        range: 16,
      },
      {
        kind: 'grains',
        grain: 'click',
        density: [
          [0, 40],
          [0.5, 50],
          [0.6, 4],
        ],
        freq: [1000, 2000],
        length: [0.001, 0.004],
        gain: -3,
      },
    ],
  },
  {
    name: 'creature/hurt',
    loudness: 'normal',
    level: 3,
    variations: 5,
    layers: [
      throat({
        freq: [
          [0, 210],
          [0.06, 300],
          [0.4, 150],
        ],
        env: [0.008, 0.07, 0.33],
        vowel: [
          [0, 'ae'],
          [0.3, 'uh'],
        ],
        rasp: 0.7,
        breath: 0.35,
        size: 1.2,
      }),
      { kind: 'noise', color: 'pink', env: [0.01, 0.05, 0.25], filters: [{ type: 'band', freq: 1300, q: 0.8 }], gain: -9 },
    ],
  },
  {
    name: 'creature/death',
    loudness: 'loud',
    level: -3,
    variations: 4,
    stereo: true,
    reverb: { decay: 1.4, mix: 0.12 },
    layers: [
      throat({
        freq: [
          [0, 230],
          [0.15, 290],
          [0.7, 150],
          [1.7, 58],
        ],
        env: [
          [0, 0],
          [0.06, 1],
          [0.7, 0.7],
          [1.8, 0],
        ],
        vowel: [
          [0, 'a'],
          [0.8, 'o'],
          [1.7, 'mm'],
        ],
        rasp: 0.75,
        breath: 0.4,
        size: 1.35,
      }),
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.3, 0.7],
          [1, 1],
          [1.8, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 1200],
              [1.8, 350],
            ],
            q: 0.8,
          },
        ],
        gain: -8,
      },
    ],
  },
  {
    name: 'creature/moan',
    loudness: 'normal',
    level: -2,
    variations: 4,
    stereo: true,
    reverb: { decay: 2.6, mix: 0.24, damp: 2800 },
    about: 'The restless dead.',
    layers: [
      throat({
        freq: [
          [0, 92],
          [0.7, 124],
          [2.1, 80],
        ],
        env: [
          [0, 0],
          [0.5, 1],
          [1.4, 0.8],
          [2.3, 0],
        ],
        vowel: [
          [0, 'mm'],
          [0.6, 'o'],
          [1.4, 'a'],
          [2.1, 'u'],
        ],
        rasp: 0.35,
        breath: 0.5,
        size: 1.1,
        drift: 0.5,
      }),
      throat({
        freq: [
          [0, 184],
          [0.7, 252],
          [2.1, 158],
        ],
        env: [
          [0, 0],
          [0.7, 1],
          [2.3, 0],
        ],
        vowel: 'u',
        breath: 0.8,
        gain: -8,
        width: 0.9,
      }),
    ],
  },
  {
    name: 'creature/laugh',
    loudness: 'normal',
    level: 2,
    variations: 3,
    stereo: true,
    reverb: { decay: 1.6, mix: 0.16 },
    layers: Array.from({ length: 7 }, (_, i) =>
      throat({
        at: i * 0.145 + (i % 2) * 0.012,
        freq: [
          [0, 260 - i * 13],
          [0.03, 310 - i * 15],
          [0.11, 215 - i * 12],
        ],
        env: [0.008, 0.03, 0.08],
        vowel: [
          [0, 'ae'],
          [0.1, 'a'],
        ],
        rasp: 0.55,
        breath: 0.4,
        size: 0.9,
        gain: -Math.abs(i - 2),
      }),
    ),
  },
  {
    name: 'creature/breath-big',
    loudness: 'normal',
    level: -5,
    variations: 4,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.6, 0.8],
          [1.1, 0.3],
          [1.3, 0.15],
          [1.9, 1],
          [3, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 380],
              [0.8, 620],
              [1.3, 420],
              [3, 260],
            ],
            q: 1,
          },
        ],
      },
      throat({
        at: 1.3,
        freq: 41,
        env: [
          [0, 0],
          [0.5, 1],
          [1.6, 0],
        ],
        rasp: 0.9,
        breath: 0.7,
        size: 2.3,
        gain: -2,
      }),
    ],
  },
]

const wings: SoundDef[] = [
  {
    name: 'wing/flap',
    loudness: 'soft',
    level: 4,
    variations: 6,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.05, 1],
          [0.1, 0.35],
          [0.2, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 420],
              [0.06, 900],
              [0.2, 380],
            ],
            q: 0.9,
          },
        ],
      },
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 200],
          [0.06, 400],
          [0.17, 20],
        ],
        freq: [1800, 6000],
        length: [0.003, 0.012],
        gain: -9,
      },
    ],
  },
  {
    name: 'wing/flap-big',
    loudness: 'loud',
    level: -5,
    variations: 5,
    layers: [
      {
        kind: 'noise',
        color: 'brown',
        env: [
          [0, 0],
          [0.16, 1],
          [0.3, 0.4],
          [0.62, 0],
        ],
        filters: [
          {
            type: 'low',
            freq: [
              [0, 160],
              [0.16, 620],
              [0.6, 130],
            ],
          },
        ],
        gain: 6,
      },
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.14, 1],
          [0.34, 0.25],
          [0.55, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 260],
              [0.16, 820],
              [0.55, 240],
            ],
            q: 0.8,
          },
        ],
      },
      sub(72, 38, 0.36, { at: 0.1, gain: 2 }),
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.18, 1],
          [0.4, 0],
        ],
        filters: [{ type: 'band', freq: 2600, q: 0.8 }],
        tremolo: { rate: 44, depth: 0.8 },
        gain: -14,
      },
    ],
  },
  {
    name: 'wing/flutter',
    loudness: 'soft',
    level: 2,
    variations: 5,
    layers: Array.from({ length: 9 }, (_, i) => ({
      kind: 'noise' as const,
      color: 'pink' as const,
      at: i * 0.052,
      env: [0.008, 0.008, 0.03] as const,
      filters: [{ type: 'band' as const, freq: 900 + (i % 2) * 300, q: 1 }],
      gain: -Math.abs(i - 3) * 1.4,
      vary: { at: 0.008 },
    })),
  },
]

const hoofs: SoundDef[] = (
  [
    [
      'dirt',
      0,
      [
        thud(120, { gain: 0, hardness: 0.5 }),
        strike('hollow', 230, { gain: -5, hardness: 0.6 }),
        debris({ seconds: 0.12, density: 90, low: 1200, high: 4500, gain: -13 }),
      ],
    ],
    [
      'stone',
      3,
      [
        strike('hollow', 620, { gain: 0, hardness: 0.9, decay: 1.2 }),
        strike('stone', 1350, { gain: -6, hardness: 1 }),
        thud(150, { gain: -6, hardness: 0.6 }),
      ],
    ],
    [
      'snow',
      -1,
      [
        thud(95, { gain: 0, hardness: 0.2 }),
        {
          kind: 'grains',
          grain: 'noise',
          density: [
            [0, 700],
            [0.08, 500],
            [0.16, 40],
          ],
          freq: [800, 3800],
          length: [0.004, 0.012],
          q: 2.5,
          gain: -3,
        },
      ],
    ],
    [
      'wood',
      3,
      [
        strike('hollow', 210, { gain: 2, hardness: 0.7, decay: 1.3 }),
        strike('wood', 640, { gain: -4, hardness: 0.9 }),
        thud(110, { gain: -3 }),
      ],
    ],
  ] as [string, number, Layer[]][]
).map(([name, level, layers]) => ({
  name: `hoof/${name}`,
  loudness: 'normal',
  level: level - 5,
  variations: 6,
  limit: 12,
  scatter: 1,
  layers,
}))

const horse: SoundDef[] = [
  {
    name: 'horse/neigh',
    loudness: 'loud',
    level: -2,
    variations: 3,
    stereo: true,
    reverb: { decay: 1.2, mix: 0.08 },
    layers: [
      throat({
        freq: [
          [0, 520],
          [0.15, 1050],
          [0.5, 900],
          [1.5, 420],
        ],
        env: [
          [0, 0],
          [0.08, 1],
          [0.6, 0.85],
          [1.6, 0],
        ],
        vowel: [
          [0, 'i'],
          [0.3, 'e'],
          [1.4, 'uh'],
        ],
        rasp: 0.35,
        breath: 0.25,
        size: 1,
        vibrato: { rate: 12, depth: 1.1, delay: 0.1 },
        tremolo: { rate: 12, depth: 0.55 },
      }),
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.1, 1],
          [1.5, 0],
        ],
        filters: [{ type: 'band', freq: 1700, q: 0.8 }],
        tremolo: { rate: 12, depth: 0.7 },
        gain: -11,
      },
    ],
  },
  {
    name: 'horse/snort',
    loudness: 'normal',
    level: -6,
    variations: 5,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.03, 1],
          [0.2, 0.7],
          [0.5, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 900],
              [0.5, 420],
            ],
            q: 0.7,
          },
        ],
        tremolo: { rate: 26, depth: 0.85 },
      },
    ],
  },
]

/** Bird calls as whistled gestures: `[start, seconds, from Hz, to Hz, level]`. */
type Whistle = readonly [at: number, seconds: number, from: number, to: number, gain?: number, warble?: number]
const whistles = (notes: readonly Whistle[], harmonics = 0): Layer[] =>
  notes.flatMap(([at, seconds, from, to, gain = 0, warble = 0]) => {
    const one = (mul: number, g: number): Layer => ({
      kind: 'tone',
      at,
      gain: gain + g,
      freq: [
        [0, from * mul],
        [seconds, to * mul],
      ],
      env: [
        [0, 0],
        [seconds * 0.2, 1],
        [seconds * 0.7, 0.8],
        [seconds, 0],
      ],
      vary: { pitch: 0.7, gain: 2, at: 0.012 },
      vibrato: warble > 0 ? { rate: warble, depth: 1.2 } : undefined,
    })
    return harmonics > 0 ? [one(1, 0), one(2, -12 / harmonics)] : [one(1, 0)]
  })
/** Small in the mix, but made to be heard far away. */
const farBirds = /crow|raven|gull|hawk|owl|woodpecker|duck|goose|rooster/
const bird = (name: string, level: number, layers: Layer[], o: Partial<SoundDef> = {}): SoundDef => ({
  name: `bird/${name}`,
  loudness: 'soft',
  carry: farBirds.test(name) ? 'loud' : 'normal',
  bus: 'ambience',
  level: level + 1,
  variations: 3,
  scatter: 1.5,
  limit: 3,
  layers,
  ...o,
})

const birds: SoundDef[] = [
  bird(
    'robin',
    0,
    whistles([
      [0, 0.16, 2300, 2900],
      [0.2, 0.13, 3000, 2400],
      [0.37, 0.18, 2500, 3300],
      [0.6, 0.12, 3100, 2500],
      [0.95, 0.17, 2200, 2800],
      [1.16, 0.15, 2900, 2300],
      [1.36, 0.2, 2600, 3500],
    ]),
  ),
  bird('sparrow', -2, [
    ...whistles([
      [0, 0.12, 4100, 4200],
      [0.18, 0.12, 4100, 4150],
      [0.36, 0.1, 5200, 4800],
    ]),
    ...Array.from({ length: 11 }, (_, i) => whistles([[0.52 + i * 0.047, 0.036, 5600, 4000, -i * 0.5]])).flat(),
  ]),
  bird(
    'chickadee',
    -1,
    whistles([
      [0, 0.38, 3950, 3900],
      [0.46, 0.2, 3420, 3400],
      [0.7, 0.24, 3420, 3380],
    ]),
  ),
  bird(
    'thrush',
    0,
    whistles(
      [
        [0, 0.1, 1900, 2000],
        [0.13, 0.3, 2650, 2600, 0, 0],
        [0.45, 0.45, 3300, 3350, -3, 29],
        [1.35, 0.12, 2100, 2050],
        [1.5, 0.32, 2350, 2360],
        [1.84, 0.5, 3600, 3500, -4, 33],
      ],
      1,
    ),
    { stereo: true, reverb: { decay: 2.4, size: 1.3, mix: 0.3, damp: 6000 } },
  ),
  bird(
    'wren',
    -1,
    Array.from(
      { length: 22 },
      (_, i): Whistle => [
        i * 0.062 + Math.floor(i / 7) * 0.05,
        0.045,
        4400 + ((i * 1370) % 1900),
        5200 - ((i * 910) % 1500),
        -((i * 5) % 4),
      ],
    ).flatMap((w) => whistles([w])),
  ),
  bird(
    'warbler',
    -1,
    whistles([
      [0, 0.09, 3600, 4700],
      [0.13, 0.09, 3700, 4800],
      [0.26, 0.09, 3800, 4900],
      [0.39, 0.1, 4700, 5900],
      [0.52, 0.1, 4800, 6100],
      [0.66, 0.22, 6200, 3400],
    ]),
  ),
  bird(
    'dove',
    0,
    whistles(
      [
        [0, 0.34, 430, 620],
        [0.36, 0.42, 560, 540],
        [1.0, 0.4, 520, 500],
        [1.55, 0.42, 520, 495],
      ],
      1.4,
    ),
  ),
  bird(
    'crow',
    7,
    [0, 0.42, 0.8].map((at, i) =>
      throat({
        at,
        freq: [
          [0, 430],
          [0.06, 520],
          [0.27, 400],
        ],
        env: [
          [0, 0],
          [0.03, 1],
          [0.2, 0.8],
          [0.29, 0],
        ],
        vowel: [
          [0, 'ae'],
          [0.25, 'a'],
        ],
        rasp: 0.8,
        breath: 0.3,
        size: 0.75,
        gain: -i,
      }),
    ),
  ),
  bird(
    'raven',
    6,
    [0, 0.55].map((at) =>
      throat({
        at,
        freq: [
          [0, 210],
          [0.08, 250],
          [0.34, 185],
        ],
        env: [
          [0, 0],
          [0.04, 1],
          [0.26, 0.8],
          [0.38, 0],
        ],
        vowel: [
          [0, 'o'],
          [0.3, 'uh'],
        ],
        rasp: 0.9,
        breath: 0.3,
        size: 0.85,
      }),
    ),
  ),
  bird(
    'gull',
    6,
    [0, 0.38, 0.66, 0.92].map((at, i) =>
      throat({
        at,
        freq: [
          [0, 820],
          [0.08, 1420 - i * 60],
          [0.28, 900 - i * 40],
        ],
        env: [
          [0, 0],
          [0.04, 1],
          [0.2, 0.7],
          [0.3, 0],
        ],
        vowel: [
          [0, 'i'],
          [0.1, 'ae'],
          [0.28, 'a'],
        ],
        rasp: 0.3,
        breath: 0.15,
        size: 0.62,
        gain: -i * 1.5,
      }),
    ),
  ),
  bird(
    'hawk',
    6,
    [
      {
        kind: 'tone',
        wave: 'saw',
        freq: [
          [0, 2500],
          [0.12, 3300],
          [1.2, 2300],
        ],
        fm: { ratio: 0.5, index: 1.1 },
        env: [
          [0, 0],
          [0.06, 1],
          [0.7, 0.7],
          [1.3, 0],
        ],
        vibrato: { rate: 41, depth: 0.35 },
        filters: [{ type: 'high', freq: 1500 }],
      },
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.1, 1],
          [1.2, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 2700],
              [0.12, 3400],
              [1.2, 2300],
            ],
            q: 5,
          },
        ],
        gain: -2,
      },
    ],
    { stereo: true, reverb: { decay: 3, size: 1.5, mix: 0.25 } },
  ),
  bird(
    'owl',
    4,
    (
      [
        [0, 0.24],
        [0.42, 0.12],
        [0.62, 0.12],
        [1.0, 0.38],
        [1.6, 0.4],
      ] as const
    ).flatMap(([at, s], i) => whistles([[at, s, 342, 335, i === 0 || i > 2 ? 0 : -3]], 2)),
    { stereo: true, reverb: { decay: 2.6, size: 1.4, mix: 0.3, damp: 2500 } },
  ),
  bird('owl-screech', 3, whistles([[0, 1.5, 1150, 620, 0, 13]], 1.2), {
    stereo: true,
    reverb: { decay: 2.6, size: 1.4, mix: 0.3, damp: 3000 },
  }),
  bird(
    'woodpecker',
    4,
    Array.from({ length: 15 }, (_, i) =>
      strike('hollow', 760, { at: i * 0.055 - i * i * 0.0006, gain: -Math.abs(i - 4) * 0.8, hardness: 0.85, decay: 0.8 }),
    ),
    { stereo: true, reverb: { decay: 1.8, size: 1.3, mix: 0.2 } },
  ),
  bird(
    'duck',
    6,
    [0, 0.24, 0.45, 0.65].map((at, i) =>
      throat({
        at,
        freq: [
          [0, 290],
          [0.14, 230],
        ],
        env: [0.01, 0.07, 0.07],
        vowel: 'ae',
        rasp: 0.75,
        breath: 0.25,
        size: 0.72,
        gain: -i * 1.8,
      }),
    ),
  ),
  bird(
    'goose',
    8,
    [0, 0.34].map((at, i) =>
      throat({
        at,
        freq: [
          [0, 330],
          [0.09, 560 - i * 40],
          [0.24, 430],
        ],
        env: [0.015, 0.14, 0.09],
        vowel: [
          [0, 'o'],
          [0.08, 'ae'],
        ],
        rasp: 0.5,
        breath: 0.15,
        size: 0.8,
      }),
    ),
  ),
  bird('rooster', 9, [
    throat({
      freq: [
        [0, 480],
        [0.12, 720],
        [0.24, 690],
        [0.3, 880],
        [0.42, 860],
        [0.5, 1080],
        [1.1, 1000],
        [1.5, 620],
      ],
      env: [
        [0, 0],
        [0.04, 1],
        [0.24, 0.8],
        [0.27, 0.3],
        [0.32, 1],
        [0.44, 0.4],
        [0.5, 1],
        [1.1, 0.8],
        [1.6, 0],
      ],
      vowel: [
        [0, 'e'],
        [0.3, 'a'],
        [0.5, 'u'],
        [1.4, 'uh'],
      ],
      rasp: 0.4,
      breath: 0.15,
      size: 0.7,
    }),
  ]),
  bird(
    'hen',
    3,
    [0, 0.22, 0.41, 0.66].map((at, i) =>
      throat({
        at,
        freq: [
          [0, 420],
          [0.05, 520],
          [0.12, 380],
        ],
        env: [0.008, 0.04, 0.07],
        vowel: 'uh',
        rasp: 0.4,
        breath: 0.2,
        size: 0.62,
        gain: i === 3 ? 3 : -i,
      }),
    ),
  ),
]

const bodies: SoundDef[] = [
  {
    name: 'heart/beat',
    loudness: 'soft',
    level: 5,
    variations: 3,
    scatter: 0.2,
    priority: 9,
    layers: [
      strike('skin', 47, { gain: 0, decay: 1.6, hardness: 0.2, bend: 6 }),
      strike('skin', 58, { at: 0.24, gain: -4, decay: 1.2, hardness: 0.2, bend: 5 }),
      thud(70, { gain: -6 }),
      thud(84, { at: 0.24, gain: -9 }),
    ],
  },
  {
    name: 'voice/effort-low',
    loudness: 'normal',
    bus: 'voice',
    level: -2,
    variations: 6,
    layers: [
      throat({
        freq: [
          [0, 118],
          [0.05, 146],
          [0.2, 104],
        ],
        env: [0.012, 0.06, 0.15],
        vowel: [
          [0, 'uh'],
          [0.15, 'a'],
        ],
        rasp: 0.3,
        breath: 0.35,
      }),
      spray(800, 4200, [0.01, 0.03, 0.12], { color: 'pink', gain: -14 }),
    ],
  },
  {
    name: 'voice/effort-high',
    loudness: 'normal',
    bus: 'voice',
    level: -2,
    variations: 6,
    layers: [
      throat({
        freq: [
          [0, 232],
          [0.05, 296],
          [0.19, 214],
        ],
        env: [0.01, 0.055, 0.14],
        vowel: [
          [0, 'e'],
          [0.14, 'a'],
        ],
        rasp: 0.15,
        breath: 0.35,
        size: 0.86,
      }),
      spray(1000, 5200, [0.01, 0.03, 0.11], { color: 'pink', gain: -14 }),
    ],
  },
  {
    name: 'voice/hurt-low',
    loudness: 'normal',
    bus: 'voice',
    level: 0,
    variations: 6,
    layers: [
      throat({
        freq: [
          [0, 150],
          [0.05, 208],
          [0.32, 116],
        ],
        env: [0.008, 0.07, 0.26],
        vowel: [
          [0, 'a'],
          [0.25, 'uh'],
        ],
        rasp: 0.45,
        breath: 0.3,
      }),
    ],
  },
  {
    name: 'voice/hurt-high',
    loudness: 'normal',
    bus: 'voice',
    level: 0,
    variations: 6,
    layers: [
      throat({
        freq: [
          [0, 300],
          [0.05, 420],
          [0.3, 246],
        ],
        env: [0.008, 0.07, 0.24],
        vowel: [
          [0, 'a'],
          [0.22, 'uh'],
        ],
        rasp: 0.2,
        breath: 0.3,
        size: 0.86,
      }),
    ],
  },
  {
    name: 'voice/shout-low',
    loudness: 'loud',
    bus: 'voice',
    level: -4,
    variations: 4,
    layers: [
      throat({
        freq: [
          [0, 160],
          [0.08, 236],
          [0.4, 222],
          [0.62, 150],
        ],
        env: [
          [0, 0],
          [0.04, 1],
          [0.4, 0.85],
          [0.68, 0],
        ],
        vowel: [
          [0, 'e'],
          [0.1, 'a'],
          [0.55, 'a'],
        ],
        rasp: 0.4,
        breath: 0.22,
      }),
    ],
  },
  {
    name: 'voice/shout-high',
    loudness: 'loud',
    bus: 'voice',
    level: -4,
    variations: 4,
    layers: [
      throat({
        freq: [
          [0, 310],
          [0.08, 470],
          [0.38, 440],
          [0.6, 300],
        ],
        env: [
          [0, 0],
          [0.04, 1],
          [0.38, 0.85],
          [0.66, 0],
        ],
        vowel: [
          [0, 'e'],
          [0.1, 'a'],
          [0.55, 'a'],
        ],
        rasp: 0.15,
        breath: 0.22,
        size: 0.86,
      }),
    ],
  },
  {
    name: 'voice/death-low',
    loudness: 'normal',
    bus: 'voice',
    level: 0,
    variations: 4,
    layers: [
      throat({
        freq: [
          [0, 178],
          [0.12, 196],
          [0.9, 88],
        ],
        env: [
          [0, 0],
          [0.03, 1],
          [0.4, 0.6],
          [1.1, 0],
        ],
        vowel: [
          [0, 'a'],
          [0.5, 'uh'],
          [1, 'mm'],
        ],
        rasp: 0.5,
        breath: 0.45,
      }),
    ],
  },
  {
    name: 'voice/death-high',
    loudness: 'normal',
    bus: 'voice',
    level: 0,
    variations: 4,
    layers: [
      throat({
        freq: [
          [0, 360],
          [0.12, 390],
          [0.85, 190],
        ],
        env: [
          [0, 0],
          [0.03, 1],
          [0.4, 0.6],
          [1, 0],
        ],
        vowel: [
          [0, 'a'],
          [0.5, 'uh'],
          [0.95, 'mm'],
        ],
        rasp: 0.2,
        breath: 0.45,
        size: 0.86,
      }),
    ],
  },
  {
    name: 'voice/breath',
    loudness: 'whisper',
    bus: 'voice',
    level: 3,
    variations: 4,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.25, 0.7],
          [0.42, 0.1],
          [0.5, 0.2],
          [0.75, 1],
          [1.15, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 1500],
              [0.4, 1900],
              [0.5, 900],
              [1.1, 700],
            ],
            q: 0.9,
          },
        ],
      },
    ],
  },
  {
    name: 'eat/bite',
    loudness: 'soft',
    level: 1,
    variations: 4,
    layers: [
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 500],
          [0.05, 260],
          [0.12, 30],
        ],
        freq: [900, 4200],
        length: [0.002, 0.009],
        q: 4,
      },
      thud(210, { gain: -3 }),
    ],
  },
  {
    name: 'eat/gulp',
    loudness: 'soft',
    level: 1,
    variations: 4,
    layers: [
      {
        kind: 'tone',
        freq: [
          [0, 210],
          [0.05, 130],
          [0.14, 330],
        ],
        env: [0.01, 0.05, 0.09],
      },
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 40],
          [0.18, 10],
        ],
        freq: [250, 700],
        length: [0.015, 0.04],
        gain: -7,
      },
      whoosh({ seconds: 0.2, low: 300, high: 700, gain: -10 }),
    ],
  },
]

export const creatureSounds: SoundDef[] = [...beasts, ...wings, ...hoofs, ...horse, ...birds, ...bodies]
