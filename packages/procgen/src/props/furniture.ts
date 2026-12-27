import type { Builder } from '../geo/builder.ts'
import { mix3, ngon, rect, spline, type V2, type V3 } from '../geo/shapes.ts'
import { apple } from './containers.ts'
import { defineProp } from './define.ts'
import { boards, cushion, dyes, vessel } from './parts.ts'

/** A turned leg or spindle, bottom at `from`. */
export function turned(b: Builder, from: V3, to: V3, r: number) {
  const l = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
  const p: V2[] = [
    [0.62, 0],
    [0.74, 0.04],
    [0.6, 0.1],
    [0.72, 0.3],
    [1, 0.52],
    [0.78, 0.68],
    [1.08, 0.72],
    [0.8, 0.76],
    [0.92, 0.9],
    [0.86, 1],
  ]
  b.piece('wood', () => {
    b.group({ at: from }, () => {
      const d: V3 = [(to[0] - from[0]) / l, (to[1] - from[1]) / l, (to[2] - from[2]) / l]
      b.group({ turn: [Math.asin(Math.max(-1, Math.min(1, Math.hypot(d[0], d[2])))), Math.atan2(d[0], d[2]), 0] }, () =>
        b.lathe(
          p.map(([x, y]): V2 => [x * r, y * l]),
          { segments: 10, crease: 40 },
        ),
      )
    })
  })
}

defineProp({
  name: 'table',
  about: 'A plank table. `trestle` stands on crossed legs, `round` seats four, `long` seats eight.',
  tags: ['furniture', 'wood'],
  variants: ['trestle', 'round', 'long'],
  build(b, { variant, wear }) {
    b.use({ surface: 'wood', bevel: 0.008 })
    const h = 0.76
    if (variant === 'round') {
      const r = 0.58
      for (let i = 0; i < 5; i++) {
        const [x0, x1] = [-r + (i / 5) * r * 2 + 0.002, -r + ((i + 1) / 5) * r * 2 - 0.002]
        const edge = (x: number) => Math.sqrt(Math.max(0, r * r - x * x))
        const xs = Array.from({ length: 7 }, (_, k) => x0 + ((x1 - x0) * k) / 6)
        const line: V2[] = [...xs.map((x): V2 => [x, -edge(x)]), ...[...xs].reverse().map((x): V2 => [x, edge(x)])]
        const clean = line.filter(
          (p, k) => Math.hypot(p[0] - line[(k + 1) % line.length][0], p[1] - line[(k + 1) % line.length][1]) > 0.004,
        )
        b.piece('wood', () => b.extrude(clean, 0.038, { at: [0, h - 0.019, 0], turn: [-Math.PI / 2, 0, 0], crease: 30 }))
      }
      b.piece('wood', () =>
        b.lathe(
          [
            [0.075, 0.12],
            [0.1, 0.2],
            [0.065, 0.36],
            [0.055, 0.5],
            [0.09, 0.64],
            [0.12, h - 0.038],
          ],
          { segments: 16 },
        ),
      )
      for (let i = 0; i < 4; i++) {
        const foot = spline(
          [
            [0.03, 0.2, 0],
            [0.16, 0.2, 0],
            [0.28, 0.09, 0],
            [0.4, 0.035, 0],
          ],
          7,
        )
        b.group({ turn: (i * Math.PI) / 2 + 0.785 }, () =>
          b.piece('wood', () => b.sweep(foot, rect(0.06, 0.07), { up: [0, 1, 0], size: (t) => 1 - t * 0.3 })),
        )
      }
      return
    }
    const [w, d] = variant === 'long' ? [2.6, 0.86] : [1.7, 0.82]
    boards(b, {
      width: d,
      height: w,
      count: 4,
      thick: 0.042,
      at: [-w / 2, h - 0.021, 0],
      turn: [-Math.PI / 2, -Math.PI / 2, 0],
      ragged: 0.012,
      broken: wear * 0.08,
    })
    const x = w / 2 - 0.26
    for (const s of [-1, 1]) {
      b.piece('wood', () => b.box([0.09, 0.06, d - 0.12], { at: [s * x, h - 0.072, 0] }))
      // Crossed legs, halved where they meet.
      for (const k of [-1, 1])
        b.piece('wood', () =>
          b.beam([s * x + k * 0.016, 0, k * (d / 2 - 0.06)], [s * x + k * 0.016, h - 0.1, -k * (d / 2 - 0.16)], 0.06, 0.095, {
            front: [0, 0, 1],
          }),
        )
    }
    b.piece('wood', () => b.box([x * 2 + 0.22, 0.09, 0.045], { at: [0, h * 0.44, 0] }))
    for (const s of [-1, 1]) b.box([0.03, 0.16, 0.03], { at: [s * (x + 0.075), h * 0.44, 0], turn: [0, 0, 0.06], top: [1.3, 1.3] })
    if (b.rng.chance(0.99))
      for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.stud([s * x, h + 0.001, (i / 3 - 0.5) * (d - 0.24)], [0, 1, 0], 0.009)
  },
})

