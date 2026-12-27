import type { Builder } from '../geo/builder.ts'
import { rect, spline, spline2, type V3 } from '../geo/shapes.ts'
import { binding, branch } from '../props/parts.ts'
import { defineWeapon, mark, type WeaponContext } from './define.ts'
import { bands, gem, grip, shaft, tassel } from './parts.ts'

/** A crystal with a flat-sided body and pointed ends, standing on `at`. */
function shard(b: Builder, at: V3, r: number, h: number, tint: string, glow: number, turn: V3 = [0, 0, 0]) {
  b.lathe(
    [
      [0.0005, 0],
      [r * 0.82, h * 0.24],
      [r, h * 0.62],
      [0.0005, h],
    ],
    { at, turn, segments: 6, crease: 12, caps: false, surface: 'crystal', tint, glow, bevel: 0, wear: 0 },
  )
}

type Head = (b: Builder, c: WeaponContext, y: number, r: number) => number
const heads: Record<string, { about: string; head: Head; tall: number; trim?: string; gnarled?: boolean }> = {
  crescent: {
    about: 'A metal crescent that cradles a stone.',
    tall: 0.36,
    trim: 'gold',
    head(b, c, y, r) {
      const R = 0.135
      const cy = y + 0.045 + R
      b.lathe(
        [
          [r * 1.05, y - 0.05],
          [r * 1.35, y - 0.04],
          [r * 1.1, y],
          [r * 1.9, y + 0.022],
          [r * 0.9, y + 0.045],
        ],
        { surface: c.trim, segments: 14 },
      )
      const n = b.level === 0 ? 30 : 12
      const arc = Array.from({ length: n + 1 }, (_, i): V3 => {
        const a = -Math.PI / 2 - 2.45 + (i / n) * 4.6
        return [0, cy + Math.sin(a) * R, Math.cos(a) * R]
      })
      b.sweep(
        arc,
        [
          [-0.0085, -0.016],
          [0.0085, -0.016],
          [0.0045, 0.018],
          [-0.0045, 0.018],
        ],
        {
          up: [1, 0, 0],
          size: (t) => Math.max(0.05, Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) ** 0.55),
          surface: c.trim,
          bevel: 0.002,
          turn: 0,
        },
      )
      b.ball(0.047, { at: [0, cy - 0.012, 0], surface: 'crystal', tint: c.magic, glow: 0.4, segments: 20, wear: 0 })
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i - 1) * 0.72
        b.tube(
          [
            [0, cy + Math.sin(a) * R * 0.96, Math.cos(a) * R * 0.96],
            [0, cy - 0.012 + Math.sin(a) * 0.047, Math.cos(a) * 0.047],
          ],
          (t) => 0.0062 - t * 0.0035,
          { surface: c.trim, sides: 7 },
        )
      }
      if (c.ornament > 0.5) tassel(b, [0, cy + Math.sin(-Math.PI / 2 + 2.15) * R - 0.02, Math.cos(-Math.PI / 2 + 2.15) * R], 0.1, c.color)
      b.anchor('light', [0, cy, 0], { color: c.magic, power: 0.5 })
      return cy - 0.012
    },
  },
  orb: {
    about: 'Curling claws around a sphere.',
    tall: 0.24,
    head(b, c, y, r) {
      const cy = y + 0.115
      b.lathe(
        [
          [r * 1.02, y - 0.06],
          [r * 1.4, y - 0.045],
          [r * 1.15, y - 0.01],
          [r * 1.8, y + 0.012],
          [r * 1.5, y + 0.03],
        ],
        { surface: c.trim, segments: 14 },
      )
      const count = 5
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2
        const p = (k: number, h: number, w = 0): V3 => [Math.cos(a + w) * k, h, Math.sin(a + w) * k]
        b.tube(
          spline(
            [p(r, y + 0.015), p(0.056, y + 0.045, 0.15), p(0.076, cy, 0.34), p(0.05, cy + 0.066, 0.52), p(0.026, cy + 0.086, 0.6)],
            14,
          ),
          (t) => 0.0085 * (1 - t) + 0.0016,
          { surface: c.trim, sides: 7 },
        )
      }
      b.ball(0.064, { at: [0, cy, 0], surface: 'crystal', tint: c.magic, glow: 0.36, segments: 24, wear: 0 })
      b.anchor('light', [0, cy, 0], { color: c.magic, power: 0.6 })
      return cy
    },
  },
  crook: {
    about: 'A shepherd’s crook with a stone hanging in the curl.',
    tall: 0.32,
    head(b, c, y, r) {
      const n = b.level === 0 ? 34 : 14
      const cy = y + 0.12
      const curl = Array.from({ length: n + 1 }, (_, i): V3 => {
        const t = i / n
        const a = Math.PI - t * Math.PI * 1.75
        const R = 0.092 * (1 - t * 0.42)
        return [0, cy + 0.055 + Math.sin(a) * R, 0.092 + Math.cos(a) * R]
      })
      b.tube([[0, y - 0.01, 0], [0, y + 0.08, 0], ...curl], (t) => r * (1 - t * 0.55), { surface: c.wood, sides: 11 })
      bands(b, [y + 0.0, y + 0.03], r * 1.02, c.trim)
      const end = curl[n]
      b.lathe(
        [
          [r * 0.62, -0.012],
          [r * 0.7, 0.004],
          [0.0005, 0.02],
        ],
        { at: end, turn: [2.6, 0, 0], surface: c.trim, segments: 10, caps: false },
      )
      const top = curl[Math.round(n * 0.42)]
      b.chain(
        [
          [top[0], top[1] - r * 0.7, top[2]],
          [top[0], top[1] - 0.05, top[2]],
        ],
        0.0021,
        { surface: c.trim },
      )
      shard(b, [top[0], top[1] - 0.125, top[2]], 0.0165, 0.075, c.magic, 0.42)
      b.lathe(
        [
          [0.0175, top[1] - 0.075],
          [0.0195, top[1] - 0.066],
          [0.006, top[1] - 0.05],
        ],
        { at: [top[0], 0, top[2]], surface: c.trim, segments: 8 },
      )
      b.anchor('light', [0, top[1] - 0.09, top[2]], { color: c.magic, power: 0.35 })
      return top[1] - 0.09
    },
  },
  gnarled: {
    about: 'A living branch whose roots grip a crystal.',
    tall: 0.34,
    gnarled: true,
    head(b, c, y) {
      const cy = y + 0.15
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + b.rng.range(-0.2, 0.2)
        const p = (k: number, h: number, w = 0): V3 => [Math.cos(a + w) * k, h, Math.sin(a + w) * k]
        const wild = b.rng.range(0.02, 0.05)
        b.log(
          spline(
            [
              p(0.008, y - 0.08),
              p(0.034, y + 0.02, 0.3),
              p(0.056 + wild * 0.4, y + 0.1, 0.7),
              p(0.046, y + 0.2, 1.0),
              p(0.02 + wild, y + 0.25 + wild, 1.3),
            ],
            b.level === 0 ? 14 : 5,
          ),
          (t) => 0.0145 * (1 - t) ** 0.7 + 0.0022,
          { surface: 'bark-dead', tint: '#d8c4ab' },
        )
      }
      shard(b, [0, cy - 0.095, 0], 0.036, 0.19, c.magic, 0.38, [0.04, 0.3, 0.05])
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3
        b.sheet(
          [
            [-0.4, 0],
            [0, 1],
            [0.4, 0],
          ].map((_, k) => [
            [-0.012 * Math.sin(((k + 0.4) / 2.8) * Math.PI), k * 0.02, 0],
            [0.012 * Math.sin(((k + 0.4) / 2.8) * Math.PI), k * 0.02, 0.003],
          ]),
          {
            at: [Math.cos(a) * 0.06, y + 0.1 + i * 0.028, Math.sin(a) * 0.06],
            turn: [0.9, a, 0.4],
            surface: 'linen',
            tint: '#7d9a4a',
            sway: 0.04,
          },
        )
      }
      b.anchor('light', [0, cy, 0], { color: c.magic, power: 0.5 })
      return cy
    },
  },
  rings: {
    about: 'A ceremonial staff hung with loose rings.',
    tall: 0.3,
    trim: 'gold',
    head(b, c, y, r) {
      const cy = y + 0.14
      b.lathe(
        [
          [r * 1.05, y - 0.09],
          [r * 1.4, y - 0.07],
          [r * 1.1, y - 0.03],
          [r * 1.6, y + 0.0],
          [r * 0.7, y + 0.03],
        ],
        { surface: c.trim, segments: 14 },
      )
      const heart = spline(
        [
          [0, y + 0.025, 0],
          [0, y + 0.1, -0.085],
          [0, y + 0.2, -0.072],
          [0, y + 0.235, 0],
          [0, y + 0.2, 0.072],
          [0, y + 0.1, 0.085],
          [0, y + 0.025, 0],
        ],
        34,
      )
      b.sweep(heart, rect(0.011, 0.014), { up: [1, 0, 0], surface: c.trim, bevel: 0.003 })
      b.lathe(
        spline2(
          [
            [0.0005, y + 0.06],
            [0.016, y + 0.085],
            [0.009, y + 0.12],
            [0.022, y + 0.155],
            [0.0005, y + 0.21],
          ],
          16,
        ),
        { surface: c.trim, segments: 12, caps: false },
      )
      gem(b, [0.018, cy + 0.015, 0], 0.0125, [1, 0, 0], c.magic, 0.45, c.trim)
      gem(b, [-0.018, cy + 0.015, 0], 0.0125, [-1, 0, 0], c.magic, 0.45, c.trim)
      for (const s of [-1, 1])
        for (let i = 0; i < 3; i++)
          b.ring(0.034, 0.0032, {
            at: [0.004 * (i - 1), y + 0.075 + i * 0.026, s * (0.1 + i * 0.002)],
            turn: [Math.PI / 2, 0, 0.35 * (i - 1) + 0.2],
            surface: 'steel',
            segments: 20,
            sides: 6,
          })
      b.lathe(
        [
          [0.009, y + 0.232],
          [0.013, y + 0.245],
          [0.0005, y + 0.3],
        ],
        { surface: c.trim, segments: 8, caps: false, crease: 24 },
      )
      b.anchor('light', [0, cy, 0], { color: c.magic, power: 0.25 })
      return cy
    },
  },
  star: {
    about: 'Floating shards around a bright core.',
    tall: 0.4,
    trim: 'steel',
    head(b, c, y, r) {
      const cy = y + 0.2
      b.lathe(
        [
          [r * 1.02, y - 0.09],
          [r * 1.5, y - 0.07],
          [r * 1.2, y - 0.02],
          [r * 2.1, y + 0.02],
          [r * 1.7, y + 0.03],
          [r * 0.6, y + 0.012],
        ],
        { surface: c.trim, segments: 6, crease: 20, caps: false },
      )
      shard(b, [0, cy - 0.08, 0], 0.03, 0.16, c.magic, 0.6)
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2
        const up = i % 2 ? 0.03 : -0.02
        shard(b, [Math.cos(a) * 0.088, cy - 0.045 + up, Math.sin(a) * 0.088], 0.0125, 0.082, c.magic, 0.35, [
          Math.sin(a) * 0.3,
          0,
          -Math.cos(a) * 0.3,
        ])
      }
      b.ring(0.118, 0.0036, { at: [0, cy, 0], turn: [0.3, 0, 0.15], surface: c.trim, segments: 40, sides: 7 })
      b.anchor('light', [0, cy, 0], { color: c.magic, power: 0.7 })
      return cy
    },
  },
  bloom: {
    about: 'A flower that opens around a light.',
    tall: 0.26,
    head(b, c, y, r) {
      const cy = y + 0.085
      for (let ring = 0; ring < 2; ring++)
        for (let i = 0; i < 6; i++) {
          const a = ((i + ring * 0.5) / 6) * Math.PI * 2
          const n = b.level === 0 ? 8 : 4
          const petal = Array.from({ length: n + 1 }, (_, k) =>
            Array.from({ length: 5 }, (_, j): V3 => {
              const [t, u] = [k / n, j / 2 - 1]
              const w = 0.046 * Math.sin(Math.min(1, t * 0.86 + 0.14) * Math.PI) ** 0.75
              const out = r + (0.08 + ring * 0.035) * Math.sin(t * 1.75) - (1 - ring) * t * t * 0.035
              return [u * w, y + 0.012 + t * (0.15 - ring * 0.045) - ring * t * t * 0.03, out - (1 - u * u) * 0.0 - u * u * 0.014 * t]
            }),
          )
          b.group({ turn: a }, () =>
            b.grid(petal, { twoSided: true, crease: 180, surface: ring ? c.trim : 'silk', tint: ring ? '#ffffff' : c.color }),
          )
        }
      b.lathe(
        [
          [r * 1.05, y - 0.07],
          [r * 1.35, y - 0.05],
          [r * 1.0, y - 0.02],
          [r * 1.7, y + 0.02],
        ],
        { surface: c.trim, segments: 12 },
      )
      b.ball(0.034, { at: [0, cy + 0.012, 0], surface: 'crystal', tint: c.magic, glow: 0.55, segments: 18, wear: 0 })
      b.anchor('light', [0, cy, 0], { color: c.magic, power: 0.45 })
      return cy
    },
  },
  capped: {
    about: 'A plain fighting staff with metal ends.',
    tall: 0,
    head(b, c, y, r) {
      b.lathe(
        [
          [r * 1.0, y - 0.15],
          [r * 1.22, y - 0.145],
          [r * 1.22, y - 0.006],
          [r * 1.0, y],
        ],
        { surface: c.trim, segments: 14 },
      )
      bands(b, [y - 0.19, y - 0.21], r, c.trim)
      return y
    },
  },
}

