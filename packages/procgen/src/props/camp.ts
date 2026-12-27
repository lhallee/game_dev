import type { Builder } from '../geo/builder.ts'
import { dist, mix3, ngon, rect, spline, spline2, type V2, type V3 } from '../geo/shapes.ts'
import { defineProp } from './define.ts'
import { binding, branch, cushion, dyes, embers, sagLine } from './parts.ts'

/** Stones around burning logs. The flame itself is an effect placed at the `flame` anchor. */
export function campfire(b: Builder, radius = 0.42, lit = true) {
  b.use({ surface: 'ash', bevel: 0 }, () =>
    b.lathe(
      [
        [radius * 0.98, 0],
        [radius * 0.6, 0.022],
        [0, 0.03],
      ],
      { caps: false, segments: 16 },
    ),
  )
  const n = Math.round(radius * 32)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + b.rng.range(-0.08, 0.08)
    const s = ((radius * 2 * Math.PI) / n) * b.rng.range(0.8, 1.15)
    b.piece('stone', () =>
      b.stone([s, s * b.rng.range(0.62, 0.9), s * 0.85], {
        at: [Math.cos(a) * radius, s * 0.26, Math.sin(a) * radius],
        turn: a + b.rng.range(-0.3, 0.3),
        surface: 'stone',
        tint: b.rng.pick(['#8d8983', '#a39a8c', '#777878']),
        rounded: 0.55,
        bevel: 0.012,
      }),
    )
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + b.rng.range(-0.25, 0.25)
    const r = radius * 0.72
    b.piece('wood', () =>
      b.log(
        [
          [Math.cos(a) * r, 0.03, Math.sin(a) * r],
          [Math.cos(a) * -0.03, radius * b.rng.range(0.85, 1.05), Math.sin(a) * -0.03],
        ],
        radius * b.rng.range(0.085, 0.12),
        { surface: 'bark-oak', tint: '#6b5f58' },
      ),
    )
  }
  if (lit) embers(b, radius * 0.45, [0, 0.03, 0], 4.5)
  else
    for (let i = 0; i < 8; i++)
      b.stone([0.06, 0.05, 0.06], { at: [Math.cos(i * 2.4) * 0.12, 0.04, Math.sin(i * 2.4) * 0.12], surface: 'basalt', cuts: 6 })
}

