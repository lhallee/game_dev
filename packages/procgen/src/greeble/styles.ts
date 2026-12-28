import { hypot } from '@gf/core'
import type { Builder, LatheOptions, PartOptions } from '../geo/builder.ts'
import { glyphs } from '../geo/glyphs.ts'
import { arch, ngon, rect, type V2, type V3 } from '../geo/shapes.ts'
import { gear } from '../props/industrial.ts'
import { type DetailContext, defineGreebleStyle } from './define.ts'

// Parts sit on Z = 0 and reach a little below it, so uneven walls show no gap.
const SINK = 0.02
/** Turns something built along Y so it points out of the wall. */
const OUT: V3 = [Math.PI / 2, 0, 0]

/** A rectangle with its corners cut off. */
const cutRect = (w: number, h: number, c: number): V2[] => [
  [-w / 2 + c, -h / 2],
  [w / 2 - c, -h / 2],
  [w / 2, -h / 2 + c],
  [w / 2, h / 2 - c],
  [w / 2 - c, h / 2],
  [-w / 2 + c, h / 2],
  [-w / 2, h / 2 - c],
  [-w / 2, -h / 2 + c],
]

/** A flat plate with cut corners. */
function plate(b: Builder, w: number, h: number, z: number, o: PartOptions & { cut?: number; low?: number } = {}) {
  const { cut = Math.min(w, h) * 0.12, low = -SINK, ...look } = o
  const [x, y] = look.at ?? [0, 0, 0]
  b.extrude(cut > 0 ? cutRect(w, h, cut) : rect(w, h), z - low, { ...look, at: [x, y, (z + low) / 2] })
}

/** Rivets just inside the edge of a plate. */
function rivets(b: Builder, w: number, h: number, z: number, gap: number, r: number, o: PartOptions = {}) {
  const [nx, ny] = [Math.max(1, Math.round(w / gap)), Math.max(1, Math.round(h / gap))]
  const at = (i: number, j: number) => b.stud([(i / nx - 0.5) * w, (j / ny - 0.5) * h, z], [0, 0, 1], r, o)
  for (let i = 0; i <= nx; i++) for (const j of [0, ny]) at(i, j)
  for (let j = 1; j < ny; j++) for (const i of [0, nx]) at(i, j)
}

/** A round thing whose profile runs [radius, distance from the wall]. */
const round = (b: Builder, profile: V2[], o: LatheOptions = {}) => b.lathe(profile, { ...o, turn: OUT })

const tones = ['#ffffff', '#efe9dc', '#dfdbd2', '#e8e0cf']

// --- stone trim ---

