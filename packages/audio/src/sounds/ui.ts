import type { Layer, SoundDef } from '../synth/types.ts'
import { choir, D, debris, notes, pad, sparkle, spray, strike, sub, thud, whoosh } from './parts.ts'

/**
 * Interface and pickups. One family: soft wood and felt for touch, plucked
 * strings and small bells for meaning. Up is yes, down is no.
 */

const note = (semitones: number, base = D.d5) => base * 2 ** (semitones / 12)
const harp = (n: number, at: number, gain: number, o: { decay?: number; bright?: number; pan?: number; base?: number } = {}): Layer => ({
  kind: 'pluck',
  freq: note(n, o.base ?? D.d4),
  decay: o.decay ?? 1.1,
  bright: o.bright ?? 0.5,
  position: 0.32,
  at,
  gain,
  pan: o.pan ?? 0,
})
const chime = (n: number, at: number, gain: number, decay = 0.2, pan = 0): Layer =>
  strike('crystal', note(n), { at, gain, decay, hardness: 0.45, pan, vary: { pitch: 0, gain: 0.5 }, width: 0.3 })
/** A fingertip on wood: the physical part of every touch. */
const tap = (at = 0, gain = 0, freq = 620): Layer =>
  strike('wood', freq, { at, gain, hardness: 0.4, decay: 0.45, vary: { pitch: 0.6, gain: 0.6 } })

const ui = (name: string, level: number, layers: Layer[], o: Partial<SoundDef> = {}): SoundDef => ({
  name: `ui/${name}`,
  loudness: 'ui',
  bus: 'interface',
  level,
  variations: 1,
  scatter: 0,
  stereo: true,
  tuned: true,
  layers,
  ...o,
})
const air = { decay: 1.6, mix: 0.2, damp: 7500 }

