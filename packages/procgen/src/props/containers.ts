import { hypot } from '@gf/core'
import type { Builder } from '../geo/builder.ts'
import { hang, mix3, ngon, spline2, type V2, type V3 } from '../geo/shapes.ts'
import { defineProp } from './define.ts'
import { binding, boards, cushion, dyes, hoop, lid, staves, vessel } from './parts.ts'

defineProp({
  name: 'barrel',
  about: 'Oak staves in iron hoops, 90 cm tall. `open` holds something at its `item` anchor.',
  tags: ['container', 'wood', 'storage'],
  variants: ['closed', 'open', 'lying'],
  collide: 'cylinder',
  build(b, { wear, variant }) {
    const h = 0.9
    const radius = (t: number) => 0.262 + 0.072 * Math.sin(Math.PI * t) ** 0.85
    const make = () => {
      b.use({ surface: 'wood' })
      staves(b, { count: 16, height: h, thick: 0.024, radius, rows: 8, broken: wear > 0.7 ? 0.2 : 0 })
      if (variant !== 'open') lid(b, radius(0.96) - 0.022, h - 0.05)
      else b.anchor('item', [0, h * 0.75, 0])
      lid(b, radius(0.04) - 0.022, 0.035)
      for (const [t0, t1] of [
        [0.02, 0.075],
        [0.2, 0.25],
        [0.75, 0.8],
        [0.925, 0.98],
      ] as V2[])
        hoop(b, radius(t0), radius(t1), t0 * h, (t1 - t0) * h)
    }
    if (variant === 'lying') {
      b.group({ at: [-h / 2, 0.334, 0], turn: [0, 0, -Math.PI / 2] }, make)
      for (const x of [-0.24, 0.24])
        for (const s of [-1, 1]) b.box([0.07, 0.07, 0.16], { surface: 'wood', at: [x, 0.035, s * 0.25], top: [1, 0.35], ends: false })
    } else make()
  },
})

defineProp({
  name: 'crate',
  about: 'Nailed boards with corner battens. Holds small goods.',
  tags: ['container', 'wood', 'storage'],
  variants: ['closed', 'open'],
  build(b, { wear, variant }) {
    const w = 0.78
    const h = 0.68
    b.use({ surface: 'wood', tint: b.rng.pick(['#ffffff', '#efe3d2', '#d9cbb8']) })
    const n = 4
    for (let i = 0; i < 4; i++) {
      b.group({ turn: (i * Math.PI) / 2 }, () => {
        const side = w / 2 - 0.012
        boards(b, {
          width: w - (i % 2 ? 0.05 : 0),
          height: h - 0.03,
          count: n,
          across: true,
          at: [0, 0.015, side - 0.02],
          broken: wear * 0.22,
          ragged: 0.004,
        })
        const z = side + 0.006
        for (const s of [-1, 1]) b.piece('wood', () => b.box([0.075, h, 0.026], { at: [s * (w / 2 - 0.045), 0, z], from: 'base' }))
        b.piece('wood', () => b.beam([-w / 2 + 0.09, 0.05, z], [w / 2 - 0.09, h - 0.05, z], 0.07, 0.022, { bevel: 0.005 }))
        for (const s of [-1, 1])
          for (let k = 0; k < n; k++)
            b.stud([s * (w / 2 - 0.045 + (k % 2) * 0.012), 0.09 + (k * (h - 0.16)) / (n - 1), z + 0.013], [0, 0, 1], 0.008)
      })
    }
    boards(b, { width: w - 0.05, height: w - 0.05, count: 5, at: [0, 0.03, (w - 0.05) / 2], turn: [-Math.PI / 2, 0, 0] })
    if (variant === 'closed') {
      boards(b, {
        width: w + 0.01,
        height: w + 0.01,
        count: 5,
        at: [0, h + 0.004, (w + 0.01) / 2],
        turn: [-Math.PI / 2, 0, 0],
        broken: wear * 0.2,
      })
      for (const z of [-1, 1]) {
        b.piece('wood', () => b.box([w, 0.024, 0.07], { at: [0, h + 0.026, z * (w / 2 - 0.08)] }))
        for (let k = 0; k < 5; k++) b.stud([(k / 4 - 0.5) * (w - 0.14), h + 0.038, z * (w / 2 - 0.08)], [0, 1, 0], 0.008)
      }
    } else {
      b.use({ surface: 'straw', bevel: 0 }, () => b.box([w - 0.08, h * 0.55, w - 0.08], { from: 'base', at: [0, 0.05, 0] }))
      b.anchor('item', [0, h * 0.62, 0])
    }
  },
})

