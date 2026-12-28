import { hypot } from '@gf/core'
import type { Builder } from '../geo/builder.ts'
import { ngon, rect, spline2, type V2, type V3 } from '../geo/shapes.ts'
import { emblems } from '../props/cloth.ts'
import { defineWeapon, type WeaponContext } from './define.ts'
import { gem } from './parts.ts'

// Shields face -Z. The grip is behind the middle, at the origin.

const fields: [string, string][] = [
  ['#8f3b2e', '#e8d9b4'],
  ['#2f5470', '#e2c56a'],
  ['#4b5f35', '#e8d9b4'],
  ['#5a3f63', '#d9b45a'],
  ['#c9a04a', '#5a2f2a'],
  ['#33363c', '#c9d2d8'],
  ['#d8cdb4', '#8f3b2e'],
]

/** The handle and forearm strap behind a shield whose inside is `gap` in front of the hand. */
function holds(b: Builder, c: WeaponContext, gap: number, wide: number) {
  b.tube(
    [
      [0, -0.075, -gap],
      [0, -0.055, 0],
      [0, 0.055, 0],
      [0, 0.075, -gap],
    ],
    0.0105,
    { surface: 'iron', sides: 8 },
  )
  b.tube(
    [
      [0, -0.05, 0],
      [0, 0.05, 0],
    ],
    0.0145,
    { surface: 'leather', tint: c.color, sides: 10 },
  )
  const strap = Array.from({ length: 9 }, (_, i): V3 => [wide * 0.45, (i / 8 - 0.5) * 0.17, -gap + Math.sin((i / 8) * Math.PI) * 0.1])
  b.sweep(strap, rect(0.05, 0.004), { up: [0, 0, 1], surface: 'leather', tint: c.color, bevel: 0.001 })
  b.anchor('grip', [0, 0, 0], { dir: [0, 1, 0] })
  b.anchor('attach', [wide * 0.45, 0, -gap + 0.08], { name: 'forearm' })
}

function boss(b: Builder, r: number, z: number, metal: string, spike = false) {
  b.group({ at: [0, 0, z], turn: [-Math.PI / 2, 0, 0] }, () => {
    b.lathe(
      [
        [r * 1.45, 0],
        [r * 1.45, 0.004],
        [r * 1.02, 0.006],
        [r * 0.98, r * 0.3],
        [r * 0.78, r * 0.66],
        [r * 0.4, r * 0.88],
        ...(spike
          ? ([
              [r * 0.22, r * 1.0],
              [0.0005, r * 1.9],
            ] as V2[])
          : ([[0, r * 0.94]] as V2[])),
      ],
      { surface: metal, segments: 24, caps: false, bevel: 0.0015 },
    )
    for (let i = 0; i < 8; i++)
      b.stud([Math.cos((i / 8) * Math.PI * 2) * r * 1.24, 0.004, Math.sin((i / 8) * Math.PI * 2) * r * 1.24], [0, 1, 0], 0.0062)
  })
}

