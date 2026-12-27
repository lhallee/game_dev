import type { Builder } from '../geo/builder.ts'
import { rect, spline, type V2, type V3 } from '../geo/shapes.ts'
import { defineProp } from './define.ts'
import { binding, boards, branch } from './parts.ts'

// Sections that repeat along X. Each is `length` meters long and centered on the origin, with a post at the left end only.

defineProp({
  name: 'rail-fence',
  about: 'Split rails between posts. Repeats every `length` meters.',
  tags: ['fence', 'farm', 'wood'],
  variants: ['rails', 'crossed'],
  build(b, { length, variant, wear }) {
    const l = length ?? 2.6
    b.use({ surface: 'wood-weathered', bevel: 0.01, loose: 0.01 })
    if (variant === 'crossed') {
      // Rails resting in the crook of leaning stakes, with no digging or nails.
      for (const s of [-1, 1])
        b.piece('wood', () =>
          branch(b, [-l / 2 + s * 0.05, 0, s * 0.42], [-l / 2 - s * 0.05, 1.35, -s * 0.26], 0.045, { surface: 'bark-oak' }),
        )
      for (let i = 0; i < 4; i++) {
        const y = 0.2 + i * 0.27
        b.piece('wood', () =>
          b.beam(
            [-l / 2 - 0.16, y + (i % 2) * 0.05, (i % 2 ? 1 : -1) * 0.05],
            [l / 2 + 0.16, y + ((i + 1) % 2) * 0.05, (i % 2 ? -1 : 1) * 0.05],
            0.1,
            0.075,
            { ends: 'end-grain', turn: undefined },
          ),
        )
      }
      return
    }
    b.piece(
      'wood',
      () =>
        b.box([0.15, 1.28, 0.13], {
          at: [-l / 2, -0.08, 0],
          from: 'base',
          turn: [b.rng.range(-0.03, 0.03), 0, b.rng.range(-0.03, 0.03)],
          top: [0.9, 0.9],
        }),
      { anchored: true },
    )
    for (let i = 0; i < 3; i++) {
      const y = 0.32 + i * 0.34
      const fallen = b.rng.float() < wear * 0.2
      const drop = b.rng.range(0.1, 0.3)
      const sag = b.rng.range(-0.025, 0.02)
      b.piece('wood', () =>
        b.beam([-l / 2 + 0.01, y + sag, 0], [l / 2 + 0.05, fallen ? y - drop : y - sag, 0.0], 0.055, 0.12, {
          front: [0, 1, 0],
          ends: 'end-grain',
        }),
      )
    }
  },
})

defineProp({
  name: 'picket-fence',
  about: 'Pointed pales on two rails. `color` paints it.',
  tags: ['fence', 'home', 'wood'],
  variants: ['pointed', 'rounded', 'scallop'],
  build(b, { length, variant, color, wear }) {
    const l = length ?? 2.2
    b.use({ surface: 'wood-weathered', tint: color ?? '#ffffff', bevel: 0.006 })
    b.piece(
      'wood',
      () => {
        b.box([0.1, 1.12, 0.1], { at: [-l / 2, -0.08, -0.05], from: 'base' })
        b.box([0.13, 0.03, 0.13], { at: [-l / 2, 1.05, -0.05] })
        b.box([0.11, 0.075, 0.11], { at: [-l / 2, 1.06, -0.05], from: 'base', top: [0.12, 0.12] })
      },
      { anchored: true },
    )
    for (const y of [0.26, 0.74]) b.piece('wood', () => b.box([l, 0.075, 0.034], { at: [0, y, -0.026] }))
    const n = Math.round(l / 0.135)
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * l + 0.02
      const w = 0.078
      const t = (x / l) * 2
      const h = (variant === 'scallop' ? 0.76 + 0.2 * t * t : 0.92) * b.rng.range(0.985, 1.015)
      const lost = b.rng.float() < wear * 0.1
      const lean = b.rng.range(-1, 1) * wear * 0.05
      const top: V2[] =
        variant === 'rounded' || variant === 'scallop'
          ? Array.from(
              { length: 7 },
              (_, k): V2 => [(w / 2) * Math.cos((k / 6) * Math.PI), h - w / 2 + (w / 2) * Math.sin((k / 6) * Math.PI)],
            )
          : [
              [w / 2, h - 0.07],
              [0, h],
              [-w / 2, h - 0.07],
            ]
      if (lost) continue
      b.piece('wood', () => b.extrude([[-w / 2, 0.05], [w / 2, 0.05], ...top], 0.02, { at: [x, 0, 0.004], turn: [0, 0, lean] }))
      for (const y of [0.26, 0.74]) b.stud([x, y, 0.014], [0, 0, 1], 0.006)
    }
  },
})

