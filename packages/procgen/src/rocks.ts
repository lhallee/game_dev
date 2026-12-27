import type { Rng } from '@gf/core'
import type { Builder } from './geo/builder.ts'
import { type MakeOptions, type Model, makeModel } from './geo/model.ts'
import { boxPoly, cut, type Poly, rockPoly, tidy } from './geo/poly.ts'
import { add, dot3, len3, mix3, mul, ngon, sub, unit, type V2, type V3 } from './geo/shapes.ts'

export type RockKind = 'boulder' | 'slab' | 'scree' | 'stack' | 'standing' | 'cliff' | 'arch' | 'crystal' | 'icicles'

export interface RockOptions extends MakeOptions {
  kind?: RockKind
  /** Width, height, and depth in meters. One number scales the usual proportions. */
  size?: number | V3
  /** A stone from the surface library. */
  surface?: string
  tint?: string
}

const usual: Record<RockKind, { size: V3; surface: string }> = {
  boulder: { size: [2.2, 1.6, 1.9], surface: 'rock' },
  slab: { size: [2.6, 0.5, 1.9], surface: 'rock' },
  scree: { size: [3.6, 0.7, 3.6], surface: 'rock' },
  stack: { size: [2.6, 6.5, 2.4], surface: 'rock' },
  standing: { size: [1.1, 3.1, 0.6], surface: 'stone' },
  cliff: { size: [8, 7, 3.2], surface: 'rock' },
  arch: { size: [9, 6, 2.6], surface: 'rock' },
  crystal: { size: [1.8, 1.7, 1.8], surface: 'crystal' },
  icicles: { size: [2.4, 1.3, 0.5], surface: 'ice' },
}

export const rocks = {
  kinds: Object.keys(usual) as RockKind[],
  /** Build a rock formation. It stands on the ground and reaches a little below it, so it sits well on slopes. */
  make(o: RockOptions = {}): Model {
    const kind = o.kind ?? 'boulder'
    const base = usual[kind]
    const size: V3 = Array.isArray(o.size)
      ? (o.size as unknown as V3)
      : (base.size.map((v) => (v * ((o.size as number) ?? base.size[0])) / base.size[0]) as unknown as V3)
    const big = Math.max(...size)
    return makeModel(
      (b) => {
        b.use({ surface: o.surface ?? base.surface, tint: o.tint ?? '#ffffff', bevel: Math.min(0.09, 0.012 + big * 0.012), wear: 0.7 })
        recipes[kind](b, size)
      },
      { collide: ['boulder', 'slab', 'icicles'].includes(kind) ? 'hull' : 'pieces', small: [big * 0.03, big * 0.1], seed: 1, ...o },
    )
  },
}