const menus: SoundDef[] = [
  ui('focus', -9, [tap(0, 0, 900), chime(12, 0.002, -10, 0.05)], { variations: 3, scatter: 0.3, cooldown: 0.02 }),
  ui('select', -3, [tap(0, 0, 560), harp(0, 0, -2, { decay: 0.4 }), chime(7, 0.012, -9, 0.1)]),
  ui(
    'confirm',
    0,
    [
      tap(0, -2, 480),
      harp(0, 0, -1, { decay: 0.7 }),
      harp(7, 0.055, -1, { decay: 0.9 }),
      chime(12, 0.06, -9, 0.16),
      thud(110, { gain: -7 }),
    ],
    { reverb: air },
  ),
  ui('back', -4, [tap(0, 0, 430), harp(7, 0, -4, { decay: 0.35, bright: 0.35 }), harp(0, 0.05, -3, { decay: 0.45, bright: 0.35 })]),
  ui(
    'open',
    -2,
    [
      spray(
        [
          [0, 500],
          [0.2, 1400],
        ],
        [
          [0, 2600],
          [0.2, 6500],
        ],
        [
          [0, 0],
          [0.07, 1],
          [0.2, 0.3],
          [0.34, 0],
        ],
        { gain: -5, color: 'pink', width: 0.8 },
      ),
      harp(0, 0.03, -4),
      harp(7, 0.07, -5),
      harp(14, 0.11, -6),
      thud(95, { gain: -6 }),
    ],
    { reverb: air },
  ),
  ui('close', -4, [
    spray(
      [
        [0, 1300],
        [0.2, 400],
      ],
      [
        [0, 5600],
        [0.2, 1800],
      ],
      [
        [0, 0],
        [0.05, 1],
        [0.24, 0],
      ],
      { gain: -4, color: 'pink', width: 0.8 },
    ),
    harp(7, 0.0, -6, { decay: 0.4 }),
    harp(0, 0.05, -5, { decay: 0.6 }),
    thud(88, { at: 0.1, gain: -6 }),
  ]),
  ui(
    'tab',
    -6,
    [
      tap(0, 0, 700),
      spray(
        1300,
        6000,
        [
          [0, 0],
          [0.03, 1],
          [0.12, 0],
        ],
        { gain: -8, color: 'pink', width: 0.8 },
      ),
      chime(7, 0.01, -11, 0.07),
    ],
    { variations: 2 },
  ),
  ui('toggle', -5, [tap(0, 0, 520), tap(0.045, -1, 760), chime(12, 0.05, -11, 0.06)]),
  ui('slide', -11, [tap(0, 0, 1100)], { variations: 3, scatter: 0.4, cooldown: 0.025 }),
  ui('error', -2, [
    thud(140, { gain: 0 }),
    { kind: 'pluck', freq: D.d3, chord: [0, 1], decay: 0.35, bright: 0.3, gain: -2 },
    tap(0.085, -4, 300),
    { kind: 'pluck', freq: D.d3 * 0.944, chord: [0, 1], decay: 0.4, bright: 0.28, at: 0.085, gain: -3 },
  ]),
  ui(
    'hold',
    -8,
    [
      { kind: 'tone', freq: D.d4, chord: [0, 7], env: 'hold', gain: 0, width: 0.6, tremolo: { rate: 6, depth: 0.4 } },
      {
        kind: 'noise',
        color: 'pink',
        env: 'hold',
        filters: [{ type: 'band', freq: 1500, q: 2 }],
        gain: -8,
        width: 0.8,
        tremolo: { rate: 6, depth: 0.5 },
      },
    ],
    { loop: 1, release: 0.08 },
  ),
  ui('type', -12, [tap(0, 0, 1300), spray(2500, 8000, [0.0005, 0.001, 0.012], { gain: -6 })], {
    variations: 5,
    scatter: 0.8,
    cooldown: 0.02,
    limit: 3,
  }),
  ui(
    'page',
    -5,
    [
      spray(
        900,
        7500,
        [
          [0, 0],
          [0.05, 0.5],
          [0.12, 1],
          [0.17, 0.3],
          [0.24, 0.6],
          [0.34, 0],
        ],
        { color: 'pink', tremolo: { rate: 55, depth: 0.5, shape: 'random' }, width: 0.7 },
      ),
      debris({ seconds: 0.3, density: 80, low: 2500, high: 8000, length: [0.002, 0.007], gain: -8, width: 0.9 }),
    ],
    { variations: 4, tuned: false },
  ),
  ui('toast', -3, [chime(7, 0, -2, 0.22, -0.2), chime(12, 0.085, -3, 0.28, 0.2), tap(0, -8)], { reverb: air }),
  ui(
    'equip',
    -1,
    [
      strike('plate', 640, { gain: -6, decay: 0.2, hardness: 0.6 }),
      thud(130, { gain: 0, hardness: 0.4 }),
      spray(700, 4200, [0.006, 0.03, 0.12], { gain: -7, color: 'pink' }),
      strike('blade', 1500, { at: 0.07, gain: -11, decay: 0.2, hardness: 0.7 }),
    ],
    { variations: 3, tuned: false },
  ),
  ui(
    'unlock',
    1,
    [
      strike('plate', 900, { gain: -4, decay: 0.12, hardness: 0.7 }),
      strike('plate', 620, { at: 0.09, gain: -2, decay: 0.2, hardness: 0.8 }),
      thud(120, { at: 0.09, gain: -2 }),
      harp(0, 0.16, -4),
      harp(7, 0.22, -4),
      harp(12, 0.28, -4),
      chime(19, 0.34, -8, 0.4),
      sparkle({ at: 0.2, seconds: 0.7, density: 40, gain: -13 }),
    ],
    { reverb: air },
  ),
  ui(
    'purchase',
    0,
    [
      ...[0, 0.035, 0.08, 0.14].map((at, i) =>
        strike('coin', 2300 + i * 310, { at, gain: -3 - i, decay: 0.4, hardness: 0.8, pan: i % 2 ? 0.3 : -0.3 }),
      ),
      harp(0, 0.05, -5),
      harp(7, 0.11, -5),
      thud(150, { gain: -5 }),
    ],
    { variations: 3 },
  ),
  ui(
    'craft',
    1,
    [
      strike('plate', 520, { gain: -2, decay: 0.5, hardness: 0.9 }),
      strike('wood', 300, { gain: -1, hardness: 0.7 }),
      thud(105, { gain: 0 }),
      harp(0, 0.14, -4),
      harp(5, 0.2, -4),
      harp(7, 0.26, -3),
      chime(12, 0.27, -8, 0.4),
      sparkle({ at: 0.15, seconds: 0.8, density: 40, gain: -12 }),
    ],
    { reverb: air },
  ),
  ui(
    'level-up',
    6,
    [
      ...[0, 7, 12, 14, 19, 24].map((n, i) => harp(n, i * 0.075, -3, { decay: 2, bright: 0.6, pan: -0.5 + i * 0.2, base: D.d3 })),
      ...choir(
        D.d4,
        [0, 7, 14],
        [
          [0, 0],
          [0.45, 0.6],
          [0.6, 1],
          [2.4, 0],
        ],
        { gain: -5 },
      ),
      strike('bell', D.d5, { at: 0.46, gain: -5, decay: 0.6, hardness: 0.6, width: 0.7 }),
      pad(
        D.d3,
        [0, 7, 12, 19],
        [
          [0, 0],
          [0.45, 1],
          [2.2, 0],
        ],
        {
          bright: [
            [0, 600],
            [0.5, 4800],
            [2.2, 500],
          ],
          gain: -9,
        },
      ),
      sub(65, 73, 0.9, { at: 0.44, gain: 2 }),
      sparkle({ at: 0.4, seconds: 1.8, density: 80, rise: true, gain: -12 }),
    ],
    { reverb: { decay: 3, size: 1.2, mix: 0.25, damp: 8500 } },
  ),
  ui(
    'quest-start',
    3,
    [
      { kind: 'pluck', freq: D.d3, chord: [0, 7, 12], strum: 0.03, decay: 2, bright: 0.45, gain: -1, width: 0.4 },
      harp(14, 0.24, -4, { decay: 1.8 }),
      harp(19, 0.42, -3, { decay: 2.2 }),
      pad(
        D.d3,
        [0, 7, 14],
        [
          [0, 0],
          [0.5, 1],
          [2, 0],
        ],
        { bright: 1500, gain: -10 },
      ),
      strike('skin', 73, { gain: 1, decay: 2.4, hardness: 0.25 }),
    ],
    { reverb: { decay: 2.6, mix: 0.24 } },
  ),
  ui(
    'quest-complete',
    5,
    [
      ...[0, 5, 7, 12].map((n, i) => harp(n, i * 0.12, -2, { decay: 2.2, bright: 0.55, pan: -0.3 + i * 0.2 })),
      { kind: 'pluck', freq: D.d3, chord: [0, 7, 12, 19], strum: 0.02, decay: 2.6, bright: 0.5, at: 0.5, gain: 0, width: 0.4 },
      strike('bell', D.d5, { at: 0.5, gain: -6, decay: 0.6, hardness: 0.5, width: 0.7 }),
      pad(
        D.d3,
        [0, 7, 12, 14],
        [
          [0, 0],
          [0.5, 1],
          [2.6, 0],
        ],
        {
          bright: [
            [0, 900],
            [0.6, 3200],
            [2.6, 500],
          ],
          gain: -8,
        },
      ),
      strike('skin', 73, { at: 0.5, gain: 2, decay: 2.4, hardness: 0.3 }),
    ],
    { reverb: { decay: 2.8, mix: 0.24 } },
  ),
  ui('quest-update', -1, [harp(7, 0, -2, { decay: 1.4 }), harp(12, 0.13, -3, { decay: 1.6 }), tap(0, -8)], { reverb: air }),
  ui(
    'title',
    4,
    [
      strike('skin', 52, { gain: 5, decay: 3, hardness: 0.3 }),
      pad(
        D.d2,
        [0, 7, 12, 19, 26],
        [
          [0, 0],
          [0.12, 1],
          [0.8, 0.7],
          [3.4, 0],
        ],
        {
          bright: [
            [0, 700],
            [0.2, 2800],
            [3, 260],
          ],
          gain: -2,
        },
      ),
      ...choir(
        D.d3,
        [0, 7, 12],
        [
          [0, 0],
          [0.5, 1],
          [3.2, 0],
        ],
        { vowel: 'o', gain: -5 },
      ),
      strike('bell', D.d4, { gain: -8, decay: 0.8, hardness: 0.4, width: 0.7 }),
    ],
    { reverb: { decay: 4, size: 1.4, mix: 0.28, damp: 5500 } },
  ),
  ui(
    'area',
    2,
    [
      pad(
        D.d3,
        [0, 7, 14, 19],
        [
          [0, 0],
          [0.7, 1],
          [3, 0],
        ],
        {
          bright: [
            [0, 500],
            [0.8, 2300],
            [3, 400],
          ],
          gain: -3,
        },
      ),
      harp(0, 0.1, -5, { decay: 2.4 }),
      harp(7, 0.4, -6, { decay: 2.4 }),
      harp(14, 0.7, -5, { decay: 2.6 }),
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.7, 1],
          [2.4, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 400],
              [0.8, 1300],
              [2.4, 500],
            ],
            q: 0.8,
          },
        ],
        gain: -13,
        width: 1,
      },
    ],
    { reverb: { decay: 3.6, size: 1.3, mix: 0.28 } },
  ),
  ui('save', -4, [harp(0, 0, -3), harp(12, 0.09, -5), spray(2000, 7000, [0.02, 0.05, 0.12], { gain: -14, width: 0.8 })], { reverb: air }),
  ui('countdown', -1, [strike('wood', 760, { gain: 0, hardness: 0.7, decay: 1.2 }), thud(120, { gain: -4 })]),
  ui(
    'denied',
    -3,
    [thud(120, { gain: 0 }), strike('plate', 420, { gain: -6, decay: 0.12 }), strike('plate', 390, { at: 0.07, gain: -7, decay: 0.1 })],
    { tuned: false },
  ),
]

