import { clamp, lerp, smoothstep } from '@gf/core/math/scalar'
import type { RoomName } from '../engine/rooms.ts'
import type { Carry } from '../engine/space.ts'

/** What the place is like right now. Everything the ambience needs to know. */
export interface Surroundings {
  /** Hours since midnight, 0..24. */
  hour: number
  /** 0 by day, 1 at night. Leave null to work it out from the hour. Set it where winter days are short. */
  dark: number | null
  /** Meters per second. 3 stirs leaves, 10 bends branches, 20 is a gale. */
  wind: number
  /** How uneven the wind is, 0..1. */
  gusts: number
  /** Falling rain and snow, 0..1. */
  rain: number
  snow: number
  /** Thunder and lightning, 0..1. */
  storm: number
  /** Degrees Celsius. Decides who is awake: no crickets in the frost, no robins in January. */
  temperature: number
  /** Trees nearby, 0..1, and what share of them keep needles. */
  forest: number
  needles: number
  /** Open grass or crops, 0..1. */
  grass: number
  /** How near the water is, 0..1: 1 is at the edge. */
  sea: number
  lake: number
  river: number
  stream: number
  /** People about, 0..1: 0.2 is a farm, 0.6 a village, 1 a crowded market. */
  people: number
  /** Under a roof, 0..1. Use 0.4 for a porch. */
  indoors: number
  /** A burning hearth, 0..1. */
  hearth: number
  /** Underground, 0..1. */
  cave: number
  /** Head under water, 0..1. */
  underwater: number
  /** Fighting in the distance, 0..1. */
  battle: number
  /** Wrongness in the air, 0..1. Birds fall silent. */
  dread: number
  /** Enchantment in the air, 0..1. */
  magic: number
}

export const calmDay: Readonly<Surroundings> = {
  hour: 11,
  dark: null,
  wind: 3,
  gusts: 0.5,
  rain: 0,
  snow: 0,
  storm: 0,
  temperature: 15,
  forest: 0,
  needles: 0,
  grass: 0.5,
  sea: 0,
  lake: 0,
  river: 0,
  stream: 0,
  people: 0,
  indoors: 0,
  hearth: 0,
  cave: 0,
  underwater: 0,
  battle: 0,
  dread: 0,
  magic: 0,
}

/** Everything a rule may ask about, with common answers worked out once. */
export interface Scene extends Surroundings {
  dark: number
  day: number
  /** Strongest around sunrise, when birds sing most, and around sunset. */
  dawn: number
  dusk: number
  /** Noise that hides small sounds and makes animals take cover, 0..1. */
  din: number
  /** How much of the outside gets in, 0..1. */
  outside: number
  /** Warm enough for insects and frogs, 0..1. */
  warm: number
}

/** 1 at `peak`, falling to 0 over `width` hours to each side, around the clock. */
const around = (hour: number, peak: number, width: number) => {
  const d = Math.abs(((hour - peak + 36) % 24) - 12)
  return clamp(1 - d / width, 0, 1)
}

export const nightAt = (hour: number) => 1 - smoothstep(4.8, 6.8, hour) + smoothstep(18.6, 20.6, hour)

export function readScene(s: Surroundings): Scene {
  const dark = clamp(s.dark ?? nightAt(s.hour), 0, 1)
  const buried = Math.max(s.cave, s.underwater)
  return {
    ...s,
    dark,
    day: 1 - dark,
    dawn: around(s.hour, 6, 2.6),
    dusk: around(s.hour, 19, 2),
    din: clamp(Math.max(s.rain * 0.95, s.snow * 0.5, smoothstep(6, 17, s.wind), s.storm * 0.7, s.battle * 0.8), 0, 1),
    outside: (1 - buried) * (1 - 0.72 * s.indoors),
    warm: smoothstep(8, 17, s.temperature),
  }
}

/** A continuous sound. `level` is 0..1, where 1 is the loudness it was made at. */
export interface Bed {
  sound: string
  level(s: Scene): number
  /** It belongs indoors or everywhere, so walls don't muffle it. */
  inside?: boolean
}

