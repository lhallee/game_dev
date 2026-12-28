import type { Builder } from '../geo/builder.ts'
import { rect, spline, spline2, type V2, type V3 } from '../geo/shapes.ts'
import { defineProp } from './define.ts'
import { binding, embers, fire } from './parts.ts'

const WARM = '#ffb45e'

/** A square lantern hanging from `at`, 32 cm tall. */
export function lantern(b: Builder, at: V3, o: { scale?: number; color?: string; power?: number } = {}) {
  b.group({ at, scale: o.scale ?? 1 }, () => {
    const [w, h] = [0.15, 0.2]
    const y = -0.32
    b.use({ surface: 'iron', bevel: 0.0025 })
    b.box([w + 0.03, 0.018, w + 0.03], { at: [0, y, 0] })
    b.box([w + 0.005, 0.014, w + 0.005], { at: [0, y + 0.016, 0] })
    // Without its frame, a lantern in the distance is only a bright box.
    for (const x of [-1, 1])
      for (const z of [-1, 1]) b.box([0.013, h, 0.013], { at: [(x * w) / 2, y + 0.02, (z * w) / 2], from: 'base', keep: true })
    b.box([w + 0.034, 0.014, w + 0.034], { at: [0, y + h + 0.026, 0] })
    b.box([w + 0.03, 0.075, w + 0.03], { at: [0, y + h + 0.033, 0], from: 'base', top: [0.3, 0.3] })
    b.cylinder(0.02, 0.026, { at: [0, y + h + 0.105, 0], segments: 10 })
    b.ring(0.022, 0.0045, { at: [0, y + h + 0.148, 0], turn: [Math.PI / 2, 0, 0], segments: 12, sides: 6 })
    for (let i = 0; i < 4; i++)
      b.group({ turn: (i * Math.PI) / 2 }, () => {
        b.box([w - 0.008, h, 0.003], {
          at: [0, y + 0.02 + h / 2, w / 2 - 0.004],
          surface: 'paper',
          tint: o.color ?? WARM,
          lamp: 0.55,
          bevel: 0,
          wear: 0,
        })
        b.box([0.006, h, 0.006], { at: [0, y + 0.02 + h / 2, w / 2], keep: b.level < 2 })
        b.box([w, 0.006, 0.006], { at: [0, y + 0.02 + h * 0.5, w / 2], keep: b.level < 2 })
      })
    b.cylinder(0.026, 0.09, { at: [0, y + 0.02, 0], surface: 'paper', tint: '#fff0c8', lamp: 1, segments: 9 })
    b.anchor('light', [0, y + 0.12, 0], { color: o.color ?? WARM, power: o.power ?? 1.1 })
  })
}

defineProp({
  name: 'lantern',
  about: 'A framed lantern. `standing` sits on a surface, `hanging` has its hook at the origin.',
  tags: ['light', 'metal', 'small'],
  variants: ['standing', 'hanging'],
  build(b, { variant, color }) {
    lantern(b, [0, variant === 'standing' ? 0.329 : 0, 0], { color })
  },
})

