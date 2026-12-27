import type { Layer, SoundDef } from '../synth/types.ts'
import { debris, notes, spray, strike, sub, thud } from './parts.ts'

/**
 * Weather, water, and places. The `amb/` beds loop under everything and are
 * mixed by `mixAmbience`. The rest are single events that the ambience places
 * around the listener.
 */

/** Wind that rises and falls on its own, on two time scales. */
const gusts = (freq: number, q: number, gain: number, rate = 0.45, o: Partial<Layer> = {}): Layer =>
  ({
    kind: 'noise',
    color: 'pink',
    env: 'hold',
    filters: [{ type: 'band', freq, q }],
    tremolo: { rate, depth: 0.7, shape: 'random' },
    gain,
    width: 0.8,
    ...o,
  }) as Layer

/** Below this, a bed only rumbles and takes room from music and hits, in Hz. */
const floorOf: Record<string, number> = {
  'wind-light': 150,
  'wind-strong': 62,
  river: 75,
  'rain-roof': 80,
  'rain-heavy': 90,
  blizzard: 65,
  waterfall: 60,
  sea: 45,
  hearth: 70,
  battle: 70,
  room: 60,
  cave: 48,
}

const bed = (name: string, level: number, loop: number, layers: Layer[], o: Partial<SoundDef> = {}): SoundDef => ({
  name: `amb/${name}`,
  loudness: 'normal',
  bus: 'ambience',
  level: level - 6,
  variations: 1,
  scatter: 0,
  stereo: true,
  loop,
  release: 1.5,
  limit: 2,
  layers,
  filters: floorOf[name] ? [{ type: 'high', freq: floorOf[name] }] : undefined,
  ...o,
})

/** One cricket: a chirp is a few quick scrapes of the wing, repeated a couple of times a second. */
const cricket = (freq: number, chirps: number, pulses: number, gain: number, pan: number, seconds = 8): Layer => {
  const env: [number, number][] = []
  const count = Math.round(chirps * seconds)
  for (let c = 0; c < count; c++)
    for (let p = 0; p < pulses; p++) {
      const t = 0.05 + ((c + 0.12 * Math.sin(c * 2.3)) * (seconds - 0.4)) / count + p * 0.034
      env.push([t, 0], [t + 0.007, 0.55 + 0.45 * (p / pulses)], [t + 0.024, 0])
    }
  return { kind: 'tone', freq, env, gain, pan, fm: { ratio: 2, index: 0.35 } }
}

const murmur = (count: number, seconds: number, gain: number): Layer[] =>
  Array.from({ length: count }, (_, i): Layer => {
    const vowels = ['a', 'uh', 'e', 'o', 'ae', 'i', 'u', 'mm'] as const
    const base = i % 2 === 0 ? 108 + i * 6 : 196 + i * 9
    return {
      kind: 'voice',
      env: 'hold',
      size: i % 2 === 0 ? 1.02 : 0.86,
      breath: 0.22,
      rasp: 0.12,
      drift: 2.2,
      freq: Array.from(
        { length: Math.ceil(seconds * 2.2) },
        (_, k) => [k / 2.2, base * (1 + 0.22 * Math.sin(k * 2.1 + i * 1.7) + 0.08 * Math.sin(k * 5.3 + i))] as const,
      ),
      vowel: Array.from(
        { length: Math.ceil(seconds * 5.5) },
        (_, k) => [k / 5.5 + ((i * 0.037) % 0.1), vowels[(k * 3 + i * 5 + ((k * k) % 7)) % 8]] as const,
      ),
      // Syllables, then breaths between sentences.
      tremolo: { rate: 4.6 + (i % 4) * 0.35, depth: 0.93, shape: 'random' },
      gain: gain - (i % 3) * 2.5,
      pan: ((i * 5) % 9) / 4 - 1,
    }
  })

