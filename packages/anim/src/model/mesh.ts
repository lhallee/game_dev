import { hypot, smoothstep } from '@gf/core'
import { Vector3 } from 'three'

/** Up to four bones and how much each one moves a vertex. */
export type Skin = readonly (readonly [bone: number, weight: number])[]

/** How a surface behaves, packed into vertex colors so a whole outfit draws in one call. */
export interface Paint {
  /** Linear RGB. */
  color: readonly [number, number, number]
  roughness: number
  metalness: number
  /** Which surface pattern to draw. See `PATTERNS`. */
  pattern: number
  /** Light passing through: 0 for leather, 1 for thin cloth and hair tips. */
  thin: number
  /** Glow, as a multiple of the color. */
  glow: number
}

export const PATTERNS = ['plain', 'weave', 'leather', 'fur', 'knit', 'metal', 'hair', 'skin', 'bone', 'scale'] as const
export type PatternName = (typeof PATTERNS)[number]

/** Shape under construction. Plain arrays, so it can be built, tested, and previewed without a GPU. */
export class MeshBuilder {
  readonly position: number[] = []
  readonly normal: number[] = []
  readonly uv: number[] = []
  readonly tint: number[] = []
  /** roughness, metalness, pattern, thinness */
  readonly surf: number[] = []
  /** Glow and ambient occlusion. In hair, minus how closely it lies on the head takes the place of glow. */
  readonly extra: number[] = []
  readonly skinIndex: number[] = []
  readonly skinWeight: number[] = []
  readonly index: number[] = []

  get count() {
    return this.position.length / 3
  }
  get triangles() {
    return this.index.length / 3
  }

  vertex(p: Vector3, u: number, v: number, paint: Paint, skin: Skin): number {
    const i = this.count
    this.position.push(p.x, p.y, p.z)
    this.normal.push(0, 0, 0)
    this.uv.push(u, v)
    this.tint.push(paint.color[0], paint.color[1], paint.color[2])
    this.surf.push(paint.roughness, paint.metalness, paint.pattern, paint.thin)
    this.extra.push(paint.glow, 1)
    const four = strongest(skin)
    for (let k = 0; k < 4; k++) {
      this.skinIndex.push(four[k]?.[0] ?? 0)
      this.skinWeight.push(four[k]?.[1] ?? 0)
    }
    return i
  }

  triangle(a: number, b: number, c: number) {
    this.index.push(a, b, c)
  }
  /** Corners in counterclockwise order as seen from outside. */
  quad(a: number, b: number, c: number, d: number) {
    this.index.push(a, b, c, a, c, d)
  }