defineGreebleStyle({
  name: 'masonry',
  about: 'Carved stone trim: a cornice, corner stones, blind arches, rosettes, and shields.',
  unit: 0.5,
  orderly: true,
  edges: {
    top: {
      name: 'cornice',
      size: [2, 1],
      variants: 2,
      build(b, { w, h }) {
        b.use({ surface: 'stone', bevel: 0.012, even: true })
        const profile: V2[] = [
          [-0.03, -h * 0.5],
          [0.05, -h * 0.5],
          [0.05, -h * 0.38],
          [0.09, -h * 0.3],
          [0.09, h * 0.02],
          [0.16, h * 0.12],
          [0.22, h * 0.3],
          [0.22, h * 0.5],
          [-0.03, h * 0.5],
        ]
        b.extrude(profile, w, { turn: -Math.PI / 2, crease: 25, bevel: 0 })
        // Little blocks under the ledge.
        for (let i = 0; i < 4; i++) b.box([w * 0.12, h * 0.26, 0.1], { at: [((i + 0.5) / 4 - 0.5) * w, -h * 0.1, 0.13], bevel: 0.012 })
      },
    },
    bottom: {
      name: 'plinth',
      size: [2, 1],
      variants: 2,
      build(b, { w, h }) {
        b.use({ surface: 'stone', bevel: 0.02 })
        b.box([w - 0.008, h * 0.74, 0.2], { at: [0, -h * 0.13, 0.07] })
        b.box([w - 0.004, h * 0.22, 0.14], { at: [0, h * 0.36, 0.05], top: [1, 0.55] })
      },
    },
    side: {
      name: 'quoin',
      size: [1, 0.7],
      variants: 2,
      build(b, { w, h, variant }) {
        const wide = variant ? w : w * 0.66
        b.box([wide, h - 0.014, 0.1], { at: [(wide - w) / 2, 0, 0.03], surface: 'stone', tint: tones[variant], bevel: 0.022 })
      },
    },
  },
  details: [
    {
      name: 'blind-arch',
      size: [3, 4],
      weight: 0.55,
      variants: 1,
      build(b, { w, h }) {
        const [aw, ah] = [w * 0.62, h * 0.84]
        b.use({ surface: 'stone', bevel: 0.014 })
        const line = (grow: number, z: number) => arch(aw + grow * 2, ah + grow, 14, 0.35).map((p): V3 => [p[0], p[1] - h * 0.44, z])
        const open = (p: V3[]) => {
          const left = p.filter((q) => q[0] < -1e-6).sort((a, c) => a[1] - c[1])
          const right = p.filter((q) => q[0] > 1e-6).sort((a, c) => c[1] - a[1])
          return [...left, ...p.filter((q) => Math.abs(q[0]) < 1e-6 && q[1] > 0).slice(0, 1), ...right]
        }
        b.sweep(open(line(0.05, 0.05)), rect(0.1, 0.14), { up: [0, 0, 1], crease: 30 })
        b.sweep(open(line(-0.05, 0.025)), rect(0.05, 0.08), { up: [0, 0, 1], crease: 30 })
        b.extrude(arch(aw, ah, 12, 0.35), 0.03, { at: [0, -h * 0.44, 0], surface: 'plaster', tint: '#d8cdb8', bevel: 0 })
        for (const s of [-1, 1]) {
          b.box([0.2, 0.09, 0.2], { at: [s * (aw / 2 + 0.05), h * 0.02, 0.07] })
          b.box([0.18, 0.12, 0.19], { at: [s * (aw / 2 + 0.05), -h * 0.45, 0.065] })
        }
        b.box([aw + 0.42, 0.1, 0.22], { at: [0, -h * 0.475, 0.07], bevel: 0.018 })
        b.ball(0.085, { at: [0, h * 0.17, 0.03], squash: 0.7, segments: 12 })
      },
    },
    {
      name: 'relief',
      size: [2, 2],
      weight: 0.7,
      variants: 2,
      build(b, { w, variant }) {
        b.use({ surface: 'stone', bevel: 0.012 })
        const s = w * 0.86
        const rail: V2[] = [
          [s / 2, s / 2],
          [-s / 2, s / 2],
          [-s / 2 + 0.09, s / 2 - 0.09],
          [s / 2 - 0.09, s / 2 - 0.09],
        ]
        for (const k of [0, 1, 2, 3])
          b.group({ turn: [0, 0, (k * Math.PI) / 2] }, () => b.extrude(rail, 0.12, { at: [0, 0, 0.03], bevel: 0.01 }))
        b.box([s - 0.17, s - 0.17, 0.05], { at: [0, 0, -0.004], bevel: 0, tint: '#dcd6ca' })
        const petals = variant ? 8 : 6
        for (let i = 0; i < petals; i++)
          b.group({ turn: [0, 0, (i / petals) * Math.PI * 2] }, () =>
            b.ball(0.085, { at: [0, s * 0.2, 0.02], scale: [0.72, 1.5, 0.62], segments: 10 }),
          )
        b.ball(0.08, { at: [0, 0, 0.045], squash: 0.75, segments: 12 })
        round(
          b,
          [
            [s * 0.37, 0],
            [s * 0.37, 0.035],
            [s * 0.34, 0.045],
            [s * 0.32, 0.03],
            [s * 0.32, 0],
          ],
          { segments: 24 },
        )
      },
    },
    {
      name: 'shield',
      size: [2, 2],
      weight: 0.35,
      variants: 2,
      build(b, { w, variant }) {
        const s = w * 0.74
        const outline = (k: number): V2[] =>
          [
            [-0.5, 0.5],
            [-0.5, 0.05],
            [-0.4, -0.22],
            [-0.2, -0.42],
            [0, -0.54],
            [0.2, -0.42],
            [0.4, -0.22],
            [0.5, 0.05],
            [0.5, 0.5],
          ].map(([x, y]): V2 => [x * s * 0.8 * k, y * s * k])
        b.extrude(outline(1), 0.09, { at: [0, 0, 0.025], surface: 'stone', bevel: 0.014 })
        b.extrude(outline(0.8), 0.05, { at: [0, 0, 0.055], surface: 'stone', tint: variant ? '#b9635a' : '#6d86a3', bevel: 0.008 })
        if (variant) {
          b.box([s * 0.13, s * 0.74, 0.03], { at: [0, -0.02, 0.09], surface: 'stone' })
          b.box([s * 0.56, s * 0.13, 0.03], { at: [0, s * 0.12, 0.09], surface: 'stone' })
        } else
          for (const y of [0.18, -0.1])
            b.extrude(
              [
                [-0.26, y - 0.1],
                [0, y + 0.08],
                [0.26, y - 0.1],
                [0.26, y - 0.2],
                [0, y - 0.02],
                [-0.26, y - 0.2],
              ]
                .reverse()
                .map(([x, q]): V2 => [x * s, q * s]),
              0.03,
              { at: [0, 0, 0.09], surface: 'stone' },
            )
      },
    },
    {
      name: 'pilaster',
      size: [1, 4],
      weight: 0.4,
      variants: 1,
      build(b, { w, h }) {
        b.use({ surface: 'stone', bevel: 0.012 })
        b.box([w * 0.62, h * 0.8, 0.12], { at: [0, 0, 0.03] })
        for (const x of [-0.17, 0, 0.17]) b.box([w * 0.075, h * 0.68, 0.03], { at: [x * w, 0, 0.1], bevel: 0.01 })
        for (const s of [-1, 1]) {
          b.box([w * 0.8, h * 0.045, 0.2], { at: [0, s * h * 0.42, 0.05] })
          b.box([w * 0.94, h * 0.05, 0.25], { at: [0, s * h * 0.467, 0.06] })
        }
      },
    },
    {
      name: 'ledge',
      size: [3, 1],
      weight: 0.4,
      variants: 2,
      build(b, { w, h, variant }) {
        b.use({ surface: 'stone', bevel: 0.014 })
        b.box([w * 0.96, h * 0.22, 0.2], { at: [0, h * 0.2, 0.06] })
        const n = variant ? 3 : 4
        for (let i = 0; i < n; i++)
          b.extrude(
            [
              [-SINK, -h * 0.3],
              [0.03, -h * 0.3],
              [0.06, -h * 0.05],
              [0.13, h * 0.1],
              [-SINK, h * 0.1],
            ],
            w * 0.09,
            { at: [((i + 0.5) / n - 0.5) * w * 0.9, 0, 0], turn: -Math.PI / 2 },
          )
      },
    },
    {
      name: 'head',
      size: [1, 1],
      weight: 0.5,
      variants: 2,
      build(b, { w, variant }) {
        // A stylized beast that watches the street.
        const s = w * 0.9
        b.use({ surface: 'stone', bevel: 0.008 })
        round(
          b,
          [
            [s * 0.42, -SINK],
            [s * 0.42, 0.03],
            [s * 0.36, 0.05],
          ],
          { segments: 18 },
        )
        b.ball(s * 0.26, { at: [0, 0.02, 0.09], scale: [1, 1.12, 0.85], segments: 14 })
        b.ball(s * 0.15, { at: [0, -s * 0.12, 0.2], scale: [1.1, 0.75, 0.9], segments: 12 })
        for (const q of [-1, 1]) {
          b.ball(s * 0.05, { at: [q * s * 0.11, s * 0.07, 0.185], segments: 8 })
          b.ball(s * 0.075, { at: [q * s * 0.12, s * 0.14, 0.175], scale: [1.4, 0.5, 0.8], turn: [0, 0, q * -0.35], segments: 8 })
          if (variant)
            b.tube(
              [
                [q * s * 0.17, s * 0.22, 0.08],
                [q * s * 0.3, s * 0.36, 0.11],
                [q * s * 0.27, s * 0.5, 0.17],
              ],
              (t) => s * (0.065 - t * 0.05),
              { sides: 8 },
            )
          else b.ball(s * 0.09, { at: [q * s * 0.25, s * 0.2, 0.07], scale: [0.8, 1.5, 0.6], turn: [0, 0, q * -0.6], segments: 8 })
        }
        b.box([s * 0.2, s * 0.03, 0.03], { at: [0, -s * 0.17, 0.27], surface: 'basalt', bevel: 0.004 })
      },
    },
    {
      name: 'boss',
      size: [1, 1],
      weight: 0.8,
      variants: 2,
      build(b, { w, variant }) {
        b.use({ surface: 'stone', bevel: 0.012 })
        const s = w * 0.7
        if (variant) {
          b.box([s, s, 0.06], { at: [0, 0, 0.01] })
          b.box([s * 0.74, 0.09, s * 0.74], { at: [0, 0, 0.075], turn: OUT, top: [0.05, 0.05], bevel: 0.006 })
        } else
          round(
            b,
            [
              [s * 0.5, -SINK],
              [s * 0.5, 0.03],
              [s * 0.42, 0.055],
              [s * 0.34, 0.04],
              [s * 0.3, 0.07],
              [s * 0.16, 0.115],
              [0.001, 0.13],
            ],
            { segments: 20 },
          )
      },
    },
  ],
})

