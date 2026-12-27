import { Clip, type ClipDef } from '../clip/clip.ts'
import type { Playing } from '../play/animator.ts'

/**
 * How animals and monsters move. A pose is a list of numbers that mean the
 * same for every body: how far the spine bends, how wide the jaw opens, where
 * each foot is. A motion written for a wolf therefore fits a boar, a bear, or
 * a dragon, each in its own proportions.
 *
 * Angles are in degrees. Distances are shares of the leg length.
 */
export const CHANNELS = [
  // Whole body: right, up, forward. `drop` lowers it until it rests on the ground, 0..1.
  'x',
  'y',
  'z',
  'drop',
  // Nose up, turned left, leaning right.
  'pitch',
  'yaw',
  'roll',
  // Spine: arched up, twisted right, curled left.
  'bend',
  'twist',
  'coil',
  // Up, left, and how far it stretches forward. `low` brings the mouth to the ground, 0..1.
  'neck',
  'neckYaw',
  'reach',
  'low',
  'head',
  'headYaw',
  'headRoll',
  // Mouth 0..1; ears -1 flat back, 1 pricked; eyes 0 open, 1 shut.
  'jaw',
  'ears',
  'blink',
  // Up, left, curled up.
  'tail',
  'tailYaw',
  'tailCurl',
  // Open 0..1, raised, swept back.
  'wings',
  'flap',
  'sweep',
  // Swells the body; sinks it into the ground, 0..1.
  'puff',
  'bury',
] as const
export type Channel = (typeof CHANNELS)[number]
export const CH = Object.fromEntries(CHANNELS.map((c, i) => [c, i])) as Record<Channel, number>
/** Feet follow the channels: five numbers each. The fifth is how much the foot leaves the ground to go there, 0..1. */
export const FOOT0 = CHANNELS.length
export const FOOT_SIZE = 5
export const FEET = ['fl', 'fr', 'hl', 'hr'] as const
export const POSE_SIZE = FOOT0 + FEET.length * FOOT_SIZE

/** Where a foot goes: right (outward), up, forward of where it stands, and degrees the toes point down. */
type FootPose = readonly [out: number, up: number, forward: number, toes?: number] | 0
export type BeastPose = Partial<Record<Channel, number>> & Partial<Record<(typeof FEET)[number] | 'fore' | 'hind', FootPose>>

/** How a key is approached. `fast` arrives at full speed, as a blow should; `out` eases in to a stop; `over` swings past and settles. */
export type Approach = 'smooth' | 'fast' | 'out' | 'over' | 'line' | 'step'

export interface MotionDef {
  name: string
  length: number
  loop?: boolean
  /** Seconds at which it strikes or releases, and at which the blow is over. */
  hit?: number
  end?: number
  /** Seconds to settle into it. */
  fade?: number
  keys: readonly (readonly [time: number, pose: BeastPose, how?: Approach])[]
  events?: ClipDef['events']
  /** It is a way of standing or moving, so walking may go on underneath. */
  loose?: boolean
}

interface Track {
  at: number
  time: number[]
  value: number[]
  how: Approach[]
}

const shape = (how: Approach, t: number) => {
  switch (how) {
    case 'fast':
      return t * t * (0.35 + 0.65 * t)
    case 'out':
      return 1 - (1 - t) ** 3
    case 'over': {
      const u = t - 1
      return 1 + 2.6 * u * u * u + 1.6 * u * u
    }
    case 'line':
      return t
    case 'step':
      return t < 1 ? 0 : 1
    default:
      return t * t * (3 - 2 * t)
  }
}

/** A motion made ready to play: one curve for each number it uses. */
export class Motion {
  readonly def: MotionDef
  /** Carries the timing, so the same warping rules apply as for people. */
  readonly clip: Clip
  private readonly tracks: Track[] = []

  constructor(def: MotionDef) {
    this.def = def
    const markers: Record<string, number> = {}
    if (def.hit !== undefined) markers.hit = def.hit
    if (def.end !== undefined) markers.end = def.end
    this.clip = new Clip({
      name: def.name,
      length: def.length,
      loop: def.loop,
      markers,
      events: def.events ?? (def.hit !== undefined ? [[def.hit, 'hit']] : []),
      pose: () => {},
    })
    const put = (at: number, time: number, value: number, how: Approach) => {
      let t = this.tracks.find((x) => x.at === at)
      if (!t) {
        t = { at, time: [], value: [], how: [] }
        this.tracks.push(t)
        // Whatever a motion doesn't mention at its start is at rest.
        if (time > 0 && !def.loop) {
          t.time.push(0)
          t.value.push(0)
          t.how.push('smooth')
        }
      }
      t.time.push(time)
      t.value.push(value)
      t.how.push(how)
    }
    for (const [time, pose, how = 'smooth'] of def.keys) {
      for (const [k, v] of Object.entries(pose)) {
        if (k in CH) {
          put(CH[k as Channel], time, v as number, how)
          continue
        }
        const which = k === 'fore' ? [0, 1] : k === 'hind' ? [2, 3] : [FEET.indexOf(k as 'fl')]
        for (const i of which) {
          const f = v as FootPose
          const p = f === 0 ? [0, 0, 0, 0, 0] : [f[0], f[1], f[2], f[3] ?? 0, 1]
          for (const [c, x] of p.entries()) put(FOOT0 + i * FOOT_SIZE + c, time, x, how)
        }
      }
    }
    // Everything returns to rest at the end, unless the last key says otherwise.
    for (const t of this.tracks) {
      const last = t.time.length - 1
      if (def.loop) {
        if (t.time[last] < def.length) {
          t.time.push(def.length)
          t.value.push(t.value[0])
          t.how.push('smooth')
        }
      } else if (t.time[last] < def.keys[def.keys.length - 1][0]) {
        t.time.push(def.length)
        t.value.push(0)
        t.how.push('smooth')
      }
    }
  }