defineProp({
  name: 'bench',
  about: 'A long plank seat on splayed legs. `back` has a rail to lean on.',
  tags: ['furniture', 'wood', 'seat'],
  variants: ['plain', 'back'],
  build(b, { variant }) {
    const w = 1.5
    const h = 0.45
    b.use({ surface: 'wood', bevel: 0.008 })
    b.piece('wood', () => b.box([w, 0.05, 0.31], { at: [0, h - 0.025, 0], loose: 0.006 }))
    for (const s of [-1, 1]) {
      const x = s * (w / 2 - 0.2)
      for (const k of [-1, 1])
        b.piece('wood', () => b.beam([x + s * 0.06, 0, k * 0.15], [x, h - 0.045, k * 0.09], 0.055, 0.055, { top: [0.85, 0.85] }))
      b.piece('wood', () => b.box([0.035, 0.05, 0.2], { at: [x + s * 0.035, h * 0.38, 0] }))
    }
    b.piece('wood', () => b.box([w - 0.4, 0.045, 0.03], { at: [0, h * 0.38, 0] }))
    if (variant === 'back') {
      for (const s of [-1, 1])
        b.piece('wood', () => b.beam([s * (w / 2 - 0.14), h - 0.04, -0.13], [s * (w / 2 - 0.14), h + 0.48, -0.24], 0.055, 0.04))
      for (const [y, t] of [
        [0.2, 0.1],
        [0.4, 0.13],
      ] as V2[])
        b.piece('wood', () => b.box([w - 0.06, t, 0.026], { at: [0, h + y, -0.13 - y * 0.22 + 0.03], turn: [-0.2, 0, 0] }))
    }
    for (const x of [-0.4, 0.4]) b.anchor('sit', [x, h, 0.05], { dir: [0, 0, 1] })
  },
})

