import type { Builder, PartOptions } from '../geo/builder.ts'
import { glyphs } from '../geo/glyphs.ts'
import { spline, type V2, type V3 } from '../geo/shapes.ts'
import { defineWeapon, mark, type WeaponContext } from './define.ts'
import { blade, type Guard, gem, grip, guard, type Pommel, pommel, tassel, type Wrap } from './parts.ts'

interface SwordShape {
  /** Half width at `t`, one number or [edge side, back side]. */
  width: (t: number) => number | V2
  thick: number
  /** How fast it thins toward the tip. */
  thin?: number
  bend?: (t: number, l: number) => number
  single?: boolean
  fuller?: { wide: number; deep: number; until: number; from?: number }
  stops?: number[]
  guard: Guard[]
  span: number
  pommel: Pommel[]
  wrap?: Wrap[]
  /** Radius of the grip. */
  grip?: number
  extra?: (b: Builder, c: WeaponContext, y0: number, y1: number) => void
}

/** Rounds a width to a point: full until `from`, then a curve down to nothing. `sharp` 1 is straight, 2 is round. */
const point = (t: number, from: number, sharp = 1.6) => (t < from ? 1 : Math.max(0, 1 - ((t - from) / (1 - from)) ** sharp))

const shapes: Record<string, { about: string; shape: SwordShape; length?: number; metal?: string; trim?: string }> = {
  straight: {
    about: 'A straight, double-edged blade with a long groove and a cross guard.',
    shape: {
      width: (t) => 0.026 * (1 - 0.3 * t) * point(t, 0.84, 1.5),
      thick: 0.0052,
      fuller: { wide: 0.34, deep: 0.5, until: 0.66 },
      guard: ['cross', 'curved'],
      span: 0.105,
      pommel: ['wheel', 'pear'],
      wrap: ['leather', 'cord'],
    },
  },
  broad: {
    about: 'A wide cutting blade with a rounded tip and a short guard.',
    length: 0.9,
    shape: {
      width: (t) => 0.0315 * (1 - 0.14 * t) * point(t, 0.88, 2.2),
      thick: 0.0052,
      fuller: { wide: 0.46, deep: 0.55, until: 0.82 },
      guard: ['short', 'curved'],
      span: 0.06,
      pommel: ['lobed', 'cap'],
      wrap: ['leather', 'wire'],
    },
  },
  leaf: {
    about: 'A leaf-shaped blade that swells before the point.',
    length: 0.78,
    shape: {
      width: (t) => 0.021 * (1 + 0.75 * Math.exp(-(((t - 0.62) / 0.23) ** 2)) + 0.3 * Math.exp(-((t / 0.07) ** 2))) * point(t, 0.72, 1.9),
      thick: 0.0062,
      guard: ['crescent', 'short'],
      span: 0.056,
      pommel: ['ball', 'cap'],
      wrap: ['bare', 'leather'],
    },
  },
  curved: {
    about: 'A slim single-edged blade that sweeps back.',
    length: 1,
    shape: {
      width: (t) =>
        t > 0.94
          ? [0.0155 * (1 - ((t - 0.94) / 0.06) ** 1.4), 0.0125 * (1 - ((t - 0.94) / 0.06) ** 3)]
          : [0.0155 - t * 0.002, 0.0125 - t * 0.002],
      thick: 0.0044,
      thin: 0.25,
      single: true,
      bend: (t, l) => 0.062 * l * t * t,
      fuller: { wide: 0.2, deep: 0.45, until: 0.72 },
      guard: ['disc', 'disc', 'swept'],
      span: 0.038,
      pommel: ['cap', 'cap', 'ring'],
      wrap: ['cord', 'leather'],
    },
  },
  falchion: {
    about: 'A heavy chopping blade, widest near its clipped tip.',
    length: 0.86,
    shape: {
      width: (t) => [
        0.021 * (1 + 0.95 * t ** 2.2) * point(t, 0.9, 2),
        0.013 * (1 + 0.5 * t) * (t > 0.74 ? Math.max(0.02, 1 - ((t - 0.74) / 0.26) ** 1.1) : 1),
      ],
      thick: 0.0048,
      single: true,
      bend: (t, l) => 0.05 * l * t * t,
      fuller: { wide: 0.16, deep: 0.4, until: 0.66 },
      guard: ['curved', 'swept', 'cross'],
      span: 0.075,
      pommel: ['cap', 'wheel', 'lobed'],
      wrap: ['leather', 'cord'],
    },
  },
  rapier: {
    about: 'A long, narrow thrusting blade behind a swept guard.',
    length: 1.16,
    shape: {
      width: (t) => 0.0118 * (1 - 0.55 * t) * point(t, 0.94, 1.2),
      thick: 0.0052,
      fuller: { wide: 0.4, deep: 0.35, until: 0.3 },
      guard: ['swept'],
      span: 0.105,
      pommel: ['pear', 'ball'],
      wrap: ['wire', 'leather'],
      grip: 0.0125,
    },
  },
  hooked: {
    about: 'A straight neck that opens into a sickle-shaped edge.',
    length: 0.74,
    metal: 'bronze',
    shape: {
      width: (t) =>
        t < 0.34
          ? 0.0125
          : [0.0125 + 0.024 * Math.sin(Math.min(1, (t - 0.34) / 0.5) * Math.PI * 0.62) * point(t, 0.86, 1.6), 0.0125 * point(t, 0.86, 1.4)],
      thick: 0.0056,
      bend: (t, l) => (t < 0.32 ? 0 : -Math.sin(((t - 0.32) / 0.68) * Math.PI * 0.86) * 0.13 * l + 0.05 * l * ((t - 0.32) / 0.68) ** 2),
      single: true,
      guard: ['none', 'short'],
      span: 0.04,
      pommel: ['cap', 'ball'],
      wrap: ['bare', 'leather'],
    },
  },
  jagged: {
    about: 'Barbed black iron with a glowing seam. For villains.',
    length: 1.12,
    metal: 'iron',
    trim: 'iron',
    shape: {
      // Hooked barbs that point back toward the hand, staggered from side to side.
      width: (t) => {
        const barb = (shift: number) => {
          const step = (t * 5 + shift) % 1
          return t > 0.03 && t < 0.86 ? 0.021 * (1 - step) ** 2.2 * (1 - t * 0.4) : 0
        }
        const core = 0.0225 * (1 - 0.3 * t) * point(t, 0.8, 1.15)
        return [core + barb(0), core + barb(0.5)]
      },
      stops: Array.from({ length: 11 }, (_, i) => [i / 10 - 0.0012, i / 10 + 0.0012])
        .flat()
        .filter((t) => t > 0 && t < 0.86),
      thick: 0.0075,
      guard: ['wings', 'crescent'],
      span: 0.12,
      pommel: ['spike'],
      wrap: ['leather'],
      extra: (b, c, y0, y1) => {
        const l = y1 - y0
        for (const s of [-1, 1])
          b.sweep(
            Array.from({ length: 12 }, (_, i): V3 => [s * 0.0066, y0 + l * (0.03 + (i / 11) * 0.72), Math.sin(i * 2.1) * 0.0035]),
            [
              [-0.0022, 0],
              [0, -0.0035],
              [0.0022, 0],
              [0, 0.0035],
            ],
            { surface: 'crystal', tint: c.magic, glow: 0.75, size: (t) => 1.1 - t * 0.8, bevel: 0, up: [1, 0, 0] },
          )
        b.anchor('light', [0, y0 + l * 0.35, 0], { color: c.magic, power: 0.15 })
      },
    },
  },
  crystal: {
    about: 'A blade grown from one crystal, held in metal claws.',
    metal: 'crystal',
    trim: 'gold',
    shape: {
      width: (t) => (0.03 * (1 - 0.25 * t) + (t > 0.3 && t < 0.32 ? 0.006 : 0)) * point(t, 0.76, 1.05),
      stops: [0.299, 0.301, 0.319, 0.321],
      thick: 0.0105,
      guard: ['wings', 'crescent'],
      span: 0.1,
      pommel: ['spike', 'pear'],
      wrap: ['wire', 'leather'],
      extra: (b, c, y0, y1) => {
        for (const s of [-1, 1])
          for (const z of [-1, 1])
            b.tube(
              spline(
                [
                  [s * 0.006, y0 - 0.02, z * 0.012],
                  [s * 0.0145, y0 + 0.03, z * 0.02],
                  [s * 0.0065, y0 + 0.1, z * 0.0155],
                ],
                9,
              ),
              (t) => 0.004 - t * 0.0028,
              { surface: c.trim, sides: 7 },
            )
        b.anchor('light', [0, y0 + (y1 - y0) * 0.4, 0], { color: c.magic, power: 0.25 })
      },
    },
  },
  energy: {
    about: 'A plain machined hilt with a blade of light.',
    trim: 'steel',
    shape: {
      width: (t) => 0.0125 * point(t, 0.95, 2.4),
      thick: 0.0125,
      guard: ['none'],
      span: 0.03,
      pommel: ['cap'],
      wrap: ['bare'],
      grip: 0.0175,
    },
  },
}

