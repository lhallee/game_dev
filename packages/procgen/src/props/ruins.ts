import type { Builder } from '../geo/builder.ts'
import type { V2, V3 } from '../geo/shapes.ts'
import { defineProp } from './define.ts'

const shades = ['#ffffff', '#e4ded2', '#cfcac2', '#d6cdbb', '#c2c3c4']

/** A fluted shaft section. `jag` breaks its top. */
function drum(b: Builder, r0: number, r1: number, h: number, jag = 0) {
  const flutes = 18
  const n = b.level === 0 ? flutes * 4 : 18
  const s = b.rng.range(0, 6)
  const ring = (y: number, r: number, k = 1) =>
    Array.from({ length: n }, (_, i): V3 => {
      const a = (i / n) * Math.PI * 2
      const q = r - 0.028 * r * 2 * k * Math.abs(Math.sin((a * flutes) / 2)) ** 0.8
      const broken = y > h * 0.5 ? jag * (0.5 + 0.35 * Math.sin(a + s) + 0.2 * Math.sin(a * 3 + s * 2) + 0.12 * Math.sin(a * 7 + s)) : 0
      return [Math.cos(a) * q, y - broken, -Math.sin(a) * q]
    })
  b.loft([ring(0, r0 * 0.985), ring(0.012, r0), ring(h * 0.5, (r0 + r1) / 2), ring(h - 0.012, r1), ring(h, r1 * 0.985)], {
    crease: 55,
    wearV: [1, 1, 0, 1, 1],
  })
}

defineProp({
  name: 'column',
  about: 'A fluted stone column: whole, broken off, or fallen in pieces.',
  tags: ['ruin', 'stone', 'landmark'],
  variants: ['whole', 'broken', 'fallen'],
  collide: 'pieces',
  build(b, { variant, wear }) {
    const surface = 'stone'
    b.use({ surface, bevel: 0.016, wear: 0.8 })
    const r = 0.36
    const base = () => {
      b.piece('stone', () => b.box([r * 2.7, 0.16, r * 2.7], { from: 'base' }), { anchored: true })
      b.piece('stone', () =>
        b.lathe(
          [
            [r * 1.3, 0.16],
            [r * 1.34, 0.2],
            [r * 1.3, 0.25],
            [r * 1.1, 0.27],
            [r * 1.08, 0.31],
            [r * 1.16, 0.34],
            [r * 1.12, 0.39],
          ],
          { segments: 32, bevel: 0.006 },
        ),
      )
    }
    const capital = (y: number) => {
      b.piece('stone', () => {
        b.lathe(
          [
            [r * 0.86, y],
            [r * 0.92, y + 0.03],
            [r * 0.86, y + 0.06],
            [r * 0.9, y + 0.12],
            [r * 1.2, y + 0.26],
            [r * 1.22, y + 0.3],
          ],
          { segments: 32, bevel: 0.006 },
        )
        // Leaves curl out under the slab.
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2
          b.group({ turn: a }, () =>
            b.grid(
              Array.from({ length: 6 }, (_, k) =>
                Array.from({ length: 5 }, (_, j): V3 => {
                  const [t, u] = [k / 5, j / 4 - 0.5]
                  const w = 0.15 * Math.sin(Math.min(1, t * 0.9 + 0.25) * Math.PI) ** 0.6
                  return [u * w, y + 0.06 + t * 0.19 - Math.max(0, t - 0.75) * 0.16, r * (0.93 + t * t * 0.42) + 0.012 - Math.abs(u) * 0.05]
                }),
              ),
              { twoSided: true, crease: 180 },
            ),
          )
        }
      })
      b.piece('stone', () => b.box([r * 2.75, 0.13, r * 2.75], { at: [0, y + 0.3, 0], from: 'base' }))
    }
    if (variant === 'fallen') {
      let x = -1.4
      for (let i = 0; i < 3; i++) {
        const l = b.rng.range(0.75, 1)
        const at: V3 = [x + l / 2, r * 0.93, b.rng.range(-0.1, 0.1)]
        const yaw = b.rng.range(-0.18, 0.18)
        b.piece('stone', () =>
          b.group({ at: [at[0] - l / 2, at[1], at[2]], turn: [0, yaw, -Math.PI / 2] }, () =>
            drum(b, r * (1 - i * 0.03), r * (0.97 - i * 0.03), l, i === 2 ? 0.2 : 0.03),
          ),
        )
        x += l + b.rng.range(0.03, 0.2)
      }
      b.group({ at: [x + 0.55, 0.42, 0.3], turn: [0.5, 0.8, 1.35] }, () => b.group({ at: [0, -0.2, 0] }, () => capital(0)))
      rubble(b, 9, 1.6, 0.7)
      return
    }
    base()
    const drums = variant === 'broken' ? 2 : 4
    let y = 0.39
    for (let i = 0; i < drums; i++) {
      const h = 0.72
      const k = (n: number) => r * (1 - n * 0.045)
      const slip = b.rng.range(-1, 1) * wear * 0.025
      b.piece('stone', () =>
        b.group({ at: [slip, y, slip * 0.6], turn: b.rng.range(0, 0.4) }, () =>
          drum(b, k(i), k(i + 1), h, variant === 'broken' && i === drums - 1 ? 0.42 : 0),
        ),
      )
      y += h + 0.002
    }
    if (variant === 'whole') capital(y)
    else rubble(b, 8, 0.9, 0.9)
  },
})

