import { hypot } from '@gf/core'
import { rect, spline, type V2, type V3 } from '../geo/shapes.ts'
import { defineWeapon, mark } from './define.ts'
import { gem, grip, tassel } from './parts.ts'

// Bows: the back faces the target at -Z and the string is on the archer's side at +Z.

interface BowShape {
  about: string
  /** Limb depth at `t` from the grip to the tip. Meters behind the grip. */
  curve: (t: number) => number
  wide: number
  deep: number
  taper: number
  surface?: string
  tips?: 'horn' | 'curl'
  length: number
}
const bows: Record<string, BowShape> = {
  long: { about: 'A tall self bow with an even bend.', curve: (t) => 0.17 * t ** 1.9, wide: 0.0145, deep: 0.013, taper: 0.62, length: 1.7 },
  recurve: {
    about: 'A short bow whose tips curl forward.',
    curve: (t) => 0.155 * Math.sin(Math.min(1, t * 1.2) * Math.PI * 0.52) - Math.max(0, t - 0.66) ** 1.7 * 0.62,
    wide: 0.0175,
    deep: 0.0105,
    taper: 0.5,
    length: 1.35,
    tips: 'horn',
  },
  horn: {
    about: 'A compact bow of horn and sinew.',
    curve: (t) => -0.045 * Math.sin(t * Math.PI * 0.8) + 0.26 * t ** 2.2 - Math.max(0, t - 0.78) ** 1.5 * 0.7,
    wide: 0.021,
    deep: 0.0115,
    taper: 0.55,
    surface: 'bone',
    length: 1.15,
    tips: 'horn',
  },
  living: {
    about: 'A bow grown from a branch, with leaves.',
    curve: (t) => 0.16 * t ** 1.7 + 0.012 * Math.sin(t * 9),
    wide: 0.0155,
    deep: 0.0145,
    taper: 0.66,
    surface: 'bark-dead',
    length: 1.6,
    tips: 'curl',
  },
}
for (const [style, s] of Object.entries(bows))
  defineWeapon({
    type: 'bow',
    style,
    about: s.about,
    hands: 2,
    length: s.length,
    build(b, c) {
      const h = c.length / 2
      const n = b.level === 0 ? 20 : 8
      const pull = c.draw
      // Drawing the string bends the limbs back and shortens the bow.
      const limb = (t: number): V3 => [
        0,
        0.055 + (h - 0.055) * t * (1 - pull * 0.13 * t),
        s.curve(t) * (c.length / s.length) + pull * 0.19 * t ** 2,
      ]
      const surface = s.surface ?? c.wood
      for (const side of [-1, 1]) {
        const path = Array.from({ length: n + 1 }, (_, i): V3 => {
          const p = limb(i / n)
          return [0, p[1] * side, p[2]]
        })
        const D: V2[] = [
          [-s.wide, -s.deep * 0.55],
          [s.wide, -s.deep * 0.55],
          [s.wide * 0.82, s.deep * 0.25],
          [s.wide * 0.35, s.deep * 0.7],
          [-s.wide * 0.35, s.deep * 0.7],
          [-s.wide * 0.82, s.deep * 0.25],
        ]
        b.sweep(path, D, { up: [0, 0, 1], size: (t) => [1 - s.taper * t, 1 - s.taper * 0.75 * t], surface, crease: 34, bevel: 0.0015 })
        if (style === 'horn')
          b.sweep(
            path.slice(2, n - 2).map((p): V3 => [0, p[1], p[2] - s.deep * 0.75]),
            rect(s.wide * 1.5, 0.004),
            { up: [0, 0, 1], size: (t) => 1 - s.taper * t * 0.8, surface: 'leather', tint: c.color, bevel: 0.001 },
          )
        const end = path[n]
        const before = path[n - 1]
        const d: V3 = [0, end[1] - before[1], end[2] - before[2]]
        const l = hypot(d[1], d[2])
        if (s.tips)
          b.tube(
            spline(
              [
                end,
                [0, end[1] + (d[1] / l) * 0.028, end[2] + (d[2] / l) * 0.028 - 0.006],
                [0, end[1] + (d[1] / l) * 0.048, end[2] + (d[2] / l) * 0.045 - (s.tips === 'curl' ? 0.034 : 0.016)],
              ],
              6,
            ),
            (t) => 0.0062 * (1 - t * 0.75),
            { surface: s.tips === 'horn' ? 'bone' : surface, sides: 8 },
          )
        else
          b.lathe(
            [
              [0.0062, -0.012],
              [0.0068, 0.002],
              [0.0012, 0.022],
            ],
            { at: end, turn: [side > 0 ? 0 : Math.PI, 0, 0], surface: 'bone', segments: 9, caps: false },
          )
        for (const t of [0.12, 0.62, 0.9]) {
          const p = limb(t)
          for (let i = 0; i < 4; i++)
            b.box([s.wide * 2 * (1 - s.taper * t) + 0.003, 0.0032, s.deep * 1.5 * (1 - s.taper * 0.7 * t) + 0.002], {
              at: [0, side * (p[1] + i * 0.0036), p[2]],
              surface: 'silk',
              tint: c.color,
              bevel: 0.0006,
            })
        }
        if (c.ornament > 0.55 && side > 0) gem(b, [0, limb(0.03)[1] + 0.012, -s.deep * 0.65], 0.0085, [0, 0, -1], c.magic, 0.4, c.trim)
        if (style === 'living')
          for (let i = 0; i < 4; i++) {
            const p = limb(0.35 + i * 0.16)
            const a = i % 2 ? 1 : -1
            b.sheet(
              [0, 1, 2, 3].map((k) =>
                [-1, 0, 1].map((u): V3 => [u * 0.0115 * Math.sin(((k + 0.3) / 3.4) * Math.PI), k * 0.0165, -Math.abs(u) * 0.003]),
              ),
              {
                at: [a * s.wide * 0.7, side * p[1], p[2]],
                turn: [0.3, a * 0.8, -a * 1.1],
                surface: 'linen',
                tint: b.rng.pick(['#6d8a3f', '#8aa04a', '#a8893a']),
                sway: 0.05,
              },
            )
          }
      }
      grip(b, -0.062, 0.062, 0.0158, { wrap: 'leather', tint: c.color, metal: c.trim, wood: surface, swell: 0.1 })
      b.box([0.0055, 0.012, 0.03], { at: [-0.0165, 0.07, -0.002], surface: 'leather', tint: c.color, bevel: 0.002 })
      const tip = limb(0.965)
      const nock: V3 = [0, 0, tip[2] + pull * 0.42]
      b.tube([[0, tip[1], tip[2] + 0.004], nock, [0, -tip[1], tip[2] + 0.004]], 0.0014, { surface: 'silk', tint: '#e8dcc0', sides: 5 })
      b.tube(
        [
          [nock[0], 0.022, nock[2] - pull * 0.02],
          [nock[0], -0.022, nock[2] - pull * 0.02],
        ],
        0.0024,
        { surface: 'silk', tint: c.color, sides: 6 },
      )
      if (c.ornament > 0.75) tassel(b, [0, -h * 0.985, tip[2] - 0.01], 0.09, c.color)
      b.anchor('attach', nock, { name: 'nock', dir: [0, 0, -1] })
      mark(b, [0, -h, tip[2]], [0, h, tip[2]])
    },
  })