  /**
   * A sheet of `cols` by `rows` quads. `at` returns each vertex. With `flip`,
   * the front faces the other way. Smooth normals are computed for it.
   */
  grid(cols: number, rows: number, at: (u: number, v: number, i: number, j: number) => number, flip = false) {
    const ids: number[] = []
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) ids.push(at(i / cols, j / rows, i, j))
    const w = cols + 1
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const a = ids[j * w + i]
        const b = ids[j * w + i + 1]
        const c = ids[(j + 1) * w + i + 1]
        const d = ids[(j + 1) * w + i]
        if (flip) this.quad(a, d, c, b)
        else this.quad(a, b, c, d)
      }
    return ids
  }

  /**
   * Turn a closed shape right side out. Mirrored limbs and rings that run the
   * other way end up inside out, and a GPU would only draw their insides.
   */
  outward(from: number, firstIndex: number) {
    const { position: p, index } = this
    let cx = 0
    let cy = 0
    let cz = 0
    const n = this.count - from
    for (let i = from; i < this.count; i++) {
      cx += p[i * 3] / n
      cy += p[i * 3 + 1] / n
      cz += p[i * 3 + 2] / n
    }
    let volume = 0
    for (let f = firstIndex; f < index.length; f += 3) {
      const [a, b, c] = [index[f] * 3, index[f + 1] * 3, index[f + 2] * 3]
      const [ax, ay, az] = [p[a] - cx, p[a + 1] - cy, p[a + 2] - cz]
      const [bx, by, bz] = [p[b] - cx, p[b + 1] - cy, p[b + 2] - cz]
      const [dx, dy, dz] = [p[c] - cx, p[c + 1] - cy, p[c + 2] - cz]
      volume += ax * (by * dz - bz * dy) + ay * (bz * dx - bx * dz) + az * (bx * dy - by * dx)
    }
    if (volume >= 0) return
    for (let f = firstIndex; f < index.length; f += 3) {
      const b = index[f + 1]
      index[f + 1] = index[f + 2]
      index[f + 2] = b
    }
  }

  /**
   * Compute smooth normals for vertices added since `from`. Vertices at the
   * same place share a normal, which hides seams, unless the faces meet at
   * more than `crease` degrees.
   */
  smooth(from = 0, firstIndex = 0, crease = 180) {
    const { position: p, normal: n, index } = this
    const faces = (index.length - firstIndex) / 3
    const fn = new Float64Array(faces * 3)
    const near = new Map<string, number[]>()
    const key = (i: number) => `${Math.round(p[i * 3] * 2e4)},${Math.round(p[i * 3 + 1] * 2e4)},${Math.round(p[i * 3 + 2] * 2e4)}`
    for (let f = 0; f < faces; f++) {
      const [a, b, c] = [index[firstIndex + f * 3], index[firstIndex + f * 3 + 1], index[firstIndex + f * 3 + 2]]
      const ux = p[b * 3] - p[a * 3]
      const uy = p[b * 3 + 1] - p[a * 3 + 1]
      const uz = p[b * 3 + 2] - p[a * 3 + 2]
      const vx = p[c * 3] - p[a * 3]
      const vy = p[c * 3 + 1] - p[a * 3 + 1]
      const vz = p[c * 3 + 2] - p[a * 3 + 2]
      fn[f * 3] = uy * vz - uz * vy
      fn[f * 3 + 1] = uz * vx - ux * vz
      fn[f * 3 + 2] = ux * vy - uy * vx
      for (const i of [a, b, c]) {
        const k = key(i)
        const list = near.get(k)
        if (list) list.push(f)
        else near.set(k, [f])
      }
    }
    const limit = Math.cos((crease * Math.PI) / 180)
    const own = new Map<number, number[]>()
    if (crease < 180) {
      for (let f = 0; f < faces; f++)
        for (let k = 0; k < 3; k++) {
          const i = index[firstIndex + f * 3 + k]
          const list = own.get(i)
          if (list) list.push(f)
          else own.set(i, [f])
        }
    }
    for (let i = from; i < this.count; i++) {
      let x = 0
      let y = 0
      let z = 0
      const list = near.get(key(i))
      if (!list) continue
      let rx = 0
      let ry = 0
      let rz = 0
      if (crease < 180) {
        for (const f of own.get(i) ?? []) {
          rx += fn[f * 3]
          ry += fn[f * 3 + 1]
          rz += fn[f * 3 + 2]
        }
        const l = hypot(rx, ry, rz) || 1
        rx /= l
        ry /= l
        rz /= l
      }
      for (const f of list) {
        const [a, b, c] = [fn[f * 3], fn[f * 3 + 1], fn[f * 3 + 2]]
        if (crease < 180) {
          const l = hypot(a, b, c) || 1
          if ((a * rx + b * ry + c * rz) / l < limit) continue
        }
        x += a
        y += b
        z += c
      }
      const l = hypot(x, y, z) || 1
      n[i * 3] = x / l
      n[i * 3 + 1] = y / l
      n[i * 3 + 2] = z / l
    }
  }

  /**
   * Blend the normals of separate parts where they run into each other, so a
   * shoulder reads as one surface. `parts` are vertex ranges.
   */
  weld(parts: [from: number, to: number][], radius: number) {
    const { position: p, normal: n } = this
    const cells = new Map<string, number[]>()
    const key = (x: number, y: number, z: number) => `${Math.floor(x / radius)},${Math.floor(y / radius)},${Math.floor(z / radius)}`
    const partOf = new Map<number, number>()
    parts.forEach(([from, to], part) => {
      for (let i = from; i < to; i++) {
        const k = key(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])
        const list = cells.get(k)
        if (list) list.push(i)
        else cells.set(k, [i])
        partOf.set(i, part)
      }
    })
    const next = new Map<number, [number, number, number]>()
    for (const [i, part] of partOf) {
      const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]
      const sum = new Map<number, [number, number, number, number]>()
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (let c = -1; c <= 1; c++)
            for (const j of cells.get(key(x + a * radius, y + b * radius, z + c * radius)) ?? []) {
              const d = hypot(p[j * 3] - x, p[j * 3 + 1] - y, p[j * 3 + 2] - z)
              if (d >= radius) continue
              const q = partOf.get(j) as number
              // Only surfaces that face the same way belong together: not the far side of a leg inside the hips.
              const facing =
                q === part ? 1 : smoothstep(0.1, 0.7, n[i * 3] * n[j * 3] + n[i * 3 + 1] * n[j * 3 + 1] + n[i * 3 + 2] * n[j * 3 + 2])
              if (facing <= 0) continue
              const w = (1 - d / radius) ** 2 * facing
              const s = sum.get(q) ?? [0, 0, 0, 0]
              s[0] += n[j * 3] * w
              s[1] += n[j * 3 + 1] * w
              s[2] += n[j * 3 + 2] * w
              s[3] += w
              sum.set(q, s)
            }
      if (sum.size < 2) continue
      const own = sum.get(part) as [number, number, number, number]
      let [nx, ny, nz] = [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]]
      for (const [q, s] of sum) {
        if (q === part) continue
        // Meets halfway where both parts are equally present.
        const k = Math.min(1, s[3] / Math.max(1e-6, own[3]))
        const l = hypot(s[0], s[1], s[2]) || 1
        nx += (s[0] / l) * k
        ny += (s[1] / l) * k
        nz += (s[2] / l) * k
      }
      const l = hypot(nx, ny, nz) || 1
      next.set(i, [nx / l, ny / l, nz / l])
    }
    for (const [i, v] of next) for (let c = 0; c < 3; c++) n[i * 3 + c] = v[c]
  }

  /** Append another mesh. */
  add(o: MeshBuilder) {
    const base = this.count
    const push = (to: number[], from: number[]) => {
      for (const x of from) to.push(x)
    }
    push(this.position, o.position)
    push(this.normal, o.normal)
    push(this.uv, o.uv)
    push(this.tint, o.tint)
    push(this.surf, o.surf)
    push(this.extra, o.extra)
    push(this.skinIndex, o.skinIndex)
    push(this.skinWeight, o.skinWeight)
    for (const i of o.index) this.index.push(i + base)
  }

  bounds() {
    const lo = new Vector3(Infinity, Infinity, Infinity)
    const hi = new Vector3(-Infinity, -Infinity, -Infinity)
    for (let i = 0; i < this.position.length; i += 3) {
      lo.x = Math.min(lo.x, this.position[i])
      lo.y = Math.min(lo.y, this.position[i + 1])
      lo.z = Math.min(lo.z, this.position[i + 2])
      hi.x = Math.max(hi.x, this.position[i])
      hi.y = Math.max(hi.y, this.position[i + 1])
      hi.z = Math.max(hi.z, this.position[i + 2])
    }
    return { min: lo, max: hi }
  }
}

