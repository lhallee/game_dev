import { float, max, mix, saturate, sin, smoothstep, vec2 } from '@gf/render/tsl'
import { defineSurface } from '../define.ts'
import type { SurfaceKit } from '../kit.ts'
import { stem } from './shapes.ts'

// Fabric, hide, and other soft materials. Colors are light and neutral so `tint` can dye them.

/** Threads going over and under each other. `threads` per repeat, and even. */
function weave(k: SurfaceKit, threads: number, o: { slack?: number; seed?: number } = {}) {
  const st = k.warp(5, o.slack ?? 0.002, { seed: o.seed ?? 3 })
  const p = st.mul(threads)
  const c = p.floor()
  const f = p.fract().sub(0.5)
  const over = c.x.add(c.y).mod(2)
  const warp = saturate(f.x.mul(2).abs().pow(2).oneMinus()).mul(sin(f.y.add(0.5).mul(Math.PI)).mul(0.5).add(0.5))
  const weft = saturate(f.y.mul(2).abs().pow(2).oneMinus()).mul(sin(f.x.add(0.5).mul(Math.PI)).mul(0.5).add(0.5))
  const id = mix(k.random(c.x, 0, 5).x, k.random(c.y, 0, 9).x, over)
  return { height: mix(warp, weft, over).max(mix(weft, warp, over).mul(0.45)), id }
}

defineSurface({
  name: 'linen',
  size: 0.5,
  relief: 0.0022,
  paint: 0.35,
  recipe: (k) => {
    const w = weave(k, 64)
    const slub = k
      .noise([4, 60], { octaves: 2, seed: 4 })
      .mul(0.5)
      .add(k.noise([60, 4], { octaves: 2, seed: 5 }).mul(0.5))
    return {
      height: w.height.mul(0.8).add(slub.mul(0.2)),
      color: k.ramp(w.height.mul(0.45).add(slub.mul(0.35)).add(w.id.mul(0.25)), ['#a79a82', '#cfc3aa', '#e8dfca']),
      roughness: float(0.88),
    }
  },
})

/** Thick knitted or felted wool. */
defineSurface({
  name: 'wool',
  size: 0.5,
  relief: 0.004,
  recipe: (k) => {
    const st = k.warp(4, 0.004)
    const p = st.mul(vec2(56, 72))
    const col = p.x.fract().sub(0.5)
    const v = p.y.add(col.abs().mul(1.1)).fract()
    const loop = smoothstep(0.5, 0.12, col.abs().sub(0.24).abs().mul(2.1)).mul(sin(v.mul(Math.PI)))
    const fuzz = k.scatter({ freq: 20, layers: 6, seed: 4, shape: stem(0.02), jitter: 0.06, scale: [0.6, 1] })
    const h = loop.mul(0.75).add(fuzz.height.mul(0.2))
    return { height: h, color: k.ramp(h.mul(0.8).add(k.noise(6).mul(0.25)), ['#8f8473', '#bdb19c', '#e0d6c3']), roughness: float(0.96) }
  },
})

defineSurface({
  name: 'leather',
  size: 0.5,
  relief: 0.004,
  recipe: (k) => {
    const grain = k.stones(58, { jitter: 1, uv: k.warp(8, 0.015, { octaves: 2 }) })
    const crease = smoothstep(0.9, 0.985, k.noise(4, { octaves: 4, ridged: true, seed: 5, uv: k.warp(4, 0.05) }))
    const worn = k.noise(4, { octaves: 4, seed: 8 })
    const h = smoothstep(0, 0.24, grain.edge).mul(0.32).add(worn.mul(0.36)).add(0.26).sub(crease.mul(0.5))
    return {
      height: h,
      color: k.vary(k.ramp(worn.mul(0.7).add(h.mul(0.3)), ['#392417', '#613f29', '#8a6142', '#ab825d']).mul(crease.mul(0.4).oneMinus()), {
        amount: 0.2,
      }),
      roughness: mix(float(0.42), float(0.72), worn),
    }
  },
})

