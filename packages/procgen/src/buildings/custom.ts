import { hypot } from '@gf/core'
import type { Builder, PartOptions } from '../geo/builder.ts'
import { hang, mix3, rect, type V2, type V3 } from '../geo/shapes.ts'
import { hangingBell, nest } from '../props/civic.ts'
import { dyes, embers } from '../props/parts.ts'
import { type BuildContext, defineBuildingStyle } from './define.ts'
import { railing } from './openings.ts'
import { capRidge, drawSlope, planRoof } from './roofs.ts'

// Buildings the grammar can't describe: bent poles, open frames, and awnings.

/** A point on a rounded roofline `w` wide and `h` high. `t` runs 0..1 from one foot, over the top, to the other. */
const vault = (w: number, h: number, straight: number) => {
  const r = w / 2
  const rise = h - straight
  // Length of the curved part, near enough for spacing.
  const arc = (Math.PI * (r + rise)) / 2
  const total = straight * 2 + arc
  return {
    length: total,
    at(t: number): { p: V2; n: V2 } {
      const s = t * total
      if (s < straight) return { p: [-r, s], n: [-1, 0] }
      if (s > straight + arc) return { p: [r, total - s], n: [1, 0] }
      const a = Math.PI * (1 - (s - straight) / arc)
      const n: V2 = [Math.cos(a) / r, Math.sin(a) / rise]
      const l = hypot(n[0], n[1])
      return { p: [Math.cos(a) * r, straight + Math.sin(a) * rise], n: [n[0] / l, n[1] / l] }
    },
  }
}

/** Soft furnishing for shelters with a fire down the middle. */
function hearthRow(b: Builder, at: V3[], power: number) {
  for (const p of at) {
    b.piece(
      'stone',
      () => {
        const n = b.level ? 6 : 9
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2
          b.stone([0.2, 0.13, 0.16], {
            at: [p[0] + Math.cos(a) * 0.42, p[1] - 0.02, p[2] + Math.sin(a) * 0.42],
            from: 'base',
            turn: -a + 1.57,
            surface: 'fieldstone',
            rounded: 0.4,
            cuts: 7,
          })
        }
        for (let i = 0; i < 4; i++) {
          const a = i * 1.6 + 0.3
          b.log(
            [
              [p[0] + Math.cos(a) * 0.3, p[1] + 0.05, p[2] + Math.sin(a) * 0.3],
              [p[0] - Math.cos(a) * 0.12, p[1] + 0.13, p[2] - Math.sin(a) * 0.12],
            ],
            0.035,
            { surface: 'bark-dead', tint: '#7d7068' },
          )
        }
        embers(b, 0.2, [p[0], p[1] + 0.05, p[2]], power)
      },
      { anchored: true },
    )
  }
}

