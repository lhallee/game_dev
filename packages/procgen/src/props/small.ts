import { smoothstep } from '@gf/core'
import type { Builder } from '../geo/builder.ts'
import { mix3, ngon, rect, roundRect, spline, spline2, type V2, type V3 } from '../geo/shapes.ts'
import { fish } from './camp.ts'
import { apple, coins } from './containers.ts'
import { defineProp } from './define.ts'
import { book, openBook } from './furniture.ts'
import { binding, dyes, vessel } from './parts.ts'

// Things that sit on tables and shelves, or lie on the ground to be picked up. All are true to size.

defineProp({
  name: 'book',
  about: 'One book, closed or open.',
  tags: ['small', 'item', 'text'],
  variants: ['closed', 'open'],
  collide: 'box',
  build(b, { variant, color }) {
    const dye = color ?? b.rng.pick(dyes)
    if (variant === 'open') openBook(b, [0, 0, 0], 0.4, 0.28)
    else tome(b, [0, 0, 0], [0.17, 0.045, 0.24], dye, true)
    b.anchor('text', [0, 0.05, 0], { dir: [0, 1, 0], size: [0.15, 0.2] })
  },
})

/** A book lying flat, with raised bands on the spine and metal corners on the grand ones. */
function tome(b: Builder, at: V3, [w, h, d]: V3, tint: string, grand = false, turn = 0) {
  b.group({ at, turn }, () => {
    b.use({ surface: 'leather', tint, bevel: 0.0025 })
    for (const y of [0.0025, h - 0.0025]) b.box([w, 0.005, d], { at: [0, y, 0] })
    b.extrude(
      [
        [-w / 2 + 0.004, 0],
        [-w / 2 + 0.004, h],
        [-w / 2 - 0.004, h - 0.004],
        [-w / 2 - 0.0075, h * 0.5],
        [-w / 2 - 0.004, 0.004],
      ].reverse() as [number, number][],
      d,
      { bevel: 0.0015 },
    )
    b.box([w - 0.014, h - 0.009, d - 0.014], { at: [0.002, h / 2, 0], surface: 'paper', tint: '#e9dcbc', bevel: 0.001, wear: 0 })
    for (const z of [-0.34, -0.12, 0.12, 0.34]) b.box([0.006, h * 0.94, 0.007], { at: [-w / 2 - 0.006, h / 2, z * d], bevel: 0.002 })
    if (!grand) return
    b.use({ surface: 'gold', bevel: 0.001 })
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        b.extrude(
          [
            [0, 0],
            [0.034, 0],
            [0, 0.034],
          ],
          0.0025,
          { at: [x * (w / 2 - 0.0005), h + 0.0003, z * (d / 2 - 0.0005)], turn: [-Math.PI / 2, 0, 0], scale: [-x, z, 1] },
        )
    b.extrude(ngon(0.034, 20), 0.0025, { at: [0.004, h + 0.0005, 0], turn: [-Math.PI / 2, 0, 0], holes: [ngon(0.024, 20)] })
    b.ball(0.012, { at: [0.004, h, 0], squash: 0.6, surface: 'crystal', tint: b.rng.pick(['#c23a3a', '#3a78c2', '#3aa86a']) })
    for (const z of [-0.27, 0.27]) b.box([0.03, h + 0.004, 0.013], { at: [w / 2 - 0.004, h / 2, z * d] })
  })
}

defineProp({
  name: 'books',
  about: 'A leaning stack of old books.',
  tags: ['small', 'home', 'text'],
  build(b) {
    let y = 0
    for (let i = 0; i < 5; i++) {
      const s: V3 = [b.rng.range(0.15, 0.2), b.rng.range(0.026, 0.055), b.rng.range(0.21, 0.27)]
      tome(b, [b.rng.range(-0.018, 0.018), y, b.rng.range(-0.018, 0.018)], s, b.rng.pick(dyes), i === 4, b.rng.range(-0.35, 0.35))
      y += s[1] + 0.0008
    }
    book(b, [0.19, 0, 0.02], [0.04, 0.24, 0.17], b.rng.pick(dyes), 0.32)
  },
})

const glassy = ['#5c7a4a', '#7a5230', '#4a6a74', '#6d5a86', '#8a8f86']
defineProp({
  name: 'bottle',
  about: 'A glass wine bottle, a round flask, or a clay jug.',
  tags: ['small', 'food', 'container', 'item'],
  variants: ['wine', 'flask', 'jug'],
  collide: 'cylinder',
  build(b, { variant, color }) {
    if (variant === 'jug') {
      b.use({ surface: 'ceramic', tint: color ?? '#c98a62', bevel: 0.002 })
      vessel(
        b,
        spline2(
          [
            [0.05, 0],
            [0.078, 0.03],
            [0.088, 0.09],
            [0.07, 0.15],
            [0.036, 0.19],
            [0.03, 0.215],
            [0.038, 0.232],
          ],
          20,
        ),
        { wall: 0.007, deep: 0.35, segments: 22 },
      )
      b.sweep(
        spline(
          [
            [0.034, 0.215, 0],
            [0.075, 0.215, 0],
            [0.1, 0.17, 0],
            [0.082, 0.12, 0],
          ],
          10,
        ),
        rect(0.02, 0.01),
        { up: [1, 0.2, 0], bevel: 0.003 },
      )
      return
    }
    const tint = color ?? b.rng.pick(glassy)
    const line: V2[] =
      variant === 'wine'
        ? [
            [0.034, 0],
            [0.037, 0.006],
            [0.0375, 0.165],
            [0.034, 0.19],
            [0.016, 0.225],
            [0.0135, 0.28],
            [0.0165, 0.283],
            [0.0165, 0.296],
          ]
        : [
            [0.03, 0],
            [0.05, 0.02],
            [0.06, 0.055],
            [0.05, 0.09],
            [0.02, 0.115],
            [0.0135, 0.15],
            [0.02, 0.156],
            [0.02, 0.163],
          ]
    const h = line[line.length - 1][1]
    b.lathe(variant === 'wine' ? line : spline2(line, 18), {
      surface: 'glass',
      tint,
      segments: 20,
      crease: variant === 'wine' ? 40 : 60,
      bevel: 0.001,
      wear: 0,
    })
    b.cylinder(0.0115, 0.026, { at: [0, h - 0.008, 0], top: 0.0128, surface: 'end-grain', tint: '#d8b98c', segments: 10, bevel: 0.0015 })
    if (variant === 'wine') {
      const wrap = b.level === 0 ? 10 : 4
      b.grid(
        [0.07, 0.14].map((y) =>
          Array.from({ length: wrap + 1 }, (_, i): V3 => {
            const a = Math.PI * (0.15 + (0.7 * i) / wrap)
            return [-Math.cos(a) * 0.0381, y, Math.sin(a) * 0.0381]
          }),
        ),
        { surface: 'paper', tint: '#e8d8b0', crease: 180, wear: 0 },
      )
      b.box([0.024, 0.024, 0.001], { at: [0, 0.112, 0.0385], turn: [0, 0, Math.PI / 4], surface: 'leather', tint: '#7a2f2a', bevel: 0 })
    } else binding(b, 0.0145, 0.118, 0.142, 0.0022)
  },
})

