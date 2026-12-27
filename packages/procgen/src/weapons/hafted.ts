import type { Builder } from '../geo/builder.ts'
import { glyphs } from '../geo/glyphs.ts'
import { ngon, rect, spline, type V2, type V3 } from '../geo/shapes.ts'
import { gear } from '../props/industrial.ts'
import { binding } from '../props/parts.ts'
import { defineWeapon, mark, type WeaponContext } from './define.ts'
import { axeHead, bands, blade, gem, grip, type HeadOptions, shaft, tassel } from './parts.ts'

/** The handle of an axe or hammer. Returns the height of the head. */
function haft(b: Builder, c: WeaponContext, r: number, two: boolean, bow = 0): number {
  const low = two ? -c.length * 0.3 : -0.085
  const top = low + c.length
  shaft(b, low, top - 0.02, r, { surface: c.wood, bow, taper: -0.08 })
  // The wrap follows the bend of the wood.
  b.bend(
    ([x, y, z]) => [x, y, z + bow * Math.sin(((y - low) / (top - 0.02 - low)) * Math.PI)],
    () => {
      const wrap = two ? 'leather' : b.rng.pick(['leather', 'cord'] as const)
      const look = { wrap, tint: c.color, metal: c.trim, wood: c.wood, round: true }
      if (two) grip(b, low + 0.04, low + c.length * 0.42, r * 1.06, { ...look, swell: 0 })
      else grip(b, -0.06, 0.07, r * 1.07, { ...look, swell: 0.04 })
    },
  )
  b.lathe(
    [
      [r * 0.7, low - 0.024],
      [r * 1.35, low - 0.016],
      [r * 1.4, low],
      [r, low + 0.012],
    ],
    { surface: c.trim, segments: 14 },
  )
  return top
}

/** Metal straps that run down from the head. */
function langets(b: Builder, y: number, long: number, r: number, metal: string) {
  for (const s of [-1, 1]) {
    b.box([0.003, long, r * 1.1], { at: [s * r * 1.02, y - long / 2, 0], surface: metal, bevel: 0.0008 })
    for (let i = 0; i < 3; i++) b.stud([s * (r * 1.02 + 0.0015), y - long * (0.2 + i * 0.3), 0], [s, 0, 0], r * 0.2)
  }
}

const back = (b: Builder, y: number, body: () => void) => b.group({ at: [0, y, 0], turn: Math.PI }, body)

function axe(
  b: Builder,
  c: WeaponContext,
  head: HeadOptions,
  rear: 'poll' | 'spike' | 'twin' | 'hook',
  two: boolean,
  o: { r?: number; bow?: number; drop?: number } = {},
) {
  const r = o.r ?? (two ? 0.0195 : 0.0145)
  const top = haft(b, c, r, two, o.bow ?? 0)
  const y = top - (o.drop ?? head.neck * 1.25)
  const look = { surface: c.metal }
  b.group({ at: [0, y, 0] }, () => axeHead(b, { ...head, ...look }))
  // The socket.
  b.lathe(
    [
      [r * 1.12, y - head.neck * 1.15],
      [r * 1.5, y - head.neck * 0.95],
      [r * 1.5, y + head.neck * 0.95],
      [r * 1.12, y + head.neck * 1.15],
    ],
    { surface: c.metal, segments: 14, scale: [0.95, 1, 1.12] },
  )
  if (rear === 'twin') back(b, y, () => axeHead(b, { ...head, ...look }))
  else if (rear === 'poll') b.box([head.thick * 1.7, head.neck * 1.4, 0.034], { at: [0, y, r + 0.017], ...look, bevel: 0.004 })
  else if (rear === 'spike')
    b.loft(
      [0, 0.4, 1].map((t) =>
        ngon(head.neck * 0.62 * (1 - t * 0.97), 4, Math.PI / 4).map(
          ([x, k]): V3 => [x * 0.7, y + k - t * t * 0.02, r + t * head.reach * 0.85],
        ),
      ),
      { ...look, crease: 20 },
    )
  else
    blade(b, {
      from: 0,
      to: head.reach * 0.85,
      width: (t) => [0.013 * (1 - t), 0.013 * (1 - t * 0.9)],
      thick: (t) => 0.006 * (1 - t * 0.6),
      bend: (t) => 0.05 * t * t,
      at: [0, y, r],
      turn: [Math.PI / 2, 0, 0],
      ...look,
    })
  if (two || c.ornament > 0.4) langets(b, y - head.neck, two ? 0.2 : 0.11, r, c.trim)
  if (c.ornament > 0.5) {
    const glow = c.ornament > 0.78
    for (const s of [-1, 1]) {
      glyphs(b, {
        at: [s * head.thick * 0.72, y, -head.reach * 0.34],
        turn: [0, (s * Math.PI) / 2, 0],
        width: head.reach * 0.32,
        height: head.neck * 1.1,
        columns: 2,
        rows: 1,
        surface: glow ? 'crystal' : c.trim,
        tint: glow ? c.magic : '#ffffff',
        glow: glow ? 0.5 : 0,
        raise: head.thick * 0.18,
      })
      gem(b, [s * r * 1.35, y, 0], r * 0.62, [s, 0, 0], c.magic, 0.3, c.trim)
    }
  }
  if (c.ornament > 0.7)
    b.lathe(
      [
        [r * 1.2, top - 0.02],
        [r * 1.3, top],
        [r * 0.7, top + 0.02],
        [0.001, top + 0.05],
      ],
      { surface: c.trim, segments: 10, caps: false },
    )
  mark(b, [0, y - head.bottom * 0.4, -head.reach * 0.4], [0, y + head.top, -head.reach], two ? [0, -c.length * 0.22, 0] : undefined)
}