const beds: SoundDef[] = [
  bed('wind-light', 0, 12, [
    gusts(420, 0.6, 0, 0.4),
    gusts(1300, 0.8, -11, 0.7),
    {
      kind: 'noise',
      color: 'brown',
      env: 'hold',
      filters: [{ type: 'low', freq: 150 }],
      gain: 0,
      width: 0.4,
      tremolo: { rate: 0.5, depth: 0.5, shape: 'random' },
    },
  ]),
  bed('wind-strong', 0, 12, [
    gusts(360, 0.6, 2, 0.9),
    gusts(860, 1, -3, 1.3),
    gusts(2300, 0.8, -12, 1.8),
    {
      kind: 'noise',
      color: 'brown',
      env: 'hold',
      filters: [{ type: 'low', freq: 120 }],
      gain: 5,
      width: 0.5,
      tremolo: { rate: 1.6, depth: 0.7, shape: 'random' },
    },
  ]),
  bed('wind-howl', -2, 14, [
    // Air whistling across gaps. Two slow voices that never quite agree.
    {
      kind: 'noise',
      env: 'hold',
      filters: [
        { type: 'band', freq: 510, q: 22 },
        { type: 'band', freq: 520, q: 5 },
      ],
      tremolo: { rate: 0.5, depth: 0.95, shape: 'random' },
      gain: 8,
      width: 0.9,
    },
    {
      kind: 'noise',
      env: 'hold',
      filters: [
        { type: 'band', freq: 705, q: 26 },
        { type: 'band', freq: 700, q: 5 },
      ],
      tremolo: { rate: 0.65, depth: 0.97, shape: 'random' },
      gain: 6,
      width: 0.9,
    },
    {
      kind: 'noise',
      env: 'hold',
      filters: [
        { type: 'band', freq: 338, q: 18 },
        { type: 'band', freq: 340, q: 4 },
      ],
      tremolo: { rate: 0.4, depth: 0.95, shape: 'random' },
      gain: 7,
      width: 0.9,
    },
    gusts(480, 0.6, -6, 1),
  ]),
  bed('wind-trees', 0, 12, [
    {
      kind: 'noise',
      env: 'hold',
      filters: [{ type: 'band', freq: 2900, q: 0.6 }],
      tremolo: { rate: 0.6, depth: 0.75, shape: 'random' },
      gain: 0,
      width: 0.9,
    },
    {
      kind: 'noise',
      color: 'pink',
      env: 'hold',
      filters: [{ type: 'band', freq: 900, q: 0.6 }],
      tremolo: { rate: 0.45, depth: 0.7, shape: 'random' },
      gain: 0,
      width: 0.8,
    },
    { kind: 'grains', grain: 'noise', density: 150, freq: [2000, 7500], length: [0.004, 0.02], q: 2, range: 28, gain: -3, width: 1 },
  ]),
  bed('wind-pines', 0, 12, [
    {
      kind: 'noise',
      env: 'hold',
      color: 'pink',
      filters: [{ type: 'band', freq: 1500, q: 0.8 }],
      tremolo: { rate: 0.4, depth: 0.78, shape: 'random' },
      gain: 0,
      width: 0.9,
    },
    {
      kind: 'noise',
      env: 'hold',
      color: 'pink',
      filters: [{ type: 'band', freq: 520, q: 0.7 }],
      tremolo: { rate: 0.3, depth: 0.7, shape: 'random' },
      gain: 0,
      width: 0.8,
    },
  ]),
  bed('grass', -4, 10, [
    {
      kind: 'noise',
      env: 'hold',
      filters: [{ type: 'band', freq: 4600, q: 0.7 }],
      tremolo: { rate: 0.8, depth: 0.85, shape: 'random' },
      gain: 0,
      width: 1,
    },
    { kind: 'grains', grain: 'noise', density: 60, freq: [3000, 9000], length: [0.004, 0.018], q: 2, gain: -2, width: 1 },
  ]),
  bed('rain-light', 0, 8, [
    {
      kind: 'noise',
      env: 'hold',
      filters: [
        { type: 'high', freq: 1800 },
        { type: 'low', freq: 8500 },
      ],
      gain: -6,
      width: 1,
    },
    { kind: 'grains', grain: 'noise', density: 210, freq: [1600, 8500], length: [0.002, 0.011], q: 3, range: 28, gain: 2, width: 1 },
    { kind: 'grains', grain: 'chirp', density: 9, freq: [900, 3200], length: [0.008, 0.03], sweep: 5, range: 20, gain: 0, width: 1 },
  ]),
  bed('rain-heavy', 0, 8, [
    {
      kind: 'noise',
      env: 'hold',
      color: 'pink',
      filters: [{ type: 'high', freq: 500 }],
      gain: 2,
      width: 1,
      tremolo: { rate: 0.8, depth: 0.25, shape: 'random' },
    },
    { kind: 'noise', env: 'hold', filters: [{ type: 'band', freq: 3800, q: 0.5 }], gain: -3, width: 1 },
    { kind: 'grains', grain: 'noise', density: 640, freq: [900, 7500], length: [0.003, 0.014], q: 2.4, range: 26, gain: 0, width: 1 },
    { kind: 'noise', color: 'brown', env: 'hold', filters: [{ type: 'low', freq: 210 }], gain: 0, width: 0.6 },
  ]),
  bed('rain-leaves', 0, 8, [
    { kind: 'grains', grain: 'noise', density: 330, freq: [900, 5200], length: [0.004, 0.022], q: 3.4, range: 30, gain: 2, width: 1 },
    { kind: 'noise', env: 'hold', filters: [{ type: 'band', freq: 2600, q: 0.6 }], gain: -9, width: 1 },
    { kind: 'grains', grain: 'ping', density: 12, freq: [420, 1500], length: [0.01, 0.03], range: 18, gain: -3, width: 1 },
  ]),
  bed('rain-roof', 0, 8, [
    { kind: 'grains', grain: 'noise', density: 260, freq: [240, 1600], length: [0.006, 0.03], q: 4, range: 26, gain: 2, width: 0.8 },
    { kind: 'noise', env: 'hold', color: 'pink', filters: [{ type: 'low', freq: 900 }], gain: -5, width: 0.8 },
    { kind: 'grains', grain: 'chirp', density: 5, freq: [600, 1800], length: [0.01, 0.04], sweep: 5, gain: -4, width: 1 },
  ]),
  bed('snow', -7, 12, [
    {
      kind: 'noise',
      env: 'hold',
      filters: [{ type: 'band', freq: 7000, q: 0.7 }],
      tremolo: { rate: 0.7, depth: 0.7, shape: 'random' },
      gain: -6,
      width: 1,
    },
    {
      kind: 'noise',
      color: 'pink',
      env: 'hold',
      filters: [{ type: 'band', freq: 330, q: 0.6 }],
      tremolo: { rate: 0.3, depth: 0.6, shape: 'random' },
      gain: 0,
      width: 0.8,
    },
    { kind: 'grains', grain: 'noise', density: 40, freq: [5000, 12000], length: [0.001, 0.004], range: 24, gain: -6, width: 1 },
  ]),
  bed('blizzard', 2, 12, [
    gusts(560, 0.7, 2, 1.5),
    gusts(1500, 0.8, -2, 2.1),
    {
      kind: 'noise',
      env: 'hold',
      filters: [{ type: 'high', freq: 4200 }],
      tremolo: { rate: 1.9, depth: 0.75, shape: 'random' },
      gain: -10,
      width: 1,
    },
    {
      kind: 'noise',
      env: 'hold',
      filters: [{ type: 'band', freq: 610, q: 16 }],
      tremolo: { rate: 0.7, depth: 0.95, shape: 'random' },
      gain: 6,
      width: 0.9,
    },
    {
      kind: 'noise',
      color: 'brown',
      env: 'hold',
      filters: [{ type: 'low', freq: 130 }],
      gain: 6,
      width: 0.5,
      tremolo: { rate: 1.8, depth: 0.7, shape: 'random' },
    },
  ]),
  bed('stream', 0, 9, [
    {
      kind: 'noise',
      env: 'hold',
      color: 'pink',
      filters: [{ type: 'band', freq: 1500, q: 0.6 }],
      tremolo: { rate: 6, depth: 0.35, shape: 'random' },
      gain: -5,
      width: 0.9,
    },
    { kind: 'grains', grain: 'chirp', density: 95, freq: [480, 2900], length: [0.012, 0.06], sweep: 5, range: 24, gain: 1, width: 1 },
    { kind: 'grains', grain: 'chirp', density: 14, freq: [260, 720], length: [0.03, 0.09], sweep: 5, range: 16, gain: 0, width: 0.8 },
  ]),
  bed('river', 0, 10, [
    {
      kind: 'noise',
      env: 'hold',
      color: 'pink',
      filters: [{ type: 'band', freq: 620, q: 0.5 }],
      tremolo: { rate: 3, depth: 0.3, shape: 'random' },
      gain: 2,
      width: 0.9,
    },
    {
      kind: 'noise',
      env: 'hold',
      filters: [{ type: 'band', freq: 2600, q: 0.6 }],
      tremolo: { rate: 5, depth: 0.35, shape: 'random' },
      gain: -9,
      width: 1,
    },
    { kind: 'grains', grain: 'chirp', density: 80, freq: [240, 1600], length: [0.02, 0.08], sweep: 5, range: 24, gain: -2, width: 1 },
    { kind: 'noise', color: 'brown', env: 'hold', filters: [{ type: 'low', freq: 190 }], gain: 2, width: 0.6 },
  ]),
  bed('waterfall', 2, 8, [
    { kind: 'noise', env: 'hold', color: 'pink', filters: [{ type: 'high', freq: 160 }], gain: 2, width: 1 },
    {
      kind: 'noise',
      env: 'hold',
      filters: [{ type: 'band', freq: 3300, q: 0.4 }],
      gain: -6,
      width: 1,
      tremolo: { rate: 7, depth: 0.25, shape: 'random' },
    },
    {
      kind: 'noise',
      color: 'brown',
      env: 'hold',
      filters: [{ type: 'low', freq: 170 }],
      gain: 8,
      width: 0.6,
      tremolo: { rate: 5, depth: 0.4, shape: 'random' },
    },
  ]),
  bed('sea', -1, 14, [
    {
      kind: 'noise',
      env: 'hold',
      color: 'pink',
      filters: [{ type: 'band', freq: 420, q: 0.5 }],
      tremolo: { rate: 0.22, depth: 0.65, shape: 'random' },
      gain: 2,
      width: 0.9,
    },
    {
      kind: 'noise',
      env: 'hold',
      filters: [{ type: 'band', freq: 2400, q: 0.6 }],
      tremolo: { rate: 0.28, depth: 0.85, shape: 'random' },
      gain: -10,
      width: 1,
    },
    {
      kind: 'noise',
      color: 'brown',
      env: 'hold',
      filters: [{ type: 'low', freq: 130 }],
      tremolo: { rate: 0.2, depth: 0.6, shape: 'random' },
      gain: 5,
      width: 0.6,
    },
  ]),
  bed('lake', -6, 10, [
    { kind: 'grains', grain: 'chirp', density: 12, freq: [260, 900], length: [0.03, 0.11], sweep: 4, range: 20, gain: 0, width: 1 },
    {
      kind: 'noise',
      color: 'pink',
      env: 'hold',
      filters: [{ type: 'band', freq: 560, q: 0.7 }],
      tremolo: { rate: 0.8, depth: 0.85, shape: 'random' },
      gain: -4,
      width: 1,
    },
  ]),
  bed(
    'crickets',
    -3,
    8,
    [
      cricket(4350, 2.1, 4, 0, -0.7),
      cricket(4480, 2.4, 3, -3, 0.6),
      cricket(4120, 1.6, 5, -5, 0.1),
      cricket(4630, 2.7, 3, -8, -0.3),
      {
        kind: 'noise',
        env: 'hold',
        filters: [{ type: 'band', freq: 4400, q: 9 }],
        tremolo: { rate: 31, depth: 0.85 },
        gain: -11,
        width: 1,
      },
    ],
    { filters: [{ type: 'high', freq: 1500 }] },
  ),
  bed('katydids', -3, 8, [
    { kind: 'noise', env: 'hold', filters: [{ type: 'band', freq: 6300, q: 5 }], tremolo: { rate: 3.1, depth: 1 }, gain: 0, width: 1 },
    { kind: 'noise', env: 'hold', filters: [{ type: 'band', freq: 5400, q: 6 }], tremolo: { rate: 2.6, depth: 1 }, gain: -1, width: 1 },
    { kind: 'noise', env: 'hold', filters: [{ type: 'band', freq: 7600, q: 7 }], tremolo: { rate: 44, depth: 0.8 }, gain: -6, width: 1 },
  ]),
  bed('cicadas', -2, 9, [
    { kind: 'noise', env: 'hold', filters: [{ type: 'band', freq: 5100, q: 8 }], tremolo: { rate: 86, depth: 0.7 }, gain: 0, width: 1 },
    {
      kind: 'noise',
      env: 'hold',
      filters: [{ type: 'band', freq: 6400, q: 10 }],
      tremolo: { rate: 0.4, depth: 0.9, shape: 'random' },
      gain: -2,
      width: 1,
    },
  ]),
  bed('frogs', -2, 9, [
    { kind: 'grains', grain: 'chirp', density: 13, freq: [2500, 2900], length: [0.05, 0.09], sweep: 3, range: 20, gain: 0, width: 1 },
    { kind: 'grains', grain: 'chirp', density: 2.4, freq: [420, 640], length: [0.08, 0.16], sweep: 3, range: 12, gain: 0, width: 1 },
  ]),
  bed('insects', -8, 7, [
    { kind: 'noise', env: 'hold', filters: [{ type: 'band', freq: 5600, q: 6 }], tremolo: { rate: 52, depth: 0.6 }, gain: 0, width: 1 },
    {
      kind: 'tone',
      wave: 'saw',
      freq: 212,
      env: 'hold',
      filters: [{ type: 'band', freq: 900, q: 1 }],
      tremolo: { rate: 0.4, depth: 0.98, shape: 'random' },
      gain: -11,
      pan: 0.5,
    },
  ]),
  bed('hearth', -4, 8, [
    {
      kind: 'noise',
      color: 'brown',
      env: 'hold',
      filters: [{ type: 'low', freq: 420 }],
      tremolo: { rate: 7, depth: 0.6, shape: 'random' },
      gain: 2,
      width: 0.5,
    },
    { kind: 'grains', grain: 'noise', density: 13, freq: [900, 5200], length: [0.002, 0.014], q: 4, range: 30, gain: 13, width: 0.8 },
    { kind: 'grains', grain: 'noise', density: 1.6, freq: [420, 1500], length: [0.012, 0.05], q: 3, range: 14, gain: 13, width: 0.8 },
    {
      kind: 'noise',
      color: 'pink',
      env: 'hold',
      filters: [{ type: 'band', freq: 1200, q: 0.6 }],
      tremolo: { rate: 11, depth: 0.7, shape: 'random' },
      gain: -9,
      width: 0.7,
    },
  ]),
  bed(
    'cave',
    -7,
    14,
    [
      {
        kind: 'noise',
        color: 'brown',
        env: 'hold',
        filters: [{ type: 'low', freq: 170 }],
        tremolo: { rate: 0.3, depth: 0.5, shape: 'random' },
        gain: 4,
        width: 0.6,
      },
      {
        kind: 'noise',
        env: 'hold',
        filters: [{ type: 'band', freq: 230, q: 14 }],
        tremolo: { rate: 0.25, depth: 0.9, shape: 'random' },
        gain: 6,
        width: 0.9,
      },
    ],
    { reverb: { decay: 4, size: 1.6, mix: 0.3, damp: 1800 } },
  ),
  bed('room', -12, 9, [{ kind: 'noise', color: 'brown', env: 'hold', filters: [{ type: 'low', freq: 260 }], gain: 0, width: 0.5 }]),
  bed('underwater', -2, 10, [
    {
      kind: 'noise',
      color: 'brown',
      env: 'hold',
      filters: [{ type: 'low', freq: 260 }],
      tremolo: { rate: 0.6, depth: 0.5, shape: 'random' },
      gain: 4,
      width: 0.7,
    },
    { kind: 'grains', grain: 'chirp', density: 6, freq: [180, 620], length: [0.04, 0.14], sweep: 6, range: 20, gain: -2, width: 1 },
  ]),
  bed('murmur', -3, 9, murmur(12, 13, 0), { filters: [{ type: 'low', freq: 2600 }], reverb: { decay: 0.7, mix: 0.12 } }),
  bed(
    'crowd',
    0,
    9,
    [
      ...murmur(20, 13, 0),
      {
        kind: 'noise',
        color: 'pink',
        env: 'hold',
        filters: [{ type: 'band', freq: 760, q: 0.6 }],
        tremolo: { rate: 1.4, depth: 0.4, shape: 'random' },
        gain: -8,
        width: 1,
      },
    ],
    { reverb: { decay: 1, mix: 0.16 } },
  ),
  bed(
    'battle',
    -2,
    11,
    [
      { kind: 'grains', grain: 'ping', density: 5, freq: [700, 2600], length: [0.04, 0.25], range: 18, gain: -1, width: 1 },
      ...murmur(9, 15, -2),
      {
        kind: 'noise',
        color: 'brown',
        env: 'hold',
        filters: [{ type: 'low', freq: 320 }],
        tremolo: { rate: 2.6, depth: 0.8, shape: 'random' },
        gain: 5,
        width: 0.8,
      },
    ],
    { filters: [{ type: 'low', freq: 2100 }], reverb: { decay: 1.8, mix: 0.3, damp: 2200 } },
  ),
  bed(
    'magic',
    -8,
    12,
    [
      {
        kind: 'tone',
        freq: 146.83,
        chord: [...notes.sus],
        env: 'hold',
        unison: 2,
        detune: 9,
        tremolo: { rate: 0.25, depth: 0.7 },
        gain: 0,
        width: 0.9,
      },
      {
        kind: 'grains',
        grain: 'ping',
        density: 3,
        freq: [1500, 6500],
        notes: notes.sus,
        length: [0.2, 1.1],
        range: 20,
        gain: -5,
        width: 1,
      },
    ],
    { tuned: true, reverb: { decay: 3.4, mix: 0.35 } },
  ),
  bed(
    'dread',
    -5,
    14,
    [
      {
        kind: 'tone',
        wave: 'saw',
        freq: 36.7,
        chord: [0, 1.02, 12.1],
        unison: 2,
        detune: 14,
        env: 'hold',
        filters: [{ type: 'low', freq: 260, q: 1.6 }],
        gain: 0,
        width: 0.8,
        tremolo: { rate: 0.22, depth: 0.5 },
      },
      {
        kind: 'noise',
        env: 'hold',
        filters: [{ type: 'band', freq: 415, q: 20 }],
        tremolo: { rate: 0.4, depth: 0.95, shape: 'random' },
        gain: 5,
        width: 1,
      },
    ],
    { tuned: true, reverb: { decay: 3.5, mix: 0.3, damp: 1600 } },
  ),
]

