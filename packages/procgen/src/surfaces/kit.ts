import {
  color as colorNode,
  cos,
  dot,
  float,
  floor,
  If,
  max,
  min,
  mix,
  type N,
  PI2,
  saturate,
  select,
  sin,
  smoothstep,
  vec2,
  vec3,
} from '@gf/render/tsl'
import { cellNoise, facetNoise, gradientNoise, random3, stoneNoise } from '../noise.ts'

/** What a surface looks like at one spot. A recipe returns this, and layers such as moss modify it. */
export interface Look {
  /** Bumps, 0..1. The definition's `relief` says how many meters that is. */
  height: N
  /** Linear color. Use `kit.ramp` or `kit.hex` to write it as sRGB hex. */
  color: N
  roughness: N
  /** 0 or 1. Left out means not metal. */
  metal?: N
  /** Below 0.5 is a hole. For leaves, lattices, and torn cloth. */
  opacity?: N
}

type Freq = number | [number, number]
type Stops = (string | [number, string])[]

const pair = (f: Freq): [number, number] => (typeof f === 'number' ? [f, f] : f)

/**
 * The tools a surface recipe draws with. Every pattern repeats exactly once
 * across the texture, provided frequencies are whole numbers. A frequency
 * counts features per repeat, and `[4, 1]` stretches them along V.
 */
export class SurfaceKit {
  readonly uv: N
  /** Meters per repeat. */
  readonly size: number
  private readonly seed: number

  constructor(uv: N, size: number, seed: number) {
    this.uv = uv
    this.size = size
    this.seed = seed
  }

  hex(c: string): N {
    return vec3(colorNode(c))
  }

  /** Blend through colors as `t` goes from 0 to 1. Stops are evenly spaced unless given as `[position, color]`. */
  ramp(t: N, stops: Stops): N {
    const at = stops.map((s, i) => (typeof s === 'string' ? ([i / Math.max(1, stops.length - 1), s] as const) : s))
    let out: N = this.hex(at[0][1])
    for (let i = 1; i < at.length; i++) out = mix(out, this.hex(at[i][1]), smoothstep(at[i - 1][0], at[i][0], t))
    return out
  }

  /** Soft clouds of value, 0..1. More octaves add finer detail. `ridged` gives sharp creases. */
  noise(freq: Freq, o: { octaves?: number; seed?: number; gain?: number; ridged?: boolean; uv?: N } = {}): N {
    const { octaves = 3, seed = 0, gain = 0.5, ridged = false, uv = this.uv } = o
    const [fx, fy] = pair(freq)
    let sum: N = float(0)
    let amp = 1
    let total = 0
    for (let i = 0; i < octaves; i++) {
      const f = vec2(fx * 2 ** i, fy * 2 ** i)
      const n = gradientNoise(uv.mul(f), f, float(this.seed + seed * 17 + i))
      sum = sum.add((ridged ? n.abs().oneMinus() : n.mul(0.5).add(0.5)).mul(amp))
      total += amp
      amp *= gain
    }
    return saturate(sum.div(total))
  }

  /** Like `noise`, stretched to use the whole range, for masks and patches. `amount` is the share covered. */
  patches(freq: Freq, amount: number, o: { softness?: number; octaves?: number; seed?: number; uv?: N } = {}): N {
    const { softness = 0.12, ...rest } = o
    // Gradient noise clusters around the middle, so spread the threshold to match.
    const edge = 0.5 + (0.5 - amount) * 0.62
    return smoothstep(edge - softness, edge + softness, this.noise(freq, rest))
  }

  /** Push coordinates around by noise, so straight patterns turn organic. Returns new coordinates for `uv`. */
  warp(freq: Freq, amount: number, o: { octaves?: number; seed?: number; uv?: N } = {}): N {
    const { seed = 0, uv = this.uv, octaves = 2 } = o
    const x = this.noise(freq, { octaves, seed: seed + 31, uv })
    const y = this.noise(freq, { octaves, seed: seed + 57, uv })
    return uv.add(
      vec2(x, y)
        .sub(0.5)
        .mul(amount * 2),
    )
  }

  /** Scattered cells. `near` is the distance to the closest center; `id` and `id2` are random per cell. */
  cells(freq: Freq, o: { seed?: number; jitter?: number; uv?: N } = {}): { near: N; far: N; id: N; id2: N } {
    const { seed = 0, jitter = 1, uv = this.uv } = o
    const f = vec2(...pair(freq))
    const c = cellNoise(uv.mul(f), f, float(this.seed + seed * 17 + 3), float(jitter)).toVar()
    return { near: c.x, far: c.y, id: c.z, id2: c.w }
  }

  /** Packed stones. `edge` is the distance to the border in cells; `local` is the offset from the stone's middle. */
  stones(freq: Freq, o: { seed?: number; jitter?: number; uv?: N } = {}): { edge: N; id: N; local: N } {
    const { seed = 0, jitter = 0.85, uv = this.uv } = o
    const f = vec2(...pair(freq))
    const c = stoneNoise(uv.mul(f), f, float(this.seed + seed * 17 + 5), float(jitter)).toVar()
    return { edge: c.x, id: c.y, local: c.zw }
  }

