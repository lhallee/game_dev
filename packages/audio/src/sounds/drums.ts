import type { Layer, SoundDef } from '../synth/types.ts'
import { debris, snap, spray, strike, sub } from './parts.ts'

/**
 * Drums and other percussion for music. Each is balanced to the same
 * loudness, so a score only has to say how hard to hit.
 */
const drum = (name: string, layers: Layer[], o: Partial<SoundDef> = {}): SoundDef => ({
  name: `drum/${name}`,
  loudness: 'normal',
  bus: 'music',
  variations: 4,
  scatter: 0.12,
  cooldown: 0,
  limit: 10,
  priority: 7,
  layers,
  ...o,
})

/** A stretched skin: the blow, the ring of the skin, and the air inside. */
const skin = (freq: number, o: { decay?: number; hard?: number; bend?: number; weight?: number; tip?: number; top?: number }): Layer[] => [
  strike('skin', freq, { decay: o.decay ?? 1.6, hardness: o.hard ?? 0.5, bend: o.bend ?? 1.5, vary: { pitch: 0.25, gain: 0.8 } }),
  sub(freq * 1.35, freq * 0.96, 0.28 * (o.decay ?? 1.6), { gain: o.weight ?? -4, vary: { pitch: 0.2, gain: 0.8 } }),
  snap({ low: o.top ?? 1800, seconds: 0.012, gain: o.tip ?? -18 }),
]