/** Broken blocks and chips on the ground, thickest near the middle. */
export function rubble(b: Builder, count: number, wide: number, deep: number, size = 0.26) {
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + b.rng.range(-0.3, 0.3)
    const k = Math.sqrt((i + 0.5) / count)
    const s = size * b.rng.range(0.45, 1.2) * (1.25 - k * 0.6)
    b.piece('stone', () =>
      b.stone([s * b.rng.range(1, 1.5), s * 0.75, s], {
        at: [Math.cos(a) * k * wide, s * 0.27, Math.sin(a) * k * deep],
        turn: [b.rng.range(-0.35, 0.35), b.rng.range(0, 6), b.rng.range(-0.35, 0.35)],
        cuts: 9,
        rounded: 0.16,
        tint: b.rng.pick(shades),
      }),
    )
  }
}

defineProp({
  name: 'rubble',
  about: 'A heap of broken masonry with timbers sticking out.',
  tags: ['ruin', 'stone'],
  variants: ['stone', 'timber'],
  collide: 'hull',
  build(b, { variant }) {
    b.use({ surface: 'stone', bevel: 0.014 })
    for (let layer = 0; layer < 3; layer++) {
      const n = [15, 8, 3][layer]
      for (let i = 0; i < n; i++) {
        const a = i * 2.4 + layer
        const k = Math.sqrt((i + 0.4) / n) * (1 - layer * 0.32)
        const s = b.rng.range(0.24, 0.46) * (1 - layer * 0.08)
        b.piece('stone', () =>
          b.stone([s * b.rng.range(1.1, 1.6), s * 0.75, s], {
            at: [Math.cos(a) * k * 0.95, s * 0.3 + layer * 0.22, Math.sin(a) * k * 0.75],
            turn: [b.rng.range(-0.5, 0.5), b.rng.range(0, 6), b.rng.range(-0.5, 0.5)],
            cuts: 9,
            rounded: 0.14,
            tint: b.rng.pick(shades),
          }),
        )
      }
    }
    for (let i = 0; i < 12; i++) {
      const a = i * 1.7
      const s = b.rng.range(0.07, 0.15)
      b.stone([s * 1.3, s * 0.7, s], {
        at: [Math.cos(a) * b.rng.range(0.9, 1.35), s * 0.25, Math.sin(a) * b.rng.range(0.7, 1.1)],
        turn: a,
        cuts: 8,
        rounded: 0.2,
        tint: b.rng.pick(shades),
      })
    }
    if (variant === 'timber')
      for (let i = 0; i < 4; i++) {
        const a = i * 1.6 + 0.3
        b.piece('wood', () =>
          b.beam(
            [Math.cos(a) * 1.0, 0.1, Math.sin(a) * 0.9],
            [-Math.cos(a) * 0.35 + b.rng.range(-0.2, 0.2), b.rng.range(0.9, 1.35), -Math.sin(a) * 0.3],
            0.14,
            0.12,
            { surface: 'wood-dark', bevel: 0.012 },
          ),
        )
      }
  },
})

