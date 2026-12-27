import type { Builder } from '../geo/builder.ts'
import { roundRect, spline, type V2, type V3 } from '../geo/shapes.ts'
import { defineProp } from './define.ts'

// For modern, industrial, and science-fiction settings.

const coats = ['#c8752a', '#3f6f8a', '#8a9a4a', '#b5402f', '#d2b13a', '#6a7078'] as const
const SCREEN = '#7fe0ff'

/** Diagonal warning stripes on a flat panel facing +Z. */
function hazard(b: Builder, at: V3, w: number, h: number) {
  b.box([w, h, 0.004], { at, surface: 'paint', tint: '#e0b02e', bevel: 0.001 })
  const n = Math.round(w / (h * 1.1))
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - 0.5) * w
    const s = (w / n) * 0.25
    b.extrude(
      [
        [x - s - h * 0.25, -h / 2],
        [x + s - h * 0.25, -h / 2],
        [x + s + h * 0.25, h / 2],
        [x - s + h * 0.25, h / 2],
      ].map(([p, q]): V2 => [Math.max(-w / 2, Math.min(w / 2, p)), q]),
      0.002,
      { at: [at[0], at[1], at[2] + 0.0025], surface: 'paint', tint: '#26262a', bevel: 0 },
    )
  }
}

defineProp({
  name: 'steel-drum',
  about: 'A ribbed metal drum, sealed or open and burning.',
  tags: ['industrial', 'container', 'metal'],
  variants: ['sealed', 'fire'],
  collide: 'cylinder',
  build(b, { variant, color }) {
    const tint = color ?? b.rng.pick(coats)
    const [r, h] = [0.29, 0.88]
    b.use({ surface: 'paint', tint, bevel: 0.003 })
    const line: V2[] = [
      [r + 0.008, 0],
      [r + 0.012, 0.012],
      [r, 0.024],
    ]
    for (const y of [0.3, 0.59]) line.push([r, y - 0.026], [r + 0.013, y - 0.009], [r + 0.013, y + 0.009], [r, y + 0.026])
    line.push([r, h - 0.024], [r + 0.012, h - 0.012], [r + 0.008, h])
    if (variant === 'fire') {
      b.lathe([...line, [r - 0.012, h - 0.004], [r - 0.012, h - 0.24]], { segments: 30, crease: 40, caps: false })
      b.lathe(
        [
          [r - 0.013, h - 0.2],
          [0, h - 0.18],
        ],
        { surface: 'ash', caps: false, segments: 20 },
      )
      for (let i = 0; i < 9; i++)
        b.log(
          [
            [Math.cos(i * 2.4) * 0.17, h - 0.2, Math.sin(i * 2.4) * 0.17],
            [Math.cos(i * 2.4 + 2) * 0.14, h - 0.03 + (i % 3) * 0.05, Math.sin(i * 2.4 + 2) * 0.14],
          ],
          0.026,
          { surface: 'wood-dark', tint: '#6a5a50' },
        )
      for (let i = 0; i < 9; i++)
        b.stone([0.07, 0.05, 0.07], {
          at: [Math.cos(i * 2.4) * 0.05 * Math.sqrt(i), h - 0.16, Math.sin(i * 2.4) * 0.05 * Math.sqrt(i)],
          surface: 'basalt',
          tint: '#ff7a2a',
          glow: 0.45,
          cuts: 6,
        })
      b.anchor('flame', [0, h - 0.06, 0], { power: 0.6 })
      b.anchor('light', [0, h + 0.25, 0], { color: '#ff9a4a', power: 6 })
      b.anchor('smoke', [0, h + 0.5, 0], { power: 0.6 })
      return
    }
    b.lathe(line, { segments: 30, crease: 40, caps: false })
    b.lathe(
      [
        [r + 0.004, h - 0.012],
        [r - 0.012, h - 0.014],
        [r - 0.02, h - 0.008],
        [0, h - 0.008],
      ],
      { segments: 30, caps: false },
    )
    b.cylinder(0.034, 0.016, { at: [0.17, h - 0.009, 0], surface: 'steel', segments: 12 })
    b.cylinder(0.02, 0.013, { at: [-0.19, h - 0.009, 0.04], surface: 'steel', segments: 10 })
    // A painted band and label.
    b.lathe(
      [
        [r + 0.0015, 0.36],
        [r + 0.0015, 0.53],
      ],
      { segments: 30, caps: false, surface: 'paint', tint: '#e8e4da', bevel: 0 },
    )
    b.group({ at: [0, 0.445, 0] }, () =>
      b.grid(
        [-0.062, 0.062].map((y) =>
          Array.from({ length: 7 }, (_, i): V3 => {
            const a = Math.PI * (0.38 + (0.24 * i) / 6)
            return [-Math.cos(a) * (r + 0.003), y, Math.sin(a) * (r + 0.003)]
          }),
        ),
        { surface: 'paint', tint: '#d2a52e', crease: 180 },
      ),
    )
  },
})