const axes: Record<string, [string, HeadOptions, 'poll' | 'spike' | 'twin' | 'hook', { bow?: number; drop?: number }?]> = {
  bearded: [
    'A light head whose lower corner hooks down.',
    { reach: 0.125, neck: 0.026, top: 0.05, bottom: 0.115, thick: 0.0115, bulge: 0.02, flare: 2.6 },
    'poll',
    { bow: -0.012 },
  ],
  crescent: [
    'A wide half-moon edge with a spike behind.',
    { reach: 0.115, neck: 0.022, top: 0.115, bottom: 0.115, thick: 0.01, bulge: 0.036, flare: 3 },
    'spike',
  ],
  hatchet: [
    'A plain working hatchet.',
    { reach: 0.105, neck: 0.03, top: 0.043, bottom: 0.062, thick: 0.013, bulge: 0.012, flare: 1.5 },
    'poll',
    { bow: -0.018 },
  ],
  double: ['Two matching edges.', { reach: 0.105, neck: 0.024, top: 0.078, bottom: 0.086, thick: 0.011, bulge: 0.024, flare: 2.4 }, 'twin'],
}
for (const [style, [about, head, rear, o]] of Object.entries(axes))
  defineWeapon({ type: 'axe', style, about, hands: 1, length: 0.72, build: (b, c) => axe(b, c, head, rear, c.long, o) })
const bigAxes: typeof axes = {
  double: [
    'A battle axe with two sweeping edges.',
    { reach: 0.25, neck: 0.048, top: 0.19, bottom: 0.215, thick: 0.02, bulge: 0.06, flare: 2.5 },
    'twin',
    { drop: 0.12 },
  ],
  moon: [
    'One huge crescent on a long haft.',
    { reach: 0.245, neck: 0.042, top: 0.26, bottom: 0.3, thick: 0.018, bulge: 0.068, flare: 3.2 },
    'spike',
    { drop: 0.15 },
  ],
  bearded: [
    'A long-bearded war axe.',
    { reach: 0.25, neck: 0.05, top: 0.105, bottom: 0.265, thick: 0.021, bulge: 0.044, flare: 2.6 },
    'hook',
    { drop: 0.1 },
  ],
}
for (const [style, [about, head, rear, o]] of Object.entries(bigAxes))
  defineWeapon({ type: 'greataxe', style, about, hands: 2, length: 1.45, build: (b, c) => axe(b, c, head, rear, true, o) })

/** Runes, gems, and light shared by the grander hammer heads. */
function hammerTrim(b: Builder, c: WeaponContext, y: number, half: number, wide: number, tall: number) {
  if (c.ornament < 0.4) return
  const glow = c.ornament > 0.7
  for (const s of [-1, 1])
    glyphs(b, {
      at: [s * (wide / 2 + 0.0008), y, 0],
      turn: [0, (s * Math.PI) / 2, 0],
      width: half * 1.1,
      height: tall * 0.52,
      columns: 3,
      rows: 1,
      surface: glow ? 'crystal' : c.trim,
      tint: glow ? c.magic : '#ffffff',
      glow: glow ? 0.55 : 0,
      stroke: 0.13,
      raise: 0.0018,
    })
  if (glow) b.anchor('light', [0, y, 0], { color: c.magic, power: 0.2 })
}