defineProp({
  name: 'campfire',
  about: 'A ring of stones around leaning logs, lit or cold.',
  tags: ['camp', 'light', 'fire'],
  variants: ['lit', 'cold'],
  collide: 'cylinder',
  build(b, { variant }) {
    campfire(b, 0.42, variant === 'lit')
    b.anchor('interact', [0, 0, 1], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'cook-pot',
  about: 'An iron pot on a chain under a tripod, over a fire.',
  tags: ['camp', 'fire', 'food'],
  collide: 'cylinder',
  build(b) {
    campfire(b, 0.4)
    const top: V3 = [0, 1.42, 0]
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4
      const foot: V3 = [Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72]
      b.piece('wood', () =>
        branch(b, foot, [-Math.cos(a) * 0.07, top[1] + 0.13, -Math.sin(a) * 0.07], 0.026, { surface: 'bark-birch', bow: 0.02 }),
      )
    }
    binding(b, 0.045, top[1] - 0.05, top[1] + 0.04, 0.009)
    b.chain(
      [
        [0, top[1] - 0.05, 0],
        [0, 0.88, 0],
      ],
      0.006,
    )
    const [r, y] = [0.19, 0.5]
    b.use({ surface: 'iron', bevel: 0.003 })
    b.piece('metal', () => {
      b.lathe(
        spline2(
          [
            [0.02, y],
            [0.12, y + 0.015],
            [0.19, y + 0.09],
            [0.19, y + 0.17],
            [0.16, y + 0.23],
            [0.175, y + 0.255],
          ],
          14,
        ),
        { segments: 22, caps: false },
      )
      b.lathe(
        [
          [0.175, y + 0.255],
          [0.16, y + 0.257],
          [0.147, y + 0.23],
          [0.165, y + 0.19],
        ],
        { segments: 22, caps: false },
      )
      const bail = Array.from({ length: 11 }, (_, i): V3 => {
        const a = (i / 10) * Math.PI
        return [Math.cos(a) * r * 0.9, y + 0.23 + Math.sin(a) * 0.16, 0]
      })
      b.tube(bail, 0.006, { sides: 6 })
      for (let i = 0; i < 3; i++)
        b.beam(
          [Math.cos(i * 2.1) * 0.1, y - 0.045, Math.sin(i * 2.1) * 0.1],
          [Math.cos(i * 2.1) * 0.09, y + 0.03, Math.sin(i * 2.1) * 0.09],
          0.02,
          0.02,
        )
    })
    // Stew.
    b.use({ surface: 'leather', tint: '#c98f55', bevel: 0 }, () =>
      b.lathe(
        [
          [0.166, y + 0.19],
          [0, y + 0.194],
        ],
        { caps: false, segments: 18 },
      ),
    )
    for (let i = 0; i < 7; i++)
      b.stone([0.035, 0.026, 0.03], {
        at: [Math.cos(i * 2.4) * 0.028 * i ** 0.75, y + 0.194, Math.sin(i * 2.4) * 0.028 * i ** 0.75],
        surface: 'skin',
        tint: b.rng.pick(['#c8702c', '#8a9a4a', '#d8c08a']),
        cuts: 6,
      })
    b.anchor('smoke', [0, y + 0.3, 0], { power: 0.2 })
    b.anchor('interact', [0, 0, 1.1], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'tent',
  about: 'Canvas over a ridge pole, open at the front. `lean-to` is a single sloping sheet.',
  tags: ['camp', 'shelter', 'cloth'],
  variants: ['ridge', 'lean-to'],
  collide: 'none',
  build(b, { variant, color, wear }) {
    const tint = color ?? b.rng.pick(['#c9b48c', '#a8895e', '#8b9177', '#b3a89a'])
    const patch = b.rng.pick(dyes)
    const [w, h, l] = [2.1, 1.75, 2.5]
    b.use({ surface: 'bark-birch' })
    const pole = (from: V3, to: V3, r = 0.032) => b.piece('wood', () => branch(b, from, to, r, { surface: 'wood-weathered', bow: 0.015 }))
    const n = b.level === 0 ? 12 : 4
    const m = b.level === 0 ? 14 : 5
    const s = b.rng.range(0, 6)
    /** One side of the roof, sagging between the ridge and the pegs. */
    const slope = (side: number, z0: number, z1: number, foot: number) =>
      Array.from({ length: n + 1 }, (_, i) =>
        Array.from({ length: m + 1 }, (_, j): V3 => {
          const [t, u] = [i / n, j / m]
          const sag = Math.sin(t * Math.PI) * 0.1 * (0.5 + 0.5 * Math.sin(u * Math.PI)) + Math.sin(u * Math.PI * 4 + s) * 0.012 * t
          const dip = Math.sin(u * Math.PI) * 0.05
          const scallop = t === 1 ? Math.abs(Math.sin(u * Math.PI * 4)) * 0.05 : 0
          return [side * (t * foot - sag * 0.75), h - dip * (1 - t) - t * (h - 0.03) - sag * 0.5 + scallop, z0 + (z1 - z0) * u]
        }),
      )
    if (variant === 'lean-to') {
      for (const x of [-1, 1]) {
        pole([x * 1.1, 0, 0.7], [x * 1.1, 1.62, 0.7])
        b.anchor('attach', [x * 1.1, 1.62, 0.7])
      }
      pole([-1.35, 1.6, 0.72], [1.35, 1.6, 0.72])
      const rows = Array.from({ length: n + 1 }, (_, i) =>
        Array.from({ length: m + 1 }, (_, j): V3 => {
          const [t, u] = [i / n, j / m]
          const sag = Math.sin(t * Math.PI) * Math.sin(u * Math.PI) * 0.12
          return [(u - 0.5) * 2.5, 1.63 - t * 1.6 - sag, 0.72 - t * 1.75 - sag * 0.6]
        }),
      )
      b.sheet(rows, { surface: 'linen', tint, sway: 0.05 })
      for (const x of [-1, 1]) {
        sagLine(b, [x * 1.1, 1.58, 0.72], [x * 1.35, 0.03, 1.7], 0.05, 0.007)
        peg(b, [x * 1.35, 0, 1.7], [x * 0.2, 0, 0.5])
      }
      return
    }
    for (const z of [-1, 1]) {
      for (const x of [-1, 1]) pole([x * w * 0.47, 0, (z * l) / 2], [-x * 0.09, h + 0.13, (z * l) / 2])
      binding(b, 0.05, h - 0.03, h + 0.04, 0.008, { at: [0, 0, (z * l) / 2] })
      sagLine(b, [0, h - 0.02, (z * l) / 2], [0, 0.03, z * (l / 2 + 1.05)], 0.05, 0.008)
      peg(b, [0, 0, z * (l / 2 + 1.05)], [0, 0, z])
    }
    pole([0, h, -l / 2 - 0.18], [0, h, l / 2 + 0.18], 0.034)
    for (const side of [-1, 1]) {
      const rows = slope(side, side > 0 ? l / 2 : -l / 2, side > 0 ? -l / 2 : l / 2, w / 2)
      b.sheet(rows, { surface: 'linen', tint, sway: 0.06, swayAt: (i, j) => Math.sin((i / n) * Math.PI) * Math.sin((j / m) * Math.PI) })
      for (let k = 0; k <= 4; k++) {
        const z = (k / 4 - 0.5) * l
        peg(b, [side * (w / 2 + 0.06), 0, z], [side, 0, 0])
        b.rope(
          [
            [side * (w / 2 - 0.01), 0.05, z],
            [side * (w / 2 + 0.05), 0.03, z],
          ],
          0.007,
        )
      }
      if (wear > 0.3 && side > 0) {
        const at = rows[Math.floor(n * 0.5)]
        const c = at[Math.floor(m * 0.65)]
        b.sheet(
          [
            [-0.16, 0.17],
            [0.15, -0.14],
          ].map(([dy]) => [-0.16, 0, 0.16].map((dz): V3 => [c[0] - dy * 0.62 + 0.008, c[1] + dy, c[2] - dz])),
          { surface: 'linen', tint: patch, twoSided: false },
        )
      }
    }
    // Back wall, and a front pulled open to both sides.
    const tri = (z: number, x0: number, x1: number, pull: number) =>
      Array.from({ length: n + 1 }, (_, i) =>
        Array.from({ length: 7 }, (_, j): V3 => {
          const [t, u] = [i / n, j / 6]
          const half = (t * w) / 2 - Math.sin(t * Math.PI) * 0.07
          const x = (x0 + (x1 - x0) * u) * half
          return [x, h - t * (h - 0.02), z + Math.sin(u * 9 + t * 3) * 0.02 * t + pull * t * Math.sin(u * Math.PI)]
        }),
      )
    b.sheet(tri(-l / 2, 1, -1, 0), { surface: 'linen', tint })
    for (const side of [-1, 1])
      b.sheet(side > 0 ? tri(l / 2, 0.52, 0.98, 0.16) : tri(l / 2, -0.98, -0.52, 0.16), { surface: 'linen', tint, sway: 0.12 })
    b.anchor('door', [0, 0, l / 2 + 0.1], { dir: [0, 0, 1], size: [0.9, 1.5] })
    b.anchor('sleep', [0, 0.05, 0], { dir: [0, 0, -1] })
  },
})

/** A wooden tent peg leaning away from the pull of its line. */
function peg(b: Builder, at: V3, pull: V3) {
  b.piece('wood', () =>
    b.beam([at[0] - pull[0] * 0.03, -0.05, at[2] - pull[2] * 0.03], [at[0] + pull[0] * 0.06, 0.13, at[2] + pull[2] * 0.06], 0.026, 0.026, {
      surface: 'wood',
      top: [0.7, 0.7],
    }),
  )
}

defineProp({
  name: 'hide-tent',
  about: 'A tall cone of poles covered in stitched hides, with a smoke hole and a door flap.',
  tags: ['camp', 'shelter', 'hide'],
  collide: 'none',
  build(b, { color }) {
    const [r, h] = [1.75, 3.1]
    const poles = 11
    const apex: V3 = [0, h * 0.95, -0.12]
    for (let i = 0; i < poles; i++) {
      const a = (i / poles) * Math.PI * 2 + 0.12
      const foot: V3 = [Math.cos(a) * r, 0, Math.sin(a) * r]
      const end = mix3(foot, [apex[0] + b.rng.range(-0.05, 0.05), apex[1], apex[2] + b.rng.range(-0.05, 0.05)], b.rng.range(1.13, 1.22))
      b.piece('wood', () => branch(b, foot, end, 0.034, { surface: 'wood-weathered', bow: 0.01, taper: 0.55 }))
    }
    binding(b, 0.1, apex[1] - 0.09, apex[1] + 0.01, 0.012, { at: [apex[0], 0, apex[2]] })
    // The cover wraps from one side of the door around to the other.
    const tones = color ? [color] : ['#ffffff', '#efe2cf', '#e2cfb4', '#f7ead6']
    const gap = 0.3
    const panels = 9
    const m = b.level === 0 ? 5 : 2
    const n = b.level === 0 ? 12 : 4
    const top = 0.86
    for (let p = 0; p < panels; p++) {
      const a0 = Math.PI / 2 + gap + (p / panels) * (Math.PI * 2 - gap * 2)
      const a1 = Math.PI / 2 + gap + ((p + 1.05) / panels) * (Math.PI * 2 - gap * 2)
      const ragged = b.rng.range(0, 6)
      const rows = Array.from({ length: n + 1 }, (_, i) =>
        Array.from({ length: m + 1 }, (_, j): V3 => {
          const t = 1 - i / n
          const a = Math.max(a0 + ((a1 - a0) * (m - j)) / m, 0)
          const k = t * top
          // Hides hang slightly inward between the poles.
          const between = Math.abs(Math.sin(((a - 0.12) * poles) / 2))
          const out = r * (1 - k) + 0.05 - between * 0.075 * (1 - k)
          const low = i === n ? 0.05 + 0.05 * Math.sin(a * 9 + ragged) : 0
          return [Math.cos(a) * out + apex[0] * k, k * apex[1] + low, Math.sin(a) * out + apex[2] * k]
        }),
      )
      b.piece('cloth', () =>
        b.sheet(rows, { surface: 'hide', tint: b.rng.pick(tones), sway: 0.03, swayAt: (i) => Math.sin((i / n) * Math.PI) }),
      )
    }
    // Door flap, tied back.
    const flap = Array.from({ length: 9 }, (_, i) =>
      Array.from({ length: 6 }, (_, j): V3 => {
        const [t, u] = [i / 8, j / 5]
        const k = 0.6 * (1 - t)
        const a = Math.PI / 2 + gap - u * gap * 1.2
        const out = r * (1 - k) + 0.09 + Math.sin(u * Math.PI) * 0.14 * t
        return [Math.cos(a) * out, k * apex[1] + 0.06, Math.sin(a) * out + apex[2] * k]
      }),
    )
    b.piece('cloth', () => b.sheet(flap, { surface: 'hide', tint: tones[0], sway: 0.1 }))
    // Lacing pins above the door.
    for (let i = 0; i < 6; i++) {
      const k = 0.5 + i * 0.058
      const z = Math.sin(Math.PI / 2) * (r * (1 - k)) + apex[2] * k + 0.07
      b.tube(
        [
          [-0.11, k * apex[1], z - 0.01],
          [0.11, k * apex[1] + 0.01, z],
        ],
        0.007,
        { surface: 'wood', sides: 5 },
      )
    }
    const close = Array.from({ length: 6 }, (_, i) =>
      Array.from({ length: 5 }, (_, j): V3 => {
        const k = 0.85 - (i / 5) * 0.36
        const a = Math.PI / 2 - gap * 1.1 + (1 - j / 4) * gap * 2.2
        return [Math.cos(a) * (r * (1 - k) + 0.055), k * apex[1], Math.sin(a) * (r * (1 - k) + 0.055) + apex[2] * k]
      }),
    )
    b.piece('cloth', () => b.sheet(close, { surface: 'hide', tint: tones[tones.length - 1] }))
    // Stones hold the hem down.
    for (let i = 0; i < 16; i++) {
      const a = Math.PI / 2 + gap + 0.1 + (i / 15) * (Math.PI * 2 - gap * 2 - 0.2)
      const s = b.rng.range(0.14, 0.24)
      b.piece('stone', () =>
        b.stone([s * 1.3, s * 0.8, s], {
          at: [Math.cos(a) * (r + 0.13), s * 0.25, Math.sin(a) * (r + 0.13)],
          turn: a,
          surface: 'stone',
          rounded: 0.6,
        }),
      )
    }
    b.anchor('smoke', [apex[0], apex[1] + 0.2, apex[2]], { power: 0.5 })
    b.anchor('chimney', [apex[0], apex[1], apex[2]])
    b.anchor('door', [0, 0, r + 0.05], { dir: [0, 0, 1], size: [0.9, 1.5] })
    b.anchor('sleep', [0.7, 0.05, -0.5], { dir: [0, 0, 1] })
  },
})

defineProp({
  name: 'bedroll',
  about: 'A sleeping roll, laid out or tied up.',
  tags: ['camp', 'cloth', 'sleep'],
  variants: ['open', 'rolled'],
  collide: 'none',
  build(b, { variant, color }) {
    const tint = color ?? b.rng.pick(dyes)
    if (variant === 'rolled') {
      const turns = 3.2
      const steps = b.level === 0 ? 44 : 16
      const line = Array.from({ length: steps }, (_, i): V2 => {
        const t = i / (steps - 1)
        const r = 0.03 + t * 0.1
        const a = t * turns * Math.PI * 2
        return [Math.cos(a) * r, Math.sin(a) * r]
      })
      const rows = [-0.3, -0.29, 0.29, 0.3].map((x, k) => line.map(([p, q]): V3 => [x, 0.132 + q * (k === 0 || k === 3 ? 0.96 : 1), p]))
      b.sheet(rows, { surface: 'wool', tint, crease: 180 })
      for (const x of [-0.17, 0.17]) b.ring(0.138, 0.011, { at: [x, 0.134, 0], turn: [0, 0, Math.PI / 2], surface: 'leather', sides: 6 })
      b.tube(
        spline(
          [
            [-0.17, 0.27, 0],
            [-0.08, 0.32, 0],
            [0.08, 0.32, 0],
            [0.17, 0.27, 0],
          ],
          8,
        ),
        0.011,
        { surface: 'leather', sides: 6 },
      )
      return
    }
    cushion(b, [0.78, 0.055, 1.95], { surface: 'hide', round: 0.08 })
    cushion(b, [0.44, 0.1, 0.27], { at: [0, 0.05, -0.8], surface: 'linen' })
    const s = b.rng.range(0, 6)
    const n = b.level === 0 ? 14 : 5
    const rows = Array.from({ length: n + 1 }, (_, i) =>
      Array.from({ length: 11 }, (_, j): V3 => {
        const [t, u] = [i / n, j / 10 - 0.5]
        const crumple = Math.sin(t * 9 + u * 5 + s) * 0.014 + Math.sin(u * 13 + t * 4) * 0.01
        const edge = Math.max(0, Math.abs(u) - 0.42) * 0.55
        return [u * 0.84 + crumple, 0.092 + crumple - edge, -0.5 + t * 1.42]
      }),
    )
    b.sheet(rows, { surface: 'wool', tint })
    b.sheet(
      [0, 0.5, 1].map((t) => rows[0].map((p): V3 => [p[0] * 1.01, p[1] + 0.014 + Math.sin(t * Math.PI) * 0.018, p[2] + t * 0.2])),
      { surface: 'linen' },
    )
    b.anchor('sleep', [0, 0.1, 0], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'log-seat',
  about: 'A felled log flattened on top, for sitting by a fire.',
  tags: ['camp', 'seat', 'wood'],
  build(b) {
    const l = b.rng.range(1.3, 1.7)
    const r = 0.2
    b.log(
      [
        [-l / 2, r * 0.92, 0],
        [0, r * 0.97, b.rng.range(-0.04, 0.04)],
        [l / 2, r * 0.9, 0],
      ],
      (t) => r * (1.04 - t * 0.12),
      { surface: b.rng.pick(['bark-oak', 'bark-pine']) },
    )
    // A stub where a branch was cut.
    const x = b.rng.range(-0.4, 0.4)
    b.log(
      [
        [x, r, r * 0.6],
        [x + 0.06, r * 1.5, r * 1.35],
      ],
      0.05,
      { surface: 'bark-oak' },
    )
    for (const s of [-1, 1]) b.stone([0.2, 0.13, 0.17], { at: [s * l * 0.32, 0.035, r * 0.86], surface: 'stone', rounded: 0.5 })
    for (const k of [-0.4, 0.4]) b.anchor('sit', [k, r * 1.9, 0], { dir: [0, 0, 1] })
  },
})

defineProp({
  name: 'woodpile',
  about: 'Split logs stacked between posts.',
  tags: ['camp', 'farm', 'wood', 'storage'],
  build(b) {
    const [w, h, d] = [1.5, 0.85, 0.46]
    for (const s of [-1, 1])
      for (const z of [-1, 1])
        b.piece('wood', () =>
          branch(b, [s * (w / 2 + 0.05), -0.05, z * 0.15], [s * (w / 2 + 0.09), h + b.rng.range(0.12, 0.25), z * 0.15], 0.04),
        )
    let y = 0
    let row = 0
    while (y < h - 0.05) {
      const r = b.rng.range(0.062, 0.078)
      const n = Math.floor(w / (r * 2.02))
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5 + (row % 2) * 0.42) * (w / n)
        if (x > w / 2 - r * 0.4) continue
        const k = r * b.rng.range(0.82, 1.06)
        const long = d * b.rng.range(0.92, 1.08)
        const z = b.rng.range(-0.025, 0.025)
        const at: V3 = [x, y + r, z]
        const roll = b.rng.range(0, 6.28)
        if (b.rng.chance(0.55))
          b.piece('wood', () => {
            // A quarter split from a bigger log: two flat faces and a bark back.
            const back = Array.from(
              { length: 5 },
              (_, q): V2 => [Math.cos(-0.72 + q * 0.36) * k * 1.5 - k * 0.72, Math.sin(-0.72 + q * 0.36) * k * 1.5],
            )
            b.extrude([[-k * 0.85, 0], ...back], long, { at, turn: [0, 0, roll], surface: 'wood', faces: 'end-grain' })
          })
        else
          b.piece('wood', () =>
            b.log(
              [
                [at[0], at[1], z - long / 2],
                [at[0], at[1], z + long / 2],
              ],
              k,
              { surface: 'bark-oak' },
            ),
          )
      }
      y += r * 1.72
      row++
    }
  },
})

defineProp({
  name: 'drying-rack',
  about: 'Poles for drying fish, hides, or herbs.',
  tags: ['camp', 'food', 'wood'],
  variants: ['fish', 'hide', 'herbs'],
  collide: 'none',
  build(b, { variant, color }) {
    const [w, h] = [1.9, 1.55]
    for (const s of [-1, 1]) {
      for (const z of [-1, 1])
        b.piece('wood', () =>
          branch(b, [s * (w / 2), 0, z * 0.42], [s * (w / 2 - 0.03), h + 0.16, -z * 0.07], 0.03, { surface: 'wood-weathered' }),
        )
      binding(b, 0.045, h - 0.06, h + 0.02, 0.008, { at: [s * (w / 2 - 0.02), 0, 0] })
    }
    b.piece('wood', () =>
      branch(b, [-w / 2 - 0.2, h + 0.02, 0], [w / 2 + 0.2, h + 0.02, 0], 0.028, { surface: 'wood-weathered', bow: 0.012 }),
    )
    if (variant === 'hide') {
      const n = b.level === 0 ? 11 : 4
      const wide = 1.35
      const rows = Array.from({ length: n + 1 }, (_, i) =>
        Array.from({ length: 13 }, (_, j): V3 => {
          const [t, u] = [i / n, (j / 12) * 2 - 1]
          // Four leg flaps and a neck give it an animal's outline.
          const waist = 0.72 + 0.28 * Math.abs(Math.cos(t * Math.PI))
          const low = t === 1 ? Math.abs(Math.sin(u * 3.1)) * 0.12 : 0
          return [
            (u * waist * wide) / 2,
            h - 0.02 - t * 1.15 - (i === 0 ? Math.abs(Math.sin(u * 7)) * 0.03 : 0) + low,
            0.02 + Math.sin(u * 3 + t * 2) * 0.03 * t,
          ]
        }),
      )
      b.piece('cloth', () => b.sheet(rows, { surface: 'hide', tint: color, sway: 0.1 }))
      for (let k = 0; k <= 6; k++) {
        const x = (k / 6 - 0.5) * wide * 0.98
        b.rope(
          [
            [x, h - 0.05, 0.03],
            [x * 1.02, h + 0.05, 0.01],
          ],
          0.006,
        )
      }
      return
    }
    const n = variant === 'fish' ? 8 : 9
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * (w - 0.3)
      if (variant === 'fish') {
        b.piece('cloth', () => fish(b, [x, h - 0.1, 0], 0.3 * b.rng.range(0.85, 1.15), [Math.PI / 2, 0, b.rng.range(-0.15, 0.15)]))
        b.rope(
          [
            [x, h - 0.09, 0],
            [x, h + 0.04, 0],
          ],
          0.005,
        )
      } else {
        const long = b.rng.range(0.32, 0.5)
        const tint = b.rng.pick(['#7c8a4a', '#8f7d9a', '#a8894a', '#5f7a52'])
        for (let k = 0; k < 9; k++) {
          const a = k * 2.4
          const out = 0.02 + k * 0.007
          b.tube(
            [
              [x, h - 0.03, 0],
              [x + Math.cos(a) * out * 0.6, h - long * 0.5, Math.sin(a) * out * 0.6],
              [x + Math.cos(a) * out * 1.5, h - long * b.rng.range(0.85, 1), Math.sin(a) * out * 1.5],
            ],
            (t) => 0.003 + t ** 3 * 0.016,
            { surface: 'straw', tint, sides: 5 },
          )
        }
        binding(b, 0.015, h - 0.08, h - 0.05, 0.005, { at: [x, 0, 0] })
      }
    }
  },
})

/** A fish lying along +Z with its nose at `at`. */
export function fish(b: Builder, at: V3, l: number, turn: V3 = [0, 0, 0], tint?: string) {
  b.group({ at, turn }, () => {
    const color = tint ?? b.rng.pick(['#8fa3a8', '#a8957a', '#7f8f7a'])
    b.use({ surface: 'scales-fine', tint: color, bevel: 0 })
    const n = b.level === 0 ? 10 : 5
    const rows = Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n
      const r = l * 0.13 * Math.sin(Math.min(1, t * 1.12 + 0.05) * Math.PI) ** 0.72 * (t > 0.85 ? 0.7 : 1) + 0.0015
      return ngon(1, 10).map(([x, y]): V3 => [x * r * 0.55, y * r, t * l * 0.86])
    })
    b.loft(rows, { crease: 180, turnUv: false })
    const tail: V2[] = [
      [0, -0.015 * l],
      [0.12, -0.13],
      [0.17, -0.12],
      [0.12, 0],
      [0.17, 0.12],
      [0.12, 0.13],
      [0, 0.015 * l],
    ].map(([z, y]): V2 => [(z * l) / 1, y * l])
    b.extrude(tail, 0.004, { at: [0, 0, l * 0.83], turn: -Math.PI / 2, surface: 'skin', tint: color })
    b.extrude(
      [
        [0.3, 0.09],
        [0.62, 0.07],
        [0.42, 0.19],
      ].map(([z, y]): V2 => [z * l, y * l]),
      0.004,
      { turn: -Math.PI / 2, surface: 'skin', tint: color },
    )
    for (const s of [-1, 1]) b.ball(l * 0.014, { at: [s * l * 0.045, l * 0.03, l * 0.09], surface: 'crystal', tint: '#1a1a1c' })
  })
}