defineWeapon({
  type: 'bow',
  style: 'crossbow',
  about: 'A bow set across a stock, with a trigger. It points along +Y like a spear.',
  hands: 2,
  length: 0.82,
  build(b, c) {
    const front = c.length * 0.56
    const rear = front - c.length
    b.use({ surface: c.wood, bevel: 0.004 })
    b.loft(
      [
        [rear, 0.023, 0.046, 0.014],
        [rear + 0.13, 0.021, 0.03, 0.008],
        [rear + 0.23, 0.019, 0.02, 0],
        [front * 0.5, 0.0205, 0.021, 0],
        [front, 0.018, 0.017, 0],
      ].map(([y, w, d, z]) =>
        [
          [-w, -d],
          [w, -d],
          [w, d * 0.5],
          [w * 0.6, d],
          [-w * 0.6, d],
          [-w, d * 0.5],
        ].map(([x, q]): V3 => [x, y, q + z]),
      ),
      { crease: 28 },
    )
    b.box([0.009, c.length * 0.5, 0.004], { at: [0, front - c.length * 0.27, -0.0255], surface: c.trim, bevel: 0.001 })
    const half = 0.34
    const arm = (t: number): V3 => [0, front - 0.035 - 0.1 * t ** 1.8 - c.draw * 0.05 * t, half * t]
    for (const s of [-1, 1]) {
      b.sweep(
        Array.from({ length: 13 }, (_, i): V3 => {
          const p = arm(i / 12)
          return [p[2] * s, p[1], -0.012]
        }),
        rect(0.013, 0.03),
        { up: [0, 0, 1], size: (t) => [1 - t * 0.35, 1 - t * 0.5], surface: c.metal, bevel: 0.002 },
      )
      b.ball(0.0085, { at: [s * half, arm(1)[1], -0.012], surface: c.trim })
    }
    const nut = front * 0.22 - (1 - c.draw) * -0.1
    const hook: V3 = [0, c.draw > 0.5 ? front * 0.12 : nut, -0.026]
    b.tube([[-half, arm(1)[1] - 0.006, -0.014], hook, [half, arm(1)[1] - 0.006, -0.014]], 0.0026, { surface: 'rope', sides: 6 })
    b.group({ at: [0, front * 0.11, -0.022], turn: [0, 0, Math.PI / 2] }, () =>
      b.lathe(
        [
          [0.0125, -0.009],
          [0.0125, 0.009],
        ],
        { surface: 'bone', segments: 14 },
      ),
    )
    b.tube(
      spline(
        [
          [0, front * 0.1, 0.02],
          [0, front * 0.02, 0.045],
          [0, -0.1, 0.05],
          [0, -0.17, 0.044],
        ],
        10,
      ),
      0.0048,
      { surface: c.trim, sides: 7 },
    )
    // Stirrup.
    b.tube(
      [
        [-0.036, front - 0.005, -0.008],
        [-0.042, front + 0.05, -0.008],
        [-0.024, front + 0.082, -0.008],
        [0.024, front + 0.082, -0.008],
        [0.042, front + 0.05, -0.008],
        [0.036, front - 0.005, -0.008],
      ],
      0.0048,
      { surface: 'iron', sides: 7 },
    )
    for (const y of [front - 0.05, front - 0.02])
      b.rope(
        Array.from(
          { length: 13 },
          (_, i): V3 => [Math.cos((i / 12) * Math.PI * 2) * 0.026, y, Math.sin((i / 12) * Math.PI * 2) * 0.027 - 0.002],
        ),
        0.0035,
      )
    if (c.ornament > 0.5) for (const s of [-1, 1]) gem(b, [s * 0.0215, front * 0.36, 0], 0.008, [s, 0, 0], c.magic, 0.3, c.trim)
    b.anchor('attach', hook, { name: 'nock', dir: [0, 1, 0] })
    mark(b, [0, front * 0.2, -0.026], [0, front, -0.026], [0, front * 0.55, 0])
  },
})