const bladeLook = (c: WeaponContext, style: string) =>
  style === 'crystal'
    ? { surface: 'crystal', tint: c.magic, glow: 0.24 }
    : style === 'energy'
      ? { surface: 'crystal', tint: c.magic, glow: 1 }
      : { surface: c.metal }

/** Where the parts of a sword are along Y: the handle from `low` to `top`, and the blade from `y0` to `y1`. */
function measure(c: WeaponContext, s: SwordShape, scale: number, two: boolean) {
  const r = (s.grip ?? 0.0142) * (two ? 1.12 : 1) * Math.min(1.25, 0.8 + scale * 0.2)
  const handle = two ? 0.13 + 0.12 * Math.min(1.6, scale) : 0.108
  const top = 0.05 + (two ? 0.012 : 0)
  const low = top - handle
  const pr = r * 1.72
  const y0 = top + 0.022 * scale
  const y1 = low - pr * 1.7 + c.length
  return { r, handle, top, low, pr, y0, y1, l: y1 - y0 }
}

function sword(b: Builder, c: WeaponContext, style: string, s: SwordShape, scale: number, two: boolean) {
  const { r, handle, top, low, pr, y0, y1, l } = measure(c, s, scale, two)
  const pick = <T>(list: readonly T[]): T => b.rng.pick(list)
  const [g, p, w] = [pick(s.guard), pick(s.pommel), pick(s.wrap ?? (['leather'] as Wrap[]))]
  const jewel = c.ornament > 0.62 ? c.magic : undefined
  const k = scale
  if (style === 'energy') {
    b.use({ surface: 'steel', bevel: 0.0015 }, () => {
      b.lathe(
        [
          [0.015, low - 0.03],
          [0.0185, low - 0.024],
          [0.0185, low + 0.0],
          [0.016, low + 0.008],
          [0.016, top - 0.02],
          [0.0195, top - 0.012],
          [0.0195, top + 0.014],
          [0.0165, y0 + 0.006],
          [0.0125, y0 + 0.004],
        ],
        { segments: 18 },
      )
      for (let i = 0; i < 6; i++)
        b.group({ turn: (i / 6) * Math.PI * 2 }, () =>
          b.box([0.004, handle * 0.62, 0.006], { at: [0.0165, (low + top) / 2 - 0.012, 0], surface: 'rubber', bevel: 0.001 }),
        )
      b.box([0.006, 0.02, 0.009], { at: [0, top - 0.002, -0.0195], surface: 'paint', tint: '#b5402f', bevel: 0.001 })
    })
    b.anchor('light', [0, y0 + l * 0.4, 0], { color: c.magic, power: 0.45 })
  } else {
    grip(b, low, top, r, { wrap: w, tint: c.color, metal: c.trim, wood: c.wood, swell: two ? 0.04 : 0.12 })
    pommel(b, p, low, pr, c.trim, jewel)
    guard(b, g, top + 0.012, s.span * (0.6 + 0.4 * k) * (two ? 1.12 : 1), c.trim, { jewel })
  }
  blade(b, {
    from: y0 - 0.012,
    to: y1,
    width: (t) => {
      const v = s.width(t)
      return typeof v === 'number' ? v * k : [v[0] * k, v[1] * k]
    },
    thick: (t) =>
      s.thick *
      (0.7 + 0.3 * k) *
      (style === 'energy' ? point(t, 0.95, 2.4) : 1 - (s.thin ?? 0.45) * t) *
      (t > 0.96 ? 1 - ((t - 0.96) / 0.04) * 0.7 : 1),
    bend: s.bend ? (t) => (s.bend as (t: number, l: number) => number)(t, l) : undefined,
    single: s.single,
    fuller: s.fuller,
    stops: s.stops,
    rows: style === 'energy' ? 12 : 24,
    ...bladeLook(c, style),
  })
  s.extra?.(b, c, y0, y1)
  // Runes down the groove, brighter on grander weapons.
  if (c.ornament > 0.45 && s.fuller && !['energy', 'crystal', 'jagged'].includes(style)) {
    const at = s.width(0.2) as number | V2
    const half = (typeof at === 'number' ? at : (at[0] + at[1]) / 2) * k
    const long = l * (s.fuller.until - 0.16)
    const x = s.thick * (0.7 + 0.3 * k) * (1 - s.fuller.deep) * 0.94
    const count = Math.round(long / (half * 1.15))
    for (const side of [-1, 1])
      b.group({ at: [side * x, y0 + l * 0.08 + long / 2, s.single ? half * 0.3 : 0], turn: [0, (side * Math.PI) / 2, 0] }, () => {
        if (!s.bend)
          glyphs(b, {
            width: half * 0.72,
            height: long,
            columns: 1,
            rows: count,
            raise: 0.0009,
            surface: c.ornament > 0.75 ? 'crystal' : c.trim,
            tint: c.ornament > 0.75 ? c.magic : '#ffffff',
            glow: c.ornament > 0.75 ? 0.5 : 0,
            stroke: 0.1,
          })
      })
  }
  if (c.ornament > 0.8 && p === 'ring') tassel(b, [0, low - pr * 1.8, 0], 0.12, c.color)
  const mid = s.bend?.(1, l) ?? 0
  mark(b, [0, y0, 0], [0, y1, mid], two ? [0, low + 0.045, 0] : undefined)
}