defineWeapon({
  type: 'hammer',
  style: 'square',
  about: 'A heavy block bound in metal bands.',
  hands: 2,
  length: 1.35,
  metal: 'iron',
  build(b, c) {
    const top = haft(b, c, 0.02, true)
    const y = top - 0.09
    const [w, h, l] = [0.13, 0.145, 0.25]
    b.use({ surface: c.metal, bevel: 0.012 })
    b.box([w, h, l * 0.72], { at: [0, y, 0] })
    for (const s of [-1, 1]) {
      b.box([w * 1.2, h * 1.18, 0.062], { at: [0, y, s * l * 0.46], bevel: 0.015 })
      b.box([w * 0.98, h * 0.96, 0.026], { at: [0, y, s * (l * 0.46 + 0.04)], bevel: 0.009 })
      b.box([w * 1.08, h * 1.07, 0.017], { at: [0, y, s * l * 0.3], surface: c.trim, bevel: 0.004 })
    }
    b.lathe(
      [
        [0.034, y + h / 2 - 0.006],
        [0.036, y + h / 2 + 0.012],
        [0.02, y + h / 2 + 0.03],
        [0.001, y + h / 2 + 0.072],
      ],
      { surface: c.trim, segments: 8, crease: 20, caps: false },
    )
    b.lathe(
      [
        [0.025, y - h / 2 - 0.03],
        [0.036, y - h / 2 + 0.004],
      ],
      { surface: c.trim, segments: 12 },
    )
    langets(b, y - h / 2, 0.19, 0.0215, c.trim)
    hammerTrim(b, c, y, l * 0.24, w, h)
    mark(b, [0, y - h / 2, -l / 2], [0, y + h / 2, -l / 2], [0, -c.length * 0.22, 0])
  },
})
defineWeapon({
  type: 'hammer',
  style: 'war',
  about: 'A small striking face with a curved spike behind.',
  hands: 1,
  length: 0.72,
  build(b, c) {
    const top = haft(b, c, 0.0145, c.long)
    const y = top - 0.045
    b.use({ surface: c.metal, bevel: 0.004 })
    b.box([0.034, 0.05, 0.05], { at: [0, y, 0] })
    b.loft(
      [
        [0, 0.013],
        [0.03, 0.012],
        [0.045, 0.019],
        [0.07, 0.0225],
        [0.075, 0.02],
      ].map(([d, k]) => ngon(k * 1.3, 8, Math.PI / 8).map(([x, q]): V3 => [x, y + q, -0.022 - d])),
      { crease: 20 },
    )
    for (const x of [-1, 1])
      for (const q of [-1, 1])
        b.lathe(
          [
            [0.007, 0],
            [0.001, 0.009],
          ],
          { at: [x * 0.0105, y + q * 0.0105, -0.096], turn: [-Math.PI / 2, 0, 0], segments: 4, crease: 10, caps: false, bevel: 0 },
        )
    blade(b, {
      from: 0,
      to: 0.14,
      width: (t) => 0.0145 * (1 - t * 0.96),
      thick: (t) => 0.0125 * (1 - t * 0.93),
      bend: (t) => 0.036 * t * t,
      at: [0, y, 0.02],
      turn: [Math.PI / 2, 0, 0],
      surface: c.metal,
    })
    b.lathe(
      [
        [0.011, y + 0.022],
        [0.0145, y + 0.032],
        [0.008, y + 0.05],
        [0.0005, y + 0.12],
      ],
      { segments: 4, crease: 20, caps: false },
    )
    langets(b, y - 0.024, 0.15, 0.0155, c.trim)
    if (c.ornament > 0.55) for (const s of [-1, 1]) gem(b, [s * 0.017, y, 0], 0.0105, [s, 0, 0], c.magic, 0.35, c.trim)
    mark(b, [0, y - 0.03, -0.08], [0, y + 0.03, -0.09], c.long ? [0, -c.length * 0.22, 0] : undefined)
  },
})
defineWeapon({
  type: 'hammer',
  style: 'maul',
  about: 'A section of tree trunk bound with iron.',
  hands: 2,
  length: 1.3,
  metal: 'iron',
  trim: 'iron',
  build(b, c) {
    const top = haft(b, c, 0.0215, true)
    const y = top - 0.1
    b.group({ at: [0, y, 0], turn: [Math.PI / 2, 0, 0] }, () => {
      b.lathe(
        [
          [0.096, -0.165],
          [0.103, -0.05],
          [0.1, 0.06],
          [0.095, 0.165],
        ],
        { surface: 'bark-oak', ends: 'end-grain', segments: 18, bump: (a) => Math.sin(a * 5) * 0.004, bevel: 0.007 },
      )
      for (const z of [-0.145, -0.055, 0.055, 0.145])
        b.lathe(
          [
            [0.09, z - 0.013],
            [0.111, z - 0.012],
            [0.111, z + 0.012],
            [0.09, z + 0.013],
          ],
          { surface: 'iron', segments: 20, caps: false, bevel: 0.002 },
        )
      for (const z of [-0.145, 0.145])
        for (let i = 0; i < 8; i++)
          b.lathe(
            [
              [0.0125, 0],
              [0.0105, 0.008],
              [0.0005, 0.026],
            ],
            {
              at: [Math.cos(i * 0.785) * 0.109, z, Math.sin(i * 0.785) * 0.109],
              turn: [0, -i * 0.785, -Math.PI / 2],
              surface: 'iron',
              segments: 6,
              caps: false,
              crease: 24,
            },
          )
    })
    binding(b, 0.024, y - 0.2, y - 0.105, 0.0055)
    mark(b, [0, y - 0.1, -0.17], [0, y + 0.1, -0.17], [0, -c.length * 0.22, 0])
  },
})
defineWeapon({
  type: 'hammer',
  style: 'rune',
  about: 'A carved stone head split by glowing cracks.',
  hands: 2,
  length: 1.4,
  metal: 'basalt',
  trim: 'gold',
  build(b, c) {
    const top = haft(b, c, 0.021, true)
    const y = top - 0.11
    for (const s of [-1, 1]) {
      b.stone([0.17, 0.2, 0.15], { at: [0, y, s * 0.088], surface: c.metal, cuts: 9, rounded: 0.1, bevel: 0.01 })
      b.box([0.15, 0.17, 0.02], { at: [0, y, s * 0.172], surface: c.trim, bevel: 0.006 })
    }
    b.box([0.125, 0.15, 0.05], { at: [0, y, 0], surface: 'crystal', tint: c.magic, glow: 0.65, bevel: 0.004 })
    for (const s of [-1, 1])
      for (const q of [-1, 1])
        b.tube(
          spline(
            [
              [s * 0.022, y - 0.12, 0],
              [s * 0.095, y - 0.06, q * 0.012],
              [s * 0.098, y + 0.05, -q * 0.01],
              [s * 0.02, y + 0.112, 0],
            ],
            12,
          ),
          0.0085,
          { surface: c.trim, sides: 8 },
        )
    b.lathe(
      [
        [0.03, y + 0.1],
        [0.034, y + 0.115],
        [0.001, y + 0.17],
      ],
      { surface: c.trim, segments: 8, caps: false, crease: 20 },
    )
    b.lathe(
      [
        [0.024, y - 0.17],
        [0.036, y - 0.11],
        [0.03, y - 0.1],
      ],
      { surface: c.trim, segments: 12 },
    )
    b.anchor('light', [0, y, 0], { color: c.magic, power: 0.35 })
    mark(b, [0, y - 0.1, -0.17], [0, y + 0.1, -0.17], [0, -c.length * 0.22, 0])
  },
})
defineWeapon({
  type: 'hammer',
  style: 'machine',
  about: 'A piston-driven hammer with a gear and an exhaust.',
  hands: 2,
  length: 1.4,
  metal: 'plate',
  trim: 'bronze',
  build(b, c) {
    const top = haft(b, { ...c, wood: 'steel' }, 0.019, true)
    const y = top - 0.1
    b.use({ surface: c.metal, bevel: 0.007 })
    b.box([0.12, 0.13, 0.17], { at: [0, y, 0.02] })
    b.group({ at: [0, y, -0.06], turn: [-Math.PI / 2, 0, 0] }, () => {
      b.lathe(
        [
          [0.043, 0],
          [0.043, 0.075],
        ],
        { surface: 'steel', segments: 18 },
      )
      b.lathe(
        [
          [0.075, 0.07],
          [0.084, 0.08],
          [0.084, 0.13],
          [0.074, 0.142],
        ],
        { surface: 'iron', segments: 18 },
      )
      for (const a of [0.78, 2.35, 3.93, 5.5])
        b.tube(
          [
            [Math.cos(a) * 0.056, -0.01, Math.sin(a) * 0.056],
            [Math.cos(a) * 0.056, 0.08, Math.sin(a) * 0.056],
          ],
          0.0075,
          { surface: c.trim },
        )
    })
    for (const s of [-1, 1]) {
      b.extrude(gear(0.05, 12), 0.012, {
        at: [s * 0.068, y, 0.025],
        turn: Math.PI / 2,
        surface: c.trim,
        holes: [ngon(0.018, 10)],
        bevel: 0.002,
      })
      b.tube(
        spline(
          [
            [s * 0.035, y + 0.06, 0.07],
            [s * 0.035, y + 0.085, 0.1],
            [s * 0.035, y + 0.085, 0.15],
            [s * 0.035, y + 0.105, 0.185],
          ],
          10,
        ),
        0.012,
        { surface: 'iron', caps: false, sides: 10 },
      )
      b.anchor('smoke', [s * 0.035, y + 0.11, 0.19], { name: 'exhaust', power: 0.05 })
    }
    b.lathe(
      [
        [0.02, -0.004],
        [0.02, 0.004],
      ],
      { at: [0, y + 0.066, 0], surface: 'glass', tint: c.magic, glow: 0.5, segments: 12 },
    )
    mark(b, [0, y - 0.08, -0.19], [0, y + 0.08, -0.19], [0, -c.length * 0.22, 0])
  },
})