// --- pipes and rivets ---

const pipe = (name: string, r: number, z: number, surface: string, weight: number, tint = '#ffffff') => ({
  name,
  weight,
  length: [7, 22] as const,
  straight(b: Builder, { unit, variant }: DetailContext) {
    b.use({ surface, tint })
    b.tube(
      [
        [0, -unit / 2, z],
        [0, unit / 2, z],
      ],
      r,
      { sides: 12, caps: false },
    )
    if (variant === 0) {
      // A clamp holds it to the wall.
      b.box([r * 3.4, unit * 0.17, 0.014], { at: [0, 0, 0.002], surface: 'iron', tint: '#ffffff' })
      b.sweep(
        Array.from({ length: 9 }, (_, i): V3 => [Math.cos((i / 8) * Math.PI) * r * 1.12, 0, z + Math.sin((i / 8) * Math.PI) * r * 1.12]),
        rect(0.008, unit * 0.17),
        { up: [0, 1, 0], surface: 'iron', tint: '#ffffff' },
      )
      for (const s of [-1, 1]) {
        b.box([0.01, unit * 0.17, z], { at: [s * r * 1.12, 0, z / 2], surface: 'iron', tint: '#ffffff' })
        b.stud([s * r * 1.45, 0, 0.009], [0, 0, 1], r * 0.2, { surface: 'steel', tint: '#ffffff' })
      }
    } else if (variant === 1) {
      // A flanged joint.
      for (const s of [-1, 1])
        b.lathe(
          [
            [r * 1.55, s * unit * 0.045 - unit * 0.03],
            [r * 1.55, s * unit * 0.045 + unit * 0.03],
          ],
          { at: [0, 0, z], segments: 14 },
        )
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2
        b.tube(
          [
            [Math.cos(a) * r * 1.3, -unit * 0.1, z + Math.sin(a) * r * 1.3],
            [Math.cos(a) * r * 1.3, unit * 0.1, z + Math.sin(a) * r * 1.3],
          ],
          r * 0.14,
          { surface: 'steel', tint: '#ffffff', sides: 6 },
        )
      }
    }
  },
  elbow(b: Builder, { unit }: DetailContext) {
    b.use({ surface, tint })
    const k = unit * 0.5
    const n = 8
    b.tube(
      [
        ...Array.from({ length: n + 1 }, (_, i): V3 => {
          const a = Math.PI - (i / n) * (Math.PI / 2)
          return [k + Math.cos(a) * k, -k + Math.sin(a) * k, z]
        }),
      ],
      r,
      { sides: 12, caps: false },
    )
    b.lathe(
      [
        [r * 1.28, -unit * 0.05],
        [r * 1.28, unit * 0.05],
      ],
      { at: [0, -k + unit * 0.05, z], segments: 14 },
    )
    b.lathe(
      [
        [r * 1.28, -unit * 0.05],
        [r * 1.28, unit * 0.05],
      ],
      { at: [k - unit * 0.05, 0, z], turn: [0, 0, Math.PI / 2], segments: 14 },
    )
  },
  end(b: Builder, { unit }: DetailContext) {
    b.use({ surface, tint })
    const n = 6
    const k = Math.min(z, unit * 0.4)
    b.tube(
      [
        [0, -unit / 2, z],
        [0, -k, z],
        ...Array.from({ length: n }, (_, i): V3 => {
          const a = ((i + 1) / n) * (Math.PI / 2)
          return [0, -k + Math.sin(a) * k, z - k + Math.cos(a) * k]
        }),
        [0, 0, -SINK],
      ],
      r,
      { sides: 12, caps: false },
    )
    round(
      b,
      [
        [r * 1.9, -SINK],
        [r * 1.9, 0.014],
        [r * 1.3, 0.02],
      ],
      { segments: 16, surface: 'iron', tint: '#ffffff' },
    )
    for (let i = 0; i < 6; i++)
      b.stud([Math.cos((i / 6) * 6.283) * r * 1.6, Math.sin((i / 6) * 6.283) * r * 1.6, 0.014], [0, 0, 1], r * 0.16, {
        surface: 'steel',
        tint: '#ffffff',
      })
  },
})

