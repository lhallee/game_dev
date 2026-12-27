/**
 * Soft shadows in creases and under overhangs, baked into the vertices. The
 * model is stamped into a coarse grid, and each vertex looks around in a few
 * directions for anything close by.
 */

const DIRECTIONS = 14
const STEPS = [1, 2, 3, 4.4, 6.2, 8.5]
const REACH = 9.5

/** Directions over a half sphere, more of them near the pole, as light falls. */
const dirs = Array.from({ length: DIRECTIONS }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / DIRECTIONS)
  const a = i * 2.39996
  return [Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)]
})

export interface AoOptions {
  strength: number
  ground: boolean
}

/** Writes into the first channel of `shade`. */
export function bakeAo(pos: Float32Array, nor: Float32Array, index: ArrayLike<number>, shade: Uint8Array, o: AoOptions) {
  const n = pos.length / 3
  if (!n) return
  const lo = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY]
  const hi = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY]
  for (let i = 0; i < pos.length; i++) {
    const k = i % 3
    if (pos[i] < lo[k]) lo[k] = pos[i]
    if (pos[i] > hi[k]) hi[k] = pos[i]
  }
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
  // Small enough to see gaps between parts, and never more than about 100k cells.
  const cell = Math.max(0.006, span / 64)
  const w = Math.ceil((hi[0] - lo[0]) / cell) + 1
  const h = Math.ceil((hi[1] - lo[1]) / cell) + 1
  const d = Math.ceil((hi[2] - lo[2]) / cell) + 1
  const grid = new Uint8Array(w * h * d)
  const inv = 1 / cell
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3]
    const abx = pos[b] - pos[a]
    const aby = pos[b + 1] - pos[a + 1]
    const abz = pos[b + 2] - pos[a + 2]
    const acx = pos[c] - pos[a]
    const acy = pos[c + 1] - pos[a + 1]
    const acz = pos[c + 2] - pos[a + 2]
    const steps = Math.max(
      1,
      Math.ceil(Math.sqrt(Math.max(abx * abx + aby * aby + abz * abz, acx * acx + acy * acy + acz * acz)) * inv * 1.25),
    )
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= steps - i; j++) {
        const u = i / steps
        const v = j / steps
        const x = ((pos[a] + abx * u + acx * v - lo[0]) * inv) | 0
        const y = ((pos[a + 1] + aby * u + acy * v - lo[1]) * inv) | 0
        const z = ((pos[a + 2] + abz * u + acz * v - lo[2]) * inv) | 0
        grid[(y * d + z) * w + x] = 1
      }
  }
  // Height of the ground in grid cells.
  const floor = o.ground ? -lo[1] * inv : Number.NEGATIVE_INFINITY
  /** How open the sky is at a point, 0..1. */
  const look = (x0: number, y0: number, z0: number, nx: number, ny: number, nz: number): number => {
    // Any two directions square to the normal.
    const s = nz >= 0 ? 1 : -1
    const q = -1 / (s + nz)
    const r = nx * ny * q
    const ux = 1 + s * nx * nx * q
    const uy = s * r
    const uz = -s * nx
    const vx = r
    const vy = s + ny * ny * q
    const vz = -ny
    const px = (x0 - lo[0]) * inv + nx * 1.6
    const py = (y0 - lo[1]) * inv + ny * 1.6
    const pz = (z0 - lo[2]) * inv + nz * 1.6
    let blocked = 0
    for (const [a, b, c] of dirs) {
      const dx = ux * a + vx * b + nx * c
      const dy = uy * a + vy * b + ny * c
      const dz = uz * a + vz * b + nz * c
      for (const t of STEPS) {
        const y = py + dy * t
        if (y < floor) {
          blocked += 1 - (t / REACH) ** 1.5
          break
        }
        const x = (px + dx * t) | 0
        const yi = y | 0
        const z = (pz + dz * t) | 0
        if (x < 0 || z < 0 || y < 0 || x >= w || yi >= h || z >= d) continue
        if (grid[(yi * d + z) * w + x]) {
          blocked += 1 - (t / REACH) ** 1.5
          break
        }
      }
    }
    return 1 - blocked / DIRECTIONS
  }
  const open = new Float32Array(n)
  for (let i = 0; i < n; i++) open[i] = look(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2])
  // The corners of a large face often sit in creases while its middle is open. Average the middles in, or the whole face goes dark.
  const sum = new Float32Array(n)
  const weight = new Float32Array(n)
  const large = (cell * 5) ** 2
  for (let t = 0; t < index.length; t += 3) {
    const [i, j, k] = [index[t], index[t + 1], index[t + 2]]
    const [a, b, c] = [i * 3, j * 3, k * 3]
    const [abx, aby, abz] = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]]
    const [acx, acy, acz] = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]]
    const area = Math.hypot(aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx) / 2
    if (area < large) continue
    const v = look(
      (pos[a] + pos[b] + pos[c]) / 3,
      (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3,
      (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3,
      nor[a],
      nor[a + 1],
      nor[a + 2],
    )
    for (const m of [i, j, k]) {
      sum[m] += v * area
      weight[m] += area
    }
  }
  for (let i = 0; i < n; i++) {
    const v = weight[i] > 0 ? open[i] * 0.35 + (sum[i] / weight[i]) * 0.65 : open[i]
    shade[i * 4] = Math.round(Math.max(0.14, 1 - (1 - v) * o.strength) * 255)
  }
}
