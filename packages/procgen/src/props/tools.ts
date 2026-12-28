import type { Builder } from '../geo/builder.ts'
import { ngon, rect, spline, type V2, type V3 } from '../geo/shapes.ts'
import { defineProp } from './define.ts'
import { binding, boards } from './parts.ts'

defineProp({
  name: 'anvil',
  about: 'An anvil on a stump, with a hammer resting on it.',
  tags: ['tool', 'metal', 'work'],
  build(b) {
    b.piece(
      'wood',
      () => {
        b.lathe(
          [
            [0.31, 0],
            [0.285, 0.12],
            [0.27, 0.46],
          ],
          {
            surface: 'bark-oak',
            ends: 'end-grain',
            segments: 18,
            bump: (a) => Math.sin(a * 5) * 0.012 + Math.sin(a * 9 + 1) * 0.006,
            bevel: 0.01,
          },
        )
        for (const y of [0.09, 0.36])
          b.lathe(
            [
              [0.287, y],
              [0.294, y],
              [0.291, y + 0.04],
              [0.284, y + 0.04],
            ],
            { surface: 'iron', caps: false, segments: 22, bump: (a) => Math.sin(a * 5) * 0.012 + Math.sin(a * 9 + 1) * 0.006 },
          )
      },
      { anchored: true },
    )
    b.use({ surface: 'iron', bevel: 0.006, wear: 1 })
    b.piece('metal', () => {
      b.group({ at: [0, 0.46, 0] }, () => {
        b.box([0.34, 0.045, 0.24], { from: 'base', top: [0.92, 0.86] })
        b.box([0.24, 0.05, 0.17], { at: [0, 0.043, 0], from: 'base', top: [0.62, 0.6] })
        b.box([0.15, 0.07, 0.1], { at: [0, 0.09, 0], from: 'base', top: [1.5, 1.25] })
        b.box([0.32, 0.075, 0.13], { at: [-0.02, 0.155, 0], from: 'base', surface: 'steel', bevel: 0.004 })
        // The horn, and the step before it.
        b.box([0.05, 0.055, 0.12], { at: [0.162, 0.155, 0], from: 'base' })
        b.tube(
          spline(
            [
              [0.18, 0.183, 0],
              [0.26, 0.19, 0],
              [0.33, 0.205, 0],
              [0.385, 0.222, 0],
            ],
            9,
          ),
          (t) => 0.056 * (1 - t) ** 0.62 + 0.004,
          { sides: 14, crease: 70, surface: 'steel' },
        )
        b.box([0.02, 0.004, 0.02], { at: [-0.13, 0.23, 0], surface: 'leather', tint: '#15130f', bevel: 0 })
      })
    })
    b.piece('metal', () => b.group({ at: [-0.03, 0.712, 0.02], turn: [0, 0.5, 0] }, () => hammer(b)))
    b.anchor('interact', [0, 0, 0.8], { dir: [0, 0, -1] })
    b.anchor('item', [0, 0.7, 0])
  },
})

/** A smith's hammer lying on its side, handle along +Z. */
function hammer(b: Builder) {
  b.box([0.115, 0.042, 0.042], { surface: 'steel', bevel: 0.006 })
  b.box([0.03, 0.047, 0.047], { at: [-0.052, 0, 0], surface: 'steel', bevel: 0.006 })
  b.tube(
    [
      [0, 0, -0.03],
      [0, -0.003, 0.1],
      [0, -0.012, 0.29],
    ],
    (t) => 0.0125 + 0.004 * Math.sin(t * 3),
    { surface: 'wood', sides: 9 },
  )
}