defineProp({
  name: 'potion',
  about: 'A stoppered bottle of glowing liquid.',
  tags: ['small', 'magic', 'item'],
  variants: ['round', 'cone', 'vial'],
  collide: 'cylinder',
  build(b, { variant, color }) {
    const tint = color ?? b.rng.pick(['#ff5a4a', '#4aa8ff', '#6be07a', '#c77bff', '#ffc04a'])
    const line: V2[] =
      variant === 'round'
        ? [
            [0.024, 0],
            [0.044, 0.012],
            [0.055, 0.045],
            [0.044, 0.08],
            [0.018, 0.1],
          ]
        : variant === 'cone'
          ? [
              [0.05, 0],
              [0.056, 0.006],
              [0.054, 0.014],
              [0.026, 0.085],
              [0.017, 0.1],
            ]
          : [
              [0.016, 0],
              [0.021, 0.004],
              [0.022, 0.09],
              [0.015, 0.1],
            ]
    const shape = variant === 'vial' ? line : spline2(line, 16)
    b.lathe(shape, { surface: 'glass', tint, glow: 0.3, segments: 20, crease: 60, bevel: 0.001, wear: 0 })
    b.lathe(
      [
        [0.0155, 0.098],
        [0.013, 0.122],
        [0.0195, 0.126],
        [0.0195, 0.133],
        [0.012, 0.133],
      ],
      { surface: 'glass', tint: '#cfd8d2', segments: 14, crease: 40, bevel: 0.0008, wear: 0 },
    )
    b.lathe(
      [
        [0.0115, 0.128],
        [0.0145, 0.148],
        [0.011, 0.152],
      ],
      { surface: 'end-grain', tint: '#d8b98c', segments: 10, bevel: 0.001 },
    )
    b.use({ surface: 'gold', bevel: 0.0006 })
    b.ring(0.0165, 0.0021, { at: [0, 0.101, 0], segments: 16, sides: 6 })
    if (variant !== 'vial') {
      // A wire cage holds the belly.
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2
        b.tube(
          shape.filter((_, k) => k % 2 === 0).map(([r, y]): V3 => [Math.cos(a) * (r + 0.001), y, Math.sin(a) * (r + 0.001)]),
          0.0014,
          { sides: 5 },
        )
      }
      b.ring(variant === 'round' ? 0.0565 : 0.057, 0.002, { at: [0, variant === 'round' ? 0.045 : 0.007, 0], segments: 22, sides: 5 })
    } else for (const y of [0.012, 0.082]) b.ring(0.0228, 0.0018, { at: [0, y, 0], segments: 16, sides: 5 })
    b.extrude(
      [
        [-0.011, 0.012],
        [0, -0.014],
        [0.011, 0.012],
        [0, 0.018],
      ],
      0.0015,
      { at: [0.012, 0.086, variant === 'vial' ? 0.026 : 0.032], turn: [0, 0.3, 0.2], surface: 'paper', bevel: 0.0004 },
    )
    b.anchor('light', [0, 0.06, 0], { color: tint, power: 0.04 })
  },
})