/** Curved bark or mat walls over a frame of bent poles, along Z. */
function barkVault(
  b: Builder,
  c: BuildContext,
  o: { w: number; h: number; l: number; straight: number; tones: readonly string[]; smoke: number },
) {
  const { w, h, l, straight, tones } = o
  const curve = vault(w, h, straight)
  const point = (t: number, z: number, out = 0): V3 => {
    const { p, n } = curve.at(t)
    return [p[0] + n[0] * out, p[1] + n[1] * out, z]
  }
  const hoop = (z: number, out: number, r: number, surface: string) => {
    const n = b.level === 0 ? 20 : 9
    const wander = [b.rng.range(-0.04, 0.04), b.rng.range(-0.05, 0.05)]
    b.log(
      Array.from({ length: n + 1 }, (_, i): V3 => {
        const q = point(i / n, z, out)
        return [q[0], q[1] + Math.sin((i / n) * Math.PI) * wander[0], q[2] + Math.sin((i / n) * Math.PI * 2) * wander[1]]
      }),
      r,
      { surface, bevel: 0.004 },
    )
  }
  const bays = Math.max(2, Math.round(l / 1.5))
  const step = l / bays
  // Frame inside, then sheets, then outer poles that hold them down.
  for (let i = 0; i <= bays; i++) b.piece('wood', () => hoop(-l / 2 + i * step, -0.06, 0.04, 'wood-weathered'), { anchored: true })
  const rails = 7
  for (let k = 1; k < rails; k++)
    b.piece('wood', () =>
      b.log([point(k / rails, -l / 2 - 0.05, -0.12), point(k / rails, 0, -0.12), point(k / rails, l / 2 + 0.05, -0.12)], 0.028, {
        surface: 'wood-weathered',
      }),
    )
  const rows = Math.max(4, Math.round(curve.length / 1.15 / 2) * 2)
  // Smoke gaps along the top.
  const holes = Array.from({ length: o.smoke }, (_, i) => ((i + 0.5) / o.smoke - 0.5) * l)
  for (let k = 0; k < rows; k++) {
    const left = k < rows / 2
    const shift = k % 2 ? 0.5 : 0
    for (let i = -1; i < bays; i++) {
      const [z0, z1] = [Math.max(-l / 2, -l / 2 + (i + shift) * step), Math.min(l / 2, -l / 2 + (i + 1 + shift) * step)]
      if (z1 - z0 < 0.1) continue
      // Higher sheets lap over lower ones.
      const level = left ? k : rows - 1 - k
      const [t0, t1] = left
        ? [k / rows - (k ? 0.02 : 0), (k + 1) / rows + 0.004]
        : [(k + 1) / rows + (k < rows - 1 ? 0.02 : 0), k / rows - 0.004]
      const top = level === rows / 2 - 1
      const gap = top && holes.some((z) => z > z0 + 0.1 && z < z1 - 0.1)
      const end = gap ? t0 + (t1 - t0) * 0.62 : t1
      b.piece('wood', () => {
        const n = b.level === 0 ? 7 : b.level === 1 ? 4 : 2
        const [flare, slip, tone] = [b.rng.range(0.02, 0.05), b.rng.range(-0.02, 0.02), b.rng.pick(tones)]
        const path = Array.from({ length: n + 1 }, (_, j): V3 => {
          const u = j / n
          return point(t0 + (end - t0) * u + (j === 0 ? slip * 0.1 : 0), (z0 + z1) / 2, 0.012 + flare * (1 - u) ** 2 + level * 0.004)
        })
        b.sweep(path, rect(z1 - z0 + 0.09, 0.022), { up: undefined, surface: 'bark-sheet', tint: tone, bevel: 0.005, crease: 60 })
      })
    }
  }
  for (let i = 0; i <= bays; i++)
    b.piece('wood', () => hoop(-l / 2 + Math.min(l - 0.1, Math.max(0.1, i * step + step * 0.12)), 0.085, 0.026, 'bark-dead'), {
      anchored: true,
    })
  for (const t of [0.13, 0.3, 0.7, 0.87])
    b.piece('wood', () => b.log([point(t, -l / 2, 0.11), point(t, 0, 0.115), point(t, l / 2, 0.11)], 0.024, { surface: 'bark-dead' }))

  // End walls, with a doorway at the front.
  const dw = 0.55
  const dh = 1.75
  for (const s of [-1, 1]) {
    const columns = Math.max(3, Math.round(w / 0.95))
    const z = s * (l / 2 - 0.03)
    const high = (x: number) => {
      const u = Math.min(1, Math.abs(x) / (w / 2))
      return straight + (h - straight) * Math.sqrt(Math.max(0, 1 - u * u)) - 0.02
    }
    const panel = (x0: number, x1: number, y0: number, lift: number) =>
      b.piece(
        'wood',
        () => {
          const n = b.level ? 2 : 5
          const top = Array.from({ length: n + 1 }, (_, i): V2 => {
            const x = x1 + ((x0 - x1) * i) / n
            return [x, Math.max(y0 + 0.05, high(x))]
          })
          b.extrude([[x0, y0], [x1, y0], ...top], 0.022, {
            at: [0, 0, z + s * lift],
            surface: 'bark-sheet',
            tint: b.rng.pick(tones),
            bevel: 0.004,
          })
        },
        { anchored: y0 < 0.1 },
      )
    const door = s < 0
    for (let i = 0; i < columns; i++) {
      const [x0, x1] = [-w / 2 + (w * i) / columns, -w / 2 + (w * (i + 1)) / columns]
      const lift = (i % 2) * 0.024
      if (!door || x1 < -dw + 0.01 || x0 > dw - 0.01) panel(x0 - 0.03, x1 + 0.03, -0.05, lift)
      else {
        if (x0 < -dw) panel(x0 - 0.03, -dw, -0.05, lift)
        if (x1 > dw) panel(dw, x1 + 0.03, -0.05, lift)
      }
    }
    if (door) panel(-dw - 0.03, dw + 0.03, dh, 0.03)
    for (const y of [0.75, 1.75, 2.5]) {
      if (y > h - 0.3) continue
      const half = (w / 2) * Math.sqrt(Math.max(0, 1 - (Math.max(0, y - straight) / (h - straight)) ** 2))
      for (const [a, d] of door && y < dh
        ? [
            [-half, -dw],
            [dw, half],
          ]
        : [[-half, half]])
        b.piece('wood', () =>
          b.log(
            [
              [a, y, z + s * 0.06],
              [d, y, z + s * 0.06],
            ],
            0.024,
            { surface: 'bark-dead' },
          ),
        )
    }
    if (!door) continue
    for (const x of [-dw, dw])
      b.piece(
        'wood',
        () =>
          b.log(
            [
              [x, -0.1, z - 0.05],
              [x * 1.01, dh + 0.12, z - 0.05],
            ],
            0.045,
            { surface: 'wood-weathered' },
          ),
        { anchored: true },
      )
    b.piece('wood', () =>
      b.log(
        [
          [-dw - 0.14, dh, z - 0.06],
          [dw + 0.14, dh + 0.02, z - 0.06],
        ],
        0.04,
        { surface: 'wood-weathered' },
      ),
    )
    // A hide hangs in the doorway, pulled to one side.
    b.piece('cloth', () => {
      const [n, m] = [8, 10]
      const pull = c.doors === 'closed' ? 0.02 : 0.62
      b.sheet(
        Array.from({ length: n + 1 }, (_, i) =>
          Array.from({ length: m + 1 }, (_, j): V3 => {
            const [v, u] = [i / n, j / m]
            const x = (u - 0.5) * dw * 2.06
            const gather = pull * Math.sin(Math.min(1, v * 1.4) * Math.PI * 0.5)
            return [-x * (1 - gather) - gather * dw * 0.55, dh - 0.02 - v * (dh - 0.09), z - 0.09 - Math.sin(u * 13) * 0.025 * (0.4 + v)]
          }),
        ),
        { surface: 'hide', sway: 0.06, swayAt: (i) => i / n },
      )
    })
    b.anchor('door', [0, 0, z], { dir: [0, 0, -1], size: [dw * 2, dh] })
  }
  for (const z of holes) b.anchor('smoke', [0, h + 0.1, z], { power: 0.5, name: 'smoke hole' })
  // Simple collision: two sides, two ends, one lid.
  for (const s of [-1, 1])
    b.collide(
      { kind: 'box', half: [0.08, (straight + 0.5) / 2, l / 2] },
      { at: [s * (w / 2), (straight + 0.5) / 2, 0], surface: 'bark-sheet' },
    )
  b.collide({ kind: 'box', half: [w / 2, h / 2, 0.06] }, { at: [0, h / 2, l / 2], surface: 'bark-sheet' })
  for (const s of [-1, 1])
    b.collide({ kind: 'box', half: [(w / 2 - dw) / 2, h / 2, 0.06] }, { at: [s * (w / 4 + dw / 2), h / 2, -l / 2], surface: 'bark-sheet' })
  b.collide({ kind: 'box', half: [w * 0.36, 0.1, l / 2] }, { at: [0, h - 0.12, 0], surface: 'bark-sheet' })
}