defineProp({
  name: 'wattle-fence',
  about: 'Flexible branches woven between stakes.',
  tags: ['fence', 'farm', 'wood'],
  build(b, { length }) {
    const l = length ?? 2
    const n = Math.max(3, Math.round(l / 0.32))
    const h = 0.98
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * l
      b.piece(
        'wood',
        () =>
          branch(b, [x, -0.1, 0], [x + b.rng.range(-0.03, 0.03), h + b.rng.range(0.03, 0.2), b.rng.range(-0.02, 0.02)], 0.026, {
            surface: 'bark-oak',
            bow: 0.01,
          }),
        { anchored: true },
      )
    }
    let y = 0.05
    let row = 0
    while (y < h) {
      const r = b.rng.range(0.013, 0.021)
      const steps = b.level === 0 ? n * 4 : n * 2
      const wobble = b.rng.range(0, 6)
      const path = Array.from({ length: steps + 1 }, (_, k): V3 => {
        const x = (k / steps - 0.5) * (l + 0.06)
        const phase = ((x / l + 0.5) * n + row) * Math.PI
        return [x, y + Math.sin(x * 3 + wobble) * 0.012, Math.cos(phase) * -0.03 * (row % 2 ? 1 : 1)]
      })
      b.piece('wood', () =>
        b.tube(path, (t) => r * (1 - 0.3 * (row % 2 ? t : 1 - t)), {
          surface: b.rng.pick(['bark-oak', 'bark-dead', 'bark-birch']),
          tint: '#b59d80',
          sides: 6,
        }),
      )
      y += r * 2.05
      row++
    }
  },
})

defineProp({
  name: 'stone-wall',
  about: 'Dry-laid field stones with a row of caps. Repeats along X.',
  tags: ['wall', 'farm', 'stone'],
  variants: ['whole', 'tumbled'],
  build(b, { length, variant }) {
    const l = length ?? 2.4
    const h = 0.98
    b.use({ surface: 'stone', bevel: 0.016, wear: 0.6 })
    let y = -0.04
    let row = 0
    while (y < h - 0.12) {
      const tall = b.rng.range(0.15, 0.23) * (1 - row * 0.05)
      const deep = 0.52 - y * 0.16
      let x = -l / 2 - (row % 2) * 0.12
      while (x < l / 2 - 0.05) {
        const w = Math.min(b.rng.range(0.2, 0.46), l / 2 + 0.06 - x)
        const gone = variant === 'tumbled' && y > 0.2 + 0.75 * Math.abs(Math.sin(((x + w / 2) / l) * 2.6 + 1.1))
        const size: V3 = [w * 1.05, tall * 1.1 * b.rng.range(0.93, 1.06), deep * b.rng.range(0.94, 1.07)]
        const at: V3 = [x + w / 2, y + tall / 2, b.rng.range(-0.02, 0.02)]
        const turn: V3 = [0, b.rng.range(-0.05, 0.05), b.rng.range(-0.03, 0.03)]
        const tint = b.rng.pick(['#ffffff', '#d9d4cb', '#c4beb6', '#e6dccb', '#b9bcc0'])
        if (!gone) b.piece('stone', () => b.stone(size, { at, turn, tint, cuts: 12, rounded: 0.22 }), row === 0 ? { anchored: true } : {})
        x += w
      }
      y += tall
      row++
    }
    if (variant === 'tumbled') {
      for (let i = 0; i < 9; i++) {
        const s = b.rng.range(0.16, 0.32)
        b.piece('stone', () =>
          b.stone([s * 1.3, s * 0.8, s], {
            at: [b.rng.range(-0.4, 0.4) * l, s * 0.28, b.rng.sign() * b.rng.range(0.34, 0.75)],
            turn: [b.rng.range(-0.3, 0.3), b.rng.range(0, 6), 0],
            rounded: 0.4,
          }),
        )
      }
      return
    }
    let x = -l / 2
    while (x < l / 2 - 0.04) {
      const w = Math.min(b.rng.range(0.13, 0.22), l / 2 - x)
      b.piece('stone', () =>
        b.stone([w * 1.02, 0.2 * b.rng.range(0.85, 1.15), 0.42], {
          at: [x + w / 2, y + 0.075, 0],
          turn: [0, 0, b.rng.range(-0.12, 0.12)],
          tint: b.rng.pick(['#ffffff', '#d9d4cb', '#c4beb6']),
          rounded: 0.3,
        }),
      )
      x += w
    }
  },
})

