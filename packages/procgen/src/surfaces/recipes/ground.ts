import { float, max, mix, type N, saturate, sin, smoothstep, sqrt } from '@gf/render/tsl'
import { defineSurface } from '../define.ts'
import type { SurfaceKit } from '../kit.ts'
import { blade, chip, leaf, pebble, stem } from './shapes.ts'

// One surface for every `GroundKind`, all four meters wide so terrain can blend them.

/** Overlapping blades seen from above. Returns height, a root-to-tip value, and ids for color. */
function turf(k: SurfaceKit, o: { freq?: number; layers?: number; width?: number; seed?: number } = {}) {
  const { freq = 12, layers = 15, width = 0.1, seed = 1 } = o
  const s = k.scatter({ freq, layers, seed, shape: blade(width), jitter: 0.12, scale: [0.75, 1.05], lift: 0.45 })
  return { ...s, tip: saturate(s.local.y.add(0.5)) }
}

defineSurface({
  name: 'grass',
  size: 4,
  relief: 0.09,
  recipe: (k) => {
    const g = turf(k)
    const patch = k.noise(3, { octaves: 3, seed: 5 })
    const green = k.ramp(g.tip.mul(0.62).add(g.id.y.mul(0.2)).add(g.height.mul(0.2)), ['#1f3218', '#3b5524', '#5d7631', '#8b9849'])
    const dry = k.ramp(g.tip.mul(0.7).add(g.id.z.mul(0.25)), ['#3a3f20', '#6f6e36', '#a59a57'])
    const blades = mix(green, dry, smoothstep(0.5, 0.72, patch).mul(0.55))
    const soil = k.ramp(k.noise(9, { octaves: 3 }), ['#18200f', '#2c331a'])
    return {
      height: g.height.mul(0.82).add(patch.mul(0.18)),
      color: k.vary(mix(soil, blades, g.mask), { amount: 0.28, freq: 4 }),
      roughness: mix(float(0.95), float(0.78), g.tip),
    }
  },
})

defineSurface({
  name: 'meadow',
  size: 4,
  relief: 0.1,
  recipe: (k) => {
    const g = turf(k, { freq: 10, layers: 12, width: 0.07, seed: 3 })
    const patch = k.noise(4, { octaves: 3, seed: 6 })
    const blades = k.ramp(g.tip.mul(0.6).add(g.id.y.mul(0.35)), ['#2c3d1b', '#52682c', '#858c44', '#b8ab66'])
    const soil = k.hex('#2b2d17')
    // Small blooms, gathered in drifts.
    const f = k.scatter({ freq: 20, layers: 4, seed: 9, shape: pebble, scale: [0.22, 0.4], jitter: 0.3 })
    const drift = smoothstep(0.5, 0.62, k.noise(3, { octaves: 2, seed: 12 }))
    const bloom = f.mask.mul(drift)
    const petal = k.ramp(f.id.z, [
      [0, '#f2ead2'],
      [0.45, '#f4d35e'],
      [0.6, '#f2ead2'],
      [0.8, '#b58bd6'],
      [1, '#e58a8a'],
    ])
    return {
      height: max(g.height.mul(0.8).add(patch.mul(0.12)), bloom.mul(0.95)),
      color: mix(k.vary(mix(soil, blades, g.mask), { amount: 0.3, freq: 3 }), petal, bloom),
      roughness: float(0.85),
    }
  },
})

defineSurface({
  name: 'forest',
  size: 4,
  relief: 0.08,
  recipe: (k) => {
    const l = k.scatter({ freq: 13, layers: 12, seed: 2, shape: leaf(0.24), jitter: 0.12, scale: [0.6, 1.02], lift: 0.55 })
    const twig = k.scatter({ freq: 5, layers: 3, seed: 8, shape: stem(0.022), jitter: 0.05, scale: [0.7, 1] })
    const litter = k.ramp(l.id.y, [
      [0, '#442e1e'],
      [0.3, '#6f4829'],
      [0.55, '#956537'],
      [0.8, '#807443'],
      [1, '#b3935f'],
    ])
    const shade = l.local.x.abs().mul(-0.9).add(l.local.y.mul(0.35)).add(1)
    const soil = k.ramp(k.noise(8), ['#19130e', '#34281c'])
    const color = mix(mix(soil, litter.mul(shade), l.mask), k.hex('#544334'), twig.mask)
    return {
      height: max(l.height.mul(0.85).add(k.noise(3).mul(0.12)), twig.mask.mul(0.95)),
      color: k.vary(color, { amount: 0.3, freq: 3 }),
      roughness: mix(float(0.95), float(0.72), l.mask.mul(l.id.x)),
    }
  },
})

