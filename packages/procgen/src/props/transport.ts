import type { Builder } from '../geo/builder.ts'
import { ngon, rect, spline, type V2, type V3 } from '../geo/shapes.ts'
import { defineProp } from './define.ts'
import { boards, cushion, wheel } from './parts.ts'

defineProp({
  name: 'wheel',
  about: 'A spoked cart wheel leaning on whatever is behind it.',
  tags: ['transport', 'farm', 'wood'],
  build(b, { wear }) {
    b.use({ surface: 'wood' })
    b.group({ at: [0, 0.53, 0], turn: [-0.2, 0, 0] }, () => wheel(b, 0.55, { broken: wear > 0.7 ? 0.25 : 0 }))
  },
})

defineProp({
  name: 'cart',
  about: 'A two-wheeled farm cart. `loaded` carries barrels and sacks; `hay` is heaped with hay.',
  tags: ['transport', 'farm', 'wood'],
  variants: ['empty', 'loaded', 'hay'],
  build(b, { variant, wear }) {
    const [w, l] = [1.15, 1.9]
    const r = 0.58
    const y = r + 0.12
    b.use({ surface: 'wood', bevel: 0.009 })
    // Everything tips forward a little, resting on the shafts.
    b.group({ turn: [0.05, 0, 0] }, () => {
      boards(b, { width: w, height: l, count: 6, thick: 0.03, at: [0, y, l / 2], turn: [-Math.PI / 2, 0, 0], broken: wear * 0.15 })
      for (const z of [-0.7, 0, 0.7]) b.piece('wood', () => b.box([w + 0.06, 0.07, 0.08], { at: [0, y - 0.05, z] }))
      for (const s of [-1, 1]) {
        const x = s * (w / 2 + 0.01)
        // Shafts run under the bed and out front.
        b.piece('wood', () =>
          b.sweep(
            spline(
              [
                [s * 0.42, y - 0.1, -l / 2],
                [s * 0.42, y - 0.1, 0],
                [s * 0.42, y - 0.08, l / 2 + 0.3],
                [s * 0.35, y + 0.04, l / 2 + 1.35],
              ],
              9,
            ),
            rect(0.075, 0.085),
            { up: [0, 1, 0], size: (t) => 1 - Math.max(0, t - 0.55) * 0.6 },
          ),
        )
        for (let i = 0; i < 4; i++)
          b.piece('wood', () =>
            b.beam([x, y - 0.05, (i / 3 - 0.5) * (l - 0.14)], [x + s * 0.13, y + 0.47, (i / 3 - 0.5) * (l - 0.05)], 0.05, 0.045),
          )
        for (const [t, k] of [
          [0.35, 0.12],
          [0.72, 0.11],
          [1, 0.07],
        ] as V2[])
          b.piece('wood', () => b.box([0.022, k, l], { at: [x + s * (0.13 * t - 0.028), y - 0.05 + 0.5 * t, 0], turn: [0, 0, -s * 0.24] }))
      }
      for (const z of [-1]) {
        boards(b, { width: w + 0.05, height: 0.42, count: 3, across: true, thick: 0.022, at: [0, y + 0.02, z * (l / 2 - 0.02)] })
      }
      if (variant === 'loaded') {
        for (const [x, z, s] of [
          [-0.28, -0.45, 1],
          [0.3, -0.5, 0.92],
        ] as V3[]) {
          b.group({ at: [x, y + 0.015, z], scale: s * 0.62, turn: b.rng.range(0, 3) }, () => keg(b))
        }
        for (const [x, z, a] of [
          [-0.25, 0.32, 0.3],
          [0.25, 0.25, -0.5],
          [0.02, 0.58, 1.3],
        ] as V3[])
          cushion(b, [0.52, 0.25, 0.4], {
            at: [x, y + 0.015 + (z > 0.5 ? 0.16 : 0), z],
            turn: [z > 0.5 ? 0.3 : 0, a, 0],
            surface: 'linen',
            tint: b.rng.pick(['#b59a6c', '#c4b08a', '#a58a66']),
            round: 0.12,
          })
      }
      if (variant === 'hay') {
        const n = b.level === 0 ? 9 : 4
        const rows = Array.from({ length: n }, (_, i) => {
          const t = i / (n - 1)
          const k = Math.cos(t * Math.PI * 0.5) ** 0.55
          return ngon(1, 20, Math.PI / 20).map(([p, q]): V3 => {
            const box = (v: number) => Math.sign(v) * Math.abs(v) ** 0.6
            const lump = 1 + 0.05 * Math.sin(p * 9 + t * 7) + 0.05 * Math.sin(q * 8 - t * 5)
            return [box(p) * (w / 2 + 0.12) * k * lump, y + 0.02 + t * 0.95, -box(q) * (l / 2 + 0.05) * k * lump]
          })
        })
        b.loft(rows, { surface: 'straw', crease: 180, wear: 0 })
        for (let i = 0; i < 60; i++) {
          const a = i * 2.4
          const t = (i * 0.618) % 1
          const k = Math.cos(t * Math.PI * 0.5) ** 0.55
          const p: V3 = [Math.cos(a) * (w / 2 + 0.1) * k, y + 0.05 + t * 0.9, Math.sin(a) * (l / 2) * k]
          b.tube([p, [p[0] * 1.12 + b.rng.range(-0.1, 0.1), p[1] + b.rng.range(-0.12, 0.1), p[2] * 1.08 + b.rng.range(-0.1, 0.1)]], 0.004, {
            surface: 'straw',
            sides: 4,
          })
        }
      }
    })
    b.piece('wood', () => b.box([w + 0.5, 0.09, 0.09], { at: [0, r, 0] }))
    for (const s of [-1, 1]) {
      wheel(b, r, { at: [s * (w / 2 + 0.17), r, 0], turn: Math.PI / 2 })
      b.stud([s * (w / 2 + 0.28), r, 0], [s, 0, 0], 0.035)
    }
    b.anchor('item', [0, y + 0.05, 0])
    b.anchor('attach', [0, y, l / 2 + 1.3], { dir: [0, 0, 1], name: 'yoke' })
  },
})

