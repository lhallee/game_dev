import type { Layer, SoundDef } from '../synth/types.ts'
import { D, debris, snap, spray, strike, sub, thud, whoosh } from './parts.ts'

/** Things breaking, falling, opening, and being worked on. */

/** Pieces of a broken thing hitting the ground, one after another. */
const scatter = (count: number, seconds: number, make: (i: number, at: number, gain: number, pan: number) => Layer): Layer[] =>
  Array.from({ length: count }, (_, i) => {
    const at = 0.03 + seconds * ((i + 0.5) / count) ** 1.25
    return make(i, at, -1.5 - (i / count) * 11, (((i * 7) % 9) / 4 - 1) * 0.8)
  })

/** `weight` is how much low end the large version gets: a wall has some, a window has little. */
const breaks: Record<string, { level: number; weight?: number; layers: Layer[]; big?: Layer[] }> = {
  wood: {
    level: 0,
    layers: [
      snap({ gain: 0, low: 1300 }),
      strike('wood', 240, { gain: 2, hardness: 0.95, decay: 1.6 }),
      strike('wood', 410, { at: 0.018, gain: 0, hardness: 0.95 }),
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 700],
          [0.05, 300],
          [0.3, 40],
        ],
        freq: [800, 5000],
        length: [0.002, 0.011],
        q: 6,
        gain: 0,
        width: 0.8,
      },
      ...scatter(7, 0.6, (i, at, gain, pan) => strike('wood', 300 + ((i * 173) % 420), { at, gain, pan, hardness: 0.7 })),
    ],
    big: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.1, 1],
          [0.7, 0.4],
          [1.1, 0],
        ],
        through: { material: 'wood', freq: 140, decay: 1.8 },
        tremolo: {
          rate: [
            [0, 60],
            [1.1, 14],
          ],
          depth: 0.95,
          shape: 'random',
        },
        gain: 1,
        width: 0.7,
      },
      ...scatter(12, 1.6, (i, at, gain, pan) =>
        strike(i % 3 ? 'wood' : 'hollow', 130 + ((i * 131) % 330), { at, gain: gain + 3, pan, hardness: 0.75, decay: 1.4 }),
      ),
    ],
  },
  stone: {
    level: 1,
    layers: [
      snap({ gain: 1, low: 1100 }),
      strike('stone', 430, { gain: 3, hardness: 1, decay: 1.8 }),
      strike('stone', 900, { at: 0.014, gain: 0, hardness: 1 }),
      thud(95, { gain: 3, hardness: 0.6 }),
      debris({ seconds: 0.8, density: 200, low: 700, high: 4800, length: [0.004, 0.026], q: 5, gain: 0, width: 1 }),
      ...scatter(8, 0.9, (i, at, gain, pan) => strike('stone', 480 + ((i * 211) % 700), { at, gain, pan, hardness: 0.85 })),
    ],
    big: [
      {
        kind: 'noise',
        color: 'brown',
        env: [0.01, 0.3, 1.4],
        filters: [
          {
            type: 'low',
            freq: [
              [0, 500],
              [1.6, 90],
            ],
          },
        ],
        tremolo: { rate: 15, depth: 0.7, shape: 'random' },
        gain: 10,
        width: 0.7,
      },
      ...scatter(14, 1.9, (i, at, gain, pan) =>
        strike('stone', 170 + ((i * 97) % 380), { at, gain: gain + 5, pan, hardness: 0.8, decay: 2.4 }),
      ),
    ],
  },
  brick: {
    level: 0,
    layers: [
      snap({ gain: 0, low: 1000 }),
      strike('stone', 620, { gain: 2, hardness: 0.9 }),
      thud(110, { gain: 2, hardness: 0.5 }),
      debris({ seconds: 0.6, density: 190, low: 600, high: 3800, length: [0.004, 0.02], q: 4, gain: 0, width: 1 }),
      ...scatter(7, 0.7, (i, at, gain, pan) => strike('bone', 560 + ((i * 151) % 420), { at, gain, pan, hardness: 0.85 })),
      spray(200, 2600, [0.01, 0.06, 0.5], { color: 'pink', gain: -7, width: 0.8 }),
    ],
  },
  plaster: {
    weight: -7,
    level: -3,
    layers: [
      snap({ gain: -3, low: 900 }),
      thud(130, { gain: 1, hardness: 0.4 }),
      debris({ seconds: 0.5, density: 260, low: 500, high: 3200, length: [0.003, 0.014], q: 3, gain: 1, width: 1 }),
      spray(200, 2200, [0.01, 0.08, 0.6], { color: 'pink', gain: -4, width: 0.8 }),
    ],
  },
  tile: {
    weight: -7,
    level: 0,
    layers: [
      snap({ gain: 0, low: 1700 }),
      strike('bone', 1250, { gain: 2, hardness: 1, decay: 1.8 }),
      strike('glass', 900, { gain: -3, decay: 0.35, hardness: 1 }),
      ...scatter(11, 0.7, (i, at, gain, pan) => strike('bone', 1100 + ((i * 313) % 1500), { at, gain, pan, hardness: 0.95, decay: 1.5 })),
      debris({ seconds: 0.5, density: 120, low: 1800, high: 6000, gain: -5, width: 1 }),
    ],
  },
  metal: {
    level: 2,
    layers: [
      snap({ gain: 0, low: 1500 }),
      strike('plate', 210, { gain: 2, decay: 1.6, hardness: 0.95, width: 0.4 }),
      strike('blade', 640, { gain: -3, decay: 0.7, hardness: 1, width: 0.5 }),
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.03, 1],
          [0.4, 0.3],
          [0.7, 0],
        ],
        through: { material: 'plate', freq: 260, decay: 1.2 },
        tremolo: {
          rate: [
            [0, 50],
            [0.7, 14],
          ],
          depth: 0.9,
          shape: 'random',
        },
        gain: -3,
        width: 0.8,
      },
      ...scatter(5, 0.8, (i, at, gain, pan) => strike('plate', 420 + i * 170, { at, gain: gain - 2, pan, decay: 0.8, hardness: 0.8 })),
    ],
  },
  glass: {
    weight: -7,
    level: 0,
    layers: [
      snap({ gain: 1, low: 2800 }),
      strike('glass', 1250, { gain: 1, decay: 0.8, hardness: 1, width: 0.5 }),
      {
        kind: 'grains',
        grain: 'ping',
        density: [
          [0, 700],
          [0.06, 380],
          [0.35, 90],
          [1.1, 6],
        ],
        freq: [2100, 11500],
        length: [0.008, 0.1],
        range: 28,
        gain: 0,
        width: 1,
      },
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 500],
          [0.2, 120],
          [0.8, 8],
        ],
        freq: [3000, 12000],
        length: [0.002, 0.008],
        q: 4,
        gain: -5,
        width: 1,
      },
    ],
  },
  ice: {
    weight: 0,
    level: 1,
    layers: [
      snap({ gain: 2, low: 2000 }),
      strike('ice', 820, { gain: 3, decay: 1.6, hardness: 1, width: 0.4 }),
      strike('ice', 1700, { at: 0.02, gain: -1, hardness: 1, width: 0.7 }),
      thud(130, { gain: -1, hardness: 0.6 }),
      {
        kind: 'grains',
        grain: 'ping',
        density: [
          [0, 520],
          [0.1, 240],
          [0.6, 40],
          [1.3, 4],
        ],
        freq: [1500, 8500],
        length: [0.008, 0.08],
        range: 28,
        gain: -1,
        width: 1,
      },
      debris({ seconds: 0.8, density: 200, low: 1300, high: 7000, length: [0.002, 0.014], q: 5, gain: -2, width: 1 }),
    ],
  },
  thatch: {
    weight: -7,
    level: -2,
    layers: [
      thud(100, { gain: 0 }),
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 700],
          [0.15, 420],
          [0.6, 40],
        ],
        freq: [1300, 7500],
        length: [0.003, 0.02],
        q: 2.4,
        gain: 1,
        width: 1,
      },
      strike('wood', 320, { gain: -5, hardness: 0.8 }),
      spray(700, 5200, [0.01, 0.08, 0.35], { color: 'pink', gain: -6, width: 0.8 }),
    ],
  },
  earth: {
    level: -1,
    layers: [
      thud(78, { gain: 5, decay: 1.8, hardness: 0.4 }),
      debris({ seconds: 0.7, density: 280, low: 400, high: 3200, length: [0.004, 0.022], q: 3, gain: 0, width: 1 }),
      spray(160, 1900, [0.004, 0.06, 0.45], { color: 'pink', gain: 0, width: 0.7 }),
    ],
  },
  cloth: {
    weight: -7,
    level: -4,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.03, 0.8],
          [0.22, 1],
          [0.3, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 1300],
              [0.28, 3600],
            ],
            q: 0.8,
          },
        ],
        tremolo: { rate: 88, depth: 0.85, shape: 'random' },
      },
      spray(
        2200,
        9000,
        [
          [0, 0],
          [0.05, 1],
          [0.28, 0],
        ],
        { gain: -8, width: 0.6 },
      ),
    ],
  },
  pot: {
    weight: -7,
    level: -2,
    layers: [
      snap({ gain: -2, low: 1800 }),
      strike('hollow', 520, { gain: 2, hardness: 0.95, decay: 1.5 }),
      strike('bone', 980, { gain: 0, hardness: 1, decay: 1.4 }),
      ...scatter(9, 0.5, (i, at, gain, pan) => strike('bone', 820 + ((i * 257) % 1100), { at, gain, pan, hardness: 0.95, decay: 1.3 })),
    ],
  },
  bone: {
    weight: -7,
    level: -1,
    layers: [
      snap({ gain: 0, low: 1500 }),
      strike('bone', 620, { gain: 3, hardness: 1, decay: 1.6 }),
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 600],
          [0.04, 260],
          [0.16, 20],
        ],
        freq: [900, 4200],
        length: [0.002, 0.008],
        q: 6,
        gain: 1,
      },
      ...scatter(4, 0.4, (i, at, gain, pan) => strike('bone', 700 + i * 190, { at, gain, pan, hardness: 0.8 })),
    ],
  },
}

