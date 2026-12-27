import { lerp, saturate } from '@gf/core'

/**
 * Light at the scale of mountains. Shadow maps cover a few hundred meters, but
 * a ridge can shade a whole valley, and a gorge sees only a strip of sky. This
 * works out both over a square of land.
 */
export interface LightJob {
  /** `(cells + 1)²` heights, row by row from -Z. */
  heights: Float32Array
  cells: number
  /** Meters per side. */
  size: number
  /** World position of the -X, -Z corner. */
  x: number
  z: number
  /** Unit vector toward the sun or moon. */
  sun: [number, number, number]
  /** A larger, coarser square around this one, for ridges beyond the edge. */
  outer: { heights: Float32Array; cells: number; size: number; x: number; z: number; shadow: Float32Array } | null
  /** Work out the open sky too. It is slow and doesn't depend on the sun. */
  sky: boolean
  /** Where there is water, and the direction the wind blows. Gives how rough the water can get. */
  water: { wet: Uint8Array; wind: [number, number]; outer: Uint8Array | null } | null
}

export interface LightResult {
  /** Height below which each point is in shade. */
  shadow: Float32Array
  /** Meters over which the shade's edge fades, up and down. */
  soft: Float32Array
  /** How much of the sky is open, 0..255. */
  sky: Uint8Array | null
  /** How exposed water is to the wind, 0..255. Waves need room to grow. */
  exposure: Uint8Array | null
}

export function lightLand(job: LightJob): LightResult {
  return { ...sunlight(job), sky: job.sky ? openSky(job) : null, exposure: job.water ? windExposure(job) : null }
}

/**
 * How far the wind has blown over open water before reaching each spot. Swept
 * downwind like the shadows, and spreading sideways a little, as waves do when
 * they bend around a headland.
 */
function windExposure(job: LightJob): Uint8Array {
  const { wet, wind, outer } = job.water as NonNullable<LightJob['water']>
  const { cells, size } = job
  const n = cells + 1
  const s = size / cells
  const fetch = new Float32Array(n * n)
  const out = new Uint8Array(n * n)
  const alongX = Math.abs(wind[0]) >= Math.abs(wind[1])
  const major = (alongX ? wind[0] : wind[1]) || 1
  const side = (alongX ? wind[1] : wind[0]) / Math.abs(major)
  const back = -Math.sign(major)
  const travel = s * Math.hypot(1, side)
  const at = (a: number, b: number) => (alongX ? b * n + a : a * n + b)
  const edge = (a: number, b: number) => {
    if (!outer || !job.outer) return 40_000
    const x = job.x + (alongX ? a : b) * s
    const z = job.z + (alongX ? b : a) * s
    const o = job.outer
    const i = Math.min(o.cells, Math.max(0, Math.round(((x - o.x) / o.size) * o.cells)))
    const j = Math.min(o.cells, Math.max(0, Math.round(((z - o.z) / o.size) * o.cells)))
    return (outer[j * (o.cells + 1) + i] / 255) ** 2 * FULL
  }
  for (let step = 0; step < n; step++) {
    const a = back > 0 ? cells - step : step
    for (let b = 0; b < n; b++) {
      const k = at(a, b)
      if (!wet[k]) continue
      const pa = a + back
      const pb = b - side
      if (pa < 0 || pa > cells || pb < 0 || pb > cells) {
        fetch[k] = edge(a, b)
        continue
      }
      const i = Math.min(cells - 1, Math.floor(pb))
      const mid = lerp(fetch[at(pa, i)], fetch[at(pa, i + 1)], pb - i)
      const left = fetch[at(pa, Math.max(0, i - 1))]
      const right = fetch[at(pa, Math.min(cells, i + 2))]
      fetch[k] = mid * 0.72 + (left + right) * 0.14 + travel
    }
  }
  for (let k = 0; k < n * n; k++) out[k] = 255 * Math.sqrt(saturate(fetch[k] / FULL))
  return out
}
/** Meters of open water for waves to grow to full height. */
const FULL = 24_000

const sampleOuter = (o: NonNullable<LightJob['outer']>, grid: Float32Array, x: number, z: number) => {
  const n = o.cells + 1
  const fx = Math.min(o.cells - 1e-3, Math.max(0, ((x - o.x) / o.size) * o.cells))
  const fz = Math.min(o.cells - 1e-3, Math.max(0, ((z - o.z) / o.size) * o.cells))
  const i = Math.floor(fx)
  const j = Math.floor(fz)
  const k = j * n + i
  return lerp(lerp(grid[k], grid[k + 1], fx - i), lerp(grid[k + n], grid[k + n + 1], fx - i), fz - j)
}