/** A small barrel made from one piece, for loads. */
export function keg(b: Builder) {
  const r = (t: number) => 0.26 + 0.07 * Math.sin(Math.PI * t)
  b.lathe(
    Array.from({ length: 9 }, (_, i): V2 => [r(i / 8), (i / 8) * 0.9]),
    { surface: 'planks', segments: 20, crease: 40 },
  )
  b.use({ surface: 'iron', bevel: 0.002 }, () => {
    for (const t of [0.04, 0.24, 0.72, 0.92])
      b.lathe(
        [
          [r(t) - 0.003, t * 0.9],
          [r(t) + 0.007, t * 0.9],
          [r(t + 0.05) + 0.007, (t + 0.05) * 0.9],
          [r(t + 0.05) - 0.003, (t + 0.05) * 0.9],
        ],
        { caps: false, segments: 20 },
      )
  })
}

defineProp({
  name: 'wheelbarrow',
  about: 'A one-wheeled barrow with a slatted bed.',
  tags: ['transport', 'farm', 'tool', 'wood'],
  build(b) {
    b.use({ surface: 'wood', bevel: 0.007 })
    const y = 0.42
    for (const s of [-1, 1]) {
      b.piece('wood', () =>
        b.sweep(
          spline(
            [
              [s * 0.09, 0.26, 0.86],
              [s * 0.2, 0.38, 0.25],
              [s * 0.28, 0.44, -0.4],
              [s * 0.3, 0.6, -0.95],
            ],
            8,
          ),
          rect(0.045, 0.055),
          { up: [0, 1, 0], size: (t) => (t > 0.86 ? 0.78 : 1) },
        ),
      )
      b.piece('wood', () => b.beam([s * 0.27, 0, -0.42], [s * 0.26, y, -0.28], 0.045, 0.045))
      b.piece('wood', () => b.beam([s * 0.3, y + 0.02, -0.4], [s * 0.38, y + 0.3, -0.45], 0.036, 0.036))
      b.piece('wood', () => b.beam([s * 0.24, y - 0.03, 0.36], [s * 0.32, y + 0.27, 0.45], 0.036, 0.036))
      boards(b, {
        width: 0.9,
        height: 0.27,
        count: 2,
        across: true,
        thick: 0.018,
        at: [s * 0.29, y + 0.02, -0.02],
        turn: [0, Math.PI / 2 + s * 0.06, 0],
      })
    }
    boards(b, { width: 0.54, height: 0.86, count: 4, thick: 0.02, at: [0, y + 0.015, 0.41], turn: [-Math.PI / 2, 0, 0] })
    boards(b, { width: 0.52, height: 0.32, count: 3, thick: 0.018, at: [0, y + 0.02, 0.39], turn: [0.28, 0, 0] })
    wheel(b, 0.27, { at: [0, 0.27, 0.84], turn: Math.PI / 2, spokes: 6 })
    b.piece('metal', () =>
      b.tube(
        [
          [-0.13, 0.27, 0.84],
          [0.13, 0.27, 0.84],
        ],
        0.014,
        { surface: 'iron' },
      ),
    )
    b.anchor('item', [0, y + 0.1, 0])
  },
})