defineProp({
  name: 'mug',
  about: 'A drinking vessel: a wooden tankard, a clay cup, or a horn.',
  tags: ['small', 'food', 'home'],
  variants: ['tankard', 'cup', 'horn', 'goblet'],
  collide: 'cylinder',
  build(b, { variant, color }) {
    if (variant === 'tankard') {
      b.use({ surface: 'wood', bevel: 0.0015 })
      for (let i = 0; i < 10; i++)
        b.group({ turn: (i / 10) * Math.PI * 2 }, () =>
          b.beam([0.046, 0, 0], [0.041, 0.13, 0], 0.0285, 0.009, { front: [1, 0, 0], ends: 'end-grain' }),
        )
      b.cylinder(0.042, 0.012, { ends: 'end-grain' })
      b.lathe(
        [
          [0.038, 0.112],
          [0, 0.114],
        ],
        { surface: 'leather', tint: '#c99a4a', caps: false, bevel: 0 },
      )
      b.lathe(
        [
          [0.039, 0.112],
          [0.036, 0.124],
          [0.025, 0.13],
          [0, 0.128],
        ],
        { surface: 'wool', tint: '#fff6e0', caps: false, bevel: 0, crease: 180, bump: (a) => 0.002 * Math.sin(a * 5), wear: 0 },
      )
      for (const y of [0.014, 0.1])
        b.lathe(
          [
            [0.0495 - y * 0.03, y],
            [0.0535 - y * 0.03, y],
            [0.0532 - y * 0.03, y + 0.013],
            [0.0495 - y * 0.03, y + 0.013],
          ],
          { surface: 'iron', caps: false, segments: 20, bevel: 0.0008 },
        )
      b.sweep(
        spline(
          [
            [0.046, 0.108, 0],
            [0.075, 0.112, 0],
            [0.087, 0.09, 0],
            [0.084, 0.05, 0],
            [0.06, 0.024, 0],
            [0.047, 0.026, 0],
          ],
          12,
        ),
        rect(0.018, 0.012),
        { up: [1, 0.3, 0], bevel: 0.003 },
      )
      return
    }
    if (variant === 'horn') {
      const path = spline(
        [
          [0.13, 0.13, 0],
          [0.06, 0.06, 0],
          [-0.03, 0.03, 0],
          [-0.13, 0.045, 0],
          [-0.19, 0.1, 0],
        ],
        18,
      )
      b.tube(path, (t) => 0.036 * (1 - t) ** 0.8 + 0.004, { surface: 'bone', tint: '#c9b28e', sides: 14, crease: 70 })
      b.use({ surface: 'gold', bevel: 0.001 })
      b.sweep([path[0], path[2]], ngon(0.0385, 16), { size: (t) => 1 - t * 0.12 })
      b.ball(0.009, { at: path[18] })
      b.extrude(ngon(0.031, 14), 0.003, {
        at: [0.1335, 0.1335, 0],
        turn: [0, Math.PI / 2, 0],
        surface: 'leather',
        tint: '#5a2a24',
        bevel: 0,
      })
      for (const x of [-0.05, 0.055])
        b.sweep(
          [
            [x, 0.002, 0.035],
            [x, 0.045, 0],
            [x, 0.002, -0.035],
          ],
          rect(0.012, 0.006),
          { up: [0, 1, 0], surface: 'wood' },
        )
      return
    }
    if (variant === 'goblet') {
      b.lathe(
        spline2(
          [
            [0.04, 0],
            [0.041, 0.004],
            [0.014, 0.014],
            [0.0075, 0.03],
            [0.013, 0.045],
            [0.0075, 0.06],
            [0.02, 0.072],
            [0.042, 0.1],
            [0.044, 0.135],
            [0.0405, 0.135],
            [0.036, 0.105],
            [0, 0.085],
          ],
          34,
        ),
        { surface: b.rng.pick(['gold', 'steel', 'bronze']), segments: 22, crease: 40, caps: false, bevel: 0.001 },
      )
      b.lathe(
        [
          [0.039, 0.12],
          [0, 0.1205],
        ],
        { surface: 'glass', tint: '#7a2030', caps: false, bevel: 0 },
      )
      for (let i = 0; i < 6; i++)
        b.ball(0.0055, {
          at: [Math.cos(i * 1.047) * 0.0435, 0.112, Math.sin(i * 1.047) * 0.0435],
          surface: 'crystal',
          tint: i % 2 ? '#c23a3a' : '#3a78c2',
        })
      return
    }
    vessel(
      b,
      spline2(
        [
          [0.028, 0],
          [0.038, 0.01],
          [0.044, 0.05],
          [0.041, 0.085],
          [0.044, 0.092],
        ],
        14,
      ),
      {
        surface: 'ceramic',
        tint: color ?? b.rng.pick(['#e3e8e4', '#9fb8b4', '#e0cba8', '#c98a62']),
        wall: 0.004,
        deep: 0.75,
        segments: 20,
        bevel: 0.001,
      },
    )
    b.lathe(
      [
        [0.038, 0.07],
        [0, 0.0705],
      ],
      { surface: 'glass', tint: '#6b4a2a', caps: false, bevel: 0 },
    )
  },
})

defineProp({
  name: 'bowl',
  about: 'A turned bowl: empty, of stew, or of fruit.',
  tags: ['small', 'food', 'home'],
  variants: ['stew', 'fruit', 'empty'],
  collide: 'cylinder',
  build(b, { variant }) {
    const r = variant === 'fruit' ? 0.15 : 0.095
    const h = r * 0.55
    vessel(
      b,
      spline2(
        [
          [r * 0.42, 0],
          [r * 0.48, h * 0.08],
          [r * 0.82, h * 0.5],
          [r, h],
        ],
        14,
      ),
      { surface: variant === 'fruit' ? 'bronze' : 'wood', wall: 0.006, deep: 0.9, segments: 26, bevel: 0.0015 },
    )
    if (variant === 'stew') {
      b.lathe(
        [
          [r * 0.88, h * 0.72],
          [0, h * 0.76],
        ],
        { surface: 'leather', tint: '#d0894a', caps: false, bevel: 0, wear: 0 },
      )
      for (let i = 0; i < 9; i++) {
        const p = 0.022 * Math.sqrt(i)
        b.stone([0.022, 0.017, 0.019], {
          at: [Math.cos(i * 2.4) * p, h * 0.75, Math.sin(i * 2.4) * p],
          surface: 'skin',
          tint: b.rng.pick(['#d0702c', '#7d9447', '#e0cc98', '#8a4a30']),
          cuts: 6,
          bevel: 0.002,
        })
      }
      b.anchor('smoke', [0, h, 0], { power: 0.05 })
      // A spoon leaning on the rim.
      b.tube(
        [
          [r * 0.3, h * 0.78, 0.01],
          [r * 1.25, h * 1.5, 0.03],
        ],
        0.0042,
        { surface: 'wood', sides: 6 },
      )
    }
    if (variant === 'fruit')
      for (let i = 0; i < 9; i++) {
        const layer = i > 6 ? 1 : 0
        const a = i * (layer ? 3.1 : 0.9)
        const p = layer ? 0.035 : i === 6 ? 0 : 0.082
        apple(
          b,
          [Math.cos(a) * p, h * 0.7 + layer * 0.055 + 0.018, Math.sin(a) * p],
          0.036 * b.rng.range(0.9, 1.1),
          b.rng.pick(['#b5352c', '#c9962f', '#7d9a3a', '#d2703a']),
          [b.rng.range(-0.5, 0.5), a, 0],
        )
      }
  },
})

