import { float, max, mix, saturate, smoothstep, sqrt } from '@gf/render/tsl'
import { defineSurface } from '../define.ts'
import { rockLook } from './ground.ts'

// Masonry, plaster, roofing stone, and minerals.

/** Rough stones of mixed sizes set in mortar. */
defineSurface({
  name: 'fieldstone',
  size: 4,
  relief: 0.11,
  recipe: (k) => {
    const st = k.warp(9, 0.012, { octaves: 2 })
    const s = k.stones([8, 11], { jitter: 0.8, uv: st })
    const face = k.facets(18, { octaves: 2, seed: 3 })
    const lean = k.random(s.id.mul(911).floor())
    const dome = smoothstep(0.03, 0.2, s.edge)
    const stone = dome
      .mul(0.62)
      .add(face.mul(0.24))
      .add(lean.x.mul(0.16))
      .add(s.local.y.mul(lean.y.sub(0.5)).mul(0.3))
    const mortar = k.noise(26, { octaves: 3, seed: 6 })
    const gap = smoothstep(0.075, 0.035, s.edge)
    const tone = k.ramp(lean.z.mul(0.7).add(face.mul(0.4)), ['#5c5b5c', '#86817a', '#aaa18f', '#8f8272', '#746a62'])
    return {
      height: mix(stone, mortar.mul(0.16).add(0.1), gap),
      color: k.vary(mix(tone, k.ramp(mortar, ['#8d8270', '#b3a88f']), gap), { amount: 0.28, id: lean.y }),
      roughness: mix(float(0.8), float(0.95), gap),
    }
  },
})

/** Dressed blocks in even courses. */
defineSurface({
  name: 'cut-stone',
  size: 4,
  relief: 0.06,
  recipe: (k) => {
    const b = k.rows({ rows: 8, columns: 5, vary: 0.42, uv: k.warp(6, 0.0025) })
    const chisel = k.facets([22, 16], { octaves: 2, seed: 4 })
    const pit = k.noise(20, { octaves: 4, seed: 7 })
    const chip = k.noise(9, { octaves: 3, seed: 9 }).mul(0.022)
    const face = smoothstep(0.004, 0.045, b.inside.sub(chip))
    const tone = k.ramp(b.id.x.mul(0.62).add(pit.mul(0.45)), ['#7a7670', '#a29b8d', '#bfb5a0', '#99907f'])
    const gap = smoothstep(0.014, 0.004, b.inside.sub(chip.mul(0.6)))
    return {
      height: face.mul(0.7).add(chisel.mul(0.14)).add(b.id.y.mul(0.1)).add(pit.mul(0.06)).mul(gap.mul(0.85).oneMinus()),
      color: k.vary(mix(tone, k.hex('#6d6352'), gap), { amount: 0.24, id: b.id.z }),
      roughness: mix(float(0.78), float(0.95), gap),
    }
  },
})

defineSurface({
  name: 'brick',
  size: 2,
  relief: 0.022,
  recipe: (k) => {
    const b = k.rows({ rows: 24, columns: 8, vary: 0.06, uv: k.warp(10, 0.0022) })
    const grit = k.noise(34, { octaves: 3, seed: 2 })
    const chip = k.noise(18, { octaves: 2, seed: 5 }).mul(0.008)
    const face = smoothstep(0.004, 0.013, b.inside.sub(chip))
    const burnt = smoothstep(0.86, 0.94, b.id.z)
    const tone = mix(k.ramp(b.id.x.mul(0.75).add(grit.mul(0.35)), ['#713b2a', '#8f4f39', '#a86950', '#965a49']), k.hex('#463435'), burnt)
    return {
      height: face.mul(0.74).add(grit.mul(0.14)).add(b.id.y.mul(0.12)),
      color: k.vary(mix(k.ramp(grit, ['#9e9788', '#bfb7a6']), tone, face), { amount: 0.22, id: b.id.y }),
      roughness: float(0.86),
    }
  },
})