defineGreebleStyle({
  name: 'pipes',
  about: 'Riveted plates, pipes, valves, vents, and gauges, for engines, works, and ships.',
  unit: 0.25,
  running: 0.42,
  runners: [
    pipe('pipe', 0.05, 0.085, 'bronze', 1),
    pipe('thin-pipe', 0.024, 0.05, 'steel', 1.4),
    pipe('main', 0.082, 0.115, 'paint', 0.6, '#7b8f86'),
  ],
  details: [
    {
      name: 'plate-large',
      size: [4, 3],
      weight: 0.5,
      variants: 3,
      build(b, { w, h, variant }) {
        const [pw, ph] = [w - 0.03, h - 0.03]
        plate(b, pw, ph, 0.018, { surface: 'plate', tint: ['#ffffff', '#c9b9a6', '#a9b6b4'][variant], cut: 0.05 })
        rivets(b, pw - 0.07, ph - 0.07, 0.018, 0.13, 0.013, { surface: 'steel' })
        if (variant === 1) plate(b, pw * 0.6, ph * 0.5, 0.032, { surface: 'plate', cut: 0.04, low: 0 })
      },
    },
    {
      name: 'hatch',
      size: [3, 3],
      weight: 0.35,
      variants: 1,
      build(b, { w }) {
        const r = w * 0.44
        round(
          b,
          [
            [r, -SINK],
            [r, 0.035],
            [r * 0.93, 0.045],
            [r * 0.86, 0.045],
            [r * 0.84, 0.02],
          ],
          { surface: 'iron', segments: 28 },
        )
        round(
          b,
          [
            [r * 0.82, -SINK],
            [r * 0.82, 0.05],
            [r * 0.7, 0.065],
            [0.001, 0.085],
          ],
          { surface: 'plate', tint: '#b9c3c1', segments: 28 },
        )
        for (let i = 0; i < 12; i++)
          b.stud([Math.cos((i / 12) * 6.283) * r * 0.9, Math.sin((i / 12) * 6.283) * r * 0.9, 0.045], [0, 0, 1], 0.014, {
            surface: 'steel',
          })
        b.ring(r * 0.4, 0.014, { at: [0, 0, 0.14], turn: OUT, surface: 'bronze', segments: 24, sides: 8 })
        for (let i = 0; i < 3; i++)
          b.group({ turn: [0, 0, (i / 3) * Math.PI] }, () =>
            b.tube(
              [
                [-r * 0.4, 0, 0.14],
                [r * 0.4, 0, 0.14],
              ],
              0.01,
              { surface: 'bronze', sides: 6 },
            ),
          )
        round(
          b,
          [
            [0.03, 0.07],
            [0.03, 0.155],
          ],
          { surface: 'steel', segments: 10 },
        )
        for (const y of [-0.5, 0.5]) b.box([r * 0.42, 0.07, 0.05], { at: [-r * 0.98, y * r, 0.03], surface: 'iron', bevel: 0.008 })
      },
    },
    {
      name: 'vent',
      size: [2, 2],
      weight: 0.7,
      variants: 2,
      build(b, { w, h, variant }) {
        const [pw, ph] = [w - 0.05, h - 0.05]
        plate(b, pw, ph, 0.03, { surface: 'plate', tint: variant ? '#8e9c98' : '#ffffff', cut: 0.03 })
        b.box([pw * 0.8, ph * 0.72, 0.01], { at: [0, 0, 0.031], surface: 'rubber', bevel: 0 })
        const n = variant ? 5 : 7
        for (let i = 0; i < n; i++)
          b.box([pw * 0.78, (ph * 0.72) / n / 1.4, 0.012], {
            at: [0, ((i + 0.5) / n - 0.5) * ph * 0.7, 0.045],
            turn: [-0.6, 0, 0],
            surface: 'steel',
            bevel: 0.002,
          })
        rivets(b, pw - 0.05, ph - 0.05, 0.03, 0.4, 0.012, { surface: 'steel' })
      },
    },
    {
      name: 'tank',
      size: [2, 4],
      weight: 0.4,
      variants: 2,
      build(b, { w, h, variant }) {
        const r = w * 0.3
        const l = h * 0.8
        b.lathe(
          [
            [0.001, -l / 2],
            [r * 0.7, -l / 2 + r * 0.18],
            [r, -l / 2 + r * 0.55],
            [r, l / 2 - r * 0.55],
            [r * 0.7, l / 2 - r * 0.18],
            [0.001, l / 2],
          ],
          { at: [0, 0, r + 0.03], surface: 'paint', tint: variant ? '#b0563c' : '#c9b27a', segments: 22 },
        )
        for (const y of [-0.27, 0.27]) {
          b.lathe(
            [
              [r * 1.04, -0.022],
              [r * 1.04, 0.022],
            ],
            { at: [0, y * h, r + 0.03], surface: 'iron', segments: 22 },
          )
          b.box([r * 2.5, 0.06, 0.03], { at: [0, y * h, 0.005], surface: 'iron' })
          for (const s of [-1, 1]) b.box([0.02, 0.05, r + 0.03], { at: [s * r * 1.05, y * h, (r + 0.03) / 2], surface: 'iron' })
        }
        b.tube(
          [
            [0, l / 2 - 0.01, r + 0.03],
            [0, l / 2 + 0.05, r + 0.03],
            [0, l / 2 + 0.06, r * 0.5],
            [0, l / 2 + 0.06, -SINK],
          ],
          0.02,
          { surface: 'bronze', sides: 8 },
        )
      },
    },
    {
      name: 'box',
      size: [1, 2],
      weight: 0.7,
      variants: 2,
      build(b, { w, h, variant }) {
        const [pw, ph] = [w * 0.8, h * 0.84]
        b.box([pw, ph, 0.12], { at: [0, 0, 0.045], surface: 'paint', tint: variant ? '#6f7f78' : '#a69c86', bevel: 0.012 })
        b.box([pw * 0.8, ph * 0.86, 0.012], { at: [0, 0, 0.108], surface: 'paint', tint: variant ? '#6f7f78' : '#a69c86', bevel: 0.006 })
        for (const y of [0.3, 0.18])
          b.stud([pw * 0.2, y * ph, 0.114], [0, 0, 1], 0.015, { surface: 'glass', tint: y > 0.2 ? '#ff8a4a' : '#8fe08a', lamp: 0.9 })
        for (let i = 0; i < 3; i++)
          b.box([pw * 0.5, 0.014, 0.01], { at: [0, -ph * (0.1 + i * 0.09), 0.115], surface: 'rubber', bevel: 0.002 })
        b.tube(
          [
            [0, -ph / 2, 0.05],
            [0, -h / 2, 0.05],
          ],
          0.014,
          { surface: 'rubber', sides: 6 },
        )
      },
    },
    {
      name: 'plate',
      size: [2, 1],
      weight: 0.8,
      variants: 3,
      build(b, { w, h, variant }) {
        const [pw, ph] = [w - 0.03, h - 0.03]
        plate(b, pw, ph, 0.02, { surface: 'plate', tint: ['#ffffff', '#b79a86', '#94a3a0'][variant], cut: 0.025 })
        rivets(b, pw - 0.055, ph - 0.055, 0.02, 0.2, 0.012, { surface: 'steel' })
      },
    },
    {
      name: 'gauge',
      size: [1, 1],
      weight: 0.5,
      variants: 2,
      build(b, { w, variant }) {
        const r = w * 0.36
        round(
          b,
          [
            [r, -SINK],
            [r, 0.06],
            [r * 0.93, 0.075],
            [r * 0.82, 0.075],
            [r * 0.8, 0.055],
          ],
          { surface: 'bronze', segments: 22 },
        )
        round(
          b,
          [
            [r * 0.81, 0.02],
            [r * 0.81, 0.056],
          ],
          { surface: 'bone', tint: '#f6efdd', lamp: 0.5, segments: 22 },
        )
        for (let i = 0; i < 7; i++) {
          const a = -0.7 + (i / 6) * 4.54
          b.box([0.004, r * 0.16, 0.003], {
            at: [Math.cos(a) * r * 0.66, Math.sin(a) * r * 0.66, 0.058],
            turn: [0, 0, a - Math.PI / 2],
            surface: 'rubber',
            bevel: 0,
          })
        }
        b.box([0.007, r * 0.66, 0.004], {
          at: [0, 0, 0.062],
          turn: [0, 0, variant ? 0.9 : -0.6],
          surface: 'paint',
          tint: '#c0392b',
          bevel: 0,
        })
        b.stud([0, 0, 0.06], [0, 0, 1], 0.01, { surface: 'bronze' })
      },
    },
    {
      name: 'valve',
      size: [1, 1],
      weight: 0.5,
      variants: 2,
      build(b, { w, variant }) {
        round(
          b,
          [
            [w * 0.28, -SINK],
            [w * 0.28, 0.02],
            [w * 0.13, 0.03],
            [w * 0.13, 0.07],
            [w * 0.05, 0.08],
            [w * 0.05, 0.14],
          ],
          { surface: 'bronze', segments: 16 },
        )
        const r = w * 0.32
        const tint = variant ? '#b4402f' : '#d1a02e'
        b.ring(r, 0.012, { at: [0, 0, 0.13], turn: OUT, surface: 'paint', tint, segments: 20, sides: 7 })
        for (let i = 0; i < 2; i++)
          b.group({ turn: [0, 0, (i / 2) * Math.PI + 0.3] }, () =>
            b.box([r * 2, 0.018, 0.01], { at: [0, 0, 0.13], surface: 'paint', tint }),
          )
        b.stud([0, 0, 0.138], [0, 0, 1], 0.017, { surface: 'steel' })
      },
    },
    {
      name: 'bolt',
      size: [1, 1],
      weight: 0.35,
      variants: 2,
      build(b, { w, variant }) {
        const s = w * 0.6
        plate(b, s, s, 0.016, { surface: 'iron', cut: s * 0.18 })
        if (variant) b.extrude(ngon(s * 0.24, 6), 0.03, { at: [0, 0, 0.03], surface: 'steel', bevel: 0.005 })
        else rivets(b, s * 0.55, s * 0.55, 0.016, 0.3, 0.013, { surface: 'steel' })
      },
    },
  ],
})