defineProp({
  name: 'bread',
  about: 'A round or long loaf with a scored crust.',
  tags: ['small', 'food', 'item'],
  variants: ['round', 'long'],
  build(b, { variant }) {
    const long = variant === 'long'
    const [l, w, h] = long ? [0.4, 0.105, 0.075] : [0.24, 0.23, 0.115]
    const n = b.level === 0 ? 22 : 9
    const m = b.level === 0 ? 26 : 10
    const cuts = long ? [-0.6, -0.3, 0, 0.3, 0.6] : [-0.42, 0, 0.42]
    const rows = Array.from({ length: n + 1 }, (_, i) => {
      const u = (i / n) * 2 - 1
      const k = Math.sqrt(Math.max(0, 1 - Math.abs(u) ** (long ? 3.4 : 2.4)))
      return Array.from({ length: m }, (_, j): V3 => {
        const a = (j / m) * Math.PI * 2
        const [c, s] = [Math.cos(a), Math.sin(a)]
        const across = s * k
        // Slashes open pale and proud in the top crust.
        const slash = c > 0.2 ? Math.max(...cuts.map((q) => Math.max(0, 1 - Math.abs(u - q - across * 0.28) * (long ? 9 : 7)))) : 0
        const y = c > 0 ? c ** 0.8 * h * k * (1 + slash * 0.12) : c * h * 0.18 * k
        return [(u * l) / 2, Math.max(0, y + h * 0.17), (-across * w) / 2]
      })
    })
    b.loft(rows, { surface: 'plaster', tint: '#b57a45', crease: 180, caps: false, wear: 0.4 })
    for (const q of cuts) {
      const path = Array.from({ length: 7 }, (_, i): V3 => {
        const t = (i / 6) * 1.5 - 0.75
        const u = q + t * 0.28
        const k = Math.sqrt(Math.max(0, 1 - Math.abs(u) ** (long ? 3.4 : 2.4)))
        const c = Math.sqrt(Math.max(0, 1 - (t * 1.02) ** 2))
        return [(u * l) / 2, c ** 0.8 * h * k * 1.03 + h * 0.17, (-t * k * w) / 2]
      })
      b.tube(path, (t) => 0.0055 * Math.sin(t * Math.PI) + 0.001, { surface: 'plaster', tint: '#ecd3a0', sides: 6 })
    }
  },
})

defineProp({
  name: 'cheese',
  about: 'A wheel of cheese with a wedge cut out.',
  tags: ['small', 'food', 'item'],
  collide: 'cylinder',
  build(b) {
    const [r, h] = [0.13, 0.075]
    b.use({ bevel: 0.004 })
    b.lathe(
      [
        [r, 0],
        [r, h],
      ],
      { arc: Math.PI * 1.72, surface: 'skin', tint: '#cf9440', segments: 28, caps: false, bevel: 0 },
    )
    const n = b.level === 0 ? 24 : 10
    const pie = [
      [0, 0] as V2,
      ...Array.from(
        { length: n + 1 },
        (_, i): V2 => [Math.cos((i / n) * Math.PI * 1.72) * (r - 0.002), Math.sin((i / n) * Math.PI * 1.72) * (r - 0.002)],
      ),
    ]
    b.extrude(pie, h - 0.0015, { at: [0, h / 2, 0], turn: [-Math.PI / 2, 0, 0], surface: 'paper', tint: '#f3d58a', bevel: 0.0015 })
    for (let i = 0; i < 7; i++)
      b.ball(0.0065 * b.rng.range(0.7, 1.3), {
        at: [Math.cos(0) * b.rng.range(0.03, 0.11), h * b.rng.range(0.2, 0.8), -0.0005],
        surface: 'paper',
        tint: '#b98a3c',
        squash: 1,
      })
    // The wedge, set aside.
    b.extrude(
      [
        [0, 0],
        [r, 0],
        [Math.cos(0.62) * r, Math.sin(0.62) * r],
      ],
      h,
      { at: [0.06, h / 2, 0.15], turn: [-Math.PI / 2, 0.5, 0], surface: 'paper', tint: '#f3d58a' },
    )
  },
})

defineProp({
  name: 'fish',
  about: 'A fresh catch on a board or a line.',
  tags: ['small', 'food', 'item'],
  variants: ['board', 'single'],
  build(b, { variant }) {
    if (variant === 'single') return fish(b, [0, 0.022, -0.18], 0.36, [0, 0, Math.PI / 2])
    b.box([0.42, 0.02, 0.26], { from: 'base', surface: 'wood', bevel: 0.004 })
    b.extrude(ngon(0.028, 16), 0.0201, { at: [0.225, 0.01, 0], turn: [-Math.PI / 2, 0, 0], surface: 'wood', holes: [ngon(0.011, 10)] })
    fish(b, [-0.14, 0.04, -0.055], 0.32, [0, Math.PI / 2 + 0.05, Math.PI / 2])
    fish(b, [-0.15, 0.04, 0.05], 0.29, [0, Math.PI / 2 - 0.06, Math.PI / 2])
    b.box([0.16, 0.0018, 0.024], { at: [0.02, 0.0225, 0.105], surface: 'steel', bevel: 0.0006, top: [0.95, 0.6] })
    b.box([0.09, 0.013, 0.018], { at: [0.145, 0.027, 0.105], surface: 'wood-dark', bevel: 0.004 })
  },
})

defineProp({
  name: 'gourd',
  about: 'A ribbed pumpkin or a long-necked gourd.',
  tags: ['small', 'food', 'farm', 'item'],
  variants: ['pumpkin', 'necked'],
  collide: 'cylinder',
  build(b, { variant, color }) {
    const ribs = variant === 'pumpkin' ? 10 : 7
    const tint = color ?? b.rng.pick(variant === 'pumpkin' ? ['#d9772b', '#c98a3a', '#8fa08a'] : ['#c9a04a', '#8a9a4a', '#d2b27a'])
    const line: V2[] =
      variant === 'pumpkin'
        ? [
            [0.02, 0.012],
            [0.1, 0],
            [0.165, 0.04],
            [0.185, 0.105],
            [0.155, 0.17],
            [0.08, 0.2],
            [0.028, 0.186],
          ]
        : [
            [0.015, 0.004],
            [0.06, 0],
            [0.105, 0.045],
            [0.1, 0.1],
            [0.05, 0.16],
            [0.036, 0.22],
            [0.03, 0.27],
            [0.012, 0.285],
          ]
    b.lathe(spline2(line, 18), {
      surface: 'skin',
      tint,
      segments: ribs * 5,
      crease: 180,
      bump: (a, y) => -(variant === 'pumpkin' ? 0.017 : 0.004) * Math.abs(Math.cos((a * ribs) / 2)) ** 6 * Math.min(1, y * 30),
      caps: false,
      wear: 0.4,
    })
    const top = line[line.length - 1][1]
    b.tube(
      spline(
        [
          [0, top - 0.008, 0],
          [0.004, top + 0.03, 0.002],
          [0.03, top + 0.06, 0.01],
        ],
        7,
      ),
      (t) => 0.016 - t * 0.006 + (t < 0.15 ? 0.012 * (1 - t / 0.15) : 0),
      { surface: 'wood', tint: '#8f9a5a', sides: 7 },
    )
    if (variant === 'pumpkin')
      b.tube(
        Array.from(
          { length: 26 },
          (_, i): V3 => [0.03 + Math.cos(i * 0.6) * 0.012 + i * 0.0035, top + 0.035 - i * 0.0012, 0.02 + Math.sin(i * 0.6) * 0.012],
        ),
        0.002,
        { surface: 'wood', tint: '#8f9a5a', sides: 5 },
      )
  },
})