defineProp({
  name: 'sled',
  about: 'A slatted sled on curved runners.',
  tags: ['transport', 'snow', 'wood'],
  variants: ['empty', 'loaded'],
  build(b, { variant, color }) {
    b.use({ surface: 'wood', bevel: 0.007 })
    const l = 1.7
    for (const s of [-1, 1]) {
      const run = spline(
        [
          [s * 0.31, 0.02, -l / 2],
          [s * 0.31, 0.02, 0.2],
          [s * 0.31, 0.05, l / 2 - 0.1],
          [s * 0.3, 0.2, l / 2 + 0.14],
          [s * 0.29, 0.38, l / 2 + 0.1],
          [s * 0.28, 0.42, l / 2 - 0.03],
        ],
        18,
      )
      b.piece('wood', () => b.sweep(run, rect(0.035, 0.05), { up: [0, 1, 0.001] }))
      b.sweep(
        run.slice(0, 13).map((p): V3 => [p[0], p[1] - 0.027, p[2]]),
        rect(0.03, 0.006),
        { up: [0, 1, 0.001], surface: 'steel' },
      )
      for (const z of [-0.7, -0.15, 0.42]) b.piece('wood', () => b.beam([s * 0.31, 0.04, z], [s * 0.27, 0.24, z], 0.035, 0.05))
      b.piece('wood', () => b.beam([s * 0.27, 0.25, -l / 2 + 0.05], [s * 0.275, 0.27, l / 2 - 0.12], 0.04, 0.05))
    }
    for (const z of [-0.7, -0.15, 0.42]) b.piece('wood', () => b.box([0.62, 0.035, 0.05], { at: [0, 0.24, z] }))
    for (let i = 0; i < 6; i++)
      b.piece('wood', () => b.box([0.085, 0.018, l - 0.12], { at: [(i / 5 - 0.5) * 0.5, 0.285, -0.03], loose: 0.004 }))
    b.piece('wood', () =>
      b.tube(
        [
          [-0.29, 0.41, l / 2],
          [0.29, 0.41, l / 2],
        ],
        0.018,
        {},
      ),
    )
    b.rope(
      spline(
        [
          [-0.22, 0.41, l / 2 + 0.02],
          [-0.18, 0.2, l / 2 + 0.4],
          [0, 0.03, l / 2 + 0.72],
          [0.18, 0.2, l / 2 + 0.4],
          [0.22, 0.41, l / 2 + 0.02],
        ],
        14,
      ),
      0.009,
    )
    if (variant === 'loaded') {
      cushion(b, [0.56, 0.26, 0.62], { at: [0, 0.295, -0.42], surface: 'hide' })
      cushion(b, [0.5, 0.22, 0.5], { at: [0.02, 0.295, 0.2], surface: 'linen', tint: color ?? '#8f3b2e' })
      cushion(b, [0.44, 0.18, 0.4], { at: [-0.02, 0.53, -0.35], surface: 'fur', turn: 0.3 })
      for (const z of [-0.55, -0.2, 0.2])
        b.rope(
          spline(
            [
              [-0.28, 0.28, z],
              [-0.27, 0.5, z],
              [0, z < 0 ? 0.73 : 0.53, z],
              [0.27, 0.5, z],
              [0.28, 0.28, z],
            ],
            12,
          ),
          0.008,
        )
    }
    b.anchor('item', [0, 0.3, 0])
  },
})