/** Limewash over an uneven wall, with hairline cracks and patches worn to the coat below. */
defineSurface({
  name: 'plaster',
  size: 4,
  relief: 0.025,
  recipe: (k) => {
    const wave = k.noise([4, 7], { octaves: 4, uv: k.warp(3, 0.03) })
    const trowel = k.noise([9, 22], { octaves: 2, seed: 4, uv: k.warp(4, 0.06, { seed: 3 }) })
    const crack = k.stones(4, { seed: 5, jitter: 1, uv: k.warp(10, 0.03, { octaves: 3 }) }).edge
    const line = smoothstep(0.012, 0, crack).mul(k.patches(3, 0.4, { seed: 8 }))
    const bare = k.patches(5, 0.1, { octaves: 5, seed: 11, softness: 0.025 })
    const h = wave.mul(0.55).add(trowel.mul(0.25)).add(0.2)
    return {
      height: h.sub(bare.mul(0.3)).sub(line.mul(0.35)),
      color: k.vary(
        mix(
          mix(k.ramp(wave.mul(0.7).add(trowel.mul(0.3)), ['#cdbf9f', '#e4d9bf', '#f1e9d6']), k.ramp(trowel, ['#a58d68', '#bfa67e']), bare),
          k.hex('#8c7a5c'),
          line.mul(0.7),
        ),
        { amount: 0.16 },
      ),
      roughness: float(0.92),
    }
  },
})

/** Mud and straw. */
defineSurface({
  name: 'daub',
  size: 4,
  relief: 0.05,
  recipe: (k) => {
    const lumps = k.noise(6, { octaves: 4, uv: k.warp(4, 0.05) })
    const straw = k.scatter({
      freq: 12,
      layers: 8,
      seed: 3,
      jitter: 0.08,
      scale: [0.5, 0.95],
      lift: 0.2,
      shape: (p, r) =>
        smoothstep(0.018, 0, p.x.abs())
          .mul(smoothstep(0.5, 0.44, p.y.abs()))
          .mul(r.x),
    })
    const crack = smoothstep(0.02, 0, k.stones(7, { seed: 6, jitter: 1, uv: k.warp(8, 0.03, { octaves: 3 }) }).edge)
    return {
      height: lumps.mul(0.75).add(straw.height.mul(0.12)).sub(crack.mul(0.28)).add(0.1),
      color: k.vary(
        mix(k.ramp(lumps, ['#83674a', '#a58865', '#c1a781']), k.hex('#d8c595'), straw.mask.mul(0.55)).mul(crack.mul(0.45).oneMinus()),
        { amount: 0.2 },
      ),
      roughness: float(0.95),
    }
  },
})

/** Smooth hand-shaped earth. */
defineSurface({
  name: 'adobe',
  size: 4,
  relief: 0.04,
  recipe: (k) => {
    const n = k.noise([3, 4], { octaves: 4, uv: k.warp(3, 0.05) })
    const hand = k.noise([11, 8], { octaves: 2, seed: 5, uv: k.warp(5, 0.06) })
    const drip = k.noise([22, 3], { octaves: 2, seed: 9 })
    return {
      height: n.mul(0.6).add(hand.mul(0.3)).add(0.1),
      color: k.vary(k.ramp(n.mul(0.6).add(hand.mul(0.25)).add(drip.mul(0.2)), ['#9e7050', '#bd8e69', '#d5af89']), { amount: 0.2 }),
      roughness: float(0.95),
    }
  },
})

defineSurface({
  name: 'slate',
  size: 2,
  relief: 0.05,
  recipe: (k) => {
    const b = k.rows({ rows: 9, columns: 7, vary: 0.24 })
    const cleave = k.facets([6, 9], { octaves: 3, seed: 3 })
    const side = smoothstep(0, 0.008, b.local.x.min(b.local.x.oneMinus()).mul(b.block.x))
    const chip = k.noise(24, { octaves: 2, seed: 6 }).mul(0.16)
    const lip = smoothstep(0, 0.05, b.local.y.sub(chip.mul(0.35)))
    const h = b.local.y.oneMinus().mul(0.62).add(cleave.mul(0.2)).add(b.id.x.mul(0.12)).mul(side.mul(0.75).add(0.25)).mul(lip)
    const tone = k.ramp(b.id.y.mul(0.7).add(cleave.mul(0.4)), ['#363c49', '#505868', '#6d7480', '#5d5a66'])
    return {
      height: h,
      color: k.vary(tone.mul(side.mul(0.6).add(0.4)).mul(lip.mul(0.55).add(0.45)), { amount: 0.24, id: b.id.z }),
      roughness: float(0.58),
    }
  },
})

defineSurface({
  name: 'clay-tile',
  size: 2,
  relief: 0.09,
  recipe: (k) => {
    const b = k.rows({ rows: 7, columns: 10, offset: 0, vary: 0.03 })
    const barrel = sqrt(saturate(b.local.x.sub(0.5).mul(2.05).abs().pow(2).oneMinus()))
    const lip = smoothstep(0, 0.05, b.local.y)
    const grit = k.noise(30, { octaves: 3, seed: 4 })
    const h = barrel.mul(0.55).add(b.local.y.oneMinus().mul(0.32)).add(grit.mul(0.06)).add(b.id.x.mul(0.07)).mul(lip.mul(0.8).add(0.2))
    const tone = k.ramp(b.id.y.mul(0.7).add(grit.mul(0.4)), ['#81422d', '#a45e3f', '#bd7e59', '#965944'])
    return {
      height: h,
      color: k.vary(tone.mul(lip.mul(0.6).add(0.4)).mul(barrel.mul(0.4).add(0.6)), { amount: 0.24, id: b.id.z }),
      roughness: float(0.84),
    }
  },
})