/** Scraped hide: pale, translucent-looking, with veins and stains. */
defineSurface({
  name: 'hide',
  size: 2,
  relief: 0.012,
  recipe: (k) => {
    const n = k.noise(3, { octaves: 5, uv: k.warp(3, 0.08, { octaves: 3 }) })
    const vein = smoothstep(0.88, 0.98, k.noise(4, { octaves: 3, ridged: true, seed: 6, uv: k.warp(4, 0.09, { seed: 4 }) }))
    const stretch = k.noise([3, 14], { octaves: 3, seed: 9 })
    return {
      height: n.mul(0.5).add(stretch.mul(0.3)).add(vein.mul(0.2)),
      color: k.vary(mix(k.ramp(n.mul(0.7).add(stretch.mul(0.3)), ['#917250', '#b89872', '#d6c2a0']), k.hex('#7e593d'), vein.mul(0.4)), {
        amount: 0.22,
      }),
      roughness: float(0.74),
    }
  },
})

/** Locks of fur lying down along V. */
defineSurface({
  name: 'fur',
  size: 0.5,
  relief: 0.03,
  recipe: (k) => {
    const s = k.scatter({
      freq: [11, 6],
      layers: 16,
      seed: 3,
      spin: 0.09,
      jitter: 0.04,
      scale: [0.85, 1.1],
      lift: 0.6,
      shape: (p, r) => {
        const t = p.y.add(0.5)
        const half = t.oneMinus().mul(t.add(0.15)).mul(0.5).add(0.004)
        const x = p.x.sub(p.y.mul(p.y).mul(r.y.sub(0.5)).mul(0.6))
        const strand = sin(x.mul(150)).mul(0.12).add(0.88)
        return smoothstep(0, 0.5, x.abs().div(half).oneMinus())
          .mul(strand)
          .mul(smoothstep(0, 0.04, t))
          .mul(smoothstep(1, 0.96, t))
      },
    })
    const tip = saturate(s.local.y.add(0.5))
    return {
      height: s.height,
      color: k.vary(
        mix(k.hex('#2a1e15'), k.ramp(tip.mul(0.55).add(s.id.y.mul(0.35)), ['#4c3827', '#8a6a4b', '#c2a37c', '#e5d2b2']), s.mask),
        { amount: 0.24 },
      ),
      roughness: float(0.82),
    }
  },
})

defineSurface({
  name: 'rope',
  size: 0.25,
  relief: 0.006,
  recipe: (k) => {
    const v = k.uv.y.mul(6).add(k.uv.x.mul(4)).fract()
    const strand = sin(v.mul(Math.PI))
    const fiber = k.noise([20, 60], { octaves: 2, seed: 3, uv: k.uv.add(vec2(0, k.uv.x.mul(4 / 6))) })
    const h = strand.mul(0.75).add(fiber.mul(0.25))
    return { height: h, color: k.vary(k.ramp(h, ['#54422a', '#907852', '#bea67c', '#d4c19c']), { amount: 0.12 }), roughness: float(0.92) }
  },
})

defineSurface({
  name: 'paper',
  size: 1,
  relief: 0.002,
  paint: 0.2,
  recipe: (k) => {
    const pulp = k.scatter({ freq: 9, layers: 7, seed: 4, shape: stem(0.012), jitter: 0.06, scale: [0.4, 1] })
    const cloud = k.noise(4, { octaves: 5, seed: 6 })
    return {
      height: cloud.mul(0.7).add(pulp.height.mul(0.3)),
      color: mix(k.ramp(cloud, ['#dccfae', '#ece2c8', '#f6f0df']), k.hex('#c7b48c'), pulp.mask.mul(0.28)),
      roughness: float(0.86),
    }
  },
})

defineSurface({
  name: 'silk',
  size: 0.5,
  relief: 0.0015,
  paint: 0.15,
  recipe: (k) => {
    const thread = k.noise([90, 6], { octaves: 2, seed: 3 })
    const wave = k.noise([3, 5], { octaves: 3, seed: 5 })
    return {
      height: thread,
      color: k.ramp(thread.mul(0.4).add(wave.mul(0.6)), ['#c9c0c6', '#e6dfe2', '#f8f4f4']),
      roughness: thread.mul(0.14).add(0.28),
    }
  },
})

defineSurface({
  name: 'bone',
  size: 1,
  relief: 0.01,
  recipe: (k) => {
    const n = k.noise([4, 2], { octaves: 4, uv: k.warp(3, 0.05) })
    const pore = k.scatter({
      freq: 48,
      layers: 2,
      seed: 4,
      jitter: 0.3,
      scale: [0.08, 0.26],
      shape: (p) => saturate(p.length().mul(2.6).oneMinus()),
    })
    const crack = smoothstep(0.93, 0.99, k.noise([6, 1], { octaves: 3, ridged: true, seed: 8, uv: k.warp(3, 0.04) }))
    return {
      height: n
        .mul(0.6)
        .add(0.35)
        .sub(max(pore.mask.mul(0.3), crack.mul(0.6))),
      color: k.vary(mix(k.ramp(n, ['#b59f77', '#d9c9a4', '#f0e6cd']), k.hex('#6e5638'), max(pore.mask.mul(0.4), crack.mul(0.75))), {
        amount: 0.16,
      }),
      roughness: float(0.6),
    }
  },
})