const recipes: Record<RockKind, (b: Builder, s: V3) => void> = {
  boulder(b, s) {
    const h = b.rng.fork('main')
    b.poly(weathered(h, s, { rounded: 0.62, cuts: 15, chips: 16 }, b.level), { at: [0, s[1] * 0.38, 0], turn: h.range(0, 6.28) })
    // Small ones broken off the big one.
    const n = b.rng.int(1, 3)
    for (let i = 0; i < n; i++) {
      const a = b.rng.range(0, 6.28)
      const k = b.rng.range(0.16, 0.32)
      const p: V3 = [Math.cos(a) * s[0] * 0.56, s[1] * k * 0.3, Math.sin(a) * s[2] * 0.56]
      b.poly(weathered(b.rng.fork(i), [s[0] * k, s[1] * k * 0.9, s[2] * k], { rounded: 0.5, cuts: 11, chips: 4 }, b.level), {
        at: p,
        turn: [b.rng.range(-0.4, 0.4), a, 0],
      })
    }
  },
  slab(b, s) {
    b.poly(weathered(b.rng.fork('main'), s, { rounded: 0.3, cuts: 12, chips: 14 }, b.level), {
      at: [0, s[1] * 0.3, 0],
      turn: [b.rng.range(-0.1, 0.1), 0, b.rng.range(-0.1, 0.1)],
    })
  },
  scree(b, s) {
    pile(b, s, 34)
  },
  stack(b, s) {
    // A column split into chunks. Waves have worn it thin just above the base.
    const waist: V2[] = [
      [0, 1.12],
      [0.1, 0.8],
      [0.22, 0.74],
      [0.42, 0.98],
      [0.72, 0.84],
      [1, 0.6],
    ]
    const r = (t: number) => {
      const k = Math.max(
        1,
        waist.findIndex((w) => w[0] >= t),
      )
      const [a, c] = [waist[k - 1], waist[k]]
      return (a[1] + ((c[1] - a[1]) * (t - a[0])) / (c[0] - a[0])) * 0.5
    }
    const rows = Math.max(4, Math.round(s[1] / 1.15))
    const lean: V2 = [b.rng.range(-0.07, 0.07), b.rng.range(-0.07, 0.07)]
    const seeds: V3[] = []
    for (let i = 0; i < rows; i++) {
      const around = b.rng.int(3, 4)
      const turn = b.rng.range(0, 6.28)
      for (let k = 0; k < around; k++) {
        const a = turn + ((k + b.rng.range(-0.18, 0.18)) / around) * Math.PI * 2
        const y = ((i + 0.5 + b.rng.range(-0.16, 0.16)) / rows) * s[1]
        const q = r(y / s[1]) * 0.55
        seeds.push([Math.cos(a) * q * s[0] + lean[0] * y, y, Math.sin(a) * q * s[2] + lean[1] * y])
      }
    }
    const rng = b.rng.fork('faces')
    const block = boxPoly(s[0] * 2, s[1] * 1.1, s[2] * 2, [0, s[1] * 0.45, 0])
    const parts = chunks(block, seeds, [s[0] * 0.5, (s[1] / rows) * 0.8, s[2] * 0.5], ([x, y, z]) => {
      const a = Math.atan2((z - lean[1] * y) / s[2], (x - lean[0] * y) / s[0])
      const out = r(y / s[1]) * rng.range(0.92, 1.1)
      const faces = [-0.62, 0.05, 0.66].map((d): Plane => {
        const q = a + d + rng.range(-0.16, 0.16)
        const n = unit([Math.cos(q), rng.range(-0.22, 0.26), Math.sin(q)])
        return [n, dot3(n, [Math.cos(q) * out * s[0] + lean[0] * y, y, Math.sin(q) * out * s[2] + lean[1] * y])]
      })
      const top = unit([rng.range(-0.3, 0.3), 1, rng.range(-0.3, 0.3)])
      return [...faces, [top, dot3(top, [x, s[1] * rng.range(0.9, 1), z])]]
    })
    place(b, parts, s[1] / rows, () => true)
    pile(b, [s[0] * 1.9, s[1] * 0.09, s[2] * 1.9], 14, 0.45)
  },
  standing(b, s) {
    const lean: V3 = [b.rng.range(-0.05, 0.05), b.rng.range(-0.3, 0.3), b.rng.range(-0.06, 0.06)]
    const tip = b.rng.range(0.55, 0.8)
    b.piece(
      'stone',
      () => {
        const p = weathered(b.rng.fork('main'), [s[0], s[1] * 1.12, s[2]], { rounded: 0.16, cuts: 14, chips: 14 }, b.level)
        p.verts = p.verts.map((v) => {
          const k = 1 - (1 - tip) * Math.max(0, v[1] / s[1] + 0.5)
          return [v[0] * k, v[1], v[2] * k]
        })
        b.poly(p, { at: [0, s[1] * 0.45, 0], turn: lean })
      },
      { anchored: true },
    )
    pile(b, [s[0] * 2, s[1] * 0.06, s[2] * 2.6], 9, 0.4)
  },
  cliff(b, s) {
    // Looks along -Z. The back is flat, to press against a hillside.
    outcrop(b, s)
    b.group({ at: [0, 0, -s[2] * 0.42] }, () => pile(b, [s[0] * 0.95, s[1] * 0.07, s[2] * 0.7], 16, 0.4))
  },
  arch(b, s) {
    const open: V2 = [s[0] * b.rng.range(0.24, 0.29), s[1] * b.rng.range(0.56, 0.66)]
    outcrop(b, s, open)
    for (const side of [-1, 1]) b.group({ at: [side * s[0] * 0.4, 0, 0] }, () => pile(b, [s[0] * 0.34, s[1] * 0.07, s[2] * 1.7], 9, 0.45))
  },
  crystal(b, s) {
    const n = b.rng.int(6, 9)
    for (let i = 0; i < n; i++) {
      const main = i === 0
      const a = i * 2.4 + b.rng.range(-0.3, 0.3)
      const tall = s[1] * (main ? 1 : b.rng.range(0.32, 0.72))
      const r = tall * b.rng.range(0.1, 0.15)
      const lean = main ? 0.06 : b.rng.range(0.25, 0.75)
      const out = main ? 0 : s[0] * b.rng.range(0.08, 0.2)
      const glow = b.rng.range(0.03, 0.1)
      b.piece('ice', () => {
        b.poly(prism(b.rng.fork(i), r, tall), {
          at: [Math.cos(a) * out, -tall * 0.08, Math.sin(a) * out],
          turn: [Math.cos(a - Math.PI / 2) * -lean, 0, Math.cos(a) * -lean],
          bevel: r * 0.07,
          glow,
          tint: '#cfe0ff',
        })
      })
    }
    b.use({ surface: 'rock', bevel: 0.03 }, () => pile(b, [s[0] * 1.05, s[1] * 0.16, s[2] * 1.05], 12, 0.3))
  },
  icicles(b, s) {
    // Hangs down from `at`: the origin is the edge it grows from.
    const n = Math.round(s[0] * 7)
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * s[0] + b.rng.range(-0.05, 0.05)
      const long = s[1] * b.rng.range(0.2, 1) ** 1.6 + 0.08
      const r = 0.022 + long * 0.045
      const z = b.rng.range(-0.3, 0.3) * s[2]
      const bend = b.rng.range(-0.03, 0.03)
      b.lathe(
        Array.from({ length: 7 }, (_, k): V2 => {
          const t = k / 6
          return [r * (1 - (1 - t) ** 1) * (1 + 0.16 * Math.sin(t * 26 + i)) * (t < 0.99 ? 1 : 1.4), -long * (1 - t)]
        }),
        { at: [x, 0, z], turn: [bend, 0, bend], segments: 7, crease: 180, bevel: 0 },
      )
    }
  },
}