/** Merge duplicate bones, keep the four strongest, and make them sum to 1. */
export function strongest(skin: Skin): [number, number][] {
  const sum = new Map<number, number>()
  for (const [b, w] of skin) if (w > 0) sum.set(b, (sum.get(b) ?? 0) + w)
  const list = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4)
  const total = list.reduce((t, [, w]) => t + w, 0)
  if (total <= 0) throw new Error('A vertex needs at least one bone with a positive weight')
  return list.map(([b, w]) => [b, w / total])
}

/** Blend two skins. */
export function mixSkin(a: Skin, b: Skin, t: number): Skin {
  if (t <= 0) return a
  if (t >= 1) return b
  return [...a.map(([k, w]) => [k, w * (1 - t)] as const), ...b.map(([k, w]) => [k, w * t] as const)]
}

/** Parse a CSS hex color to linear RGB. */
export function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h
  const n = Number.parseInt(full, 16)
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return [lin(((n >> 16) & 255) / 255), lin(((n >> 8) & 255) / 255), lin((n & 255) / 255)]
}
export const mixRgb = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]
export const scaleRgb = (a: readonly number[], k: number): [number, number, number] => [a[0] * k, a[1] * k, a[2] * k]

export const paint = (
  color: string | readonly [number, number, number],
  o: Partial<Omit<Paint, 'color' | 'pattern'>> & { pattern?: PatternName } = {},
): Paint => ({
  color: typeof color === 'string' ? rgb(color) : color,
  roughness: o.roughness ?? 0.8,
  metalness: o.metalness ?? 0,
  pattern: PATTERNS.indexOf(o.pattern ?? 'plain'),
  thin: o.thin ?? 0,
  glow: o.glow ?? 0,
})