defineProp({
  name: 'training-dummy',
  about: 'A straw figure on a post to practice on.',
  tags: ['camp', 'combat', 'wood'],
  collide: 'cylinder',
  build(b, { color }) {
    const dye = color ?? b.rng.pick(dyes)
    b.use({ surface: 'wood-weathered' })
    b.piece(
      'wood',
      () =>
        b.log(
          [
            [0, -0.1, 0],
            [0, 1.75, 0],
          ],
          0.06,
          { surface: 'bark-oak' },
        ),
      { anchored: true },
    )
    for (let i = 0; i < 4; i++)
      b.piece('wood', () => b.beam([Math.cos(i * 1.57 + 0.4) * 0.42, 0, Math.sin(i * 1.57 + 0.4) * 0.42], [0, 0.42, 0], 0.06, 0.05))
    b.piece('wood', () => branch(b, [-0.62, 1.32, 0], [0.62, 1.35, 0], 0.036, { surface: 'bark-oak' }))
    b.piece('cloth', () => {
      b.lathe(
        spline2(
          [
            [0.12, 0.78],
            [0.2, 0.86],
            [0.23, 1.02],
            [0.2, 1.2],
            [0.24, 1.36],
            [0.2, 1.48],
            [0.07, 1.54],
          ],
          16,
        ),
        {
          surface: 'linen',
          tint: '#b59a6c',
          segments: 22,
          crease: 180,
          bump: (a, y) => 0.012 * Math.sin(a * 9) * Math.abs(Math.sin(y * 9)),
        },
      )
      for (const y of [0.9, 1.1]) b.ring(y > 1 ? 0.215 : 0.212, 0.012, { at: [0, y, 0], surface: 'rope', sides: 6 })
      b.sheet(
        Array.from({ length: 6 }, (_, i) =>
          Array.from({ length: 9 }, (_, j): V3 => {
            const a = Math.PI * (0.18 + (j / 8) * 0.64)
            const r = 0.25 + i * 0.008
            return [-Math.cos(a) * r * -1, 1.42 - i * 0.1, Math.sin(a) * r]
          }).reverse(),
        ),
        { surface: 'linen', tint: dye, sway: 0.04 },
      )
    })
    b.piece('cloth', () => {
      b.ball(0.135, { at: [0, 1.7, 0], surface: 'linen', tint: '#c4ab7e', squash: 1.12 })
      b.ring(0.085, 0.012, { at: [0, 1.57, 0], surface: 'rope', sides: 6 })
      for (const s of [-1, 1])
        for (const k of [-1, 1])
          b.beam([s * 0.05 - 0.02, 1.72 - 0.02 * k, 0.134], [s * 0.05 + 0.02, 1.72 + 0.02 * k, 0.134], 0.008, 0.008, {
            surface: 'leather',
            tint: '#2a211c',
          })
    })
    for (const s of [-1, 1])
      b.piece('cloth', () => {
        for (let k = 0; k < 12; k++) {
          const a = k * 2.4
          b.tube(
            [
              [s * 0.5, 1.34, 0],
              [s * 0.72, 1.34 + Math.sin(a) * 0.05, Math.cos(a) * 0.05],
            ],
            0.006,
            { surface: 'straw', sides: 4 },
          )
        }
        binding(b, 0.045, 0.47, 0.53, 0.008, { at: [0, 1.34, 0], turn: [0, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2] })
      })
    // A painted target on the chest.
    for (const [r, t, z] of [
      [0.12, '#e6dcc0', 0.262],
      [0.08, dye, 0.266],
      [0.036, '#e6dcc0', 0.27],
    ] as [number, string, number][])
      b.extrude(ngon(r, 18), 0.006, { at: [0, 1.2, z - 0.012], surface: 'linen', tint: t, bevel: 0 })
  },
})