defineWeapon({
  type: 'mace',
  style: 'flanged',
  about: 'A steel mace with sharp fins.',
  hands: 1,
  length: 0.68,
  build(b, c) {
    const top = haft(b, { ...c, wood: c.metal }, 0.0115, c.long)
    const y = top - 0.07
    b.lathe(
      [
        [0.013, y - 0.07],
        [0.021, y - 0.045],
        [0.022, y + 0.04],
        [0.012, y + 0.06],
        [0.0135, y + 0.07],
        [0.0005, y + 0.1],
      ],
      { surface: c.metal, segments: 14, caps: false },
    )
    for (let i = 0; i < 7; i++)
      b.group({ at: [0, y, 0], turn: (i / 7) * Math.PI * 2 }, () =>
        b.extrude(
          [
            [0.016, -0.055],
            [0.034, -0.038],
            [0.056, 0.0],
            [0.038, 0.034],
            [0.018, 0.05],
          ],
          0.0062,
          { surface: c.metal, bevel: 0.0022 },
        ),
      )
    bands(b, [y - 0.075, y - 0.1], 0.0135, c.trim)
    if (c.ornament > 0.6) gem(b, [0, y + 0.082, 0], 0.012, [0, 1, 0], c.magic, 0.4, c.trim)
    mark(b, [0, y - 0.05, -0.05], [0, y + 0.06, -0.05], c.long ? [0, -c.length * 0.2, 0] : undefined)
  },
})
defineWeapon({
  type: 'mace',
  style: 'studded',
  about: 'An iron ball covered in spikes.',
  hands: 1,
  length: 0.7,
  metal: 'iron',
  build(b, c) {
    const top = haft(b, c, 0.0155, c.long)
    const y = top - 0.05
    b.ball(0.05, { at: [0, y, 0], surface: c.metal, segments: 18 })
    const n = 22
    for (let i = 0; i < n; i++) {
      const h = 1 - ((i + 0.5) / n) * 1.72
      const a = i * 2.4
      const q = Math.sqrt(Math.max(0, 1 - h * h))
      b.group(
        {
          at: [Math.cos(a) * q * 0.047, y + h * 0.047, Math.sin(a) * q * 0.047],
          turn: [Math.acos(h), Math.atan2(Math.cos(a), Math.sin(a)), 0],
        },
        () =>
          b.lathe(
            [
              [0.0085, 0],
              [0.0062, 0.007],
              [0.0004, 0.029],
            ],
            { surface: c.metal, segments: 6, caps: false, crease: 24, bevel: 0 },
          ),
      )
    }
    b.lathe(
      [
        [0.017, y - 0.085],
        [0.024, y - 0.05],
        [0.02, y - 0.04],
      ],
      { surface: c.trim, segments: 12 },
    )
    mark(b, [0, y - 0.05, -0.05], [0, y + 0.05, -0.05], c.long ? [0, -c.length * 0.2, 0] : undefined)
  },
})
defineWeapon({
  type: 'mace',
  style: 'club',
  about: 'A knotted branch set with stone or bone.',
  hands: 1,
  length: 0.78,
  metal: 'bone',
  build(b, c) {
    const low = -0.1
    const path = spline(
      [
        [0, low, 0],
        [0.004, 0.15, 0.006],
        [-0.006, 0.4, -0.008],
        [0, low + c.length, 0],
      ],
      b.level ? 6 : 16,
    )
    b.log(path, (t) => 0.014 + 0.034 * t ** 1.7 + 0.004 * Math.sin(t * 19), { surface: 'bark-oak', rough: 0.3 })
    binding(b, 0.0165, -0.07, 0.06, 0.004, { surface: 'leather', tint: c.color })
    for (let i = 0; i < 12; i++) {
      const y = low + c.length * (0.7 + (i % 4) * 0.075)
      const a = i * 2.4
      const r = 0.036 + (i % 4) * 0.003
      b.group({ at: [Math.cos(a) * r, y, Math.sin(a) * r], turn: [Math.PI / 2 - 0.35, Math.atan2(Math.cos(a), Math.sin(a)), 0] }, () =>
        b.lathe(
          [
            [0.0095, -0.01],
            [0.0075, 0.012],
            [0.0005, 0.045],
          ],
          { surface: c.metal, segments: 7, caps: false, crease: 40, bevel: 0 },
        ),
      )
    }
    b.rope(
      Array.from({ length: 30 }, (_, i): V3 => [Math.cos(i * 0.7) * 0.043, low + c.length * 0.66 + i * 0.0035, Math.sin(i * 0.7) * 0.043]),
      0.0036,
    )
    mark(b, [0, low + c.length * 0.62, -0.04], [0, low + c.length, -0.045])
  },
})