defineProp({
  name: 'broken-wall',
  about: 'The corner or end of a fallen building, with half a window.',
  tags: ['ruin', 'stone', 'wall'],
  variants: ['window', 'plain'],
  collide: 'pieces',
  build(b, { variant, length }) {
    const l = length ?? 3
    const deep = 0.42
    b.use({ surface: 'stone', bevel: 0.014, wear: 0.7 })
    const tall = 0.24
    const phase = b.rng.range(-0.3, 0.3)
    const top = (x: number) => 2.5 * (0.35 + 0.65 * (0.5 - x / l) ** 0.8) + 0.25 * Math.sin(x * 4 + phase * 5)
    const hole = (x: number, y: number) =>
      variant === 'window' &&
      Math.abs(x + l * 0.12) < 0.42 &&
      y > 0.86 &&
      y < 1.75 + 0.42 * Math.sqrt(Math.max(0, 1 - ((x + l * 0.12) / 0.42) ** 2))
    for (let row = 0; row * tall < 2.7; row++) {
      const y = row * tall
      let x = -l / 2 - (row % 2) * 0.17
      while (x < l / 2) {
        const w = b.rng.range(0.32, 0.56)
        const [mid, size]: [number, V3] = [x + w / 2, [w * 0.995, tall * 1.02, deep * b.rng.range(0.96, 1.05)]]
        const turn: V3 = [0, b.rng.range(-0.02, 0.02), b.rng.range(-0.012, 0.012)]
        const tint = b.rng.pick(shades)
        const gone = b.rng.range(-0.12, 0.12)
        if (y < top(mid) + gone && !hole(mid, y + tall / 2) && mid < l / 2 + 0.1)
          b.piece('stone', () => b.stone(size, { at: [mid, y + tall / 2, 0], turn, tint, cuts: 7, rounded: 0.1 }), { anchored: row === 0 })
        x += w
      }
    }
    if (variant === 'window') {
      const cx = -l * 0.12
      b.piece('stone', () => b.box([1.08, 0.11, deep + 0.14], { at: [cx, 0.9, 0.02], tint: '#e9e2d4' }))
      for (let i = 0; i < 9; i++) {
        const a = Math.PI - (i / 8) * Math.PI * 0.72
        b.piece('stone', () =>
          b.stone([0.19, 0.17, deep + 0.07], {
            at: [cx + Math.cos(a) * 0.5, 1.72 + Math.sin(a) * 0.5, 0],
            turn: [0, 0, a],
            cuts: 6,
            rounded: 0.06,
            tint: '#e9e2d4',
          }),
        )
      }
      for (const s of [-1, 1])
        for (let i = 0; i < 3; i++)
          b.piece('stone', () =>
            b.stone([0.17, 0.27, deep + 0.06], { at: [cx + s * 0.5, 1.09 + i * 0.27, 0], cuts: 6, rounded: 0.06, tint: '#e9e2d4' }),
          )
    }
    b.group({ at: [l * 0.2, 0, 0.55] }, () => rubble(b, 11, 1.1, 0.5))
  },
})

