import { hypot } from '@gf/core'
import type { Builder, PartOptions } from '../geo/builder.ts'
import { glyphs } from '../geo/glyphs.ts'
import { arch, ngon, rect, spline, spline2, type V2, type V3 } from '../geo/shapes.ts'
import { defineProp, props } from './define.ts'
import { candle } from './lights.ts'
import { boards, dyes, sagLine } from './parts.ts'

/** Put one prop inside another. */
export function nest(
  b: Builder,
  name: string,
  o: { at?: V3; turn?: number | V3; scale?: number; variant?: string; color?: string; wear?: number; length?: number },
) {
  const def = props.describe(name)
  b.group({ at: o.at, turn: o.turn, scale: o.scale }, () =>
    def.build(b, { wear: o.wear ?? 0.4, variant: o.variant ?? def.variants?.[0] ?? '', color: o.color, length: o.length }),
  )
}

/** A ring of dressed blocks. */
function courses(b: Builder, o: { radius: number; deep: number; rows: number; tall: number; count: number; y?: number; surface?: string }) {
  for (let r = 0; r < o.rows; r++)
    for (let i = 0; i < o.count; i++) {
      const a = ((i + (r % 2) * 0.5) / o.count) * Math.PI * 2 + b.rng.range(-0.025, 0.025)
      const w = 2 * Math.PI * (o.radius / o.count) * b.rng.range(0.93, 1.02)
      const tint = b.rng.pick(['#ffffff', '#e4ded2', '#cfcac2', '#d6cdbb', '#c2c3c4'])
      b.piece(
        'stone',
        () =>
          b.stone([w, o.tall * 1.03, o.deep * b.rng.range(0.94, 1.06)], {
            at: [Math.sin(a) * o.radius, (o.y ?? 0) + (r + 0.5) * o.tall, Math.cos(a) * o.radius],
            turn: a,
            surface: o.surface ?? 'stone',
            tint,
            cuts: 9,
            rounded: 0.12,
            bevel: 0.014,
          }),
        { anchored: r === 0 },
      )
    }
}

/** A small roof over a frame: two slopes of shingles on boards. Ridge along X at height `y`. */
export function lychRoof(b: Builder, o: { width: number; depth: number; y: number; rise: number; surface?: string; thick?: number }) {
  const { width, depth, y, rise, surface = 'shingles', thick = 0.035 } = o
  const slope = hypot(depth / 2, rise)
  const tilt = Math.atan2(rise, depth / 2)
  for (const s of [-1, 1])
    b.group({ at: [0, y, 0], turn: s > 0 ? 0 : Math.PI }, () => {
      b.piece('wood', () => b.box([width, thick, slope + 0.03], { at: [0, rise / 2, depth / 4], turn: [tilt, 0, 0], surface, bevel: 0.01 }))
      b.piece('wood', () => b.box([width + 0.02, 0.03, 0.06], { at: [0, -thick * 0.4, depth / 2 - 0.03], surface: 'wood' }))
    })
  b.piece('wood', () => b.box([width + 0.05, 0.05, 0.08], { at: [0, y + rise + 0.02, 0], surface: 'wood', turn: [0, 0, 0] }))
  for (const s of [-1, 1])
    b.piece('wood', () =>
      b.extrude(
        [
          [-depth / 2 + 0.05, 0],
          [depth / 2 - 0.05, 0],
          [0, rise - 0.04],
        ],
        0.028,
        { at: [s * (width / 2 - 0.1), y - 0.02, 0], turn: Math.PI / 2, surface: 'planks' },
      ),
    )
}