/** Something heard now and then, from somewhere nearby. */
export interface Call {
  sound: string
  /** How many times a minute one starts. */
  rate(s: Scene): number
  /** Distance from the listener in meters. */
  away: readonly [near: number, far: number]
  /** How loud it is at its nearest, in LUFS. It is 10 dB quieter at its farthest. A windy meadow is about -35. */
  heard: number
  /** Height above the ground in meters. */
  up?: readonly [low: number, high: number]
  /** It repeats from the same spot this many times, with this many seconds between. */
  repeat?: readonly [least: number, most: number]
  gap?: readonly [least: number, most: number]
  /** Semitones each caller differs from the next. The same caller keeps its voice. */
  voices?: number
  inside?: boolean
}

/** How a call fades between its nearest and its farthest place, and the volume that makes it `heard` as loud as asked. */
export function callReach(c: Call, ownLevel: number): { volume: number; carry: Carry } {
  const [near, far] = c.away
  return {
    volume: 10 ** ((c.heard - ownLevel) / 20),
    carry: { near, far: far * 1.7 + 20, falloff: 0.5 / Math.log10(Math.max(1.2, far / near)) },
  }
}

export interface AmbienceMix {
  beds: Map<string, { level: number; inside: boolean }>
  calls: { call: Call; perMinute: number }[]
  room: RoomName
  /** Sounds from outside are cut above this, in Hz, and turned down by this many decibels. */
  cutoff: number
  loss: number
}

const beds: Bed[] = []
const calls: Call[] = []
/** Add a continuous sound to the surroundings. One with the same name replaces it. */
export function defineBed(...list: Bed[]) {
  for (const b of list) {
    const i = beds.findIndex((x) => x.sound === b.sound)
    if (i >= 0) beds[i] = b
    else beds.push(b)
  }
}
/** Add an occasional sound to the surroundings. One with the same name replaces it. */
export function defineCall(...list: Call[]) {
  for (const c of list) {
    const i = calls.findIndex((x) => x.sound === c.sound)
    if (i >= 0) calls[i] = c
    else calls.push(c)
  }
}
export const allBeds = () => [...beds]
export const allCalls = () => [...calls]

/** Decide what can be heard here. Plain data in, plain data out. */
export function mixAmbience(input: Surroundings): AmbienceMix {
  const s = readScene(input)
  const out: AmbienceMix = {
    beds: new Map(),
    calls: [],
    room: roomOf(s),
    cutoff: 20000 * (420 / 20000) ** (0.85 * s.indoors),
    loss: 7 * s.indoors,
  }
  for (const b of beds) {
    const level = clamp(b.level(s), 0, 1.4)
    if (level > 0.012) out.beds.set(b.sound, { level, inside: b.inside ?? false })
  }
  for (const call of calls) {
    const perMinute = call.rate(s)
    if (perMinute > 0.02) out.calls.push({ call, perMinute })
  }
  return out
}

function roomOf(s: Scene): RoomName {
  if (s.underwater > 0.5) return 'underwater'
  if (s.cave > 0.5) return 'cave'
  if (s.indoors > 0.55) return s.people > 0.6 ? 'hall' : 'room'
  if (s.people > 0.55) return 'street'
  return s.forest > 0.45 ? 'forest' : 'field'
}

// --- what a temperate world sounds like ---

/** Wind that moves things, 0 when still and 1 in a gale. */
const breeze = (s: Scene, from: number, to: number) => smoothstep(from, to, s.wind)