// --- on long poles ---

/** Butt spike, bands, and wrapping shared by polearms. Returns the top of the pole. */
function pole(b: Builder, c: WeaponContext, r: number, below: number): number {
  const low = -c.length * below
  const top = low + c.length
  b.lathe(
    [
      [0.0008, low - 0.0],
      [r * 0.7, low + 0.045],
      [r * 1.3, low + 0.06],
      [r * 1.25, low + 0.12],
      [r, low + 0.13],
    ],
    { surface: c.trim, segments: 12, caps: false },
  )
  return top
}

function spearEnd(b: Builder, c: WeaponContext, y: number, r: number) {
  b.lathe(
    [
      [r * 1.02, y - 0.05],
      [r * 1.3, y - 0.04],
      [r * 1.35, y],
      [r * 0.95, y + 0.045],
      [r * 0.6, y + 0.075],
    ],
    { surface: c.metal, segments: 12 },
  )
  bands(b, [y - 0.055, y - 0.075], r, c.trim)
  if (c.ornament > 0.35)
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7
      b.sweep(
        [
          [Math.cos(a) * r, y - 0.07, Math.sin(a) * r],
          [Math.cos(a) * r * 2.3, y - 0.12, Math.sin(a) * r * 2.3],
          [Math.cos(a) * r * 1.9, y - 0.2 - (i % 3) * 0.03, Math.sin(a) * r * 1.9],
        ],
        rect(0.013, 0.0022),
        { surface: 'linen', tint: c.color, sway: 0.05, bevel: 0 },
      )
    }
}