  /** Add its pose at `time` onto `out`. */
  sample(time: number, weight: number, out: Float32Array) {
    const { length, loop } = this.def
    const t = loop ? time - Math.floor(time / length) * length : Math.min(length, Math.max(0, time))
    for (const k of this.tracks) {
      const n = k.time.length
      let i = 0
      while (i < n - 1 && k.time[i + 1] <= t) i++
      let v = k.value[i]
      if (i < n - 1 && t > k.time[i]) v += (k.value[i + 1] - v) * shape(k.how[i + 1], (t - k.time[i]) / (k.time[i + 1] - k.time[i]))
      out[k.at] += v * weight
    }
  }
}

export const motions = new Map<string, Motion>()
const byClip = new WeakMap<Clip, Motion>()
/** Describe a motion for creatures and add it to the library. */
export function defineMotion(def: MotionDef): Motion {
  const m = new Motion(def)
  motions.set(def.name, m)
  byClip.set(m.clip, m)
  return m
}
export const motionOf = (p: Playing) => byClip.get(p.clip)

const LYING: BeastPose = {
  drop: 1,
  roll: 84,
  neck: -12,
  head: -4,
  tail: -12,
  fl: [-0.05, 0.12, 0.16],
  fr: [0.12, 0.05, 0.05],
  hl: [-0.02, 0.1, -0.02],
  hr: [0.12, 0.06, -0.16],
}

