import type { Layer, Loudness, SoundDef } from '../synth/types.ts'
import { debris, snap, spray, strike, thud } from './parts.ts'

/**
 * Footsteps. Each surface describes one contact between a foot and the ground
 * at a given force. Gaits, landings, and slides are built from that, so adding
 * a surface adds all of them.
 */
type Contact = (at: number, gain: number, force: number) => Layer[]

export interface StepSurface {
  contact: Contact
  /** A steady second of sliding across it. */
  slide: Layer[]
  /** Decibels compared with an average surface. */
  level?: number
}

const grain = 0.012

/** The weight of the body, kept under the texture so the surface is what you hear. */
const weight = (freq: number, o: Parameters<typeof thud>[1] & { gain: number }) => thud(freq, { ...o, gain: o.gain - 5 })

export const stepSurfaces: Record<string, StepSurface> = {
  grass: {
    contact: (at, gain, f) => [
      weight(72 + 20 * f, { at, gain: gain - 3 + 5 * f, decay: 1.1 }),
      spray(
        1500,
        7500,
        [
          [0, 0],
          [0.018, 0.5],
          [0.05, 1],
          [0.085, 0.45],
          [0.17, 0],
        ],
        { at, gain: gain - 15, color: 'pink', vary: { pitch: 3, gain: 2 } },
      ),
      debris({ at, gain: gain - 13, seconds: 0.16, density: 260, low: 2500, high: 9000, length: [0.004, 0.014], q: 1.5 }),
    ],
    slide: [
      spray(900, 6500, 'hold', { color: 'pink', tremolo: { rate: 11, depth: 0.5, shape: 'random' } }),
      { kind: 'grains', grain: 'noise', density: 180, freq: [2500, 9000], length: [0.005, 0.02], q: 1.5, gain: 2 },
      { kind: 'noise', color: 'brown', env: 'hold', filters: [{ type: 'low', freq: 180 }], gain: 2 },
    ],
  },
  leaves: {
    level: 1.5,
    contact: (at, gain, f) => [
      weight(78 + 18 * f, { at, gain: gain - 5 + 5 * f }),
      debris({ at, gain, seconds: 0.2, density: 320, low: 1400, high: 7500, length: [0.004, 0.022], q: 2.2, range: 30 }),
      spray(
        1800,
        6500,
        [
          [0, 0],
          [0.02, 1],
          [0.07, 0.35],
          [0.18, 0],
        ],
        { at, gain: gain - 13 },
      ),
    ],
    slide: [
      { kind: 'grains', grain: 'noise', density: 320, freq: [1300, 7500], length: [0.005, 0.03], q: 2.4 },
      spray(1200, 6000, 'hold', { gain: -14, tremolo: { rate: 9, depth: 0.6, shape: 'random' } }),
      { kind: 'noise', color: 'brown', env: 'hold', filters: [{ type: 'low', freq: 200 }], gain: -4 },
    ],
  },
  moss: {
    level: -4,
    contact: (at, gain, f) => [
      weight(64 + 14 * f, { at, gain: gain + 2, decay: 1.5, hardness: 0.1 }),
      spray(
        500,
        3200,
        [
          [0, 0],
          [0.03, 1],
          [0.08, 0.3],
          [0.16, 0],
        ],
        { at, gain: gain - 19, color: 'pink' },
      ),
    ],
    slide: [
      spray(300, 2600, 'hold', { color: 'pink', tremolo: { rate: 8, depth: 0.5, shape: 'random' } }),
      { kind: 'noise', color: 'brown', env: 'hold', filters: [{ type: 'low', freq: 160 }], gain: 5 },
    ],
  },
  dirt: {
    contact: (at, gain, f) => [
      weight(84 + 24 * f, { at, gain: gain + 1, decay: 1.1, hardness: 0.35 }),
      spray(260, 2600, [0.004, 0.012, 0.09], { at, gain: gain - 9, color: 'pink' }),
      debris({ at: at + 0.01, gain: gain - 12, seconds: 0.13, density: 130, low: 1300, high: 5500, length: [0.003, grain], q: 3 }),
    ],
    slide: [
      spray(220, 3000, 'hold', { color: 'pink', tremolo: { rate: 13, depth: 0.55, shape: 'random' } }),
      { kind: 'grains', grain: 'noise', density: 140, freq: [1200, 6000], length: [0.004, 0.016], q: 3, gain: -2 },
      { kind: 'noise', color: 'brown', env: 'hold', filters: [{ type: 'low', freq: 220 }], gain: 2 },
    ],
  },
  mud: {
    contact: (at, gain, f) => [
      weight(66 + 16 * f, { at, gain: gain + 1, decay: 1.6, hardness: 0.1 }),
      spray(
        160,
        [
          [0, 2600],
          [0.05, 900],
          [0.16, 420],
        ],
        [0.006, 0.02, 0.15],
        { at, gain: gain - 5, color: 'pink' },
      ),
      // The foot pulls free with a string of small wet pops.
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 60],
          [0.05, 90],
          [0.2, 20],
        ],
        freq: [240, 1100],
        length: [0.012, 0.05],
        sweep: 9,
        range: 18,
        at: at + 0.03,
        gain: gain - 9,
      },
      {
        kind: 'tone',
        freq: [
          [0, 170],
          [0.09, 420],
          [0.13, 700],
        ],
        env: [
          [0, 0],
          [0.06, 0.5],
          [0.11, 1],
          [0.15, 0],
        ],
        at: at + 0.09,
        gain: gain - 17,
        vary: { pitch: 4, gain: 4 },
      },
    ],
    slide: [
      spray(140, 1500, 'hold', { color: 'pink', tremolo: { rate: 10, depth: 0.6, shape: 'random' } }),
      { kind: 'grains', grain: 'chirp', density: 45, freq: [220, 1200], length: [0.012, 0.05], sweep: 8, gain: -6 },
    ],
  },
  sand: {
    level: -1.5,
    contact: (at, gain, f) => [
      weight(70 + 18 * f, { at, gain: gain - 4, hardness: 0.1 }),
      spray(
        700,
        [
          [0, 5200],
          [0.16, 2400],
        ],
        [
          [0, 0],
          [0.022, 0.8],
          [0.055, 1],
          [0.11, 0.3],
          [0.2, 0],
        ],
        { at, gain: gain - 6 },
      ),
      debris({ at, gain: gain - 15, seconds: 0.17, density: 500, low: 2500, high: 8000, length: [0.002, 0.006], q: 1.5 }),
    ],
    slide: [
      spray(600, 5200, 'hold', { tremolo: { rate: 7, depth: 0.45, shape: 'random' } }),
      { kind: 'grains', grain: 'noise', density: 500, freq: [2500, 9000], length: [0.002, 0.007], q: 1.5, gain: -4 },
    ],
  },
  gravel: {
    level: 3,
    contact: (at, gain, f) => [
      weight(88 + 20 * f, { at, gain: gain - 5 }),
      debris({ at, gain, seconds: 0.17, density: 260 + 120 * f, low: 1100, high: 5200, length: [0.004, 0.02], q: 5, range: 28 }),
      debris({ at, gain: gain - 3, seconds: 0.2, density: 90, low: 1500, high: 4200, length: [0.01, 0.03], grain: 'ping', range: 24 }),
      spray(900, 5000, [0.006, 0.02, 0.1], { at, gain: gain - 17 }),
    ],
    slide: [
      { kind: 'grains', grain: 'noise', density: 340, freq: [900, 5200], length: [0.004, 0.02], q: 5 },
      { kind: 'grains', grain: 'ping', density: 120, freq: [1400, 4500], length: [0.008, 0.03], gain: -4 },
      { kind: 'noise', color: 'brown', env: 'hold', filters: [{ type: 'low', freq: 260 }], gain: -4 },
    ],
  },
  stone: {
    level: 1.5,
    contact: (at, gain, f) => [
      // A hard heel, the leather sole, and a trace of grit.
      strike('stone', 880, { at, gain: gain - 9 + 4 * f, hardness: 0.45 + 0.3 * f, decay: 0.8 }),
      strike('wood', 310, { at, gain: gain - 3, hardness: 0.4, decay: 0.55 }),
      weight(110, { at, gain: gain - 4, decay: 0.8, hardness: 0.5 }),
      spray(1800, 6500, [0.004, 0.01, 0.06], { at: at + 0.012, gain: gain - 21 }),
    ],
    slide: [
      spray(700, 5200, 'hold', { tremolo: { rate: 17, depth: 0.5, shape: 'random' } }),
      { kind: 'noise', env: 'hold', through: { material: 'stone', freq: 700 }, gain: -8 },
      { kind: 'grains', grain: 'noise', density: 90, freq: [1500, 6000], length: [0.004, 0.014], q: 4, gain: -3 },
    ],
  },
  snow: {
    level: 1,
    contact: (at, gain, f) => [
      weight(66 + 12 * f, { at, gain: gain - 7, hardness: 0.05 }),
      // Packing snow is thousands of ice bonds breaking in two waves, under the heel and then the toe.
      {
        kind: 'grains',
        grain: 'noise',
        density: [
          [0, 200],
          [0.03, 900],
          [0.09, 620],
          [0.13, 950],
          [0.24, 60],
        ],
        freq: [700, 3600],
        length: [0.004, 0.013],
        q: 2.6,
        range: 20,
        at,
        gain,
        vary: { pitch: 2 },
      },
      {
        kind: 'noise',
        env: [
          [0, 0],
          [0.025, 0.8],
          [0.08, 0.5],
          [0.12, 1],
          [0.24, 0],
        ],
        filters: [{ type: 'band', freq: 2100, q: 1.2 }],
        tremolo: { rate: 150, depth: 0.85 },
        at,
        gain: gain - 10,
        vary: { pitch: 2, gain: 2 },
      },
      spray(
        4200,
        11000,
        [
          [0, 0],
          [0.04, 0.6],
          [0.12, 1],
          [0.22, 0],
        ],
        { at, gain: gain - 22 },
      ),
    ],
    slide: [
      { kind: 'grains', grain: 'noise', density: 700, freq: [700, 4200], length: [0.004, 0.014], q: 2.4 },
      spray(1500, 9000, 'hold', { gain: -12, tremolo: { rate: 8, depth: 0.5, shape: 'random' } }),
    ],
  },
  ice: {
    contact: (at, gain, f) => [
      strike('ice', 1250, { at, gain: gain - 6 + 3 * f, hardness: 0.7, decay: 0.5 }),
      strike('stone', 640, { at, gain: gain - 5, hardness: 0.5 }),
      weight(120, { at, gain: gain - 5, decay: 0.7, hardness: 0.5 }),
      spray(3200, 11000, [0.01, 0.02, 0.09], { at: at + 0.01, gain: gain - 19 }),
    ],
    slide: [
      {
        kind: 'noise',
        env: 'hold',
        through: { material: 'ice', freq: 1100 },
        gain: -3,
        tremolo: { rate: 12, depth: 0.5, shape: 'random' },
      },
      spray(2600, 11000, 'hold', { gain: -8, tremolo: { rate: 9, depth: 0.5, shape: 'random' } }),
    ],
  },
  wood: {
    level: 1.5,
    contact: (at, gain, f) => [
      strike('hollow', 172, { at, gain: gain + 1, hardness: 0.35 + 0.25 * f, decay: 0.9 }),
      strike('wood', 520, { at, gain: gain - 9 + 3 * f, hardness: 0.6, decay: 0.6 }),
      weight(92, { at, gain: gain - 4, decay: 0.9 }),
      spray(1400, 5000, [0.003, 0.006, 0.04], { at, gain: gain - 22 }),
    ],
    slide: [
      {
        kind: 'noise',
        env: 'hold',
        color: 'pink',
        through: { material: 'hollow', freq: 180 },
        gain: 0,
        tremolo: { rate: 21, depth: 0.6, shape: 'random' },
      },
      spray(600, 4200, 'hold', { gain: -10, tremolo: { rate: 14, depth: 0.5, shape: 'random' } }),
    ],
  },
  metal: {
    level: 2,
    contact: (at, gain, f) => [
      strike('plate', 265, { at, gain, hardness: 0.35 + 0.25 * f, decay: 0.55 }),
      strike('wood', 380, { at, gain: gain - 6, hardness: 0.5, decay: 0.5 }),
      weight(96, { at, gain: gain - 4 }),
    ],
    slide: [
      {
        kind: 'noise',
        env: 'hold',
        through: { material: 'plate', freq: 300, decay: 0.5 },
        tremolo: { rate: 19, depth: 0.5, shape: 'random' },
      },
      spray(1500, 8000, 'hold', { gain: -12 }),
    ],
  },
  water: {
    level: 3,
    contact: (at, gain, f) => [
      weight(80, { at, gain: gain - 7 }),
      spray(
        [
          [0, 900],
          [0.2, 1800],
        ],
        [
          [0, 7000],
          [0.25, 3800],
        ],
        [
          [0, 0],
          [0.012, 1],
          [0.05, 0.6],
          [0.14, 0.25],
          [0.32, 0],
        ],
        { at, gain: gain - 4, color: 'pink' },
      ),
      {
        kind: 'grains',
        grain: 'chirp',
        density: [
          [0, 40],
          [0.04, 120 * (0.5 + f)],
          [0.35, 12],
        ],
        freq: [420, 2100],
        length: [0.01, 0.045],
        sweep: 6,
        range: 22,
        at: at + 0.015,
        gain: gain - 7,
      },
    ],
    slide: [
      spray(500, 6000, 'hold', { color: 'pink', tremolo: { rate: 10, depth: 0.5, shape: 'random' } }),
      { kind: 'grains', grain: 'chirp', density: 80, freq: [400, 2200], length: [0.01, 0.04], sweep: 6, gain: -5 },
    ],
  },
  cloth: {
    level: -5,
    contact: (at, gain, f) => [
      weight(78 + 14 * f, { at, gain, decay: 1.2, hardness: 0.1 }),
      spray(400, 2200, [0.012, 0.01, 0.06], { at, gain: gain - 20, color: 'pink' }),
    ],
    slide: [spray(300, 2400, 'hold', { color: 'pink', tremolo: { rate: 9, depth: 0.5, shape: 'random' } })],
  },
}