/** A flat cut: the direction it faces, and how far that way it lies. */
type Plane = [V3, number]

/**
 * Split a block into chunks that fit together, the way rock breaks along its
 * joints: each takes the space nearest its seed. `cell` is the usual size of a
 * chunk, and `skin` gives the faces each one shows to the air.
 */
function chunks(block: Poly, seeds: V3[], cell: V3, skin: (seed: V3, i: number) => Plane[]): Poly[] {
  return seeds.map((s, i) => {
    let p = block
    for (const [n, d] of skin(s, i)) p = cut(p, n, d)
    seeds.forEach((q, j) => {
      if (j === i || p.faces.length === 0) return
      const toward = sub(q, s).map((v, k) => v / cell[k] ** 2) as unknown as V3
      p = cut(p, toward, dot3(unit(toward), mix3(s, q, 0.5)))
    })
    return p
  })
}

/**
 * A wall of rock split along its joints: upright ones between columns, and
 * sloping beds across them. `open` is the half width and height of a hole
 * through it, which also gives it two rough sides.
 */
function outcrop(b: Builder, s: V3, open?: V2) {
  const columns = Math.max(3, Math.round(s[0] / 1.55))
  const usualRows = Math.max(2, Math.round(s[1] / 2.2))
  const [cw, ch] = [s[0] / columns, s[1] / usualRows]
  const lean = b.rng.range(-0.1, 0.1)
  const dip = b.rng.range(-0.16, 0.16)
  const rng = b.rng.fork('faces')
  const spots: { seed: V3; skin: Plane[] }[] = []
  for (let i = 0; i < columns; i++) {
    const rows = usualRows + b.rng.int(-1, 1)
    // Neighboring columns face different ways, so light picks out tall shapes first.
    const turn = (i % 2 ? 1 : -1) * b.rng.range(0.08, 0.42)
    const out = b.rng.range(0.86, 1.08)
    const height = s[1] * b.rng.range(0.86, 1.04)
    for (let j = 0; j < Math.max(2, rows); j++) {
      const t = (j + 0.5 + b.rng.range(-0.2, 0.2)) / Math.max(2, rows)
      const y = t * height
      const x = (i + 0.5 + b.rng.range(-0.14, 0.14)) * cw - s[0] / 2 + lean * (y - s[1] / 2)
      const seed: V3 = [x, y + dip * x, b.rng.range(-0.1, 0.1) * s[2]]
      const skin: Plane[] = []
      // Each bed stands a little behind the one below.
      const deep = (1 - t * 0.42) * out * rng.range(0.9, 1.06)
      const front = unit([turn + rng.range(-0.1, 0.1), rng.range(-0.06, 0.2), -1])
      skin.push([front, dot3(front, [x, y, s[2] * (open ? -deep * 0.55 : 0.5 - deep)])])
      const back = unit([rng.range(-0.3, 0.3), rng.range(-0.06, 0.2), 1])
      if (open) skin.push([back, dot3(back, [x, y, s[2] * deep * 0.55])])
      const top = unit([rng.range(-0.22, 0.22), 1, rng.range(-0.3, 0.1)])
      skin.push([top, dot3(top, [x, height, 0])])
      const side = Math.sign(x)
      const end = unit([side, rng.range(-0.12, 0.2), rng.range(-0.4, 0)])
      skin.push([end, dot3(end, [side * s[0] * 0.5, y, 0])])
      if (open) {
        if ((x / open[0]) ** 2 + (y / open[1]) ** 2 < 0.9) continue
        // A flat face where the hole passes closest. It can't cut into the hole, because the hole is round.
        const a = Math.atan2(y / open[1], x / open[0])
        const inward = unit([-Math.cos(a) / open[0], -Math.sin(a) / open[1], rng.range(-0.12, 0.12) / open[0]])
        skin.push([inward, dot3(inward, [Math.cos(a) * open[0], Math.sin(a) * open[1], 0])])
      }
      spots.push({ seed, skin })
    }
  }
  const sink = s[1] * 0.08
  const block = boxPoly(s[0] * 1.1, s[1] * 1.2 + sink, open ? s[2] * 1.6 : s[2] * 1.3, [
    0,
    (s[1] * 1.2 - sink) / 2,
    open ? 0 : s[2] * -0.15,
  ])
  // A tall cell makes the joints between columns stand upright.
  const parts = chunks(
    block,
    spots.map((q) => q.seed),
    [cw, ch * 1.9, s[2] * 1.4],
    (_, i) => spots[i].skin,
  )
  place(b, parts, Math.min(cw, ch), (v) => v[1] > s[1] * 0.1 && (open ? true : v[2] < s[2] * 0.3))
}