defineSurface({
  name: 'needles',
  size: 4,
  relief: 0.05,
  recipe: (k) => {
    const n = k.scatter({ freq: 15, layers: 16, seed: 4, shape: stem(0.02), jitter: 0.05, scale: [0.7, 1], lift: 0.6 })
    const cone = k.scatter({ freq: 4, layers: 2, seed: 21, shape: pebble, scale: [0.18, 0.26], jitter: 0.35 })
    const color = mix(k.ramp(k.noise(7), ['#1f1610', '#392a1d']), k.ramp(n.id.y, ['#4a3120', '#7b5333', '#9e7246', '#72653c']), n.mask)
    const scales = k.cells(90, { seed: 3 }).near
    return {
      height: max(n.height.mul(0.75).add(k.noise(3).mul(0.2)), cone.height.sub(scales.mul(0.15)).mul(cone.mask)),
      color: k.vary(mix(color, k.ramp(scales, ['#7d5f45', '#342317']), cone.mask), { amount: 0.28 }),
      roughness: float(0.9),
    }
  },
})

defineSurface({
  name: 'moss',
  size: 4,
  relief: 0.12,
  recipe: (k) => {
    const mounds = k.cells(7, { uv: k.warp(4, 0.05) })
    const dome = saturate(mounds.near.mul(1.1).oneMinus())
    const fluff = k.cells(56, { seed: 2 }).near.oneMinus()
    const fine = k.noise(40, { octaves: 2, seed: 3 })
    const h = dome.mul(0.62).add(fluff.mul(0.22)).add(fine.mul(0.16))
    const color = k.ramp(h.add(k.noise(5, { seed: 7 }).sub(0.5).mul(0.35)), ['#182611', '#33481c', '#586a2c', '#878a46'])
    return { height: h, color: k.vary(color, { amount: 0.3, id: mounds.id }), roughness: float(0.96) }
  },
})

defineSurface({
  name: 'dirt',
  size: 4,
  relief: 0.06,
  recipe: (k) => {
    const st = k.warp(3, 0.04)
    const broad = k.noise(4, { octaves: 4, uv: st })
    const clods = k.facets(14, { octaves: 2, uv: k.warp(9, 0.02) })
    const stones = k.scatter({ freq: 9, layers: 3, seed: 5, shape: pebble, scale: [0.08, 0.34], jitter: 0.4 })
    const some = stones.mask.mul(smoothstep(0.62, 0.7, stones.id.x))
    const crumbs = k.noise(22, { octaves: 4, seed: 9, uv: st })
    const h = broad.mul(0.5).add(clods.mul(0.16)).add(crumbs.mul(0.16))
    const soil = k.ramp(broad.mul(0.62).add(crumbs.mul(0.38)).add(clods.mul(0.1)), ['#33271c', '#523e2d', '#705741', '#8d745a'])
    return {
      height: max(h, some.mul(stones.height).mul(0.95)),
      color: k.vary(mix(soil, k.ramp(stones.id.y, ['#544a3f', '#6f6251', '#5d5142']), some), { amount: 0.25 }),
      roughness: mix(float(0.96), float(0.8), some),
    }
  },
})

defineSurface({
  name: 'mud',
  size: 4,
  relief: 0.07,
  recipe: (k) => {
    const st = k.warp(3, 0.09, { octaves: 3 })
    const n = k.noise(4, { octaves: 4, uv: st })
    const ooze = k.noise([6, 14], { octaves: 2, seed: 4, uv: st })
    const h = smoothstep(0.28, 0.75, n).mul(0.8).add(ooze.mul(0.2))
    const wet = smoothstep(0.42, 0.22, h)
    return {
      height: max(h, 0.18),
      color: k.vary(mix(k.ramp(h, ['#2a1d13', '#4c3725', '#6f543a']), k.hex('#1f1710'), wet.mul(0.7)), { amount: 0.22 }),
      roughness: mix(mix(float(0.55), float(0.85), h), float(0.08), wet),
    }
  },
})