/** Width, height, and lift of a boat's hull. `u` runs stern to bow in 0..1, `v` keel to rim. */
interface Hull {
  length: number
  width: number
  depth: number
  /** Extra height at both ends. */
  sheer: number
  /** 0 pointed at the back, 1 cut off square. */
  transom: number
}
function hullPoint(h: Hull, u: number, v: number, out = 0): V3 {
  const bow = Math.max(0, u - 0.45) / 0.55
  const stern = Math.max(0, 0.45 - u) / 0.45
  const plan = (1 - bow ** 2.3) * (1 - stern ** 2.2 * (1 - h.transom))
  const flare = Math.sin(Math.min(1, v ** 0.8) * Math.PI * 0.5) ** 0.8
  const x = (h.width / 2) * plan ** 0.8 * flare
  const rise = h.sheer * (bow ** 2.2 + stern ** 2.4 * 0.7)
  const keel = 0.32 * h.depth * (bow ** 5 + stern ** 6 * (1 - h.transom * 0.6))
  const y = keel + v * (h.depth + rise - keel)
  // The stem rakes forward and the stern back as they climb.
  const z = (u - 0.5) * h.length * (1 - 0.07 * (1 - v))
  return [x + out, y, z]
}

defineProp({
  name: 'rowboat',
  about: 'A clinker-built boat with seats and oars. `beached` leans on its side.',
  tags: ['transport', 'water', 'wood'],
  variants: ['afloat', 'beached'],
  build(b, { color, variant }) {
    const h: Hull = { length: 3.7, width: 1.4, depth: 0.52, sheer: 0.24, transom: 0.72 }
    const paint = color ?? b.rng.pick(['#ffffff', '#8fa7a8', '#a8624a', '#7d8a62'])
    b.group({ at: [0, variant === 'beached' ? 0.05 : 0, 0], turn: variant === 'beached' ? [0, 0, 0.3] : 0 }, () => {
      const strakes = 6
      const n = b.level === 0 ? 14 : 5
      const thick = 0.02
      for (const s of [-1, 1]) {
        for (let i = 0; i < strakes; i++) {
          const v0 = 0.02 + (i / strakes) * 0.98
          const v1 = 0.02 + ((i + 1.16) / strakes) * 0.98
          // Each plank overlaps the one below, so its lower edge stands out.
          const rows = Array.from({ length: n + 1 }, (_, k) => {
            const u = 0.005 + (k / n) * 0.985
            const p = (v: number, out: number): V3 => {
              const q = hullPoint(h, u, Math.min(1.02, v), out)
              return [s * q[0], q[1], q[2]]
            }
            const ring = [p(v0, thick), p(v1, 0.004), p(v1, 0.004 - thick), p(v0, 0)]
            return s > 0 ? ring.reverse() : ring
          })
          b.piece('wood', () =>
            b.loft(rows, {
              surface: 'wood-weathered',
              tint: i === strakes - 1 ? paint : i === 0 ? '#c9c0b4' : '#e8dccb',
              crease: 25,
              turnUv: false,
            }),
          )
        }
        b.piece('wood', () =>
          b.sweep(
            Array.from({ length: n + 1 }, (_, k): V3 => {
              const p = hullPoint(h, 0.005 + (k / n) * 0.985, 1.01)
              return [s * p[0], p[1] + 0.012, p[2]]
            }),
            rect(0.055, 0.035),
            { up: [0, 1, 0], surface: 'wood', bevel: 0.007 },
          ),
        )
      }
      b.use({ surface: 'wood', bevel: 0.007 })
      // Keel, stem, and square stern.
      b.piece('wood', () =>
        b.sweep(
          Array.from({ length: n + 1 }, (_, k): V3 => {
            const p = hullPoint(h, (k / n) * 1, 0)
            return [0, p[1] - 0.012, p[2]]
          }),
          rect(0.045, 0.06),
          { up: [0, 1, 0] },
        ),
      )
      b.piece('wood', () =>
        b.sweep(
          Array.from({ length: 7 }, (_, k): V3 => {
            const p = hullPoint(h, 1, (k / 6) * 1.16)
            return [0, p[1] - 0.01, p[2] + 0.015]
          }),
          rect(0.05, 0.075),
          { up: [0, 0, 1] },
        ),
      )
      const half = Array.from({ length: 8 }, (_, k): V2 => {
        const p = hullPoint(h, 0, (k / 7) * 1.03)
        return [p[0] + 0.004, p[1]]
      })
      b.piece('wood', () =>
        b.extrude(
          [...half, ...[...half].reverse().map(([x, y]): V2 => [-x, y])].filter((p, i) => i === 0 || Math.abs(p[0]) > 0.002),
          0.035,
          { at: [0, 0, -h.length / 2 + 0.03], surface: 'planks', crease: 30 },
        ),
      )
      for (let i = 0; i < 9; i++) {
        const u = 0.1 + i * 0.1
        const rib = Array.from({ length: 11 }, (_, k): V3 => {
          const v = Math.abs(k / 5 - 1)
          const p = hullPoint(h, u, Math.min(0.97, v), -0.03)
          return [Math.sign(k - 5) * -Math.max(0, p[0]), p[1] + 0.012, p[2]]
        })
        b.piece('wood', () => b.sweep(rib, rect(0.028, 0.028), { up: [0, 0, 1] }))
      }
      for (const u of [0.2, 0.48, 0.74]) {
        const p = hullPoint(h, u, 0.64)
        b.piece('wood', () => b.box([p[0] * 2 - 0.02, 0.03, 0.22], { at: [0, p[1], p[2]] }))
        b.anchor('sit', [0, p[1] + 0.02, p[2]], { dir: [0, 0, u > 0.6 ? -1 : 1] })
      }
      boards(b, { width: 0.62, height: 2.2, count: 4, thick: 0.014, at: [0, 0.12, 1], turn: [-Math.PI / 2, 0, 0], gap: 0.02 })
      for (const s of [-1, 1]) {
        const p = hullPoint(h, 0.42, 1)
        b.tube(
          [
            [s * p[0], p[1] + 0.02, p[2] - 0.05],
            [s * p[0], p[1] + 0.12, p[2] - 0.05],
          ],
          0.011,
          { surface: 'iron', sides: 6 },
        )
        b.tube(
          [
            [s * p[0], p[1] + 0.02, p[2] + 0.05],
            [s * p[0], p[1] + 0.12, p[2] + 0.05],
          ],
          0.011,
          { surface: 'iron', sides: 6 },
        )
        // Oars shipped inside, resting on the seats.
        b.piece('wood', () => oar(b, [s * 0.24, 0.42, -1.25], [s * 0.3, 0.47, 1.1]))
      }
      b.anchor('attach', [0, hullPoint(h, 1, 1)[1], h.length / 2], { name: 'bow' })
    })
  },
})

