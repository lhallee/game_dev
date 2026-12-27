import { length3 } from './shapes.ts'

/**
 * Soft shadows in creases and under overhangs, baked into the vertices. The
 * model is stamped into a coarse grid, and each vertex looks around in a few
 * directions for anything close by.
 */

const DIRECTIONS = 14
const STEPS = [1, 2, 3, 4.4, 6.2, 8.5]
const REACH = 9.5

/** Directions over a half sphere, more of them near the pole, as light falls. X, Y, and Z of each in turn. */
const dirs = Float64Array.from({ length: DIRECTIONS * 3 }, (_, k) => {
  const i = Math.floor(k / 3)
  const r = Math.sqrt((i + 0.5) / DIRECTIONS)
  const a = i * 2.39996
  return k % 3 === 0 ? Math.cos(a) * r : k % 3 === 1 ? Math.sin(a) * r : Math.sqrt(1 - r * r)
})
/** How much something at each step shades. Near things shade more. */
const shades = STEPS.map((t) => 1 - (t / REACH) ** 1.5)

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
    const a = index[t] * 3
    const b = index[t + 1] * 3
    const c = index[t + 2] * 3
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
    for (let k = 0; k < dirs.length; k += 3) {
      const a = dirs[k]
      const b = dirs[k + 1]
      const c = dirs[k + 2]
      const dx = ux * a + vx * b + nx * c
      const dy = uy * a + vy * b + ny * c
      const dz = uz * a + vz * b + nz * c
      for (let m = 0; m < STEPS.length; m++) {
        const t = STEPS[m]
        const y = py + dy * t
        if (y < floor) {
          blocked += shades[m]
          break
        }
        const x = (px + dx * t) | 0
        const yi = y | 0
        const z = (pz + dz * t) | 0
        if (x < 0 || z < 0 || y < 0 || x >= w || yi >= h || z >= d) continue
        if (grid[(yi * d + z) * w + x]) {
          blocked += shades[m]
          break
        }
      }
    }
    return 1 - blocked / DIRECTIONS
  }
  const open = new Float32Array(n)
  // Corners shared by several textures come as copies, close together in the list. Remember where the last ones went.
  const bits = new Uint32Array(pos.buffer, pos.byteOffset, pos.length)
  const recent = new Int32Array(1024).fill(-1)
  for (let i = 0; i < n; i++) {
    const k = i * 3
    const slot = (Math.imul(bits[k], 73856093) ^ Math.imul(bits[k + 1], 19349663) ^ Math.imul(bits[k + 2], 83492791)) >>> 22
    const j = recent[slot] * 3
    if (
      j >= 0 &&
      pos[j] === pos[k] &&
      pos[j + 1] === pos[k + 1] &&
      pos[j + 2] === pos[k + 2] &&
      nor[j] === nor[k] &&
      nor[j + 1] === nor[k + 1] &&
      nor[j + 2] === nor[k + 2]
    ) {
      open[i] = open[recent[slot]]
      continue
    }
    recent[slot] = i
    open[i] = look(pos[k], pos[k + 1], pos[k + 2], nor[k], nor[k + 1], nor[k + 2])
  }
  // The corners of a large face often sit in creases while its middle is open. Average the middles in, or the whole face goes dark.
  const sum = new Float32Array(n)
  const weight = new Float32Array(n)
  const large = (cell * 5) ** 2
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3
    const b = index[t + 1] * 3
    const c = index[t + 2] * 3
    const abx = pos[b] - pos[a]
    const aby = pos[b + 1] - pos[a + 1]
    const abz = pos[b + 2] - pos[a + 2]
    const acx = pos[c] - pos[a]
    const acy = pos[c + 1] - pos[a + 1]
    const acz = pos[c + 2] - pos[a + 2]
    const area = length3(aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx) / 2
    if (area < large) continue
    const v = look(
      (pos[a] + pos[b] + pos[c]) / 3,
      (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3,
      (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3,
      nor[a],
      nor[a + 1],
      nor[a + 2],
    )
    for (let m = t; m < t + 3; m++) {
      sum[index[m]] += v * area
      weight[index[m]] += area
    }
  }
  for (let i = 0; i < n; i++) {
    const v = weight[i] > 0 ? open[i] * 0.35 + (sum[i] / weight[i]) * 0.65 : open[i]
    shade[i * 4] = Math.round(Math.max(0.14, 1 - (1 - v) * o.strength) * 255)
  }
}