defineWeapon({
  type: 'shield',
  style: 'round',
  about: 'Planks with a rawhide rim and a metal boss.',
  hands: 1,
  length: 0.84,
  trim: 'iron',
  build(b, c) {
    const r = c.length / 2
    const z = -0.062
    const count = 7
    const [field, second] = b.rng.pick(fields)
    const pattern = b.rng.pick(['quarters', 'spiral', 'ring', 'plain'])
    b.use({ surface: 'wood', bevel: 0.003 })
    for (let i = 0; i < count; i++) {
      const x0 = -r + (i / count) * r * 2 + 0.0008
      const x1 = -r + ((i + 1) / count) * r * 2 - 0.0008
      const at = (x: number, s: number): V2 => [x, s * Math.sqrt(Math.max(0, r * r - x * x))]
      const steps = b.level === 0 ? 5 : 2
      const line: V2[] = [
        ...Array.from({ length: steps + 1 }, (_, k) => at(x0 + ((x1 - x0) * k) / steps, -1)),
        ...Array.from({ length: steps + 1 }, (_, k) => at(x1 - ((x1 - x0) * k) / steps, 1)),
      ].filter((p, k, all) => hypot(p[0] - all[(k + 1) % all.length][0], p[1] - all[(k + 1) % all.length][1]) > 5e-4)
      b.extrude(line, 0.011, { at: [0, 0, z], surface: 'wood', tint: pattern === 'plain' ? '#ffffff' : field, crease: 30 })
    }
    // Paint sits just above the boards.
    const front = z - 0.0066
    const wedge = (a0: number, a1: number, twist = 0): V2[] => {
      const n = 9
      const p = (k: number, a: number): V2 => [Math.cos(a) * k, Math.sin(a) * k]
      return [
        ...Array.from({ length: n }, (_, i) => p(r * 0.18 + (r * 0.79 * i) / (n - 1), a0 + (twist * i) / (n - 1))),
        ...Array.from({ length: n }, (_, i) => p(r * 0.97, a0 + twist + ((a1 - a0) * i) / (n - 1))),
        ...Array.from({ length: n }, (_, i) => p(r * 0.97 - (r * 0.79 * i) / (n - 1), a1 + twist - (twist * i) / (n - 1))),
      ]
    }
    if (pattern === 'quarters')
      for (const q of [0, 1])
        b.extrude(wedge(q * Math.PI, q * Math.PI + Math.PI / 2), 0.0016, { at: [0, 0, front], surface: 'wood', tint: second, bevel: 0 })
    if (pattern === 'spiral')
      for (let q = 0; q < 4; q++)
        b.extrude(wedge((q * Math.PI) / 2, (q * Math.PI) / 2 + 0.5, 1.1), 0.0016, {
          at: [0, 0, front],
          surface: 'wood',
          tint: second,
          bevel: 0,
        })
    if (pattern === 'ring')
      b.extrude(ngon(r * 0.8, 40), 0.0016, { at: [0, 0, front], holes: [ngon(r * 0.56, 40)], surface: 'wood', tint: second, bevel: 0 })
    b.sweep(
      ngon(r + 0.001, b.segments(48)).map(([x, y]): V3 => [x, y, z]),
      rect(0.012, 0.021),
      {
        loop: true,
        up: [0, 0, 1],
        surface: c.ornament > 0.5 ? c.trim : 'leather',
        tint: c.ornament > 0.5 ? '#ffffff' : c.color,
        bevel: 0.0035,
      },
    )
    for (let i = 0; i < 20; i++)
      b.stud([Math.cos((i / 20) * Math.PI * 2) * r * 0.955, Math.sin((i / 20) * Math.PI * 2) * r * 0.955, front], [0, 0, -1], 0.0055)
    boss(b, 0.073, front, c.trim)
    for (const y of [-0.45, 0.45]) b.box([r * 1.7, 0.042, 0.011], { at: [0, y * r, z + 0.011], surface: 'wood' })
    holds(b, c, 0.055, r * 0.75)
  },
})