defineProp({
  name: 'well',
  about: 'A stone well with a roof, windlass, rope, and bucket.',
  tags: ['civic', 'water', 'stone'],
  collide: 'cylinder',
  build(b) {
    const r = 0.62
    courses(b, { radius: r, deep: 0.24, rows: 4, tall: 0.18, count: 13 })
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2
      b.piece('stone', () =>
        b.stone([0.41, 0.085, 0.36], {
          at: [Math.sin(a) * r, 0.76, Math.cos(a) * r],
          turn: a,
          cuts: 8,
          rounded: 0.1,
          tint: b.rng.pick(['#ffffff', '#dcd6ca', '#cbc6be']),
        }),
      )
    }
    // A dark shaft with water partway down.
    b.lathe(
      [
        [r - 0.1, 0.72],
        [r - 0.12, 0.05],
      ],
      { surface: 'fieldstone', tint: '#6f6b66', caps: false, segments: 20, bevel: 0 },
    )
    b.lathe(
      [
        [r - 0.11, 0.3],
        [0, 0.302],
      ],
      { surface: 'pool', caps: false, segments: 20, bevel: 0, wear: 0 },
    )
    b.use({ surface: 'wood', bevel: 0.01 })
    for (const s of [-1, 1]) {
      b.piece('wood', () => b.box([0.12, 1.55, 0.13], { at: [s * 0.72, 0.62, 0], from: 'base' }))
      b.piece('wood', () => b.beam([s * 0.72, 1.62, 0.02], [s * 0.72, 2.02, 0.42], 0.06, 0.07))
      b.piece('wood', () => b.beam([s * 0.72, 1.62, -0.02], [s * 0.72, 2.02, -0.42], 0.06, 0.07))
    }
    lychRoof(b, { width: 1.95, depth: 1.35, y: 2.02, rise: 0.56 })
    // Windlass, rope, and bucket.
    b.piece('wood', () => {
      b.log(
        [
          [-0.82, 1.42, 0],
          [0.86, 1.42, 0],
        ],
        0.065,
        { surface: 'bark-birch', tint: '#c9ad88' },
      )
      b.ring(0.074, 0.011, { at: [0.0, 1.42, 0], turn: [0, 0, Math.PI / 2], surface: 'rope' })
      for (let i = -3; i <= 3; i++)
        b.ring(0.072, 0.0105, { at: [i * 0.021, 1.42, 0], turn: [0.04, 0, Math.PI / 2], surface: 'rope', sides: 5 })
      b.tube(
        [
          [0.86, 1.42, 0],
          [0.98, 1.42, 0],
          [0.98, 1.24, 0.05],
          [1.12, 1.24, 0.05],
        ],
        0.013,
        { surface: 'iron', sides: 6 },
      )
    })
    b.rope(
      [
        [0.01, 1.4, 0.07],
        [0.03, 1.16, 0.09],
      ],
      0.0105,
    )
    b.group({ at: [0.03, 0.79, 0.09], scale: 0.72 }, () => nest(b, 'bucket', {}))
    b.anchor('interact', [0, 0, 1.15], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'bridge',
  about:
    'A footbridge that spans `length` meters along Z, or a `cart` bridge wide enough for a wagon. The deck starts at the height of the banks.',
  tags: ['civic', 'path', 'water'],
  variants: ['wood', 'stone', 'rope', 'cart'],
  collide: 'pieces',
  build(b, { variant, length, wear }) {
    const l = length ?? 5
    if (variant === 'wood' || variant === 'cart') {
      const broad = variant === 'cart'
      const w = broad ? 3.3 : 1.7
      const rise = Math.min(0.7, l * 0.05)
      const deck = (z: number) => rise * (1 - (z / (l / 2)) ** 2)
      // Logs that long would sag, so piles in the stream bed carry them.
      const bents = l > 7 ? Math.ceil(l / 5) - 1 : 0
      for (let i = 1; i <= bents; i++) {
        const z = (i / (bents + 1) - 0.5) * l
        const y = deck(z) - 0.42
        b.piece('wood', () => b.box([w + 0.5, 0.22, 0.24], { at: [0, y, z], surface: 'wood-weathered', grain: 'x', bevel: 0.015 }), {
          anchored: true,
        })
        for (const s of [-1, 1])
          b.piece(
            'wood',
            () =>
              b.log(
                [
                  [s * (w / 2 - 0.05), y - 0.05, z],
                  [s * (w / 2 + 0.28), y - 3, z],
                ],
                0.12,
                { surface: 'bark-oak' },
              ),
            { anchored: true },
          )
      }
      for (const x of broad ? [-1.35, -0.45, 0.45, 1.35] : [-0.6, 0.6])
        b.piece(
          'wood',
          () =>
            b.log(
              Array.from({ length: 7 }, (_, i): V3 => {
                const z = (i / 6 - 0.5) * (l + 0.7)
                return [x, deck(z) - 0.2, z]
              }),
              0.13,
              { surface: 'bark-oak' },
            ),
          { anchored: true },
        )
      const n = Math.round(l / 0.2)
      for (let i = 0; i < n; i++) {
        const z = ((i + 0.5) / n - 0.5) * l
        const gone = b.rng.float() < wear * 0.07
        const size: V3 = [w * b.rng.range(0.96, 1.05), 0.05, (l / n) * 0.93]
        const at: V3 = [b.rng.range(-0.03, 0.03), deck(z) - 0.04, z]
        const turn: V3 = [Math.atan(-(rise * 8 * z) / (l * l)) * -1, b.rng.range(-0.012, 0.012), b.rng.range(-0.01, 0.01)]
        if (!gone) b.piece('wood', () => b.box(size, { at, turn, surface: 'wood-weathered', grain: 'x', bevel: 0.009 }))
      }
      const posts = Math.max(2, Math.round(l / 1.6)) + 1
      for (const s of [-1, 1]) {
        const x = s * (w / 2 - 0.05)
        for (let i = 0; i < posts; i++) {
          const z = (i / (posts - 1) - 0.5) * (l - 0.16)
          b.piece('wood', () => b.box([0.09, 1.12, 0.09], { at: [x, deck(z) - 0.14, z], from: 'base', surface: 'wood', bevel: 0.01 }))
        }
        const rail = (y: number, r: number) =>
          b.piece('wood', () =>
            b.sweep(
              Array.from({ length: 9 }, (_, i): V3 => {
                const z = (i / 8 - 0.5) * (l + 0.1)
                return [x, deck(z) + y, z]
              }),
              rect(r, r * 0.8),
              { up: [0, 1, 0], surface: 'wood', bevel: 0.009 },
            ),
          )
        rail(0.97, 0.085)
        rail(0.5, 0.06)
      }
      return
    }
    if (variant === 'rope') {
      const w = 1.1
      const sag = l * 0.07
      const line = (z: number) => sag * ((z / (l / 2)) ** 2 - 1)
      const n = Math.round(l / 0.24)
      for (let i = 0; i < n; i++) {
        const z = ((i + 0.5) / n - 0.5) * l
        const gone = b.rng.float() < 0.03 + wear * 0.08
        const turn: V3 = [Math.atan((sag * 8 * z) / (l * l)) * -1, b.rng.range(-0.03, 0.03), b.rng.range(-0.02, 0.02)]
        const broad = b.rng.range(0.92, 1.04)
        if (!gone)
          b.piece('wood', () =>
            b.box([w * broad, 0.032, (l / n) * 0.8], { at: [0, line(z), z], turn, surface: 'wood-weathered', grain: 'x' }),
          )
      }
      const along = (x: number, y: number) =>
        Array.from({ length: 15 }, (_, i): V3 => {
          const z = (i / 14 - 0.5) * (l + 0.5)
          return [x, line(z) + y * (0.86 + 0.14 * (z / (l / 2)) ** 2), z]
        })
      for (const s of [-1, 1]) {
        for (const z of [-1, 1])
          b.piece(
            'wood',
            () =>
              b.log(
                [
                  [s * (w / 2 + 0.08), -0.4, z * (l / 2 + 0.22)],
                  [s * (w / 2 + 0.05), 1.25, z * (l / 2 + 0.2)],
                ],
                0.075,
                { surface: 'bark-oak' },
              ),
            { anchored: true },
          )
        b.piece('cloth', () => b.rope(along(s * (w / 2 - 0.06), -0.025), 0.018))
        b.piece('cloth', () => b.rope(along(s * (w / 2 + 0.05), 1.0), 0.021))
        const m = Math.round(l / 0.45)
        for (let i = 0; i < m; i++) {
          const z = ((i + 0.5) / m - 0.5) * l
          b.rope(
            [
              [s * (w / 2 - 0.05), line(z), z],
              [s * (w / 2 + 0.05), line(z) + 0.9, z + 0.02],
            ],
            0.007,
          )
        }
      }
      return
    }
    // Stone: a low arch of cut blocks between faced walls.
    const w = 2.3
    const rise = l * 0.16
    const under = l * 0.36
    const top = (z: number) => rise * 0.55 * Math.cos((z / (l / 2 + 0.5)) * Math.PI * 0.5) ** 1.4
    const inner = (a: number, k = 1): V2 => [Math.cos(a) * under * k, -0.62 + Math.sin(a) * (0.62 + rise * 0.05) * (1 + (k - 1) * 1.6)]
    const n = b.level === 0 ? 14 : 8
    const outline: V2[] = [
      [-l / 2 - 0.35, -0.75],
      ...Array.from({ length: n + 1 }, (_, i) => inner(Math.PI - (i / n) * Math.PI)),
      [l / 2 + 0.35, -0.75],
    ]
    for (let i = 0; i <= n; i++) {
      const z = (0.5 - i / n) * (l + 0.7)
      outline.push([z, top(z) - 0.06])
    }
    b.piece(
      'stone',
      () =>
        b.extrude(
          outline.filter((p, i, all) => i === 0 || hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 0.02),
          w - 0.1,
          { turn: Math.PI / 2, surface: 'fieldstone', bevel: 0.02, crease: 30 },
        ),
      { anchored: true },
    )
    const count = 17
    for (let i = 0; i < count; i++) {
      const a = Math.PI * (1 - (i + 0.5) / count)
      const p = inner(a, 1.07)
      for (const s of [-1, 1])
        b.piece('stone', () =>
          b.stone([(Math.PI * under) / count / 1.12, 0.27, 0.22], {
            at: [s * (w / 2 - 0.05), p[1] + 0.04, -p[0]],
            turn: [0, s > 0 ? Math.PI / 2 : -Math.PI / 2, (s > 0 ? 1 : -1) * (a - Math.PI / 2) * 0.72],
            cuts: 7,
            rounded: 0.08,
            bevel: 0.016,
            tint: i === (count - 1) / 2 ? '#e9e2d4' : b.rng.pick(['#ffffff', '#d9d3c7', '#c8c4bd']),
          }),
        )
    }
    // Paving, then a low wall with capstones on each side.
    const steps = 10
    const path = Array.from({ length: steps + 1 }, (_, i): V3 => {
      const z = (i / steps - 0.5) * (l + 0.7)
      return [0, top(z) - 0.03, z]
    })
    b.piece('stone', () => b.sweep(path, rect(w - 0.42, 0.1), { up: [0, 1, 0], surface: 'cobble', bevel: 0.02 }))
    for (const s of [-1, 1]) {
      const m = Math.round((l + 0.7) / 0.42)
      for (let i = 0; i < m; i++) {
        const z = ((i + 0.5) / m - 0.5) * (l + 0.7)
        const tilt = Math.atan2(top(z + 0.1) - top(z - 0.1), 0.2)
        b.piece('stone', () =>
          b.stone([0.2, 0.4, ((l + 0.7) / m) * 1.02], {
            at: [s * (w / 2 - 0.1), top(z) + 0.13, z],
            turn: [-tilt, 0, 0],
            cuts: 8,
            rounded: 0.12,
            bevel: 0.014,
          }),
        )
        b.piece('stone', () =>
          b.stone([0.3, 0.1, ((l + 0.7) / m) * 1.0], {
            at: [s * (w / 2 - 0.1), top(z) + 0.38, z],
            turn: [-tilt, 0, 0],
            cuts: 7,
            rounded: 0.15,
            bevel: 0.014,
            tint: '#e2dccf',
          }),
        )
      }
    }
  },
})

defineProp({
  name: 'signpost',
  about: 'A post with arrow boards. Each board has a `text` anchor to write on.',
  tags: ['civic', 'path', 'wood', 'text'],
  collide: 'cylinder',
  build(b, { color }) {
    b.use({ surface: 'wood-weathered', bevel: 0.009 })
    b.piece(
      'wood',
      () => {
        b.box([0.115, 2.35, 0.115], { at: [0, -0.12, 0], from: 'base', turn: [0.015, 0, -0.02] })
        b.box([0.16, 0.1, 0.16], { at: [-0.01, 2.2, 0.03], from: 'base', top: [0.12, 0.12] })
      },
      { anchored: true },
    )
    const n = 3
    for (let i = 0; i < n; i++) {
      const y = 1.95 - i * 0.27
      const l = b.rng.range(0.62, 0.86)
      const s = i % 2 ? -1 : 1
      const h = 0.17
      b.group({ at: [0, y, 0.075], turn: [0, b.rng.range(-0.35, 0.35), b.rng.range(-0.05, 0.05)], mirror: s < 0 ? 'x' : undefined }, () => {
        b.piece('wood', () =>
          b.extrude(
            [
              [-0.17, -h / 2],
              [l - 0.12, -h / 2],
              [l, 0],
              [l - 0.12, h / 2],
              [-0.17, h / 2],
              [-0.12, 0],
            ],
            0.028,
            { surface: 'wood', tint: color ?? b.rng.pick(['#ffffff', '#e6d6bd', '#d3c3aa']) },
          ),
        )
        for (const k of [-0.045, 0.045]) b.stud([0, k, 0.014], [0, 0, 1], 0.011)
        b.anchor('text', [l * 0.4, 0, 0.016], { dir: [0, 0, 1], size: [l * 0.8, h * 0.7], name: `board${i + 1}` })
      })
      glyphs(b, {
        at: [s * l * 0.42, y, 0.093],
        width: l * 0.62,
        height: 0.1,
        columns: 5,
        rows: 1,
        tint: '#3a2b20',
        surface: 'leather',
        stroke: 0.1,
      })
    }
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26
      const s = b.rng.range(0.13, 0.24)
      b.piece('stone', () =>
        b.stone([s * 1.2, s * 0.8, s], { at: [Math.cos(a) * 0.16, s * 0.2, Math.sin(a) * 0.16], turn: a, rounded: 0.5 }),
      )
    }
  },
})