/** Add chunks as breakable pieces, with chips knocked off the corners that `open` says are exposed. */
function place(b: Builder, parts: Poly[], size: number, open: (v: V3) => boolean) {
  parts.forEach((part, i) => {
    const rng = b.rng.fork(500 + i)
    let p = part
    const middle = mul(
      p.verts.reduce((a, v) => add(a, v), [0, 0, 0] as V3),
      1 / Math.max(1, p.verts.length),
    )
    for (let k = 0; k < 9; k++) {
      const [pick, depth] = [rng.float(), rng.range(0.03, 0.13) * size]
      const wander: V3 = [rng.range(-0.5, 0.5), rng.range(-0.5, 0.5), rng.range(-0.5, 0.5)]
      const free = p.verts.filter(open)
      if (free.length === 0) continue
      const v = free[Math.floor(pick * free.length)]
      const n = unit(add(unit(sub(v, middle)), wander))
      // Distant versions keep only the big chips.
      if (b.level > 0 && depth < 0.08 * size) continue
      const next = cut(p, n, Math.max(...p.verts.map((q) => dot3(q, n))) - depth)
      if (next.faces.length >= 4) p = next
    }
    p = tidy(p, size * (b.level > 0 ? 0.07 : 0.03))
    if (p.faces.length < 4) return
    b.piece('stone', () => b.poly(p), { anchored: Math.min(...p.verts.map((v) => v[1])) < 0.02 })
  })
}