defineProp({
  name: 'chopping-block',
  about: 'A stump with an axe sunk into it and split wood around.',
  tags: ['tool', 'camp', 'farm', 'wood'],
  build(b) {
    b.piece(
      'wood',
      () =>
        b.lathe(
          [
            [0.36, 0],
            [0.31, 0.1],
            [0.29, 0.44],
          ],
          {
            surface: 'bark-oak',
            ends: 'end-grain',
            segments: 20,
            bump: (a, y) => Math.sin(a * 4 + 1) * 0.016 + Math.sin(a * 9) * 0.008 + (y < 0.05 ? Math.max(0, Math.sin(a * 4)) * 0.04 : 0),
            bevel: 0.012,
          },
        ),
      { anchored: true },
    )
    b.piece('wood', () => b.group({ at: [0.02, 0.475, 0.03], turn: [0.0, 0.7, 0] }, () => axe(b, 0.68, [0, 0, 0.62])))
    for (let i = 0; i < 6; i++) {
      const a = i * 1.15 + 0.6
      const r = b.rng.range(0.48, 0.72)
      const l = b.rng.range(0.32, 0.4)
      const k = b.rng.range(0.06, 0.085)
      const back = Array.from(
        { length: 5 },
        (_, q): V2 => [Math.cos(-0.7 + q * 0.35) * k * 1.5 - k * 0.7, Math.sin(-0.7 + q * 0.35) * k * 1.5],
      )
      const turn: V3 = [0, b.rng.range(0, 3), b.rng.pick([0.6, 2.3, -1.4])]
      b.piece('wood', () =>
        b.extrude([[-k * 0.8, 0], ...back], l, {
          at: [Math.cos(a) * r, k * 0.75, Math.sin(a) * r],
          turn,
          surface: 'wood',
          faces: 'end-grain',
        }),
      )
    }
    b.anchor('interact', [0, 0, 0.9], { dir: [0, 0, -1] })
  },
})

/** A felling axe with its edge at the origin, biting down. The handle leaves toward `lean`. */
function axe(b: Builder, long: number, lean: V3) {
  b.group({ turn: [Math.PI / 2 - 0.55, 0, 0] }, () => {
    void lean
    b.extrude(
      [
        [-0.02, -0.06],
        [0.055, -0.045],
        [0.12, -0.085],
        [0.135, 0],
        [0.12, 0.085],
        [0.055, 0.03],
        [-0.02, 0.035],
      ].map(([x, y]): V2 => [x - 0.12, y]),
      0.03,
      { turn: [0, 0, -Math.PI / 2], scale: [1, 1, 1], surface: 'iron', bevel: 0.008 },
    )
    b.sweep(
      spline(
        [
          [0, 0.12, -0.05],
          [0, 0.115, 0.1],
          [0, 0.125, long * 0.6],
          [0, 0.1, long],
        ],
        10,
      ),
      ngon(1, 10),
      { size: (t) => [0.0135, 0.021 + (t > 0.9 ? (t - 0.9) * 0.08 : 0)], up: [0, 1, 0], surface: 'wood', crease: 70 },
    )
  })
}

defineProp({
  name: 'grindstone',
  about: 'A sharpening wheel in a wooden frame, with a pedal and a water drip.',
  tags: ['tool', 'work', 'stone'],
  build(b) {
    b.use({ surface: 'wood', bevel: 0.008 })
    for (const x of [-0.17, 0.17]) {
      b.piece('wood', () => b.beam([x * 1.5, 0, 0.5], [x, 0.78, 0.1], 0.07, 0.07), { anchored: true })
      b.piece('wood', () => b.beam([x * 1.5, 0, -0.5], [x, 0.78, -0.1], 0.07, 0.07), { anchored: true })
      b.piece('wood', () => b.box([0.075, 0.08, 1.0], { at: [x, 0.76, 0] }))
    }
    for (const z of [-0.42, 0.42]) b.piece('wood', () => b.box([0.38, 0.07, 0.07], { at: [0, 0.76, z] }))
    b.piece('stone', () =>
      b.group({ at: [0, 0.82, 0], turn: [0, 0, Math.PI / 2] }, () => {
        b.lathe(
          [
            [0.09, -0.055],
            [0.33, -0.05],
            [0.345, -0.03],
            [0.345, 0.03],
            [0.33, 0.05],
            [0.09, 0.055],
          ],
          { surface: 'sandstone', segments: 32, bevel: 0.004 },
        )
      }),
    )
    b.piece('metal', () => {
      b.tube(
        [
          [-0.24, 0.82, 0],
          [0.24, 0.82, 0],
          [0.3, 0.82, 0],
          [0.3, 0.68, 0.04],
          [0.38, 0.68, 0.04],
        ],
        0.014,
        { surface: 'iron', sides: 7 },
      )
      b.beam([0.36, 0.68, 0.04], [0.3, 0.12, 0.2], 0.018, 0.018, { surface: 'iron' })
    })
    b.piece('wood', () => b.box([0.26, 0.026, 0.62], { at: [0.2, 0.1, 0.16], turn: [0.09, 0, 0] }))
    // A can drips on the wheel.
    b.piece('metal', () => {
      b.beam([-0.17, 0.78, -0.3], [-0.06, 1.42, -0.1], 0.028, 0.028)
      b.lathe(
        [
          [0.05, 0],
          [0.055, 0.12],
        ],
        { at: [0, 1.33, -0.04], surface: 'bronze', segments: 14 },
      )
      b.lathe(
        [
          [0.006, -0.05],
          [0.05, 0.002],
        ],
        { at: [0, 1.33, -0.04], surface: 'bronze', segments: 14, caps: false },
      )
    })
    b.anchor('interact', [0, 0, 0.9], { dir: [0, 0, -1] })
    b.anchor('item', [0, 1.17, 0], { name: 'sparks' })
  },
})