defineProp({
  name: 'palisade',
  about: 'Sharpened logs set side by side, 3 m tall.',
  tags: ['wall', 'military', 'wood'],
  build(b, { length }) {
    const l = length ?? 2
    const n = Math.round(l / 0.25)
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * l
      const r = b.rng.range(0.115, 0.14)
      const h = b.rng.range(2.75, 3.1)
      const lean = b.rng.range(-0.012, 0.012)
      b.piece(
        'wood',
        () => {
          b.log(
            [
              [x, -0.3, b.rng.range(-0.02, 0.02)],
              [x + lean, h * 0.5, 0],
              [x + lean * 2, h - 0.38, b.rng.range(-0.02, 0.02)],
            ],
            (t) => r * (1.04 - t * 0.1),
            { surface: b.rng.pick(['bark-oak', 'bark-pine', 'bark-oak']), caps: false },
          )
          // Axe cuts leave flat sides on the point.
          b.lathe(
            [
              [r * 0.98, h - 0.4],
              [r * 0.6, h - 0.17],
              [0.012, h],
            ],
            { at: [x + lean * 2, 0, 0], turn: b.rng.range(0, 1), segments: 6, surface: 'wood', crease: 25, caps: false },
          )
        },
        { anchored: true },
      )
    }
    for (const y of [0.9, 2.05]) {
      b.piece('wood', () =>
        b.log(
          [
            [-l / 2, y, -0.18],
            [l / 2, y + 0.02, -0.18],
          ],
          0.055,
          { surface: 'bark-oak' },
        ),
      )
      for (let i = 0; i < n; i += 2)
        b.ring(0.1, 0.012, {
          at: [((i + 0.5) / n - 0.5) * l, y, -0.14],
          turn: [0, 0, Math.PI / 2],
          surface: 'rope',
          sides: 5,
          segments: 10,
        })
    }
  },
})

/** A swinging leaf of boards with a diagonal brace, hinged at x = 0 and reaching along +X. */
function leaf(b: Builder, w: number, h: number, n: number, wear: number) {
  boards(b, {
    width: w,
    height: h,
    count: n,
    thick: 0.034,
    at: [w / 2, 0.06, 0],
    ragged: 0.015,
    broken: wear * 0.1,
    shape: (x) => 0.96 + 0.04 * Math.cos(x * Math.PI),
  })
  for (const y of [0.18, 0.82]) b.piece('wood', () => b.box([w * 0.97, 0.12, 0.034], { at: [w / 2, h * y + 0.06, -0.034] }))
  b.piece('wood', () => b.beam([0.06, h * 0.18 + 0.12, -0.034], [w - 0.06, h * 0.82, -0.034], 0.034, 0.11, { front: [0, 1, 0] }))
  b.use({ surface: 'iron', bevel: 0.003 }, () => {
    for (const y of [0.18, 0.82]) {
      const strap: V2[] = [
        [-0.03, -0.03],
        [w * 0.55, -0.018],
        [w * 0.62, -0.045],
        [w * 0.7, 0],
        [w * 0.62, 0.045],
        [w * 0.55, 0.018],
        [-0.03, 0.03],
      ]
      b.extrude(strap, 0.009, { at: [0, h * y + 0.06, 0.021] })
      for (let i = 0; i < 4; i++) b.stud([0.07 + (i * w * 0.42) / 3, h * y + 0.06, 0.025], [0, 0, 1], 0.012)
    }
  })
}