defineProp({
  name: 'chair',
  about: 'A seat for one, with a slatted or spindled back, or arms and a cushion.',
  tags: ['furniture', 'wood', 'seat'],
  variants: ['slat', 'spindle', 'arm'],
  build(b, { variant, color }) {
    const [w, d, h] = [0.46, 0.44, 0.46]
    b.use({ surface: 'wood', bevel: 0.006 })
    const lean = 0.1
    b.piece('wood', () => b.box([w, 0.034, d], { at: [0, h - 0.017, 0], bevel: 0.01 }))
    for (const s of [-1, 1]) {
      turned(b, [s * (w / 2 - 0.02), 0, d / 2 - 0.03], [s * (w / 2 - 0.05), h - 0.03, d / 2 - 0.06], 0.026)
      b.piece('wood', () => b.beam([s * (w / 2 - 0.02), 0, -d / 2 + 0.01], [s * (w / 2 - 0.04), h, -d / 2 + 0.035], 0.042, 0.042))
      b.piece('wood', () =>
        b.beam([s * (w / 2 - 0.04), h - 0.01, -d / 2 + 0.035], [s * (w / 2 - 0.045), h + 0.54, -d / 2 + 0.035 - lean], 0.042, 0.036, {
          top: [0.8, 0.8],
        }),
      )
      b.piece('wood', () => b.beam([s * (w / 2 - 0.03), 0.17, d / 2 - 0.04], [s * (w / 2 - 0.03), 0.17, -d / 2 + 0.02], 0.022, 0.03))
      b.ball(0.026, { at: [s * (w / 2 - 0.045), h + 0.555, -d / 2 + 0.03 - lean] })
      if (variant === 'arm') {
        b.piece('wood', () => b.beam([s * (w / 2 - 0.05), h, d / 2 - 0.08], [s * (w / 2 + 0.01), h + 0.23, d / 2 - 0.1], 0.03, 0.03))
        b.piece('wood', () =>
          b.beam([s * (w / 2 + 0.01), h + 0.24, d / 2 - 0.04], [s * (w / 2 - 0.035), h + 0.25, -d / 2 - 0.005], 0.052, 0.026, {
            front: [0, 1, 0],
          }),
        )
      }
    }
    b.piece('wood', () => b.beam([-w / 2 + 0.03, 0.22, d / 2 - 0.045], [w / 2 - 0.03, 0.22, d / 2 - 0.045], 0.02, 0.03))
    const back = (t: number): V3 => [0, h + 0.54 * t, -d / 2 + 0.035 - lean * t]
    if (variant === 'spindle') {
      for (let i = 0; i < 5; i++) {
        const x = (i / 4 - 0.5) * (w - 0.17)
        b.tube(
          [
            [x, h, back(0)[2]],
            [x * 1.05, h + 0.45, back(0.84)[2]],
          ],
          (t) => 0.008 + 0.005 * Math.sin(t * Math.PI),
          { sides: 7 },
        )
      }
      b.piece('wood', () => b.box([w - 0.05, 0.085, 0.024], { at: back(0.9), turn: [-0.18, 0, 0] }))
    } else
      for (const [t, k] of [
        [0.34, 0.06],
        [0.62, 0.07],
        [0.9, 0.09],
      ] as V2[])
        b.piece('wood', () =>
          b.sweep(
            spline(
              [
                [-w / 2 + 0.05, back(t)[1], back(t)[2]],
                [0, back(t)[1], back(t)[2] - 0.03],
                [w / 2 - 0.05, back(t)[1], back(t)[2]],
              ],
              5,
            ),
            rect(k, 0.018),
            { up: [0, 0, 1] },
          ),
        )
    if (variant === 'arm') cushion(b, [w - 0.06, 0.055, d - 0.06], { at: [0, h, 0.01], surface: 'wool', tint: color ?? b.rng.pick(dyes) })
    b.anchor('sit', [0, h, 0.04], { dir: [0, 0, 1] })
  },
})

defineProp({
  name: 'stool',
  about: 'A three-legged stool.',
  tags: ['furniture', 'wood', 'seat'],
  collide: 'cylinder',
  build(b) {
    const h = 0.42
    b.use({ surface: 'wood' })
    b.piece('wood', () =>
      b.lathe(
        [
          [0.15, h - 0.045],
          [0.168, h - 0.032],
          [0.17, h - 0.012],
          [0.155, h],
        ],
        { segments: 20, crease: 40 },
      ),
    )
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5
      turned(b, [Math.cos(a) * 0.185, 0, Math.sin(a) * 0.185], [Math.cos(a) * 0.1, h - 0.04, Math.sin(a) * 0.1], 0.023)
      const c = ((i + 1) / 3) * Math.PI * 2 + 0.5
      b.piece('wood', () =>
        b.tube(
          [
            [Math.cos(a) * 0.155, 0.15, Math.sin(a) * 0.155],
            [Math.cos(c) * 0.155, 0.15, Math.sin(c) * 0.155],
          ],
          0.009,
          { sides: 7 },
        ),
      )
    }
    b.anchor('sit', [0, h, 0], { dir: [0, 0, 1] })
  },
})