defineProp({
  name: 'lamp-post',
  about: 'A post with a lantern on a bracket. `iron` is a street lamp with the light on top.',
  tags: ['light', 'street'],
  variants: ['wood', 'iron'],
  collide: 'cylinder',
  build(b, { variant, color }) {
    if (variant === 'wood') {
      b.use({ surface: 'wood', bevel: 0.012 })
      b.piece(
        'wood',
        () => {
          b.box([0.13, 2.65, 0.13], { at: [0, -0.1, 0], from: 'base', top: [0.86, 0.86] })
          b.box([0.14, 0.08, 0.14], { at: [0, 2.55, 0], from: 'base', top: [0.2, 0.2] })
        },
        { anchored: true },
      )
      for (let i = 0; i < 4; i++)
        b.group({ turn: (i * Math.PI) / 2 }, () => b.piece('wood', () => b.beam([0, 0.42, 0.06], [0, 0, 0.34], 0.07, 0.06)))
      b.piece('wood', () => b.box([0.075, 0.085, 0.7], { at: [0, 2.32, 0.27] }))
      b.piece('wood', () =>
        b.sweep(
          spline(
            [
              [0, 1.86, 0.05],
              [0, 2.1, 0.12],
              [0, 2.27, 0.42],
            ],
            6,
          ),
          rect(0.055, 0.06),
          { up: [1, 0, 0] },
        ),
      )
      b.chain(
        [
          [0, 2.28, 0.54],
          [0, 2.17, 0.54],
        ],
        0.005,
      )
      b.piece('metal', () => lantern(b, [0, 2.17, 0.54], { scale: 1.15, color, power: 2 }))
      return
    }
    b.use({ surface: 'iron', bevel: 0.004 })
    b.piece('metal', () => {
      b.lathe(
        [
          [0.17, 0],
          [0.17, 0.05],
          [0.13, 0.08],
          [0.12, 0.3],
          [0.09, 0.36],
          [0.055, 0.42],
          [0.045, 1.2],
          [0.06, 1.24],
          [0.045, 1.28],
          [0.034, 2.55],
          [0.055, 2.6],
          [0.03, 2.66],
          [0.05, 2.78],
          [0.075, 2.84],
        ],
        { segments: 12, crease: 35 },
      )
      b.tube(
        [
          [-0.24, 2.5, 0],
          [0.24, 2.5, 0],
        ],
        0.012,
        { sides: 7 },
      )
      for (const s of [-1, 1]) b.ball(0.024, { at: [s * 0.24, 2.5, 0] })
    })
    b.piece('glass', () => {
      const [y, h] = [2.86, 0.36]
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2
        b.beam([Math.cos(a) * 0.09, y, Math.sin(a) * 0.09], [Math.cos(a) * 0.15, y + h, Math.sin(a) * 0.15], 0.013, 0.013)
      }
      b.lathe(
        [
          [0.083, y],
          [0.14, y + h],
        ],
        { segments: 6, surface: 'paper', tint: color ?? '#ffd08a', lamp: 0.75, caps: false, crease: 20, bevel: 0 },
      )
      b.lathe(
        [
          [0.18, y + h - 0.01],
          [0.18, y + h + 0.014],
          [0.06, y + h + 0.13],
          [0.05, y + h + 0.17],
          [0.012, y + h + 0.22],
          [0.02, y + h + 0.245],
          [0, y + h + 0.29],
        ],
        { segments: 6, crease: 25 },
      )
    })
    b.anchor('light', [0, 3.02, 0], { color: color ?? '#ffcf8f', power: 4.5 })
  },
})

defineProp({
  name: 'brazier',
  about: 'An iron basket of coals on legs, or a stone bowl.',
  tags: ['light', 'fire', 'metal'],
  variants: ['iron', 'stone'],
  collide: 'cylinder',
  build(b, { variant }) {
    if (variant === 'stone') {
      b.use({ surface: 'stone', bevel: 0.014 })
      b.piece(
        'stone',
        () =>
          b.lathe(
            [
              [0.3, 0],
              [0.3, 0.08],
              [0.2, 0.13],
              [0.15, 0.24],
              [0.15, 0.62],
              [0.22, 0.7],
            ],
            { segments: 8, crease: 25 },
          ),
        { anchored: true },
      )
      b.piece('stone', () =>
        b.lathe(
          [
            [0.2, 0.69],
            [0.36, 0.8],
            [0.44, 0.96],
            [0.45, 1.02],
            [0.38, 1.02],
            [0.3, 0.92],
            [0, 0.88],
          ],
          { segments: 18, crease: 40, caps: false },
        ),
      )
      embers(b, 0.27, [0, 0.93, 0], 7)
      return
    }
    b.use({ surface: 'iron', bevel: 0.004 })
    const [r, y] = [0.29, 0.86]
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5
      const p = (k: number, h: number): V3 => [Math.cos(a) * k, h, Math.sin(a) * k]
      b.piece('metal', () =>
        b.sweep(
          spline([p(0.36, 0), p(0.27, 0.18), p(0.16, 0.5), p(0.24, 0.8), p(r + 0.02, y + 0.12), p(r + 0.09, y + 0.24)], 12),
          rect(0.034, 0.014),
          { up: p(1, 0) },
        ),
      )
    }
    b.ring(0.165, 0.009, { at: [0, 0.48, 0] })
    b.piece('metal', () => {
      const bars = 12
      for (let i = 0; i < bars; i++) {
        const a = (i / bars) * Math.PI * 2
        const p = (k: number, h: number): V3 => [Math.cos(a) * k, h, Math.sin(a) * k]
        b.sweep([p(0.05, y - 0.12), p(0.18, y - 0.1), p(0.26, y), p(r, y + 0.14)], rect(0.022, 0.007), { up: p(1, -1) })
      }
      for (const [k, h] of [
        [r, y + 0.13],
        [0.262, y],
        [0.185, y - 0.1],
      ] as V2[])
        b.ring(k, 0.008, { at: [0, h, 0] })
      b.lathe(
        [
          [0, y - 0.118],
          [0.172, y - 0.1],
          [0.172, y - 0.09],
          [0, y - 0.105],
        ],
        { caps: false, segments: 14 },
      )
    })
    embers(b, 0.21, [0, y - 0.03, 0], 6)
  },
})