defineProp({
  name: 'notice-board',
  about: 'A roofed board with pinned notices, for quests and news.',
  tags: ['civic', 'wood', 'text', 'interact'],
  build(b) {
    b.use({ surface: 'wood', bevel: 0.01 })
    for (const s of [-1, 1]) {
      b.piece('wood', () => b.box([0.12, 2.12, 0.12], { at: [s * 0.84, -0.12, 0], from: 'base' }), { anchored: true })
      b.piece('wood', () => b.beam([s * 0.84, 0, 0.32], [s * 0.84, 0.5, 0.04], 0.07, 0.07))
      b.piece('wood', () => b.beam([s * 0.84, 0, -0.32], [s * 0.84, 0.5, -0.04], 0.07, 0.07))
    }
    boards(b, { width: 1.58, height: 0.95, count: 6, across: true, thick: 0.026, at: [0, 0.86, 0] })
    for (const y of [0.83, 1.83]) b.piece('wood', () => b.box([1.66, 0.075, 0.085], { at: [0, y, 0.005] }))
    lychRoof(b, { width: 2.1, depth: 0.66, y: 1.99, rise: 0.27 })
    const notes: [number, number, number, number][] = [
      [-0.52, 1.5, 0.3, 0.4],
      [-0.16, 1.4, 0.24, 0.32],
      [0.2, 1.54, 0.28, 0.26],
      [0.57, 1.45, 0.26, 0.38],
      [-0.48, 1.08, 0.24, 0.24],
      [0.1, 1.08, 0.36, 0.26],
      [0.56, 1.06, 0.2, 0.22],
    ]
    notes.forEach(([x, y, w, h], i) => {
      const turn = b.rng.range(-0.09, 0.09)
      const curl = b.rng.range(0.01, 0.035)
      b.group({ at: [x, y, 0.018], turn: [0, 0, turn] }, () => {
        const rows = Array.from({ length: 5 }, (_, r) =>
          Array.from({ length: 4 }, (_, c): V3 => {
            const [u, v] = [c / 3 - 0.5, r / 4]
            return [u * w, h / 2 - v * h, 0.002 + curl * v ** 2.5 * (0.6 + u)]
          }),
        )
        b.sheet(rows, { surface: 'paper', tint: b.rng.pick(['#ffffff', '#f0e2c4', '#e6d5b0']), sway: 0.03 })
        b.stud([0, h / 2 - 0.02, 0.003], [0, 0, 1], 0.009)
        for (let k = 0; k < 6; k++)
          b.box([w * b.rng.range(0.45, 0.72), 0.006, 0.001], {
            at: [-w * 0.06, h * 0.26 - k * h * 0.095, 0.0035],
            surface: 'leather',
            tint: '#3a2c24',
            bevel: 0,
            wear: 0,
          })
        if (i % 3 === 0)
          b.extrude(ngon(w * 0.12, 12), 0.004, { at: [w * 0.25, -h * 0.36, 0.012], surface: 'leather', tint: '#a02f2a', bevel: 0.001 })
      })
      b.anchor('text', [x, y, 0.03], { dir: [0, 0, 1], size: [w, h], name: `notice${i + 1}` })
    })
    b.anchor('interact', [0, 0, 1], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'grave',
  about: 'A grave marker: a carved stone, a cross, a wooden post, or a heap of stones.',
  tags: ['civic', 'sacred', 'stone'],
  variants: ['rounded', 'pointed', 'cross', 'post', 'cairn'],
  build(b, { variant, wear }) {
    const lean: V3 = [b.rng.range(-0.12, 0.05) * wear * 1.6, b.rng.range(-0.05, 0.05), b.rng.range(-0.1, 0.1) * wear * 1.6]
    b.use({ surface: 'stone', bevel: 0.012, wear: 0.7 })
    // The mound.
    b.loft(
      [0, 0.45, 0.8, 1].map((t) =>
        ngon(1, 16).map(([x, z]): V3 => [x * 0.42 * Math.cos(t * 1.45) ** 0.6, t * 0.13, 0.75 - z * 0.86 * Math.cos(t * 1.45) ** 0.6]),
      ),
      { surface: 'dirt', crease: 180, wear: 0 },
    )
    if (variant === 'cairn') {
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4
        const k = Math.sqrt(i / 26)
        const s = b.rng.range(0.13, 0.25)
        b.piece('stone', () =>
          b.stone([s * 1.2, s * 0.75, s], {
            at: [Math.cos(a) * k * 0.4, 0.12 + (1 - k) * 0.12, 0.72 + Math.sin(a) * k * 0.8],
            turn: [b.rng.range(-0.3, 0.3), a, b.rng.range(-0.3, 0.3)],
            rounded: 0.5,
            tint: b.rng.pick(['#ffffff', '#cfcac2', '#ddd4c4']),
          }),
        )
      }
      b.piece('stone', () => b.stone([0.34, 0.72, 0.16], { at: [0, 0.28, -0.16], turn: lean, cuts: 12, rounded: 0.25 }), { anchored: true })
      return
    }
    b.group({ at: [0, 0, -0.08], turn: lean }, () => {
      if (variant === 'post') {
        b.piece(
          'wood',
          () => {
            b.box([0.17, 1.25, 0.07], { at: [0, -0.1, 0], from: 'base', surface: 'wood-weathered' })
            b.extrude(
              [
                [-0.085, 0],
                [0.085, 0],
                [0.12, 0.07],
                [0, 0.2],
                [-0.12, 0.07],
              ],
              0.07,
              { at: [0, 1.14, 0], surface: 'wood-weathered' },
            )
          },
          { anchored: true },
        )
        glyphs(b, { at: [0, 0.76, 0.0355], width: 0.12, height: 0.56, columns: 1, rows: 5, surface: 'leather', tint: '#33271e' })
        return
      }
      if (variant === 'cross') {
        b.piece(
          'stone',
          () => {
            b.box([0.46, 0.16, 0.26], { at: [0, -0.03, 0], from: 'base', top: [0.86, 0.8] })
            const [p, q, r] = [0.07, 0.29, 0.098]
            b.extrude(
              [
                [-p, 0.1],
                [p, 0.1],
                [p, 0.72],
                [q, 0.7],
                [q, 0.7 + r * 1.55],
                [p, 0.83],
                [r, 1.1],
                [-r, 1.1],
                [-p, 0.83],
                [-q, 0.7 + r * 1.55],
                [-q, 0.7],
                [-p, 0.72],
              ],
              0.1,
            )
            b.extrude(ngon(0.21, 22), 0.05, { at: [0, 0.775, 0], holes: [ngon(0.15, 22)] })
          },
          { anchored: true },
        )
        return
      }
      const [w, h] = [0.56, 0.92]
      const top: V2[] =
        variant === 'pointed'
          ? [
              [w / 2, h * 0.72],
              [w * 0.36, h * 0.86],
              [0, h],
              [-w * 0.36, h * 0.86],
              [-w / 2, h * 0.72],
            ]
          : [
              [w / 2, h * 0.68],
              ...Array.from(
                { length: 9 },
                (_, i): V2 => [Math.cos((i / 8) * Math.PI) * w * 0.36, h * 0.75 + Math.sin((i / 8) * Math.PI) * h * 0.25],
              ),
              [-w / 2, h * 0.68],
            ]
      const line: V2[] = [[-w / 2, -0.1], [w / 2, -0.1], ...top]
      b.piece(
        'stone',
        () => {
          b.extrude(line, 0.13)
          b.extrude(
            line.map(([x, y]): V2 => [x * 0.84, y < 0 ? 0.12 : y * 0.93]),
            0.012,
            { at: [0, 0, 0.068], bevel: 0.004, tint: '#dcd6cb' },
          )
          b.box([w + 0.14, 0.11, 0.26], { at: [0, -0.02, 0], from: 'base' })
        },
        { anchored: true },
      )
      glyphs(b, { at: [0, h * 0.42, 0.0755], width: w * 0.62, height: h * 0.36, columns: 5, rows: 3 })
      // A sun, moon, or star above the writing.
      const sign = b.rng.int(0, 2)
      const at: V3 = [0, h * 0.76, 0.0755]
      b.use({ tint: '#6a645c', bevel: 0 })
      if (sign === 0) b.extrude(ngon(0.055, 18), 0.004, { at, holes: [ngon(0.03, 18)] })
      else if (sign === 1)
        b.extrude(
          spline2(
            [
              [0.02, 0.055],
              [-0.045, 0.02],
              [-0.045, -0.03],
              [0.02, -0.055],
              [-0.005, 0],
            ],
            20,
            true,
          ),
          0.004,
          { at },
        )
      else
        b.extrude(
          Array.from(
            { length: 16 },
            (_, i): V2 => [Math.sin((i / 8) * Math.PI) * (i % 2 ? 0.02 : 0.06), Math.cos((i / 8) * Math.PI) * (i % 2 ? 0.02 : 0.06)],
          ),
          0.004,
          { at },
        )
    })
    b.anchor('text', [0, 0.45, 0.02], { dir: [0, 0, 1], size: [0.4, 0.35] })
    b.anchor('item', [0, 0.14, 0.35])
  },
})

/**
 * A robed, hooded figure resting both hands on a sword or holding a staff.
 * `h` is its height. Draw it in stone, bronze, or wood.
 */
export function figure(b: Builder, h: number, pose: 'sword' | 'staff' | 'bowl') {
  const k = h / 1.86
  const fold = b.rng.range(0, 6)
  const n = b.level === 0 ? 48 : 18
  const ring = (y: number, rx: number, rz: number, z: number, folds: number, grow = 0): V3[] =>
    Array.from({ length: n }, (_, i): V3 => {
      const a = (i / n) * Math.PI * 2
      const f = folds * (0.55 * Math.sin(a * 9 + fold + y * 1.2) + 0.45 * Math.sin(a * 14 - y * 2 + fold * 2))
      return [Math.cos(a) * (rx + f + grow), y, z - Math.sin(a) * (rz + f + grow)]
    })
  b.group({ scale: k }, () => {
    b.use({ bevel: 0.006 })
    // Robe, with a belt.
    const robe: [number, number, number, number, number][] = [
      [0, 0.33, 0.28, 0, 0.028],
      [0.06, 0.315, 0.265, 0, 0.028],
      [0.35, 0.265, 0.215, 0, 0.022],
      [0.7, 0.225, 0.175, 0, 0.013],
      [0.98, 0.185, 0.14, 0.005, 0.006],
      [1.02, 0.18, 0.137, 0.005, 0.005],
      [1.2, 0.205, 0.15, 0.01, 0.006],
      [1.38, 0.225, 0.14, 0, 0.003],
      [1.47, 0.2, 0.115, -0.005, 0],
      [1.53, 0.115, 0.09, 0, 0],
      [1.6, 0.07, 0.075, 0.01, 0],
    ]
    b.loft(
      robe.map(([y, rx, rz, z, f]) => ring(y, rx, rz, z, f)),
      { crease: 180 },
    )
    b.sweep(
      ring(1.0, 0.19, 0.146, 0.005, 0).filter((_, i) => i % 2 === 0),
      rect(0.016, 0.05),
      { loop: true, up: [0, 1, 0] },
    )
    b.box([0.035, 0.46, 0.014], { at: [0.05, 0.78, 0.168], turn: [-0.13, 0, 0.05] })
    b.box([0.035, 0.4, 0.014], { at: [0.0, 0.81, 0.166], turn: [-0.13, 0, -0.07] })
    // A cloak open at the front.
    const m = b.level === 0 ? 34 : 12
    const cloak = [
      [1.5, 0.155, 0.125, 0],
      [1.42, 0.25, 0.165, 0.002],
      [1.2, 0.262, 0.19, 0.012],
      [0.8, 0.285, 0.23, 0.022],
      [0.4, 0.33, 0.28, 0.03],
      [0.03, 0.375, 0.33, 0.036],
    ].map(([y, rx, rz, f]) =>
      Array.from({ length: m + 1 }, (_, i): V3 => {
        const open = 0.5 + (1.5 - y) * 0.16
        const a = -Math.PI / 2 + open + (1 - i / m) * (Math.PI * 2 - open * 2)
        const w = f * Math.sin(a * 11 + fold + y)
        return [Math.cos(a) * (rx + w), y, -Math.sin(a) * (rz + w) - 0.012]
      }),
    )
    b.sheet(cloak, {})
    // Hood: rings from the back of the head to the opening.
    const hood = [
      [-0.135, 0.015, 1.7],
      [-0.125, 0.07, 1.695],
      [-0.075, 0.125, 1.69],
      [0, 0.145, 1.695],
      [0.06, 0.142, 1.695],
      [0.105, 0.128, 1.69],
      [0.112, 0.116, 1.69],
      [0.06, 0.112, 1.69],
    ].map(([z, r, y]) =>
      Array.from({ length: b.level === 0 ? 24 : 10 }, (_, i): V3 => {
        const a = (i / (b.level === 0 ? 24 : 10)) * Math.PI * 2 + Math.PI / 2
        const peak = Math.max(0, Math.sin(a)) ** 6 * 0.035
        const low = Math.max(0, -Math.sin(a)) * 0.05
        return [Math.cos(a) * r * 0.92, y + Math.sin(a) * (r * 1.12 + peak + low), z + Math.max(0, Math.sin(a)) * 0.018]
      }),
    )
    b.grid(hood, { closed: true, crease: 70 })
    // A calm face, half in shadow.
    b.group({ at: [0, 1.675, 0.028] }, () => {
      b.ball(0.088, { squash: 1.25, scale: [0.9, 1, 0.95] })
      b.extrude(
        [
          [-0.012, -0.02],
          [0.012, -0.02],
          [0.006, 0.035],
          [-0.006, 0.035],
        ],
        0.03,
        { at: [0, -0.005, 0.08], turn: [-0.18, 0, 0], bevel: 0.004 },
      )
      for (const s of [-1, 1]) b.box([0.045, 0.012, 0.02], { at: [s * 0.031, 0.034, 0.07], turn: [0.2, s * 0.3, s * 0.08], bevel: 0.005 })
      b.box([0.036, 0.008, 0.012], { at: [0, -0.045, 0.074], bevel: 0.003 })
    })
    // Sleeves widen toward the hands.
    const reach: V3 = pose === 'bowl' ? [0.075, 1.16, 0.25] : [0.035, 1.1, 0.24]
    for (const s of [-1, 1]) {
      const hold: V3 =
        pose === 'staff' && s > 0 ? [0.22, 1.22, 0.24] : [reach[0] * s, reach[1] - (pose === 'sword' && s > 0 ? 0.045 : 0), reach[2]]
      const path = spline(
        [
          [s * 0.19, 1.4, -0.01],
          [s * 0.275, 1.2, 0.02],
          [s * 0.24, 1.06, 0.12],
          [hold[0] + s * 0.03, hold[1] - 0.015, hold[2] - 0.03],
        ],
        b.level === 0 ? 10 : 4,
      )
      b.tube(path, (t) => 0.07 - 0.02 * Math.sin(t * Math.PI) + Math.max(0, t - 0.6) * 0.07, { sides: 12, crease: 70 })
      b.box([0.06, 0.055, 0.075], { at: hold, turn: [0.1, -s * 0.3, 0], bevel: 0.02 })
      for (let i = 0; i < 4; i++)
        b.box([0.013, 0.05, 0.03], { at: [hold[0] + (i - 1.5) * 0.0145, hold[1] - 0.006, hold[2] + 0.04], bevel: 0.006 })
    }
    if (pose === 'sword') {
      b.extrude(
        [
          [-0.012, 0],
          [0.012, 0],
          [0.034, 0.12],
          [0.036, 0.86],
          [-0.036, 0.86],
          [-0.034, 0.12],
        ],
        0.022,
        { at: [0, 0.02, 0.272], bevel: 0.008 },
      )
      b.sweep(
        [
          [-0.16, 0.87, 0.272],
          [-0.07, 0.888, 0.272],
          [0.07, 0.888, 0.272],
          [0.16, 0.87, 0.272],
        ],
        rect(0.034, 0.036),
        { up: [0, 1, 0] },
      )
      b.cylinder(0.018, 0.24, { at: [0, 0.9, 0.272] })
      b.ball(0.034, { at: [0, 1.16, 0.272] })
    } else if (pose === 'staff') {
      b.tube(
        [
          [0.235, 0.02, 0.27],
          [0.22, 1.98, 0.25],
        ],
        0.019,
        { sides: 9 },
      )
      b.ring(0.085, 0.015, { at: [0.22, 2.06, 0.25], turn: [Math.PI / 2, 0, 0] })
      b.ball(0.04, { at: [0.22, 2.06, 0.25], surface: 'crystal', glow: 0.25 })
      b.anchor('light', [0.22, 2.06, 0.25], { color: '#a9d4ff', power: 0.3 })
    } else {
      b.lathe(
        spline2(
          [
            [0.03, 1.12],
            [0.09, 1.15],
            [0.12, 1.21],
            [0.108, 1.212],
            [0.07, 1.17],
            [0, 1.16],
          ],
          12,
        ),
        { at: [0, 0, 0.29], caps: false },
      )
      b.anchor('item', [0, 1.18, 0.29])
    }
  })
}

defineProp({
  name: 'statue',
  about: 'A robed figure on a plinth: with a sword, a staff, or an offering bowl.',
  tags: ['civic', 'sacred', 'stone', 'landmark'],
  variants: ['sword', 'staff', 'bowl'],
  build(b, { variant }) {
    const metal = b.rng.pick(['stone', 'stone', 'stone', 'marble', 'bronze'])
    b.use({ surface: 'stone', bevel: 0.018 })
    b.piece('stone', () => b.box([1.3, 0.2, 1.3], { at: [0, 0, 0], from: 'base' }), { anchored: true })
    b.piece('stone', () => {
      b.box([1.02, 0.12, 1.02], { at: [0, 0.2, 0], from: 'base', top: [0.9, 0.9] })
      b.box([0.84, 0.72, 0.84], { at: [0, 0.31, 0], from: 'base' })
      for (let i = 0; i < 4; i++)
        b.group({ turn: (i * Math.PI) / 2 }, () =>
          b.extrude(rect(0.64, 0.5), 0.02, { at: [0, 0.67, 0.424], holes: [rect(0.54, 0.4)], bevel: 0.006 }),
        )
    })
    b.piece('stone', () => {
      b.box([0.9, 0.05, 0.9], { at: [0, 1.02, 0], from: 'base' })
      b.box([1.04, 0.09, 1.04], { at: [0, 1.07, 0], from: 'base', bevel: 0.026 })
    })
    glyphs(b, { at: [0, 0.67, 0.4215], width: 0.46, height: 0.3, columns: 7, rows: 3 })
    b.anchor('text', [0, 0.67, 0.43], { dir: [0, 0, 1], size: [0.5, 0.36] })
    b.piece(metal === 'bronze' ? 'metal' : 'stone', () =>
      b.group({ at: [0, 1.16, 0] }, () => {
        b.use({ surface: metal })
        figure(b, 2.1, variant as 'sword')
      }),
    )
    b.anchor('interact', [0, 0, 1.2], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'obelisk',
  about: 'A tall tapering stone covered in writing. `glowing` lights the carvings.',
  tags: ['civic', 'sacred', 'stone', 'magic', 'landmark'],
  variants: ['plain', 'glowing'],
  build(b, { variant, color }) {
    const glow = variant === 'glowing' ? 0.45 : 0
    b.use({ surface: 'stone', bevel: 0.02 })
    b.piece('stone', () => b.box([1.5, 0.22, 1.5], { from: 'base' }), { anchored: true })
    b.piece('stone', () => b.box([1.12, 0.3, 1.12], { at: [0, 0.21, 0], from: 'base', top: [0.92, 0.92] }))
    const cuts = [0.5, 1.55, 2.6, 3.6]
    const wide = (y: number) => 0.82 - (y - 0.5) * 0.085
    for (let i = 0; i < 3; i++)
      b.piece('stone', () =>
        b.box([wide(cuts[i]), cuts[i + 1] - cuts[i], wide(cuts[i])], {
          at: [0, cuts[i], 0],
          from: 'base',
          top: [wide(cuts[i + 1]) / wide(cuts[i]), wide(cuts[i + 1]) / wide(cuts[i])],
          bevel: 0.014,
          tint: ['#ffffff', '#ece6da', '#ffffff'][i],
        }),
      )
    b.piece('stone', () =>
      b.box([wide(3.6), 0.5, wide(3.6)], {
        at: [0, 3.6, 0],
        from: 'base',
        top: [0.02, 0.02],
        surface: variant === 'glowing' ? 'gold' : 'stone',
      }),
    )
    for (let i = 0; i < 4; i++)
      b.group({ turn: (i * Math.PI) / 2 }, () => {
        const lean = Math.atan(0.0425)
        glyphs(b, {
          at: [0, 2.05, wide(2.05) / 2 + 0.001],
          turn: [-lean, 0, 0],
          width: 0.42,
          height: 2.7,
          columns: 2,
          rows: 9,
          glow,
          tint: glow ? (color ?? '#6fd0ff') : '#5a554e',
          surface: glow ? 'crystal' : 'stone',
          gap: 0.4,
        })
      })
    if (glow) b.anchor('light', [0, 2, 0.9], { color: color ?? '#6fd0ff', power: 0.9 })
    b.anchor('interact', [0, 0, 1.3], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'rune-stone',
  about: 'A rough standing stone with a carved face, dark or awake.',
  tags: ['sacred', 'stone', 'magic', 'landmark'],
  variants: ['awake', 'asleep'],
  collide: 'hull',
  build(b, { variant, color }) {
    const glow = variant === 'awake' ? 0.5 : 0
    const tint = glow ? (color ?? b.rng.pick(['#6fd0ff', '#9dff9a', '#ffb45e', '#d79bff'])) : '#4e4a44'
    b.piece('stone', () => b.stone([0.95, 2.1, 0.42], { at: [0, 0.92, 0], turn: [0.03, 0, 0.04], cuts: 16, rounded: 0.16, bevel: 0.03 }), {
      anchored: true,
    })
    // A smoothed panel so the signs lie flat.
    b.piece('stone', () =>
      b.extrude(arch(0.5, 1.25, 8, 0.4), 0.06, { at: [0, 0.42, 0.2], turn: [0.02, 0, 0.03], bevel: 0.022, tint: '#e2dccf' }),
    )
    b.group({ at: [0, 0, 0.2315], turn: [0.02, 0, 0.03] }, () => {
      glyphs(b, { at: [0, 0.86, 0], width: 0.36, height: 0.72, columns: 3, rows: 4, surface: glow ? 'crystal' : 'stone', tint, glow })
      b.use({ surface: glow ? 'crystal' : 'stone', tint, glow, bevel: 0, wear: 0 })
      const turns = b.level === 0 ? 39 : 13
      const spiral = Array.from({ length: turns + 1 }, (_, i): V3 => {
        const t = i / turns
        const a = t * Math.PI * 5
        return [Math.cos(a) * 0.105 * t, 1.4 + Math.sin(a) * 0.105 * t, 0]
      })
      b.tube(spiral, 0.007, { sides: 5 })
    })
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.3
      const s = b.rng.range(0.13, 0.27)
      b.piece('stone', () =>
        b.stone([s * 1.3, s * 0.8, s], { at: [Math.cos(a) * 0.62, s * 0.24, Math.sin(a) * 0.42], turn: a, rounded: 0.5 }),
      )
    }
    if (glow) b.anchor('light', [0, 1.1, 0.7], { color: tint, power: 0.7 })
    b.anchor('interact', [0, 0, 1.1], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'cairn',
  about: 'A balanced stack of flat stones, to mark a path.',
  tags: ['path', 'stone', 'camp'],
  collide: 'cylinder',
  build(b) {
    let y = 0
    let x = 0
    let z = 0
    for (let i = 0; i < 8; i++) {
      const s = (0.62 - i * 0.062) * b.rng.range(0.88, 1.12)
      const h = b.rng.range(0.11, 0.19) * (1 - i * 0.035)
      x += b.rng.range(-0.035, 0.035)
      z += b.rng.range(-0.03, 0.03)
      b.piece(
        'stone',
        () =>
          b.stone([s, h * 1.14, s * b.rng.range(0.7, 0.9)], {
            at: [x, y + h / 2, z],
            turn: [b.rng.range(-0.05, 0.05), b.rng.range(0, 6), b.rng.range(-0.05, 0.05)],
            cuts: 12,
            rounded: 0.42,
            tint: b.rng.pick(['#ffffff', '#cbc6bd', '#e0d6c5', '#b9bbbd']),
          }),
        { anchored: i === 0 },
      )
      y += h * 0.95
    }
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9
      const s = b.rng.range(0.13, 0.25)
      b.piece('stone', () =>
        b.stone([s * 1.3, s * 0.7, s], { at: [Math.cos(a) * 0.45, s * 0.25, Math.sin(a) * 0.4], turn: a, rounded: 0.5 }),
      )
    }
  },
})

defineProp({
  name: 'shrine',
  about: 'A place for offerings: a roofed niche on a post, or two pillars under a curved beam.',
  tags: ['sacred', 'path', 'wood', 'light'],
  variants: ['niche', 'gate'],
  collide: 'pieces',
  build(b, { variant, color }) {
    if (variant === 'gate') {
      const paint = color ?? '#b5472f'
      b.use({ surface: 'wood', tint: paint, bevel: 0.016 })
      const [w, h] = [2.5, 2.75]
      for (const s of [-1, 1]) {
        b.piece(
          'stone',
          () =>
            b.lathe(
              [
                [0.24, 0],
                [0.24, 0.16],
                [0.19, 0.24],
              ],
              { at: [s * w * 0.5, 0, 0], surface: 'stone', tint: '#ffffff', segments: 16 },
            ),
          { anchored: true },
        )
        b.piece('wood', () =>
          b.lathe(
            [
              [0.125, 0.22],
              [0.115, h],
            ],
            { at: [s * w * 0.5, 0, 0], segments: 16 },
          ),
        )
        b.piece('wood', () => b.box([0.05, 0.12, 0.34], { at: [s * w * 0.5, h - 0.45, 0] }))
      }
      b.piece('wood', () => b.box([w + 0.75, 0.17, 0.1], { at: [0, h - 0.45, 0] }))
      b.piece('wood', () => b.box([0.09, 0.36, 0.09], { at: [0, h - 0.2, 0] }))
      const lift = (t: number) => 0.24 * Math.abs(t * 2 - 1) ** 2.4
      const beam = (y: number, wide: number, tall: number, deep: number, look: { surface: string; tint: string }) =>
        b.piece('wood', () =>
          b.sweep(
            Array.from({ length: 13 }, (_, i): V3 => [(i / 12 - 0.5) * wide, y + lift(i / 12), 0]),
            rect(deep, tall),
            { up: [0, 1, 0], ...look },
          ),
        )
      beam(h + 0.06, w + 1.25, 0.18, 0.18, { surface: 'wood', tint: paint })
      beam(h + 0.2, w + 1.55, 0.1, 0.32, { surface: 'wood-dark', tint: '#8c8682' })
      const twist = Array.from(
        { length: 13 },
        (_, i): V3 => [(i / 12 - 0.5) * (w - 0.2), h - 0.62 - Math.sin((i / 12) * Math.PI) * 0.2, 0.1],
      )
      b.piece('cloth', () => b.rope(twist, 0.035))
      for (const i of [3, 6, 9])
        b.sheet(
          [0, 1, 2, 3].map((r) =>
            [-0.04, 0.04].map(
              (x): V3 => [twist[i][0] + x + (r % 2 ? 0.02 : -0.01), twist[i][1] - 0.03 - r * 0.09, 0.115 + (r % 2) * 0.012],
            ),
          ),
          { surface: 'paper', sway: 0.08 },
        )
      b.anchor('door', [0, 0, 0], { dir: [0, 0, 1], size: [w - 0.3, h - 0.6] })
      return
    }
    b.use({ surface: 'wood', bevel: 0.01 })
    b.piece('stone', () => b.stone([0.62, 0.3, 0.58], { at: [0, 0.1, 0], surface: 'stone', cuts: 12, rounded: 0.18 }), { anchored: true })
    b.piece('wood', () => b.box([0.15, 1.05, 0.15], { at: [0, 0.2, 0], from: 'base' }))
    for (const s of [-1, 1]) b.piece('wood', () => b.beam([s * 0.05, 0.86, 0], [s * 0.24, 1.2, 0], 0.06, 0.07))
    b.piece('wood', () => b.box([0.66, 0.05, 0.46], { at: [0, 1.24, 0] }))
    for (const s of [-1, 1]) b.piece('wood', () => b.box([0.035, 0.52, 0.38], { at: [s * 0.27, 1.26, -0.01], from: 'base' }))
    b.piece('wood', () => b.box([0.54, 0.52, 0.03], { at: [0, 1.26, -0.185], from: 'base', surface: 'planks' }))
    b.piece('wood', () =>
      b.extrude([...rect(0.56, 0.54)], 0.034, {
        at: [0, 1.53, 0.18],
        holes: [arch(0.38, 0.42, 9, 0.3).map(([x, y]): V2 => [x, y - 0.22])],
      }),
    )
    lychRoof(b, { width: 0.92, depth: 0.78, y: 1.78, rise: 0.34, thick: 0.03 })
    b.group({ at: [0, 1.265, -0.03], scale: 0.19 }, () => {
      b.use({ surface: b.rng.pick(['stone', 'bronze', 'wood']) })
      figure(b, 1.86, 'bowl')
    })
    candle(b, [-0.13, 1.265, 0.06], 0.09, 0.013)
    candle(b, [0.13, 1.265, 0.05], 0.06, 0.014)
    b.anchor('light', [0, 1.42, 0.1], { color: '#ffc06a', power: 0.3 })
    // Dried flowers hung from the eaves.
    sagLine(b, [-0.36, 1.76, 0.36], [0.36, 1.76, 0.36], 0.1, 0.006)
    for (let i = 0; i < 9; i++) {
      const t = (i + 0.5) / 9
      b.ball(0.024, { at: [(t - 0.5) * 0.72, 1.755 - Math.sin(t * Math.PI) * 0.1, 0.365], surface: 'linen', tint: b.rng.pick(dyes) })
    }
    b.anchor('item', [0, 1.27, 0.1])
    b.anchor('interact', [0, 0, 0.9], { dir: [0, 0, -1] })
  },
})

/** A bell's outline from the middle of the lip outward, up, and over, for a mouth 1 meter across: [radius, height]. */
const BELLS = {
  /** Flares toward the lip, where a clapper strikes it from inside. */
  church: {
    outer: [
      [0.5, 0],
      [0.5, 0.025],
      [0.462, 0.085],
      [0.418, 0.15],
      [0.37, 0.245],
      [0.33, 0.36],
      [0.303, 0.49],
      [0.288, 0.62],
      [0.281, 0.7],
      [0.262, 0.765],
      [0.215, 0.81],
      [0.13, 0.835],
    ] as V2[],
    wall: [0.068, 0.022],
    bands: [0.115, 0.6, 0.655],
    loops: 0.13,
  },
  /** A tall barrel with rows of knobs. A log strikes it from outside. */
  temple: {
    outer: [
      [0.5, 0],
      [0.505, 0.03],
      [0.488, 0.12],
      [0.478, 0.3],
      [0.47, 0.6],
      [0.462, 0.9],
      [0.448, 1.12],
      [0.415, 1.23],
      [0.33, 1.3],
      [0.18, 1.335],
    ] as V2[],
    wall: [0.075, 0.05],
    bands: [0.1, 0.3, 0.72, 0.76, 1.08],
    loops: 0.17,
  },
} as const

/** How wide this outline is at some height. */
const wideAt = (outline: readonly V2[], y: number) => {
  for (let i = 1; i < outline.length; i++) {
    const [a, b] = [outline[i - 1], outline[i]]
    if (y <= b[1]) return a[0] + ((b[0] - a[0]) * (y - a[1])) / Math.max(1e-6, b[1] - a[1])
  }
  return outline[outline.length - 1][0]
}

/** A bell hanging mouth down from `[0, 0, 0]`, `size` meters across. Returns how far down its lip is. */
export function hangingBell(b: Builder, size: number, kind: keyof typeof BELLS): number {
  const { outer, wall, bands, loops } = BELLS[kind]
  const top = outer[outer.length - 1][1]
  const drop = (top + loops) * size
  b.group({ at: [0, -drop, 0], scale: size }, () => {
    b.piece('metal', () => {
      b.use({ surface: 'bronze', bevel: 0 })
      // Down the inside, around the lip, and up the outside, so that you can look into it.
      const inner = [...outer].reverse().map(([r, y]): V2 => {
        const thick = wall[1] + (wall[0] - wall[1]) * Math.max(0, 1 - y / (top * 0.45)) ** 1.5
        return [Math.max(0.02, r - thick), y < 0.04 ? 0.012 : Math.min(y, top - wall[1])]
      })
      b.lathe([[0, top - wall[1]], ...inner, ...outer, [0, top + 0.004]], { segments: b.level === 0 ? 40 : 20, crease: 50, caps: false })
      if (b.level < 2)
        for (const y of bands) b.ring(wideAt(outer, y) + 0.002, 0.0085, { at: [0, y, 0], sides: 6, segments: b.level === 0 ? 40 : 20 })
      if (kind === 'temple' && b.level === 0)
        for (let row = 0; row < 4; row++)
          for (let k = 0; k < 20; k++) {
            // Four panels of knobs, with plain metal between them.
            if (k % 5 === 4) continue
            const a = ((k + 0.5) / 20) * Math.PI * 2
            const y = 0.81 + row * 0.068
            const r = wideAt(outer, y)
            b.stud([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a), 0, Math.sin(a)], 0.024, { surface: 'bronze' })
          }
      // The loops it hangs from.
      for (const turn of kind === 'church' ? [0, Math.PI / 2] : [0])
        b.group({ at: [0, top - 0.01, 0], turn }, () =>
          b.tube(
            Array.from({ length: 9 }, (_, i): V3 => {
              const a = (i / 8) * Math.PI
              return [Math.cos(a) * 0.085, Math.sin(a) * (loops + 0.02), 0]
            }),
            kind === 'church' ? 0.02 : 0.03,
          ),
        )
      if (kind === 'church') {
        const iron: PartOptions = { surface: 'iron', bevel: 0 }
        b.log(
          [
            [0, top - wall[1], 0],
            [0.012, 0.13, 0.01],
          ],
          0.013,
          iron,
        )
        b.ball(0.05, { at: [0.013, 0.115, 0.01], ...iron })
      }
    })
  })
  return drop
}

defineProp({
  name: 'bell',
  about: 'A great bronze bell hanging in a low wooden frame: a flared one with a clapper, or a tall one that a log strikes.',
  tags: ['civic', 'sacred', 'metal', 'sound'],
  variants: ['church', 'temple'],
  collide: 'pieces',
  build(b, { variant }) {
    const kind = variant === 'temple' ? 'temple' : 'church'
    const size = kind === 'temple' ? 0.78 : 0.74
    const [w, h] = [1.5, kind === 'temple' ? 2.05 : 1.55]
    b.use({ surface: 'wood', bevel: 0.012 })
    for (const s of [-1, 1]) {
      b.piece('wood', () => b.box([0.16, 0.13, 1.15], { at: [s * (w / 2), 0, 0], from: 'base' }), { anchored: true })
      b.piece('wood', () => b.box([0.15, h, 0.16], { at: [s * (w / 2), 0.1, 0], from: 'base' }))
      for (const z of [-1, 1]) b.piece('wood', () => b.beam([s * (w / 2), 0.13, z * 0.47], [s * (w / 2), h * 0.62, z * 0.05], 0.09, 0.1))
    }
    b.piece('wood', () => b.box([w + 0.5, 0.18, 0.2], { at: [0, h + 0.17, 0] }))
    b.group({ at: [0, h + 0.1, 0] }, () => {
      hangingBell(b, size, kind)
      // Iron straps over the beam.
      for (const x of [-0.07, 0.07])
        b.piece('metal', () => {
          b.use({ surface: 'iron', bevel: 0.003 })
          for (const z of [-1, 1]) b.box([0.035, 0.22, 0.012], { at: [x, 0.07, z * 0.107] })
          b.box([0.035, 0.012, 0.226], { at: [x, 0.166, 0] })
        })
    })
    if (kind === 'temple') {
      // The log that rings it, on two ropes from a rail of its own.
      const y = h - 0.95
      b.piece('wood', () => b.box([0.12, 0.13, 1.5], { at: [0, h + 0.32, 0.72] }))
      b.piece('wood', () =>
        b.log(
          [
            [0, y, 0.56],
            [0, y, 1.5],
          ],
          0.075,
          { surface: 'bark-pine' },
        ),
      )
      for (const z of [0.72, 1.32])
        b.piece('cloth', () =>
          b.rope(
            [
              [0, h + 0.27, z],
              [0, y + 0.07, z],
            ],
            0.014,
          ),
        )
      b.piece('wood', () => b.box([0.13, h + 0.3, 0.13], { at: [0, 0, 1.62], from: 'base' }), { anchored: true })
    }
    b.anchor('interact', [0, 0, kind === 'temple' ? 1.95 : 0.95], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'altar',
  about: 'A stone table with a cloth, candles, and a bowl.',
  tags: ['sacred', 'stone', 'light', 'magic'],
  build(b, { color }) {
    const dye = color ?? b.rng.pick(dyes)
    b.use({ surface: 'stone', bevel: 0.016 })
    b.piece('stone', () => b.box([2.1, 0.14, 1.15], { from: 'base' }), { anchored: true })
    for (const s of [-1, 1])
      b.piece('stone', () => {
        b.box([0.34, 0.1, 0.72], { at: [s * 0.58, 0.14, 0], from: 'base', top: [0.85, 0.9] })
        b.box([0.26, 0.6, 0.6], { at: [s * 0.58, 0.23, 0], from: 'base' })
        b.box([0.36, 0.08, 0.74], { at: [s * 0.58, 0.82, 0], from: 'base', top: [1.12, 1.08] })
        b.extrude(arch(0.13, 0.42, 7, 0.4), 0.02, { at: [s * 0.58, 0.32, 0.302], bevel: 0.005, tint: '#cbc5b9' })
      })
    b.piece('stone', () => b.box([1.8, 0.13, 0.86], { at: [0, 0.9, 0], from: 'base', bevel: 0.024 }))
    const y = 1.036
    const rows = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12
      const at =
        t < 0.36
          ? ([0.436 + 0.012, y - 0.5 + (t / 0.36) * 0.5] as V2)
          : t > 0.64
            ? ([-0.436 - 0.012, y - ((t - 0.64) / 0.36) * 0.5] as V2)
            : ([0.44 - ((t - 0.36) / 0.28) * 0.88, y] as V2)
      return Array.from(
        { length: 9 },
        (_, j): V3 => [
          (j / 8 - 0.5) * 0.62 * (t < 0.1 || t > 0.9 ? 1.03 : 1),
          at[1] + (t > 0.36 && t < 0.64 ? 0.002 : 0),
          at[0] + (t < 0.36 || t > 0.64 ? Math.sign(at[0]) * Math.abs(Math.sin(j * 1.3)) * 0.012 : 0),
        ],
      )
    })
    b.sheet([...rows].reverse(), { surface: 'wool', tint: dye })
    b.lathe(
      spline2(
        [
          [0.06, y],
          [0.065, y + 0.015],
          [0.03, y + 0.04],
          [0.09, y + 0.075],
          [0.15, y + 0.13],
          [0.142, y + 0.132],
          [0.08, y + 0.085],
          [0, y + 0.075],
        ],
        18,
      ),
      { surface: 'bronze', caps: false },
    )
    for (const [x, z, h] of [
      [-0.72, 0.12, 0.2],
      [-0.6, -0.12, 0.13],
      [0.7, 0.1, 0.17],
      [0.62, -0.14, 0.24],
      [-0.75, -0.2, 0.09],
    ] as V3[])
      candle(b, [x, y - 0.004, z], h, 0.022)
    b.anchor('light', [-0.66, y + 0.35, 0], { color: '#ffc06a', power: 0.4 })
    b.anchor('light', [0.66, y + 0.35, 0], { color: '#ffc06a', power: 0.4 })
    b.anchor('item', [0, y + 0.1, 0])
    b.anchor('interact', [0, 0, 1], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'fountain',
  about: 'A stone basin with a raised bowl. Put falling water at its `item` anchors.',
  tags: ['civic', 'water', 'stone', 'landmark'],
  collide: 'cylinder',
  build(b) {
    b.use({ surface: 'stone', bevel: 0.022 })
    const r = 1.5
    b.piece(
      'stone',
      () =>
        b.lathe(
          [
            [r + 0.34, 0],
            [r + 0.34, 0.14],
          ],
          { segments: 8, turn: Math.PI / 8, crease: 25 },
        ),
      { anchored: true },
    )
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const side = 2 * r * Math.tan(Math.PI / 8)
      b.group({ turn: a }, () => {
        b.piece('stone', () => {
          b.box([side + 0.04, 0.44, 0.2], { at: [0, 0.13, r - 0.02], from: 'base' })
          b.extrude(rect(side * 0.72, 0.24), 0.02, { at: [0, 0.35, r + 0.082], holes: [rect(side * 0.6, 0.14)], bevel: 0.006 })
        })
        b.piece('stone', () => b.box([side + 0.12, 0.1, 0.34], { at: [0, 0.56, r - 0.02], from: 'base', bevel: 0.03, tint: '#e8e1d3' }))
      })
    }
    b.lathe(
      [
        [r - 0.06, 0.48],
        [0, 0.482],
      ],
      { segments: 8, turn: Math.PI / 8, surface: 'pool', caps: false, bevel: 0, wear: 0 },
    )
    b.piece('stone', () =>
      b.lathe(
        spline2(
          [
            [0.42, 0.13],
            [0.4, 0.3],
            [0.24, 0.42],
            [0.17, 0.7],
            [0.2, 0.86],
            [0.15, 0.95],
            [0.2, 1.08],
          ],
          20,
        ),
        { segments: 20, crease: 40 },
      ),
    )
    b.piece('stone', () =>
      b.lathe(
        spline2(
          [
            [0.16, 1.06],
            [0.4, 1.13],
            [0.66, 1.27],
            [0.72, 1.36],
            [0.66, 1.37],
            [0.5, 1.27],
            [0.1, 1.2],
          ],
          22,
        ),
        { segments: 26, crease: 40, caps: false },
      ),
    )
    b.lathe(
      [
        [0.62, 1.33],
        [0, 1.332],
      ],
      { segments: 26, surface: 'pool', caps: false, bevel: 0, wear: 0 },
    )
    b.piece('stone', () =>
      b.lathe(
        spline2(
          [
            [0.12, 1.18],
            [0.1, 1.4],
            [0.075, 1.52],
            [0.14, 1.62],
            [0.12, 1.72],
            [0.045, 1.8],
            [0.05, 1.86],
            [0.005, 1.96],
          ],
          20,
        ),
        { segments: 16 },
      ),
    )
    for (let i = 0; i < 4; i++)
      b.anchor('item', [Math.sin((i * Math.PI) / 2) * 0.7, 1.35, Math.cos((i * Math.PI) / 2) * 0.7], {
        name: 'spill',
        dir: [Math.sin((i * Math.PI) / 2), 0, Math.cos((i * Math.PI) / 2)],
      })
    b.anchor('item', [0, 1.95, 0], { name: 'spout', dir: [0, 1, 0] })
  },
})