defineProp({
  name: 'ham',
  about: 'A smoked leg with the bone showing, tied for hanging.',
  tags: ['small', 'food', 'item'],
  build(b) {
    const n = b.level === 0 ? 16 : 7
    const rows = Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n
      const r = 0.09 * Math.sin(Math.min(1, t * 1.05 + 0.02) ** 0.72 * Math.PI) ** 0.62 * (1 - t * 0.52) + 0.012
      return ngon(1, 18).map(([x, y]): V3 => [t * 0.32 - 0.16, y * r * 0.9 + 0.08 + t * 0.01, -x * r])
    })
    b.group({ at: [0, 0, 0] }, () => {
      b.loft(
        rows.map((r) => [...r].reverse()),
        { surface: 'skin', tint: '#a8563c', crease: 180, wear: 0.5 },
      )
      b.tube(
        [
          [0.14, 0.09, 0],
          [0.21, 0.093, 0],
        ],
        0.013,
        { surface: 'bone', sides: 8 },
      )
      for (const s of [-1, 1]) b.ball(0.014, { at: [0.215, 0.093 + s * 0.008, s * 0.008], surface: 'bone' })
      for (let i = 0; i < 4; i++) {
        const t = 0.2 + i * 0.17
        const r = 0.09 * Math.sin(Math.min(1, t * 1.05 + 0.02) ** 0.72 * Math.PI) ** 0.62 * (1 - t * 0.52) + 0.013
        b.ring(r, 0.0025, {
          at: [t * 0.32 - 0.16, 0.08 + t * 0.01, 0],
          turn: [0.1 * (i % 2 ? 1 : -1), 0, Math.PI / 2],
          scale: [0.92, 1, 1],
          surface: 'rope',
          sides: 5,
        })
      }
    })
  },
})

defineProp({
  name: 'scroll',
  about: 'A rolled letter with a seal, or a map laid open.',
  tags: ['small', 'item', 'text'],
  variants: ['rolled', 'open'],
  collide: 'box',
  build(b, { variant, color }) {
    const wax = color ?? '#a02f2a'
    if (variant === 'rolled') {
      const turns = 2.6
      const steps = b.level === 0 ? 40 : 14
      const line = Array.from({ length: steps }, (_, i): V2 => {
        const t = i / (steps - 1)
        const r = 0.008 + t * 0.013
        return [Math.cos(t * turns * Math.PI * 2) * r, Math.sin(t * turns * Math.PI * 2) * r]
      })
      b.sheet(
        [-0.13, 0.13].map((x) => line.map(([p, q]): V3 => [x, 0.0215 + q, p])),
        { surface: 'paper', tint: '#eddcb4' },
      )
      b.ring(0.0218, 0.0022, { at: [0, 0.0215, 0], turn: [0, 0, Math.PI / 2], surface: 'silk', tint: wax, segments: 16, sides: 5 })
      b.extrude(ngon(0.0135, 13), 0.005, { at: [0, 0.0215, 0.0235], surface: 'leather', tint: wax, bevel: 0.0014 })
      return
    }
    const [w, h] = [0.46, 0.32]
    const rows = Array.from({ length: 4 }, (_, i) =>
      Array.from({ length: 21 }, (_, j): V3 => {
        const u = (j / 20) * 2 - 1
        const roll = Math.max(0, Math.abs(u) - 0.86) / 0.14
        return [
          (u * w) / 2 - Math.sign(u) * roll * 0.012,
          0.0015 + Math.sin(u * 5) * 0.0015 + 0.0015 + roll ** 1.4 * 0.026,
          (i / 3 - 0.5) * h,
        ]
      }),
    )
    b.sheet(rows, { surface: 'paper', tint: '#eddcb4' })
    b.use({ surface: 'leather', tint: '#5b4636', bevel: 0, wear: 0 })
    // Coast, river, hills, a compass, and an X.
    const y = 0.0055
    const coast = spline(
      [
        [-0.15, y, -0.12],
        [-0.1, y, -0.05],
        [-0.12, y, 0.0],
        [-0.06, y, 0.05],
        [-0.09, y, 0.12],
      ],
      16,
    )
    b.tube(coast, 0.0014, { sides: 4 })
    b.tube(
      spline(
        [
          [0.13, y, -0.11],
          [0.06, y, -0.06],
          [0.04, y, 0.0],
          [-0.02, y, 0.01],
          [-0.07, y, 0.03],
        ],
        14,
      ),
      0.0009,
      { sides: 4, tint: '#3b5d74' },
    )
    for (let i = 0; i < 6; i++)
      b.tube(
        [
          [0.03 + (i % 3) * 0.035, y, 0.06 + Math.floor(i / 3) * 0.03],
          [0.044 + (i % 3) * 0.035, y, 0.036 + Math.floor(i / 3) * 0.03],
          [0.058 + (i % 3) * 0.035, y, 0.06 + Math.floor(i / 3) * 0.03],
        ],
        0.001,
        { sides: 4 },
      )
    for (const s of [-1, 1]) b.box([0.034, 0.0012, 0.005], { at: [0.115, y, -0.03], turn: s * 0.78, tint: wax })
    b.extrude(
      Array.from(
        { length: 16 },
        (_, i): V2 => [Math.sin((i / 8) * Math.PI) * (i % 2 ? 0.006 : 0.024), Math.cos((i / 8) * Math.PI) * (i % 2 ? 0.006 : 0.024)],
      ),
      0.0012,
      { at: [-0.155, y, 0.075], turn: [-Math.PI / 2, 0, 0] },
    )
    b.anchor('text', [0, 0.01, 0], { dir: [0, 1, 0], size: [w * 0.8, h * 0.9] })
  },
})