defineBuildingStyle({
  name: 'bark-longhouse',
  about: 'A long house of bent poles covered in bark sheets, with fires down the middle and benches along the sides.',
  tags: ['home', 'hall', 'village', 'bark', 'enterable'],
  enterable: true,
  build(b, c) {
    const [w, l] = [c.options.width ?? c.rng.range(5.6, 6.4), c.options.depth ?? c.rng.range(13, 17)]
    const h = w * 0.76
    const fires = Math.max(2, Math.round(l / 5.5))
    barkVault(b, c, { w, h, l, straight: h * 0.42, tones: ['#ffffff', '#f3e9dc', '#e3d6c6', '#d8cbbb', '#f8f1e8'], smoke: fires })
    b.piece('earth', () => b.box([w - 0.1, 0.05, l - 0.1], { at: [0, 0.0, 0], surface: 'dirt', bevel: 0 }), { anchored: true })
    hearthRow(
      b,
      Array.from({ length: fires }, (_, i): V3 => [0, 0.03, ((i + 0.5) / fires - 0.5) * l]),
      2.1,
    )
    // Sleeping benches with storage above.
    const n = Math.round(l / 2.4)
    for (const s of [-1, 1])
      for (let i = 0; i < n; i++) {
        const z = ((i + 0.5) / n - 0.5) * (l - 1)
        const long = (l - 1) / n - 0.12
        b.piece(
          'wood',
          () => {
            b.box([1.0, 0.06, long], { at: [s * (w / 2 - 0.68), 0.45, z], surface: 'bark-sheet', bevel: 0.01 })
            for (const q of [-1, 1])
              b.log(
                [
                  [s * (w / 2 - 1.12), 0, z + q * (long / 2 - 0.08)],
                  [s * (w / 2 - 1.12), 0.44, z + q * (long / 2 - 0.08)],
                ],
                0.045,
                { surface: 'wood-weathered' },
              )
            b.box([0.92, 0.07, long - 0.2], {
              at: [s * (w / 2 - 0.68), 0.5, z],
              surface: i % 2 ? 'fur' : 'hide',
              tint: ['#ffffff', '#c9ab86', '#8f7a64'][i % 3],
              bevel: 0.03,
              loose: 0.02,
            })
          },
          { anchored: true },
        )
        b.piece('wood', () => b.box([0.8, 0.04, long], { at: [s * (w / 2 - 0.62), h * 0.5, z], surface: 'bark-sheet', bevel: 0.008 }))
      }
  },
})