const events: SoundDef[] = [
  {
    name: 'wave/crash',
    loudness: 'loud',
    bus: 'ambience',
    level: -8,
    variations: 4,
    stereo: true,
    limit: 4,
    about: 'One wave: a rising hiss, the break, then foam running up the sand.',
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [1, 0.22],
          [1.5, 1],
          [1.9, 0.6],
          [3.4, 0.22],
          [5.4, 0],
        ],
        filters: [
          {
            type: 'low',
            freq: [
              [0, 420],
              [1.5, 4600],
              [2.4, 2600],
              [5.2, 1500],
            ],
          },
        ],
        gain: 3,
        width: 0.9,
      },
      {
        kind: 'noise',
        color: 'brown',
        env: [
          [0, 0],
          [1.2, 0.5],
          [1.55, 1],
          [2.6, 0],
        ],
        filters: [{ type: 'low', freq: 230 }],
        gain: 9,
        width: 0.6,
      },
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 1],
          [1.4, 60],
          [2, 420],
          [4, 260],
          [5.6, 10],
        ],
        freq: [2200, 9000],
        length: [0.002, 0.01],
        q: 2,
        gain: -4,
        width: 1,
      },
    ],
  },
  {
    name: 'wave/lap',
    loudness: 'soft',
    bus: 'ambience',
    level: 0,
    variations: 5,
    stereo: true,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.35, 1],
          [0.8, 0.35],
          [1.5, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 420],
              [0.4, 1100],
              [1.5, 600],
            ],
            q: 0.7,
          },
        ],
        width: 0.8,
      },
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 5],
          [0.4, 40],
          [1.4, 4],
        ],
        freq: [300, 1300],
        length: [0.02, 0.07],
        sweep: 5,
        gain: -5,
        width: 1,
      },
    ],
  },
  {
    name: 'drip/cave',
    loudness: 'soft',
    bus: 'ambience',
    level: 3,
    variations: 6,
    stereo: true,
    scatter: 2,
    reverb: { decay: 3, size: 1.5, mix: 0.5, damp: 5000 },
    layers: [
      {
        kind: 'tone',
        freq: [
          [0, 900],
          [0.02, 1150],
          [0.07, 1650],
        ],
        env: [0.001, 0.012, 0.09],
        vary: { pitch: 4 },
      },
      strike('glass', 1900, { gain: -14, decay: 0.12 }),
    ],
  },
  {
    name: 'branch/creak',
    loudness: 'soft',
    bus: 'ambience',
    level: 1,
    variations: 5,
    stereo: true,
    reverb: { decay: 1.4, mix: 0.2 },
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.3, 0.7],
          [0.9, 1],
          [1.3, 0],
        ],
        through: { material: 'wood', freq: 210, decay: 2 },
        tremolo: {
          rate: [
            [0, 12],
            [0.9, 27],
            [1.3, 15],
          ],
          depth: 0.97,
        },
        vary: { pitch: 3 },
      },
    ],
  },
  {
    name: 'branch/snap',
    loudness: 'normal',
    bus: 'effects',
    level: -4,
    variations: 6,
    stereo: true,
    reverb: { decay: 1.3, mix: 0.12 },
    layers: [
      strike('wood', 620, { hardness: 1, decay: 1.2 }),
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 500],
          [0.03, 160],
          [0.12, 10],
        ],
        freq: [1200, 6000],
        length: [0.002, 0.007],
        q: 5,
        gain: -2,
      },
    ],
  },
  {
    name: 'gust/pass',
    loudness: 'normal',
    bus: 'ambience',
    level: -5,
    variations: 4,
    stereo: true,
    layers: [
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [1.2, 1],
          [2, 0.5],
          [3.6, 0],
        ],
        filters: [
          {
            type: 'band',
            freq: [
              [0, 260],
              [1.3, 900],
              [3.6, 280],
            ],
            q: 0.7,
          },
        ],
        width: 0.9,
      },
      {
        kind: 'noise',
        env: [
          [0, 0],
          [1.3, 1],
          [3.4, 0],
        ],
        filters: [{ type: 'band', freq: 3200, q: 0.7 }],
        gain: -13,
        width: 1,
      },
    ],
  },
  {
    name: 'dog/far',
    carry: 'loud',
    loudness: 'soft',
    bus: 'ambience',
    level: 2,
    variations: 4,
    stereo: true,
    reverb: { decay: 1.8, size: 1.4, mix: 0.4, damp: 1800 },
    filters: [{ type: 'low', freq: 1500 }],
    layers: [0, 0.34, 0.95].map(
      (at, i): Layer => ({
        kind: 'voice',
        at,
        freq: [
          [0, 260],
          [0.03, 420],
          [0.14, 220],
        ],
        env: [0.006, 0.04, 0.1],
        vowel: [
          [0, 'u'],
          [0.03, 'a'],
        ],
        rasp: 0.5,
        size: 0.9,
        gain: -i,
        vary: { at: 0.05, pitch: 1 },
      }),
    ),
  },
  {
    name: 'fire/pop',
    loudness: 'soft',
    bus: 'ambience',
    level: 1,
    variations: 6,
    layers: [
      { kind: 'noise', env: [0.0005, 0.002, 0.018], filters: [{ type: 'band', freq: 1900, q: 1.4 }], vary: { pitch: 6 } },
      debris({ at: 0.02, seconds: 0.25, density: 50, low: 1800, high: 6500, length: [0.002, 0.008], q: 5, gain: -6 }),
    ],
  },
  {
    name: 'rockfall/small',
    loudness: 'normal',
    bus: 'ambience',
    level: -4,
    variations: 4,
    stereo: true,
    reverb: { decay: 2, size: 1.4, mix: 0.2 },
    layers: [
      ...Array.from(
        { length: 9 },
        (_, i): Layer =>
          strike('stone', 520 + ((i * 197) % 800), {
            at: 0.05 + i * 0.12 - i * i * 0.003,
            gain: -i * 0.8,
            hardness: 0.9,
            pan: (i % 5) / 2.5 - 0.8,
          }),
      ),
      debris({ seconds: 1.3, density: 90, low: 1000, high: 5000, gain: -3, width: 1 }),
    ],
  },
  {
    name: 'quake/rumble',
    loudness: 'huge',
    bus: 'effects',
    level: -7,
    variations: 1,
    stereo: true,
    loop: 6,
    release: 1.2,
    layers: [
      {
        kind: 'noise',
        color: 'brown',
        env: 'hold',
        filters: [{ type: 'low', freq: 120 }],
        tremolo: { rate: 6, depth: 0.7, shape: 'random' },
        gain: 12,
        width: 0.6,
      },
      { kind: 'grains', grain: 'noise', density: 60, freq: [400, 3000], length: [0.005, 0.04], q: 4, gain: -2, width: 1 },
      {
        kind: 'noise',
        env: 'hold',
        through: { material: 'stone', freq: 120, decay: 2 },
        tremolo: { rate: 9, depth: 0.9, shape: 'random' },
        gain: 0,
        width: 0.8,
      },
    ],
  },
  {
    name: 'crowd/cheer',
    loudness: 'loud',
    bus: 'ambience',
    level: -5,
    variations: 2,
    stereo: true,
    reverb: { decay: 1.4, mix: 0.18 },
    layers: [
      ...Array.from({ length: 14 }, (_, i): Layer => {
        const base = i % 2 ? 320 + i * 11 : 185 + i * 7
        return {
          kind: 'voice',
          at: (i * 0.041) % 0.3,
          freq: [
            [0, base * 0.8],
            [0.3, base * 1.25],
            [1.4, base * 1.15],
            [2.6, base * 0.8],
          ],
          vowel: [
            [0, 'e'],
            [0.3, 'a'],
            [2, 'a'],
            [2.6, 'o'],
          ],
          env: [
            [0, 0],
            [0.25, 0.9],
            [1.5, 1],
            [2.8, 0],
          ],
          rasp: 0.35,
          breath: 0.25,
          drift: 1.4,
          size: i % 2 ? 0.86 : 1,
          pan: ((i * 5) % 9) / 4 - 1,
        }
      }),
      {
        kind: 'noise',
        color: 'pink',
        env: [
          [0, 0],
          [0.4, 1],
          [1.8, 0.8],
          [3, 0],
        ],
        filters: [{ type: 'band', freq: 1300, q: 0.5 }],
        gain: -3,
        width: 1,
      },
    ],
  },
  {
    name: 'crowd/gasp',
    loudness: 'normal',
    bus: 'ambience',
    level: 0,
    variations: 2,
    stereo: true,
    reverb: { decay: 1.2, mix: 0.16 },
    layers: Array.from(
      { length: 10 },
      (_, i): Layer => ({
        kind: 'voice',
        at: (i * 0.031) % 0.14,
        freq: [
          [0, i % 2 ? 300 : 170],
          [0.35, i % 2 ? 420 : 240],
        ],
        vowel: [
          [0, 'uh'],
          [0.3, 'a'],
        ],
        env: [
          [0, 0],
          [0.16, 1],
          [0.5, 0],
        ],
        breath: 0.8,
        size: i % 2 ? 0.86 : 1,
        pan: ((i * 5) % 9) / 4 - 1,
      }),
    ),
  },
  {
    name: 'splash/small',
    loudness: 'soft',
    bus: 'ambience',
    level: 2,
    variations: 5,
    layers: [
      sub(300, 160, 0.06, { gain: -4 }),
      spray(900, 6000, [0.004, 0.02, 0.16], { color: 'pink', gain: -2 }),
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 60],
          [0.05, 90],
          [0.35, 8],
        ],
        freq: [450, 1900],
        length: [0.012, 0.05],
        sweep: 6,
        gain: -2,
      },
      thud(140, { gain: -8 }),
    ],
  },
]

export const natureSounds: SoundDef[] = [...beds, ...events]