/** A long tool leaning back as if against a wall. The handle runs up from the origin. */
function longTool(
  name: string,
  about: string,
  long: number,
  head: (b: Builder, y: number) => void,
  o: { tags?: string[]; bow?: number; down?: boolean } = {},
) {
  defineProp({
    name,
    about,
    tags: ['tool', 'farm', 'item', ...(o.tags ?? [])],
    variants: ['leaning', 'flat'],
    collide: 'box',
    build(b, { variant }) {
      const flat = variant === 'flat'
      b.group(flat ? { at: [-long / 2, 0.03, 0], turn: [0, 0, -Math.PI / 2] } : { at: [0, 0, 0], turn: [-0.16, 0, 0.03] }, () => {
        const top = o.down ? 0.3 : 0
        const bow = o.bow ?? 0.008
        b.sweep(
          spline(
            [
              [0, top, 0],
              [bow, long * 0.35, bow],
              [-bow, long * 0.7, 0],
              [0, long, 0],
            ],
            9,
          ),
          ngon(1, 9),
          { size: (t) => 0.0155 + 0.0025 * Math.sin(t * 3.1), surface: 'wood', crease: 70, ends: 'end-grain' },
        )
        b.use({ surface: 'iron', bevel: 0.003 })
        head(b, long)
      })
    },
  })
}

longTool(
  'shovel',
  'A round-nosed shovel with a grip.',
  1.25,
  (b) => {
    const n = 9
    const blade = Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1)
      const w = 0.115 * (t < 0.12 ? 0.86 + t * 1.2 : Math.cos(Math.max(0, t - 0.45) * 2.75) ** 0.7)
      return Array.from({ length: 7 }, (_, j): V3 => {
        const u = (j / 6) * 2 - 1
        return [u * w, 0.32 - t * 0.31, 0.026 * (1 - u * u) * (1 - t * 0.6) - 0.012 + Math.sin(t * 3) * 0.012]
      })
    })
    b.grid(blade.map((r) => [...r]).reverse(), { twoSided: true, crease: 180, surface: 'steel' })
    b.tube(
      [
        [0, 0.27, 0.008],
        [0, 0.42, 0.0],
      ],
      (t) => 0.021 - t * 0.001,
      { sides: 10 },
    )
    b.box([0.15, 0.032, 0.034], { at: [0, 1.26, 0], surface: 'wood', bevel: 0.011 })
  },
  { down: true },
)

longTool('pitchfork', 'A three-tined fork.', 1.55, (b, y) => {
  b.tube(
    [
      [0, y - 0.09, 0],
      [0, y + 0.03, 0],
    ],
    0.02,
    { sides: 9 },
  )
  b.tube(
    spline(
      [
        [-0.09, y + 0.12, 0],
        [-0.075, y + 0.045, 0],
        [0, y + 0.025, 0],
        [0.075, y + 0.045, 0],
        [0.09, y + 0.12, 0],
      ],
      12,
    ),
    0.0085,
    { sides: 7 },
  )
  for (const x of [-0.09, 0, 0.09])
    b.tube(
      spline(
        [
          [x, y + (x ? 0.11 : 0.02), 0],
          [x, y + 0.24, 0.028],
          [x * 0.97, y + 0.38, 0.018],
        ],
        9,
      ),
      (t) => 0.0085 * (1 - t * 0.82),
      { sides: 7 },
    )
})