defineProp({
  name: 'gate',
  about: 'A plank gate between two posts. `double` is wide enough for a cart, `arch` has a lintel.',
  tags: ['gate', 'farm', 'wood', 'interact'],
  variants: ['single', 'double', 'arch'],
  collide: 'pieces',
  build(b, { variant, wear }) {
    const open = variant === 'double' ? 2.6 : 1.15
    const h = variant === 'arch' ? 2.0 : 1.25
    b.use({ surface: 'wood', bevel: 0.01 })
    for (const s of [-1, 1]) {
      b.piece(
        'wood',
        () => {
          const x = s * (open / 2 + 0.13)
          const tall = variant === 'arch' ? 2.55 : h + 0.32
          b.box([0.2, tall, 0.2], { at: [x, -0.1, 0], from: 'base', bevel: 0.016 })
          if (variant !== 'arch') b.box([0.21, 0.1, 0.21], { at: [x, tall - 0.1, 0], from: 'base', top: [0.15, 0.15], bevel: 0.016 })
        },
        { anchored: true },
      )
    }
    if (variant === 'arch') {
      b.piece('wood', () => b.box([open + 0.95, 0.2, 0.22], { at: [0, 2.53, 0], bevel: 0.018 }))
      for (const s of [-1, 1])
        b.piece('wood', () =>
          b.sweep(
            spline(
              [
                [s * (open / 2 + 0.04), 1.85, 0],
                [s * (open / 2 - 0.12), 2.24, 0],
                [s * (open / 2 - 0.42), 2.43, 0],
              ],
              5,
            ),
            rect(0.11, 0.11),
            { up: [0, 0, 1] },
          ),
        )
      // A small roof keeps rain off.
      for (const s of [-1, 1])
        b.group({ at: [0, 2.94, 0], turn: [s > 0 ? 0 : Math.PI, 0, 0], mirror: s > 0 ? undefined : 'y' }, () => {
          b.piece('wood', () => b.box([open + 1.15, 0.03, 0.62], { at: [0, -0.15, 0.27], turn: [0.55, 0, 0], surface: 'shingles' }))
        })
      for (const s of [-1, 1]) b.piece('wood', () => b.beam([s * (open / 2 + 0.13), 2.6, 0], [s * (open / 2 + 0.13), 2.93, 0], 0.09, 0.09))
      b.piece('wood', () => b.box([open + 1.2, 0.07, 0.09], { at: [0, 2.96, 0] }))
    }
    if (variant === 'double') {
      for (const s of [-1, 1])
        b.group({ at: [-s * (open / 2 + 0.02), 0, 0], turn: [0, -s * b.rng.range(0, 0.12), 0], mirror: s < 0 ? 'x' : undefined }, () =>
          leaf(b, open / 2 - 0.03, h, 6, wear),
        )
    } else b.group({ at: [-open / 2, 0, 0] }, () => leaf(b, open - 0.03, h, 6, wear))
    b.use({ surface: 'iron' }, () =>
      b.ring(0.05, 0.008, {
        at: [variant === 'double' ? 0.12 : open / 2 - 0.12, h * 0.52, 0.04],
        turn: [Math.PI / 2 - 0.2, 0, 0],
        segments: 14,
      }),
    )
    b.anchor('door', [0, 0, 0], { dir: [0, 0, 1], size: [open, h] })
    b.anchor('interact', [0, 0, 0.8], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'barricade',
  about: 'Sharpened stakes lashed to a log, to stop a charge.',
  tags: ['wall', 'military', 'wood'],
  build(b, { length }) {
    const l = length ?? 2.2
    b.piece('wood', () =>
      b.log(
        [
          [-l / 2, 0.62, 0],
          [0, 0.6, 0.02],
          [l / 2, 0.63, 0],
        ],
        0.085,
        { surface: 'bark-oak' },
      ),
    )
    const n = Math.round(l / 0.3)
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * (l - 0.12)
      const s = i % 2 ? 1 : -1
      const r = 0.038
      const from: V3 = [x, 0, -s * 0.68]
      const to: V3 = [x + b.rng.range(-0.04, 0.04), 1.32, s * 0.74]
      b.piece('wood', () => {
        const cut: V3 = [from[0] + (to[0] - from[0]) * 0.86, from[1] + (to[1] - from[1]) * 0.86, from[2] + (to[2] - from[2]) * 0.86]
        b.log([from, cut], r, { surface: 'bark-oak' })
        b.tube([cut, to], (t) => r * (1 - t * 0.97), { surface: 'wood', sides: 6, crease: 25 })
      })
      if (i % 2) binding(b, 0.1, -0.03, 0.03, 0.009, { at: [x, 0.62, 0], turn: [0, 0, Math.PI / 2] })
    }
  },
})