defineProp({
  name: 'torch',
  about: 'A burning brand: held, stuck in the ground, or in a wall bracket (origin at the wall).',
  tags: ['light', 'fire', 'small', 'tool'],
  variants: ['held', 'ground', 'wall'],
  collide: 'none',
  build(b, { variant }) {
    const brand = (l: number) => {
      b.piece('wood', () => {
        b.log(
          [
            [0, 0, 0],
            [0.006, l * 0.5, 0],
            [0, l, 0],
          ],
          (t) => 0.017 + t * 0.007,
          { surface: 'bark-oak' },
        )
        b.lathe(
          spline2(
            [
              [0.025, l - 0.05],
              [0.042, l],
              [0.048, l + 0.07],
              [0.036, l + 0.13],
              [0.01, l + 0.15],
            ],
            8,
          ),
          { surface: 'linen', tint: '#5a4636', segments: 12, bump: (a, y) => Math.sin(a * 5 + y * 90) * 0.004 },
        )
        for (let i = 0; i < 4; i++)
          b.ring(0.044, 0.005, { at: [0, l - 0.005 + i * 0.033, 0], turn: [0.25, i, 0], surface: 'rope', sides: 5, segments: 12 })
      })
      b.ball(0.032, { at: [0, l + 0.12, 0], surface: 'basalt', tint: '#ff7a2a', glow: 0.5 })
      fire(b, [0, l + 0.1, 0], 0.22, 2.2)
    }
    if (variant === 'held') {
      binding(b, 0.02, 0.05, 0.2, 0.004, { surface: 'leather' })
      b.group({ at: [0, -0.12, 0] }, () => brand(0.52))
      b.anchor('grip', [0, 0, 0], { dir: [0, 1, 0] })
    } else if (variant === 'ground') b.group({ at: [0, -0.15, 0], turn: [0.05, 0, 0.04] }, () => brand(1.7))
    else {
      b.use({ surface: 'iron', bevel: 0.003 })
      b.box([0.085, 0.24, 0.014], { at: [0, 0, 0.007] })
      for (const y of [-0.09, 0.09]) b.stud([0, y, 0.014], [0, 0, 1], 0.013)
      b.sweep(
        spline(
          [
            [0, 0, 0.012],
            [0, -0.03, 0.08],
            [0, 0.02, 0.15],
          ],
          6,
        ),
        rect(0.03, 0.012),
        { up: [0, 1, 0] },
      )
      b.ring(0.036, 0.007, { at: [0, 0.03, 0.17], turn: [0.35, 0, 0] })
      b.ring(0.032, 0.006, { at: [0, -0.06, 0.137], turn: [0.35, 0, 0] })
      b.group({ at: [0, -0.2, 0.09], turn: [0.35, 0, 0] }, () => brand(0.46))
    }
  },
})

/** A wax candle standing at `at`. */
export function candle(b: Builder, at: V3, h: number, r = 0.018, lit = true) {
  b.group({ at }, () => {
    b.use({ surface: 'paper', tint: '#f3e4c0', bevel: 0.003, wear: 0 })
    b.lathe(
      spline2(
        [
          [r * 1.2, 0],
          [r * 1.02, h * 0.3],
          [r, h * 0.8],
          [r * 0.93, h],
          [r * 0.5, h - 0.004],
        ],
        8,
      ),
      { segments: 11, bump: (a, y) => 0.0018 * Math.sin(a * 3 + y * 40), lamp: 0.12 },
    )
    for (let i = 0; i < 3; i++) {
      const a = i * 2.2 + h * 20
      const drop = h * (0.35 + 0.2 * i)
      b.tube(
        [
          [Math.cos(a) * r, h - 0.003, Math.sin(a) * r],
          [Math.cos(a) * r * 1.06, h - drop, Math.sin(a) * r * 1.06],
        ],
        (t) => 0.0028 + t * 0.0022,
        { sides: 5 },
      )
    }
    b.tube(
      [
        [0, h - 0.004, 0],
        [0.001, h + 0.01, 0.001],
      ],
      0.0013,
      { surface: 'leather', tint: '#2a211c', sides: 4 },
    )
    if (lit)
      b.lathe(
        spline2(
          [
            [0.001, h + 0.004],
            [0.0065, h + 0.014],
            [0.0045, h + 0.028],
            [0.0005, h + 0.044],
          ],
          7,
        ),
        { segments: 7, surface: 'paper', tint: '#ffca66', glow: 0.7, caps: false },
      )
  })
}

