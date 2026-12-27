import { float, mix, smoothstep } from '@gf/render/tsl'
import { defineSurface } from '../define.ts'

// Glass and water, and what machines and cities are made of.

/** Thick bottle glass. It isn't see-through: a deep color and sharp highlights read as glass. */
defineSurface({
  name: 'glass',
  size: 1,
  relief: 0.002,
  paint: 0.2,
  recipe: (k) => {
    const wave = k.noise(3, { octaves: 2, seed: 2 })
    const seeds = k.scatter({
      freq: 14,
      layers: 2,
      seed: 4,
      scale: [0.1, 0.3],
      jitter: 0.35,
      shape: (p) => smoothstep(0.5, 0.2, p.length()),
    })
    return {
      height: wave.mul(0.8),
      color: k.ramp(wave.add(seeds.mask.mul(0.15)), ['#8fa39c', '#b9cbc3', '#dbe8e2']),
      roughness: float(0.05).add(seeds.mask.mul(0.08)),
    }
  },
})

/** Still water in a basin, bucket, or well. Large water belongs to the water system. */
defineSurface({
  name: 'pool',
  size: 2,
  relief: 0.006,
  paint: 0.1,
  recipe: (k) => {
    const wave = k.noise(5, { octaves: 3, seed: 3, uv: k.warp(3, 0.06) })
    const deep = k.noise(3, { octaves: 3, seed: 9 })
    return { height: wave, color: k.ramp(deep, ['#0d2226', '#17393b', '#28534f']), roughness: float(0.04) }
  },
})

/** Painted sheet metal, scuffed to primer and rust on the high spots. Tint it any color. */
defineSurface({
  name: 'paint',
  size: 2,
  relief: 0.004,
  paint: 0.3,
  recipe: (k) => {
    const flow = k.noise(6, { octaves: 4, seed: 2 })
    const chip = k.patches(17, 0.1, { octaves: 5, seed: 6, softness: 0.012 })
    const rust = k.patches(9, 0.05, { octaves: 5, seed: 8, softness: 0.05 })
    const streak = k.noise([26, 2], { octaves: 3, seed: 12 })
    const color = k.vary(k.ramp(flow.mul(0.6).add(streak.mul(0.4)), ['#c9c8c4', '#e2e1dd', '#f2f1ee']), { amount: 0.08 })
    return {
      height: flow.mul(0.2).add(0.6).sub(chip.mul(0.35)),
      color: mix(mix(color, k.ramp(flow, ['#55585c', '#85888c']), chip), k.ramp(streak, ['#5b3422', '#8c5a38']), rust),
      roughness: mix(mix(flow.mul(0.2).add(0.34), float(0.45), chip), float(0.9), rust),
      metal: chip.mul(rust.oneMinus()).mul(0.85),
    }
  },
})

/** Poured concrete with board marks, small holes, and water stains. */
defineSurface({
  name: 'concrete',
  size: 4,
  relief: 0.02,
  recipe: (k) => {
    const cloud = k.noise(4, { octaves: 5, seed: 2 })
    const grit = k.noise(48, { octaves: 2, seed: 4 })
    const holes = k.scatter({
      freq: 22,
      layers: 1,
      seed: 7,
      scale: [0.02, 0.13],
      jitter: 0.42,
      shape: (p) => smoothstep(0.5, 0.25, p.length()),
    })
    const stain = k.noise([16, 2], { octaves: 4, seed: 9 })
    // Air pockets come in clusters.
    const pits = holes.mask.mul(k.patches(6, 0.3, { octaves: 3, seed: 15, softness: 0.1 }))
    const h = cloud.mul(0.3).add(grit.mul(0.12)).add(0.45).sub(pits.mul(0.4))
    const color = k.ramp(cloud.mul(0.55).add(stain.mul(0.5)), ['#77756f', '#96938b', '#b0ada4', '#c4c1b8'])
    return { height: h, color: k.vary(color.mul(pits.mul(0.4).oneMinus()), { amount: 0.12 }), roughness: grit.mul(0.14).add(0.76) }
  },
})

/** Tires, hoses, gaskets. */
defineSurface({
  name: 'rubber',
  size: 1,
  relief: 0.004,
  recipe: (k) => {
    const n = k.noise(14, { octaves: 4, seed: 3 })
    const dust = k.noise(4, { octaves: 4, seed: 5 })
    return { height: n, color: k.ramp(n.mul(0.4).add(dust.mul(0.6)), ['#1d1d1f', '#2e2e30', '#4a4845']), roughness: n.mul(0.2).add(0.62) }
  },
})

/** Old road surface: packed grit with patched cracks. */
defineSurface({
  name: 'asphalt',
  size: 4,
  relief: 0.02,
  recipe: (k) => {
    const st = k.warp(5, 0.02)
    const grit = k.cells(64, { seed: 2 })
    const crack = smoothstep(0.02, 0, k.stones(2, { seed: 5, jitter: 1, uv: k.warp(6, 0.06, { octaves: 4 }) }).edge)
    const broad = k.noise(3, { octaves: 4, seed: 7, uv: st })
    const tar = k.patches(3, 0.16, { octaves: 3, seed: 11, softness: 0.03 })
    return {
      height: grit.near.oneMinus().mul(0.35).add(broad.mul(0.3)).add(0.2).sub(crack.mul(0.5)),
      color: k.vary(
        mix(k.ramp(broad.mul(0.6).add(grit.id.mul(0.4)), ['#47474a', '#5f5f60', '#7a7976']), k.hex('#2b2b2e'), crack.max(tar.mul(0.7))),
        { amount: 0.1 },
      ),
      roughness: mix(float(0.88), float(0.6), tar),
    }
  },
})