// --- runes ---

const MAGIC = '#7fe3ff'
/** A bronze track with light running down the middle. */
const track = (path: V3[]) => (b: Builder) => {
  b.sweep(path, rect(0.085, 0.045), { up: [0, 0, 1], surface: 'bronze', bevel: 0.006, caps: false, crease: 40 })
  b.sweep(
    path.map(([x, y]): V3 => [x, y, 0.026]),
    rect(0.026, 0.014),
    { up: [0, 0, 1], surface: 'crystal', tint: MAGIC, glow: 0.62, bevel: 0, caps: false, crease: 40 },
  )
}

defineGreebleStyle({
  name: 'runes',
  about: 'Bronze machinery and carved signs joined by channels of light.',
  unit: 0.25,
  running: 0.42,
  center: {
    name: 'seal',
    size: [7, 7],
    build(b, { w }) {
      const r = w * 0.48
      b.use({ surface: 'bronze', bevel: 0.006 })
      round(
        b,
        [
          [r, -SINK],
          [r, 0.04],
          [r * 0.96, 0.06],
          [r * 0.9, 0.06],
          [r * 0.88, 0.03],
        ],
        { segments: 64 },
      )
      round(
        b,
        [
          [r * 0.885, -SINK],
          [r * 0.885, 0.03],
        ],
        { surface: 'basalt', tint: '#8f94a3', segments: 64 },
      )
      round(
        b,
        [
          [r * 0.66, 0],
          [r * 0.66, 0.05],
          [r * 0.62, 0.065],
          [r * 0.58, 0.05],
          [r * 0.58, 0.02],
        ],
        { segments: 56 },
      )
      const signs = 18
      for (let i = 0; i < signs; i++) {
        const a = (i / signs) * Math.PI * 2
        b.group({ at: [Math.sin(a) * r * 0.775, Math.cos(a) * r * 0.775, 0.031], turn: [0, 0, -a] }, () =>
          glyphs(b, {
            width: r * 0.15,
            height: r * 0.15,
            columns: 1,
            rows: 1,
            gap: 0,
            stroke: 0.15,
            raise: 0.006,
            surface: 'crystal',
            tint: MAGIC,
            glow: 0.6,
          }),
        )
      }
      // A star of rails inside the ring, and a stone at its heart.
      const points = 8
      for (let i = 0; i < points; i++) {
        const [a, c] = [(i / points) * Math.PI * 2, ((i + 3) / points) * Math.PI * 2]
        const [p, q]: V3[] = [
          [Math.sin(a) * r * 0.57, Math.cos(a) * r * 0.57, 0.04 + (i % 2) * 0.004],
          [Math.sin(c) * r * 0.57, Math.cos(c) * r * 0.57, 0.04 + (i % 2) * 0.004],
        ]
        b.beam(p, q, 0.03, 0.022, { front: [0, 0, 1], surface: 'gold', bevel: 0.004 })
        b.ball(0.035, {
          at: [Math.sin(a) * r * 0.62, Math.cos(a) * r * 0.62, 0.065],
          surface: 'crystal',
          tint: MAGIC,
          glow: 0.7,
          segments: 10,
        })
      }
      round(
        b,
        [
          [r * 0.26, 0],
          [r * 0.26, 0.06],
          [r * 0.22, 0.09],
          [r * 0.17, 0.09],
          [r * 0.16, 0.05],
        ],
        { surface: 'gold', segments: 32 },
      )
      round(
        b,
        [
          [r * 0.17, 0.03],
          [r * 0.16, 0.09],
          [r * 0.09, 0.15],
          [0.001, 0.165],
        ],
        { surface: 'crystal', tint: MAGIC, glow: 0.72, segments: 8, crease: 20 },
      )
      b.anchor('light', [0, 0, 0.5], { color: MAGIC, power: 0.7 })
    },
  },
  runners: [
    {
      name: 'channel',
      length: [6, 20],
      straight(b, { unit, variant }) {
        track([
          [0, -unit / 2, 0],
          [0, unit / 2, 0],
        ])(b)
        if (variant === 0) for (const s of [-1, 1]) b.box([0.03, 0.05, 0.06], { at: [s * 0.05, 0, 0.012], surface: 'gold', bevel: 0.006 })
      },
      elbow(b, { unit }) {
        const k = unit * 0.5
        track(
          Array.from({ length: 9 }, (_, i): V3 => {
            const a = Math.PI - (i / 8) * (Math.PI / 2)
            return [k + Math.cos(a) * k, -k + Math.sin(a) * k, 0]
          }),
        )(b)
      },
      end(b, { unit }) {
        track([
          [0, -unit / 2, 0],
          [0, 0, 0],
        ])(b)
        round(
          b,
          [
            [unit * 0.3, -SINK],
            [unit * 0.3, 0.035],
            [unit * 0.24, 0.05],
            [unit * 0.18, 0.05],
            [unit * 0.17, 0.03],
          ],
          { surface: 'bronze', segments: 18 },
        )
        round(
          b,
          [
            [unit * 0.17, 0.02],
            [unit * 0.16, 0.05],
            [unit * 0.08, 0.085],
            [0.001, 0.09],
          ],
          { surface: 'crystal', tint: MAGIC, glow: 0.68, segments: 8, crease: 20 },
        )
      },
    },
  ],
  details: [
    {
      name: 'gears',
      size: [3, 3],
      weight: 0.5,
      variants: 2,
      build(b, { w, variant }) {
        const wheel = (x: number, y: number, z: number, r: number, teeth: number, surface: string, turn: number) =>
          b.group({ at: [x, y, z], turn: [0, 0, turn] }, () => {
            const holes = Array.from({ length: r > 0.18 ? 5 : 0 }, (_, i): V2[] => {
              const [a0, a1] = [((i + 0.14) / 5) * Math.PI * 2, ((i + 0.86) / 5) * Math.PI * 2]
              const run = (k: number, from: number, to: number) =>
                Array.from(
                  { length: 5 },
                  (_, q): V2 => [Math.cos(from + ((to - from) * q) / 4) * r * k, Math.sin(from + ((to - from) * q) / 4) * r * k],
                )
              return [...run(0.7, a0, a1), ...run(0.36, a1 - 0.1, a0 + 0.1)]
            })
            b.extrude(gear(r, teeth), 0.034, { holes, crease: 30, surface, bevel: 0.004 })
            round(
              b,
              [
                [r * 0.2, -0.03],
                [r * 0.2, 0.03],
                [r * 0.12, 0.045],
              ],
              { surface: 'gold', segments: 12 },
            )
          })
        round(
          b,
          [
            [w * 0.47, -SINK],
            [w * 0.47, 0.02],
            [w * 0.44, 0.028],
          ],
          { surface: 'basalt', tint: '#8f94a3', segments: 40 },
        )
        const s = variant ? -1 : 1
        wheel(-w * 0.1 * s, w * 0.07, 0.055, w * 0.27, 20, 'bronze', 0)
        wheel(w * 0.21 * s, -w * 0.15, 0.055, w * 0.155, 12, 'gold', variant ? 0.12 : 0.05)
        wheel(w * 0.2 * s, w * 0.24, 0.082, w * 0.115, 10, 'steel', 0.3)
      },
    },
    {
      name: 'tablet',
      size: [2, 3],
      weight: 0.7,
      variants: 3,
      build(b, { w, h }) {
        plate(b, w * 0.86, h * 0.9, 0.034, { surface: 'basalt', tint: '#a4a8b6', cut: 0.05 })
        plate(b, w * 0.92, h * 0.08, 0.05, { at: [0, h * 0.44, 0], surface: 'bronze', cut: 0.015 })
        plate(b, w * 0.92, h * 0.08, 0.05, { at: [0, -h * 0.44, 0], surface: 'bronze', cut: 0.015 })
        glyphs(b, {
          at: [0, 0, 0.034],
          width: w * 0.62,
          height: h * 0.68,
          columns: 3,
          rows: 4,
          gap: 0.34,
          stroke: 0.15,
          raise: 0.005,
          surface: 'crystal',
          tint: MAGIC,
          glow: 0.52,
        })
      },
    },
    {
      name: 'sign',
      size: [2, 2],
      weight: 0.7,
      variants: 3,
      build(b, { w }) {
        const r = w * 0.44
        b.extrude(ngon(r, 8, Math.PI / 8), 0.05, { at: [0, 0, 0.005], surface: 'basalt', tint: '#a4a8b6', bevel: 0.01 })
        b.ring(r * 0.82, 0.011, { at: [0, 0, 0.032], turn: OUT, surface: 'gold', segments: 28, sides: 6 })
        glyphs(b, {
          at: [0, 0, 0.03],
          width: r * 0.95,
          height: r * 0.95,
          columns: 1,
          rows: 1,
          gap: 0,
          stroke: 0.13,
          raise: 0.008,
          surface: 'crystal',
          tint: MAGIC,
          glow: 0.62,
        })
      },
    },
    {
      name: 'piston',
      size: [1, 3],
      weight: 0.5,
      variants: 1,
      build(b, { w, h }) {
        const z = 0.07
        b.lathe(
          [
            [w * 0.24, -h * 0.46],
            [w * 0.24, h * 0.02],
            [w * 0.29, h * 0.03],
            [w * 0.29, h * 0.1],
            [w * 0.2, h * 0.11],
          ],
          { at: [0, 0, z], surface: 'bronze', segments: 18 },
        )
        b.lathe(
          [
            [w * 0.1, h * 0.1],
            [w * 0.1, h * 0.4],
          ],
          { at: [0, 0, z], surface: 'steel', segments: 12 },
        )
        b.lathe(
          [
            [w * 0.18, h * 0.38],
            [w * 0.2, h * 0.41],
            [w * 0.18, h * 0.46],
          ],
          { at: [0, 0, z], surface: 'gold', segments: 14 },
        )
        for (const y of [-0.36, -0.2, -0.04])
          b.lathe(
            [
              [w * 0.265, y * h - 0.012],
              [w * 0.265, y * h + 0.012],
            ],
            { at: [0, 0, z], surface: 'gold', segments: 18 },
          )
        b.box([w * 0.7, h * 0.09, 0.06], { at: [0, -h * 0.43, 0.02], surface: 'bronze' })
        b.box([w * 0.7, h * 0.09, 0.06], { at: [0, h * 0.42, 0.02], surface: 'bronze' })
      },
    },
    {
      name: 'gem',
      size: [1, 1],
      weight: 0.7,
      variants: 2,
      build(b, { w, variant }) {
        const s = w * 0.42
        b.extrude(variant ? ngon(s, 4) : ngon(s, 6), 0.05, { at: [0, 0, 0.005], surface: 'bronze', bevel: 0.01 })
        round(
          b,
          [
            [s * 0.62, 0.02],
            [s * 0.6, 0.045],
            [s * 0.3, 0.08],
            [0.001, 0.085],
          ],
          { surface: 'crystal', tint: variant ? '#ffb45e' : MAGIC, glow: 0.55, segments: variant ? 4 : 6, crease: 15 },
        )
      },
    },
    {
      name: 'fins',
      size: [2, 1],
      weight: 0.6,
      variants: 2,
      build(b, { w, h, variant }) {
        plate(b, w * 0.94, h * 0.86, 0.022, { surface: 'bronze', cut: 0.03 })
        const n = variant ? 6 : 8
        for (let i = 0; i < n; i++)
          b.box([(w * 0.8) / n / 2, h * 0.62, 0.05], {
            at: [((i + 0.5) / n - 0.5) * w * 0.82, 0, 0.04],
            surface: i % 2 ? 'bronze' : 'gold',
            bevel: 0.004,
          })
      },
    },
  ],
})