defineBed(
  { sound: 'amb/wind-light', level: (s) => 0.8 * s.outside * breeze(s, 0.3, 6) * (1 - 0.6 * breeze(s, 8, 16)) * (1 - 0.4 * s.forest) },
  { sound: 'amb/wind-strong', level: (s) => s.outside * breeze(s, 6, 17) },
  {
    sound: 'amb/wind-howl',
    level: (s) => (1 - s.underwater) * breeze(s, 11, 24) * lerp(0.75, 0.9, s.indoors) * (1 - 0.7 * s.cave),
    inside: true,
  },
  {
    sound: 'amb/wind-trees',
    level: (s) => s.outside * s.forest * (1 - s.needles) * breeze(s, 0, 9) * lerp(0.45, 1, smoothstep(2, 10, s.temperature)),
  },
  { sound: 'amb/wind-pines', level: (s) => s.outside * s.forest * s.needles * breeze(s, 0, 9) },
  { sound: 'amb/grass', level: (s) => s.outside * s.grass * breeze(s, 1, 8) * (1 - 0.7 * s.snow) * 0.8 },
  { sound: 'amb/rain-light', level: (s) => s.outside * smoothstep(0.02, 0.3, s.rain) * (1 - 0.6 * smoothstep(0.5, 0.9, s.rain)) },
  { sound: 'amb/rain-heavy', level: (s) => s.outside * smoothstep(0.35, 0.95, s.rain) },
  { sound: 'amb/rain-leaves', level: (s) => s.outside * s.forest * smoothstep(0.02, 0.6, s.rain) * 0.9 },
  { sound: 'amb/rain-roof', level: (s) => (1 - s.underwater) * (1 - s.cave) * s.indoors * smoothstep(0.02, 0.7, s.rain), inside: true },
  { sound: 'amb/snow', level: (s) => s.outside * smoothstep(0.03, 0.5, s.snow) * (1 - breeze(s, 8, 15)) },
  { sound: 'amb/blizzard', level: (s) => s.outside * smoothstep(0.35, 0.9, s.snow) * breeze(s, 7, 16) },
  { sound: 'amb/stream', level: (s) => s.outside * s.stream ** 1.4 * lerp(0.15, 1, smoothstep(-8, 1, s.temperature)) },
  { sound: 'amb/river', level: (s) => s.outside * s.river ** 1.4 },
  { sound: 'amb/lake', level: (s) => s.outside * s.lake ** 1.4 * lerp(0.4, 1, breeze(s, 1, 8)) * smoothstep(-6, 1, s.temperature) },
  { sound: 'amb/sea', level: (s) => s.outside * s.sea ** 1.3 * lerp(0.6, 1.2, breeze(s, 2, 16)) },
  {
    sound: 'amb/crickets',
    level: (s) => s.outside * s.warm * s.dark * (1 - s.din) * (1 - s.dread) * lerp(0.35, 1, Math.max(s.grass, s.forest * 0.6)) * 0.85,
  },
  {
    sound: 'amb/katydids',
    level: (s) => s.outside * smoothstep(15, 22, s.temperature) * s.dark * s.forest * (1 - s.din) * (1 - s.dread) * 0.7,
  },
  {
    sound: 'amb/cicadas',
    level: (s) =>
      s.outside * smoothstep(22, 29, s.temperature) * s.day * Math.max(s.forest, 0.25 * s.grass) * (1 - s.din) * (1 - s.dread) * 0.8,
  },
  {
    sound: 'amb/insects',
    level: (s) =>
      s.outside * smoothstep(14, 22, s.temperature) * s.day * Math.max(s.grass, s.forest * 0.5) * (1 - s.din) * (1 - s.dread) * 0.6,
  },
  {
    sound: 'amb/frogs',
    level: (s) =>
      s.outside * smoothstep(7, 15, s.temperature) * s.dark * Math.max(s.lake, s.stream * 0.7) * (1 - 0.7 * s.din) * (1 - s.dread) * 0.9,
  },
  { sound: 'amb/hearth', level: (s) => (1 - s.underwater) * s.hearth, inside: true },
  { sound: 'amb/cave', level: (s) => s.cave * (1 - s.underwater), inside: true },
  { sound: 'amb/room', level: (s) => s.indoors * (1 - s.cave) * (1 - s.underwater) * 0.7, inside: true },
  { sound: 'amb/underwater', level: (s) => s.underwater, inside: true },
  {
    sound: 'amb/murmur',
    level: (s) =>
      (1 - s.underwater) *
      smoothstep(0.25, 0.6, s.people) *
      (1 - 0.6 * smoothstep(0.75, 1, s.people)) *
      lerp(s.day * 0.9 + 0.1, 1, s.indoors) *
      (1 - 0.6 * s.din * (1 - s.indoors)),
    inside: true,
  },
  { sound: 'amb/crowd', level: (s) => (1 - s.underwater) * smoothstep(0.7, 1, s.people) * lerp(s.day, 1, s.indoors), inside: true },
  { sound: 'amb/battle', level: (s) => s.outside * s.battle },
  { sound: 'amb/dread', level: (s) => smoothstep(0.1, 0.9, s.dread) * (1 - 0.5 * s.underwater), inside: true },
  { sound: 'amb/magic', level: (s) => smoothstep(0.05, 0.8, s.magic) * (1 - 0.5 * s.underwater), inside: true },
)