defineProp({
  name: 'chest',
  about: 'An iron-bound chest with a rounded lid. `open` shows what is inside.',
  tags: ['container', 'treasure', 'interact'],
  variants: ['closed', 'open', 'treasure'],
  build(b, { variant }) {
    const [w, d, h] = [0.92, 0.54, 0.4]
    b.use({ surface: 'wood', bevel: 0.006 })
    for (const s of [1, -1]) boards(b, { width: w, height: h, count: 3, across: true, thick: 0.03, at: [0, 0.03, s * (d / 2 - 0.015)] })
    for (const s of [1, -1])
      boards(b, { width: d - 0.06, height: h, count: 3, across: true, thick: 0.03, at: [s * (w / 2 - 0.015), 0.03, 0], turn: Math.PI / 2 })
    b.piece('wood', () => b.box([w - 0.04, 0.03, d - 0.04], { at: [0, 0.045, 0] }))
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        b.piece('wood', () => b.box([0.1, 0.05, 0.1], { at: [x * (w / 2 - 0.05), 0, z * (d / 2 - 0.05)], from: 'base', bevel: 0.01 }))
    const straps = [-w * 0.32, w * 0.32]
    b.use({ surface: 'iron', bevel: 0.003 })
    for (const x of [...straps, -w / 2 + 0.028, w / 2 - 0.028]) {
      for (const s of [1, -1]) b.box([0.055, h, 0.008], { at: [x, 0.03, s * (d / 2 + 0.003)], from: 'base' })
      for (let k = 0; k < 3; k++) b.stud([x, 0.09 + k * 0.14, d / 2 + 0.007], [0, 0, 1], 0.011)
    }
    for (const s of [1, -1]) {
      b.box([0.008, h, 0.055], { at: [s * (w / 2 + 0.003), 0.03, d / 2 - 0.03], from: 'base' })
      b.box([0.008, h, 0.055], { at: [s * (w / 2 + 0.003), 0.03, -d / 2 + 0.03], from: 'base' })
      b.ring(0.055, 0.009, { at: [s * (w / 2 + 0.014), 0.24, 0], turn: [0, 0, s * 1.35], segments: 14 })
    }
    b.box([w + 0.012, 0.03, 0.01], { at: [0, h + 0.012, d / 2 + 0.003] })

    // The lid swings on its back edge.
    const angle = variant === 'closed' ? 0 : -1.75
    b.group({ at: [0, h + 0.032, -d / 2], turn: [angle, 0, 0] }, () => {
      const n = 7
      const rise = 0.17
      const arc = (t: number): V3 => [0, Math.sin(Math.PI * t) ** 0.8 * rise, d * (0.5 + 0.5 * -Math.cos(Math.PI * t))]
      b.use({ surface: 'wood', bevel: 0.006 })
      for (let i = 0; i < n; i++) {
        const [p, q] = [arc(i / n), arc((i + 1) / n)]
        const m = mix3(p, q, 0.5)
        const a = Math.atan2(q[1] - p[1], q[2] - p[2])
        b.piece('wood', () => b.box([w, 0.03, hypot(q[1] - p[1], q[2] - p[2]) + 0.006], { at: m, turn: [-a, 0, 0] }))
      }
      const rim: V2[] = Array.from({ length: 13 }, (_, i) => {
        const p = arc(i / 12)
        return [p[2] - d / 2, p[1]]
      })
      for (const s of [1, -1])
        b.piece('wood', () => b.extrude([...rim].reverse(), 0.026, { at: [s * (w / 2 - 0.02), 0, d / 2], turn: -Math.PI / 2 }))
      b.use({ surface: 'iron', bevel: 0.002 })
      for (const x of [...straps, -w / 2 + 0.028, w / 2 - 0.028]) {
        const steps = b.level === 0 ? 10 : 4
        const path = Array.from({ length: steps + 1 }, (_, i): V3 => {
          const p = arc(i / steps)
          return [x, p[1] + 0.019, p[2]]
        })
        b.sweep(
          path,
          [
            [-0.0275, -0.004],
            [0.0275, -0.004],
            [0.0275, 0.004],
            [-0.0275, 0.004],
          ],
          { up: [0, 1, -0.001] },
        )
        for (const t of [0.22, 0.5, 0.78]) {
          const p = arc(t)
          b.stud([x, p[1] + 0.022, p[2]], [0, Math.sin(Math.PI * t), -Math.cos(Math.PI * t)], 0.011)
        }
      }
      b.box([0.13, 0.13, 0.014], { at: [0, -0.02, d + 0.006], bevel: 0.004 })
      b.use({ surface: 'gold' }, () => {
        b.ring(0.026, 0.006, { at: [0, -0.045, d + 0.018], turn: [1.2, 0, 0], segments: 12 })
        b.stud([0, 0.0, d + 0.012], [0, 0, 1], 0.014, { surface: 'gold' })
      })
    })
    if (variant === 'treasure') coins(b, w - 0.1, d - 0.1, h * 0.86, 90)
    b.anchor('interact', [0, 0, d / 2 + 0.55], { dir: [0, 0, -1] })
    b.anchor('item', [0, h * 0.8, 0])
  },
})