/** Blades that are carried bare: one is light and the other wouldn't come out again. */
const BARE = new Set(['energy', 'hooked'])

/**
 * A leather case with metal at both ends. Everywhere it is as wide as the
 * widest part of the blade that has to slide through, so a leaf-shaped sword
 * gets a broad one.
 */
function scabbard(b: Builder, c: WeaponContext, s: SwordShape, scale: number, two: boolean) {
  const { y0, l } = measure(c, s, scale, two)
  const rows = 16
  const turns = Array.from({ length: 32 }, (_, i) => Math.sign((s.bend?.((i + 1) / 32, l) ?? 0) - (s.bend?.(i / 32, l) ?? 0)))
  // A wavy blade slides into a straight case. One that curves only one way has a case that curves with it.
  const wavy = turns.filter((d, i) => i > 0 && d * turns[i - 1] < 0).length > 1
  const bend = (t: number) => (wavy ? 0 : (s.bend?.(Math.min(1, Math.max(0, t)), l) ?? 0))
  const wide: V2[] = []
  let [front, back] = [0, 0]
  for (let i = rows; i >= 0; i--) {
    for (let j = i === rows ? 0 : 5; j >= 0; j--) {
      const t = (i + j / 6) / rows
      const w = s.width(t)
      const [f, k] = typeof w === 'number' ? [w, w] : w
      const off = wavy ? (s.bend?.(t, l) ?? 0) : 0
      front = Math.max(front, f * scale - off)
      back = Math.max(back, k * scale + off)
    }
    wide[i] = [front, back]
  }
  const thick = s.thick * (0.7 + 0.3 * scale) + 0.0035
  const sides = b.level === 0 ? 18 : b.level === 1 ? 10 : 6
  /** The outline at `t` from the mouth, 0, to the tip, 1, standing `out` meters off the blade. */
  const ring = (t: number, out: number): V3[] => {
    const at = Math.min(1, Math.max(0, t)) * rows
    const i = Math.min(rows - 1, Math.floor(at))
    const [f, k] = [wide[i][0] + (wide[i + 1][0] - wide[i][0]) * (at - i), wide[i][1] + (wide[i + 1][1] - wide[i][1]) * (at - i)]
    const mid = bend(t)
    return Array.from({ length: sides }, (_, n): V3 => {
      const a = (n / sides) * Math.PI * 2
      // Flat sides and round edges.
      const x = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.7
      return [x * (thick + out), y0 + 0.006 + l * t, Math.sin(a) * ((Math.sin(a) < 0 ? f : k) + out) + mid]
    })
  }
  const shell = (from: number, to: number, out: (u: number) => number, look: PartOptions, n = 8) => {
    const count = Math.max(2, b.level === 0 ? n : Math.ceil(n / 2))
    b.loft(
      Array.from({ length: count + 1 }, (_, i) => ring(from + ((to - from) * i) / count, out(i / count))),
      { crease: 40, bevel: 0, ...look },
    )
  }
  const wall = 0.0032 * (0.8 + 0.2 * scale)
  const cm = 0.01 / l
  shell(0, 1 + cm * 0.6, () => wall, { surface: 'leather', tint: c.color }, rows)
  // The mouth and the tip take the knocks. A lip keeps the guard from wearing the leather.
  const metal: PartOptions = { surface: c.trim }
  shell(-cm * 0.2, cm * 4.6, (u) => wall + (u < 0.14 || u > 0.86 ? 0.0034 : 0.0016), metal, 14)
  shell(1 - cm * 7.5, 1 + cm * 1.1, (u) => wall + (u < 0.1 ? 0.0032 : 0.0016), metal, 10)
  // In the middle of the tip, which has more on one side if the blade does.
  const end = bend(1) + (wide[rows][1] - wide[rows][0]) / 2
  b.ball(wall * 2.1, { at: [0, y0 + 0.006 + l * (1 + cm * 1.4), end], ...metal })
  // Two rings for the straps, and the straps that wrap around under them.
  for (const t of [cm * 7.5, cm * 19]) {
    if (t > 0.62) continue
    shell(
      t - cm * 1.1,
      t + cm * 1.1,
      (u) => wall + 0.0026 * Math.sin(Math.PI * Math.min(0.9, Math.max(0.1, u))),
      { surface: 'leather', tint: '#2c211b' },
      6,
    )
    const i = Math.round(t * rows)
    b.ring(0.0085, 0.0016, { at: [0, y0 + 0.006 + l * t, bend(t) + wide[i][1] + wall + 0.009], turn: [0, 0, Math.PI / 2], ...metal })
  }
  // Finer ones have a line of metal down the middle of each side, and a stone at the mouth.
  if (c.ornament > 0.45)
    for (const side of [-1, 1])
      b.tube(
        Array.from({ length: 12 }, (_, i): V3 => {
          const t = cm * 24 + (1 - cm * 34) * (i / 11)
          return [side * (thick + wall), y0 + 0.006 + l * t, bend(t)]
        }),
        (t) => 0.0021 * (1 - 0.4 * t),
        { ...metal, sides: 5 },
      )
  if (c.ornament > 0.7)
    for (const side of [-1, 1])
      gem(b, [side * (thick + wall + 0.001), y0 + 0.006 + l * cm * 2.3, 0], 0.0065, [side, 0, 0], c.magic, 0.25, c.trim)
}