for (const [style, d] of Object.entries(heads))
  defineWeapon({
    type: 'staff',
    style,
    about: d.about,
    hands: 2,
    length: 1.85,
    trim: d.trim,
    build(b, c) {
      const low = -c.length * 0.48
      // Heads are a little larger than life, so they read from a distance.
      const big = d.tall ? 1.25 : 1
      const y = low + c.length - d.tall * big
      const r = 0.0175
      if (d.gnarled) {
        const path = spline(
          [
            [0, low, 0],
            [0.016, low * 0.5, -0.012],
            [0, 0, 0],
            [-0.02, y * 0.55, 0.012],
            [0, y, 0],
          ],
          b.level === 0 ? 26 : 9,
        )
        b.log(path, (t) => 0.0145 + t * 0.0065 + 0.0025 * Math.sin(t * 23), { surface: 'bark-dead', tint: '#d8c4ab', rough: 0.3 })
        for (const t of [0.3, 0.72]) {
          const p = path[Math.round(t * (path.length - 1))]
          const a = b.rng.range(0, 6)
          branch(b, p, [p[0] + Math.cos(a) * 0.05, p[1] + 0.06, p[2] + Math.sin(a) * 0.05], 0.007, {
            surface: 'bark-dead',
            tint: '#d8c4ab',
            taper: 0.4,
          })
        }
        binding(b, 0.0185, -0.09, 0.09, 0.0038, { surface: 'leather', tint: c.color })
      } else {
        shaft(b, low + 0.04, y, r, { surface: c.wood, taper: -0.05 })
        grip(b, -0.13, 0.13, r * 1.07, { wrap: 'leather', tint: c.color, metal: c.trim, wood: c.wood, swell: 0, round: true })
        b.lathe(
          style === 'capped'
            ? [
                [r, low],
                [r * 1.22, low + 0.006],
                [r * 1.22, low + 0.145],
                [r, low + 0.15],
              ]
            : [
                [0.0005, low - 0.015],
                [r * 0.9, low + 0.03],
                [r * 1.25, low + 0.045],
                [r * 1.2, low + 0.1],
                [r, low + 0.11],
              ],
          { surface: c.trim, segments: 12, caps: style === 'capped' },
        )
        if (c.ornament > 0.55 && style !== 'capped') {
          // An inlaid spiral below the head.
          const turns = 3
          b.tube(
            Array.from({ length: turns * 14 + 1 }, (_, i): V3 => {
              const a = (i / 14) * Math.PI * 2
              return [Math.cos(a) * r * 1.04, y - 0.42 + (i / (turns * 14)) * 0.33, Math.sin(a) * r * 1.04]
            }),
            0.0024,
            { surface: c.trim, sides: 5 },
          )
        }
      }
      let top = y
      b.group({ at: [0, y, 0], scale: big }, () => {
        top = y + d.head(b, c, 0, r / big) * big
      })
      mark(b, [0, y - 0.1, 0], [0, style === 'capped' ? y : top, 0], [0, -0.42, 0])
    },
  })