export const gaits = {
  /** Slow and careful: weight rolls on gently. */
  sneak: {
    level: -7,
    parts: [
      [0, 0, 0.2],
      [0.13, -3, 0.2],
    ],
  },
  walk: {
    level: 0,
    parts: [
      [0, 0, 0.55],
      [0.088, -5, 0.4],
    ],
  },
  run: {
    level: 4.5,
    parts: [
      [0, 0, 1],
      [0.042, -8, 0.6],
    ],
  },
} as const

/** Build every sound for one surface: three gaits, two landings, and a slide. */
export function stepSounds(name: string, s: StepSurface): SoundDef[] {
  const base = s.level ?? 0
  const out: SoundDef[] = Object.entries(gaits).map(([gait, g]) => ({
    name: `step/${name}-${gait}`,
    loudness: 'soft',
    level: base + g.level,
    variations: 6,
    limit: 12,
    scatter: 0.8,
    layers: g.parts.flatMap(([at, gain, force]) => s.contact(at, gain, force)),
  }))
  const land = (size: string, loudness: Loudness, level: number, force: number, weight: number): SoundDef => ({
    name: `land/${name}-${size}`,
    loudness,
    level: base * 0.6 + level,
    variations: 3,
    layers: [
      ...s.contact(0, 0, force),
      ...s.contact(0.026, -3, force * 0.8),
      thud(52, { gain: weight, decay: 2.4, hardness: 0.12, bend: 8 }),
      ...(size === 'heavy' ? [snap({ gain: -16, low: 700, seconds: 0.03 }), ...s.contact(0.09, -9, 0.6)] : []),
    ],
  })
  out.push(land('light', 'soft', 7, 1.2, 0), land('heavy', 'normal', 4, 1.8, 6))
  out.push({
    name: `slide/${name}`,
    loudness: 'soft',
    level: base * 0.5 + 1,
    variations: 1,
    loop: 2.2,
    release: 0.14,
    layers: s.slide,
  })
  return out
}

/** How the ground kinds used by terrain and movement map onto sounds. */
export const groundSounds: Record<string, string> = {
  meadow: 'grass',
  crops: 'grass',
  reed: 'grass',
  tundra: 'grass',
  forest: 'leaves',
  needles: 'leaves',
  marsh: 'mud',
  desert: 'sand',
  ash: 'sand',
  pebbles: 'gravel',
  scree: 'gravel',
  road: 'dirt',
  earth: 'dirt',
  rock: 'stone',
  cobble: 'stone',
  brick: 'stone',
  tile: 'stone',
  plaster: 'stone',
  plank: 'wood',
  thatch: 'leaves',
  carpet: 'cloth',
  flesh: 'moss',
}