defineProp({
  name: 'candles',
  about: 'A dish of candles, a branched holder, or a single stick.',
  tags: ['light', 'small', 'home', 'magic'],
  variants: ['cluster', 'branched', 'single'],
  collide: 'none',
  build(b, { variant }) {
    if (variant === 'cluster') {
      b.lathe(
        [
          [0.1, 0],
          [0.125, 0.012],
          [0.13, 0.02],
          [0.118, 0.018],
          [0, 0.012],
        ],
        { surface: 'bronze', caps: true, segments: 20 },
      )
      for (const [x, z, h, r] of [
        [0, 0, 0.17, 0.021],
        [0.055, 0.02, 0.11, 0.018],
        [-0.045, 0.035, 0.085, 0.02],
        [-0.02, -0.06, 0.13, 0.017],
        [0.05, -0.045, 0.06, 0.022],
      ] as [number, number, number, number][])
        candle(b, [x, 0.012, z], h * b.rng.range(0.85, 1.15), r)
      b.anchor('light', [0, 0.24, 0], { color: '#ffc06a', power: 0.45 })
      return
    }
    b.use({ surface: 'bronze', bevel: 0.002 })
    const tall = variant === 'single' ? 0.13 : 0.3
    b.lathe(
      spline2(
        [
          [0.075, 0],
          [0.078, 0.008],
          [0.03, 0.026],
          [0.012, 0.05],
          [0.018, tall * 0.5],
          [0.009, tall * 0.6],
          [0.02, tall * 0.92],
          [0.026, tall],
        ],
        16,
      ),
      { segments: 16 },
    )
    if (variant === 'single') candle(b, [0, tall, 0], 0.15)
    else {
      candle(b, [0, tall + 0.02, 0], 0.12, 0.013)
      b.lathe(
        [
          [0.012, tall - 0.01],
          [0.03, tall + 0.008],
          [0.028, tall + 0.02],
        ],
        { segments: 12 },
      )
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4
        const p = (r: number, y: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r]
        b.tube(spline([p(0.008, tall * 0.55), p(0.055, tall * 0.42), p(0.105, tall * 0.55), p(0.115, tall * 0.8)], 9), 0.0055, { sides: 6 })
        b.lathe(
          [
            [0.01, 0],
            [0.027, 0.012],
            [0.025, 0.02],
          ],
          { at: p(0.115, tall * 0.79), segments: 12 },
        )
        candle(b, p(0.115, tall * 0.79 + 0.018), 0.1 * b.rng.range(0.8, 1.1), 0.012)
      }
    }
    b.anchor('light', [0, tall + 0.22, 0], { color: '#ffc06a', power: variant === 'single' ? 0.2 : 0.6 })
  },
})