  /** Broken, planar facets at several sizes. The base for rock and hewn stone. */
  facets(freq: Freq, o: { seed?: number; octaves?: number; gain?: number; uv?: N } = {}): N {
    const { seed = 0, octaves = 2, gain = 0.45, uv = this.uv } = o
    const [fx, fy] = pair(freq)
    let sum: N = float(0)
    let amp = 1
    let total = 0
    for (let i = 0; i < octaves; i++) {
      const f = vec2(fx * 2 ** i, fy * 2 ** i)
      sum = sum.add(facetNoise(uv.mul(f), f, float(this.seed + seed * 17 + 9 + i)).mul(amp))
      total += amp
      amp *= gain
    }
    return saturate(sum.div(total))
  }

  /** Three random numbers for a whole-number id. */
  random(a: N, b: N = 0, salt = 0): N {
    return random3(vec3(a, b, this.seed + salt))
  }

  /**
   * Rows of blocks: bricks, planks, shingles. Runs across U with rows stacked
   * along V. `inside` is the distance in from the nearest edge, in meters.
   */
  rows(o: { rows: number; columns: number; offset?: number; vary?: number; seed?: number; uv?: N; aspect?: number }): {
    inside: N
    /** Position within the block, 0..1. */
    local: N
    /** Three random numbers per block. */
    id: N
    /** Block size in meters. */
    block: N
  } {
    const { rows, columns, offset = 0.5, vary = 0.3, seed = 0, uv = this.uv } = o
    const v = uv.y.mul(rows)
    const row = floor(v).toVar()
    const wrapped = row.sub(floor(row.div(rows)).mul(rows))
    const shift = random3(vec3(wrapped, this.seed + seed * 17, 11))
      .x.mul(vary * 0.6)
      .add(wrapped.mul(offset))
    const u = uv.x.mul(columns).add(shift).toVar()
    const col = floor(u).toVar()
    const wrapCol = (c: N) => c.sub(floor(c.div(columns)).mul(columns))
    // Each joint moves a little, so blocks have different lengths but still meet.
    const joint = (c: N) =>
      c
        .add(
          random3(vec3(wrapCol(c), wrapped, this.seed + seed * 17 + 13))
            .x.sub(0.5)
            .mul(vary),
        )
        .toVar()
    const a = joint(col)
    const b = joint(col.add(1))
    const lo = select(u.lessThan(a), joint(col.sub(1)), select(u.greaterThan(b), b, a)).toVar()
    const hi = select(u.lessThan(a), a, select(u.greaterThan(b), joint(col.add(2)), b)).toVar()
    const index = select(u.lessThan(a), col.sub(1), select(u.greaterThan(b), col.add(1), col))
    const w = hi.sub(lo).toVar()
    const local = vec2(u.sub(lo).div(w), v.sub(row)).toVar()
    const block = vec2(w.mul(this.size / columns), this.size / rows).toVar()
    const d = local.min(local.oneMinus()).mul(block)
    return { inside: min(d.x, d.y), local, id: random3(vec3(wrapCol(index), wrapped, this.seed + seed * 17 + 19)).toVar(), block }
  }

  /**
   * Many small overlapping shapes: leaves, blades, pebbles, straw, feathers.
   * `shape` gets a position in a turned and scaled frame (about -0.5..0.5) and
   * returns a height above zero where the shape is.
   */
  scatter(o: {
    freq: Freq
    /** Each layer adds one shape per cell, on its own shifted grid. */
    layers: number
    shape: (p: N, rnd: N) => N
    seed?: number
    /** Turn, in full circles, around `angle`. 1 is any direction. */
    spin?: number
    angle?: number
    scale?: [number, number]
    /** How far a shape can sit from its cell's middle. Keep shapes inside the cell: jitter + half the size ≤ 0.5. */
    jitter?: number
    /** How much higher each later layer sits. */
    lift?: number
    uv?: N
  }): { height: N; mask: N; id: N; local: N } {
    const { layers, shape, seed = 0, spin = 1, angle = 0, scale = [0.7, 1], jitter = 0.25, lift = 0.35, uv = this.uv } = o
    const [fx, fy] = pair(o.freq)
    const f = vec2(fx, fy)
    const height = float(0).toVar()
    const id = vec3(0.5).toVar()
    const at = vec2(0).toVar()
    const mask = float(0).toVar()
    for (let i = 0; i < layers; i++) {
      // Irrational steps keep the layers' grids from lining up.
      const p = uv
        .mul(f)
        .add(vec2((i * 0.7548776662) % 1, (i * 0.5698402909) % 1))
        .toVar()
      const c = floor(p).toVar()
      const cell = c.sub(floor(c.div(f)).mul(f))
      const r = random3(vec3(cell, this.seed + seed * 17 + 100 + i)).toVar()
      const r2 = random3(vec3(cell, this.seed + seed * 17 + 300 + i)).toVar()
      const a = r.z.sub(0.5).mul(spin).add(angle).mul(PI2)
      const q = p
        .sub(c)
        .sub(0.5)
        .sub(r.xy.sub(0.5).mul(jitter * 2))
        .toVar()
      const s = mix(float(scale[0]), float(scale[1]), r2.x)
      const local = vec2(q.x.mul(cos(a)).add(q.y.mul(sin(a))), q.y.mul(cos(a)).sub(q.x.mul(sin(a))))
        .div(s)
        .toVar()
      const h = shape(local, r2).toVar()
      const lifted = h.mul(1 - lift).add(((i + 1) / layers) * lift)
      If(h.greaterThan(0.001).and(lifted.greaterThan(height)), () => {
        height.assign(lifted)
        id.assign(r2)
        at.assign(local)
        mask.assign(saturate(h.mul(6)))
      })
    }
    return { height, mask, id, local: at }
  }