defineBuildingStyle({
  name: 'bark-lodge',
  about: 'A small round-roofed house of bent saplings and bark, warm enough for deep winter.',
  tags: ['home', 'wild', 'bark', 'enterable'],
  enterable: true,
  build(b, c) {
    const w = c.options.width ?? c.rng.range(4, 4.6)
    const [rx, h] = [w / 2, w * 0.56]
    const rz = rx * c.rng.range(1.0, 1.15)
    const dome = (a: number, e: number, out = 0): V3 => {
      // A dome with steep sides.
      const flat = Math.cos(e) ** 0.8
      return [Math.sin(a) * flat * (rx + out), Math.sin(e) ** 0.92 * (h + out), Math.cos(a) * flat * (rz + out)]
    }
    const half = Math.PI / 2
    const ribs = 12
    const curve = (a: number, out: number, n: number) => Array.from({ length: n + 1 }, (_, i): V3 => dome(a, (i / n) * half * 0.99, out))
    const gap = 0.24
    for (let i = 0; i < ribs; i++) {
      const a = ((i + 0.5) / ribs) * Math.PI * 2
      b.piece('wood', () => b.log(curve(a, -0.05, b.level ? 5 : 10), (t) => 0.036 - t * 0.014, { surface: 'wood-weathered' }), {
        anchored: true,
      })
    }
    const rings = 5
    const tones = ['#ffffff', '#f3e9dc', '#e3d6c6', '#d8cbbb', '#f8f1e8']
    for (let k = 0; k < rings; k++) {
      const [e0, e1] = [(k / rings) * half - (k ? 0.045 : 0), ((k + 1) / rings) * half * (k === rings - 1 ? 0.94 : 1.01)]
      const around = [10, 10, 9, 7, 5][k]
      const door = k < 2 ? gap * 1.05 : 0
      for (let i = 0; i < around; i++) {
        const span = Math.PI * 2 - door * 2
        const [a0, a1] = [Math.PI + door + (span * (i - 0.06)) / around, Math.PI + door + (span * (i + 1.06)) / around]
        const [flare, tone, slip] = [b.rng.range(0.025, 0.055), b.rng.pick(tones), b.rng.range(-0.015, 0.015)]
        const trimmed = door ? [Math.max(a0, Math.PI + door), Math.min(a1, Math.PI * 3 - door)] : [a0, a1]
        b.piece(
          'wood',
          () => {
            const [n, m] = b.level === 0 ? [5, 6] : [2, 3]
            const at = (i2: number, j: number, inner: boolean): V3 => {
              const [u, v] = [j / m, i2 / n]
              const e = e0 + slip * (1 - v) + (e1 - e0) * v
              return dome(
                trimmed[0] + (trimmed[1] - trimmed[0]) * u,
                Math.max(0, e),
                0.02 + k * 0.012 + flare * (1 - v) ** 2 + (i % 2) * 0.014 - (inner ? 0.022 : 0),
              )
            }
            const outer = Array.from({ length: n + 1 }, (_, r) => Array.from({ length: m + 1 }, (_, q) => at(n - r, m - q, false)))
            b.sheet(outer, { surface: 'bark-sheet', tint: tone, sway: 0 })
          },
          { anchored: k === 0 },
        )
      }
    }
    // Poles and cords outside hold the bark down.
    for (let i = 0; i < 9; i++) {
      const a = Math.PI + 0.36 + (i / 8) * (Math.PI * 2 - 0.72)
      b.piece('wood', () => b.log(curve(a, 0.1, b.level ? 5 : 10).slice(0, b.level ? 5 : 9), 0.022, { surface: 'bark-dead' }), {
        anchored: true,
      })
    }
    for (const [e, open] of [
      [0.42, 0.3],
      [0.98, 0],
    ])
      b.piece('cloth', () =>
        b.tube(
          Array.from({ length: 25 }, (_, i): V3 => dome(Math.PI + open + (i / 24) * (Math.PI * 2 - open * 2), e, 0.125)),
          0.014,
          { surface: 'rope', sides: 5 },
        ),
      )
    // The doorway follows the curve: two bent posts, a lintel, and a hide.
    const high = (2 / rings) * half
    const dh = dome(Math.PI, high)[1]
    for (const s of [-1, 1])
      b.piece(
        'wood',
        () =>
          b.log(
            Array.from({ length: 7 }, (_, i): V3 => dome(Math.PI + s * gap, (i / 6) * high * 1.06, 0.05)),
            0.042,
            { surface: 'wood-weathered' },
          ),
        { anchored: true },
      )
    b.piece('wood', () =>
      b.log(
        Array.from({ length: 5 }, (_, i): V3 => dome(Math.PI + (i / 4 - 0.5) * gap * 2.5, high, 0.085)),
        0.038,
        { surface: 'wood-weathered' },
      ),
    )
    b.piece('cloth', () => {
      const [n, m] = b.level ? [4, 4] : [9, 10]
      const pull = c.doors === 'closed' ? 0.03 : 0.6
      b.sheet(
        Array.from({ length: n + 1 }, (_, i) =>
          Array.from({ length: m + 1 }, (_, j): V3 => {
            const [v, u] = [i / n, j / m]
            const gather = pull * Math.min(1, v * 1.5)
            const a = -(u - 0.5) * 2 * gap * (1 - gather) - gather * gap * 0.5
            return dome(Math.PI - a, Math.max(0.03, (1 - v) * high), 0.055 + Math.sin(u * 14) * 0.018 * (0.4 + v))
          }),
        ),
        { surface: 'hide', sway: 0.05, swayAt: (i) => i / n },
      )
    })
    b.anchor('door', [0, 0, -rz], { dir: [0, 0, -1], size: [Math.sin(gap) * rx * 2, dh] })
    b.piece(
      'earth',
      () =>
        b.lathe(
          [
            [rx - 0.05, 0],
            [rx - 0.05, 0.03],
          ],
          { surface: 'dirt', segments: 18, bevel: 0 },
        ),
      { anchored: true },
    )
    hearthRow(b, [[0, 0.03, 0]], 2.2)
    for (const s of [-1, 1])
      b.piece('cloth', () =>
        b.box([0.8, 0.14, 1.7], {
          at: [s * (rx - 0.75), 0.08, 0.25],
          surface: 'fur',
          tint: s < 0 ? '#c9ab86' : '#ffffff',
          bevel: 0.04,
          loose: 0.03,
        }),
      )
    b.anchor('smoke', [0, h + 0.1, 0], { power: 0.5, name: 'smoke hole' })
    for (let i = 1; i < 10; i++) {
      const a = Math.PI + (i / 10) * Math.PI * 2
      b.collide(
        { kind: 'box', half: [(Math.PI * rx) / 9, h * 0.4, 0.07] },
        { at: [Math.sin(a) * rx * 0.97, h * 0.4, Math.cos(a) * rz * 0.97], turn: a, surface: 'bark-sheet' },
      )
    }
    b.collide({ kind: 'box', half: [rx * 0.65, 0.08, rz * 0.65] }, { at: [0, h - 0.18, 0], surface: 'bark-sheet' })
  },
})