defineSurface({
  name: 'marble',
  size: 2,
  relief: 0.003,
  paint: 0.1,
  recipe: (k) => {
    const st = k.warp(2, 0.16, { octaves: 4 })
    const vein = k.noise(2, { octaves: 4, ridged: true, seed: 3, uv: st })
    const fine = k.noise(5, { octaves: 4, ridged: true, seed: 8, uv: st })
    const line = smoothstep(0.8, 0.96, vein)
      .mul(0.8)
      .add(smoothstep(0.84, 0.96, fine).mul(0.3))
    const cloud = k.noise(2, { octaves: 3, seed: 6 })
    return {
      height: float(0.5),
      color: mix(k.ramp(cloud, ['#cfcac2', '#ebe7df', '#f6f3ed']), k.ramp(cloud, ['#6e6d74', '#96887a']), saturate(line)),
      roughness: cloud.mul(0.12).add(0.16),
    }
  },
})

/** Cloudy facets with bright edges. Pair with some emissive for magic crystals. */
defineSurface({
  name: 'crystal',
  size: 1,
  relief: 0.03,
  paint: 0.7,
  recipe: (k) => {
    const f = k.facets(4, { octaves: 2, uv: k.warp(3, 0.03) })
    const inner = k.noise(5, { octaves: 4, ridged: true, seed: 4, uv: k.warp(3, 0.1, { seed: 8 }) })
    const color = k.ramp(f.mul(0.6).add(inner.mul(0.45)), ['#4d5f9e', '#7f9ed6', '#b9dcf2', '#f1fbff'])
    return { height: f, color, roughness: inner.mul(0.12).add(0.06) }
  },
})

/** Plain weathered masonry without joints, for blocks that are modeled one by one. */
defineSurface({
  name: 'stone',
  size: 4,
  relief: 0.05,
  recipe: (k) => {
    const chisel = k.facets(9, { octaves: 3, gain: 0.5, uv: k.warp(8, 0.02) })
    const pit = k.noise(16, { octaves: 4, seed: 3 })
    const tone = k.ramp(chisel.mul(0.45).add(pit.mul(0.6)), ['#77736d', '#9b9486', '#bab09c', '#cdc4b0'])
    return { height: chisel.mul(0.6).add(pit.mul(0.4)), color: k.vary(tone, { amount: 0.26, freq: 3 }), roughness: float(0.84) }
  },
})

/** Dark, heavy stone for cliffs and ruins. */
defineSurface({
  name: 'basalt',
  size: 4,
  relief: 0.14,
  recipe: (k) => rockLook(k, { colors: ['#26272d', '#40424a', '#5d6068', '#7b7c80'], freq: 4, seed: 5 }),
})
defineSurface({
  name: 'sandstone',
  size: 4,
  relief: 0.16,
  recipe: (k) => rockLook(k, { colors: ['#835a41', '#aa7e5b', '#caa67e', '#ddc4a0'], freq: 3, strata: 7, seed: 9 }),
})

/** Glazed pottery with throwing rings, a pooled glaze, and fine cracks. Pale, so tint it. */
defineSurface({
  name: 'ceramic',
  size: 1,
  relief: 0.003,
  paint: 0.3,
  recipe: (k) => {
    const rings = k.noise([1, 46], { octaves: 2, seed: 2 })
    const cloud = k.noise(4, { octaves: 4, seed: 5 })
    const crackle = smoothstep(0.05, 0, k.stones(17, { seed: 8, jitter: 1, uv: k.warp(6, 0.02) }).edge)
    const speck = k.cells(52, { seed: 11, jitter: 1 })
    const spot = smoothstep(0.16, 0.1, speck.near).mul(smoothstep(0.7, 0.8, speck.id))
    const color = k.vary(k.ramp(cloud.mul(0.7).add(rings.mul(0.3)), ['#c4b8a2', '#ded4c0', '#efe8d9']), { amount: 0.14 })
    return {
      height: rings.mul(0.35).add(cloud.mul(0.3)).add(0.2).sub(crackle.mul(0.12)),
      color: mix(color, k.hex('#5e4a38'), max(crackle.mul(0.28), spot.mul(0.55))),
      roughness: cloud.mul(0.16).add(0.2),
    }
  },
})