const spears: Record<string, [string, (b: Builder, c: WeaponContext, y: number, top: number, r: number) => void]> = {
  leaf: [
    'A broad leaf-shaped point.',
    (b, c, y, top) =>
      blade(b, {
        from: y + 0.03,
        to: top,
        width: (t) => 0.012 + 0.026 * Math.sin(Math.min(1, t * 1.15 + 0.08) ** 0.62 * Math.PI) ** 0.9 * (t > 0.9 ? 1 : 1) - 0.012 * t,
        thick: (t) => 0.0085 * (1 - 0.72 * t),
        surface: c.metal,
      }),
  ],
  winged: [
    'A long point with two lugs that stop it going too deep.',
    (b, c, y, top) => {
      blade(b, {
        from: y + 0.03,
        to: top,
        width: (t) => 0.026 * Math.min(1, 0.45 + t * 7) * (1 - t) ** 0.62,
        thick: (t) => 0.0085 * (1 - 0.7 * t),
        fuller: { wide: 0.24, deep: 0.4, until: 0.6, from: 0.05 },
        surface: c.metal,
      })
      for (const s of [-1, 1])
        b.extrude(
          [
            [0.008, -0.012],
            [0.058, 0.012],
            [0.066, 0.034],
            [0.05, 0.026],
            [0.008, 0.02],
          ].map(([z, q]): V2 => [z * s, q]),
          0.0075,
          { at: [0, y + 0.0, 0], turn: -Math.PI / 2, surface: c.metal, bevel: 0.0022 },
        )
    },
  ],
  trident: [
    'Three barbed tines.',
    (b, c, y, top) => {
      b.sweep(
        spline(
          [
            [0, y + 0.13, -0.075],
            [0, y + 0.065, -0.062],
            [0, y + 0.045, 0],
            [0, y + 0.065, 0.062],
            [0, y + 0.13, 0.075],
          ],
          14,
        ),
        rect(0.012, 0.014),
        { up: [1, 0, 0], surface: c.metal, bevel: 0.003 },
      )
      for (const z of [-0.075, 0, 0.075])
        blade(b, {
          from: y + (z ? 0.115 : 0.03),
          to: z ? top - 0.045 : top,
          width: (t) => (t < 0.6 ? 0.0055 : 0.0145 * (1 - (t - 0.6) / 0.4)),
          thick: (t) => 0.0055 * (1 - t * 0.7),
          stops: [0.599, 0.601],
          at: [0, 0, z],
          surface: c.metal,
        })
    },
  ],
  barbed: [
    'A knapped stone point lashed into a split shaft.',
    (b, c, y, top, r) => {
      const n = 18
      blade(b, {
        from: y - 0.02,
        to: top,
        width: (t) => (0.027 * Math.sin(Math.min(1, t * 0.9 + 0.22) * Math.PI) ** 0.75 + 0.0022 * Math.sin(t * 60)) * (1 - t * 0.2),
        thick: (t) => 0.009 * (1 - 0.7 * t) + 0.0009 * Math.sin(t * 40),
        stops: Array.from({ length: n }, (_, i) => (i + 0.5) / n),
        surface: c.metal === 'steel' ? 'basalt' : c.metal,
      })
      binding(b, r * 1.05, y - 0.075, y + 0.03, 0.0036)
      for (let i = 0; i < 3; i++)
        b.sheet(
          [0, 1, 2, 3].map((k) => [
            [-0.008 + k * 0.001, y - 0.07 - k * 0.035, 0],
            [0.008 - k * 0.001, y - 0.07 - k * 0.035, 0],
          ]),
          {
            surface: 'paper',
            tint: ['#f1ece0', c.color, '#3a3230'][i],
            turn: i * 2.1,
            at: [Math.sin(i * 2.1) * r * 1.5, 0, Math.cos(i * 2.1) * r * 1.5],
            sway: 0.05,
          },
        )
    },
  ],
}
for (const [style, [about, head]] of Object.entries(spears))
  defineWeapon({
    type: 'spear',
    style,
    about,
    hands: 2,
    length: 2.15,
    build(b, c) {
      const r = 0.0155
      const top = pole(b, c, r, 0.42)
      const y = top - (style === 'trident' ? 0.36 : style === 'barbed' ? 0.17 : 0.33)
      shaft(b, -c.length * 0.42 + 0.06, y + 0.03, r, { surface: c.wood })
      grip(b, -0.16, 0.14, r * 1.05, { wrap: 'leather', tint: c.color, metal: c.trim, wood: c.wood, swell: 0, round: true })
      if (style !== 'barbed') spearEnd(b, c, y, r)
      head(b, c, y, top, r)
      mark(b, [0, y, 0], [0, top, 0], [0, -c.length * 0.24, 0])
    },
  })