defineProp({
  name: 'bed',
  about: 'A bed with a mattress, pillow, and dyed blanket. `simple` is a low cot, `canopy` has posts and drapes.',
  tags: ['furniture', 'home'],
  variants: ['framed', 'simple', 'canopy'],
  build(b, { variant, color }) {
    const [w, l] = variant === 'simple' ? [0.86, 1.95] : [1.25, 2.05]
    const h = variant === 'simple' ? 0.26 : 0.36
    const dye = color ?? b.rng.pick(dyes)
    b.use({ surface: variant === 'canopy' ? 'wood-dark' : 'wood', bevel: 0.01 })
    const tall = variant === 'canopy' ? 2.05 : variant === 'simple' ? 0.5 : 0.95
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        const top = variant === 'canopy' ? tall : z < 0 ? tall : tall * 0.66
        b.piece('wood', () => b.box([0.085, top, 0.085], { at: [x * (w / 2 + 0.02), 0, z * (l / 2 + 0.01)], from: 'base' }))
        if (variant !== 'simple') b.ball(0.052, { at: [x * (w / 2 + 0.02), top + 0.035, z * (l / 2 + 0.01)] })
      }
    for (const x of [-1, 1]) b.piece('wood', () => b.box([0.045, 0.17, l], { at: [x * (w / 2 + 0.02), h - 0.05, 0] }))
    b.piece('wood', () => b.box([w, 0.17, 0.045], { at: [0, h - 0.05, l / 2 + 0.01] }))
    if (variant !== 'simple') {
      boards(b, {
        width: w - 0.05,
        height: 0.62,
        count: 6,
        thick: 0.026,
        at: [0, 0.26, -l / 2 - 0.01],
        shape: (x) => 0.88 + 0.14 * Math.cos(x * Math.PI),
      })
      b.piece('wood', () => b.box([w, 0.06, 0.05], { at: [0, 0.36, -l / 2 - 0.01] }))
    }
    cushion(b, [w - 0.02, 0.19, l - 0.06], { at: [0, h - 0.05, 0], surface: 'linen', round: 0.08 })
    cushion(b, [Math.min(0.72, w * 0.72), 0.14, 0.38], { at: [0, h + 0.12, -l / 2 + 0.3], surface: 'linen', turn: [0.12, 0, 0], sag: 0.02 })
    // The blanket drapes over the sides and is folded back at the top.
    const from = -l * 0.12
    const n = b.level === 0 ? 14 : 5
    const m = b.level === 0 ? 17 : 6
    const s = b.rng.range(0, 6)
    const rows = Array.from({ length: n + 1 }, (_, i) =>
      Array.from({ length: m + 1 }, (_, j): V3 => {
        const [t, u] = [i / n, (j / m) * 2 - 1]
        const over = Math.max(0, Math.abs(u) - 0.8) / 0.2
        const x = Math.sign(u) * Math.min(Math.abs(u) / 0.8, 1) * (w / 2 + 0.005) + Math.sign(u) * over * 0.045
        const z = from + (l / 2 - 0.02 - from) * t
        const fold = Math.sin(z * 9 + s) * 0.01 + Math.sin(x * 11 + z * 4) * 0.008
        return [
          x,
          h + 0.184 + fold * (1 - over) - over * (0.2 + 0.02 * Math.sin(z * 13 + s)) - (Math.abs(u) > 0.7 ? 0.012 : 0),
          z + 0.012 * Math.sin(x * 9),
        ]
      }),
    )
    b.sheet(rows, { surface: 'wool', tint: dye })
    const hem = rows[0].map((p): V3 => [p[0] * 1.004, p[1] + 0.012, p[2]])
    const back = rows[Math.max(1, Math.round(n * 0.14))].map((p): V3 => [p[0] * 1.006, p[1] + 0.02, p[2]])
    b.sheet([hem, hem.map((p, i) => mix3(p, back[i], 0.5)).map((p): V3 => [p[0], p[1] + 0.012, p[2]]), back], { surface: 'linen' })
    if (variant === 'canopy') {
      for (const x of [-1, 1]) b.piece('wood', () => b.box([0.05, 0.06, l], { at: [x * (w / 2 + 0.02), tall - 0.06, 0] }))
      for (const z of [-1, 1]) b.piece('wood', () => b.box([w, 0.06, 0.05], { at: [0, tall - 0.06, z * (l / 2 + 0.01)] }))
      for (const x of [-1, 1])
        for (const z of [-1, 1]) {
          const rows2 = Array.from({ length: 9 }, (_, i) =>
            Array.from({ length: 13 }, (_, j): V3 => {
              const [t, u] = [i / 8, j / 12]
              const gather = 1 - 0.62 * Math.sin(Math.min(1, t * 1.45) * Math.PI * 0.55)
              return [
                x * (w / 2 + 0.055 + Math.sin(u * 22) * 0.02),
                tall - 0.08 - t * (tall - 0.16),
                z * (l / 2 - 0.03 - u * 0.62 * gather),
              ]
            }),
          )
          b.sheet(rows2, { surface: 'linen', tint: dye, sway: 0.08 })
        }
    }
    b.anchor('sleep', [0, h + 0.15, 0], { dir: [0, 0, -1] })
  },
})