/** Wind or water ripples: warped lines with a gentle face and a steep one. */
function ripples(k: SurfaceKit, count: number, o: { warp?: number; seed?: number } = {}): N {
  const st = k.warp(3, o.warp ?? 0.05, { octaves: 2, seed: o.seed ?? 2 })
  const v = st.y.mul(count).fract()
  return smoothstep(0, 0.68, v).mul(smoothstep(1, 0.72, v))
}

defineSurface({
  name: 'sand',
  size: 4,
  relief: 0.05,
  recipe: (k) => {
    const r = ripples(k, 18)
    const broad = k.noise(3, { octaves: 2 })
    const grain = k.noise(110, { octaves: 1, seed: 6 })
    const where = smoothstep(0.3, 0.6, broad)
    const shell = k.scatter({ freq: 9, layers: 2, seed: 7, shape: chip, scale: [0.06, 0.14], jitter: 0.4 })
    const h = r.mul(where).mul(0.55).add(broad.mul(0.3)).add(grain.mul(0.08))
    const color = k.ramp(h.add(grain.sub(0.5).mul(0.3)), ['#a98a5e', '#cdb07d', '#e6cf9f'])
    return {
      height: max(h, shell.mask.mul(0.8)),
      color: k.vary(mix(color, k.hex('#efe6d2'), shell.mask), { amount: 0.18 }),
      roughness: float(0.92),
    }
  },
})

/** A bed of rounded stones at two sizes. */
function bed(k: SurfaceKit, big: number, o: { seed?: number; jitter?: number; round?: number } = {}) {
  const { seed = 1, jitter = 0.9, round = 0.3 } = o
  const a = k.stones(big, { seed, jitter, uv: k.warp(big, 0.012, { octaves: 1, seed }) })
  const dome = sqrt(saturate(a.edge.div(round)))
  const lean = a.local.x.mul(a.id.sub(0.5)).add(a.local.y.mul(a.id.mul(7).fract().sub(0.5)))
  return { height: saturate(dome.mul(0.75).add(lean.mul(0.5)).add(a.id.mul(0.2))), id: a.id, edge: a.edge, dome }
}

defineSurface({
  name: 'pebbles',
  size: 4,
  relief: 0.07,
  recipe: (k) => {
    const a = bed(k, 20)
    const b = k.stones(44, { seed: 6 })
    const small = sqrt(saturate(b.edge.div(0.3))).mul(0.4)
    const show = smoothstep(0.02, 0.1, a.edge).mul(smoothstep(0.12, 0.2, a.id))
    const id = mix(b.id, a.id, show)
    const color = k.ramp(id.mul(3.7).fract(), [
      [0, '#6d675f'],
      [0.3, '#9a8f80'],
      [0.5, '#7b7f86'],
      [0.7, '#b0a48f'],
      [0.85, '#8a6a55'],
      [1, '#c9c2b4'],
    ])
    const band = k.noise([10, 36], { octaves: 2, seed: 3 })
    return {
      height: mix(small, a.height, show),
      color: k.vary(mix(k.hex('#4a4236'), color.mul(band.mul(0.35).add(0.82)), max(show, smoothstep(0.05, 0.2, b.edge))), { amount: 0.2 }),
      roughness: float(0.74),
    }
  },
})