const wands: Record<string, [string, (b: Builder, c: WeaponContext, l: number) => void]> = {
  twig: [
    'A bent twig with a bright tip.',
    (b, c, l) => {
      b.log(
        spline(
          [
            [0, -0.07, 0],
            [0.004, 0.04, 0.003],
            [-0.005, l * 0.5, -0.004],
            [0, l - 0.07, 0],
          ],
          b.level ? 5 : 14,
        ),
        (t) => 0.0078 - t * 0.0046 + 0.0009 * Math.sin(t * 21),
        { surface: 'bark-dead', tint: '#c9b08f', rough: 0.3 },
      )
      binding(b, 0.0076, -0.055, 0.035, 0.0019, { surface: 'leather', tint: c.color })
      shard(b, [0, l - 0.082, 0], 0.0062, 0.032, c.magic, 0.5)
    },
  ],
  turned: [
    'Polished wood turned on a lathe.',
    (b, c, l) => {
      b.lathe(
        spline2(
          [
            [0.004, -0.085],
            [0.0085, -0.075],
            [0.0068, -0.05],
            [0.0092, -0.02],
            [0.007, 0.02],
            [0.0088, 0.045],
            [0.0052, 0.06],
            [0.0042, l * 0.6],
            [0.0024, l - 0.09],
          ],
          30,
        ),
        { surface: c.wood, segments: 14, crease: 60 },
      )
      for (const y of [-0.052, 0.024, 0.056]) b.ring(0.0084, 0.0014, { at: [0, y, 0], surface: c.trim, segments: 16, sides: 6 })
      b.ball(0.0042, { at: [0, l - 0.088, 0], surface: 'crystal', tint: c.magic, glow: 0.55 })
      gem(b, [0, -0.086, 0], 0.0058, [0, -1, 0], c.magic, 0.35, c.trim)
    },
  ],
  rod: [
    'A short metal rod with a jewel in a ring.',
    (b, c, l) => {
      b.lathe(
        [
          [0.0052, -0.075],
          [0.0052, l - 0.13],
        ],
        { surface: c.trim, segments: 12 },
      )
      grip(b, -0.06, 0.05, 0.0085, { wrap: 'leather', tint: c.color, metal: c.trim })
      b.ring(0.024, 0.0036, { at: [0, l - 0.105, 0], turn: [0, 0, Math.PI / 2], surface: c.trim, segments: 24, sides: 7 })
      b.lathe(
        [
          [0.0005, l - 0.124],
          [0.0115, l - 0.105],
          [0.0005, l - 0.086],
        ],
        { segments: 8, crease: 10, caps: false, surface: 'crystal', tint: c.magic, glow: 0.5 },
      )
      for (const s of [-1, 1])
        b.tube(
          spline(
            [
              [0, l - 0.16, 0],
              [0, l - 0.13, s * 0.03],
              [0, l - 0.09, s * 0.038],
            ],
            8,
          ),
          (t) => 0.0036 * (1 - t) + 0.0006,
          { surface: c.trim, sides: 6 },
        )
    },
  ],
}
for (const [style, [about, build]] of Object.entries(wands))
  defineWeapon({
    type: 'wand',
    style,
    about,
    hands: 1,
    length: 0.36,
    build(b, c) {
      build(b, c, c.length)
      const tip = c.length - 0.08
      b.anchor('light', [0, tip, 0], { color: c.magic, power: 0.15 })
      mark(b, [0, 0.06, 0], [0, tip, 0])
    },
  })