/** A heap of coins filling a box, highest in the middle. */
export function coins(b: Builder, w: number, d: number, top: number, count: number) {
  b.use({ surface: 'gold', bevel: 0 })
  const rows = Array.from({ length: 6 }, (_, i) =>
    Array.from({ length: 8 }, (_, j): V3 => {
      const [u, v] = [j / 7 - 0.5, i / 5 - 0.5]
      return [u * w, top - (u * u + v * v) * 0.22 + b.rng.range(-0.012, 0.012), -v * d]
    }),
  )
  b.grid(rows, { crease: 180 })
  for (let i = 0; i < count; i++) {
    const [u, v] = [b.rng.range(-0.46, 0.46), b.rng.range(-0.46, 0.46)]
    b.lathe(
      [
        [0.017, 0],
        [0.018, 0.002],
        [0.017, 0.004],
      ],
      {
        segments: 9,
        at: [u * w, top - (u * u + v * v) * 0.22 + b.rng.range(0, 0.014), v * d],
        turn: [b.rng.range(-0.7, 0.7), 0, b.rng.range(-0.7, 0.7)],
        crease: 40,
      },
    )
  }
}

defineProp({
  name: 'sack',
  about: 'A tied cloth sack of grain or flour.',
  tags: ['container', 'cloth', 'storage'],
  collide: 'cylinder',
  build(b, { color }) {
    const lean = b.rng.range(-0.1, 0.1)
    const plump = b.rng.range(0.9, 1.12)
    const s = b.rng.range(0, 6)
    const profile = spline2(
      [
        [0.2, 0],
        [0.285, 0.05],
        [0.325, 0.2],
        [0.3, 0.4],
        [0.2, 0.57],
        [0.085, 0.665],
        [0.06, 0.7],
        [0.075, 0.74],
        [0.13, 0.8],
        [0.15, 0.82],
      ],
      20,
    )
    b.bend(
      (p) => [p[0] + lean * p[1] * p[1] * 1.4, p[1], p[2] + Math.sin(p[1] * 5 + s) * 0.012],
      () => {
        b.lathe(
          profile.map(([r, y]) => [r * (y < 0.62 ? plump : 1), y]),
          {
            surface: 'linen',
            tint: color ?? b.rng.pick(['#b59a6c', '#a58a66', '#c4b08a']),
            segments: 30,
            crease: 180,
            // Lumps low down, gathers near the neck.
            bump: (a, y) =>
              Math.sin(a * 3 + s) * 0.012 * (y < 0.5 ? 1 : 0) +
              Math.sin(a * 11 + s) * 0.011 * Math.min(1, Math.max(0, (y - 0.42) * 5)) * (y > 0.72 ? 1.6 : 1),
            bevel: 0,
          },
        )
        b.ring(0.066, 0.011, { at: [0, 0.695, 0], surface: 'rope', sides: 6 })
        b.ring(0.064, 0.011, { at: [0, 0.713, 0], surface: 'rope', sides: 6 })
        b.rope(
          [
            [0.06, 0.7, 0.03],
            [0.1, 0.66, 0.06],
            [0.115, 0.57, 0.12],
          ],
          0.008,
        )
      },
    )
  },
})

