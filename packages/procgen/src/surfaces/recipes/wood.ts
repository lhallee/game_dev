import { atan, float, max, mix, type N, saturate, sin, smoothstep, vec2 } from '@gf/render/tsl'
import { defineSurface } from '../define.ts'
import type { SurfaceKit } from '../kit.ts'
import { stem } from './shapes.ts'

// Grain and bark run along V, so a post or plank is mapped with V along its length.

/** Long wandering growth lines that bend around knots. Returns the line pattern, fine fibers, and knots. */
function grain(k: SurfaceKit, o: { lines?: number; knots?: number; seed?: number; uv?: N; wander?: number } = {}) {
  const { lines = 5, knots = 0.5, seed = 0, uv = k.uv, wander = 0.6 } = o
  const drift = k.noise([3, 1], { octaves: 3, seed, uv })
  const c = k.cells([3, 2], { seed: seed + 3, uv, jitter: 0.8 })
  const knot = smoothstep(0.34, 0, c.near).mul(smoothstep(1 - knots, 1.05 - knots, c.id))
  const field = uv.x
    .mul(lines)
    .add(drift.mul(wander * lines))
    .add(knot.mul(2.4))
  const wave = sin(field.mul(Math.PI * 2))
    .mul(0.5)
    .add(0.5)
  const fiber = k.noise([42, 3], { octaves: 3, seed: seed + 5, uv: k.warp([3, 1], 0.02, { seed: seed + 2, uv }) })
  return { wave, fiber, knot: smoothstep(0.45, 0.85, knot), field }
}

defineSurface({
  name: 'wood',
  size: 2,
  relief: 0.012,
  recipe: (k) => {
    const g = grain(k, { lines: 7 })
    const split = smoothstep(0.93, 0.99, k.noise([26, 2], { octaves: 2, ridged: true, seed: 8 })).mul(k.patches([4, 2], 0.45, { seed: 9 }))
    const t = g.wave.mul(0.5).add(g.fiber.mul(0.55))
    const color = k.ramp(t, ['#523925', '#785736', '#9c784f', '#b8976c'])
    return {
      height: t.mul(0.5).add(0.4).sub(split.mul(0.6)).sub(g.knot.mul(0.2)),
      color: k.vary(mix(color, k.hex('#342115'), max(g.knot.mul(0.75), split.mul(0.8))), { amount: 0.22 }),
      roughness: mix(float(0.62), float(0.82), g.fiber),
    }
  },
})

/** Silvered by sun and rain, with raised grain. */
defineSurface({
  name: 'wood-weathered',
  size: 2,
  relief: 0.022,
  recipe: (k) => {
    const g = grain(k, { lines: 9, seed: 4 })
    const split = smoothstep(0.9, 0.98, k.noise([22, 2], { octaves: 3, ridged: true, seed: 8 }))
    const t = g.wave.mul(0.45).add(g.fiber.mul(0.65))
    const color = k.ramp(t, ['#4d463e', '#7b7267', '#a1978a', '#bdb3a4'])
    const warm = k.patches([4, 2], 0.35, { octaves: 3, seed: 12, softness: 0.2 })
    return {
      height: t.mul(0.6).add(0.35).sub(split.mul(0.7)),
      color: k.vary(mix(mix(color, color.mul(k.hex('#ffdcae')), warm), k.hex('#2b241d'), max(g.knot.mul(0.6), split.mul(0.85))), {
        amount: 0.22,
      }),
      roughness: float(0.88),
    }
  },
})

/** Boards under old paint, which flakes along the grain. Pale, so `tint` sets the color. */
defineSurface({
  name: 'wood-painted',
  size: 2,
  relief: 0.01,
  recipe: (k) => {
    const g = grain(k, { lines: 8, seed: 6, knots: 0.3 })
    const t = g.wave.mul(0.4).add(g.fiber.mul(0.6))
    const brush = k.noise([40, 3], { octaves: 3, seed: 14 })
    const flake = k.patches([9, 4], 0.13, { octaves: 5, seed: 21, softness: 0.03 }).mul(smoothstep(0.35, 0.6, g.fiber))
    const coat = k.ramp(brush.mul(0.6).add(t.mul(0.4)), ['#cfcabd', '#e4dfd2', '#f4f0e6'])
    return {
      height: t.mul(0.3).add(brush.mul(0.12)).add(0.5).sub(flake.mul(0.4)),
      color: k.vary(mix(coat, k.ramp(t, ['#6d5a47', '#a3876a']), flake), { amount: 0.12 }),
      roughness: mix(brush.mul(0.15).add(0.5), float(0.85), flake),
    }
  },
})