// --- hull panels ---

const HULL = ['#dfe3e6', '#c4cbd0', '#aab3b9']
const cable = (b: Builder, path: V3[]) => {
  for (const [x, r, tint] of [
    [-0.022, 0.011, '#ffffff'],
    [0, 0.013, '#c96f3a'],
    [0.022, 0.011, '#ffffff'],
  ] as const)
    b.tube(
      path.map(([px, py, pz], i): V3 => {
        const [a, c] = [path[Math.max(0, i - 1)], path[Math.min(path.length - 1, i + 1)]]
        const l = hypot(c[0] - a[0], c[1] - a[1]) || 1
        return [px + ((c[1] - a[1]) / l) * x, py - ((c[0] - a[0]) / l) * x, pz]
      }),
      r,
      { surface: 'rubber', tint, sides: 7, caps: false },
    )
}

defineGreebleStyle({
  name: 'panels',
  about: 'Layered hull plates, vents, hatches, cables, and running lights.',
  unit: 0.2,
  running: 0.2,
  runners: [
    {
      name: 'cable',
      length: [6, 18],
      straight(b, { unit, variant }) {
        cable(b, [
          [0, -unit / 2, 0.018],
          [0, unit / 2, 0.018],
        ])
        if (variant === 0) b.box([0.1, 0.035, 0.05], { at: [0, 0, 0.012], surface: 'paint', tint: '#5b6369', bevel: 0.006 })
      },
      elbow(b, { unit }) {
        const k = unit * 0.5
        cable(
          b,
          Array.from({ length: 9 }, (_, i): V3 => {
            const a = Math.PI - (i / 8) * (Math.PI / 2)
            return [k + Math.cos(a) * k, -k + Math.sin(a) * k, 0.018]
          }),
        )
      },
      end(b, { unit }) {
        cable(b, [
          [0, -unit / 2, 0.018],
          [0, -unit * 0.1, 0.018],
        ])
        b.box([0.12, 0.11, 0.07], { at: [0, 0, 0.02], surface: 'paint', tint: '#5b6369', bevel: 0.01 })
        b.stud([0.03, 0.025, 0.055], [0, 0, 1], 0.008, { surface: 'glass', tint: '#7dffb0', lamp: 1 })
      },
    },
  ],
  details: [
    {
      name: 'hull-large',
      size: [6, 4],
      weight: 0.8,
      variants: 3,
      build(b, { w, h, variant }) {
        const tint = HULL[variant]
        plate(b, w - 0.02, h - 0.02, 0.022, { surface: 'paint', tint, cut: 0.07 })
        plate(b, w * 0.5, h * 0.56, 0.04, {
          at: [-w * 0.17, h * 0.1, 0],
          surface: 'paint',
          tint: HULL[(variant + 1) % 3],
          cut: 0.05,
          low: 0.01,
        })
        for (let i = 0; i < 3; i++)
          b.box([w * 0.16, 0.018, 0.012], { at: [w * 0.3, h * (0.25 - i * 0.09), 0.027], surface: 'rubber', bevel: 0.003 })
        plate(b, w * 0.26, h * 0.2, 0.05, { at: [w * 0.27, -h * 0.26, 0], surface: 'plate', tint: '#8d979c', cut: 0.02, low: 0.01 })
        for (const [x, y] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ])
          b.stud([x * (w / 2 - 0.06), y * (h / 2 - 0.075), 0.022], [0, 0, 1], 0.011, { surface: 'steel' })
      },
    },
    {
      name: 'hull',
      size: [4, 3],
      weight: 0.9,
      variants: 3,
      build(b, { w, h, variant }) {
        plate(b, w - 0.02, h - 0.02, 0.03, { surface: 'paint', tint: variant === 2 ? '#c8733e' : HULL[variant], cut: 0.06 })
        if (variant !== 1)
          plate(b, w * 0.74, h * 0.3, 0.044, { at: [0, h * 0.2, 0], surface: 'paint', tint: HULL[2], cut: 0.03, low: 0.02 })
        else
          for (let i = 0; i < 4; i++)
            b.box([0.024, h * 0.6, 0.02], { at: [w * (0.12 + i * 0.08), 0, 0.035], surface: 'plate', bevel: 0.004 })
        b.box([w * 0.3, 0.014, 0.008], { at: [-w * 0.24, -h * 0.3, 0.032], surface: 'glass', tint: '#8fd6ff', lamp: 1, bevel: 0.002 })
      },
    },
    {
      name: 'grille',
      size: [3, 2],
      weight: 0.6,
      variants: 2,
      build(b, { w, h, variant }) {
        plate(b, w - 0.03, h - 0.03, 0.036, { surface: 'plate', tint: '#7c868c', cut: 0.04 })
        b.box([w * 0.8, h * 0.66, 0.008], { at: [0, 0, 0.036], surface: 'rubber', bevel: 0 })
        const n = variant ? 6 : 9
        for (let i = 0; i < n; i++)
          b.box([(w * 0.8) / n / 1.9, h * 0.66, 0.02], {
            at: [((i + 0.5) / n - 0.5) * w * 0.8, 0, 0.045],
            turn: [0, 0.5, 0],
            surface: 'plate',
            bevel: 0.002,
          })
      },
    },
    {
      name: 'hatch-square',
      size: [3, 3],
      weight: 0.22,
      variants: 1,
      build(b, { w }) {
        plate(b, w * 0.94, w * 0.94, 0.03, { surface: 'plate', tint: '#8d979c', cut: 0.09 })
        plate(b, w * 0.76, w * 0.76, 0.052, { surface: 'paint', tint: '#d8a63a', cut: 0.07, low: 0.01 })
        plate(b, w * 0.42, w * 0.42, 0.064, { surface: 'plate', tint: '#8d979c', cut: 0.05, low: 0.02 })
        b.tube(
          [
            [-w * 0.1, -0.03, 0.06],
            [-w * 0.1, -0.03, 0.1],
            [w * 0.1, -0.03, 0.1],
            [w * 0.1, -0.03, 0.06],
          ],
          0.01,
          { surface: 'steel', sides: 7 },
        )
        for (const s of [-1, 1])
          b.lathe(
            [
              [0.02, -0.05],
              [0.02, 0.05],
            ],
            { at: [-w * 0.42, s * w * 0.22, 0.04], surface: 'steel', segments: 10 },
          )
      },
    },
    {
      name: 'blocks',
      size: [2, 2],
      weight: 1,
      variants: 4,
      build(b, { w, h }) {
        // A handful of small boxes, different every time.
        plate(b, w * 0.94, h * 0.94, 0.016, { surface: 'plate', tint: '#98a2a7', cut: 0.03 })
        for (let i = 0; i < 6; i++) {
          const [x, y] = [((i % 2) - 0.5) * w * 0.44, (Math.floor(i / 2) - 1) * h * 0.29]
          const [bw, bh, bz] = [w * b.rng.range(0.18, 0.4), h * b.rng.range(0.12, 0.25), b.rng.range(0.03, 0.09)]
          b.box([bw, bh, bz], {
            at: [x, y, bz / 2],
            surface: i % 3 ? 'paint' : 'plate',
            tint: b.rng.pick([...HULL, '#5b6369']),
            bevel: 0.006,
          })
        }
      },
    },
    {
      name: 'light',
      size: [1, 1],
      weight: 0.5,
      variants: 2,
      build(b, { w, variant }) {
        const tint = variant ? '#ff8f5a' : '#8fd6ff'
        round(
          b,
          [
            [w * 0.36, -SINK],
            [w * 0.36, 0.022],
            [w * 0.28, 0.036],
            [w * 0.22, 0.036],
            [w * 0.21, 0.02],
          ],
          { surface: 'plate', tint: '#8d979c', segments: 18 },
        )
        round(
          b,
          [
            [w * 0.2, 0.01],
            [w * 0.17, 0.045],
            [0.001, 0.056],
          ],
          { surface: 'glass', tint, lamp: 1, segments: 14 },
        )
      },
    },
    {
      name: 'cap',
      size: [1, 1],
      weight: 0.7,
      variants: 2,
      build(b, { w, variant }) {
        plate(b, w * 0.84, w * 0.84, 0.026, { surface: 'paint', tint: HULL[variant], cut: 0.025 })
        if (variant)
          round(
            b,
            [
              [w * 0.26, 0.02],
              [w * 0.26, 0.06],
              [w * 0.2, 0.07],
            ],
            { surface: 'plate', segments: 14 },
          )
        else for (const s of [-1, 1]) b.box([w * 0.5, 0.02, 0.02], { at: [0, s * w * 0.14, 0.034], surface: 'plate', bevel: 0.004 })
      },
    },
  ],
})