defineProp({
  name: 'basket',
  about: 'Woven cane with a handle. `full` carries fruit.',
  tags: ['container', 'market', 'storage'],
  variants: ['empty', 'full', 'tall'],
  collide: 'cylinder',
  build(b, { variant }) {
    const tall = variant === 'tall'
    const h = tall ? 0.62 : 0.26
    const [r0, r1] = tall ? [0.2, 0.3] : [0.19, 0.255]
    const r = (t: number) => r0 + (r1 - r0) * t ** 0.7 + 0.012 * Math.sin(t * Math.PI)
    const line = Array.from({ length: 7 }, (_, i): V2 => [r(i / 6), (i / 6) * h])
    b.use({ surface: 'wicker', bevel: 0 })
    b.lathe(
      [
        ...line,
        [r(1) - 0.018, h],
        ...line
          .slice(1, 6)
          .reverse()
          .map(([x, y]): V2 => [x - 0.018, y]),
        [0, h * 0.18],
      ],
      { segments: 26, crease: 60 },
    )
    for (const [t, k] of [
      [1, 0.017],
      [0.03, 0.014],
    ] as V2[]) {
      const loop = ngon(r(t), 26).map(([x, z]): V3 => [x, t * h + 0.004, -z])
      b.rope(loop, k, { loop: true, surface: 'wicker' })
    }
    if (!tall) {
      const arc = Array.from({ length: 13 }, (_, i): V3 => {
        const a = (i / 12) * Math.PI
        return [Math.cos(a) * r(1), h * 0.86 + Math.sin(a) * 0.25, 0]
      })
      b.use({ surface: 'wicker' }, () => b.tube(arc, 0.011, { sides: 7 }))
    } else
      for (const s of [-1, 1])
        b.ring(0.05, 0.011, { at: [s * (r(0.85) + 0.01), h * 0.86, 0], turn: [0, 0, Math.PI / 2 - s * 0.4], segments: 12 })
    if (variant === 'full') fruit(b, r(0.8), h * 0.78, 11)
    b.anchor('item', [0, h * 0.7, 0])
  },
})

/** Apples and pears in a heap. */
export function fruit(b: Builder, radius: number, y: number, count: number) {
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + b.rng.range(-0.2, 0.2)
    const r = Math.sqrt((i + 0.3) / count) * radius * 0.82
    const tint = b.rng.pick(['#b8332a', '#c4502c', '#b98f2c', '#7d9436'])
    apple(b, [Math.cos(a) * r, y + (1 - (i / count) ** 1.4) * 0.055, Math.sin(a) * r], b.rng.range(0.036, 0.044), tint, [
      b.rng.range(-0.8, 0.8),
      0,
      b.rng.range(-0.8, 0.8),
    ])
  }
}
export function apple(b: Builder, at: V3, r: number, tint: string, turn: V3 = [0, 0, 0]) {
  b.group({ at, turn }, () => {
    b.lathe(
      [
        [0.002, -r * 0.72],
        [r * 0.45, -r * 0.86],
        [r * 0.86, -r * 0.5],
        [r, r * 0.12],
        [r * 0.82, r * 0.66],
        [r * 0.42, r * 0.84],
        [0.002, r * 0.6],
      ],
      { surface: 'skin', tint, segments: 12, crease: 180, caps: false, bevel: 0, wear: 0 },
    )
    b.tube(
      [
        [0, r * 0.55, 0],
        [0.003, r * 1.05, 0.002],
      ],
      0.0025,
      { surface: 'wood-dark', sides: 5 },
    )
  })
}