/** A row of books leaning on each other, starting at x = 0. Returns the width used. */
export function bookRow(b: Builder, width: number, tall: number, deep: number) {
  let x = 0
  while (x < width - 0.02) {
    const t = b.rng.range(0.022, 0.055)
    const h = tall * b.rng.range(0.68, 0.96)
    const d = deep * b.rng.range(0.78, 0.95)
    const lean = b.rng.chance(0.14) ? b.rng.range(0.1, 0.22) : 0
    const space = t + Math.sin(lean) * h
    if (x + space > width) break
    book(b, [x + t / 2, 0, 0], [t, h, d], b.rng.pick(dyes), lean)
    x += space + 0.001
  }
  return x
}

/** One closed book standing up with its spine toward +Z. */
export function book(b: Builder, at: V3, [t, h, d]: V3, tint: string, lean = 0) {
  b.group({ at, turn: [0, 0, -lean] }, () => {
    b.use({ surface: 'leather', tint, bevel: 0.002 })
    const cover = 0.0032
    // A shelf holds dozens, so only the spine gets rounded edges.
    for (const s of [-1, 1]) b.box([cover, h, d], { at: [s * (t / 2 - cover / 2), 0, 0], from: 'base', bevel: 0 })
    b.box([t, h, cover * 1.6], { at: [0, 0, d / 2 - cover], from: 'base', bevel: 0.003 })
    for (const y of [0.18, 0.4, 0.78]) b.box([t + 0.003, h * 0.022, 0.006], { at: [0, h * y, d / 2 - 0.001], surface: 'gold', bevel: 0 })
    b.box([t - cover * 2, h - 0.01, d - 0.012], {
      at: [0, 0.005, -0.003],
      from: 'base',
      surface: 'paper',
      bevel: 0,
      wear: 0,
      tint: '#ece2c8',
    })
  })
}

defineProp({
  name: 'shelf',
  about: 'A bookcase, a pantry of jars, or empty boards.',
  tags: ['furniture', 'home', 'storage'],
  variants: ['books', 'pantry', 'empty'],
  build(b, { variant }) {
    const [w, h, d] = [1.12, 1.85, 0.32]
    b.use({ surface: 'wood', bevel: 0.006 })
    for (const s of [-1, 1]) b.piece('wood', () => b.box([0.036, h, d], { at: [s * (w / 2 - 0.018), 0, 0], from: 'base' }))
    boards(b, { width: w - 0.06, height: h - 0.08, count: 6, thick: 0.014, at: [0, 0.06, -d / 2 + 0.012] })
    const shelves = 5
    for (let i = 0; i < shelves; i++) {
      const y = 0.09 + (i * (h - 0.13)) / (shelves - 1)
      b.piece('wood', () => b.box([w - 0.06, 0.028, d - 0.02], { at: [0, y, 0.006] }))
    }
    b.piece('wood', () => b.box([w + 0.07, 0.05, d + 0.05], { at: [0, h + 0.02, 0], bevel: 0.014 }))
    b.box([w - 0.06, 0.075, 0.02], { at: [0, 0.038, d / 2 - 0.03] })
    if (variant === 'empty') return
    const gap = (h - 0.13) / (shelves - 1) - 0.03
    for (let i = 0; i < shelves - 1; i++) {
      const y = 0.09 + (i * (h - 0.13)) / (shelves - 1) + 0.0145
      b.group({ at: [-w / 2 + 0.05, y, 0.02] }, () => {
        if (variant === 'books' && b.rng.chance(0.85)) {
          const used = bookRow(b, (w - 0.1) * b.rng.range(0.55, 1), gap * 0.9, d - 0.07)
          if (used < w * 0.7) {
            // A flat stack with something on top fills the space left over.
            let up = 0
            for (let k = 0; k < 3; k++) {
              const t = b.rng.range(0.025, 0.045)
              b.group({ at: [used + 0.15, up + t / 2, 0], turn: [0, b.rng.range(-0.3, 0.3), Math.PI / 2] }, () =>
                book(b, [0, -0.1, 0], [t, 0.2, 0.16], b.rng.pick(dyes)),
              )
              up += t
            }
            if (b.rng.chance(0.6)) apple(b, [used + 0.15, up + 0.033, 0], 0.038, '#a8382c')
          }
        } else {
          let x = 0.07
          while (x < w - 0.16) {
            const k = b.rng.range(0.75, 1.1)
            const r = 0.055 * k
            const tall = Math.min(gap * 0.85, 0.17 * b.rng.range(0.7, 1.3))
            b.group({ at: [x, 0, b.rng.range(-0.03, 0.03)] }, () => {
              const glass = b.rng.chance(0.45)
              vessel(
                b,
                [
                  [r * 0.8, 0],
                  [r, tall * 0.08],
                  [r, tall * 0.62],
                  [r * 0.62, tall * 0.8],
                  [r * 0.66, tall],
                ],
                {
                  surface: glass ? 'crystal' : 'adobe',
                  tint: glass ? b.rng.pick(['#4c6b58', '#7a5a34', '#44566e']) : b.rng.pick(['#ffffff', '#d7b9a0', '#9aa3a8']),
                  segments: 14,
                  wear: 0.3,
                  wall: 0.006,
                  deep: 0.2,
                },
              )
              b.cylinder(r * 0.6, tall * 0.1, { at: [0, tall * 0.94, 0], surface: b.rng.chance(0.5) ? 'linen' : 'wood', segments: 12 })
            })
            x += r * 2 + b.rng.range(0.015, 0.06)
          }
        }
      })
    }
  },
})