defineProp({
  name: 'paper-lantern',
  about: 'A ribbed paper lantern hanging from the origin. Round, tall, or square.',
  tags: ['light', 'paper', 'festival'],
  variants: ['round', 'tall', 'square'],
  collide: 'none',
  build(b, { variant, color }) {
    const tint = color ?? b.rng.pick(['#ffb765', '#ff7d52', '#ffd9a0', '#f2a0a0'])
    const [r, h] = variant === 'round' ? [0.2, 0.32] : variant === 'tall' ? [0.13, 0.46] : [0.17, 0.36]
    const top = -0.16
    const ribs = variant === 'square' ? 1 : Math.round(h / 0.032)
    const line: V2[] = []
    for (let i = 0; i <= ribs * 2; i++) {
      const t = i / (ribs * 2)
      const k = variant === 'round' ? Math.sin((0.14 + t * 0.72) * Math.PI) ** 0.75 : 1 - Math.abs(t * 2 - 1) ** 5 * 0.3
      line.push([r * k * (i % 2 ? 0.982 : 1), top - h + t * h])
    }
    b.lathe(line, {
      surface: 'paper',
      tint,
      lamp: 0.42,
      segments: variant === 'square' ? 4 : 24,
      crease: variant === 'square' ? 30 : 180,
      turn: Math.PI / 4,
      caps: false,
      bevel: 0,
      wear: 0,
    })
    b.use({ surface: 'wood-dark', bevel: 0.002 })
    const sides = variant === 'square' ? 4 : 18
    const [r0, r1] = [line[0][0], line[line.length - 1][0]]
    b.lathe(
      [
        [r1 * 1.04, top - 0.004],
        [r1 * 1.04, top + 0.022],
        [r1 * 0.75, top + 0.022],
      ],
      { segments: sides, turn: Math.PI / 4 },
    )
    b.lathe(
      [
        [r0 * 0.75, top - h - 0.02],
        [r0 * 1.04, top - h - 0.02],
        [r0 * 1.04, top - h + 0.004],
      ],
      { segments: sides, turn: Math.PI / 4 },
    )
    if (variant === 'square')
      for (let i = 0; i < 4; i++)
        b.group({ turn: (i * Math.PI) / 2 }, () => {
          b.box([0.012, h, 0.012], { at: [r * 0.71, top - h / 2, r * 0.71] })
          b.box([0.006, h, 0.006], { at: [0, top - h / 2, r * 0.71] })
          for (const t of [0.33, 0.66]) b.box([r * 1.4, 0.006, 0.006], { at: [0, top - h * t, r * 0.71] })
        })
    b.tube(
      [
        [0, top + 0.02, 0],
        [0, 0, 0],
      ],
      0.004,
      { surface: 'rope', sides: 5 },
    )
    // Tassel.
    b.ball(0.014, { at: [0, top - h - 0.035, 0], surface: 'gold' })
    for (let i = 0; i < 9; i++)
      b.tube(
        [
          [Math.cos(i * 2.4) * 0.005, top - h - 0.045, Math.sin(i * 2.4) * 0.005],
          [Math.cos(i * 2.4) * 0.014, top - h - 0.17 + (i % 3) * 0.01, Math.sin(i * 2.4) * 0.014],
        ],
        0.0025,
        { surface: 'silk', tint: '#b33c34', sides: 4 },
      )
    b.anchor('light', [0, top - h / 2, 0], { color: tint, power: 0.8 })
  },
})

defineProp({
  name: 'stone-lantern',
  about: 'A carved garden lantern of stacked stones with a light inside.',
  tags: ['light', 'stone', 'garden', 'sacred'],
  collide: 'cylinder',
  build(b, { color }) {
    b.use({ surface: 'stone', bevel: 0.012, wear: 0.7 })
    const six = { segments: 6, crease: 25 }
    b.piece(
      'stone',
      () =>
        b.lathe(
          [
            [0.32, 0],
            [0.32, 0.09],
            [0.25, 0.15],
            [0.19, 0.18],
          ],
          six,
        ),
      { anchored: true },
    )
    b.piece('stone', () =>
      b.lathe(
        [
          [0.125, 0.17],
          [0.115, 0.4],
          [0.135, 0.45],
          [0.135, 0.5],
          [0.115, 0.55],
          [0.125, 0.78],
        ],
        { segments: 14, crease: 40 },
      ),
    )
    b.piece('stone', () =>
      b.lathe(
        [
          [0.16, 0.77],
          [0.29, 0.87],
          [0.29, 0.94],
        ],
        six,
      ),
    )
    // The light box is open between its corner posts.
    b.piece('stone', () => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2
        b.box([0.05, 0.25, 0.06], { at: [Math.cos(a) * 0.185, 0.93, -Math.sin(a) * 0.185], turn: a, from: 'base' })
      }
      b.lathe(
        [
          [0.15, 0.94],
          [0.15, 1.17],
        ],
        { segments: 6, turn: Math.PI / 6, surface: 'paper', tint: color ?? '#ffc67a', lamp: 0.6, bevel: 0, caps: false, crease: 25 },
      )
    })
    b.piece('stone', () => {
      b.lathe(
        [
          [0.24, 1.17],
          [0.44, 1.2],
          [0.46, 1.25],
          [0.3, 1.34],
          [0.13, 1.43],
          [0.09, 1.45],
        ],
        six,
      )
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2
        b.stone([0.08, 0.1, 0.07], { at: [Math.cos(a) * 0.44, 1.27, -Math.sin(a) * 0.44], turn: a, cuts: 6, rounded: 0.5 })
      }
    })
    b.piece('stone', () =>
      b.lathe(
        spline2(
          [
            [0.075, 1.44],
            [0.1, 1.49],
            [0.07, 1.53],
            [0.095, 1.58],
            [0.07, 1.66],
            [0.005, 1.74],
          ],
          14,
        ),
        { segments: 14 },
      ),
    )
    b.anchor('light', [0, 1.06, 0], { color: color ?? '#ffc67a', power: 1 })
  },
})