defineProp({
  name: 'broken-arch',
  about: 'Two piers and what is left of the arch between them.',
  tags: ['ruin', 'stone', 'landmark', 'gate'],
  variants: ['broken', 'whole'],
  collide: 'pieces',
  build(b, { variant, wear }) {
    const [w, spring] = [2.6, 2.2]
    const deep = 0.62
    b.use({ surface: 'stone', bevel: 0.02, wear: 0.7 })
    const slip = () => b.rng.range(-1, 1) * wear * 0.03
    for (const s of [-1, 1]) {
      const rows = variant === 'broken' && s > 0 ? 7 : 7
      for (let i = 0; i < rows; i++) {
        const h = spring / 7
        const wide = i === 0 ? 0.92 : i === rows - 1 ? 0.86 : 0.7
        b.piece(
          'stone',
          () =>
            b.stone([wide, h * 1.01, deep + (i === 0 ? 0.2 : i === rows - 1 ? 0.12 : 0)], {
              at: [s * (w / 2 + 0.35) + slip(), (i + 0.5) * h, slip()],
              turn: [0, slip(), 0],
              cuts: 7,
              rounded: 0.07,
              tint: b.rng.pick(shades),
            }),
          { anchored: i === 0 },
        )
      }
    }
    const n = 13
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * (i + 0.5)) / n
      const mid = w / 2 + 0.31
      const lost = variant === 'broken' && i > 1 && i < 7
      const tint = b.rng.pick(shades)
      const key = i === 6
      if (!lost)
        b.piece('stone', () =>
          b.stone([key ? 0.78 : 0.62, ((Math.PI * mid) / n) * 1.0, deep], {
            at: [Math.cos(a) * mid, spring + Math.sin(a) * mid, 0],
            turn: [0, 0, a],
            cuts: 6,
            rounded: 0.06,
            tint,
          }),
        )
    }
    if (variant === 'broken') b.group({ at: [w * 0.18, 0, 0.1] }, () => rubble(b, 12, 1.1, 0.9, 0.42))
  },
})

defineProp({
  name: 'floor-tiles',
  about: 'A patch of old paving with broken and missing slabs.',
  tags: ['ruin', 'stone', 'floor'],
  variants: ['square', 'round'],
  collide: 'box',
  build(b, { variant, wear, length }) {
    b.use({ surface: 'stone', bevel: 0.012, wear: 0.6 })
    const l = length ?? 3
    if (variant === 'round') {
      b.piece('stone', () =>
        b.lathe(
          [
            [0.42, 0],
            [0.42, 0.05],
          ],
          { segments: 24, tint: '#d9c6a4' },
        ),
      )
      ;[
        [0.44, 0.78, 8],
        [0.8, 1.14, 14],
        [1.16, 1.5, 18],
      ].forEach(([r0, r1, n], ring) => {
        for (let i = 0; i < n; i++) {
          const [a0, a1] = [((i + 0.015 + ring * 0.5) / n) * Math.PI * 2, ((i + 0.985 + ring * 0.5) / n) * Math.PI * 2]
          const gone = b.rng.float() < wear * 0.16 * ring
          const line: V2[] = [
            ...[0, 0.33, 0.67, 1].map((t): V2 => [Math.cos(a0 + (a1 - a0) * t) * r1, Math.sin(a0 + (a1 - a0) * t) * r1]),
            ...[1, 0.5, 0].map((t): V2 => [Math.cos(a0 + (a1 - a0) * t) * r0, Math.sin(a0 + (a1 - a0) * t) * r0]),
          ]
          const tilt = b.rng.range(-0.03, 0.03) * wear
          const tint = (i + ring) % 2 ? '#b9b2a6' : '#f1e9da'
          if (!gone)
            b.piece('stone', () =>
              b.extrude(line, 0.06, { at: [0, 0.02 + b.rng.range(-0.008, 0.008), 0], turn: [-Math.PI / 2 + tilt, 0, 0], tint, crease: 30 }),
            )
        }
      })
      return
    }
    const n = Math.round(l / 0.5)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const edge = Math.max(Math.abs(i / (n - 1) - 0.5), Math.abs(j / (n - 1) - 0.5)) * 2
        const gone = b.rng.float() < wear * 0.5 * edge ** 2
        const tilt: V3 = [b.rng.range(-0.05, 0.05) * wear, b.rng.range(-0.02, 0.02), b.rng.range(-0.05, 0.05) * wear]
        const [x, z] = [(i - (n - 1) / 2) * 0.5, (j - (n - 1) / 2) * 0.5]
        const y = b.rng.range(-0.012, 0.012)
        if (!gone)
          b.piece('stone', () =>
            b.stone([0.485, 0.07, 0.485], { at: [x, 0.02 + y, z], turn: tilt, cuts: 4, rounded: 0.03, tint: b.rng.pick(shades) }),
          )
      }
  },
})