defineProp({
  name: 'urn',
  about: 'Fired clay jars: a tall amphora, a wide storage jar, a jug, or a cooking pot.',
  tags: ['container', 'clay', 'breakable'],
  variants: ['amphora', 'jar', 'jug', 'pot'],
  collide: 'cylinder',
  build(b, { variant, color }) {
    const outline: Record<string, V2[]> = {
      amphora: [
        [0.07, 0],
        [0.085, 0.02],
        [0.11, 0.08],
        [0.2, 0.3],
        [0.215, 0.45],
        [0.17, 0.6],
        [0.085, 0.7],
        [0.07, 0.8],
        [0.085, 0.85],
        [0.11, 0.87],
      ],
      jar: [
        [0.17, 0],
        [0.19, 0.02],
        [0.29, 0.2],
        [0.32, 0.4],
        [0.27, 0.58],
        [0.19, 0.66],
        [0.18, 0.7],
        [0.215, 0.74],
      ],
      jug: [
        [0.09, 0],
        [0.1, 0.015],
        [0.14, 0.1],
        [0.145, 0.18],
        [0.1, 0.28],
        [0.06, 0.34],
        [0.06, 0.39],
        [0.08, 0.42],
      ],
      pot: [
        [0.1, 0],
        [0.13, 0.015],
        [0.2, 0.1],
        [0.21, 0.17],
        [0.18, 0.23],
        [0.19, 0.27],
        [0.215, 0.285],
      ],
    }
    const line = spline2(outline[variant], 22)
    const top = line[line.length - 1][1]
    const clay = color ?? b.rng.pick(['#ffffff', '#e8cdb8', '#c9b7a6', '#f2d3b0'])
    b.use({ surface: 'adobe', tint: clay, wear: 0.4 })
    vessel(b, line, { segments: 32, deep: 0.35 })
    // Painted or incised bands.
    const at = (y: number) => line.reduce((p, q) => (Math.abs(q[1] - y) < Math.abs(p[1] - y) ? q : p))
    const paint = b.rng.pick(['#4a2f28', '#2f3f52', '#7a3426', '#3d4a35'])
    for (const t of [0.5, 0.56, 0.72]) {
      const [r, y] = at(top * t)
      const [r2, y2] = at(top * (t + 0.03))
      b.lathe(
        [
          [r - 0.004, y],
          [r + 0.0022, y],
          [r2 + 0.0022, y2],
          [r2 - 0.004, y2],
        ],
        { caps: false, tint: paint, segments: 32, bevel: 0 },
      )
    }
    const handle = (s: number, y0: number, y1: number, r0: number, r1: number, out: number) =>
      b.tube(
        spline3([
          [s * r0, y0, 0],
          [s * (Math.max(r0, r1) + out), y0 + (y1 - y0) * 0.35, 0],
          [s * (r1 + out * 0.8), y1 - 0.01, 0],
          [s * r1, y1, 0],
        ]),
        0.013,
        { sides: 8 },
      )
    if (variant === 'amphora') for (const s of [-1, 1]) handle(s, 0.55, 0.79, 0.185, 0.07, 0.03)
    if (variant === 'jug') handle(1, 0.14, 0.37, 0.135, 0.06, 0.05)
  },
})
const spline3 = (p: V3[]): V3[] => {
  const n = 12
  return Array.from({ length: n + 1 }, (_, i) => {
    // A cubic through four control points.
    const t = i / n
    const k = 1 - t
    const w = [k * k * k, 3 * k * k * t, 3 * k * t * t, t * t * t]
    return [0, 1, 2].map((c) => w.reduce((s, v, j) => s + v * p[j][c], 0)) as unknown as V3
  })
}

defineProp({
  name: 'bucket',
  about: 'A coopered pail with a bail handle.',
  tags: ['container', 'wood', 'tool'],
  collide: 'cylinder',
  build(b, { wear }) {
    const h = 0.3
    const radius = (t: number) => 0.12 + 0.035 * t
    b.use({ surface: 'wood' })
    staves(b, { count: 12, height: h, thick: 0.016, radius, rows: 2 })
    lid(b, radius(0.1) - 0.012, 0.03, 0.014, 3)
    for (const t of [0.12, 0.8]) hoop(b, radius(t), radius(t + 0.09), t * h, 0.09 * h, 0.003)
    const fallen = wear > 0.4
    const arc = Array.from({ length: 12 }, (_, i): V3 => {
      const a = (i / 11) * Math.PI
      const up = Math.sin(a) * 0.2
      return [Math.cos(a) * radius(1), h - 0.02 + (fallen ? up * 0.28 : up), fallen ? up * 0.95 : 0]
    })
    b.tube(arc, 0.0045, { surface: 'iron', sides: 6 })
    for (const s of [-1, 1]) b.box([0.012, 0.06, 0.03], { surface: 'iron', at: [s * radius(1), h - 0.02, 0], bevel: 0.002 })
    b.anchor('item', [0, h * 0.7, 0])
  },
})