/** Dark, oiled timber. */
defineSurface({
  name: 'wood-dark',
  size: 2,
  relief: 0.012,
  recipe: (k) => {
    const g = grain(k, { lines: 8, seed: 9, knots: 0.35 })
    const t = g.wave.mul(0.45).add(g.fiber.mul(0.6))
    return {
      height: t.mul(0.55).add(0.35).sub(g.knot.mul(0.2)),
      color: k.vary(mix(k.ramp(t, ['#20160f', '#39261b', '#543b29', '#6c513e']), k.hex('#140d09'), g.knot.mul(0.7)), { amount: 0.24 }),
      roughness: mix(float(0.42), float(0.66), g.fiber),
    }
  },
})

/** Boards side by side with nail heads. */
defineSurface({
  name: 'planks',
  size: 2,
  relief: 0.03,
  recipe: (k) => {
    // Boards run along V, so swap the axes of the row pattern.
    const b = k.rows({ rows: 9, columns: 1, offset: 0.37, vary: 0.35, uv: k.uv.yx })
    const shift = vec2(b.id.x, b.id.y)
    const g = grain(k, { lines: 12, seed: 2, uv: k.uv.add(shift.mul(vec2(0, 1))), knots: 0.4 })
    const across = b.local.y
    const t = g.wave.mul(0.35).add(g.fiber.mul(0.65))
    const edge = smoothstep(0, 0.012, b.inside)
    const cup = across.sub(0.5).mul(across.sub(0.5)).mul(-0.35).add(0.09)
    const tone = k.ramp(t.mul(0.75).add(b.id.z.mul(0.3)), ['#4f3926', '#735537', '#957650', '#b19570'])
    const nailAt = vec2(
      across.sub(0.5).abs().sub(0.28).mul(b.block.y),
      b.local.x.mul(b.block.x).sub(0.07).abs().min(b.local.x.oneMinus().mul(b.block.x).sub(0.07).abs()),
    )
    const nail = smoothstep(0.011, 0.007, nailAt.length())
    const color = mix(tone.mul(b.id.x.mul(0.34).add(0.82)), k.hex('#261912'), max(g.knot.mul(0.6), edge.oneMinus()))
    return {
      height: max(t.mul(0.26).add(b.id.y.mul(0.14)).add(cup).add(0.42).mul(edge), nail.mul(0.86)),
      color: k.vary(mix(color, k.hex('#383533'), nail), { amount: 0.24, id: b.id.y }),
      roughness: mix(float(0.78), float(0.5), nail),
      metal: nail.mul(0.8),
    }
  },
})

/** A sawn end with rings and drying cracks. One log fills the texture. */
defineSurface({
  name: 'end-grain',
  size: 0.5,
  relief: 0.012,
  recipe: (k) => {
    const p = k.uv.sub(0.5).add(k.noise(2, { octaves: 2, seed: 2 }).sub(0.5).mul(0.05))
    const r = p.length()
    const wobble = k.noise(3, { octaves: 3, seed: 5 }).sub(0.5).mul(0.05)
    const rings = sin(r.add(wobble).mul(Math.PI * 2 * 26))
      .mul(0.5)
      .add(0.5)
    const a = atan(p.y, p.x)
      .div(Math.PI * 2)
      .add(0.5)
    const check = smoothstep(
      0.02,
      0.004,
      sin(a.mul(Math.PI * 2 * 3).add(k.noise(2, { seed: 9 }).mul(5)))
        .abs()
        .mul(r),
    )
      .mul(smoothstep(0.5, 0.12, r))
      .mul(smoothstep(0.02, 0.1, r))
    const heart = smoothstep(0.34, 0.12, r)
    const fine = k.noise(30, { octaves: 2, seed: 7 })
    const color = mix(
      k.ramp(rings.mul(0.6).add(fine.mul(0.4)), ['#9a7853', '#be9e77', '#d4bd97']),
      k.ramp(rings, ['#715036', '#97714d']),
      heart.mul(0.7),
    )
    return {
      height: rings.mul(0.25).add(fine.mul(0.2)).add(0.45).sub(check.mul(0.7)),
      color: k.vary(mix(color, k.hex('#291b11'), check), { amount: 0.18 }),
      roughness: float(0.84),
    }
  },
})