defineBuildingStyle({
  name: 'watchtower',
  about: 'A lookout on tall braced legs, with a ladder, a railing, and a roof.',
  tags: ['defense', 'village', 'wood'],
  build(b, c) {
    const h = c.rng.range(6.2, 7.6)
    const [low, top] = [2.05, 1.5]
    const at = (sx: number, sz: number, y: number): V3 => {
      const r = low + (top - low) * (y / h)
      return [sx * r, y, sz * r]
    }
    const corners: V2[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]
    const look: PartOptions = { surface: 'bark-pine', bevel: 0.012 }
    const post = h + 2.25
    for (const [x, z] of corners) {
      b.piece('wood', () => b.log([at(x, z, -0.3), at(x, z, h / 2), at(x, z, h)], (t) => 0.15 - t * 0.02, look), { anchored: true })
      b.piece('wood', () => b.log([at(x, z, h), [x * top, post, z * top]], 0.095, { ...look }))
      b.piece(
        'stone',
        () => {
          for (let i = 0; i < 5; i++) {
            const a = i * 1.3 + x + z
            b.stone([0.4, 0.3, 0.34], {
              at: [x * low + Math.cos(a) * 0.3, -0.06, z * low + Math.sin(a) * 0.3],
              from: 'base',
              turn: a,
              surface: 'fieldstone',
              rounded: 0.4,
            })
          }
        },
        { anchored: true },
      )
    }
    // Rails and crossed braces on every side.
    const tiers = 2
    for (let k = 0; k < 4; k++) {
      const [a, d] = [corners[k], corners[(k + 1) % 4]]
      for (let i = 0; i < tiers; i++) {
        const [y0, y1] = [0.7 + (i * (h - 0.9)) / tiers, 0.7 + ((i + 1) * (h - 0.9)) / tiers]
        b.piece('wood', () => b.log([at(a[0], a[1], y0), at(d[0], d[1], y0)], 0.075, look))
        for (const [p, q, out] of [
          [a, d, 0.05],
          [d, a, -0.05],
        ] as const)
          b.piece('wood', () => {
            const [s, e] = [at(p[0], p[1], y0), at(q[0], q[1], y1)]
            const n: V3 = [((a[0] + d[0]) / 2) * out, 0, ((a[1] + d[1]) / 2) * out]
            b.log(
              [
                [s[0] + n[0], s[1], s[2] + n[2]],
                [e[0] + n[0], e[1], e[2] + n[2]],
              ],
              0.06,
              look,
            )
          })
      }
    }
    // The platform.
    const r = top + 0.62
    for (let i = -2; i <= 2; i++)
      b.piece('wood', () =>
        b.log(
          [
            [(i / 2) * (r - 0.14), h - 0.02, -r],
            [(i / 2) * (r - 0.14), h - 0.02, r],
          ],
          0.085,
          look,
        ),
      )
    for (let i = 0; i < 4; i++) {
      const hole = i === 3
      b.piece('wood', () => {
        const n = 4
        for (let k = 0; k < n; k++) {
          const z = -r + (r * 2 * (i * n + k + 0.5)) / (n * 4)
          const x0 = hole && z > r - 1.0 ? -r : -r
          const x1 = hole ? r - 0.95 : r
          b.box([x1 - x0, 0.045, (r * 2) / (n * 4) - 0.008], {
            at: [(x0 + x1) / 2, h + 0.09, z],
            surface: 'wood-weathered',
            bevel: 0.006,
            loose: 0.004,
          })
        }
      })
    }
    const trim: PartOptions = { surface: 'wood-weathered', bevel: 0.008 }
    const y = h + 0.11
    const e = r - 0.07
    b.piece('wood', () =>
      railing(
        b,
        [
          [-e, y, e],
          [-e, y, -e],
          [e, y, -e],
          [e, y, e],
        ],
        0.95,
        trim,
        0.3,
      ),
    )
    b.piece('wood', () =>
      railing(
        b,
        [
          [-e, y, e],
          [e - 0.95, y, e],
        ],
        0.95,
        trim,
        0.3,
      ),
    )
    // The ladder comes up through the gap at the back.
    const lx = r - 0.5
    b.piece(
      'wood',
      () => {
        for (const s of [-1, 1])
          b.log(
            [
              [lx + s * 0.23, -0.1, r + 0.95],
              [lx + s * 0.21, h + 1.0, r - 0.18],
            ],
            0.038,
            { surface: 'wood-weathered' },
          )
        const n = Math.round(h / 0.34)
        for (let i = 1; i < n; i++) {
          const t = i / n
          const p = mix3([lx, -0.1, r + 0.95], [lx, h + 0.12, r - 0.08], t)
          b.log(
            [
              [p[0] - 0.25, p[1], p[2]],
              [p[0] + 0.25, p[1], p[2]],
            ],
            0.02,
            { surface: 'wood-weathered' },
          )
        }
      },
      { anchored: true },
    )
    const roof = {
      kind: 'hip',
      cover: c.pick('cover', ['shingles', 'thatch', 'boards'], 'shingles') === 'thatch' ? 'thatch' : 'shingles',
      eave: 0.5,
      pitch: [38, 42],
      tint: ['#ffffff', '#d9c7b3', '#b9aea2'],
      trim: 'wood-weathered',
    } as const
    for (let k = 0; k < 4; k++) {
      const [a, d] = [corners[k], corners[(k + 1) % 4]]
      b.piece('wood', () =>
        b.log(
          [
            [a[0] * top * 1.08, post - 0.06, a[1] * top * 1.08],
            [d[0] * top * 1.08, post - 0.06, d[1] * top * 1.08],
          ],
          0.075,
          look,
        ),
      )
    }
    const shape = planRoof(roof, top * 2, top * 2, post, 40)
    for (const s of shape.slopes) drawSlope(b, c, roof, s, { rafters: true })
    for (const line of shape.ridges) capRidge(b, c, roof, line)
    b.piece('wood', () => {
      nest(b, 'lantern', { at: [0, post - 0.5, 0], scale: 0.9 })
    })
    b.anchor('light', [0, post - 0.4, 0], { color: '#ffb45e', power: 0.9, size: [6, 6] })
    b.collide({ kind: 'box', half: [r, 0.07, r - 0.5] }, { at: [0, h + 0.05, -0.5], surface: 'planks' })
    b.collide({ kind: 'box', half: [r - 0.48, 0.07, 0.5] }, { at: [-0.48, h + 0.05, r - 0.5], surface: 'planks' })
    for (const [x, z] of corners)
      b.collide({ kind: 'capsule', radius: 0.15, halfHeight: h / 2 - 0.15 }, { at: at(x, z, h / 2), surface: 'wood' })
    for (const [px, pz, hx, hz] of [
      [0, -e, r, 0.05],
      [-e, 0, 0.05, r],
      [e, -0.4, 0.05, r - 0.4],
    ])
      b.collide({ kind: 'box', half: [hx, 0.5, hz] }, { at: [px, y + 0.5, pz], surface: 'wood' })
  },
})