const breaking: SoundDef[] = Object.entries(breaks).flatMap(([name, b]) => [
  {
    name: `break/${name}`,
    loudness: 'loud' as const,
    level: b.level - 3,
    variations: 4,
    stereo: true,
    scatter: 1,
    reverb: { decay: 0.6, mix: 0.05 },
    layers: b.layers,
  },
  {
    name: `break/${name}-big`,
    loudness: 'loud' as const,
    level: b.level + 2,
    variations: 3,
    stereo: true,
    drive: 0.15,
    scatter: 0.8,
    reverb: { decay: 1.3, size: 1.3, mix: 0.08 },
    layers: [
      ...b.layers,
      ...(b.big ?? b.layers.map((l) => ({ ...l, at: (l.at ?? 0) * 1.6 + 0.12, gain: (l.gain ?? 0) - 3 }))),
      sub(120, 34, 0.5, { gain: b.weight ?? 5 }),
    ],
  },
])

const collapse: SoundDef[] = [
  {
    name: 'collapse/rumble',
    loudness: 'huge',
    level: -4,
    variations: 2,
    stereo: true,
    drive: 0.2,
    reverb: { decay: 2.4, size: 1.5, mix: 0.12, damp: 2200 },
    about: 'A building coming down.',
    layers: [
      {
        kind: 'noise',
        color: 'brown',
        env: [
          [0, 0],
          [0.5, 0.7],
          [1.3, 1],
          [2.6, 0.6],
          [5, 0],
        ],
        filters: [
          {
            type: 'low',
            freq: [
              [0, 180],
              [1.3, 420],
              [5, 80],
            ],
          },
        ],
        tremolo: { rate: 9, depth: 0.75, shape: 'random' },
        gain: 14,
        width: 0.8,
      },
      debris({ seconds: 4.4, density: 190, low: 380, high: 4200, length: [0.005, 0.045], q: 4, gain: 2, width: 1, start: 0.9 }),
      ...scatter(16, 3.6, (i, at, gain, pan) =>
        strike(i % 4 === 0 ? 'wood' : 'stone', 130 + ((i * 89) % 380), {
          at: at + 0.1,
          gain: gain + 7 - Math.abs(i - 5) * 0.5,
          pan,
          hardness: 0.8,
          decay: 2.4,
        }),
      ),
      ...[0.5, 1.15, 1.9].map((at, i): Layer => sub(100 - i * 12, 28, 1, { at, gain: 9 - i * 2 })),
      {
        kind: 'noise',
        color: 'pink',
        at: 1,
        env: [
          [0, 0],
          [0.8, 1],
          [3.6, 0],
        ],
        filters: [{ type: 'band', freq: 1100, q: 0.5 }],
        gain: -4,
        width: 0.9,
      },
    ],
  },
  {
    name: 'collapse/creak',
    loudness: 'loud',
    level: -5,
    variations: 4,
    stereo: true,
    about: 'The moment before it goes.',
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.2, 0.6],
          [0.9, 1],
          [1.4, 0],
        ],
        through: { material: 'wood', freq: 118, decay: 2.2 },
        tremolo: {
          rate: [
            [0, 13],
            [0.9, 46],
            [1.4, 20],
          ],
          depth: 0.97,
        },
        width: 0.6,
      },
      {
        kind: 'tone',
        wave: 'saw',
        freq: [
          [0, 92],
          [0.8, 138],
          [1.3, 104],
        ],
        env: [
          [0, 0],
          [0.3, 0.6],
          [0.9, 1],
          [1.35, 0],
        ],
        drift: 1.2,
        tremolo: { rate: 31, depth: 0.9, shape: 'random' },
        filters: [{ type: 'band', freq: 620, q: 1.4 }],
        gain: -6,
      },
      strike('wood', 260, { at: 1.1, gain: -2, hardness: 1 }),
    ],
  },
  {
    name: 'collapse/dust',
    loudness: 'soft',
    level: 4,
    variations: 3,
    stereo: true,
    layers: [
      debris({ seconds: 2.2, density: 260, low: 1000, high: 6000, length: [0.002, 0.012], width: 1 }),
      spray(300, 2600, [0.1, 0.3, 1.5], { color: 'pink', gain: -6, width: 0.9 }),
    ],
  },
  {
    name: 'tree/crack',
    loudness: 'loud',
    level: -1,
    variations: 4,
    stereo: true,
    reverb: { decay: 1.4, mix: 0.1 },
    layers: [
      snap({ gain: 2, low: 900, seconds: 0.04 }),
      strike('wood', 170, { gain: 3, hardness: 1, decay: 2.4 }),
      strike('hollow', 120, { gain: 1, hardness: 0.8, decay: 1.8 }),
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 900],
          [0.1, 420],
          [0.7, 30],
        ],
        freq: [600, 5000],
        length: [0.002, 0.014],
        q: 6,
        gain: 1,
        width: 1,
      },
    ],
  },
  {
    name: 'tree/fall',
    loudness: 'huge',
    level: -6,
    variations: 2,
    stereo: true,
    reverb: { decay: 1.8, size: 1.3, mix: 0.12 },
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.6, 0.6],
          [1.5, 1],
          [1.8, 0],
        ],
        through: { material: 'wood', freq: 110, decay: 2 },
        tremolo: {
          rate: [
            [0, 11],
            [1.6, 55],
          ],
          depth: 0.97,
          shape: 'random',
        },
        gain: -3,
        width: 0.6,
      },
      whoosh({ seconds: 2.3, low: 260, high: 1700, end: 700, peak: 0.88, gain: 0, width: 0.9 }),
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 10],
          [1.4, 120],
          [2.2, 900],
          [2.6, 300],
          [3.4, 15],
        ],
        freq: [1300, 7000],
        length: [0.003, 0.02],
        q: 2.4,
        gain: -2,
        width: 1,
      },
      sub(105, 32, 0.9, { at: 2.12, gain: 9 }),
      strike('hollow', 85, { at: 2.12, gain: 5, hardness: 0.6, decay: 2 }),
      thud(60, { at: 2.32, gain: 4, decay: 2 }),
    ],
  },
]