/** Fractured rock: big planes, small planes, and a few deep cracks. */
export function rockLook(k: SurfaceKit, o: { freq?: number; colors: string[]; strata?: number; seed?: number }) {
  const { freq = 3, colors, strata = 0, seed = 0 } = o
  const st = k.warp(freq, 0.035, { octaves: 3, seed: seed + 2 })
  const planes = k.facets(freq, { octaves: 3, gain: 0.42, uv: st, seed })
  const layers =
    strata > 0
      ? sin(
          st.y
            .mul(strata)
            .add(k.noise(2, { seed: seed + 9 }).mul(1.5))
            .mul(Math.PI * 2),
        )
          .mul(0.5)
          .add(0.5)
      : float(0.5)
  const crack = k.stones(freq + 1, { seed: seed + 4, jitter: 1, uv: k.warp(freq * 2, 0.05, { octaves: 3, seed: seed + 6 }) }).edge
  const open = smoothstep(0.045, 0, crack).mul(smoothstep(0.45, 0.6, k.noise(3, { octaves: 2, seed: seed + 8 })))
  const grain = k.noise(24, { octaves: 3, seed: seed + 5 })
  const height = saturate(
    planes
      .mul(0.72)
      .add(layers.mul(strata > 0 ? 0.14 : 0))
      .add(grain.mul(0.14)),
  ).mul(open.mul(0.75).oneMinus())
  const tone = planes
    .mul(0.75)
    .add(grain.mul(0.3))
    .add(layers.sub(0.5).mul(strata > 0 ? 0.3 : 0))
  return {
    height,
    color: k.vary(k.ramp(tone, colors), { amount: 0.3, freq: 2 }).mul(open.mul(0.55).oneMinus()),
    roughness: grain.mul(0.15).add(0.78),
    planes,
    grain,
  }
}

defineSurface({
  name: 'rock',
  size: 4,
  relief: 0.22,
  recipe: (k) => {
    const r = rockLook(k, { colors: ['#4a4a4e', '#74726f', '#98938a', '#b8b0a1'], strata: 3 })
    const lichen = k.patches(7, 0.2, { octaves: 4, seed: 14, softness: 0.05 })
    return { ...r, color: mix(r.color, k.ramp(r.grain, ['#8c8f6a', '#c0b98a']), lichen.mul(0.55)) }
  },
})

defineSurface({
  name: 'scree',
  size: 4,
  relief: 0.14,
  recipe: (k) => {
    const a = k.stones(9, { seed: 2, jitter: 1, uv: k.warp(12, 0.015, { octaves: 2 }) })
    const b = k.stones(23, { seed: 7, jitter: 1 })
    const tilt = (s: typeof a, g: number) => {
      const r = k.random(s.id.mul(911).floor())
      return smoothstep(0, 0.09, s.edge).mul(
        r.x
          .mul(0.35)
          .add(0.45)
          .add(
            s.local.x
              .mul(r.y.sub(0.5))
              .add(s.local.y.mul(r.z.sub(0.5)))
              .mul(g),
          ),
      )
    }
    const big = tilt(a, 1.3)
    const small = tilt(b, 1.1).mul(0.62)
    const top = smoothstep(0.02, 0.1, big.sub(small).add(0.05))
    const id = mix(b.id, a.id, top)
    const grain = k.noise(30, { octaves: 2 })
    return {
      height: max(big, small),
      color: k
        .vary(k.ramp(id.mul(5.3).fract().mul(0.7).add(grain.mul(0.35)), ['#55534f', '#7d7870', '#a09788', '#8b8074']), { amount: 0.25, id })
        .mul(
          smoothstep(-0.05, 0.12, max(a.edge.mul(top), b.edge))
            .mul(0.5)
            .add(0.5),
        ),
      roughness: float(0.88),
    }
  },
})

defineSurface({
  name: 'snow',
  size: 4,
  relief: 0.08,
  paint: 0.2,
  recipe: (k) => {
    const drift = k.noise([3, 5], { octaves: 3, uv: k.warp(2, 0.08) })
    const crust = k.noise([10, 26], { octaves: 3, seed: 4, uv: k.warp(5, 0.03) })
    const h = drift.mul(0.72).add(crust.mul(0.28))
    return {
      height: h,
      color: k.ramp(h, ['#bccfe6', '#dfe8f3', '#f7f9fb']),
      roughness: k.noise(60, { octaves: 1, seed: 8 }).mul(0.25).add(0.55),
    }
  },
})

