import { hypot } from '@gf/core'
import { type MeshBuilder, PATTERNS } from './mesh.ts'

const HAIR = PATTERNS.indexOf('hair')
const SOLID = 1
const LOOSE = 2

/**
 * Darken creases and covered places, such as under hair, collars, and folds.
 * Works on a coarse grid of what's solid, then smooths over neighbors, so it
 * takes a few milliseconds and never looks speckled.
 *
 * Bones from `loose` on carry cloth that swings. It only shades a little,
 * because this is baked: whatever a cloak covers now would stay dark, with the
 * marks of its folds, when it blows open.
 */
export function bakeOcclusion(meshes: MeshBuilder[], cell = 0.022, strength = 1, loose = Number.POSITIVE_INFINITY) {
  const swings = (m: MeshBuilder, i: number) => {
    if (m.surf[i * 4 + 2] === HAIR) return false
    let w = 0
    for (let k = i * 4; k < i * 4 + 4; k++) if (m.skinIndex[k] >= loose) w += m.skinWeight[k]
    return w > 0.5
  }
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (const m of meshes) {
    const { min, max } = m.bounds()
    x0 = Math.min(x0, min.x)
    y0 = Math.min(y0, min.y)
    z0 = Math.min(z0, min.z)
    x1 = Math.max(x1, max.x)
    y1 = Math.max(y1, max.y)
    z1 = Math.max(z1, max.z)
  }
  if (!Number.isFinite(x0)) return
  const pad = cell * 6
  x0 -= pad
  y0 -= pad
  z0 -= pad
  const nx = Math.ceil((x1 + pad - x0) / cell) + 1
  const ny = Math.ceil((y1 + pad - y0) / cell) + 1
  const nz = Math.ceil((z1 + pad - z0) / cell) + 1
  const solid = new Uint8Array(nx * ny * nz)
  const at = (x: number, y: number, z: number) =>
    Math.floor((x - x0) / cell) + nx * (Math.floor((y - y0) / cell) + ny * Math.floor((z - z0) / cell))
  for (const m of meshes) {
    const p = m.position
    for (let t = 0; t < m.index.length; t += 3) {
      const [a, b, c] = [m.index[t] * 3, m.index[t + 1] * 3, m.index[t + 2] * 3]
      const kind = swings(m, m.index[t]) ? LOOSE : SOLID
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [0.5, 0],
        [0, 0.5],
        [0.5, 0.5],
        [0.33, 0.33],
      ]) {
        const w = 1 - u - v
        solid[at(p[a] * w + p[b] * u + p[c] * v, p[a + 1] * w + p[b + 1] * u + p[c + 1] * v, p[a + 2] * w + p[b + 2] * u + p[c + 2] * v)] |=
          kind
      }
    }
  }
  const steps = [1.6, 2.6, 3.9, 5.4]
  for (const m of meshes) {
    const { position: p, normal: n } = m
    const ao = new Float32Array(m.count)
    for (let i = 0; i < m.count; i++) {
      const [nx1, ny1, nz1] = [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]]
      // Two directions across the surface, to fan out around the normal.
      const ax = Math.abs(ny1) < 0.9 ? 0 : 1
      const ay = 1 - ax
      let tx = ay * nz1
      let ty = -ax * nz1
      let tz = ax * ny1 - ay * nx1
      const tl = hypot(tx, ty, tz) || 1
      tx /= tl
      ty /= tl
      tz /= tl
      const bx = ny1 * tz - nz1 * ty
      const by = nz1 * tx - nx1 * tz
      const bz = nx1 * ty - ny1 * tx
      let hit = 0
      const free = swings(m, i)
      for (let r = 0; r < 7; r++) {
        const q = (r / 6) * Math.PI * 2
        const s = r === 6 ? 0 : 0.78
        const c = r === 6 ? 1 : 0.62
        const dx = nx1 * c + (tx * Math.cos(q) + bx * Math.sin(q)) * s
        const dy = ny1 * c + (ty * Math.cos(q) + by * Math.sin(q)) * s
        const dz = nz1 * c + (tz * Math.cos(q) + bz * Math.sin(q)) * s
        for (let k = 0; k < steps.length; k++) {
          const d = steps[k] * cell
          const what =
            solid[
              at(p[i * 3] + nx1 * cell * 0.5 + dx * d, p[i * 3 + 1] + ny1 * cell * 0.5 + dy * d, p[i * 3 + 2] + nz1 * cell * 0.5 + dz * d)
            ]
          if (what) {
            hit += (1 - k * 0.2) * (what === LOOSE && !free ? 0.3 : 1)
            break
          }
        }
      }
      ao[i] = 1 - Math.min(0.85, (hit / 7) * 0.95 * strength)
    }
    // Average with neighbors a few times.
    const sum = new Float32Array(m.count)
    const count = new Float32Array(m.count)
    for (let pass = 0; pass < 3; pass++) {
      sum.fill(0)
      count.fill(0)
      for (let t = 0; t < m.index.length; t += 3) {
        const [a, b, c] = [m.index[t], m.index[t + 1], m.index[t + 2]]
        const s = ao[a] + ao[b] + ao[c]
        for (const i of [a, b, c]) {
          sum[i] += s
          count[i] += 3
        }
      }
      for (let i = 0; i < m.count; i++) if (count[i]) ao[i] = sum[i] / count[i]
    }
    // Hair keeps more of its color, or gaps between locks turn into holes.
    for (let i = 0; i < m.count; i++) m.extra[i * 2 + 1] *= m.surf[i * 4 + 2] === HAIR ? 0.45 + 0.55 * ao[i] : ao[i]
  }
}