defineBuildingStyle({
  name: 'bell-tower',
  about: 'An open timber frame on stone feet, with a great bronze bell under a small steep roof.',
  tags: ['sacred', 'village', 'town', 'wood'],
  build(b, c) {
    const h = c.rng.range(4.5, 5)
    const size = c.rng.range(1.05, 1.16)
    const [low, top] = [1.5, 1.08]
    const at = (sx: number, sz: number, y: number): V3 => {
      const r = low + (top - low) * (y / h)
      return [sx * r, y, sz * r]
    }
    const corners: V2[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]
    const timber: PartOptions = { surface: 'wood-weathered', bevel: 0.014 }
    const beam = (from: V3, to: V3, wide: number, deep: number) => b.piece('wood', () => b.beam(from, to, wide, deep, timber))
    // Braces stop where the bell begins, so that nothing keeps the sound in.
    const [sill, waist] = [0.72, h * 0.5]
    for (const [x, z] of corners) {
      b.piece(
        'stone',
        () => b.stone([0.58, 0.52, 0.56], { at: [x * low, -0.12, z * low], from: 'base', surface: 'stone', cuts: 11, rounded: 0.14 }),
        {
          anchored: true,
        },
      )
      // In two lengths, so that a blow to the foot doesn't take the whole corner.
      beam(at(x, z, 0.36), at(x, z, waist), 0.21, 0.21)
      beam(at(x, z, waist), at(x, z, h), 0.2, 0.2)
      b.collide({ kind: 'capsule', radius: 0.16, halfHeight: h / 2 - 0.16 }, { at: at(x, z, h / 2), surface: 'wood' })
    }
    for (let k = 0; k < 4; k++) {
      const [p, q] = [corners[k], corners[(k + 1) % 4]]
      beam(at(p[0], p[1], sill), at(q[0], q[1], sill), 0.13, 0.13)
      beam(at(p[0], p[1], waist), at(q[0], q[1], waist), 0.14, 0.15)
      beam(at(p[0] * 1.05, p[1] * 1.05, h), at(q[0] * 1.05, q[1] * 1.05, h), 0.17, 0.19)
      // The two crossed braces pass each other, one a little outside the other.
      const out = (v: V3, s: number): V3 => [v[0] + (p[0] + q[0]) * 0.028 * s, v[1], v[2] + (p[1] + q[1]) * 0.028 * s]
      beam(out(at(p[0], p[1], sill), 1), out(at(q[0], q[1], waist), 1), 0.1, 0.07)
      beam(out(at(q[0], q[1], sill), -1), out(at(p[0], p[1], waist), -1), 0.1, 0.07)
      for (const [from, to] of [
        [p, q],
        [q, p],
      ])
        beam(at(from[0], from[1], h - 0.8), mix3(at(from[0], from[1], h), at(to[0], to[1], h), 0.34), 0.1, 0.09)
    }

    // The bell has a beam of its own, across the middle.
    beam([-top - 0.08, h + 0.06, 0], [top + 0.08, h + 0.06, 0], 0.21, 0.22)
    b.piece('metal', () => {
      const iron: PartOptions = { surface: 'iron', bevel: 0.003 }
      for (const x of [-0.1, 0.1]) {
        for (const z of [-1, 1]) b.box([0.045, 0.3, 0.014], { at: [x, h + 0.04, z * 0.118], ...iron })
        b.box([0.045, 0.014, 0.25], { at: [x, h + 0.183, 0], ...iron })
      }
    })
    let drop = 0
    b.group({ at: [0, h - 0.03, 0] }, () => {
      drop = hangingBell(b, size, 'church')
    })
    b.collide({ kind: 'cylinder', radius: size * 0.42, halfHeight: drop / 2 }, { at: [0, h - 0.03 - drop / 2, 0], surface: 'bronze' })
    // Its rope ends in a knot where a hand finds it.
    b.piece('cloth', () => {
      b.rope(
        [
          [0.02, h - drop + 0.08, 0.01],
          [0.03, 2.2, 0.02],
          [0.02, 1.15, 0.01],
        ],
        0.016,
      )
      b.ball(0.045, { at: [0.02, 1.13, 0.01], surface: 'rope' })
    })
    b.anchor('interact', [0, 0, -0.5], { dir: [0, 0, 1], name: 'rope' })

    const roof = {
      kind: 'hip',
      cover: 'shingles',
      eave: 0.3,
      pitch: [47, 52],
      curve: 0.04,
      tint: ['#ffffff', '#d9c7b3', '#b9aea2'],
      trim: 'wood-weathered',
      finial: 'spike',
    } as const
    const shape = planRoof(roof, top * 2.1, top * 2.1, h + 0.12, c.rng.range(...roof.pitch))
    for (const s of shape.slopes) drawSlope(b, c, roof, s, { rafters: true })
    for (const line of shape.ridges) capRidge(b, c, roof, line)
    b.collide({ kind: 'box', half: [top * 0.9, 0.45, top * 0.9] }, { at: [0, h + 0.6, 0], surface: 'wood' })
  },
})