defineProp({
  name: 'cargo-crate',
  about: 'A reinforced shipping case with latches and lights.',
  tags: ['industrial', 'container', 'sci-fi'],
  variants: ['small', 'long'],
  build(b, { variant, color }) {
    const tint = color ?? b.rng.pick(coats)
    const [w, h, d] = variant === 'long' ? [1.9, 0.72, 0.8] : [0.95, 0.72, 0.8]
    b.use({ surface: 'paint', tint, bevel: 0.012 })
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        b.box([0.14, 0.07, 0.14], { at: [x * (w / 2 - 0.12), 0, z * (d / 2 - 0.12)], from: 'base', surface: 'rubber', tint: '#ffffff' })
    b.box([w - 0.06, h - 0.16, d - 0.06], { at: [0, 0.1, 0], from: 'base' })
    b.box([w - 0.03, 0.17, d - 0.03], { at: [0, h - 0.09, 0], from: 'base', top: [0.95, 0.93] })
    b.box([w - 0.05, 0.016, d - 0.05], { at: [0, h - 0.098, 0], surface: 'rubber', tint: '#ffffff', bevel: 0.002 })
    // Corner guards.
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        b.box([0.1, h - 0.18, 0.1], {
          at: [x * (w / 2 - 0.045), 0.08, z * (d / 2 - 0.045)],
          from: 'base',
          surface: 'plate',
          tint: '#d9dbde',
          bevel: 0.014,
        })
        b.box([0.12, 0.1, 0.12], {
          at: [x * (w / 2 - 0.05), h - 0.05, z * (d / 2 - 0.05)],
          from: 'base',
          surface: 'plate',
          tint: '#d9dbde',
          top: [0.8, 0.8],
          bevel: 0.014,
        })
      }
    const bays = variant === 'long' ? 3 : 1
    for (const s of [0, Math.PI])
      b.group({ turn: s }, () => {
        for (let i = 0; i < bays; i++) {
          const x = (i - (bays - 1) / 2) * 0.56
          b.extrude(roundRect(0.5, 0.34, 0.05), 0.014, { at: [x, 0.35, d / 2 - 0.03], bevel: 0.005 })
          for (let k = 0; k < 4; k++) b.box([0.4, 0.018, 0.012], { at: [x, 0.25 + k * 0.065, d / 2 - 0.02], bevel: 0.004 })
          b.box([0.1, 0.1, 0.035], { at: [x, h - 0.1, d / 2 - 0.015], surface: 'steel', tint: '#c9ccd0', bevel: 0.006 })
          b.box([0.06, 0.035, 0.02], { at: [x, h - 0.125, d / 2 + 0.006], surface: 'steel', bevel: 0.004 })
        }
      })
    for (const s of [-1, 1])
      b.group({ turn: (s * Math.PI) / 2 }, () => {
        b.tube(
          spline(
            [
              [-0.13, 0.42, w / 2 - 0.02],
              [-0.12, 0.42, w / 2 + 0.035],
              [0.12, 0.42, w / 2 + 0.035],
              [0.13, 0.42, w / 2 - 0.02],
            ],
            10,
          ),
          0.011,
          { surface: 'rubber', tint: '#ffffff' },
        )
      })
    hazard(b, [0, h - 0.018, d / 2 - 0.035], bays * 0.4, 0.05)
    b.box([0.12, 0.012, 0.012], { at: [w / 2 - 0.2, 0.15, d / 2 - 0.028], surface: 'glass', tint: SCREEN, glow: 0.35, bevel: 0.002 })
  },
})

