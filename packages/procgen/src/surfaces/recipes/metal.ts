import { float, max, mix, smoothstep } from '@gf/render/tsl'
import { defineSurface } from '../define.ts'

// Metal color is its reflectance, so these stay bright even where they read as dark.

defineSurface({
  name: 'steel',
  size: 1,
  relief: 0.002,
  paint: 0.25,
  recipe: (k) => {
    // Polished lengthwise, so the marks run along a blade.
    const brushed = k.noise([110, 3], { octaves: 2, seed: 2 })
    const cloud = k.noise(4, { octaves: 3, seed: 5 })
    const nick = k.scatter({
      freq: 7,
      layers: 4,
      seed: 8,
      jitter: 0.1,
      scale: [0.4, 1],
      shape: (p, r) =>
        smoothstep(0.012, 0, p.x.abs())
          .mul(smoothstep(0.5, 0.2, p.y.abs()))
          .mul(r.x),
    })
    return {
      height: brushed.mul(0.4).add(0.4).sub(nick.mask.mul(0.35)),
      color: k.ramp(cloud.mul(0.6).add(brushed.mul(0.4)), ['#8f979f', '#b3bac0', '#cfd4d8']),
      roughness: brushed.mul(0.16).add(cloud.mul(0.14)).add(0.18),
      metal: float(1),
    }
  },
})

/** Forged and dark, with hammer marks and rust in the low spots. */
defineSurface({
  name: 'iron',
  size: 1,
  relief: 0.012,
  recipe: (k) => {
    const dents = k.cells(9, { seed: 3, jitter: 0.9 })
    const hammered = dents.near.mul(dents.near).mul(0.9)
    const scale = k.noise(16, { octaves: 4, seed: 5 })
    const rust = k.patches(5, 0.22, { octaves: 5, seed: 9, softness: 0.08 })
    const h = hammered.mul(0.6).add(scale.mul(0.35))
    return {
      height: h,
      color: k.vary(mix(k.ramp(h, ['#37383a', '#545557', '#747576']), k.ramp(scale, ['#3b2318', '#70472f', '#926645']), rust), {
        amount: 0.12,
      }),
      roughness: mix(scale.mul(0.25).add(0.4), float(0.88), rust),
      metal: rust.mul(0.9).oneMinus(),
    }
  },
})

defineSurface({
  name: 'gold',
  size: 1,
  relief: 0.004,
  paint: 0.3,
  recipe: (k) => {
    const dents = k.cells(12, { seed: 2 }).near
    const cloud = k.noise(5, { octaves: 3, seed: 4 })
    return {
      height: dents.mul(0.6).add(cloud.mul(0.3)),
      color: k.ramp(cloud.mul(0.7).add(dents.mul(0.3)), ['#c98a35', '#e9b454', '#f8d98a']),
      roughness: cloud.mul(0.18).add(0.16),
      metal: float(1),
    }
  },
})

/** Warm bronze with green patina in the creases. */
defineSurface({
  name: 'bronze',
  size: 1,
  relief: 0.006,
  recipe: (k) => {
    const cast = k.noise(9, { octaves: 4, seed: 3 })
    const patina = k.patches(4, 0.34, { octaves: 5, seed: 7, softness: 0.1 }).mul(smoothstep(0.75, 0.35, cast))
    return {
      height: cast,
      color: mix(k.ramp(cast, ['#654632', '#8d694a', '#b2906a']), k.ramp(cast, ['#45685f', '#7c9e91']), patina),
      roughness: mix(cast.mul(0.2).add(0.26), float(0.85), patina),
      metal: patina.mul(0.95).oneMinus(),
    }
  },
})

/** Plates with seams and rivets, for machines, doors, and armor. */
defineSurface({
  name: 'plate',
  size: 2,
  relief: 0.02,
  recipe: (k) => {
    const b = k.rows({ rows: 4, columns: 3, vary: 0.2 })
    const seam = smoothstep(0, 0.008, b.inside)
    const spot = b.local.mul(b.block)
    const step = float(0.12)
    const near = spot.div(step).fract().sub(0.5).mul(step).length()
    const rivet = smoothstep(0.016, 0.009, near)
      .mul(smoothstep(0.075, 0.06, b.inside))
      .mul(smoothstep(0.02, 0.03, b.inside))
    const n = k.noise(8, { octaves: 4, seed: 5 })
    const h = max(seam.mul(0.5).add(b.id.x.mul(0.12)).add(n.mul(0.12)), rivet.mul(0.95))
    return {
      height: h,
      color: k
        .vary(k.ramp(n.mul(0.6).add(b.id.y.mul(0.35)), ['#4c4f55', '#70747a', '#969a9e']), { amount: 0.14, id: b.id.z })
        .mul(seam.mul(0.5).add(0.5)),
      roughness: n.mul(0.3).add(0.32),
      metal: seam,
    }
  },
})