/** A curved plate shield from its half width at each height. `y` runs from 0 at the bottom to 1 at the top. */
function plateShield(
  b: Builder,
  c: WeaponContext,
  o: {
    half: (y: number) => number
    top?: (x: number) => number
    curve: number
    surface: string
    field: string
    sign: string
    mark?: string
    size?: number
    rise?: number
  },
) {
  const h = c.length
  const n = b.level === 0 ? 20 : 7
  const m = b.level === 0 ? 14 : 6
  const W = Math.max(...Array.from({ length: 21 }, (_, i) => o.half(i / 20)))
  const depth = (x: number, y: number) => -0.075 + o.curve * (x / W) ** 2 + 0.02 * ((y - 0.5) * 2) ** 2
  const low = -h * 0.54
  const at = (u: number, t: number, out: number, shrink = 0): V3 => {
    const w = Math.max(0.0006, o.half(t) - shrink)
    const x = u * w
    return [x, low + t * h + (o.top?.(x / W) ?? 0) * t ** 3 * h, depth(x, t) - out]
  }
  const sheet = (out: number, shrink: number, from = 0, to = 1) =>
    Array.from({ length: n + 1 }, (_, i) =>
      Array.from({ length: m + 1 }, (_, j) => at((j / m) * 2 - 1, from + ((to - from) * i) / n, out, shrink)),
    )
  // Rows run up and columns run to the right, so the front needs reversing to face -Z.
  b.grid(
    sheet(0.008, 0).map((r) => [...r].reverse()),
    { surface: o.surface, tint: o.field, crease: 180 },
  )
  b.grid(sheet(-0.004, 0), { surface: 'wood', crease: 180 })
  const edge: V3[] = [
    ...Array.from({ length: n + 1 }, (_, i) => at(1, i / n, 0.002)),
    ...Array.from({ length: m - 1 }, (_, j) => at(1 - ((j + 1) / m) * 2, 1, 0.002)),
    ...Array.from({ length: n + 1 }, (_, i) => at(-1, 1 - i / n, 0.002)),
  ]
  const line = edge.filter((p, i) => i === 0 || hypot(p[0] - edge[i - 1][0], p[1] - edge[i - 1][1], p[2] - edge[i - 1][2]) > 0.004)
  b.sweep(line, rect(0.02, 0.022), { loop: true, up: [0, 0, 1], surface: c.trim, bevel: 0.0045, crease: 60 })
  const sign = o.mark ? emblems[o.mark]?.() : undefined
  if (sign) {
    const s = o.size ?? W * 0.55
    const y = o.rise ?? 0.04
    b.bend(
      (p) => [p[0], p[1], depth(p[0], (p[1] - low) / h) - 0.0095 + p[2]],
      () => {
        for (const q of sign)
          b.extrude(
            q.line.map(([x, k]): V2 => [x * s, k * s]),
            0.007,
            {
              at: [0, y, 0],
              holes: q.holes?.map((g) => g.map(([x, k]): V2 => [x * s, k * s])),
              surface: c.trim === 'gold' ? 'gold' : 'paint',
              tint: c.trim === 'gold' ? '#ffffff' : o.sign,
              bevel: 0.0015,
            },
          )
      },
    )
  }
  for (let i = 1; i < 8; i++)
    for (const s of [-1, 1]) {
      const p = at(s * 0.97, i / 8, 0.012)
      b.stud(p, [0, 0, -1], 0.0062, { surface: c.trim })
    }
  holds(b, c, 0.06, W * 0.7)
  return { at, depth, W, low, h }
}