defineProp({
  name: 'coins',
  about: 'A heap of coins with a few gems, or a tied purse.',
  tags: ['small', 'treasure', 'item'],
  variants: ['heap', 'purse'],
  build(b, { variant, color }) {
    if (variant === 'heap') {
      b.lathe(
        spline2(
          [
            [0.17, 0],
            [0.13, 0.025],
            [0.07, 0.052],
            [0, 0.062],
          ],
          8,
        ),
        { surface: 'gold', tint: '#c9a05a', segments: 18, caps: false, bump: (a, y) => Math.sin(a * 6 + y * 80) * 0.006 },
      )
      coins(b, 0.3, 0.3, 0.05, 90)
      for (let i = 0; i < 5; i++)
        b.poly(
          {
            verts: [
              [0, -0.012, 0],
              [0.012, 0, 0],
              [0, 0, 0.012],
              [-0.012, 0, 0],
              [0, 0, -0.012],
              [0, 0.007, 0],
            ],
            faces: [
              [0, 1, 2],
              [0, 2, 3],
              [0, 3, 4],
              [0, 4, 1],
              [5, 2, 1],
              [5, 3, 2],
              [5, 4, 3],
              [5, 1, 4],
            ],
          },
          {
            at: [Math.cos(i * 1.3) * 0.075, 0.06 - i * 0.004, Math.sin(i * 1.3) * 0.075],
            turn: [i, i * 2, 0],
            surface: 'crystal',
            tint: b.rng.pick(['#d23a4a', '#3a8ad2', '#3ac27a']),
            bevel: 0.001,
          },
        )
      return
    }
    const tint = color ?? b.rng.pick(dyes)
    b.lathe(
      spline2(
        [
          [0.03, 0],
          [0.062, 0.012],
          [0.07, 0.045],
          [0.05, 0.085],
          [0.02, 0.105],
          [0.032, 0.125],
          [0.045, 0.135],
        ],
        18,
      ),
      { surface: 'leather', tint, segments: 24, crease: 180, caps: false, bump: (a, y) => Math.sin(a * 8) * 0.004 * Math.min(1, y * 14) },
    )
    b.ring(0.0225, 0.0035, { at: [0, 0.105, 0], surface: 'rope', sides: 6 })
    b.rope(
      spline(
        [
          [0.022, 0.105, 0],
          [0.05, 0.085, 0.03],
          [0.065, 0.03, 0.055],
          [0.09, 0.005, 0.08],
        ],
        9,
      ),
      0.0026,
    )
    for (let i = 0; i < 5; i++)
      b.cylinder(0.0125, 0.0022, {
        at: [0.07 + (i % 3) * 0.022, 0.0005 + (i > 2 ? 0.0022 : 0), 0.07 + i * 0.008],
        turn: [i > 2 ? 0.12 : 0, i, 0],
        surface: 'gold',
        segments: 14,
        bevel: 0.0005,
      })
  },
})

defineProp({
  name: 'skull',
  about: 'A weathered human-like skull.',
  tags: ['small', 'ruin', 'magic'],
  collide: 'box',
  build(b) {
    b.use({ surface: 'bone', bevel: 0.002 })
    const fine = b.level === 0
    const [rings, columns] = fine ? [40, 60] : b.level === 1 ? [16, 22] : [9, 12]
    const bump = (d: number) => Math.exp(-d * d)
    /** Bone from the crown (t = 0) to the upper teeth (t = 1). The angle runs around the head from the middle of the face. */
    const skin = (t: number, angle: number): V3 => {
      const front = (1 + Math.cos(angle)) / 2
      const crown = Math.sqrt(1 - Math.abs(1 - Math.min(1, t / 0.46)) ** 2.3)
      const jawward = smoothstep(0.5, 1, t)
      const wide = 0.07 * crown * (1 - 0.56 * jawward ** 1.3)
      const ahead = 0.082 * crown * (1 - 0.14 * jawward)
      const behind = 0.098 * crown * (1 - 0.62 * jawward ** 1.6)
      const [c, s] = [Math.cos(angle), Math.sin(angle)]
      // The face ends lower than the back of the head.
      let y = 0.186 - (0.186 - 0.079) * t * (1 - front) - (0.186 - 0.036) * t * front
      let x = Math.sign(s) * Math.abs(s) ** 0.92 * wide
      let z = c > 0 ? c ** 0.86 * ahead : -(Math.abs(c) ** 0.92) * behind
      if (z > -0.02) {
        const side = Math.abs(x)
        const face = smoothstep(-0.01, 0.03, z)
        // Temples pinch in, cheekbones flare out, and the cheek is hollow under them.
        x *= 1 - 0.12 * bump((y - 0.118) / 0.017) * bump((z - 0.03) / 0.03)
        x *= 1 + 0.34 * bump((y - 0.082) / 0.012) * bump((z - 0.036) / 0.034)
        x *= 1 - 0.2 * bump((y - 0.056) / 0.013) * bump((z - 0.03) / 0.03)
        // Brow and the bridge of the nose.
        z += face * 0.0055 * bump((y - 0.124) / 0.008) * smoothstep(0.062, 0.03, side)
        z += face * 0.007 * bump((y - 0.101) / 0.016) * bump(side / 0.008)
        // Sockets, tilted down toward the outside, and the opening of the nose.
        const socket = Math.hypot((side - 0.0305) / 0.0185, (y - 0.1035 + (side - 0.03) * 0.22) / 0.0155)
        z -= face * 0.036 * smoothstep(1.12, 0.62, socket)
        const nose = Math.hypot(side / (0.0065 + 0.007 * smoothstep(0.09, 0.07, y)), (y - 0.0775) / 0.0135)
        z -= face * 0.024 * smoothstep(1.15, 0.7, nose)
        // The bone over the teeth stands out a little.
        z += face * 0.004 * bump((y - 0.047) / 0.01) * bump(side / 0.03)
      }
      y += 0.003 * bump((t - 0.2) / 0.2) * front
      return [x, y, z]
    }
    const rows = Array.from({ length: rings + 1 }, (_, i) =>
      Array.from({ length: columns }, (_, j) => {
        // Columns crowd toward the face, where the detail is.
        const u = (j / columns) * 2 - 1
        return skin(Math.max(0.004, i / rings), Math.sign(u) * Math.abs(u) ** 1.45 * Math.PI)
      }),
    )
    // Upside down, so that columns x rows point outward.
    b.grid([...rows].reverse(), { closed: true, crease: 180 })
    // The underside.
    const rim = rows[rings]
    b.grid([rim.map((): V3 => [0, 0.066, 0.004]), rim], { closed: true, crease: 40 })
    // Shadow fills the holes.
    b.use({ surface: 'ash', tint: '#15100c', bevel: 0, wear: 0 }, () => {
      for (const s of [-1, 1]) b.ball(0.0165, { at: [s * 0.0285, 0.102, 0.0255], segments: 14, squash: 0.85 })
      b.ball(0.0105, { at: [0, 0.075, 0.0395], segments: 10, squash: 1.2 })
    })
    for (let i = 0; i < 10; i++) {
      const a = (i - 4.5) * 0.235
      const [x, z] = [Math.sin(a) * 0.0285, 0.0425 + Math.cos(a) * 0.0285]
      const big = i > 2 && i < 7 ? 1.15 : 1
      b.box([0.0062 * big, 0.0125, 0.0055], { at: [x, 0.0325, z], turn: a, top: [1, 1.2], bevel: 0.0018, tint: '#f6eedb' })
      b.box([0.0055, 0.011, 0.005], { at: [x * 0.95, 0.0225, z - 0.0015], turn: a, bevel: 0.0016, tint: '#f3e8d0' })
    }
    // Lower jaw: a curved bar with a broad upright plate at each end.
    const jaw = spline(
      [
        [-0.0425, 0.034, 0.012],
        [-0.038, 0.02, 0.035],
        [-0.025, 0.0115, 0.0585],
        [0, 0.0095, 0.0715],
        [0.025, 0.0115, 0.0585],
        [0.038, 0.02, 0.035],
        [0.0425, 0.034, 0.012],
      ],
      fine ? 24 : 8,
    )
    b.sweep(jaw, roundRect(0.0095, 0.019, 0.004, fine ? 3 : 1), { up: [0, 1, 0.1] })
    const plate: V2[] = [
      [0.018, 0.028],
      [0.016, 0.05],
      [0.02, 0.071],
      [0.012, 0.077],
      [0.005, 0.066],
      [-0.006, 0.079],
      [-0.013, 0.072],
      [-0.011, 0.045],
      [-0.006, 0.026],
      [0.006, 0.021],
    ]
    for (const s of [-1, 1])
      b.extrude(plate, 0.0058, { at: [s * 0.0435, 0, 0.011], turn: [0, -Math.PI / 2 + s * 0.12, 0], bevel: 0.0022, crease: 50 })
  },
})