defineWeapon({
  type: 'polearm',
  style: 'glaive',
  about: 'A long curved blade on a pole.',
  hands: 2,
  length: 2.1,
  build(b, c) {
    const r = 0.0165
    const top = pole(b, c, r, 0.4)
    const long = 0.52
    const y = top - long
    shaft(b, -c.length * 0.4 + 0.06, y + 0.02, r, { surface: c.wood })
    grip(b, -0.18, 0.16, r * 1.05, { wrap: 'cord', tint: '#ffffff', metal: c.trim, wood: c.wood, swell: 0, round: true })
    blade(b, {
      from: y + 0.02,
      to: top,
      width: (t) => [
        0.024 * (1 + 0.9 * Math.sin(t * Math.PI * 0.75)) * (t > 0.72 ? 1 - ((t - 0.72) / 0.28) ** 1.7 : 1),
        0.0165 * (t > 0.8 ? 1 - ((t - 0.8) / 0.2) ** 1.6 : 1),
      ],
      thick: (t) => 0.0062 * (1 - 0.6 * t),
      bend: (t) => 0.09 * t * t - 0.01,
      single: true,
      fuller: { wide: 0.14, deep: 0.4, until: 0.6 },
      surface: c.metal,
    })
    b.group({ at: [0, y - 0.005, 0] }, () => {
      b.lathe(
        [
          [r, -0.06],
          [r * 1.35, -0.05],
          [r * 1.35, 0.015],
          [r * 1.7, 0.022],
          [r * 1.6, 0.034],
        ],
        { surface: c.trim, segments: 14, scale: [0.9, 1, 1.15] },
      )
      b.extrude(ngon(0.034, 20), 0.006, { at: [0, 0.03, 0], turn: [-Math.PI / 2, 0, 0], surface: c.trim, bevel: 0.0018 })
    })
    if (c.ornament > 0.4) tassel(b, [0, y - 0.05, r * 1.5], 0.19, c.color, 14)
    mark(b, [0, y, 0], [0, top, 0.08], [0, -c.length * 0.24, 0])
  },
})
defineWeapon({
  type: 'polearm',
  style: 'halberd',
  about: 'An axe, a spike, and a hook on one pole.',
  hands: 2,
  length: 2.15,
  build(b, c) {
    const r = 0.0165
    const top = pole(b, c, r, 0.4)
    const y = top - 0.34
    shaft(b, -c.length * 0.4 + 0.06, y + 0.06, r, { surface: c.wood })
    grip(b, -0.18, 0.16, r * 1.05, { wrap: 'leather', tint: c.color, metal: c.trim, wood: c.wood, swell: 0, round: true })
    b.group({ at: [0, y, 0] }, () =>
      axeHead(b, { reach: 0.195, neck: 0.046, top: 0.115, bottom: 0.165, thick: 0.011, bulge: 0.022, flare: 2, surface: c.metal }),
    )
    b.box([0.034, 0.12, 0.042], { at: [0, y, 0], surface: c.metal, bevel: 0.004 })
    blade(b, {
      from: 0,
      to: 0.15,
      width: (t) => [0.017 * (1 - t * 0.9), 0.017 * (1 - t)],
      thick: (t) => 0.0078 * (1 - t * 0.8),
      bend: (t) => 0.045 * t * t,
      at: [0, y + 0.005, 0.015],
      turn: [Math.PI / 2, 0, 0],
      surface: c.metal,
    })
    blade(b, {
      from: y + 0.05,
      to: top,
      width: (t) => 0.017 * (1 - t) ** 0.8 + 0.0002,
      thick: (t) => 0.0098 * (1 - t * 0.85),
      surface: c.metal,
    })
    langets(b, y - 0.05, 0.26, r, c.trim)
    for (const s of [-1, 1]) for (const q of [-0.03, 0.03]) b.stud([s * 0.017, y + q, 0], [s, 0, 0], 0.006)
    if (c.ornament > 0.5) tassel(b, [0, y - 0.07, r * 1.4], 0.15, c.color, 12)
    mark(b, [0, y - 0.1, -0.1], [0, top, 0], [0, -c.length * 0.24, 0])
  },
})