defineProp({
  name: 'trough',
  about: 'A hollowed log for watering animals.',
  tags: ['container', 'farm', 'wood'],
  build(b) {
    const l = 1.7
    const r = 0.26
    const n = 14
    const ring = (x: number, k: number): V3[] =>
      Array.from({ length: n + 1 }, (_, i) => {
        const a = Math.PI + (i / n) * Math.PI
        return [x, 0.36 + Math.sin(a) * r * k, -Math.cos(a) * r * k]
      })
    b.use({ surface: 'bark-oak' })
    const wob = (x: number) => 1 + Math.sin(x * 5) * 0.03
    b.grid(
      [-l / 2, -l / 4, 0, l / 4, l / 2].map((x) => ring(x, wob(x)).reverse()),
      { crease: 60 },
    )
    b.use({ surface: 'wood-weathered' })
    b.grid(
      [-l / 2 + 0.09, 0, l / 2 - 0.09].map((x) => ring(x, 0.76)),
      { crease: 60 },
    )
    for (const s of [-1, 1]) {
      const half = Array.from({ length: n + 1 }, (_, i): V2 => {
        const a = Math.PI + (i / n) * Math.PI
        return [Math.cos(a) * r, Math.sin(a) * r]
      })
      b.extrude(half, 0.09, { at: [s * (l / 2 - 0.045), 0.36, 0], turn: Math.PI / 2, faces: 'end-grain' })
    }
    for (const s of [-1, 1]) b.box([l, 0.02, r * 0.26], { at: [0, 0.355, s * r * 0.88], bevel: 0.006 })
    for (const x of [-0.55, 0.55]) {
      for (const s of [-1, 1]) b.beam([x - 0.02, 0, s * 0.26], [x, 0.24, s * 0.1], 0.09, 0.08, { surface: 'wood' })
      b.box([0.1, 0.07, 0.42], { surface: 'wood', at: [x, 0.1, 0] })
    }
    // Still water.
    b.box([l - 0.18, 0.004, r * 1.3], { at: [0, 0.29, 0], surface: 'pool', bevel: 0, wear: 0 })
    b.anchor('interact', [0, 0, 0.7], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'bundle',
  about: 'Goods wrapped in cloth or hide and tied with cord.',
  tags: ['container', 'camp', 'cloth'],
  build(b, { color }) {
    const dye = color ?? b.rng.pick(dyes)
    const s: V3 = [b.rng.range(0.5, 0.62), b.rng.range(0.26, 0.34), b.rng.range(0.34, 0.42)]
    b.use({ surface: b.rng.chance(0.5) ? 'hide' : 'linen', tint: dye })
    cushion(b, s, { round: 0.09 })
    const loop = (x: number): V3[] => {
      const [y, z] = [s[1] + 0.018, s[2] / 2 + 0.006]
      const pts: V2[] = [
        [z * 0.7, 0],
        [z, s[1] * 0.35],
        [z * 0.96, s[1] * 0.75],
        [z * 0.6, y],
        [-z * 0.6, y],
        [-z * 0.96, s[1] * 0.75],
        [-z, s[1] * 0.35],
        [-z * 0.7, 0],
      ]
      return pts.map(([c, h]) => [x, h, c])
    }
    for (const x of [-s[0] * 0.24, s[0] * 0.24]) b.rope(loop(x), 0.008, { loop: true })
    b.rope(hang([-s[0] * 0.24, s[1] + 0.02, 0.02], [s[0] * 0.24, s[1] + 0.02, -0.02], -0.02, 6), 0.008)
    binding(b, 0.012, -0.03, 0.03, 0.006, { at: [0, s[1] + 0.035, 0], turn: [0, 0, Math.PI / 2] })
  },
})