longTool('rake', 'A wooden hay rake.', 1.6, (b, y) => {
  b.use({ surface: 'wood', bevel: 0.005 })
  b.box([0.62, 0.042, 0.036], { at: [0, y, 0] })
  for (let i = 0; i < 10; i++)
    b.tube(
      [
        [(i / 9 - 0.5) * 0.56, y, -0.01],
        [(i / 9 - 0.5) * 0.56, y - 0.01, 0.1],
      ],
      (t) => 0.008 - t * 0.004,
      { sides: 6 },
    )
  for (const s of [-1, 1]) b.beam([0, y - 0.34, 0], [s * 0.2, y - 0.01, 0], 0.013, 0.013)
})

longTool(
  'broom',
  'A besom: twigs tied to a stick.',
  1.45,
  (b) => {
    for (let i = 0; i < 40; i++) {
      const a = i * 2.4
      const r = Math.sqrt(i / 40)
      b.tube(
        [
          [Math.cos(a) * r * 0.028, 0.5, Math.sin(a) * r * 0.028],
          [Math.cos(a) * r * 0.05, 0.3, Math.sin(a) * r * 0.05],
          [Math.cos(a) * r * 0.105 + b.rng.range(-0.012, 0.012), b.rng.range(0, 0.05), Math.sin(a) * r * 0.095],
        ],
        (t) => 0.0052 - t * 0.0028,
        { surface: 'straw', tint: b.rng.pick(['#a58a5a', '#8a6f48', '#b99c68']), sides: 4 },
      )
    }
    for (const y of [0.34, 0.44]) binding(b, 0.044, y, y + 0.03, 0.005)
  },
  { down: true, tags: ['home'] },
)

longTool(
  'pickaxe',
  'A miner’s pick.',
  0.95,
  (b, y) => {
    b.sweep(
      spline(
        [
          [-0.29, y - 0.09, 0],
          [-0.15, y - 0.015, 0],
          [0, y + 0.004, 0],
          [0.15, y - 0.015, 0],
          [0.27, y - 0.075, 0],
        ],
        15,
      ),
      rect(0.034, 0.036),
      { up: [0, 1, 0], size: (t) => [t < 0.5 ? 0.15 + t * 1.7 : 1, t < 0.5 ? 0.2 + t * 1.6 : 1 - (t - 0.5) * 1.6] },
    )
    b.box([0.065, 0.075, 0.056], { at: [0, y - 0.005, 0] })
    b.box([0.022, 0.012, 0.03], { at: [0, y + 0.036, 0], surface: 'wood' })
  },
  { tags: ['work'] },
)

longTool('hoe', 'A field hoe.', 1.45, (b, y) => {
  b.tube(
    spline(
      [
        [0, y - 0.07, 0],
        [0, y + 0.02, 0],
        [0, y + 0.05, 0.03],
        [0, y + 0.02, 0.09],
      ],
      8,
    ),
    (t) => 0.019 - t * 0.009,
    { sides: 8 },
  )
  b.extrude(
    [
      [-0.07, 0],
      [0.07, 0],
      [0.085, 0.13],
      [-0.085, 0.13],
    ],
    0.005,
    { at: [0, y + 0.03, 0.1], turn: [Math.PI - 0.35, 0, 0], surface: 'steel', bevel: 0.0015 },
  )
})