/** Pores and soft mottling in near-white, to multiply with any skin color. */
defineSurface({
  name: 'skin',
  size: 0.25,
  relief: 0.0012,
  paint: 0.2,
  recipe: (k) => {
    const pores = k.stones(34, { jitter: 1, uv: k.warp(9, 0.012) })
    const mottle = k.noise(4, { octaves: 4, seed: 5 })
    const h = smoothstep(0, 0.24, pores.edge).mul(0.6).add(mottle.mul(0.4))
    return { height: h, color: k.ramp(mottle, ['#e9d3c8', '#f3e6de', '#fbf3ee']), roughness: mottle.mul(0.16).add(0.46) }
  },
})

/** Overlapping scales for creatures and armor. V runs toward the head. */
defineSurface({
  name: 'scales',
  size: 0.5,
  relief: 0.012,
  recipe: (k) => {
    const [columns, rows] = [10, 14]
    const h = float(0).toVar()
    const id = float(0).toVar()
    // Each scale is a pointed shield whose tip covers the row below it.
    for (const row of [0, 1, 2]) {
      const v = k.uv.y.mul(rows)
      const r = v.floor().add(row)
      const u = k.uv.x.mul(columns).add(r.mod(2).mul(0.5))
      const x = u.fract().sub(0.5)
      const down = r.add(1).sub(v)
      const half = saturate(down.div(2.1).oneMinus()).sqrt().mul(0.56)
      const inside = smoothstep(0, 0.09, half.sub(x.abs())).mul(smoothstep(0, 0.05, down))
      const lift = inside.mul(down.mul(0.24).add(0.42).sub(x.mul(x).mul(0.7)))
      const better = lift.greaterThan(h)
      id.assign(better.select(k.random(u.floor().mod(columns), r.mod(rows), 3).x, id))
      h.assign(max(h, lift))
    }
    const keel = k.noise([60, 8], { octaves: 2 })
    return {
      height: h.mul(0.86).add(keel.mul(0.1)),
      color: k.vary(k.ramp(h.mul(0.75).add(id.mul(0.3)), ['#141a18', '#33463d', '#637d6a', '#9aad8d']), { amount: 0.24, id }),
      roughness: float(0.42),
    }
  },
})

/** The same, small enough for fish and trim. */
defineSurface({ name: 'scales-fine', from: 'scales', size: 0.125, relief: 0.002 })

/** Wind-dried hay for lofts, beds, and bales. */
defineSurface({
  name: 'straw',
  size: 2,
  relief: 0.08,
  recipe: (k) => {
    const s = k.scatter({ freq: 11, layers: 16, seed: 6, shape: stem(0.026), jitter: 0.04, scale: [0.75, 1.02], lift: 0.65 })
    return {
      height: s.height,
      color: k.vary(mix(k.hex('#46351a'), k.ramp(s.id.y, ['#94763a', '#c4a45a', '#e4cd8c', '#b5a660']), s.mask), { amount: 0.24 }),
      roughness: float(0.86),
    }
  },
})

/** Panes in leaded cames, seen from outside. */
defineSurface({
  name: 'window',
  size: 1,
  relief: 0.012,
  paint: 0.2,
  recipe: (k) => {
    const q = vec2(k.uv.x.add(k.uv.y), k.uv.x.sub(k.uv.y)).mul(4)
    const c = q.floor()
    const f = q.fract().sub(0.5).abs()
    const lead = smoothstep(0.42, 0.46, max(f.x, f.y))
    const r = k.random(c.x.mod(8), c.y.mod(8))
    const ripple = k.noise(9, { octaves: 2, seed: 4 })
    return {
      height: max(lead.mul(0.9), ripple.mul(0.12).add(r.x.mul(0.1)).add(0.3)),
      color: mix(k.ramp(r.y.mul(0.6).add(ripple.mul(0.4)), ['#2b3a44', '#4a6068', '#7d958f']), k.hex('#33343a'), lead),
      roughness: mix(ripple.mul(0.1).add(0.05), float(0.55), lead),
      metal: lead.mul(0.6),
    }
  },
})