defineSurface({
  name: 'ice',
  size: 4,
  relief: 0.02,
  paint: 0.15,
  recipe: (k) => {
    const st = k.warp(4, 0.06, { octaves: 3 })
    const big = k.stones(3, { seed: 1, jitter: 1, uv: st }).edge
    const fine = k.stones(9, { seed: 5, jitter: 1, uv: st }).edge
    const crack = max(
      smoothstep(0.03, 0, big),
      smoothstep(0.022, 0, fine)
        .mul(k.patches(4, 0.45, { seed: 3 }))
        .mul(0.7),
    )
    const halo = smoothstep(0.16, 0, big).mul(0.35)
    const cloud = k.noise(4, { octaves: 4, seed: 9 })
    const bubbles = k.scatter({ freq: 22, layers: 3, seed: 6, shape: pebble, scale: [0.08, 0.24], jitter: 0.3 })
    const color = k.ramp(cloud.mul(0.8).add(halo), ['#2f5f7e', '#5b94ae', '#93c1cf', '#cfe5ea'])
    return {
      height: float(0.6).sub(crack.mul(0.5)).add(cloud.mul(0.2)),
      color: mix(color, k.hex('#eef6f8'), saturate(crack.mul(0.85).add(bubbles.mask.mul(0.3)))),
      roughness: mix(cloud.mul(0.14).add(0.05), float(0.45), saturate(crack.add(smoothstep(0.62, 0.8, cloud).mul(0.6)))),
    }
  },
})

defineSurface({
  name: 'marsh',
  size: 4,
  relief: 0.12,
  recipe: (k) => {
    const n = k.noise(4, { octaves: 4, uv: k.warp(3, 0.06) })
    const pool = smoothstep(0.46, 0.38, n)
    const g = turf(k, { freq: 11, layers: 9, width: 0.05, seed: 6 })
    const grass = k.ramp(g.tip.mul(0.6).add(g.id.y.mul(0.4)), ['#29301a', '#525a2a', '#8b8544', '#b9a562'])
    const peat = k.ramp(k.noise(12), ['#171310', '#33291d'])
    const land = mix(peat, grass, g.mask)
    return {
      height: mix(n.mul(0.4).add(g.height.mul(0.55)), float(0.12), pool),
      color: k.vary(mix(land, k.hex('#10140f'), pool), { amount: 0.25 }),
      roughness: mix(float(0.88), float(0.04), pool),
    }
  },
})

defineSurface({
  name: 'reed',
  size: 4,
  relief: 0.1,
  recipe: (k) => {
    const s = k.scatter({ freq: [18, 5], layers: 14, seed: 3, shape: stem(0.05), spin: 0.09, jitter: 0.05, scale: [0.85, 1.05], lift: 0.6 })
    return {
      height: s.height,
      color: k.vary(mix(k.hex('#282215'), k.ramp(s.id.y, ['#7e6a42', '#aa9360', '#cab789', '#918354']), s.mask), { amount: 0.25 }),
      roughness: float(0.82),
    }
  },
})

defineSurface({
  name: 'crops',
  size: 4,
  relief: 0.16,
  recipe: (k) => {
    const st = k.warp(4, 0.015)
    const row = sin(st.x.mul(Math.PI * 2 * 6))
      .mul(0.5)
      .add(0.5)
    const clods = k.facets(16, { octaves: 2 })
    const plants = k.scatter({ freq: [12, 12], layers: 9, seed: 5, shape: blade(0.07), scale: [0.7, 1], jitter: 0.12, lift: 0.5 })
    const on = plants.mask.mul(smoothstep(0.35, 0.7, row))
    const soil = k.ramp(clods.mul(0.6).add(row.mul(0.35)), ['#35281d', '#584333', '#7e664c'])
    const straw = k.ramp(plants.local.y.add(0.5).mul(0.7).add(plants.id.y.mul(0.3)), ['#686433', '#a49251', '#d0be81'])
    return {
      height: max(row.mul(0.45).add(clods.mul(0.22)), on.mul(plants.height.mul(0.4).add(0.6))),
      color: k.vary(mix(soil, straw, on), { amount: 0.22 }),
      roughness: float(0.9),
    }
  },
})

defineSurface({
  name: 'road',
  size: 4,
  relief: 0.035,
  recipe: (k) => {
    const n = k.noise(4, { octaves: 4, uv: k.warp(3, 0.04) })
    const s = k.scatter({ freq: 16, layers: 5, seed: 4, shape: pebble, scale: [0.12, 0.42], jitter: 0.25 })
    const pressed = s.mask.mul(smoothstep(0.25, 0.5, s.id.x))
    const dirt = k.ramp(n, ['#614e3b', '#816c53', '#9e886c'])
    return {
      height: max(n.mul(0.55), pressed.mul(s.height).mul(0.75)),
      color: k.vary(mix(dirt, k.ramp(s.id.y, ['#868077', '#aaa294']), pressed.mul(0.85)), { amount: 0.22 }),
      roughness: float(0.93),
    }
  },
})