defineProp({
  name: 'cabinet',
  about: 'A wardrobe or cupboard with paneled doors.',
  tags: ['furniture', 'home', 'storage'],
  variants: ['wardrobe', 'sideboard'],
  build(b, { variant, color }) {
    const [w, h, d] = variant === 'wardrobe' ? [1.15, 1.95, 0.55] : [1.45, 0.92, 0.46]
    b.use({ surface: 'wood-dark', bevel: 0.008, ...(color ? { tint: color } : {}) })
    for (const s of [-1, 1]) b.piece('wood', () => b.box([0.035, h - 0.12, d], { at: [s * (w / 2 - 0.018), 0.09, 0], from: 'base' }))
    b.piece('wood', () => b.box([w - 0.06, h - 0.14, 0.018], { at: [0, 0.1, -d / 2 + 0.012], from: 'base' }))
    b.piece('wood', () => b.box([w + 0.02, 0.09, d + 0.02], { at: [0, 0.055, 0] }))
    for (const [k, y] of [
      [0.03, 0],
      [0.06, 0.03],
      [0.1, 0.055],
    ] as V2[])
      b.piece('wood', () => b.box([w + k, 0.028, d + k], { at: [0, h - 0.055 + y, 0], bevel: 0.008 }))
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.ball(0.045, { at: [x * (w / 2 - 0.06), 0.028, z * (d / 2 - 0.06)], squash: 0.8 })
    const doors = 2
    for (let i = 0; i < doors; i++) {
      const dw = (w - 0.09) / doors
      const dh = h - 0.22
      b.group({ at: [(i - (doors - 1) / 2) * dw, 0.115, d / 2 - 0.008] }, () => {
        b.piece('wood', () => {
          for (const s of [-1, 1]) b.box([0.075, dh, 0.026], { at: [s * (dw / 2 - 0.041), 0, 0], from: 'base' })
          const rails = variant === 'wardrobe' ? [0.04, dh * 0.42, dh - 0.04] : [0.04, dh - 0.04]
          for (const y of rails) b.box([dw - 0.14, 0.08, 0.026], { at: [0, y, 0] })
          for (let k = 0; k < rails.length - 1; k++) {
            const [y0, y1] = [rails[k] + 0.04, rails[k + 1] - 0.04]
            b.box([dw - 0.15, y1 - y0, 0.012], { at: [0, (y0 + y1) / 2, -0.004] })
            // The raised center of each panel.
            b.box([dw - 0.25, y1 - y0 - 0.1, 0.02], { at: [0, (y0 + y1) / 2, 0.002], bevel: 0.012 })
          }
        })
        const s = i === 0 ? 1 : -1
        b.ball(0.017, { at: [s * (dw / 2 - 0.04), dh * 0.52, 0.03], surface: 'bronze' })
        for (const y of [0.14, 0.86])
          b.box([0.012, 0.09, 0.03], { at: [-s * (dw / 2 - 0.003), dh * y, 0.004], surface: 'iron', bevel: 0.003 })
      })
    }
    b.anchor('interact', [0, 0, d / 2 + 0.5], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'rug',
  about: 'A woven rug with banded borders and a fringe. Set `length`.',
  tags: ['furniture', 'cloth', 'home'],
  collide: 'none',
  build(b, { color, length }) {
    const l = length ?? 2.1
    const w = l * 0.62
    const main = color ?? b.rng.pick(dyes)
    const second = b.rng.pick(dyes.filter((c) => c !== main))
    const cream = '#e5d9be'
    b.use({ surface: 'wool', bevel: 0.003, wear: 0.2 })
    const wave = b.rng.range(0, 6)
    b.bend(
      (p) => [p[0], p[1] + 0.006 * (1 + Math.sin(p[0] * 4 + wave) * Math.sin(p[2] * 5)), p[2]],
      () => {
        // One surface, cut along the edges of its bands. Stacked layers would poke through each other in the folds.
        const top = 0.012
        const bands: [inset: number, tint: string][] = [
          [0, main],
          [0.16, cream],
          [0.24, second],
          [0.5, main],
        ]
        const lines = (size: number) => {
          const edges = bands.map(([k]) => (size - k) / 2)
          const all = [...edges.map((e) => -e), ...edges.reverse()]
          if (b.level > 0) return all
          return all.flatMap((from, n) => {
            const gap = (all[n + 1] ?? from) - from
            const steps = Math.max(1, Math.ceil(gap / 0.16))
            return Array.from({ length: steps }, (_, k) => from + (gap * k) / steps)
          })
        }
        const [xs, zs] = [lines(l), lines(w)]
        const between = (list: number[], from: number, to: number) => list.filter((v) => v > from - 1e-6 && v < to + 1e-6)
        const patch = (x0: number, x1: number, z0: number, z1: number, tint: string) =>
          b.grid(
            between(xs, x0, x1).map((x) => between(zs, z0, z1).map((z): V3 => [x, top, z])),
            { tint },
          )
        bands.forEach(([k, tint], n) => {
          const [x, z] = [(l - k) / 2, (w - k) / 2]
          const inner = bands[n + 1]
          if (!inner) {
            patch(-x, x, -z, z, tint)
            return
          }
          const [u, v] = [(l - inner[0]) / 2, (w - inner[0]) / 2]
          patch(-x, -u, -z, z, tint)
          patch(u, x, -z, z, tint)
          patch(-u, u, -z, -v, tint)
          patch(-u, u, v, z, tint)
        })
        const hem = (row: (y: number) => V3[]) => b.grid([row(-0.008), row(top)], { tint: main })
        hem((y) => xs.map((x) => [x, y, w / 2]))
        hem((y) => [...xs].reverse().map((x) => [x, y, -w / 2]))
        hem((y) => zs.map((z) => [-l / 2, y, z]))
        hem((y) => [...zs].reverse().map((z) => [l / 2, y, z]))
        const beads = Math.round((l - 0.4) / 0.2)
        for (const s of [-1, 1])
          for (let i = 0; i < beads; i++)
            b.extrude(ngon(0.052, 4), 0.006, {
              at: [(i / (beads - 1) - 0.5) * (l - 0.4), 0.0145, s * (w / 2 - 0.185)],
              turn: [-Math.PI / 2, 0, 0],
              tint: cream,
              bevel: 0,
            })
        const stars = Math.max(2, Math.round((l - 0.7) / 0.42))
        for (let i = 0; i < stars; i++) {
          const x = (i / (stars - 1) - 0.5) * (l - 0.95)
          b.extrude(ngon(0.17, 4), 0.006, { at: [x, 0.0165, 0], turn: [-Math.PI / 2, 0, 0], tint: cream, bevel: 0 })
          b.extrude(ngon(0.12, 4), 0.006, { at: [x, 0.018, 0], turn: [-Math.PI / 2, 0, 0], tint: second, bevel: 0 })
          b.extrude(ngon(0.055, 4), 0.006, { at: [x, 0.0195, 0], turn: [-Math.PI / 2, 0, 0], tint: cream, bevel: 0 })
        }
        const n = Math.round(w / 0.035)
        for (const s of [-1, 1])
          for (let i = 0; i < n; i++)
            b.tube(
              [
                [s * l * 0.5, 0.008, ((i + 0.5) / n - 0.5) * w],
                [s * (l * 0.5 + 0.075), 0.005, ((i + 0.5) / n - 0.5) * w + b.rng.range(-0.012, 0.012)],
              ],
              (t) => 0.004 + t * 0.003,
              { sides: 5, surface: 'linen', tint: cream },
            )
      },
    )
  },
})

defineProp({
  name: 'lectern',
  about: 'A sloped stand with an open book.',
  tags: ['furniture', 'magic', 'interact'],
  build(b) {
    b.use({ surface: 'wood-dark', bevel: 0.008 })
    b.piece('wood', () =>
      b.lathe(
        [
          [0.22, 0],
          [0.22, 0.035],
          [0.16, 0.06],
          [0.075, 0.1],
          [0.05, 0.2],
          [0.045, 0.5],
          [0.07, 0.62],
          [0.045, 0.68],
          [0.05, 0.92],
          [0.09, 1.0],
        ],
        { segments: 8, crease: 30 },
      ),
    )
    b.group({ at: [0, 1.03, 0], turn: [0.5, 0, 0] }, () => {
      b.piece('wood', () => b.box([0.62, 0.03, 0.46], {}))
      b.piece('wood', () => b.box([0.62, 0.05, 0.026], { at: [0, 0.02, 0.24] }))
      for (const s of [-1, 1]) b.box([0.026, 0.045, 0.46], { at: [s * 0.31, 0.005, 0] })
      openBook(b, [0, 0.017, 0.01], 0.48, 0.34)
    })
    b.anchor('interact', [0, 0, 0.6], { dir: [0, 0, -1] })
  },
})

/** Pages spread flat, with lines of writing. */
export function openBook(b: Builder, at: V3, w: number, h: number) {
  // Pages rise steeply from the fold, then thin out toward the edge.
  const page = (t: number) => 0.008 + 0.02 * (1 - t * 0.55) * Math.min(1, (t + 0.02) * 7) ** 0.5
  b.group({ at }, () => {
    b.box([w + 0.02, 0.008, h + 0.02], { at: [0, 0.004, 0], surface: 'leather', tint: b.rng.pick(dyes), bevel: 0.003 })
    for (const s of [-1, 1]) {
      const n = b.level === 0 ? 7 : 3
      const curve = Array.from({ length: n + 1 }, (_, i): V2 => {
        const t = i / n
        return [(t * w) / 2, page(t)]
      })
      const block: V2[] =
        s > 0 ? [[0, 0.006], [w / 2, 0.006], ...[...curve].reverse()] : [...curve.map(([x, y]): V2 => [-x, y]), [-w / 2, 0.006], [0, 0.006]]
      b.extrude(block, h, { surface: 'paper', bevel: 0.0015, crease: 40 })
      for (let k = 0; k < 8; k++) {
        const x = (0.2 * w + 0.03 - (k % 3 === 2 ? 0.03 : 0)) * s
        b.rng.float()
        b.box([w * (k % 3 === 2 ? 0.2 : 0.3), 0.0012, 0.0035], {
          at: [x, page(Math.abs(x) / (w / 2)) + 0.0006, (k / 7 - 0.5) * h * 0.78],
          turn: [0, 0, (-s * 0.011) / (w / 2)],
          surface: 'leather',
          tint: '#2a211c',
          bevel: 0,
          wear: 0,
        })
      }
    }
    b.box([0.012, 0.002, h * 1.12], { at: [0.004, 0.024, 0.03], surface: 'silk', tint: '#a02c2c', bevel: 0 })
  })
}