/** Split shakes. V runs up the slope: each course is thickest at its lower end. */
defineSurface({
  name: 'shingles',
  size: 2,
  relief: 0.05,
  recipe: (k) => {
    const b = k.rows({ rows: 8, columns: 14, vary: 0.4 })
    const ragged = b.id.x.mul(0.13).add(k.noise(40, { octaves: 2, seed: 6 }).mul(0.05))
    const lip = smoothstep(0, 0.035, b.local.y.sub(ragged))
    const side = smoothstep(0, 0.006, b.local.x.min(b.local.x.oneMinus()).mul(b.block.x))
    const fiber = k.noise([56, 5], { octaves: 3, seed: 3 })
    const h = b.local.y
      .oneMinus()
      .mul(0.55)
      .add(fiber.mul(0.2))
      .add(b.id.y.mul(0.2))
      .mul(side.mul(0.7).add(0.3))
      .mul(lip.mul(0.75).add(0.25))
    const tone = k.ramp(fiber.mul(0.55).add(b.id.z.mul(0.5)), ['#4b3c2f', '#75614b', '#9b876b', '#7e776c'])
    return {
      height: h,
      color: k.vary(tone.mul(lip.mul(0.62).add(0.38)).mul(side.mul(0.5).add(0.5)), { amount: 0.26, id: b.id.y }),
      roughness: float(0.86),
    }
  },
})

/** Bundled straw. V runs up the slope. */
defineSurface({
  name: 'thatch',
  size: 2,
  relief: 0.08,
  recipe: (k) => {
    const s = k.scatter({
      freq: [26, 5],
      layers: 14,
      seed: 2,
      shape: stem(0.055),
      spin: 0.05,
      jitter: 0.04,
      scale: [0.85, 1.08],
      lift: 0.6,
    })
    const layer = k.uv.y
      .mul(4)
      .add(k.noise([12, 4], { octaves: 2, seed: 8 }).mul(0.22))
      .fract()
    const lip = smoothstep(0, 0.14, layer)
    const color = k.ramp(s.id.y.mul(0.65).add(layer.oneMinus().mul(0.35)), ['#624f30', '#947a4c', '#bda570', '#d6c598'])
    return {
      height: s.height.mul(0.55).add(layer.oneMinus().mul(0.42)).mul(lip.mul(0.6).add(0.4)),
      color: k.vary(mix(k.hex('#352a18'), color, s.mask).mul(lip.mul(0.55).add(0.45)), { amount: 0.26 }),
      roughness: float(0.88),
    }
  },
})

/** Deep vertical ridges that split and join. */
defineSurface({
  name: 'bark-oak',
  size: 2,
  relief: 0.13,
  recipe: (k) => {
    const st = k.warp([5, 3], 0.045, { octaves: 3 })
    const s = k.stones([9, 3], { jitter: 0.95, uv: st })
    const ridge = smoothstep(0, 0.3, s.edge)
    const flake = k.facets([16, 9], { octaves: 2, seed: 3, uv: st })
    const fiber = k.noise([34, 5], { octaves: 3, seed: 6, uv: st })
    const h = ridge.mul(0.62).add(flake.mul(0.2)).add(fiber.mul(0.18))
    const color = k.ramp(h.add(s.id.sub(0.5).mul(0.2)), ['#1e1711', '#40332a', '#6d5b4a', '#968470'])
    const look = { height: h, color: k.vary(color, { amount: 0.24, freq: 2 }), roughness: float(0.92) }
    return k.moss(look, 0.12, { freq: 3 })
  },
})

/** Long flaky plates, gray outside and red where they've come away. */
defineSurface({
  name: 'bark-pine',
  size: 2,
  relief: 0.08,
  recipe: (k) => {
    const st = k.warp([8, 5], 0.04, { octaves: 3 })
    const s = k.stones([11, 5], { jitter: 1, uv: st })
    const r = k.random(s.id.mul(911).floor())
    const plate = smoothstep(0.0, 0.16, s.edge)
    const flakes = k.facets([18, 12], { octaves: 3, seed: 4, uv: st })
    const fiber = k.noise([30, 8], { octaves: 3, seed: 7, uv: st })
    const h = plate.mul(0.45).add(r.x.mul(0.2)).add(flakes.mul(0.25)).add(fiber.mul(0.1))
    const color = k.ramp(flakes.mul(0.45).add(fiber.mul(0.3)).add(r.y.mul(0.3)), ['#4a3429', '#6f5141', '#8c6c59', '#9c897b'])
    return {
      height: h,
      color: k.vary(mix(k.hex('#2c1d16'), color, plate.mul(0.75).add(0.25)), { amount: 0.24, id: r.z }),
      roughness: float(0.9),
    }
  },
})