const doors: SoundDef[] = [
  {
    name: 'door/open',
    loudness: 'normal',
    level: -5,
    variations: 4,
    layers: [
      strike('plate', 720, { gain: -4, decay: 0.12, hardness: 0.7 }),
      strike('wood', 290, { at: 0.03, gain: 0, hardness: 0.5 }),
      {
        kind: 'noise',
        color: 'pink',
        at: 0.14,
        env: [
          [0, 0],
          [0.1, 0.6],
          [0.45, 1],
          [0.75, 0],
        ],
        through: { material: 'wood', freq: 260, decay: 1.6 },
        tremolo: {
          rate: [
            [0, 24],
            [0.6, 52],
          ],
          depth: 0.96,
        },
        gain: -7,
      },
      spray(
        300,
        1800,
        [
          [0, 0],
          [0.3, 1],
          [0.8, 0],
        ],
        { at: 0.1, color: 'pink', gain: -14 },
      ),
    ],
  },
  {
    name: 'door/close',
    loudness: 'normal',
    level: -1,
    variations: 4,
    layers: [
      strike('hollow', 112, { gain: 3, hardness: 0.4, decay: 1.5 }),
      strike('wood', 280, { gain: 0, hardness: 0.6 }),
      thud(82, { gain: 2 }),
      strike('plate', 820, { at: 0.045, gain: -8, decay: 0.12, hardness: 0.7 }),
    ],
  },
  {
    name: 'door/slam',
    loudness: 'loud',
    level: -2,
    variations: 3,
    layers: [
      strike('hollow', 98, { gain: 4, hardness: 0.6, decay: 1.8 }),
      strike('wood', 310, { gain: 0, hardness: 0.9 }),
      snap({ gain: -4, low: 900 }),
      sub(110, 42, 0.24, { gain: 4 }),
      debris({ at: 0.05, seconds: 0.4, density: 30, low: 900, high: 3500, gain: -12 }),
    ],
  },
  {
    name: 'door/creak',
    loudness: 'soft',
    level: 4,
    variations: 5,
    layers: [
      {
        kind: 'tone',
        wave: 'saw',
        freq: [
          [0, 310],
          [0.3, 420],
          [0.7, 350],
          [1.1, 520],
        ],
        env: [
          [0, 0],
          [0.12, 0.8],
          [0.6, 0.6],
          [1, 1],
          [1.2, 0],
        ],
        drift: 1.6,
        tremolo: {
          rate: [
            [0, 33],
            [1.1, 57],
          ],
          depth: 0.95,
          shape: 'random',
        },
        filters: [{ type: 'band', freq: 1300, q: 1.6 }],
      },
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.5, 1],
          [1.2, 0],
        ],
        through: { material: 'wood', freq: 330, decay: 1.4 },
        tremolo: { rate: 42, depth: 0.95 },
        gain: -3,
      },
    ],
  },
  {
    name: 'door/locked',
    loudness: 'normal',
    level: -4,
    variations: 4,
    layers: [0, 0.11].flatMap((at) => [
      strike('plate', 640, { at, gain: -2, decay: 0.12, hardness: 0.8 }),
      strike('hollow', 150, { at, gain: 0, hardness: 0.5 }),
    ]),
  },
  {
    name: 'door/stone',
    loudness: 'loud',
    level: -4,
    variations: 2,
    stereo: true,
    reverb: { decay: 2.4, size: 1.4, mix: 0.16, damp: 2500 },
    layers: [
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.2, 0.8],
          [1.9, 1],
          [2.1, 0],
        ],
        through: { material: 'stone', freq: 170, decay: 1.8 },
        tremolo: { rate: 21, depth: 0.85, shape: 'random' },
        gain: 0,
        width: 0.7,
      },
      {
        kind: 'noise',
        color: 'brown',
        env: [
          [0, 0],
          [0.3, 1],
          [1.9, 0.9],
          [2.1, 0],
        ],
        filters: [{ type: 'low', freq: 200 }],
        tremolo: { rate: 13, depth: 0.6, shape: 'random' },
        gain: 9,
        width: 0.5,
      },
      strike('stone', 210, { at: 2.05, gain: 4, hardness: 0.7, decay: 2.6 }),
      sub(90, 34, 0.6, { at: 2.05, gain: 7 }),
      debris({ seconds: 2.4, density: 60, low: 800, high: 4200, gain: -8, width: 1, start: 1 }),
    ],
  },
  {
    name: 'gate/iron',
    loudness: 'loud',
    level: -5,
    variations: 2,
    stereo: true,
    reverb: { decay: 1.8, mix: 0.12 },
    layers: [
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.2, 0.7],
          [1.2, 1],
          [1.4, 0],
        ],
        through: { material: 'plate', freq: 190, decay: 1 },
        tremolo: {
          rate: [
            [0, 17],
            [1.2, 34],
          ],
          depth: 0.95,
        },
        gain: -5,
        width: 0.7,
      },
      strike('plate', 150, { at: 1.35, gain: 3, decay: 1.8, hardness: 0.8, width: 0.5 }),
      thud(90, { at: 1.35, gain: 2 }),
    ],
  },
  {
    name: 'chest/open',
    loudness: 'normal',
    level: -2,
    variations: 3,
    stereo: true,
    tuned: true,
    reverb: { decay: 1.5, mix: 0.12 },
    layers: [
      strike('plate', 860, { gain: -2, decay: 0.14, hardness: 0.8 }),
      strike('hollow', 170, { at: 0.05, gain: 0, hardness: 0.4 }),
      {
        kind: 'noise',
        color: 'pink',
        at: 0.1,
        env: [
          [0, 0],
          [0.15, 0.8],
          [0.4, 1],
          [0.55, 0],
        ],
        through: { material: 'wood', freq: 280, decay: 1.5 },
        tremolo: {
          rate: [
            [0, 26],
            [0.5, 60],
          ],
          depth: 0.95,
        },
        gain: -8,
      },
      thud(100, { at: 0.62, gain: 1 }),
      { kind: 'pluck', freq: D.d4, chord: [0, 7, 14], strum: 0.06, decay: 1.2, at: 0.6, gain: -10, bright: 0.5 },
    ],
  },
  {
    name: 'chest/close',
    loudness: 'normal',
    level: -3,
    variations: 3,
    layers: [
      strike('hollow', 150, { gain: 2, hardness: 0.45, decay: 1.3 }),
      thud(95, { gain: 1 }),
      strike('plate', 900, { at: 0.05, gain: -6, decay: 0.12, hardness: 0.8 }),
    ],
  },
  {
    name: 'lever/pull',
    loudness: 'normal',
    level: -2,
    variations: 3,
    layers: [
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.08, 1],
          [0.22, 0.6],
          [0.28, 0],
        ],
        through: { material: 'plate', freq: 380, decay: 0.4 },
        tremolo: { rate: 31, depth: 0.9 },
        gain: -4,
      },
      strike('plate', 300, { at: 0.27, gain: 1, decay: 0.4, hardness: 0.8 }),
      strike('hollow', 130, { at: 0.27, gain: 0, hardness: 0.5 }),
    ],
  },
  {
    name: 'switch/click',
    loudness: 'soft',
    level: 3,
    variations: 3,
    layers: [
      strike('stone', 900, { gain: 0, hardness: 0.7 }),
      thud(150, { gain: 0, hardness: 0.4 }),
      strike('plate', 1300, { at: 0.03, gain: -7, decay: 0.1 }),
    ],
  },
]