defineProp({
  name: 'hourglass',
  about: 'Sand running between two bulbs in a wooden frame.',
  tags: ['small', 'home', 'magic', 'item'],
  collide: 'cylinder',
  build(b, { color }) {
    b.use({ surface: 'wood-dark', bevel: 0.002 })
    for (const y of [0, 0.19])
      b.lathe(
        [
          [0.056, y],
          [0.06, y + 0.004],
          [0.06, y + 0.012],
          [0.052, y + 0.017],
        ],
        { segments: 24 },
      )
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.78
      b.lathe(
        spline2(
          [
            [0.0048, 0.014],
            [0.0065, 0.05],
            [0.0035, 0.07],
            [0.0075, 0.102],
            [0.0035, 0.134],
            [0.0065, 0.154],
            [0.0048, 0.192],
          ],
          18,
        ),
        { at: [Math.cos(a) * 0.047, 0, Math.sin(a) * 0.047], segments: 9 },
      )
    }
    const sand = color ?? '#e8c070'
    b.lathe(
      spline2(
        [
          [0.02, 0.018],
          [0.032, 0.03],
          [0.034, 0.055],
          [0.006, 0.1025],
        ],
        14,
      ),
      { surface: 'glass', tint: '#cfe0dc', segments: 20, caps: false, wear: 0 },
    )
    b.lathe(
      spline2(
        [
          [0.006, 0.1025],
          [0.034, 0.15],
          [0.032, 0.177],
          [0.02, 0.189],
        ],
        14,
      ),
      { surface: 'glass', tint: '#cfe0dc', segments: 20, caps: false, wear: 0 },
    )
    b.lathe(
      [
        [0.0325, 0.027],
        [0.0352, 0.045],
        [0.0352, 0.053],
        [0.03, 0.055],
      ],
      { surface: 'sand', tint: sand, segments: 20, caps: false, bevel: 0 },
    )
    b.lathe(
      [
        [0.012, 0.112],
        [0.0305, 0.142],
        [0.0352, 0.152],
      ],
      { surface: 'sand', tint: sand, segments: 20, caps: false, bevel: 0 },
    )
    b.ring(0.0085, 0.003, { at: [0, 0.1025, 0], surface: 'gold', sides: 6, segments: 14 })
  },
})

defineProp({
  name: 'orb',
  about: 'A crystal ball held by three claws.',
  tags: ['small', 'magic', 'light', 'item'],
  collide: 'cylinder',
  build(b, { color }) {
    const tint = color ?? b.rng.pick(['#8fd0ff', '#c79bff', '#9dffc4'])
    b.use({ surface: b.rng.pick(['bronze', 'gold']), bevel: 0.0015 })
    b.lathe(
      spline2(
        [
          [0.062, 0],
          [0.066, 0.006],
          [0.05, 0.018],
          [0.026, 0.026],
          [0.03, 0.036],
          [0.018, 0.044],
        ],
        14,
      ),
      { segments: 22 },
    )
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5
      const p = (r: number, y: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r]
      b.tube(spline([p(0.018, 0.034), p(0.055, 0.045), p(0.082, 0.085), p(0.082, 0.12), p(0.066, 0.143)], 12), (t) => 0.0065 - t * 0.0045, {
        sides: 7,
      })
      b.ball(0.009, { at: p(0.062, 0.006) })
    }
    b.ball(0.072, { at: [0, 0.118, 0], surface: 'crystal', tint, glow: 0.22, segments: 26, wear: 0 })
    b.anchor('light', [0, 0.118, 0], { color: tint, power: 0.12 })
  },
})