/**
 * Sweep away from the sun, carrying the height of the shadow edge along. Each
 * point needs only its neighbor toward the sun, so the cost doesn't depend on
 * how long the shadows are.
 */
function sunlight(job: LightJob): { shadow: Float32Array; soft: Float32Array } {
  const { heights: h, cells, size, sun: dir, outer } = job
  const n = cells + 1
  const s = size / cells
  const soft = new Float32Array(n * n)
  const shadow = new Float32Array(n * n)
  const reach = new Float32Array(n * n)
  const flat = Math.hypot(dir[0], dir[2])
  if (flat < 1e-4) return { soft: soft.fill(1), shadow: shadow.fill(-1e5) }
  const drop = Math.max(0.002, dir[1] / flat)
  const alongX = Math.abs(dir[0]) >= Math.abs(dir[2])
  const major = alongX ? dir[0] : dir[2]
  const toward = Math.sign(major)
  const side = (alongX ? dir[2] : dir[0]) / Math.abs(major)
  const travel = s * Math.hypot(1, side)
  const at = (a: number, b: number) => (alongX ? b * n + a : a * n + b)
  // How far the sun's own width blurs the edge, plus enough to hide the grid.
  const grain = drop * s * 0.8 + s * 0.02 + 0.5
  for (let step = 0; step < n; step++) {
    const a = toward > 0 ? cells - step : step
    for (let b = 0; b < n; b++) {
      const k = at(a, b)
      const pb = b + side
      const pa = a + toward
      let top: number
      let prevReach = 0
      if (pa < 0 || pa >= n || pb < 0 || pb > cells) {
        if (outer) {
          const wx = job.x + (alongX ? pa : pb) * s
          const wz = job.z + (alongX ? pb : pa) * s
          top = Math.max(
            sampleOuter(outer, outer.heights, wx, wz) - (outer.size / outer.cells) * 0.1,
            sampleOuter(outer, outer.shadow, wx, wz),
          )
          prevReach = 600
        } else top = -1e5
      } else {
        const i = Math.min(cells - 1, Math.floor(pb))
        const f = pb - i
        const k0 = at(pa, i)
        const k1 = at(pa, i + 1)
        const ground = lerp(h[k0], h[k1], f)
        const above = lerp(shadow[k0], shadow[k1], f)
        top = Math.max(ground, above)
        prevReach = ground >= above ? 0 : lerp(reach[k0], reach[k1], f)
      }
      const y = top - travel * drop
      shadow[k] = y
      reach[k] = prevReach + travel
      soft[k] = grain + reach[k] * 0.0055
      // Sunlit slopes shouldn't shade themselves, so start below the surface.
      shadow[k] -= grain * 0.6
    }
  }
  return { shadow, soft }
}

/** Share of the sky not hidden by surrounding land, weighted the way flat ground receives it. */
function openSky(job: LightJob): Uint8Array {
  const { heights: h, cells, size, outer } = job
  const n = cells + 1
  const s = size / cells
  const out = new Uint8Array(n * n)
  const DIRS = 8
  const near = [1, 2, 4, 8, 16, 30]
  const far = outer ? [3, 6, 12, 22].map((r) => (r * outer.size) / outer.cells) : [60 * s]
  const offsets: { dx: number; dz: number; inv: number }[][] = []
  for (let d = 0; d < DIRS; d++) {
    const a = ((d + 0.35) / DIRS) * Math.PI * 2
    offsets.push(near.map((r) => ({ dx: Math.round(Math.cos(a) * r), dz: Math.round(Math.sin(a) * r), inv: 1 / (r * s) })))
  }
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      const y = h[k]
      let open = 0
      for (let d = 0; d < DIRS; d++) {
        let t = 0
        for (const o of offsets[d]) {
          const a = i + o.dx
          const b = j + o.dz
          if (a < 0 || b < 0 || a > cells || b > cells) break
          const rise = (h[b * n + a] - y) * o.inv
          if (rise > t) t = rise
        }
        // Distant ridges change slowly, so a quarter of the points is enough.
        if (outer) {
          const a = ((d + 0.35) / DIRS) * Math.PI * 2
          for (const r of far) {
            const rise = (sampleOuter(outer, outer.heights, job.x + i * s + Math.cos(a) * r, job.z + j * s + Math.sin(a) * r) - y) / r
            if (rise > t) t = rise
          }
        }
        open += 1 / (1 + t * t)
      }
      out[k] = 255 * saturate(open / DIRS)
    }
  return out
}