const LIBRARY: MotionDef[] = [
  // --- biting and tearing ---
  {
    name: 'bite',
    length: 0.78,
    hit: 0.32,
    end: 0.38,
    keys: [
      [0, {}],
      [0.19, { z: -0.2, y: -0.1, pitch: 4, neck: 20, head: -16, jaw: 0.35, ears: -1, bend: 5, tail: 6 }],
      [0.25, { z: -0.22, y: -0.11, pitch: 5, neck: 24, head: -12, jaw: 1, ears: -1, bend: 6 }],
      [0.32, { z: 0.36, y: -0.1, pitch: -5, neck: -14, reach: 1, head: 6, jaw: 0.95, bend: -4, tail: -8 }, 'fast'],
      [0.36, { z: 0.4, neck: -20, reach: 1, head: -8, jaw: 0, ears: -1 }, 'out'],
      [0.46, { z: 0.32, neck: -14, reach: 0.7, head: -4, headYaw: 14, headRoll: 16, neckYaw: 8 }],
      [0.56, { z: 0.18, neck: -8, reach: 0.4, headYaw: -12, headRoll: -12, neckYaw: -7 }],
      [0.78, { z: 0, y: 0, pitch: 0, neck: 0, reach: 0, head: 0, headYaw: 0, headRoll: 0, neckYaw: 0, jaw: 0, ears: 0, bend: 0, tail: 0 }],
    ],
  },
  {
    name: 'gore',
    length: 0.95,
    hit: 0.4,
    end: 0.5,
    keys: [
      [0, {}],
      [0.26, { z: -0.24, y: -0.14, pitch: -6, neck: -30, head: -24, ears: -1, bend: 7, tail: 20 }],
      [0.33, { z: -0.2, y: -0.16, pitch: -7, neck: -34, head: -26, headYaw: 10 }],
      [0.4, { z: 0.36, y: -0.06, pitch: 2, neck: 6, head: 10, reach: 0.6, bend: -3 }, 'fast'],
      [0.5, { z: 0.4, y: 0.05, pitch: 12, neck: 34, head: 26, headYaw: -14, headRoll: -12, jaw: 0.3 }, 'out'],
      [0.95, { z: 0, y: 0, pitch: 0, neck: 0, head: 0, headYaw: 0, headRoll: 0, reach: 0, ears: 0, bend: 0, tail: 0, jaw: 0 }],
    ],
  },
  {
    name: 'claw',
    length: 0.9,
    hit: 0.36,
    end: 0.46,
    keys: [
      [0, {}],
      [0.24, { z: -0.12, y: 0.04, pitch: 16, roll: -8, coil: -16, neck: 6, headYaw: 10, jaw: 0.5, ears: -1, fr: [0.35, 0.8, 0.05, 40] }],
      [0.29, { pitch: 18, roll: -9, coil: -19, fr: [0.42, 0.88, 0, 45] }],
      [0.36, { z: 0.24, y: -0.05, pitch: 4, roll: 10, coil: 14, twist: 10, jaw: 1, fr: [-0.28, 0.42, 0.62, 10] }, 'fast'],
      [0.46, { z: 0.26, y: -0.1, pitch: -4, roll: 12, coil: 20, twist: 14, neck: -8, fr: [-0.62, 0.12, 0.4, 0] }, 'out'],
      [0.62, { fr: 0 }],
      [0.9, { z: 0, y: 0, pitch: 0, roll: 0, coil: 0, twist: 0, neck: 0, headYaw: 0, jaw: 0, ears: 0 }],
    ],
  },
  {
    name: 'slam',
    length: 1.25,
    hit: 0.62,
    end: 0.7,
    events: [
      [0.62, 'hit'],
      [0.62, 'slam'],
    ],
    keys: [
      [0, {}],
      [0.12, { y: -0.18, z: -0.08, pitch: -4, neck: -8 }],
      [
        0.42,
        {
          y: 0.06,
          z: -0.12,
          pitch: 44,
          bend: -6,
          neck: 10,
          head: -20,
          jaw: 0.8,
          ears: -1,
          fore: [0.05, 0.62, 0.42, 30],
          tail: -20,
          wings: 0.7,
          flap: 40,
        },
        'out',
      ],
      [0.54, { y: 0.1, pitch: 48, neck: 14, head: -24, fore: [0.05, 0.72, 0.46, 34], wings: 0.8, flap: 50 }],
      [
        0.62,
        { y: -0.14, z: 0.1, pitch: -8, bend: 4, neck: -20, head: -8, jaw: 1, fore: [0.12, 0, 0.16, 0], tail: 14, flap: -20, wings: 0.7 },
        'fast',
      ],
      [0.7, { y: -0.2, z: 0.12, pitch: -10, neck: -24, fore: 0, flap: -24 }, 'out'],
      [1.25, { y: 0, z: 0, pitch: 0, bend: 0, neck: 0, head: 0, jaw: 0, ears: 0, tail: 0, wings: 0, flap: 0 }],
    ],
  },
  {
    name: 'stomp',
    length: 0.9,
    hit: 0.42,
    end: 0.5,
    events: [
      [0.42, 'hit'],
      [0.42, 'slam'],
    ],
    keys: [
      [0, {}],
      [0.28, { y: 0.03, pitch: 13, roll: -7, neck: 8, head: -10, fr: [0.06, 0.62, 0.3, 30] }, 'out'],
      [0.34, { pitch: 14, roll: -8, fr: [0.06, 0.68, 0.32, 32] }],
      [0.42, { y: -0.08, pitch: -6, roll: 5, neck: -12, head: -4, jaw: 0.5, fr: [0.04, 0, 0.18, 0] }, 'fast'],
      [0.52, { y: -0.1, pitch: -7, fr: 0 }, 'out'],
      [0.9, { y: 0, pitch: 0, roll: 0, neck: 0, head: 0, jaw: 0 }],
    ],
  },
  {
    name: 'kick',
    length: 0.85,
    hit: 0.36,
    end: 0.44,
    keys: [
      [0, {}],
      [0.2, { y: -0.12, z: 0.06, pitch: 6, neck: 8, bend: 8, ears: -1, tail: 20 }],
      [0.27, { y: -0.02, pitch: -14, neck: -14, hind: [0, 0.4, 0.24, 20] }],
      [0.36, { y: 0.06, z: 0.12, pitch: -26, neck: -24, bend: -6, hind: [0.02, 0.74, -0.95, 80], tail: 40 }, 'fast'],
      [0.44, { pitch: -26, hind: [0.02, 0.76, -1, 84] }, 'out'],
      [0.64, { pitch: -4, hind: 0 }],
      [0.85, { y: 0, z: 0, pitch: 0, neck: 0, bend: 0, ears: 0, tail: 0 }],
    ],
  },
  {
    name: 'thrash',
    length: 1.3,
    hit: 0.5,
    end: 1,
    keys: [
      [0, {}],
      [0.3, { y: -0.12, coil: 26, neckYaw: 24, headYaw: 16, tailYaw: -30, jaw: 0.4, ears: -1 }],
      [0.5, { y: -0.04, z: 0.12, coil: -30, roll: 10, neckYaw: -34, headYaw: -22, tailYaw: 46, jaw: 1 }, 'fast'],
      [0.72, { coil: 30, roll: -10, neckYaw: 34, headYaw: 20, tailYaw: -50 }],
      [0.94, { coil: -22, roll: 8, neckYaw: -24, headYaw: -14, tailYaw: 34, jaw: 0.7 }],
      [1.3, { y: 0, z: 0, coil: 0, roll: 0, neckYaw: 0, headYaw: 0, tailYaw: 0, jaw: 0, ears: 0 }],
    ],
  },
  {
    name: 'tail-sweep',
    length: 1.05,
    hit: 0.44,
    end: 0.62,
    keys: [
      [0, {}],
      [0.3, { yaw: -20, coil: 24, tailYaw: -50, tail: 6, neckYaw: 20, ears: -1 }],
      [0.44, { yaw: 10, coil: -22, tailYaw: 60, tail: 0 }, 'fast'],
      [0.62, { yaw: 30, coil: -30, tailYaw: 84 }, 'out'],
      [1.05, { yaw: 0, coil: 0, tailYaw: 0, tail: 0, neckYaw: 0, ears: 0 }],
    ],
  },
  // --- charging and leaping ---
  {
    name: 'charge-ready',
    length: 0.9,
    loop: true,
    fade: 0.18,
    keys: [
      [0, { y: -0.1, pitch: -5, neck: -26, head: -16, ears: -1, bend: 5, tail: 14, fr: [0, 0.02, -0.12] }],
      [0.22, { fr: [0, 0.26, 0.16, 30] }],
      [0.36, { y: -0.12, fr: [0, 0.05, 0.3], headRoll: 6 }],
      [0.62, { fr: [0, 0.01, -0.22, 20], headRoll: -5 }, 'fast'],
      [0.9, { y: -0.1, pitch: -5, neck: -26, head: -16, ears: -1, bend: 5, tail: 14, headRoll: 0, fr: [0, 0.02, -0.12] }],
    ],
  },
  {
    name: 'charge',
    length: 1,
    loop: true,
    loose: true,
    fade: 0.08,
    keys: [
      [0, { y: -0.05, pitch: -4, neck: -24, head: -14, ears: -1, tail: 24, reach: 0.4 }],
      [1, { y: -0.05, pitch: -4, neck: -24, head: -14, ears: -1, tail: 24, reach: 0.4 }],
    ],
  },
  {
    // Crouches for 0.22 s, flies, and lands at the end with its mouth open.
    name: 'leap',
    length: 0.92,
    hit: 0.92,
    keys: [
      [0, {}],
      [0.16, { y: -0.34, z: -0.14, pitch: 5, bend: 9, neck: -10, head: 4, ears: -1 }, 'out'],
      [0.22, { y: -0.36, z: -0.16, pitch: 9, bend: 10, neck: -8 }],
      [
        0.34,
        {
          y: 0.02,
          z: 0.1,
          pitch: 24,
          bend: -12,
          neck: 2,
          head: -8,
          jaw: 0.3,
          fore: [0, 0.42, 0.42, 40],
          hind: [0, 0.16, -0.8, 80],
          tail: 0,
          wings: 1,
          flap: 20,
        },
        'out',
      ],
      [0.6, { pitch: 8, bend: 0, neck: 0, head: -6, jaw: 0.6, fore: [0.06, 0.42, 0.66, 0], hind: [0, 0.4, -0.4, 50] }],
      [
        0.92,
        {
          y: -0.12,
          z: 0,
          pitch: -14,
          bend: 6,
          neck: -10,
          reach: 0.8,
          head: 4,
          jaw: 1,
          fore: [0.05, 0.02, 0.5, 0],
          hind: [0, 0.34, 0.12, 20],
          tail: 18,
          wings: 1,
          flap: -10,
        },
      ],
    ],
  },
  {
    name: 'pounced',
    length: 0.5,
    keys: [
      [0, { y: -0.3, pitch: -10, neck: -14, reach: 0.6, jaw: 0, bend: 6 }],
      [0.12, { y: -0.36, neck: -18, headRoll: 12 }],
      [0.5, { y: 0, pitch: 0, neck: 0, reach: 0, bend: 0, headRoll: 0 }],
    ],
  },
  {
    name: 'hop',
    length: 0.34,
    keys: [
      [0, { y: -0.16, bend: 6 }],
      [0.12, { y: 0.06, bend: -2, fore: [0, 0.2, 0.08, 20], hind: [0, 0.22, 0.1, 20], neck: 6 }, 'out'],
      [0.24, { y: 0.02, fore: [0, 0.12, 0.1, 0], hind: [0, 0.1, 0.06, 0] }],
      [0.34, { y: 0, bend: 0, neck: 0, fore: 0, hind: 0 }],
    ],
  },
  {
    name: 'crouch',
    length: 2,
    loop: true,
    loose: true,
    keys: [
      [0, { y: -0.3, neck: -22, head: 10, ears: 0.6, bend: 4, tail: -4 }],
      [1, { y: -0.32, neck: -24, head: 11, ears: 0.6, bend: 4, tail: -4, tailYaw: 8 }],
      [2, { y: -0.3, neck: -22, head: 10, ears: 0.6, bend: 4, tail: -4 }],
    ],
  },
  // --- voice and breath ---
  {
    name: 'roar',
    length: 1.7,
    hit: 0.5,
    end: 1.25,
    events: [
      [0.5, 'hit'],
      [0.5, 'roar'],
    ],
    keys: [
      [0, {}],
      [0.34, { z: -0.14, y: -0.1, pitch: -4, neck: -14, head: -10, bend: 6, jaw: 0.1, ears: -1 }],
      [0.5, { z: 0.14, y: 0.04, pitch: 9, neck: 24, head: 16, reach: 0.5, bend: -5, jaw: 1, tail: 12, wings: 0.8, flap: 24 }, 'fast'],
      [0.7, { headRoll: 7, neck: 26 }],
      [0.86, { headRoll: -7, neck: 23, jaw: 0.92 }],
      [1.02, { headRoll: 6, neck: 26, jaw: 1 }],
      [1.2, { z: 0.14, y: 0.04, pitch: 9, neck: 24, head: 16, reach: 0.5, bend: -5, headRoll: -4, jaw: 0.9, wings: 0.8, flap: 24 }],
      [1.7, { z: 0, y: 0, pitch: 0, neck: 0, head: 0, reach: 0, bend: 0, headRoll: 0, jaw: 0, ears: 0, tail: 0, wings: 0, flap: 0 }],
    ],
  },
  {
    name: 'howl',
    length: 2.9,
    hit: 0.7,
    events: [
      [0.7, 'hit'],
      [0.7, 'roar'],
    ],
    keys: [
      [0, {}],
      [0.36, { neck: -18, head: -12, ears: 0 }],
      [0.8, { pitch: 5, neck: 48, head: 34, jaw: 0.5, ears: -1, tail: 6 }],
      [1.5, { pitch: 6, neck: 52, head: 38, jaw: 0.62, headRoll: 3 }],
      [2.2, { pitch: 5, neck: 48, head: 34, jaw: 0.45, headRoll: -3 }],
      [2.9, { pitch: 0, neck: 0, head: 0, headRoll: 0, jaw: 0, ears: 0, tail: 0 }],
    ],
  },
  {
    name: 'spit',
    length: 0.95,
    hit: 0.42,
    end: 0.55,
    keys: [
      [0, {}],
      [0.3, { z: -0.14, neck: 30, head: -22, reach: -0.6, jaw: 0.1, bend: 6, puff: 0.06 }],
      [0.36, { z: -0.16, neck: 33, head: -24, reach: -0.7, jaw: 0.25, puff: 0.08 }],
      [0.42, { z: 0.14, neck: -6, head: 6, reach: 1, jaw: 1, bend: -5, puff: -0.03 }, 'fast'],
      [0.56, { z: 0.14, neck: -10, head: 4, reach: 1, jaw: 0.9 }, 'out'],
      [0.95, { z: 0, neck: 0, head: 0, reach: 0, jaw: 0, bend: 0, puff: 0 }],
    ],
  },
  {
    name: 'shriek',
    length: 1.1,
    hit: 0.42,
    end: 0.7,
    events: [
      [0.42, 'hit'],
      [0.42, 'roar'],
    ],
    keys: [
      [0, {}],
      [0.3, { pitch: -8, neck: -14, head: -8, wings: 0.4, flap: 30, bend: 8 }],
      [0.42, { z: 0.1, pitch: 14, neck: 12, head: 8, reach: 1, jaw: 1, wings: 1, flap: 34, bend: -6 }, 'fast'],
      [0.56, { headRoll: 9 }],
      [0.68, { headRoll: -8, jaw: 0.95 }],
      [0.8, { pitch: 12, neck: 10, head: 6, reach: 0.8, jaw: 0.8, wings: 1, flap: 26, headRoll: 5 }],
      [1.1, { z: 0, pitch: 0, neck: 0, head: 0, reach: 0, jaw: 0, wings: 0, flap: 0, bend: 0, headRoll: 0 }],
    ],
  },
  {
    name: 'swell',
    length: 1.2,
    hit: 1,
    keys: [
      [0, {}],
      [0.2, { puff: 0.14, y: -0.08 }],
      [0.34, { puff: 0.05 }],
      [0.5, { puff: 0.22 }],
      [0.62, { puff: 0.1 }],
      [0.76, { puff: 0.34, y: -0.12, jaw: 0.6 }],
      [0.84, { puff: 0.24 }],
      [1, { puff: 0.55, y: 0.05, jaw: 1 }],
      [1.2, { puff: 0.6 }],
    ],
  },
  {
    name: 'brood',
    length: 1.5,
    hit: 0.85,
    end: 1,
    keys: [
      [0, {}],
      [0.4, { y: -0.16, pitch: 10, tail: -14, puff: 0.08, jaw: 0.3 }],
      [0.62, { y: -0.1, tail: 4, puff: 0.02 }],
      [0.8, { y: -0.2, pitch: 16, tail: -20, puff: 0.14 }],
      [0.9, { y: 0.04, pitch: -4, tail: 22, puff: -0.03, jaw: 1 }, 'fast'],
      [1.5, { y: 0, pitch: 0, tail: 0, puff: 0, jaw: 0 }],
    ],
  },
  // --- being hurt ---
  {
    name: 'hit',
    length: 0.42,
    fade: 0.02,
    keys: [
      [0, { z: -0.1, pitch: 6, neck: 20, head: -14, jaw: 0.5, ears: -1, blink: 1, bend: 5 }],
      [0.08, { z: -0.16, pitch: 7, neck: 24, head: -18, jaw: 0.6 }, 'out'],
      [0.42, { z: 0, pitch: 0, neck: 0, head: 0, jaw: 0, ears: 0, blink: 0, bend: 0 }],
    ],
  },
  {
    name: 'hit-side',
    length: 0.46,
    fade: 0.02,
    keys: [
      [0, { x: 0.12, roll: 10, coil: -16, neckYaw: 20, headYaw: 12, jaw: 0.5, ears: -1, blink: 1 }],
      [0.09, { x: 0.18, roll: 13, coil: -20, neckYaw: 26, headYaw: 14 }, 'out'],
      [0.46, { x: 0, roll: 0, coil: 0, neckYaw: 0, headYaw: 0, jaw: 0, ears: 0, blink: 0 }],
    ],
  },
  {
    name: 'hit-back',
    length: 0.46,
    fade: 0.02,
    keys: [
      [0, { z: 0.12, pitch: -8, neck: -14, head: 12, jaw: 0.5, ears: -1, blink: 1, bend: 7 }],
      [0.09, { z: 0.18, pitch: -10, neck: -18, head: 14 }, 'out'],
      [0.46, { z: 0, pitch: 0, neck: 0, head: 0, jaw: 0, ears: 0, blink: 0, bend: 0 }],
    ],
  },
  {
    name: 'stagger',
    length: 1.6,
    loop: true,
    loose: true,
    fade: 0.2,
    keys: [
      [0, { y: -0.2, roll: 5, neck: -26, head: -8, headRoll: 10, jaw: 0.35, ears: -0.7, blink: 0.5, tail: -14 }],
      [0.8, { y: -0.24, roll: -5, neck: -30, head: -6, headRoll: -10, jaw: 0.45, neckYaw: 10 }],
      [1.6, { y: -0.2, roll: 5, neck: -26, head: -8, headRoll: 10, jaw: 0.35, ears: -0.7, blink: 0.5, tail: -14 }],
    ],
  },
  {
    name: 'thrown',
    length: 0.8,
    loop: true,
    fade: 0.06,
    keys: [
      [
        0,
        {
          pitch: 22,
          roll: 26,
          bend: 12,
          neck: 14,
          head: -10,
          jaw: 0.7,
          ears: -1,
          blink: 0.6,
          fore: [0.12, 0.34, 0.3, 40],
          hind: [0.12, 0.3, -0.2, 40],
          tail: 30,
        },
      ],
      [0.4, { pitch: 12, roll: 34, bend: 6, neck: 4, fore: [0.2, 0.24, 0.4, 20], hind: [0.2, 0.34, -0.36, 60], tail: 10 }],
      [
        0.8,
        {
          pitch: 22,
          roll: 26,
          bend: 12,
          neck: 14,
          head: -10,
          jaw: 0.7,
          ears: -1,
          blink: 0.6,
          fore: [0.12, 0.34, 0.3, 40],
          hind: [0.12, 0.3, -0.2, 40],
          tail: 30,
        },
      ],
    ],
  },
  {
    name: 'downed',
    length: 2.4,
    loop: true,
    fade: 0.12,
    keys: [
      [0, { ...LYING, jaw: 0.3, ears: -0.6, blink: 0.4 }],
      [1.2, { ...LYING, neck: -2, head: 4, jaw: 0.45, tailYaw: 10 }],
      [2.4, { ...LYING, jaw: 0.3, ears: -0.6, blink: 0.4 }],
    ],
  },
  {
    name: 'rise',
    length: 0.95,
    fade: 0.1,
    keys: [
      [0, { ...LYING }],
      [0.36, { drop: 0.85, roll: 14, pitch: 8, neck: 16, head: 0, tail: 0, fore: [0.1, 0.02, 0.2], hind: [0.06, 0.03, 0.14], ears: -0.5 }],
      [0.62, { drop: 0.3, roll: -3, pitch: -7, neck: 6, fore: 0, hind: 0, ears: 0 }],
      [0.95, { drop: 0, roll: 0, pitch: 0, neck: 0, head: 0 }],
    ],
  },
  {
    name: 'death',
    length: 1.25,
    fade: 0.06,
    events: [[0.62, 'fall']],
    keys: [
      [0, { z: -0.08, neck: 26, head: -10, jaw: 0.8, ears: -1 }],
      [0.2, { y: -0.12, pitch: -8, neck: 12, head: 6, roll: 6, coil: -10 }],
      [
        0.44,
        {
          drop: 0.5,
          pitch: -9,
          roll: 34,
          neck: 8,
          fl: [-0.1, 0.03, 0.12],
          fr: [0.05, 0.12, 0.1],
          hl: [-0.05, 0.02, 0.1],
          hr: [0.05, 0.1, 0],
        },
      ],
      [0.64, { ...LYING, roll: 92, pitch: 0, neck: 4, head: 14, coil: 0, y: 0, z: 0, jaw: 0.7 }, 'fast'],
      [0.8, { ...LYING, drop: 0.93, neck: -14, head: -8, jaw: 0.35 }, 'out'],
      [0.96, { ...LYING, neck: -16, head: -8, jaw: 0.25, blink: 1 }],
      [1.25, { ...LYING, neck: -16, head: -8, jaw: 0.22, ears: -0.5, blink: 1, tailYaw: 6 }],
    ],
  },
  {
    name: 'brace',
    length: 1.4,
    loop: true,
    loose: true,
    fade: 0.08,
    keys: [
      [0, { y: -0.16, z: -0.06, pitch: -3, neck: -20, head: -20, ears: -1, bend: 7 }],
      [0.7, { y: -0.17, neck: -21, head: -21, bend: 8 }],
      [1.4, { y: -0.16, z: -0.06, pitch: -3, neck: -20, head: -20, ears: -1, bend: 7 }],
    ],
  },
  // --- coming and going ---
  {
    name: 'burrow',
    length: 1.1,
    keys: [
      [0, {}],
      [0.2, { neck: -40, head: -20, pitch: -10, fl: [0, 0.2, 0.2], y: 0.04 }],
      [0.34, { fl: [0, 0, -0.1], fr: [0, 0.2, 0.2], bury: 0.12 }],
      [0.48, { fr: [0, 0, -0.1], fl: [0, 0.2, 0.2], bury: 0.3 }],
      [1.1, { neck: -50, head: -26, pitch: -24, fl: [0, 0.1, 0], fr: [0, 0.1, 0.1], bury: 1 }],
    ],
  },
  {
    name: 'underground',
    length: 1,
    loop: true,
    keys: [
      [0, { bury: 1 }],
      [1, { bury: 1 }],
    ],
  },
  {
    name: 'emerge',
    length: 1.35,
    hit: 0.5,
    end: 0.62,
    events: [
      [0.5, 'hit'],
      [0.5, 'slam'],
    ],
    fade: 0.02,
    keys: [
      [0, { bury: 1, pitch: 34, neck: 20, jaw: 0.4 }],
      [0.38, { bury: 0.92, pitch: 44, jaw: 0.6 }],
      [0.5, { bury: 0, y: 0.34, pitch: 34, neck: 26, head: 10, jaw: 1, fore: [0.1, 0.5, 0.4, 30], ears: -1 }, 'fast'],
      [0.66, { y: 0.36, pitch: 26, neck: 20, jaw: 1, fore: [0.1, 0.4, 0.5, 0] }, 'out'],
      [0.86, { y: -0.2, pitch: -8, neck: -14, head: -6, jaw: 0.6, fore: 0 }],
      [1.35, { y: 0, pitch: 0, neck: 0, head: 0, jaw: 0, ears: 0 }],
    ],
  },
  // --- living ---
  {
    name: 'alert',
    length: 2.2,
    loop: true,
    fade: 0.1,
    keys: [
      [0, { neck: 22, head: -12, ears: 1, tail: 10 }],
      [1.1, { neck: 23, head: -12, headYaw: 5, ears: 1, tail: 11 }],
      [2.2, { neck: 22, head: -12, ears: 1, tail: 10 }],
    ],
  },
  {
    name: 'look-up',
    length: 3.4,
    loop: true,
    loose: true,
    fade: 0.3,
    keys: [
      [0, { neck: 16, head: -4, ears: 1 }],
      [0.7, { neck: 18, neckYaw: 22, headYaw: 14, ears: 1 }],
      [1.5, { neck: 17, neckYaw: 24, headYaw: 14, headRoll: -6 }],
      [2.2, { neck: 18, neckYaw: -20, headYaw: -12, headRoll: 4 }],
      [2.9, { neck: 16, neckYaw: -22, headYaw: -12 }],
      [3.4, { neck: 16, head: -4, ears: 1, neckYaw: 0, headYaw: 0, headRoll: 0 }],
    ],
  },
  {
    name: 'graze',
    length: 2.6,
    loop: true,
    fade: 0.5,
    keys: [
      [0, { low: 1, jaw: 0.1, ears: 0.2 }],
      [0.3, { low: 1, jaw: 0.4, headYaw: 6 }],
      [0.5, { jaw: 0.05, neckYaw: 4, headRoll: 5 }],
      [0.8, { jaw: 0.4 }],
      [1, { jaw: 0.05, low: 0.95, headRoll: -4 }],
      [1.35, { jaw: 0.35, neckYaw: -5 }],
      [1.6, { jaw: 0.05, headYaw: -8 }],
      [1.9, { jaw: 0.4, low: 1, ears: 0.8 }],
      [2.2, { jaw: 0.05 }],
      [2.6, { low: 1, jaw: 0.1, ears: 0.2, headYaw: 0, neckYaw: 0, headRoll: 0 }],
    ],
  },
  {
    name: 'gnaw',
    length: 1.4,
    loop: true,
    fade: 0.3,
    keys: [
      [0, { low: 1, y: -0.16, pitch: -5, jaw: 0.6, ears: -0.4 }],
      [0.18, { low: 1, jaw: 0, headRoll: 14 }],
      [0.4, { low: 0.8, jaw: 0.1, neckYaw: 12, headRoll: 18, z: -0.1 }],
      [0.62, { low: 1, jaw: 0.7, neckYaw: 0, headRoll: -8, z: 0 }],
      [0.8, { jaw: 0, headRoll: -14 }],
      [1.05, { low: 0.82, jaw: 0.15, neckYaw: -12, headRoll: -16, z: -0.1 }],
      [1.4, { low: 1, y: -0.16, pitch: -5, jaw: 0.6, ears: -0.4, neckYaw: 0, headRoll: 0, z: 0 }],
    ],
  },
  {
    name: 'drink',
    length: 1.2,
    loop: true,
    fade: 0.4,
    keys: [
      [0, { low: 0.96, jaw: 0.1 }],
      [0.3, { low: 1, jaw: 0.3 }],
      [0.6, { low: 0.96, jaw: 0.1 }],
      [0.9, { low: 1, jaw: 0.3 }],
      [1.2, { low: 0.96, jaw: 0.1 }],
    ],
  },
  {
    name: 'sniff',
    length: 1.8,
    loop: true,
    loose: true,
    fade: 0.3,
    keys: [
      [0, { low: 0.8, neckYaw: 12, ears: 0.6 }],
      [0.3, { low: 0.9, head: 4 }],
      [0.5, { low: 0.82, neckYaw: 4 }],
      [0.8, { low: 0.92, neckYaw: -6, head: -3 }],
      [1.2, { low: 0.8, neckYaw: -12 }],
      [1.8, { low: 0.8, neckYaw: 12, ears: 0.6, head: 0 }],
    ],
  },
  {
    name: 'pant',
    length: 0.36,
    loop: true,
    loose: true,
    fade: 0.3,
    keys: [
      [0, { jaw: 0.42, y: 0, neck: 4, ears: 0.3 }],
      [0.18, { jaw: 0.52, y: -0.012, neck: 3, ears: 0.3 }],
      [0.36, { jaw: 0.42, y: 0, neck: 4, ears: 0.3 }],
    ],
  },
  {
    name: 'shake',
    length: 0.9,
    keys: [
      [0, {}],
      [0.1, { headRoll: 24, neckYaw: 6, y: -0.05 }],
      [0.2, { headRoll: -26, roll: 9 }],
      [0.3, { headRoll: 26, roll: -11, twist: 10 }],
      [0.4, { headRoll: -24, roll: 11, twist: -12, tailYaw: 20 }],
      [0.5, { headRoll: 18, roll: -10, twist: 12, tailYaw: -30 }],
      [0.6, { headRoll: -8, roll: 8, twist: -9, tailYaw: 34 }],
      [0.72, { roll: -4, twist: 5, tailYaw: -24 }],
      [0.9, { headRoll: 0, neckYaw: 0, y: 0, roll: 0, twist: 0, tailYaw: 0 }],
    ],
  },
  {
    name: 'sleep',
    length: 4.4,
    loop: true,
    fade: 0.8,
    keys: [
      [
        0,
        {
          drop: 1,
          roll: 8,
          coil: 26,
          neck: -52,
          neckYaw: 34,
          head: 30,
          ears: -0.3,
          blink: 1,
          tail: -14,
          tailYaw: 42,
          fore: [-0.04, 0.05, 0.24],
          hind: [0.06, 0.05, 0.3],
        },
      ],
      [
        2.2,
        {
          drop: 0.985,
          roll: 9,
          coil: 26,
          neck: -50,
          neckYaw: 34,
          head: 30,
          ears: -0.3,
          blink: 1,
          tail: -14,
          tailYaw: 42,
          fore: [-0.04, 0.05, 0.24],
          hind: [0.06, 0.05, 0.3],
        },
      ],
      [
        4.4,
        {
          drop: 1,
          roll: 8,
          coil: 26,
          neck: -52,
          neckYaw: 34,
          head: 30,
          ears: -0.3,
          blink: 1,
          tail: -14,
          tailYaw: 42,
          fore: [-0.04, 0.05, 0.24],
          hind: [0.06, 0.05, 0.3],
        },
      ],
    ],
  },
  {
    name: 'lie',
    length: 3.6,
    loop: true,
    fade: 0.6,
    keys: [
      [0, { drop: 1, roll: 5, neck: 4, ears: 0.3, tail: -20, tailYaw: 16, fore: [-0.02, 0.05, 0.3], hind: [0.05, 0.05, 0.26] }],
      [
        1.8,
        {
          drop: 0.985,
          roll: 5,
          neck: 6,
          headYaw: 8,
          ears: 0.6,
          tail: -20,
          tailYaw: 18,
          fore: [-0.02, 0.05, 0.3],
          hind: [0.05, 0.05, 0.26],
        },
      ],
      [
        3.6,
        { drop: 1, roll: 5, neck: 4, headYaw: 0, ears: 0.3, tail: -20, tailYaw: 16, fore: [-0.02, 0.05, 0.3], hind: [0.05, 0.05, 0.26] },
      ],
    ],
  },
  {
    name: 'sit',
    length: 3,
    loop: true,
    fade: 0.45,
    keys: [
      [0, { y: -0.52, z: -0.14, pitch: 34, bend: 6, neck: -16, head: -14, ears: 0.5, tail: -16, hind: [0.05, 0, 0.18] }],
      [
        1.5,
        {
          y: -0.51,
          z: -0.14,
          pitch: 34,
          bend: 6,
          neck: -15,
          head: -14,
          headYaw: 8,
          ears: 0.8,
          tail: -16,
          tailYaw: 16,
          hind: [0.05, 0, 0.18],
        },
      ],
      [
        3,
        {
          y: -0.52,
          z: -0.14,
          pitch: 34,
          bend: 6,
          neck: -16,
          head: -14,
          headYaw: 0,
          ears: 0.5,
          tail: -16,
          tailYaw: 0,
          hind: [0.05, 0, 0.18],
        },
      ],
    ],
  },
  {
    name: 'peck',
    length: 1.1,
    loop: true,
    fade: 0.16,
    keys: [
      [0, { low: 0.7 }],
      [0.09, { low: 1, jaw: 0.4 }, 'fast'],
      [0.2, { low: 0.6, jaw: 0 }, 'out'],
      [0.36, { low: 0.62, headYaw: 14 }],
      [0.45, { low: 1, jaw: 0.4 }, 'fast'],
      [0.56, { low: 0.4, jaw: 0, headYaw: 0 }, 'out'],
      [0.8, { low: 0.1, neck: 10 }],
      [1.1, { low: 0.7, neck: 0 }],
    ],
  },
  {
    name: 'preen',
    length: 1.8,
    loop: true,
    fade: 0.25,
    keys: [
      [0, { neckYaw: 78, headYaw: 40, neck: -8, wings: 0.18 }],
      [0.3, { neck: -20, jaw: 0.3 }],
      [0.5, { neck: -8, jaw: 0 }],
      [0.8, { neck: -22, jaw: 0.3 }],
      [1, { neck: -10, jaw: 0, headRoll: 14 }],
      [1.3, { neck: -20, jaw: 0.3 }],
      [1.8, { neckYaw: 78, headYaw: 40, neck: -8, wings: 0.18, headRoll: 0, jaw: 0 }],
    ],
  },
  {
    name: 'dive',
    length: 1,
    hit: 0.72,
    end: 0.8,
    keys: [
      [0, {}],
      [0.26, { pitch: 26, y: 0.1, wings: 1, flap: 46, neck: -10 }, 'out'],
      [0.42, { pitch: -34, wings: 0.45, sweep: 34, flap: 8, neck: 10, jaw: 0.4 }],
      [
        0.72,
        { pitch: -30, wings: 0.4, sweep: 40, flap: 4, neck: 14, reach: 1, jaw: 1, fore: [0, 0, 0.3], hind: [0, 0.1, 0.4, -40] },
        'line',
      ],
      [0.84, { pitch: 14, wings: 1, sweep: 0, flap: 30, neck: 0, jaw: 0.3 }, 'out'],
      [1, { pitch: 0, y: 0, wings: 0, flap: 0, neck: 0, reach: 0, jaw: 0, fore: 0, hind: 0 }],
    ],
  },
  {
    name: 'call',
    length: 0.42,
    loose: true,
    keys: [
      [0, {}],
      [0.08, { jaw: 0.7, neck: 8, reach: 0.4 }],
      [0.2, { jaw: 0.3 }],
      [0.28, { jaw: 0.6, neck: 7 }],
      [0.42, { jaw: 0, neck: 0, reach: 0 }],
    ],
  },
]
for (const m of LIBRARY) defineMotion(m)