defineBuildingStyle({
  name: 'market-stall',
  about: 'A counter under a striped awning, set out with goods.',
  tags: ['trade', 'town', 'village', 'cloth'],
  build(b, c) {
    const w = c.options.width ?? c.rng.range(2.6, 3.4)
    const d = 1.9
    const [front, back] = [2.15, 2.65]
    const dye = c.options.with ? '#8f3b2e' : c.rng.pick(dyes)
    const pale = '#efe6d2'
    for (const s of [-1, 1]) {
      b.piece('wood', () => b.box([0.09, front, 0.09], { at: [s * (w / 2), 0, -d / 2], from: 'base', surface: 'wood', loose: 0.012 }), {
        anchored: true,
      })
      b.piece('wood', () => b.box([0.09, back, 0.09], { at: [s * (w / 2), 0, d / 2], from: 'base', surface: 'wood', loose: 0.012 }), {
        anchored: true,
      })
      b.piece('wood', () =>
        b.beam([s * (w / 2), front - 0.05, -d / 2 - 0.05], [s * (w / 2), back - 0.05, d / 2 + 0.05], 0.07, 0.08, { surface: 'wood' }),
      )
      b.piece('wood', () =>
        b.beam([s * (w / 2), 1.45, -d / 2 + 0.05], [s * (w / 2 - 0.42), front - 0.03, -d / 2], 0.05, 0.06, { surface: 'wood' }),
      )
    }
    for (const [z, y] of [
      [-d / 2, front],
      [d / 2, back],
    ])
      b.piece('wood', () => b.beam([-w / 2 - 0.12, y - 0.02, z], [w / 2 + 0.12, y - 0.02, z], 0.07, 0.08, { surface: 'wood' }))
    // The awning, in stripes, with a scalloped edge that hangs over the front.
    const stripes = Math.round(w / 0.34) | 1
    const [x0, wide] = [-w / 2 - 0.22, w + 0.44]
    const roofY = (t: number, u: number) =>
      back + 0.04 + (front - back + 0.02) * t - Math.sin(t * Math.PI) * 0.07 * (0.5 + 0.5 * Math.cos(u * Math.PI * 4)) + 0.055
    for (let i = 0; i < stripes; i++)
      b.piece('cloth', () => {
        const [n, m] = b.level === 0 ? [8, 3] : [3, 1]
        const tint = i % 2 ? pale : dye
        const at = (r: number, q: number): V3 => {
          const [t, u] = [r / n, (i + q / m) / stripes]
          return [x0 + wide * u, roofY(t, u), d / 2 + 0.15 - t * (d + 0.42)]
        }
        const rows = Array.from({ length: n + 1 }, (_, r) => Array.from({ length: m + 1 }, (_, q) => at(r, m - q)))
        const [ey, ez] = [roofY(1, 0), d / 2 + 0.15 - (d + 0.42)]
        for (let k = 1; k <= 2; k++)
          rows.push(
            Array.from({ length: m + 1 }, (_, q): V3 => {
              const u = 1 - q / m
              return [x0 + (wide * (i + u)) / stripes, ey - k * 0.1 - (k === 2 ? Math.sin(u * Math.PI) * 0.09 : 0), ez - 0.012 * k]
            }),
          )
        b.sheet(rows, {
          surface: 'linen',
          tint,
          sway: 0.05,
          swayAt: (r) => (r > n ? 0.4 + (r - n) * 0.3 : Math.sin((r / n) * Math.PI) * 0.35),
        })
      })
    // The counter: a sloping display in front of a flat top.
    const top = 0.86
    b.piece(
      'wood',
      () => {
        const n = 4
        for (let i = 0; i < n; i++)
          b.box([w - 0.1, 0.035, 0.16], { at: [0, top, -d / 2 + 0.12 + i * 0.165], surface: 'wood', bevel: 0.008, loose: 0.003 })
        for (const s of [-1, 1]) {
          b.box([0.08, top, 0.08], { at: [s * (w / 2 - 0.16), 0, -d / 2 + 0.62], from: 'base', surface: 'wood' })
          b.box([0.05, 0.1, 0.62], { at: [s * (w / 2 - 0.16), top - 0.07, -d / 2 + 0.36], surface: 'wood' })
        }
      },
      { anchored: true },
    )
    b.piece(
      'wood',
      () => {
        const n = Math.round(w / 0.19)
        for (let i = 0; i < n; i++)
          b.box([(w - 0.1) / n - 0.005, top - 0.06, 0.022], {
            at: [((i + 0.5) / n - 0.5) * (w - 0.1), 0.02, -d / 2 + 0.03],
            from: 'base',
            surface: 'wood-weathered',
            bevel: 0.004,
            loose: 0.004,
          })
        for (const y of [0.16, 0.7]) b.box([w - 0.06, 0.07, 0.024], { at: [0, y, -d / 2 + 0.006], surface: 'wood', bevel: 0.005 })
      },
      { anchored: true },
    )
    // Goods.
    const goods = [
      { name: 'basket', s: 0.62, y: 0 },
      { name: 'bread', s: 1, y: 0 },
      { name: 'crate', s: 0.5, y: 0 },
      { name: 'cheese', s: 1.05, y: 0 },
      { name: 'gourd', s: 0.95, y: 0 },
      { name: 'bottle', s: 1, y: 0 },
      { name: 'urn', s: 0.34, y: 0 },
      { name: 'ham', s: 0.8, y: 0 },
    ]
    const picks = c.rng.shuffle([...goods])
    const n = Math.max(4, Math.round(w / 0.55))
    for (let i = 0; i < n; i++) {
      const g = picks[i % picks.length]
      const x = ((i + 0.5) / n - 0.5) * (w - 0.5)
      b.piece('wood', () => nest(b, g.name, { at: [x, top + 0.02, -d / 2 + 0.34 + (i % 2) * 0.12], turn: i * 1.7, scale: g.s }))
    }
    b.piece('wood', () => nest(b, 'crate', { at: [-w / 2 + 0.45, 0, d / 2 - 0.42], turn: 0.2, scale: 0.85 }))
    b.piece('wood', () => nest(b, 'sack', { at: [w / 2 - 0.42, 0, d / 2 - 0.35], turn: 1 }))
    b.piece('wood', () => nest(b, 'barrel', { at: [w / 2 + 0.42, 0, -d / 2 + 0.25], scale: 0.8 }))
    b.piece('cloth', () => b.rope(hang([-w / 2, front - 0.16, -d / 2], [w / 2, front - 0.16, -d / 2], 0.09, 12), 0.008))
    b.piece('wood', () => nest(b, 'lantern', { at: [0, front - 0.52, -d / 2 + 0.02], scale: 0.7 }))
    b.anchor('light', [0, front - 0.4, -d / 2], { color: '#ffb45e', power: 0.6 })
    b.anchor('interact', [0, 1, -d / 2 - 0.6], { dir: [0, 0, 1], name: 'trade' })
    b.collide({ kind: 'box', half: [w / 2, top / 2, 0.36] }, { at: [0, top / 2, -d / 2 + 0.34], surface: 'wood' })
    for (const s of [-1, 1])
      for (const [z, y] of [
        [-d / 2, front],
        [d / 2, back],
      ])
        b.collide({ kind: 'box', half: [0.05, y / 2, 0.05] }, { at: [s * (w / 2), y / 2, z], surface: 'wood' })
  },
})