const sign = (b: Builder) => b.rng.pick(Object.keys(emblems))
defineWeapon({
  type: 'shield',
  style: 'heater',
  about: 'A knight’s shield with an emblem.',
  hands: 1,
  length: 0.72,
  build(b, c) {
    const [field, second] = b.rng.pick(fields)
    plateShield(b, c, {
      half: (y) => 0.29 * (y > 0.52 ? 1 : Math.sin((y / 0.52) * Math.PI * 0.5) ** 0.72),
      top: (x) => -0.03 * (1 - x * x) + 0.012,
      curve: 0.055,
      surface: 'paint',
      field,
      sign: second,
      mark: sign(b),
      rise: 0.06,
    })
  },
})
defineWeapon({
  type: 'shield',
  style: 'kite',
  about: 'A long shield that tapers to a point.',
  hands: 1,
  length: 1.15,
  build(b, c) {
    const [field, second] = b.rng.pick(fields)
    plateShield(b, c, {
      half: (y) => 0.275 * (y > 0.7 ? Math.sqrt(Math.max(0, 1 - ((y - 0.7) / 0.3) ** 2)) : Math.sin((y / 0.7) * Math.PI * 0.5) ** 0.85),
      curve: 0.075,
      surface: 'linen',
      field,
      sign: second,
      mark: sign(b),
      rise: 0.1,
      size: 0.16,
    })
  },
})
defineWeapon({
  type: 'shield',
  style: 'tower',
  about: 'A tall curved wall to stand behind.',
  hands: 1,
  length: 1.2,
  build(b, c) {
    const [field, second] = b.rng.pick(fields)
    const s = plateShield(b, c, {
      half: () => 0.33,
      curve: 0.15,
      surface: 'planks',
      field,
      sign: second,
      mark: sign(b),
      rise: 0.235,
      size: 0.115,
    })
    for (const t of [0.12, 0.5, 0.88])
      b.sweep(
        Array.from({ length: 11 }, (_, i) => s.at((i / 10) * 2 - 1, t, 0.01)),
        rect(0.042, 0.007),
        { up: [0, 0, 1], surface: c.trim, bevel: 0.0015 },
      )
    b.group({ at: [0, 0, 0] }, () => boss(b, 0.08, s.depth(0, 0.54) - 0.013, c.trim, true))
  },
})
defineWeapon({
  type: 'shield',
  style: 'buckler',
  about: 'A small metal disc for deflecting.',
  hands: 1,
  length: 0.36,
  build(b, c) {
    const r = c.length / 2
    b.group({ at: [0, 0, -0.045], turn: [-Math.PI / 2, 0, 0] }, () => {
      b.lathe(
        [
          [r * 0.99, -0.006],
          [r, 0],
          [r * 0.97, 0.008],
          [r * 0.78, 0.012],
          [r * 0.42, 0.024],
          [r * 0.37, 0.026],
          [r * 0.34, 0.05],
          [r * 0.2, 0.068],
          [0, 0.074],
        ],
        { surface: c.metal, segments: 36, caps: false },
      )
      b.lathe(
        [
          [r * 0.97, -0.006],
          [r * 0.4, 0.018],
          [0, 0.05],
        ].reverse() as [number, number][],
        { surface: 'iron', segments: 30, caps: false },
      )
      b.ring(r * 0.985, 0.0062, { surface: c.trim, segments: 40, sides: 8 })
      b.ring(r * 0.6, 0.0035, { at: [0, 0.019, 0], surface: c.trim, segments: 34, sides: 6 })
      for (let i = 0; i < 12; i++)
        b.stud([Math.cos((i / 12) * Math.PI * 2) * r * 0.82, 0.0115, Math.sin((i / 12) * Math.PI * 2) * r * 0.82], [0, 1, 0], 0.0062, {
          surface: c.trim,
        })
      if (c.ornament > 0.55) gem(b, [0, 0.074, 0], 0.012, [0, 1, 0], c.magic, 0.4, c.trim)
    })
    b.tube(
      [
        [0, -0.07, -0.034],
        [0, -0.05, 0],
        [0, 0.05, 0],
        [0, 0.07, -0.034],
      ],
      0.0095,
      { surface: 'iron', sides: 8 },
    )
    b.tube(
      [
        [0, -0.045, 0],
        [0, 0.045, 0],
      ],
      0.0135,
      { surface: 'leather', tint: c.color, sides: 10 },
    )
    b.anchor('grip', [0, 0, 0], { dir: [0, 1, 0] })
  },
})
defineWeapon({
  type: 'shield',
  style: 'hide',
  about: 'Painted hide stretched on a frame, hung with feathers.',
  hands: 1,
  length: 0.9,
  build(b, c) {
    const [w, h] = [c.length * 0.3, c.length / 2]
    const z = -0.06
    const oval = (k: number, n: number) =>
      Array.from({ length: n }, (_, i): V2 => [Math.cos((i / n) * Math.PI * 2) * w * k, Math.sin((i / n) * Math.PI * 2) * h * k])
    const n = b.level === 0 ? 40 : 16
    const rings = [0.02, 0.35, 0.7, 0.96].map((k) => oval(k, n).map(([x, y]): V3 => [x, y, z - 0.03 * (1 - k * k)]))
    b.grid(rings, { closed: true, crease: 180, surface: 'hide', twoSided: true })
    b.tube(
      oval(1, n).map(([x, y]): V3 => [x, y, z]),
      0.0115,
      { loop: true, surface: c.wood, sides: 8 },
    )
    b.tube(
      [
        [0, -h, z + 0.008],
        [0, h, z + 0.008],
      ],
      0.012,
      { surface: c.wood, sides: 8 },
    )
    for (let i = 0; i < 26; i++) {
      const a = ((i + 0.5) / 26) * Math.PI * 2
      b.rope(
        [
          [Math.cos(a) * w * 0.93, Math.sin(a) * h * 0.93, z - 0.006],
          [Math.cos(a) * w * 1.035, Math.sin(a) * h * 1.02, z - 0.009],
          [Math.cos(a) * w * 1.0, Math.sin(a) * h * 1.0, z + 0.013],
        ],
        0.003,
      )
    }
    const paint = b.rng.pick(['#8f3b2e', '#2f3f52', '#3a3230'])
    b.bend(
      (p) => [p[0], p[1], z - 0.03 * (1 - (p[0] / w) ** 2 - (p[1] / h) ** 2) - 0.003 + p[2]],
      () => {
        b.use({ surface: 'leather', tint: paint, bevel: 0, wear: 0.6 })
        const s = w * 0.5
        for (const q of emblems[b.rng.pick(['sun', 'wave', 'star', 'leaf'])]())
          b.extrude(
            q.line.map(([x, y]): V2 => [x * s, y * s]),
            0.003,
            { at: [0, h * 0.12, 0] },
          )
        for (let i = 0; i < 7; i++)
          b.extrude(
            [
              [-0.012, 0],
              [0.012, 0],
              [0, 0.036],
            ],
            0.003,
            { at: [(i - 3) * w * 0.2, -h * 0.52 + Math.abs(i - 3) * 0.012, 0] },
          )
        b.extrude(rect(w * 1.35, 0.009), 0.003, { at: [0, -h * 0.57, 0] })
      },
    )
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * w * 0.32
      const y = -h * Math.sqrt(1 - (x / w) ** 2)
      const long = 0.15 - Math.abs(i - 2) * 0.016
      b.sheet(
        Array.from({ length: 6 }, (_, k) =>
          [-1, 0, 1].map(
            (u): V3 => [x + u * 0.014 * Math.sin(((k + 0.5) / 6.2) * Math.PI) ** 0.6, y - (k / 5) * long, z - 0.004 - Math.abs(u) * 0.003],
          ),
        ),
        { surface: 'paper', tint: i % 2 ? '#3a3230' : '#efe8d8', sway: 0.07 },
      )
    }
    holds(b, c, 0.05, w * 0.9)
  },
})
defineWeapon({
  type: 'shield',
  style: 'warded',
  about: 'A floating crystal plate in a metal frame.',
  hands: 1,
  length: 0.8,
  trim: 'gold',
  build(b, c) {
    const h = c.length
    const outline = (k: number): V2[] =>
      [
        [0, -h * 0.56],
        [h * 0.27, -h * 0.2],
        [h * 0.31, h * 0.22],
        [h * 0.13, h * 0.44],
        [-h * 0.13, h * 0.44],
        [-h * 0.31, h * 0.22],
        [-h * 0.27, -h * 0.2],
      ].map(([x, y]): V2 => [x * k, y * k])
    b.extrude(outline(0.9), 0.012, { at: [0, 0, -0.07], surface: 'crystal', tint: c.magic, glow: 0.2, bevel: 0.005, wear: 0 })
    b.extrude(outline(1), 0.022, { at: [0, 0, -0.07], holes: [outline(0.86)], surface: c.trim, bevel: 0.005 })
    // Struts run from the stone in the middle to every corner.
    const mid: V2 = [0, h * 0.03]
    for (const [x, y] of outline(0.95)) {
      const [dx, dy] = [x - mid[0], y - mid[1]]
      const l = hypot(dx, dy)
      const at = (k: number, z: number): V3 => [mid[0] + (dx / l) * k, mid[1] + (dy / l) * k, z]
      b.sweep(
        [at(0.05, -0.081), at(l * 0.5, -0.083), at(l, -0.081)],
        [
          [-0.007, 0],
          [0, -0.007],
          [0.007, 0],
          [0, 0.004],
        ],
        { up: [0, 0, 1], size: (t) => 1.25 - Math.sin(t * Math.PI) * 0.6, surface: c.trim, crease: 20, bevel: 0 },
      )
    }
    b.extrude(ngon(0.062, 28), 0.008, { at: [mid[0], mid[1], -0.08], holes: [ngon(0.046, 28)], surface: c.trim, bevel: 0.002 })
    gem(b, [mid[0], mid[1], -0.078], 0.03, [0, 0, -1], c.magic, 0.5, c.trim)
    b.lathe(
      spline2(
        [
          [0.012, 0],
          [0.018, 0.012],
          [0.0005, 0.06],
        ],
        7,
      ),
      { at: [0, h * 0.44, -0.07], surface: c.trim, segments: 8, caps: false },
    )
    b.anchor('light', [0, 0, -0.12], { color: c.magic, power: 0.25 })
    holds(b, c, 0.06, h * 0.22)
  },
})