defineProp({
  name: 'kettle',
  about: 'A round kettle or a clay teapot with two cups.',
  tags: ['small', 'home', 'food'],
  variants: ['iron', 'clay'],
  build(b, { variant, color }) {
    const clay = variant === 'clay'
    b.use(
      clay
        ? { surface: 'ceramic', tint: color ?? b.rng.pick(['#9fb5aa', '#d9c4a8', '#8fa3ba', '#c98a62']), bevel: 0.0015 }
        : { surface: 'iron', bevel: 0.0015 },
    )
    b.lathe(
      spline2(
        [
          [0.045, 0],
          [0.07, 0.012],
          [0.082, 0.05],
          [0.066, 0.09],
          [0.036, 0.106],
        ],
        16,
      ),
      { segments: 24, crease: 50 },
    )
    b.lathe(
      spline2(
        [
          [0.038, 0.104],
          [0.036, 0.111],
          [0.012, 0.12],
          [0.006, 0.126],
          [0.012, 0.134],
          [0.001, 0.141],
        ],
        12,
      ),
      { segments: 18 },
    )
    b.tube(
      spline(
        [
          [0.068, 0.04, 0],
          [0.105, 0.055, 0],
          [0.118, 0.088, 0],
          [0.138, 0.104, 0],
        ],
        9,
      ),
      (t) => 0.014 - t * 0.0065,
      { sides: 10, crease: 70 },
    )
    if (clay) {
      b.sweep(
        spline(
          [
            [-0.062, 0.088, 0],
            [-0.105, 0.098, 0],
            [-0.118, 0.06, 0],
            [-0.077, 0.032, 0],
          ],
          11,
        ),
        ngon(0.0065, 8),
        {},
      )
      for (const [x, z] of [
        [0.03, 0.15],
        [0.15, 0.12],
      ])
        vessel(
          b,
          spline2(
            [
              [0.016, 0],
              [0.028, 0.01],
              [0.033, 0.036],
            ],
            8,
          ),
          { at: [x, 0, z], wall: 0.003, deep: 0.8, segments: 18 },
        )
    } else {
      b.tube(
        Array.from({ length: 13 }, (_, i): V3 => [Math.cos((i / 12) * Math.PI) * 0.06, 0.09 + Math.sin((i / 12) * Math.PI) * 0.095, 0]),
        0.0042,
        { sides: 6 },
      )
      b.tube(
        [
          [-0.022, 0.184, 0],
          [0.022, 0.184, 0],
        ],
        0.0085,
        { surface: 'wood', sides: 8 },
      )
    }
    b.anchor('smoke', [0.14, 0.11, 0], { power: 0.04 })
  },
})

defineProp({
  name: 'key',
  about: 'An ornate old key.',
  tags: ['small', 'item', 'metal'],
  collide: 'box',
  build(b) {
    b.group({ at: [0, 0.006, 0], turn: [-Math.PI / 2, 0, 0], scale: 1 }, () => {
      b.use({ surface: b.rng.pick(['iron', 'gold', 'bronze']), bevel: 0.001 })
      b.tube(
        [
          [0, 0.07, 0],
          [0, -0.055, 0],
        ],
        0.0045,
        { sides: 9 },
      )
      for (const y of [0.055, 0.045, -0.02]) b.ring(0.0058, 0.0022, { at: [0, y, 0], sides: 6, segments: 12 })
      for (let i = 0; i < 3; i++) {
        const a = Math.PI / 2 + (i - 1) * 1.9
        b.ring(0.0135, 0.0033, {
          at: [Math.cos(a) * 0.0155, 0.088 + Math.sin(a) * 0.0145, 0],
          turn: [Math.PI / 2, 0, 0],
          sides: 7,
          segments: 16,
        })
      }
      b.extrude(
        [
          [0, 0],
          [0.026, 0],
          [0.026, 0.01],
          [0.017, 0.01],
          [0.017, 0.016],
          [0.026, 0.016],
          [0.026, 0.028],
          [0, 0.028],
        ],
        0.005,
        { at: [0.002, -0.053, 0], bevel: 0.0008 },
      )
    })
  },
})

defineProp({
  name: 'writing-set',
  about: 'An ink pot, a quill, and a half-written page.',
  tags: ['small', 'home', 'text'],
  build(b) {
    const page = Array.from({ length: 5 }, (_, i) =>
      Array.from(
        { length: 5 },
        (_, j): V3 => [(j / 4 - 0.5) * 0.2, 0.002 + (i === 0 && j > 2 ? 0.012 * (j - 2) : 0), (i / 4 - 0.5) * 0.28],
      ),
    )
    b.sheet(page, { surface: 'paper', turn: 0.12, at: [-0.04, 0, 0.02] })
    b.group({ at: [-0.04, 0.0035, 0.02], turn: 0.12 }, () => {
      b.use({ surface: 'leather', tint: '#2a2320', bevel: 0, wear: 0 })
      for (let i = 0; i < 8; i++) b.box([b.rng.range(0.1, 0.155), 0.0008, 0.0032], { at: [-0.01, 0, -0.095 + i * 0.018] })
    })
    b.use({ surface: 'glass', tint: '#4a5a74', bevel: 0.0015 })
    b.lathe(
      spline2(
        [
          [0.024, 0],
          [0.028, 0.006],
          [0.026, 0.026],
          [0.013, 0.034],
          [0.012, 0.041],
          [0.016, 0.044],
        ],
        12,
      ),
      { at: [0.12, 0, -0.08], segments: 16 },
    )
    const base: V3 = [0.12, 0.03, -0.08]
    const tip: V3 = [0.2, 0.24, -0.12]
    b.tube([base, mix3(base, tip, 0.5), tip], (t) => 0.0018 - t * 0.0012, { surface: 'bone', sides: 5 })
    const vane = (s: number) =>
      Array.from({ length: 11 }, (_, i): V3[] => {
        const t = 0.28 + (i / 10) * 0.74
        const c = mix3(base, tip, t)
        const w = 0.02 * Math.sin(Math.min(1, (t - 0.26) * 1.34) * Math.PI) ** 0.6
        return [c, [c[0] + w * 0.35 * s, c[1] - w * 0.35, c[2] + w * s]]
      })
    for (const s of [-1, 1]) b.sheet(vane(s), { surface: 'paper', tint: '#f4f1e8' })
  },
})