const pickup = (name: string, level: number, layers: Layer[], o: Partial<SoundDef> = {}): SoundDef => ({
  name: `pickup/${name}`,
  loudness: 'ui',
  level,
  variations: 3,
  scatter: 0.4,
  stereo: true,
  tuned: true,
  layers,
  ...o,
})

const pickups: SoundDef[] = [
  pickup('item', -2, [
    spray(600, 4200, [0.006, 0.02, 0.09], { color: 'pink', gain: -4 }),
    harp(0, 0.03, -2, { decay: 0.7 }),
    harp(7, 0.09, -3, { decay: 0.8 }),
    thud(130, { gain: -5 }),
  ]),
  pickup(
    'coin',
    -2,
    [
      strike('coin', 2650, { gain: 0, decay: 0.7, hardness: 0.9, width: 0.3 }),
      strike('coin', 3550, { at: 0.055, gain: -2, decay: 0.9, hardness: 0.9, width: 0.3 }),
    ],
    { variations: 6, scatter: 0.8, tuned: false },
  ),
  pickup(
    'coins',
    0,
    Array.from({ length: 11 }, (_, i) =>
      strike('coin', 2100 + ((i * 977) % 1900), {
        at: i * 0.026 + (i % 3) * 0.013,
        gain: -1 - i * 0.5,
        decay: 0.6,
        hardness: 0.85,
        pan: ((i * 3) % 5) / 2.5 - 0.8,
      }),
    ),
    { variations: 4, tuned: false },
  ),
  pickup(
    'gem',
    -1,
    [
      chime(12, 0, -1, 0.5),
      chime(19, 0.05, -4, 0.5),
      sparkle({ seconds: 0.5, density: 60, low: 3000, high: 9500, gain: -9 }),
      strike('glass', 2349, { gain: -8, decay: 0.3 }),
    ],
    { reverb: air },
  ),
  pickup(
    'herb',
    -3,
    [
      debris({ seconds: 0.16, density: 260, low: 1500, high: 7000, length: [0.004, 0.02], gain: 0, q: 2.4 }),
      { kind: 'noise', color: 'pink', env: [0.001, 0.006, 0.04], filters: [{ type: 'band', freq: 800, q: 1 }], at: 0.05, gain: 0 },
      harp(7, 0.09, -7, { decay: 0.6 }),
    ],
    { variations: 5 },
  ),
  pickup(
    'ore',
    -1,
    [
      strike('stone', 980, { gain: 0, hardness: 0.9 }),
      strike('plate', 1400, { at: 0.02, gain: -6, decay: 0.3 }),
      debris({ seconds: 0.2, density: 70, low: 1500, high: 5000, gain: -6 }),
      thud(130, { gain: -3 }),
    ],
    { tuned: false },
  ),
  pickup(
    'wood',
    -2,
    [strike('wood', 430, { gain: 0, hardness: 0.6 }), strike('wood', 360, { at: 0.07, gain: -2, hardness: 0.6 }), thud(120, { gain: -3 })],
    { variations: 4, tuned: false },
  ),
  pickup('potion', -2, [
    strike('glass', 1500, { gain: -4, decay: 0.4, hardness: 0.7 }),
    {
      kind: 'grains',
      grain: 'chirp',
      density: [
        [0, 30],
        [0.1, 60],
        [0.35, 5],
      ],
      freq: [420, 1300],
      length: [0.02, 0.06],
      sweep: 6,
      at: 0.05,
      gain: -4,
    },
    harp(7, 0.08, -8),
  ]),
  pickup('scroll', -3, [
    spray(
      1000,
      7500,
      [
        [0, 0],
        [0.03, 1],
        [0.1, 0.4],
        [0.16, 0.8],
        [0.27, 0],
      ],
      { color: 'pink', tremolo: { rate: 50, depth: 0.5, shape: 'random' } },
    ),
    harp(0, 0.12, -8),
    harp(7, 0.18, -8),
  ]),
  pickup(
    'key',
    0,
    [
      strike('blade', 2900, { gain: -1, decay: 0.15, hardness: 0.9 }),
      strike('blade', 3700, { at: 0.06, gain: -3, decay: 0.18, hardness: 0.9 }),
      strike('blade', 3200, { at: 0.13, gain: -5, decay: 0.12, hardness: 0.9 }),
      harp(12, 0.1, -7),
      harp(19, 0.17, -7),
    ],
    { reverb: air },
  ),
  pickup(
    'weapon',
    1,
    [
      strike('blade', 980, { gain: -3, decay: 0.4, hardness: 0.8, width: 0.4 }),
      thud(140, { gain: 0, hardness: 0.4 }),
      spray(700, 4500, [0.004, 0.03, 0.12], { gain: -8 }),
      harp(0, 0.09, -6),
      harp(7, 0.15, -6),
    ],
    { reverb: air },
  ),
  pickup('food', -4, [
    thud(170, { gain: 0, hardness: 0.3 }),
    spray(500, 3600, [0.004, 0.02, 0.08], { color: 'pink', gain: -3 }),
    harp(4, 0.06, -9, { decay: 0.4 }),
  ]),
  pickup(
    'health',
    0,
    [
      harp(0, 0, -2),
      harp(7, 0.06, -2),
      harp(12, 0.12, -2),
      ...choir(
        D.d4,
        [0, 7],
        [
          [0, 0],
          [0.12, 1],
          [0.7, 0],
        ],
        { gain: -10 },
      ),
      sub(90, 73, 0.3, { gain: -2 }),
    ],
    { reverb: air },
  ),
  pickup(
    'mana',
    0,
    [
      {
        kind: 'tone',
        freq: [
          [0, D.d4],
          [0.18, D.d5],
        ],
        fm: {
          ratio: 2,
          index: [
            [0, 1.6],
            [0.4, 0],
          ],
        },
        env: [0.01, 0.06, 0.5],
        gain: -3,
        width: 0.6,
      },
      sparkle({ seconds: 0.6, density: 80, notes: notes.fifths, rise: true, gain: -6 }),
      chime(12, 0.12, -6, 0.3),
    ],
    { reverb: air },
  ),
  pickup(
    'rare',
    5,
    [
      ...[0, 7, 12, 19, 24].map((n, i) => harp(n, i * 0.09, -3, { decay: 1.8, bright: 0.6, pan: -0.4 + i * 0.2 })),
      strike('bell', D.d5, { at: 0.42, gain: -5, decay: 0.55, hardness: 0.6, width: 0.7 }),
      pad(
        D.d3,
        [0, 7, 14],
        [
          [0, 0],
          [0.4, 1],
          [2, 0],
        ],
        {
          bright: [
            [0, 800],
            [0.5, 4500],
            [2, 500],
          ],
          gain: -8,
        },
      ),
      sparkle({ at: 0.35, seconds: 1.6, density: 90, gain: -9 }),
      whoosh({ seconds: 0.5, low: 600, high: 4200, peak: 0.8, gain: -9, width: 1 }),
    ],
    { variations: 1, scatter: 0, reverb: { decay: 2.8, mix: 0.26, damp: 9000 } },
  ),
  pickup(
    'soul',
    0,
    [
      {
        kind: 'voice',
        freq: [
          [0, 330],
          [0.4, 520],
        ],
        vowel: [
          [0, 'u'],
          [0.4, 'i'],
        ],
        breath: 0.7,
        env: [0.05, 0.1, 0.5],
        gain: -2,
        width: 0.9,
      },
      sparkle({ seconds: 0.7, density: 60, rise: true, notes: notes.cold, gain: -6 }),
      whoosh({ seconds: 0.5, low: 500, high: 2600, end: 4500, peak: 0.6, gain: -7, width: 1 }),
    ],
    { reverb: { decay: 2, mix: 0.28 } },
  ),
]

/** Short pitched blips for typewriter text, for games that want the classic sound instead of babble. */
const blips: SoundDef[] = (
  [
    ['low', 0.5, 'wood'],
    ['mid', 1, 'wood'],
    ['high', 1.9, 'glass'],
    ['soft', 1.2, 'skin'],
    ['bell', 2.4, 'crystal'],
  ] as const
).map(([name, scale, material]) => ({
  name: `blip/${name}`,
  loudness: 'ui',
  bus: 'voice',
  level: -10,
  variations: 6,
  scatter: 1.4,
  limit: 3,
  cooldown: 0.03,
  layers: [
    strike(material, D.d4 * scale, { gain: 0, decay: material === 'crystal' ? 0.04 : 0.5, hardness: 0.45 }),
    { kind: 'tone', freq: D.d4 * scale, wave: 'triangle', env: [0.002, 0.012, 0.05], gain: -4 },
  ],
}))

export const uiSounds: SoundDef[] = [...menus, ...pickups, ...blips]