defineProp({
  name: 'hay',
  about: 'A loose stack or a tied bale.',
  tags: ['farm', 'storage'],
  variants: ['stack', 'bale'],
  build(b, { variant }) {
    b.use({ surface: 'straw', bevel: 0.03, wear: 0 })
    if (variant === 'bale') {
      b.box([1.05, 0.46, 0.5], { from: 'base', bevel: 0.035, loose: 0.015 })
      for (const x of [-0.26, 0.26])
        b.rope(
          rectLoop(0.475, 0.515).map(([z, y]): V3 => [x, y + 0.232, z]),
          0.008,
          { loop: true },
        )
      strands(b, 40, (i) => [(((i * 0.618) % 1) - 0.5) * 1.05, 0.46 * ((i * 0.37) % 1), i % 2 ? 0.25 : -0.25], 0.09)
      return
    }
    const line = spline2(
      [
        [1.12, 0],
        [1.2, 0.3],
        [1.1, 0.8],
        [0.82, 1.35],
        [0.4, 1.8],
        [0.1, 1.98],
      ],
      12,
    )
    b.lathe(line, { segments: 26, crease: 180, bump: (a, y) => Math.sin(a * 5 + y * 3) * 0.05 + Math.sin(a * 11 - y * 7) * 0.025 })
    b.lathe(
      [
        [0.1, 1.95],
        [0.05, 2.12],
        [0.12, 2.3],
      ],
      { segments: 9 },
    )
    strands(
      b,
      90,
      (i) => {
        const t = ((i * 0.618) % 1) ** 1.3
        const [r, y] = line[Math.floor(t * (line.length - 1))]
        return [Math.cos(i * 2.4) * r, y, Math.sin(i * 2.4) * r]
      },
      0.22,
    )
    b.log(
      [
        [0.55, 0, 1.35],
        [0.2, 1.75, 0.55],
      ],
      0.02,
      { surface: 'wood' },
    )
  },
})
const rectLoop = (w: number, h: number): V2[] =>
  rect(w, h).flatMap(([x, y], i, all) => {
    const n = all[(i + 1) % 4]
    return [
      [x * 0.92, y * 1.0],
      [(x + n[0]) / 2, (y + n[1]) / 2],
    ] as V2[]
  })
/** Loose stalks sticking out of a surface. */
function strands(b: Builder, count: number, at: (i: number) => V3, long: number) {
  for (let i = 0; i < count; i++) {
    const p = at(i)
    const out = b.rng.range(0.4, 1) * long
    const d: V3 = [p[0] * 0.6 + b.rng.range(-0.4, 0.4), b.rng.range(-0.7, 0.35), p[2] * 0.9 + b.rng.range(-0.4, 0.4)]
    const l = dist(d, [0, 0, 0])
    b.tube([p, [p[0] + (d[0] / l) * out, p[1] + (d[1] / l) * out, p[2] + (d[2] / l) * out]], 0.004, { surface: 'straw', sides: 4 })
  }
}