defineProp({
  name: 'console',
  about: 'A control desk with a sloping panel, a lit screen, and switches.',
  tags: ['industrial', 'sci-fi', 'light', 'interact'],
  build(b, { color }) {
    const glow = color ?? SCREEN
    b.use({ surface: 'paint', tint: '#8d949c', bevel: 0.012 })
    // Side profile, then the same shape between the two ends.
    const side: V2[] = [
      [-0.3, 0],
      [0.26, 0],
      [0.26, 0.09],
      [0.2, 0.12],
      [0.2, 0.62],
      [0.34, 0.76],
      [0.34, 0.82],
      [0.02, 1.02],
      [-0.06, 1.46],
      [-0.18, 1.5],
      [-0.3, 1.42],
    ]
    b.extrude(side, 1.2, { turn: -Math.PI / 2, crease: 25 })
    for (const s of [-1, 1])
      b.extrude(
        side.map(([x, y]): V2 => [x * 1.05, y * 1.012]),
        0.06,
        { at: [s * 0.63, 0, 0], turn: -Math.PI / 2, surface: 'plate', tint: '#cfd3d8', crease: 25 },
      )
    // Screen.
    b.group({ at: [0, 1.24, 0.0], turn: [-0.18, 0, 0] }, () => {
      b.extrude(roundRect(1.02, 0.4, 0.03), 0.03, { surface: 'rubber', tint: '#ffffff', bevel: 0.008 })
      b.extrude(roundRect(0.94, 0.33, 0.02), 0.006, { at: [0, 0, 0.0145], surface: 'glass', tint: '#12343f', glow: 0.12, bevel: 0.002 })
      b.use({ surface: 'glass', tint: glow, glow: 0.42, bevel: 0 })
      b.tube(
        Array.from(
          { length: 34 },
          (_, i): V3 => [-0.42 + i * 0.0155, 0.02 + Math.sin(i * 0.8) * 0.05 * Math.exp(-(((i - 17) / 8) ** 2)) * 1.8, 0.0185],
        ),
        0.0025,
        { sides: 4 },
      )
      for (let i = 0; i < 9; i++) b.box([0.022, b.rng.range(0.03, 0.17), 0.002], { at: [0.18 + i * 0.03, -0.12, 0.0185], from: 'base' })
      for (let i = 0; i < 4; i++) b.box([b.rng.range(0.08, 0.22), 0.007, 0.002], { at: [-0.32, -0.07 - i * 0.022, 0.0185] })
    })
    // Keys and dials on the slope.
    b.group({ at: [0, 0.92, 0.18], turn: [-Math.PI / 2 + 0.56, 0, 0] }, () => {
      b.extrude(roundRect(1.08, 0.3, 0.02), 0.012, { surface: 'rubber', tint: '#ffffff', bevel: 0.004 })
      for (let i = 0; i < 12; i++)
        for (let j = 0; j < 4; j++)
          b.box([0.032, 0.028, 0.014], {
            at: [-0.44 + i * 0.041, -0.08 + j * 0.038, 0.01],
            surface: 'paint',
            tint: (i * 7 + j * 3) % 11 === 0 ? '#d2703a' : '#c9ccd0',
            bevel: 0.004,
          })
      for (let i = 0; i < 3; i++)
        b.group({ at: [0.2 + i * 0.1, 0.05, 0.006], turn: [Math.PI / 2, 0, 0] }, () => {
          b.cylinder(0.031, 0.012, { surface: 'steel', segments: 18, bevel: 0.002 })
          b.cylinder(0.02, 0.026, { surface: 'rubber', tint: '#ffffff', segments: 12, bevel: 0.003 })
        })
      for (let i = 0; i < 6; i++)
        b.ball(0.0085, {
          at: [0.17 + i * 0.045, -0.06, 0.008],
          surface: 'glass',
          tint: ['#ff5a4a', '#ffc04a', '#6be07a'][i % 3],
          glow: 0.4,
        })
      b.tube(
        [
          [0.45, -0.02, 0.005],
          [0.45, -0.02, 0.075],
        ],
        0.006,
        { surface: 'steel' },
      )
      b.ball(0.017, { at: [0.45, -0.02, 0.083], surface: 'paint', tint: '#b5402f' })
    })
    for (let i = 0; i < 6; i++)
      b.box([0.8, 0.016, 0.01], { at: [0, 0.22 + i * 0.055, 0.202], surface: 'rubber', tint: '#ffffff', bevel: 0.003 })
    b.anchor('light', [0, 1.24, 0.35], { color: glow, power: 0.25 })
    b.anchor('text', [0, 1.24, 0.03], { dir: [0, 0.18, 1], size: [0.94, 0.33], name: 'screen' })
    b.anchor('interact', [0, 0, 0.85], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'floodlight',
  about: 'A pair of work lights on a tripod.',
  tags: ['industrial', 'light'],
  collide: 'cylinder',
  build(b, { color }) {
    b.use({ surface: 'paint', tint: '#d2a52e', bevel: 0.004 })
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 6
      b.tube(
        [
          [Math.cos(a) * 0.52, 0.02, Math.sin(a) * 0.52],
          [Math.cos(a) * 0.05, 0.92, Math.sin(a) * 0.05],
        ],
        0.015,
      )
      b.tube(
        [
          [Math.cos(a) * 0.3, 0.45, Math.sin(a) * 0.3],
          [0, 0.5, 0],
        ],
        0.008,
      )
      b.ball(0.026, { at: [Math.cos(a) * 0.52, 0.022, Math.sin(a) * 0.52], surface: 'rubber', tint: '#ffffff' })
    }
    b.tube(
      [
        [0, 0.45, 0],
        [0, 1.0, 0],
      ],
      0.025,
    )
    b.tube(
      [
        [0, 0.95, 0],
        [0, 1.72, 0],
      ],
      0.017,
      { surface: 'steel' },
    )
    b.cylinder(0.034, 0.05, { at: [0, 0.97, 0], surface: 'rubber', tint: '#ffffff' })
    b.box([0.78, 0.035, 0.035], { at: [0, 1.73, 0] })
    for (const s of [-1, 1])
      b.group({ at: [s * 0.24, 1.9, 0.02], turn: [0.16, s * 0.16, 0] }, () => {
        b.tube(
          [
            [-0.165, 0, 0],
            [-0.165, -0.15, 0],
            [0.165, -0.15, 0],
            [0.165, 0, 0],
          ],
          0.009,
          { surface: 'steel' },
        )
        b.extrude(roundRect(0.3, 0.22, 0.025), 0.07, { surface: 'paint', tint: '#3a3c40', bevel: 0.01 })
        for (let i = 0; i < 6; i++)
          b.box([0.26, 0.012, 0.05], { at: [0, (i - 2.5) * 0.034, -0.055], surface: 'paint', tint: '#3a3c40', bevel: 0.003 })
        b.extrude(roundRect(0.26, 0.18, 0.018), 0.006, {
          at: [0, 0, 0.0355],
          surface: 'glass',
          tint: color ?? '#fff2d6',
          glow: 0.8,
          bevel: 0.002,
        })
        for (const x of [-0.08, 0, 0.08])
          b.tube(
            [
              [x, -0.1, 0.044],
              [x, 0.1, 0.044],
            ],
            0.003,
            { surface: 'steel', sides: 5 },
          )
        b.anchor('light', [0, 0, 0.12], { color: color ?? '#fff2d6', power: 20, dir: [0, 0, 1] })
      })
    b.tube(
      spline(
        [
          [0, 1.7, -0.02],
          [0.05, 1.2, -0.05],
          [0.03, 0.6, -0.06],
          [0.2, 0.05, -0.12],
          [0.5, 0.012, -0.3],
          [0.75, 0.012, -0.2],
        ],
        20,
      ),
      0.007,
      { surface: 'rubber', tint: '#ffffff', sides: 6 },
    )
  },
})

defineProp({
  name: 'barrier',
  about: 'A concrete road barrier, or a striped sawhorse with a lamp.',
  tags: ['industrial', 'street', 'wall'],
  variants: ['concrete', 'sawhorse'],
  build(b, { variant, length }) {
    if (variant === 'concrete') {
      const l = length ?? 2
      b.use({ surface: 'concrete', bevel: 0.016 })
      b.extrude(
        [
          [-0.3, 0],
          [0.3, 0],
          [0.3, 0.08],
          [0.15, 0.3],
          [0.085, 0.86],
          [-0.085, 0.86],
          [-0.15, 0.3],
          [-0.3, 0.08],
        ],
        l,
        { turn: Math.PI / 2, crease: 20 },
      )
      for (const s of [-1, 1]) {
        b.box([0.24, 0.07, 0.04], { at: [s * l * 0.27, 0.035, 0.29], surface: 'concrete', tint: '#5a5852' })
        b.tube(
          [
            [s * l * 0.3, 0.85, 0],
            [s * l * 0.3, 0.92, 0],
            [s * l * 0.3 + 0.12, 0.92, 0],
            [s * l * 0.3 + 0.12, 0.85, 0],
          ],
          0.009,
          { surface: 'iron', sides: 6 },
        )
      }
      b.group({ at: [0, 0.6, 0.108], turn: [-0.115, 0, 0] }, () => hazard(b, [0, 0, 0.004], l * 0.8, 0.14))
      return
    }
    b.use({ surface: 'paint', tint: '#e4e1d8', bevel: 0.006 })
    for (const s of [-1, 1])
      for (const z of [-1, 1]) b.beam([s * 0.72, 0, z * 0.26], [s * 0.68, 1.02, z * 0.02], 0.055, 0.03, { front: [0, 0, 1] })
    for (const [y, h] of [
      [0.9, 0.2],
      [0.5, 0.15],
    ] as V2[]) {
      b.box([1.7, h, 0.028], { at: [0, y, 0.07] })
      for (let i = 0; i < 6; i++)
        b.extrude(
          [
            [-0.06, -h / 2],
            [0.06, -h / 2],
            [0.06 + h * 0.6, h / 2],
            [-0.06 + h * 0.6, h / 2],
          ].map(([x, q]): V2 => [Math.min(0.849, Math.max(-0.849, x + (i - 2.7) * 0.29)), q]),
          0.003,
          { at: [0, y, 0.0855], tint: '#c8502a', bevel: 0 },
        )
    }
    b.cylinder(0.055, 0.03, { at: [0.62, 1.0, 0.07], surface: 'rubber', tint: '#ffffff', segments: 14 })
    b.ball(0.055, { at: [0.62, 1.07, 0.07], surface: 'glass', tint: '#ff9a2e', glow: 0.45, squash: 1.1 })
    b.anchor('light', [0.62, 1.08, 0.07], { color: '#ff9a2e', power: 0.5 })
  },
})

defineProp({
  name: 'pipe-stack',
  about: 'Pipes stacked between chocks, or a run of pipework with a valve.',
  tags: ['industrial', 'metal'],
  variants: ['stack', 'valve'],
  collide: 'pieces',
  build(b, { variant, length, color }) {
    if (variant === 'valve') {
      const tint = color ?? b.rng.pick(coats)
      b.use({ surface: 'paint', tint, bevel: 0.004 })
      const flange = (at: V3, turn: V3, r = 0.115) =>
        b.group({ at, turn }, () => {
          b.lathe(
            [
              [r * 1.45, -0.022],
              [r * 1.45, 0.022],
            ],
            { segments: 22, bevel: 0.004 },
          )
          for (let i = 0; i < 8; i++)
            b.lathe(
              [
                [0.013, -0.034],
                [0.013, 0.034],
              ],
              { at: [Math.cos(i * 0.785) * r * 1.24, 0, Math.sin(i * 0.785) * r * 1.24], segments: 6, surface: 'steel', tint: '#ffffff' },
            )
        })
      const main = spline(
        [
          [-0.95, 0, 0],
          [-0.95, 0.45, 0],
          [-0.93, 0.66, 0],
          [-0.8, 0.8, 0],
          [-0.55, 0.82, 0],
          [0.55, 0.82, 0],
          [0.8, 0.8, 0],
          [0.93, 0.66, 0],
          [0.95, 0.45, 0],
          [0.95, 0, 0],
        ],
        44,
      )
      b.piece('metal', () => b.tube(main, 0.1, { sides: 18 }), { anchored: true })
      for (const x of [-0.95, 0.95]) flange([x, 0.03, 0], [0, 0, 0])
      for (const x of [-0.27, 0.27]) flange([x, 0.82, 0], [0, 0, Math.PI / 2])
      b.piece('metal', () => {
        b.ball(0.17, { at: [0, 0.82, 0] })
        b.cylinder(0.06, 0.24, { at: [0, 0.94, 0], segments: 16 })
        b.cylinder(0.078, 0.05, { at: [0, 1.12, 0], segments: 6, surface: 'steel', tint: '#ffffff' })
        b.tube(
          [
            [0, 1.15, 0],
            [0, 1.33, 0],
          ],
          0.014,
          { surface: 'steel', tint: '#ffffff' },
        )
        b.ring(0.17, 0.014, { at: [0, 1.3, 0], tint: '#b5402f' })
        for (let i = 0; i < 4; i++)
          b.tube(
            [
              [0, 1.3, 0],
              [Math.cos(i * 1.57) * 0.168, 1.3, Math.sin(i * 1.57) * 0.168],
            ],
            0.0095,
            { tint: '#b5402f' },
          )
      })
      b.group({ at: [0.42, 0.93, 0] }, () => {
        b.tube(
          [
            [0, 0, 0],
            [0, 0.1, 0],
          ],
          0.012,
          { surface: 'bronze', tint: '#ffffff' },
        )
        b.group({ at: [0, 0.16, 0.0], turn: [Math.PI / 2, 0, 0] }, () => {
          b.lathe(
            [
              [0.062, -0.025],
              [0.066, 0.018],
              [0.058, 0.024],
            ],
            { surface: 'bronze', tint: '#ffffff', segments: 22 },
          )
          b.cylinder(0.054, 0.002, { at: [0, 0.023, 0], surface: 'paper', tint: '#ffffff', segments: 20, bevel: 0 })
          b.box([0.003, 0.002, 0.045], { at: [0.008, 0.027, 0.012], turn: 0.5, surface: 'rubber', tint: '#b5402f', bevel: 0 })
        })
      })
      b.anchor('interact', [0, 0, 0.7], { dir: [0, 0, -1] })
      b.anchor('smoke', [0.27, 0.95, 0], { name: 'leak' })
      return
    }
    const l = length ?? 2.6
    const r = 0.17
    let n = 5
    let y = r + 0.08
    b.use({ surface: 'steel', bevel: 0.003 })
    const tint = color ?? b.rng.pick(['#b8a08a', '#8f9ba3', '#c2b8a8'])
    for (let row = 0; row < 3; row++, n--, y += r * 1.735)
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * r * 2.01
        const shift = b.rng.range(-0.08, 0.08)
        b.piece('metal', () =>
          b.group({ at: [x, y, shift - l / 2], turn: [Math.PI / 2, 0, 0] }, () =>
            b.lathe(
              [
                [r - 0.022, 0.01],
                [r - 0.018, 0],
                [r, 0.004],
                [r, l],
                [r - 0.018, l + 0.004],
                [r - 0.022, l - 0.01],
                [r - 0.022, 0.01],
              ],
              { segments: 22, caps: false, crease: 40, tint },
            ),
          ),
        )
      }
    for (const z of [-0.36, 0.36]) {
      b.piece('wood', () => b.box([r * 11.4, 0.08, 0.12], { at: [0, 0.04, z * l], surface: 'wood', tint: '#ffffff' }), { anchored: true })
      for (const s of [-1, 1])
        b.piece('wood', () =>
          b.extrude(
            [
              [0, 0],
              [0.16, 0],
              [0, 0.16],
            ].map(([p, q]): V2 => [p * s, q]),
            0.1,
            { at: [s * r * 5.05, 0.08, z * l], surface: 'wood', tint: '#ffffff' },
          ),
        )
    }
  },
})