export function oar(b: Builder, from: V3, to: V3) {
  b.tube([from, to], (t) => 0.018 + 0.006 * Math.sin(t * Math.PI), { surface: 'wood', sides: 8 })
  const d: V3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
  const l = Math.hypot(...d)
  const at = (k: number): V3 => [to[0] + (d[0] / l) * k, to[1] + (d[1] / l) * k, to[2] + (d[2] / l) * k]
  b.sweep([at(-0.05), at(0.08), at(0.3), at(0.42)], rect(0.15, 0.016), {
    surface: 'wood',
    up: [0, 1, 0],
    size: (t) => [t < 0.3 ? 0.25 + t * 2.3 : 1, 1],
  })
}

defineProp({
  name: 'canoe',
  about: 'A light bark hull sewn over ribs, with a paddle.',
  tags: ['transport', 'water', 'bark'],
  build(b) {
    const h: Hull = { length: 4.4, width: 0.88, depth: 0.36, sheer: 0.3, transom: 0 }
    const n = b.level === 0 ? 22 : 7
    const m = b.level === 0 ? 12 : 6
    const shell = (out: number) =>
      Array.from({ length: n + 1 }, (_, k) =>
        Array.from({ length: m + 1 }, (_, j): V3 => {
          const w = (j / m) * 2 - 1
          const p = hullPoint(h, 0.004 + (k / n) * 0.992, Math.abs(w) ** 0.9, out)
          return [-Math.sign(w) * Math.max(0, p[0]), p[1], p[2]]
        }).reverse(),
      )
    b.piece('wood', () => {
      b.grid(shell(0), { surface: 'bark-birch', crease: 180, turnUv: true })
      b.grid(
        shell(-0.014).map((r) => [...r].reverse()),
        { surface: 'bark-birch', tint: '#d8b48c', crease: 180, turnUv: true },
      )
      // Seams between sheets of bark, sealed with pitch.
      for (const u of [0.22, 0.42, 0.6, 0.8])
        b.sweep(
          Array.from({ length: 13 }, (_, k): V3 => {
            const w = (k / 12) * 2 - 1
            const p = hullPoint(h, u + 0.004 * Math.sin(k * 2), Math.abs(w) ** 0.9 * 0.97, 0.002)
            return [Math.sign(w) * Math.max(0, p[0]), p[1] - 0.002, p[2]]
          }),
          rect(0.04, 0.006),
          { surface: 'leather', tint: '#2a2220', up: [0, -1, 0.01], bevel: 0.002 },
        )
      for (const end of [0, 1])
        b.sweep(
          Array.from({ length: 8 }, (_, k): V3 => {
            const p = hullPoint(h, end, k / 7)
            return [0, p[1], p[2] + (end ? 0.006 : -0.006)]
          }),
          rect(0.03, 0.02),
          { surface: 'leather', tint: '#2a2220', up: [0, 0, 1] },
        )
    })
    b.use({ surface: 'wood', bevel: 0.005 })
    for (const s of [-1, 1]) {
      const rim = Array.from({ length: n + 1 }, (_, k): V3 => {
        const p = hullPoint(h, 0.004 + (k / n) * 0.992, 1)
        return [s * p[0], p[1] + 0.006, p[2]]
      })
      b.piece('wood', () => b.sweep(rim, rect(0.032, 0.024), { up: [0, 1, 0] }))
      // Root lashings along the rim.
      for (let k = 2; k < 21; k++) {
        const p = hullPoint(h, k / 22.5, 1)
        const q = hullPoint(h, k / 22.5 + 0.018, 1)
        b.beam([s * p[0], p[1] + 0.006, p[2]], [s * q[0], q[1] + 0.006, q[2]], 0.041, 0.034, { surface: 'rope', front: [0, 1, 0] })
      }
    }
    for (let i = 0; i < 15; i++) {
      const u = 0.13 + (i / 14) * 0.74
      const rib = Array.from({ length: 11 }, (_, k): V3 => {
        const w = (k / 10) * 2 - 1
        const p = hullPoint(h, u, Math.abs(w) ** 0.9 * 0.98, -0.018)
        return [Math.sign(w) * Math.max(0, p[0]), p[1] + 0.012, p[2]]
      })
      b.sweep(rib, rect(0.05, 0.008), { up: [0, 1, 0.01], tint: '#e6cfa8' })
    }
    for (const u of [0.26, 0.5, 0.74]) {
      const p = hullPoint(h, u, 0.95)
      b.piece('wood', () =>
        b.sweep(
          [
            [-p[0], p[1], p[2]],
            [-p[0] * 0.5, p[1] - 0.012, p[2]],
            [p[0] * 0.5, p[1] - 0.012, p[2]],
            [p[0], p[1], p[2]],
          ],
          rect(0.022, 0.06),
          { up: [0, 0, 1] },
        ),
      )
    }
    b.piece('wood', () => oar(b, [0.1, 0.16, -0.95], [0.14, 0.2, 0.5]))
    b.anchor('sit', [0, 0.14, -0.8], { dir: [0, 0, 1] })
    b.anchor('sit', [0, 0.14, 0.75], { dir: [0, 0, 1] })
  },
})