/** A loose heap of stones, biggest in the middle. */
export function pile(b: Builder, s: V3, count: number, biggest = 0.3) {
  for (let i = 0; i < count; i++) {
    const t = i / count
    const a = i * 2.39996 + b.rng.range(-0.4, 0.4)
    const r = Math.sqrt(t)
    const k = biggest * Math.min(s[0], s[2]) * (1 - t * 0.62) * b.rng.range(0.55, 1)
    const at: V3 = [Math.cos(a) * r * s[0] * 0.5, s[1] * (1 - r) * 0.75 + k * 0.12, Math.sin(a) * r * s[2] * 0.5]
    const rng = b.rng.fork(100 + i)
    const turn: V3 = [b.rng.range(-0.5, 0.5), a, b.rng.range(-0.5, 0.5)]
    b.piece('stone', () =>
      b.poly(weathered(rng, [k, k * rng.range(0.55, 0.8), k * rng.range(0.7, 1)], { rounded: 0.45, cuts: 10, chips: 3 }, b.level), {
        at,
        turn,
      }),
    )
  }
}

/** A stone with big clean faces and small chips knocked off its edges. */
export function weathered(rng: Rng, size: V3, o: { rounded: number; cuts: number; chips: number }, level = 0): Poly {
  let p = rockPoly(rng, [2, 2, 2], o)
  // Always roll the same dice, then skip the small cuts for distant versions.
  for (let i = 0; i < o.chips; i++) {
    const pick = p.verts[Math.floor(rng.float() * p.verts.length)]
    const wander: V3 = [rng.range(-0.55, 0.55), rng.range(-0.55, 0.55), rng.range(-0.55, 0.55)]
    const depth = rng.range(0.02, 0.09)
    if (level > 0) continue
    const n = add(pick, wander)
    const l = len3(n)
    const reach = (pick[0] * n[0] + pick[1] * n[1] + pick[2] * n[2]) / l
    const next = cut(p, n, reach - depth)
    if (next.faces.length >= 4) p = next
  }
  p = tidy(p, level > 0 ? 0.12 : 0.05)
  return { verts: p.verts.map((v): V3 => [(v[0] * size[0]) / 2, (v[1] * size[1]) / 2, (v[2] * size[2]) / 2]), faces: p.faces }
}

/** A six-sided crystal standing on its base, with an off-center point. */
function prism(rng: Rng, r: number, h: number): Poly {
  const base = ngon(1, 6, rng.range(0, 1)).map(([x, z]): V2 => [x * rng.range(0.82, 1.15), z * rng.range(0.82, 1.15)])
  let p: Poly = {
    verts: [...base.map(([x, z]): V3 => [x * r * 0.86, 0, -z * r * 0.86]), ...base.map(([x, z]): V3 => [x * r, h, -z * r])],
    faces: [[5, 4, 3, 2, 1, 0], [6, 7, 8, 9, 10, 11], ...Array.from({ length: 6 }, (_, i) => [i, (i + 1) % 6, 6 + ((i + 1) % 6), 6 + i])],
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rng.range(-0.2, 0.2)
    const steep = rng.range(0.55, 0.9)
    const n: V3 = [Math.cos(a), steep, Math.sin(a)]
    const l = len3(n)
    p = cut(p, n, (h * steep * rng.range(0.96, 1)) / l)
  }
  return tidy(p, r * 0.12)
}