/** Outline of a gear with trapezoid teeth. */
export function gear(radius: number, teeth: number, depth = 0.16): V2[] {
  const inner = radius * (1 - depth)
  return Array.from({ length: teeth }, (_, i) => {
    const at = (t: number, r: number): V2 => [Math.cos(((i + t) / teeth) * Math.PI * 2) * r, Math.sin(((i + t) / teeth) * Math.PI * 2) * r]
    return [at(0, inner), at(0.24, inner), at(0.36, radius), at(0.64, radius), at(0.76, inner)]
  }).flat()
}

defineProp({
  name: 'gears',
  about: 'Meshed gears on a stand, for mills, clocks, and machines.',
  tags: ['industrial', 'metal', 'machine'],
  build(b) {
    b.use({ surface: 'wood', bevel: 0.01 })
    for (const s of [-1, 1]) {
      b.piece('wood', () => b.box([0.12, 1.7, 0.12], { at: [s * 0.78, 0, -0.18], from: 'base' }), { anchored: true })
      b.piece('wood', () => b.box([0.14, 0.12, 0.8], { at: [s * 0.78, 0, 0], from: 'base' }), { anchored: true })
    }
    for (const y of [0.42, 1.55]) b.piece('wood', () => b.box([1.75, 0.13, 0.1], { at: [0, y, -0.18] }))
    const wheel = (x: number, y: number, z: number, r: number, teeth: number, surface: string, turn: number) =>
      b.piece('metal', () =>
        b.group({ at: [x, y, z], turn: [0, 0, turn] }, () => {
          b.use({ surface, bevel: 0.006 })
          const spokes = r > 0.25 ? 5 : 0
          const holes: V2[][] = Array.from({ length: spokes }, (_, i) => {
            const [a0, a1] = [((i + 0.12) / spokes) * Math.PI * 2, ((i + 0.88) / spokes) * Math.PI * 2]
            const arcAt = (k: number, from: number, to: number) =>
              Array.from(
                { length: 6 },
                (_, q): V2 => [Math.cos(from + ((to - from) * q) / 5) * r * k, Math.sin(from + ((to - from) * q) / 5) * r * k],
              )
            return [...arcAt(0.7, a0, a1), ...arcAt(0.32, a1 - 0.1, a0 + 0.1)]
          })
          b.extrude(gear(r, teeth), 0.075, { holes, crease: 30 })
          b.group({ turn: [Math.PI / 2, 0, 0] }, () => {
            b.lathe(
              [
                [r * 0.2, -0.065],
                [r * 0.2, 0.065],
              ],
              { segments: 18 },
            )
            b.lathe(
              [
                [r * 0.085, -0.24],
                [r * 0.085, 0.1],
              ],
              { segments: 12, surface: 'steel' },
            )
          })
        }),
      )
    wheel(-0.26, 1.0, 0, 0.46, 24, 'bronze', 0)
    wheel(0.42, 1.12, 0, 0.265, 14, 'iron', 0.14)
    wheel(0.35, 0.6, 0.004, 0.24, 12, 'steel', 0.1)
    b.anchor('interact', [0, 0, 0.8], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'generator',
  about: 'A humming power unit with vents, a fuel cap, and an exhaust.',
  tags: ['industrial', 'machine', 'light'],
  build(b, { color }) {
    const tint = color ?? b.rng.pick(coats)
    b.use({ surface: 'steel', bevel: 0.006 })
    for (const x of [-1, 1])
      for (const [p, q] of [
        [
          [-0.42, 0.06, 0],
          [0.42, 0.06, 0],
        ],
        [
          [-0.42, 0.06, 0],
          [-0.42, 0.86, 0],
        ],
        [
          [0.42, 0.06, 0],
          [0.42, 0.86, 0],
        ],
        [
          [-0.42, 0.86, 0],
          [0.42, 0.86, 0],
        ],
      ] as [V3, V3][])
        b.tube(
          [p, q].map(([z, y]): V3 => [x * 0.66, y, z]),
          0.024,
          { sides: 9 },
        )
    for (const z of [-0.42, 0.42])
      for (const y of [0.06, 0.86])
        b.tube(
          [
            [-0.66, y, z],
            [0.66, y, z],
          ],
          0.024,
          { sides: 9 },
        )
    b.use({ surface: 'paint', tint, bevel: 0.014 })
    b.box([1.16, 0.5, 0.68], { at: [0, 0.12, 0], from: 'base' })
    b.box([0.74, 0.17, 0.52], { at: [-0.14, 0.63, 0], from: 'base', top: [0.94, 0.9] })
    b.cylinder(0.05, 0.035, { at: [-0.14, 0.795, 0], surface: 'rubber', tint: '#ffffff', segments: 14 })
    for (let i = 0; i < 9; i++)
      b.box([0.44, 0.02, 0.02], { at: [-0.27, 0.2 + i * 0.04, 0.342], turn: [0.5, 0, 0], surface: 'rubber', tint: '#ffffff', bevel: 0.003 })
    b.extrude(roundRect(0.44, 0.36, 0.02), 0.016, { at: [0.3, 0.37, 0.342], surface: 'plate', tint: '#cfd3d8', bevel: 0.004 })
    for (const [x, y] of [
      [0.17, 0.3],
      [0.27, 0.3],
      [0.37, 0.3],
    ]) {
      b.group({ at: [x, y, 0.35], turn: [Math.PI / 2, 0, 0] }, () =>
        b.lathe(
          [
            [0.034, 0],
            [0.034, 0.014],
            [0.026, 0.016],
            [0.024, 0.004],
          ],
          { surface: 'rubber', tint: '#ffffff', segments: 16, caps: false },
        ),
      )
    }
    b.box([0.07, 0.03, 0.02], { at: [0.44, 0.31, 0.356], surface: 'paint', tint: '#b5402f', bevel: 0.006 })
    for (let i = 0; i < 3; i++)
      b.ball(0.011, {
        at: [0.18 + i * 0.05, 0.46, 0.351],
        surface: 'glass',
        tint: ['#6be07a', '#ffc04a', '#ff5a4a'][i],
        glow: i ? 0.1 : 0.5,
      })
    b.tube(
      spline(
        [
          [0.4, 0.6, -0.1],
          [0.4, 0.78, -0.1],
          [0.4, 1.02, -0.1],
          [0.4, 1.12, -0.17],
        ],
        12,
      ),
      0.035,
      { surface: 'iron', tint: '#ffffff', sides: 12, caps: false },
    )
    b.cylinder(0.075, 0.2, { at: [0.4, 0.68, -0.1], surface: 'iron', tint: '#ffffff', segments: 14, bevel: 0.012 })
    hazard(b, [-0.27, 0.585, 0.342], 0.44, 0.045)
    b.anchor('smoke', [0.4, 1.14, -0.2], { power: 0.2, name: 'exhaust' })
    b.anchor('interact', [0, 0, 0.85], { dir: [0, 0, -1] })
  },
})

defineProp({
  name: 'tires',
  about: 'A stack of worn tires.',
  tags: ['industrial', 'street'],
  collide: 'cylinder',
  build(b) {
    const count = 4
    for (let i = 0; i < count; i++) {
      const [r, w] = [0.33, 0.2]
      const at: V3 = [b.rng.range(-0.05, 0.05), i * (w - 0.006), b.rng.range(-0.05, 0.05)]
      b.group({ at, turn: b.rng.range(0, 3) }, () => {
        b.use({ surface: 'rubber', bevel: 0 })
        b.lathe(
          [
            [r * 0.6, 0.03],
            [r * 0.64, 0.006],
            [r * 0.86, 0],
            [r * 0.97, 0.022],
            [r, 0.06],
            [r, w - 0.06],
            [r * 0.97, w - 0.022],
            [r * 0.86, w],
            [r * 0.64, w - 0.006],
            [r * 0.6, w - 0.03],
            [r * 0.7, w * 0.6],
            [r * 0.7, w * 0.4],
            [r * 0.6, 0.03],
          ],
          { segments: 32, caps: false, crease: 60 },
        )
        const lugs = 26
        for (let k = 0; k < lugs; k++)
          for (const s of [-1, 1])
            b.group({ turn: ((k + (s > 0 ? 0.5 : 0)) / lugs) * Math.PI * 2 }, () =>
              b.box([0.012, 0.075, 0.042], { at: [r + 0.003, w / 2 + s * 0.046, 0], turn: [s * 0.5, 0, 0], bevel: 0.003 }),
            )
      })
    }
  },
})