/** White paper bark with dark dashes and peeling curls. */
defineSurface({
  name: 'bark-birch',
  size: 2,
  relief: 0.025,
  recipe: (k) => {
    const dash = k.scatter({
      freq: [5, 24],
      layers: 3,
      seed: 3,
      spin: 0.015,
      jitter: 0.2,
      scale: [0.5, 1],
      shape: (p, r) => smoothstep(0.5, 0.35, p.x.abs().mul(r.y.mul(0.7).add(1))).mul(smoothstep(0.16, 0.08, p.y.abs())),
    })
    const band = k.noise([2, 18], { octaves: 3, seed: 5, uv: k.warp(3, 0.03) })
    const scar = k.patches([3, 3], 0.13, { octaves: 4, seed: 9, softness: 0.05 })
    const curl = smoothstep(0.86, 0.97, k.noise([2, 9], { octaves: 2, ridged: true, seed: 12, uv: k.warp(4, 0.05) }))
    const paper = k.ramp(band, ['#c4b8a6', '#e6dfd2', '#f5f1e8'])
    const dark = max(dash.mask.mul(0.85), scar)
    return {
      height: band
        .mul(0.35)
        .add(0.4)
        .add(curl.mul(0.35))
        .sub(dash.mask.mul(0.25))
        .add(scar.mul(k.facets(14, { seed: 4 })).mul(0.4)),
      color: k.vary(mix(mix(paper, k.hex('#e2b893'), curl.mul(0.45)), k.ramp(k.noise(20, { seed: 7 }), ['#1d1917', '#4a4039']), dark), {
        amount: 0.12,
      }),
      roughness: mix(float(0.62), float(0.9), dark),
    }
  },
})

/** Bare grey wood of a dead tree, twisted and split. */
defineSurface({
  name: 'bark-dead',
  size: 2,
  relief: 0.07,
  recipe: (k) => {
    const st = k.warp([3, 2], 0.09, { octaves: 3 })
    const fiber = k.noise([22, 2], { octaves: 4, uv: st, seed: 2 })
    const split = smoothstep(0.86, 0.98, k.noise([9, 1], { octaves: 3, ridged: true, seed: 6, uv: st }))
    const h = fiber.mul(0.7).add(0.3).sub(split.mul(0.8))
    return { height: h, color: k.vary(k.ramp(h, ['#2a2522', '#6f675f', '#a59c90', '#cbc2b4']), { amount: 0.2 }), roughness: float(0.86) }
  },
})

/** Large flat sheets of bark, stitched and lapped, as used to cover dwellings. */
defineSurface({
  name: 'bark-sheet',
  size: 4,
  relief: 0.06,
  recipe: (k) => {
    const b = k.rows({ rows: 4, columns: 3, vary: 0.35, uv: k.warp(5, 0.012) })
    const ridge = k.noise([26, 4], { octaves: 3, seed: 3, uv: k.warp([4, 2], 0.04) })
    const lip = smoothstep(0, 0.03, b.local.y).mul(smoothstep(0, 0.012, b.local.x.min(b.local.x.oneMinus()).mul(b.block.x)))
    const h = ridge.mul(0.5).add(b.local.y.oneMinus().mul(0.25)).add(b.id.x.mul(0.15)).mul(lip.mul(0.7).add(0.3))
    return {
      height: h,
      color: k.vary(k.ramp(ridge.mul(0.7).add(b.id.y.mul(0.35)), ['#3b2c22', '#66503f', '#8f7660', '#a8937c']).mul(lip.mul(0.5).add(0.5)), {
        amount: 0.26,
        id: b.id.z,
      }),
      roughness: float(0.9),
    }
  },
})

/** Interlaced twigs or cane. */
defineSurface({
  name: 'wicker',
  size: 0.5,
  relief: 0.012,
  recipe: (k) => {
    const st = k.warp(4, 0.01)
    const u = st.x.mul(10)
    const v = st.y.mul(20)
    const over = sin(u.mul(Math.PI)).mul(sin(v.mul(Math.PI)).sign())
    const strand = saturate(sin(v.mul(Math.PI)).abs()).sqrt()
    const h = strand.mul(over.mul(0.3).add(0.6))
    const id = k.random(v.floor(), u.mul(0.5).floor())
    const fiber = k.noise([8, 60], { octaves: 2, seed: 3 })
    return {
      height: h,
      color: k.vary(k.ramp(h.mul(0.6).add(fiber.mul(0.3)).add(id.x.mul(0.2)), ['#3d2914', '#8a632f', '#c39a58', '#dcbb7c']), {
        amount: 0.18,
      }),
      roughness: float(0.66),
    }
  },
})