export const drumSounds: SoundDef[] = [
  // Great drums
  drum('taiko', skin(68, { decay: 2.6, hard: 0.46, bend: 3, weight: -1, tip: -13, top: 1400 }), {
    reverb: { decay: 1.1, size: 1.2, damp: 2600, mix: 0.16 },
    about: 'A barrel drum struck with thick sticks.',
  }),
  drum('odaiko', skin(41, { decay: 3.6, hard: 0.34, bend: 4, weight: 1, tip: -17, top: 900 }), {
    level: 2,
    reverb: { decay: 1.8, size: 1.6, damp: 2000, mix: 0.2 },
    about: 'The largest drum. Felt more than heard.',
  }),
  drum(
    'taiko-rim',
    [
      strike('wood', 640, { hardness: 0.8, decay: 1.5 }),
      strike('skin', 150, { gain: -14, decay: 0.8 }),
      snap({ gain: -12, low: 2500, seconds: 0.008 }),
    ],
    { level: -4 },
  ),
  drum('tom', skin(105, { decay: 1.7, hard: 0.55, bend: 2, weight: -4, tip: -14 }), { level: -1 }),
  // Frame drums and goblet drums
  drum('doum', skin(82, { decay: 1.7, hard: 0.36, bend: 1.6, weight: -1, tip: -24, top: 1200 }), {
    about: 'The open low stroke in the middle of a goblet drum.',
  }),
  drum(
    'tek',
    [
      strike('skin', 390, { hardness: 0.88, decay: 0.8 }),
      strike('plate', 1150, { hardness: 0.8, decay: 0.14, gain: -9 }),
      snap({ low: 3200, seconds: 0.02, gain: -7 }),
    ],
    { level: -4, about: 'The bright stroke at the rim.' },
  ),
  drum('ka', [strike('skin', 360, { hardness: 0.7, decay: 0.55 }), snap({ low: 2600, seconds: 0.018, gain: -9 })], {
    level: -8,
    about: 'The same stroke with the weaker hand.',
  }),
  drum('slap', [strike('skin', 300, { hardness: 0.8, decay: 0.4 }), spray(900, 6500, [0.0006, 0.004, 0.07], { gain: -3 })], { level: -4 }),
  drum(
    'frame',
    [...skin(92, { decay: 1.9, hard: 0.4, bend: 1.2, weight: -5, tip: -22 }), spray(2600, 7000, [0.002, 0.01, 0.16], { gain: -26 })],
    { about: 'A wide, shallow drum with a soft hand.' },
  ),
  drum('frame-tip', [strike('skin', 250, { hardness: 0.62, decay: 0.8 }), snap({ low: 2200, gain: -14 })], { level: -7 }),
  // Hand drums
  drum('hand-low', skin(74, { decay: 1.4, hard: 0.28, bend: 1.4, weight: 0, tip: -26, top: 900 }), {}),
  drum(
    'hand-open',
    [
      strike('skin', 212, { hardness: 0.5, decay: 1.5, bend: 0.6 }),
      strike('hollow', 212, { gain: -10, hardness: 0.4, decay: 1.4 }),
      snap({ gain: -20 }),
    ],
    { level: -2 },
  ),
  drum(
    'hand-high',
    [
      strike('skin', 318, { hardness: 0.52, decay: 1.3, bend: 0.5 }),
      strike('hollow', 318, { gain: -10, hardness: 0.4 }),
      snap({ gain: -20 }),
    ],
    { level: -3 },
  ),
  drum('hand-slap', [strike('skin', 430, { hardness: 0.85, decay: 0.7 }), spray(1200, 8000, [0.0005, 0.003, 0.055], { gain: -2 })], {
    level: -4,
  }),
  // March and stage
  drum(
    'snare',
    [
      strike('skin', 186, { hardness: 0.7, decay: 0.7, bend: 1 }),
      spray(1500, 9000, [0.0008, 0.012, 0.19], { gain: 0, color: 'white' }),
      snap({ gain: -8 }),
    ],
    { level: -4 },
  ),
  drum(
    'roll',
    [
      {
        kind: 'noise',
        env: [
          [0, 0.12],
          [0.9, 0.5],
          [1.5, 1],
          [1.62, 0],
        ],
        filters: [
          { type: 'high', freq: 900 },
          { type: 'low', freq: 7000 },
        ],
        tremolo: { rate: 27, depth: 0.75 },
      },
      {
        kind: 'noise',
        color: 'brown',
        env: [
          [0, 0.1],
          [1.5, 1],
          [1.6, 0],
        ],
        gain: 6,
        filters: [{ type: 'band', freq: 170, q: 1.4 }],
        tremolo: { rate: 27, depth: 0.6 },
      },
    ],
    { level: -5, variations: 2, about: 'A field drum swelling for a bar.' },
  ),
  drum(
    'kick',
    [sub(110, 46, 0.24, { gain: 2 }), strike('skin', 58, { hardness: 0.3, decay: 1, bend: 4, gain: -5 }), snap({ low: 900, gain: -20 })],
    { level: -1, about: 'Soft and low, for quiet music.' },
  ),
  drum(
    'brush',
    [
      spray(
        1800,
        7500,
        [
          [0, 0],
          [0.03, 0.7],
          [0.07, 1],
          [0.2, 0.12],
          [0.28, 0],
        ],
        { color: 'pink' },
      ),
    ],
    { level: -10 },
  ),
  drum(
    'heart',
    [sub(74, 44, 0.2, { gain: 0 }), sub(66, 40, 0.24, { at: 0.24, gain: -5 }), strike('flesh', 60, { hardness: 0.1, gain: -6 })],
    { level: -1 },
  ),
  // Shaken and struck
  drum(
    'shaker',
    [
      spray(
        4200,
        11000,
        [
          [0, 0],
          [0.018, 0.55],
          [0.04, 0.2],
          [0.062, 1],
          [0.12, 0],
        ],
        { color: 'white' },
      ),
    ],
    { level: -10, variations: 6 },
  ),
  drum(
    'tambourine',
    [
      debris({ seconds: 0.26, density: 190, low: 4800, high: 11000, grain: 'ping', length: [0.05, 0.22], range: 16 }),
      spray(4000, 11000, [0.001, 0.008, 0.09], { gain: -7 }),
    ],
    { level: -8 },
  ),
  drum(
    'clap',
    [0, 0.011, 0.021].map(
      (at, i): Layer => ({
        kind: 'noise',
        at,
        env: [0.0005, 0.003, i === 2 ? 0.15 : 0.014],
        filters: [{ type: 'band', freq: 1250, q: 0.9 }],
        vary: { at: 0.003 },
      }),
    ),
    { level: -6 },
  ),
  drum('clave', [strike('wood', 1850, { hardness: 0.85, decay: 1.8, vary: { pitch: 0.1 } })], { level: -8 }),
  drum('block', [strike('hollow', 820, { hardness: 0.7, decay: 1.6, vary: { pitch: 0.2 } })], { level: -7 }),
  // Iron
  drum(
    'bell-high',
    [
      strike('plate', 930, { hardness: 0.8, decay: 0.75, vary: { pitch: 0.05 } }),
      strike('blade', 930, { hardness: 0.7, decay: 0.18, gain: -8, vary: { pitch: 0.05 } }),
    ],
    { level: -9, about: 'The small mouth of a double iron bell.' },
  ),
  drum(
    'bell-low',
    [
      strike('plate', 640, { hardness: 0.75, decay: 0.8, vary: { pitch: 0.05 } }),
      strike('blade', 640, { hardness: 0.6, decay: 0.2, gain: -8, vary: { pitch: 0.05 } }),
    ],
    { level: -9 },
  ),
  drum(
    'anvil',
    [
      strike('blade', 1180, { hardness: 0.95, decay: 0.75 }),
      strike('plate', 520, { gain: -6, hardness: 0.8, decay: 0.7 }),
      snap({ low: 4000, gain: -8 }),
    ],
    { level: -5 },
  ),
  drum(
    'crash',
    [
      spray(2600, 13000, [0.001, 0.05, 1.9], { width: 0.8 }),
      strike('plate', 410, { decay: 3.2, hardness: 0.8, gain: -7 }),
      spray(600, 3000, [0.001, 0.02, 0.5], { gain: -8 }),
    ],
    { level: -5, stereo: true, variations: 2 },
  ),
  drum(
    'swell',
    [
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.7, 0.16],
          [1.3, 0.5],
          [1.7, 1],
          [1.8, 0.4],
          [2.6, 0],
        ],
        filters: [
          {
            type: 'high',
            freq: [
              [0, 5200],
              [1.7, 2200],
              [2.6, 4000],
            ],
          },
        ],
        width: 0.9,
      },
    ],
    { level: -7, stereo: true, variations: 2, about: 'A cymbal rolled with soft mallets, arriving after 1.7 seconds.' },
  ),
  drum(
    'gong',
    [
      strike('bell', 92, { hardness: 0.3, decay: 1.1 }),
      strike('plate', 138, { hardness: 0.35, decay: 5, gain: -4 }),
      sub(96, 90, 2.4, { gain: -6 }),
      spray(900, 4200, [0.12, 0.2, 2], { gain: -20 }),
    ],
    { level: -1, variations: 2 },
  ),
]