/** A long hooked blade that leaves the top of the pole toward -Z. */
function scytheBlade(
  b: Builder,
  c: WeaponContext,
  y: number,
  o: { long: number; wide: number; hook: number; glow?: number; surface?: string; barbs?: boolean },
) {
  const at = (t: number): V3 => [
    0,
    y + o.long * (0.13 * Math.sin(t * Math.PI * 0.8) - o.hook * t ** 2.1),
    -o.long * (Math.sin(t * Math.PI * 0.5) * 0.98),
  ]
  const n = b.level === 0 ? 24 : 9
  const rows = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n
    const p = at(t)
    const q = at(Math.min(1, t + 0.01))
    const r = at(Math.max(0, t - 0.01))
    const d: V2 = [q[2] - r[2], q[1] - r[1]]
    const l = Math.hypot(...d) || 1
    // Inward from the spine, toward the user.
    const nrm: V2 = [-d[1] / l, d[0] / l]
    const barb = o.barbs && t > 0.1 && t < 0.9 ? 0.02 * ((t * 7) % 1) ** 2 : 0
    const w = o.wide * (0.55 + 0.45 * Math.min(1, t * 5)) * (1 - t) ** 0.6 + 0.0004
    const T = 0.0065 * (1 - t * 0.75)
    const pt = (k: number, x: number): V3 => [x, p[1] + nrm[1] * k, p[2] + nrm[0] * k]
    return [pt(-barb, 0), pt(w * 0.08, T), pt(w * 0.4, T * 0.8), pt(w, 0), pt(w * 0.4, -T * 0.8), pt(w * 0.08, -T)]
  })
  b.loft(rows, {
    surface: o.surface ?? c.metal,
    tint: o.glow ? c.magic : '#ffffff',
    glow: o.glow ?? 0,
    crease: 16,
    bevel: 0,
    wearU: [0.6, 0.1, 0.1, 1, 0.1, 0.1],
  })
  return at(1)
}
const scythes: Record<string, [string, (b: Builder, c: WeaponContext, y: number) => V3, { metal?: string; trim?: string }?]> = {
  farm: ['A field tool with two side grips.', (b, c, y) => scytheBlade(b, c, y, { long: 0.62, wide: 0.06, hook: 0.16 })],
  reaper: [
    'A great hooked blade with a barbed spine.',
    (b, c, y) => {
      const tip = scytheBlade(b, c, y, { long: 0.86, wide: 0.125, hook: 0.42, barbs: true })
      blade(b, {
        from: 0,
        to: 0.17,
        width: (t) => 0.026 * (1 - t),
        thick: (t) => 0.007 * (1 - t * 0.8),
        bend: (t) => 0.05 * t * t,
        at: [0, y + 0.01, 0.015],
        turn: [Math.PI / 2, 0, 0],
        surface: c.metal,
      })
      for (const s of [-1, 1]) gem(b, [s * 0.021, y, 0], 0.016, [s, 0, 0], c.magic, 0.5, c.trim)
      b.lathe(
        [
          [0.02, y + 0.03],
          [0.026, y + 0.05],
          [0.012, y + 0.08],
          [0.0005, y + 0.16],
        ],
        { surface: c.trim, segments: 6, caps: false, crease: 22 },
      )
      return tip
    },
  ],
  crystal: [
    'A blade of glowing crystal in a metal frame.',
    (b, c, y) => {
      const tip = scytheBlade(b, c, y - 0.012, { long: 0.8, wide: 0.105, hook: 0.36, glow: 0.32, surface: 'crystal' })
      scytheBlade(b, { ...c, metal: c.trim }, y + 0.012, { long: 0.84, wide: 0.03, hook: 0.37 })
      b.anchor('light', [0, y, -0.35], { color: c.magic, power: 0.3 })
      return tip
    },
    { trim: 'gold' },
  ],
}
for (const [style, [about, head, look]] of Object.entries(scythes))
  defineWeapon({
    type: 'scythe',
    style,
    about,
    hands: 2,
    length: 1.95,
    ...look,
    build(b, c) {
      const low = -c.length * 0.42
      const top = low + c.length - 0.08
      const farm = style === 'farm'
      const bow = farm ? 0.09 : 0.05
      const path = Array.from({ length: 15 }, (_, i): V3 => {
        const t = i / 14
        return [
          0,
          low + (top - low) * t,
          bow * Math.sin(t * Math.PI * 2 + (farm ? 0.4 : 0)) * -0.75 - bow * Math.sin((0.42 / 1) * Math.PI * 2 + (farm ? 0.4 : 0)) * -0.75,
        ]
      })
      b.tube(path, (t) => 0.0175 - 0.002 * t, { surface: c.wood, sides: 12 })
      if (farm)
        for (const [t, s] of [
          [0.42, -1],
          [0.7, -1],
        ]) {
          const p = path[Math.round(t * 14)]
          b.tube(
            spline(
              [
                [0, p[1], p[2]],
                [0, p[1] + 0.02, p[2] + s * 0.07],
                [0, p[1] + 0.06, p[2] + s * 0.12],
              ],
              7,
            ),
            0.0115,
            { surface: c.wood, sides: 8 },
          )
          bands(b, [p[1]], 0.019, 'iron', 0.02)
        }
      else {
        grip(b, -0.14, 0.14, 0.0185, { wrap: 'leather', tint: c.color, metal: c.trim, wood: c.wood, swell: 0, round: true })
        grip(b, low + 0.12, low + 0.34, 0.0185, { wrap: 'leather', tint: c.color, metal: c.trim, wood: c.wood, swell: 0, round: true })
        b.lathe(
          [
            [0.001, low - 0.07],
            [0.017, low - 0.01],
            [0.022, low],
            [0.018, low + 0.04],
          ],
          { at: [0, 0, path[0][2]], surface: c.trim, segments: 8, caps: false, crease: 24 },
        )
      }
      const end = path[14]
      const y = end[1]
      b.group({ at: [0, 0, end[2]] }, () => {
        b.lathe(
          [
            [0.017, y - 0.1],
            [0.022, y - 0.085],
            [0.022, y + 0.03],
            [0.014, y + 0.045],
          ],
          { surface: farm ? 'iron' : c.trim, segments: 14 },
        )
        const tip = head(b, c, y)
        mark(b, [0, y, -0.12], tip, [0, -c.length * 0.26, 0])
      })
    },
  })