/** What to play for the names gameplay uses, when there is no motion by exactly that name. */
export const beastActs = new Map<string, string>([
  ['hide', 'crouch'],
  ['feint', 'charge-ready'],
  ['strike', 'bite'],
  ['snap', 'bite'],
  ['nip', 'bite'],
  ['lunge', 'bite'],
  ['grab', 'bite'],
  ['jump-bite', 'leap'],
  ['heavy', 'gore'],
  ['tusks', 'gore'],
  ['push', 'gore'],
  ['bash', 'gore'],
  ['slash', 'claw'],
  ['swipe', 'claw'],
  ['slap', 'claw'],
  ['cut', 'claw'],
  ['smash', 'slam'],
  ['pound', 'slam'],
  ['quake', 'slam'],
  ['plunge', 'slam'],
  ['heave', 'slam'],
  ['crack', 'slam'],
  ['buck', 'kick'],
  ['rear', 'slam'],
  ['lash', 'thrash'],
  ['spin', 'thrash'],
  ['sweep', 'tail-sweep'],
  ['tail', 'tail-sweep'],
  ['rush', 'charge'],
  ['rush-ready', 'charge-ready'],
  ['pounce', 'leap'],
  ['jump', 'leap'],
  ['shoot', 'spit'],
  ['breath', 'spit'],
  ['spray', 'spit'],
  ['cast', 'roar'],
  ['conduct', 'roar'],
  ['summon', 'brood'],
  ['notice', 'alert'],
  ['taunt', 'roar'],
  ['rally', 'howl'],
  ['bark', 'call'],
  ['awaken', 'roar'],
  ['eat', 'graze'],
  ['feed', 'graze'],
  ['forage', 'sniff'],
  ['search', 'sniff'],
  ['track', 'sniff'],
  ['rest', 'lie'],
  ['lie-down', 'lie'],
  ['collapse', 'death'],
  ['dead', 'death'],
  ['spent', 'pant'],
  ['dazed', 'stagger'],
  ['crash', 'stagger'],
  ['stunned', 'stagger'],
  ['hurt', 'hit'],
  ['cower', 'crouch'],
  ['stalk', 'crouch'],
  ['startle', 'alert'],
  ['guard', 'brace'],
  ['windup', 'charge-ready'],
])
const HINTS: [RegExp, string][] = [
  [/^hop/, 'hop'],
  [/bite|snap|nip|maw|chomp/, 'bite'],
  [/claw|swipe|slash|cut|slap|rake/, 'claw'],
  [/slam|stomp|pound|quake|smash/, 'slam'],
  [/roar|howl|cry|call|scream/, 'roar'],
  [/spit|spray|shoot|breath|vomit/, 'spit'],
  [/leap|jump|pounce/, 'leap'],
  [/ready$|prepare|coil/, 'charge-ready'],
  [/rush|charge/, 'charge'],
  [/tail|sweep/, 'tail-sweep'],
]
/** The motion for an act, looked up for this creature first: `<look>/<name>`. */
export function findMotion(name: string, look = ''): Motion | null {
  const known = motions.get(`${look}/${name}`) ?? motions.get(name) ?? motions.get(beastActs.get(name) ?? '')
  if (known) return known
  for (const [r, to] of HINTS) if (r.test(name)) return motions.get(to) ?? null
  return null
}