/** Birds are out by day, most of all at dawn, and not in bad weather or when something is wrong. */
const birds = (s: Scene, coldest: number, perMinute: number) =>
  perMinute *
  s.outside *
  (1 - s.din) ** 1.5 *
  (1 - s.dread) ** 2 *
  (1 - 0.6 * s.battle) *
  smoothstep(coldest, coldest + 7, s.temperature) *
  clamp((1 - 0.8 * s.dark) * (0.75 + 2.4 * s.dawn + 0.4 * s.dusk) - 0.15 * s.dark, 0, 3)
const cover = (s: Scene) => Math.max(s.forest, 0.25 * s.grass, 0.35 * s.people)
const village = (s: Scene) => smoothstep(0.12, 0.6, s.people) * (1 - 0.7 * s.battle)
const working = (s: Scene) => village(s) * s.day * smoothstep(6.5, 8, s.hour) * (1 - smoothstep(17, 18.5, s.hour)) * (1 - 0.6 * s.din)

defineCall(
  // Songbirds that leave for the winter.
  {
    sound: 'bird/robin',
    rate: (s) => birds(s, 4, 1.6) * cover(s),
    away: [10, 45],
    heard: -27,
    up: [3, 12],
    repeat: [2, 5],
    gap: [2.2, 5],
    voices: 1.5,
  },
  {
    sound: 'bird/thrush',
    rate: (s) => birds(s, 9, 1.1) * s.forest * (0.5 + s.dusk + s.dawn),
    away: [18, 60],
    heard: -29,
    up: [2, 9],
    repeat: [2, 6],
    gap: [2.5, 6],
    voices: 1.5,
  },
  {
    sound: 'bird/wren',
    rate: (s) => birds(s, 5, 0.9) * cover(s),
    away: [8, 35],
    heard: -28,
    up: [0.5, 4],
    repeat: [2, 4],
    gap: [4, 9],
    voices: 1.5,
  },
  {
    sound: 'bird/warbler',
    rate: (s) => birds(s, 8, 1.2) * s.forest,
    away: [10, 45],
    heard: -29,
    up: [5, 18],
    repeat: [2, 5],
    gap: [3, 8],
    voices: 2,
  },
  {
    sound: 'bird/sparrow',
    rate: (s) => birds(s, 1, 1.4) * Math.max(s.grass * 0.6, s.people),
    away: [6, 30],
    heard: -29,
    up: [0.5, 5],
    repeat: [2, 6],
    gap: [1.5, 5],
    voices: 2,
  },
  {
    sound: 'bird/dove',
    rate: (s) => birds(s, 4, 0.5) * Math.max(s.people, s.forest * 0.6),
    away: [15, 50],
    heard: -31,
    up: [4, 12],
    repeat: [2, 4],
    gap: [5, 9],
    voices: 1,
  },
  // The ones that stay.
  {
    sound: 'bird/chickadee',
    rate: (s) => birds(s, -26, 0.9) * Math.max(s.forest, 0.3 * s.people),
    away: [7, 30],
    heard: -29,
    up: [2, 8],
    repeat: [1, 4],
    gap: [3, 9],
    voices: 1.2,
  },
  {
    sound: 'bird/woodpecker',
    rate: (s) => birds(s, -18, 0.6) * s.forest,
    away: [30, 110],
    heard: -31,
    up: [5, 14],
    repeat: [1, 3],
    gap: [7, 16],
    voices: 1.5,
  },
  {
    sound: 'bird/crow',
    rate: (s) => birds(s, -28, 0.7) * Math.max(0.25, s.grass, s.people * 0.7),
    away: [30, 130],
    heard: -30,
    up: [8, 35],
    repeat: [1, 3],
    gap: [1.8, 5],
    voices: 1.2,
  },
  {
    sound: 'bird/raven',
    rate: (s) => birds(s, -34, 0.35) * Math.max(s.forest, 0.3) + 0.4 * s.dread * s.outside,
    away: [40, 160],
    heard: -31,
    up: [10, 40],
    repeat: [1, 3],
    gap: [2, 6],
    voices: 1.2,
  },
  {
    sound: 'bird/hawk',
    rate: (s) => birds(s, -6, 0.18) * s.day,
    away: [70, 200],
    heard: -32,
    up: [40, 120],
    repeat: [1, 2],
    gap: [5, 12],
    voices: 1,
  },
  {
    sound: 'bird/gull',
    rate: (s) => 2.6 * s.outside * s.sea ** 0.7 * (0.12 + s.day) * (1 - 0.6 * s.din) * (1 - s.dread),
    away: [20, 110],
    heard: -29,
    up: [6, 40],
    repeat: [1, 4],
    gap: [1.5, 6],
    voices: 1.5,
  },
  {
    sound: 'bird/duck',
    rate: (s) => birds(s, -4, 0.8) * Math.max(s.lake, s.river * 0.5),
    away: [20, 70],
    heard: -31,
    up: [0, 1],
    repeat: [1, 3],
    gap: [2, 7],
    voices: 1,
  },
  {
    sound: 'bird/goose',
    rate: (s) => birds(s, -8, 0.3) * Math.max(s.lake, s.sea * 0.4, 0.1),
    away: [90, 260],
    heard: -31,
    up: [50, 140],
    repeat: [3, 8],
    gap: [0.8, 2.2],
    voices: 1.5,
  },
  // Night.
  {
    sound: 'bird/owl',
    rate: (s) => 0.7 * s.outside * s.dark * Math.max(s.forest, 0.15) * (1 - s.din) * (1 - 0.7 * s.dread),
    away: [35, 140],
    heard: -30,
    up: [6, 16],
    repeat: [2, 5],
    gap: [9, 20],
    voices: 1,
  },
  {
    sound: 'bird/owl-screech',
    rate: (s) => 0.22 * s.outside * s.dark * s.forest * (1 - s.din) + 0.2 * s.dread * s.dark * s.outside,
    away: [40, 120],
    heard: -31,
    up: [5, 14],
    repeat: [1, 2],
    gap: [12, 25],
    voices: 1,
  },
  {
    sound: 'creature/howl',
    rate: (s) => 0.16 * s.outside * s.dark * (1 - s.warm * 0.8) * Math.max(s.forest, 0.35) * (1 - s.people) * (1 - s.din),
    away: [180, 310],
    heard: -30,
    up: [0, 6],
    repeat: [1, 4],
    gap: [6, 14],
    voices: 3,
  },
  // Trees and weather.
  { sound: 'branch/creak', rate: (s) => 5 * s.outside * s.forest * breeze(s, 5, 15), away: [6, 30], heard: -34, up: [3, 12], voices: 4 },
  {
    sound: 'branch/snap',
    rate: (s) => s.outside * s.forest * (0.5 * smoothstep(-6, -20, s.temperature) + 0.8 * breeze(s, 12, 22)),
    away: [15, 80],
    heard: -32,
    up: [2, 14],
    voices: 5,
  },
  { sound: 'gust/pass', rate: (s) => 5 * s.outside * breeze(s, 5, 14) * s.gusts, away: [4, 14], heard: -32, up: [1, 7], voices: 5 },
  {
    sound: 'wave/crash',
    rate: (s) => 5.5 * s.outside * smoothstep(0.45, 1, s.sea) * lerp(0.6, 1.3, breeze(s, 3, 15)),
    away: [14, 60],
    heard: -28,
    up: [0, 1],
    voices: 4,
  },
  {
    sound: 'wave/lap',
    rate: (s) => 9 * s.outside * Math.max(smoothstep(0.6, 1, s.lake), 0.5 * smoothstep(0.7, 1, s.river)) * smoothstep(-4, 1, s.temperature),
    away: [4, 18],
    heard: -34,
    up: [0, 0.5],
    voices: 4,
  },
  {
    sound: 'drip/cave',
    rate: (s) => 16 * s.cave * (1 - s.underwater),
    away: [3, 26],
    heard: -30,
    up: [0, 3],
    repeat: [2, 7],
    gap: [1.4, 3.6],
    voices: 6,
    inside: true,
  },
  { sound: 'rockfall/small', rate: (s) => 0.35 * s.cave, away: [15, 50], heard: -34, up: [0, 6], voices: 5, inside: true },
  // People at work.
  {
    sound: 'bird/rooster',
    rate: (s) => 1.5 * s.outside * village(s) * (s.dawn + 0.08 * s.day),
    away: [40, 130],
    heard: -29,
    up: [0, 3],
    repeat: [1, 3],
    gap: [7, 15],
    voices: 1.5,
  },
  {
    sound: 'bird/hen',
    rate: (s) => 1.6 * s.outside * village(s) * s.day * (1 - s.din),
    away: [10, 35],
    heard: -33,
    up: [0, 0.4],
    repeat: [2, 6],
    gap: [1.2, 4],
    voices: 1.5,
  },
  {
    sound: 'dog/far',
    rate: (s) => 0.55 * s.outside * village(s) + 0.8 * s.dread * village(s),
    away: [60, 190],
    heard: -33,
    up: [0, 1],
    repeat: [2, 5],
    gap: [1.2, 3.5],
    voices: 3,
  },
  {
    sound: 'anvil/hit',
    rate: (s) => 0.9 * s.outside * working(s),
    away: [35, 80],
    heard: -31,
    up: [0.8, 1.2],
    repeat: [5, 14],
    gap: [0.75, 1.05],
    voices: 1,
  },
  {
    sound: 'axe/chop',
    rate: (s) => 0.8 * s.outside * working(s) * Math.max(s.forest, 0.4),
    away: [30, 90],
    heard: -33,
    up: [0.4, 1],
    repeat: [4, 9],
    gap: [1.5, 2.2],
    voices: 2,
  },
  {
    sound: 'hammer/wood',
    rate: (s) => 0.7 * s.outside * working(s),
    away: [30, 80],
    heard: -34,
    up: [0.8, 3],
    repeat: [4, 10],
    gap: [0.42, 0.7],
    voices: 2,
  },
  {
    sound: 'saw/wood',
    rate: (s) => 0.5 * s.outside * working(s),
    away: [20, 60],
    heard: -35,
    up: [0.7, 1],
    repeat: [3, 7],
    gap: [1.2, 1.7],
    voices: 1,
  },
  {
    sound: 'horse/snort',
    rate: (s) => 0.5 * s.outside * village(s),
    away: [12, 40],
    heard: -34,
    up: [1.2, 1.6],
    repeat: [1, 2],
    gap: [3, 8],
    voices: 1.5,
  },
  {
    sound: 'horse/neigh',
    rate: (s) => 0.18 * s.outside * village(s) * (0.3 + s.day),
    away: [30, 110],
    heard: -31,
    up: [1.4, 1.8],
    voices: 1.5,
  },
  { sound: 'door/close', rate: (s) => 0.6 * s.outside * village(s) * (0.25 + s.day), away: [18, 60], heard: -34, up: [1, 1.4], voices: 3 },
  {
    sound: 'glass/clink',
    rate: (s) => 4 * s.indoors * smoothstep(0.35, 0.8, s.people),
    away: [3, 12],
    heard: -33,
    up: [0.6, 1],
    voices: 3,
    inside: true,
  },
)