for (const [style, d] of Object.entries(shapes))
  defineWeapon({
    type: 'sword',
    style,
    about: d.about,
    hands: 1,
    length: d.length ?? 0.98,
    metal: d.metal,
    trim: d.trim,
    build: (b, c) => sword(b, c, style, d.shape, 1, c.long),
    sheath: BARE.has(style) ? undefined : (b, c) => scabbard(b, c, d.shape, 1, c.long),
  })

// Greatswords share the shapes that scale well, and add two of their own.
const great: Record<string, { about: string; shape: SwordShape; scale: number; metal?: string; trim?: string }> = {
  straight: {
    about: 'A long war sword with side lugs above a wide guard.',
    scale: 1.5,
    shape: {
      ...shapes.straight.shape,
      span: 0.15,
      extra: (b, c, y0) => {
        b.box([0.0115, 0.13, 0.05], { at: [0, y0 + 0.055, 0], surface: 'leather', tint: c.color, bevel: 0.004 })
        for (const s of [-1, 1])
          b.extrude(
            [
              [0, -0.013],
              [0.036, 0.012],
              [0.03, 0.018],
              [0, 0.016],
            ].map(([z, y]): V2 => [z * s, y]),
            0.008,
            { at: [0, y0 + 0.14, s * 0.032], turn: -Math.PI / 2, surface: 'steel', bevel: 0.002 },
          )
      },
    },
  },
  slab: {
    about: 'An enormous plain slab of iron, more weight than edge.',
    scale: 1,
    metal: 'iron',
    trim: 'iron',
    shape: {
      width: (t) => (t > 0.86 ? [0.112 * (1 - ((t - 0.86) / 0.14) ** 1.05 * 0.98), 0.095] : [0.112, 0.095]),
      thick: 0.0135,
      thin: 0.1,
      single: true,
      stops: [0.86],
      fuller: { wide: 0.3, deep: 0.35, until: 0.7, from: 0.06 },
      guard: ['short'],
      span: 0.1,
      pommel: ['cap', 'ring'],
      wrap: ['leather', 'cord'],
      grip: 0.017,
      extra: (b, c, y0, y1) => {
        const l = y1 - y0
        for (const s of [-1, 1]) {
          for (const t of [0.045, 0.79]) b.box([0.004, 0.02, 0.17], { at: [s * 0.0135, y0 + l * t, 0], surface: c.trim, bevel: 0.0015 })
          for (let i = 0; i < 2; i++)
            for (const z of [-0.055, 0.06]) b.stud([s * 0.0135, y0 + l * (0.045 + i * 0.745), z], [s, 0, 0], 0.0085)
        }
      },
    },
  },
  wave: {
    about: 'A flame-shaped blade that ripples along both edges.',
    scale: 1.4,
    shape: {
      width: (t) => (0.026 * (1 - 0.35 * t) + 0.0042 * Math.sin(t * Math.PI * 17) * Math.min(1, t * 8)) * point(t, 0.88, 1.4),
      stops: Array.from({ length: 52 }, (_, i) => (i + 0.5) / 52),
      thick: 0.0055,
      fuller: { wide: 0.3, deep: 0.45, until: 0.4 },
      guard: ['cross', 'curved'],
      span: 0.15,
      pommel: ['pear', 'wheel'],
      wrap: ['leather', 'wire'],
    },
  },
  curved: { about: 'A field blade as tall as its owner.', scale: 1.55, shape: { ...shapes.curved.shape, span: 0.042 } },
  jagged: {
    about: 'A barbed executioner’s blade with a burning seam.',
    scale: 1.75,
    metal: 'iron',
    trim: 'iron',
    shape: { ...shapes.jagged.shape, span: 0.13 },
  },
  crystal: {
    about: 'A greatsword of living crystal.',
    scale: 1.8,
    metal: 'crystal',
    trim: 'gold',
    shape: { ...shapes.crystal.shape, span: 0.11 },
  },
}
for (const [style, d] of Object.entries(great))
  defineWeapon({
    type: 'greatsword',
    style,
    about: d.about,
    hands: 2,
    length: style === 'slab' ? 1.85 : 1.7,
    metal: d.metal,
    trim: d.trim,
    build: (b, c) => sword(b, c, style, d.shape, d.scale, true),
  })