const crafts: SoundDef[] = [
  {
    name: 'anvil/hit',
    loudness: 'loud',
    level: -4,
    variations: 5,
    layers: [
      strike('blade', 820, { gain: 0, decay: 2.8, hardness: 1 }),
      strike('plate', 420, { gain: -4, decay: 1.2, hardness: 0.95 }),
      snap({ gain: -3, low: 2500 }),
      thud(150, { gain: -2, hardness: 0.7 }),
      debris({ seconds: 0.2, density: 80, low: 4000, high: 11000, grain: 'ping', length: [0.004, 0.02], gain: -14 }),
    ],
  },
  {
    name: 'axe/chop',
    loudness: 'normal',
    level: 2,
    variations: 5,
    layers: [
      strike('wood', 250, { gain: 2, hardness: 0.85, decay: 1.4 }),
      strike('hollow', 150, { gain: 0, hardness: 0.6 }),
      snap({ gain: -4, low: 1300 }),
      thud(110, { gain: 0, hardness: 0.6 }),
      debris({ seconds: 0.2, density: 80, low: 1500, high: 5000, gain: -10 }),
    ],
  },
  {
    name: 'pick/hit',
    loudness: 'normal',
    level: 2,
    variations: 5,
    layers: [
      strike('stone', 1050, { gain: 1, hardness: 1, decay: 1.4 }),
      strike('blade', 1750, { gain: -5, decay: 0.2, hardness: 1 }),
      snap({ gain: -2, low: 2000 }),
      thud(140, { gain: -2 }),
      debris({ seconds: 0.35, density: 90, low: 1200, high: 5200, gain: -7 }),
    ],
  },
  {
    name: 'hammer/wood',
    loudness: 'normal',
    level: 1,
    variations: 5,
    layers: [
      strike('wood', 520, { gain: 2, hardness: 0.95, decay: 1.2 }),
      strike('hollow', 210, { gain: 0, hardness: 0.6 }),
      snap({ gain: -5 }),
    ],
  },
  {
    name: 'saw/wood',
    loudness: 'normal',
    level: -4,
    variations: 4,
    layers: [
      [0, 1400, 2300],
      [0.36, 2200, 1300],
    ].map(
      ([at, a, b]): Layer => ({
        kind: 'noise',
        at,
        env: [
          [0, 0],
          [0.05, 1],
          [0.24, 0.8],
          [0.31, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, a],
              [0.3, b],
            ],
            q: 1.1,
          },
        ],
        tremolo: { rate: 74, depth: 0.85 },
      }),
    ),
  },
  {
    name: 'forge/quench',
    loudness: 'normal',
    level: -1,
    variations: 2,
    layers: [
      spray(
        [
          [0, 1800],
          [1.4, 3600],
        ],
        12000,
        [
          [0, 0],
          [0.02, 1],
          [0.4, 0.6],
          [1.6, 0],
        ],
        { tremolo: { rate: 24, depth: 0.4, shape: 'random' } },
      ),
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 200],
          [0.4, 90],
          [1.3, 5],
        ],
        freq: [350, 1700],
        length: [0.01, 0.05],
        sweep: 6,
        gain: -3,
      },
    ],
  },
  {
    name: 'fire/ignite',
    loudness: 'normal',
    level: -2,
    variations: 4,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.05, 0.7],
          [0.12, 1],
          [0.6, 0],
        ],
        filters: [
          {
            type: 'low',
            freq: [
              [0, 700],
              [0.12, 2600],
              [0.6, 500],
            ],
          },
        ],
        tremolo: { rate: 17, depth: 0.5, shape: 'random' },
      },
      sub(90, 52, 0.24, { at: 0.06, gain: 0 }),
      debris({ seconds: 0.6, density: 50, low: 1500, high: 6000, length: [0.002, 0.01], q: 5, gain: -2 }),
    ],
  },
  {
    name: 'fire/extinguish',
    loudness: 'normal',
    level: -4,
    variations: 3,
    layers: [
      spray(
        [
          [0, 900],
          [0.7, 2600],
        ],
        9000,
        [
          [0, 0],
          [0.02, 1],
          [0.2, 0.5],
          [0.9, 0],
        ],
      ),
      { kind: 'noise', color: 'pink', env: [0.01, 0.03, 0.2], filters: [{ type: 'low', freq: 700 }], gain: 0 },
    ],
  },
  {
    name: 'rope/creak',
    loudness: 'soft',
    level: 2,
    variations: 5,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.15, 0.7],
          [0.5, 1],
          [0.7, 0],
        ],
        through: { material: 'wood', freq: 360, decay: 1.2 },
        tremolo: {
          rate: [
            [0, 19],
            [0.6, 41],
          ],
          depth: 0.96,
        },
      },
    ],
  },
  {
    name: 'chain/rattle',
    loudness: 'normal',
    level: -5,
    variations: 5,
    layers: [
      {
        kind: 'grains',
        grain: 'ping',
        density: [
          [0, 60],
          [0.1, 110],
          [0.5, 20],
          [0.7, 4],
        ],
        freq: [1300, 5200],
        length: [0.02, 0.12],
        range: 22,
      },
      {
        kind: 'grains',
        grain: 'click',
        density: [
          [0, 60],
          [0.5, 15],
        ],
        freq: [1000, 2000],
        length: [0.002, 0.006],
        gain: -5,
      },
    ],
  },
  {
    name: 'bell/large',
    loudness: 'huge',
    level: -8,
    variations: 1,
    scatter: 0,
    stereo: true,
    reverb: { decay: 3.5, size: 1.6, mix: 0.18, damp: 5000 },
    layers: [strike('bell', 220, { gain: 0, decay: 1.6, hardness: 0.8, width: 0.4 }), thud(160, { gain: -9, hardness: 0.8 })],
  },
  {
    name: 'bell/small',
    loudness: 'normal',
    level: -3,
    variations: 3,
    scatter: 0.2,
    layers: [strike('bell', 1480, { gain: 0, decay: 0.6, hardness: 0.8 })],
  },
  {
    name: 'gong/hit',
    loudness: 'huge',
    level: -6,
    variations: 2,
    stereo: true,
    reverb: { decay: 3, size: 1.5, mix: 0.16 },
    layers: [
      strike('plate', 78, { gain: 0, decay: 9, hardness: 0.35, width: 0.7 }),
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.5, 1],
          [3.6, 0],
        ],
        through: { material: 'plate', freq: 155, decay: 5 },
        gain: -7,
        width: 0.9,
      },
      sub(74, 58, 1.2, { gain: 2 }),
    ],
  },
  {
    name: 'glass/clink',
    loudness: 'soft',
    level: 5,
    variations: 4,
    layers: [
      strike('glass', 2350, { gain: 0, decay: 1, hardness: 0.7 }),
      strike('glass', 2790, { at: 0.012, gain: -4, decay: 0.8, hardness: 0.7 }),
    ],
  },
  {
    name: 'cart/wheels',
    loudness: 'normal',
    level: -7,
    variations: 1,
    loop: 4,
    release: 0.3,
    layers: [
      {
        kind: 'noise',
        color: 'brown',
        env: 'hold',
        filters: [{ type: 'low', freq: 260 }],
        tremolo: { rate: 7, depth: 0.7, shape: 'random' },
        gain: 7,
      },
      { kind: 'grains', grain: 'noise', density: 34, freq: [500, 2600], length: [0.004, 0.03], q: 5, gain: 0 },
      {
        kind: 'noise',
        color: 'pink',
        env: 'hold',
        through: { material: 'wood', freq: 240, decay: 1.3 },
        tremolo: { rate: 6, depth: 0.97, shape: 'random' },
        gain: -6,
      },
    ],
  },
  {
    name: 'mill/wheel',
    loudness: 'normal',
    level: -4,
    variations: 1,
    loop: 6,
    release: 0.6,
    stereo: true,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: 'hold',
        filters: [{ type: 'band', freq: 1100, q: 0.5 }],
        tremolo: { rate: 0.5, depth: 0.5 },
        gain: 0,
        width: 0.8,
      },
      { kind: 'grains', grain: 'chirp', density: 60, freq: [320, 2100], length: [0.012, 0.05], sweep: 6, gain: 0, width: 0.9 },
      {
        kind: 'noise',
        color: 'pink',
        env: 'hold',
        through: { material: 'hollow', freq: 96, decay: 2.2 },
        tremolo: { rate: 1, depth: 0.98 },
        gain: 2,
        width: 0.4,
      },
      { kind: 'noise', color: 'brown', env: 'hold', filters: [{ type: 'low', freq: 180 }], gain: 4 },
    ],
  },
]

export const worldSounds: SoundDef[] = [...breaking, ...collapse, ...doors, ...crafts]