defineProp({
  name: 'tool-rack',
  about: 'A wall board with hanging hand tools.',
  tags: ['tool', 'work', 'home'],
  build(b) {
    boards(b, { width: 1.3, height: 0.62, count: 3, across: true, at: [0, 1.1, 0], thick: 0.022 })
    for (const x of [-0.5, 0.5]) b.piece('wood', () => b.box([0.07, 0.66, 0.02], { at: [x, 1.08, -0.02], from: 'base', surface: 'wood' }))
    const hang = (x: number, body: () => void) =>
      b.piece('metal', () => {
        b.tube(
          [
            [x, 1.6, 0.01],
            [x, 1.6, 0.05],
            [x, 1.615, 0.06],
          ],
          0.004,
          { surface: 'iron', sides: 5 },
        )
        b.group({ at: [x, 1.58, 0.035] }, body)
      })
    const grip = (l: number, r = 0.012) =>
      b.tube(
        [
          [0, 0, 0],
          [0.002, -l * 0.5, 0],
          [0, -l, 0],
        ],
        (t) => r + 0.003 * Math.sin(t * 4),
        { surface: 'wood', sides: 8 },
      )
    b.use({ surface: 'iron', bevel: 0.003 })
    hang(-0.5, () => {
      grip(0.28)
      b.box([0.1, 0.034, 0.034], { surface: 'steel' })
    })
    hang(-0.26, () => {
      // Saw.
      b.extrude(
        [
          [-0.02, -0.08],
          [0.02, -0.08],
          [0.055, -0.44],
          [-0.02, -0.44],
        ],
        0.0022,
        { surface: 'steel', bevel: 0.0006 },
      )
      for (let i = 0; i < 22; i++)
        b.extrude(
          [
            [0, 0],
            [0.007, 0.006],
            [0, 0.012],
          ],
          0.0018,
          { at: [0.021 + i * 0.0016, -0.1 - i * 0.0155, 0], turn: [0, 0, 0.1], surface: 'steel', bevel: 0 },
        )
      b.extrude(
        [
          [-0.032, -0.1],
          [0.032, -0.1],
          [0.036, -0.02],
          [0.016, 0.02],
          [-0.028, 0.014],
        ],
        0.018,
        {
          surface: 'wood',
          bevel: 0.005,
          holes: [
            [
              [-0.014, -0.066],
              [0.014, -0.066],
              [0.016, -0.026],
              [-0.01, -0.02],
            ],
          ],
        },
      )
    })
    hang(0, () => {
      // Tongs.
      for (const s of [-1, 1])
        b.tube(
          spline(
            [
              [s * 0.02, 0, 0],
              [s * 0.024, -0.14, 0],
              [0, -0.28, s * 0.005],
              [-s * 0.024, -0.34, 0],
              [-s * 0.004, -0.4, 0],
            ],
            12,
          ),
          0.0055,
          { sides: 6 },
        )
      b.stud([0, -0.28, 0.006], [0, 0, 1], 0.01)
    })
    hang(0.22, () => {
      grip(0.17, 0.013)
      b.box([0.026, 0.15, 0.006], { at: [0, -0.245, 0], surface: 'steel', bevel: 0.0015 })
      b.cylinder(0.015, 0.012, { at: [0, -0.175, 0], surface: 'bronze' })
    })
    hang(0.44, () => {
      grip(0.33)
      b.extrude(
        [
          [-0.018, -0.03],
          [0.03, -0.03],
          [0.075, -0.06],
          [0.082, 0.0],
          [0.075, 0.045],
          [0.03, 0.022],
          [-0.018, 0.022],
        ],
        0.022,
        { surface: 'steel', bevel: 0.006 },
      )
    })
    b.anchor('interact', [0, 0, 0.7], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'ladle',
  about: 'A long wooden spoon for a big pot.',
  tags: ['tool', 'home', 'item'],
  variants: ['upright', 'flat'],
  collide: 'box',
  build(b, { variant }) {
    b.group(variant === 'flat' ? { at: [-0.35, 0.03, 0], turn: [0, 0, -Math.PI / 2] } : {}, () => {
      b.use({ surface: 'wood', bevel: 0.002 })
      b.lathe(
        [
          [0.004, 0],
          [0.034, 0.006],
          [0.05, 0.024],
          [0.055, 0.046],
          [0.048, 0.047],
          [0.04, 0.026],
          [0.004, 0.013],
        ],
        { at: [0, 0.055, -0.022], turn: [Math.PI / 2, 0, 0], segments: 14, caps: false },
      )
      b.sweep(
        spline(
          [
            [0, 0.098, 0.012],
            [0, 0.2, 0.002],
            [0.004, 0.45, 0.003],
            [0, 0.7, 0],
          ],
          9,
        ),
        ngon(1, 8),
        { size: (t) => 0.0115 + 0.002 * t, crease: 70, ends: 'end-grain' },
      )
    })
  },
})