const small: Record<string, { about: string; shape: SwordShape; metal?: string; trim?: string }> = {
  straight: {
    about: 'A double-edged dagger with a small cross guard.',
    shape: {
      width: (t) => 0.0165 * (1 - 0.35 * t) * point(t, 0.6, 1.25),
      thick: 0.0042,
      fuller: { wide: 0.3, deep: 0.4, until: 0.5 },
      guard: ['cross', 'curved'],
      span: 0.045,
      pommel: ['wheel', 'ball'],
      wrap: ['leather', 'wire'],
    },
  },
  leaf: {
    about: 'A broad leaf-bladed dagger.',
    shape: {
      width: (t) => 0.015 * (1 + 0.85 * Math.exp(-(((t - 0.5) / 0.24) ** 2))) * point(t, 0.6, 1.7),
      thick: 0.0046,
      guard: ['crescent', 'short'],
      span: 0.034,
      pommel: ['cap', 'lobed'],
      wrap: ['bare', 'cord'],
    },
  },
  curved: {
    about: 'A hunting knife with a curved edge.',
    shape: {
      width: (t) => [0.0145 * point(t, 0.62, 1.9), 0.0105 * (t > 0.6 ? 1 - ((t - 0.6) / 0.4) ** 1.3 * 1.05 : 1)],
      thick: 0.0032,
      single: true,
      bend: (t, l) => 0.09 * l * t * t,
      guard: ['short', 'none'],
      span: 0.022,
      pommel: ['cap'],
      wrap: ['bare', 'leather', 'cord'],
    },
  },
  ritual: {
    about: 'A rippling blade with a gem in the guard.',
    shape: {
      width: (t) => 0.0165 * (1 - 0.45 * t) * point(t, 0.86, 1.4),
      stops: Array.from({ length: 26 }, (_, i) => (i + 0.5) / 26),
      thick: 0.0048,
      bend: (t, l) => 0.026 * l * Math.sin(t * Math.PI * 5) * Math.min(1, t * 5),
      guard: ['wings', 'crescent'],
      span: 0.05,
      pommel: ['pear', 'spike'],
      wrap: ['wire'],
      extra: (b, c, y0) => {
        for (const s of [-1, 1]) gem(b, [s * 0.009, y0 - 0.012, 0], 0.0095, [s, 0, 0], c.magic, 0.4, c.trim)
      },
    },
  },
  needle: {
    about: 'A narrow spike for gaps in armor.',
    shape: {
      width: (t) => 0.0068 * (1 - 0.86 * t),
      thick: 0.0058,
      thin: 0.85,
      guard: ['short', 'disc'],
      span: 0.03,
      pommel: ['ball', 'cap'],
      wrap: ['wire', 'leather'],
    },
  },
}
for (const [style, d] of Object.entries(small))
  defineWeapon({
    type: 'dagger',
    style,
    about: d.about,
    hands: 1,
    length: 0.36,
    metal: d.metal,
    trim: d.trim,
    build: (b, c) => sword(b, c, style, d.shape, 0.92, false),
    sheath: (b, c) => scabbard(b, c, d.shape, 0.92, false),
  })