defineSurface({
  name: 'cobble',
  size: 4,
  relief: 0.09,
  recipe: (k) => {
    const s = bed(k, 14, { jitter: 0.62, round: 0.26, seed: 3 })
    const grain = k.noise(28, { octaves: 3, seed: 5 })
    const stone = k.ramp(s.id.mul(4.1).fract().mul(0.7).add(grain.mul(0.35)), ['#58585c', '#7f7c78', '#a39b8e', '#8d8377'])
    const gap = smoothstep(0.1, 0.02, s.edge)
    const look = {
      height: s.height.mul(0.9).add(grain.mul(0.08)).mul(gap.mul(0.7).oneMinus()),
      color: k.vary(mix(stone, k.ramp(grain, ['#33291e', '#51422f']), gap), { amount: 0.24, id: s.id }),
      roughness: mix(float(0.68), float(0.95), gap),
    }
    return k.moss(look, 0.18, { freq: 4 })
  },
})

defineSurface({
  name: 'tundra',
  size: 4,
  relief: 0.09,
  recipe: (k) => {
    const g = turf(k, { freq: 44, layers: 9, width: 0.07, seed: 8 })
    const patch = k.noise(7, { octaves: 5, seed: 3 })
    const heath = k.ramp(g.id.y.mul(0.5).add(g.tip.mul(0.4)), ['#393122', '#685535', '#8b6643', '#a99062'])
    const lichen = k.cells(96, { seed: 4 }).near.oneMinus()
    const pale = smoothstep(0.52, 0.62, patch)
    const rock = k.scatter({ freq: 15, layers: 2, seed: 13, shape: pebble, scale: [0.25, 0.75], jitter: 0.2 })
    const stone = rock.mask.mul(smoothstep(0.55, 0.7, rock.id.x))
    const color = mix(mix(k.hex('#272218'), heath, g.mask), k.ramp(lichen, ['#87876d', '#bebc9f']), pale.mul(0.8))
    return {
      height: max(mix(g.height.mul(0.6), lichen.mul(0.4).add(0.2), pale), stone.mul(rock.height)),
      color: k.vary(mix(color, k.hex('#807d77'), stone), { amount: 0.3 }),
      roughness: float(0.93),
    }
  },
})

defineSurface({
  name: 'desert',
  size: 4,
  relief: 0.05,
  recipe: (k) => {
    const st = k.warp(5, 0.03, { octaves: 3 })
    const plate = k.stones(8, { seed: 3, jitter: 0.95, uv: st })
    const fine = k.stones(21, { seed: 8, jitter: 0.95, uv: st })
    const crack = smoothstep(0, 0.06, plate.edge).mul(smoothstep(0, 0.035, fine.edge).mul(0.35).add(0.65))
    const curl = smoothstep(0.3, 0.05, plate.edge).mul(0.25)
    const dust = k.noise(6, { octaves: 4 })
    const color = k.ramp(dust.mul(0.7).add(plate.id.mul(0.35)), ['#957252', '#b5936d', '#cfb48e'])
    return {
      height: crack.mul(dust.mul(0.25).add(0.5).add(curl)),
      color: k.vary(mix(k.hex('#604733'), color, crack), { amount: 0.18 }),
      roughness: float(0.95),
    }
  },
})

defineSurface({
  name: 'ash',
  size: 4,
  relief: 0.05,
  recipe: (k) => {
    const n = k.noise(4, { octaves: 5, uv: k.warp(3, 0.06) })
    const coal = k.scatter({ freq: 14, layers: 6, seed: 4, shape: chip, scale: [0.2, 0.7], jitter: 0.2, lift: 0.3 })
    const color = k.ramp(n, ['#3b393a', '#6b6867', '#a5a19d', '#cbc7c2'])
    const some = coal.mask.mul(smoothstep(0.3, 0.6, coal.id.x))
    return {
      height: max(n.mul(0.6), some.mul(coal.height)),
      color: k.vary(mix(color, k.ramp(coal.id.y, ['#141315', '#2a2729']), some), { amount: 0.14 }),
      roughness: mix(float(0.97), float(0.6), some),
    }
  },
})