  // --- layers that work on any look ---

  /** Moss in the damp low spots. `amount` 0..1. */
  moss(on: Look, amount: number, o: { seed?: number; freq?: number } = {}): Look {
    const { seed = 71, freq = 5 } = o
    const n = this.noise(freq, { octaves: 4, seed })
    const line = 0.96 - amount * 0.62
    const where = smoothstep(line - 0.07, line + 0.07, n.add(on.height.oneMinus().mul(0.3)))
    const fluff = this.cells(48, { seed: seed + 1 }).near
    const tone = this.noise(9, { octaves: 2, seed: seed + 2 })
    const color = this.ramp(tone.mul(0.75).add(fluff.oneMinus().mul(0.3)), ['#1c2a11', '#37491e', '#59692b', '#7f8341'])
    return {
      ...on,
      height: mix(on.height, max(on.height, on.height.mul(0.6).add(0.3)).add(fluff.oneMinus().mul(0.14)), where),
      color: mix(on.color, color, where),
      roughness: mix(on.roughness, float(0.95), where),
      metal: on.metal ? on.metal.mul(where.oneMinus()) : undefined,
    }
  }

  /** Dirt and soot gathered in the low spots. */
  dirt(on: Look, amount: number, o: { color?: string; seed?: number; freq?: number } = {}): Look {
    const { color = '#4a3b2c', seed = 83, freq = 4 } = o
    const n = this.noise(freq, { octaves: 4, seed })
    const where = saturate(smoothstep(0.75, 0.15, on.height.add(n.sub(0.5).mul(0.7))).mul(amount * 1.4))
    return {
      ...on,
      color: mix(on.color, this.hex(color).mul(n.mul(0.5).add(0.75)), where),
      roughness: mix(on.roughness, float(0.95), where),
      metal: on.metal ? on.metal.mul(where.mul(0.8).oneMinus()) : undefined,
    }
  }

  /** A dusting of snow that settles on the high, flat spots. */
  snow(on: Look, amount: number, o: { seed?: number } = {}): Look {
    const n = this.noise(6, { octaves: 4, seed: o.seed ?? 97 })
    const where = smoothstep(0.8 - amount * 0.75, 1 - amount * 0.75, n.mul(0.6).add(on.height.mul(0.5)))
    return {
      ...on,
      height: mix(on.height, on.height.mul(0.35).add(0.62), where),
      color: mix(on.color, this.ramp(n, ['#c9d8ea', '#f3f6fa']), where),
      roughness: mix(on.roughness, float(0.72), where),
      metal: on.metal ? on.metal.mul(where.oneMinus()) : undefined,
    }
  }

  /** Worn high spots, showing a lighter or different color underneath. */
  wear(on: Look, amount: number, o: { color: string; roughness?: number; metal?: number; seed?: number; freq?: number }): Look {
    const { color, roughness, metal, seed = 61, freq = 7 } = o
    const n = this.noise(freq, { octaves: 4, seed })
    const where = smoothstep(1.02 - amount * 0.6, 1.2 - amount * 0.6, on.height.add(n.mul(0.5)))
    return {
      ...on,
      color: mix(on.color, this.hex(color), where),
      roughness: roughness === undefined ? on.roughness : mix(on.roughness, float(roughness), where),
      metal: metal === undefined ? on.metal : mix(on.metal ?? float(0), float(metal), where),
    }
  }

  /**
   * The move that makes a texture look painted: shift each area's hue a little
   * as well as its brightness, using broad noise and an optional random id.
   */
  vary(color: N, o: { amount?: number; id?: N; freq?: number; seed?: number; warm?: string; cool?: string } = {}): N {
    const { amount = 0.2, id, freq = 3, seed = 41, warm = '#ffd9a0', cool = '#9ab4d8' } = o
    const n = this.noise(freq, { octaves: 2, seed })
    const t = id === undefined ? n : n.mul(0.45).add(id.mul(0.55))
    const tint = mix(this.hex(cool), this.hex(warm), smoothstep(0.2, 0.8, t))
    const lum = dot(tint, vec3(0.2126, 0.7152, 0.0722))
    const value = t
      .sub(0.5)
      .mul(amount * 1.1)
      .add(1)
    return color.mul(mix(vec3(1), tint.div(lum), amount)).mul(value)
  }
}
