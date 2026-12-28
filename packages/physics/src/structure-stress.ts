/** How stiff joints are, in pascals. Lower values make damaged buildings lean further before they give. */
import { hypot } from '@gf/core'

const STIFFNESS = 6e7

/**
 * Finds how gravity flows through a structure to the ground.
 *
 * Every piece is rigid and every bond is a stiff spring that resists moving
 * and turning. Solving for the resting position gives the force and the
 * bending in every bond. That is what makes a tower lean toward its missing
 * side and a long beam snap at its middle support instead of at random.
 *
 * It uses conjugate gradients and keeps its answer between calls, so the work
 * can be spread over many frames and small changes settle quickly.
 */
export class StressSolver {
  /** Where each piece rests relative to where it was built: three meters, then three radians. */
  u: Float64Array
  nodes = 0
  bonds = 0
  /** The answer is accurate enough to act on. */
  settled = true
  /** Iterations since the last change. */
  iterations = 0
  /** Whether the last joint passed to `strain` is failing because it is pressed together too hard. */
  crushing = false

  private f: Float64Array
  private r: Float64Array
  private p: Float64Array
  private z: Float64Array
  private kp: Float64Array
  private inv: Float64Array
  private load: Float64Array
  /** Pieces that move: standing and not fixed to the ground. */
  private free: Uint8Array
  private center: Float64Array
  private ends: Int32Array
  private arm: Float64Array
  private normal: Float64Array
  private area: Float64Array
  private k: Float64Array
  private stale = new Set<number>()
  private readonly coarse = new Coarse()
  /** Changes since the coarse model was built. */
  private drift = Infinity
  private touching: number[][] = []
  private rz = 0
  private goal = 0
  private restart = true

  constructor(nodes: number, bonds: number) {
    const n = Math.max(8, nodes)
    const m = Math.max(8, bonds)
    this.u = new Float64Array(n * 6)
    this.f = new Float64Array(n * 6)
    this.r = new Float64Array(n * 6)
    this.p = new Float64Array(n * 6)
    this.z = new Float64Array(n * 6)
    this.kp = new Float64Array(n * 6)
    this.inv = new Float64Array(n * 36)
    this.load = new Float64Array(n)
    this.free = new Uint8Array(n)
    this.center = new Float64Array(n * 3)
    this.ends = new Int32Array(m * 2)
    this.arm = new Float64Array(m * 6)
    this.normal = new Float64Array(m * 3)
    this.area = new Float64Array(m)
    this.k = new Float64Array(m)
  }

  /** `weight` is in newtons. */
  addNode(x: number, y: number, z: number, weight: number, fixed: boolean): number {
    const i = this.nodes++
    if (i * 6 >= this.u.length) this.growNodes()
    this.center.set([x, y, z], i * 3)
    this.load[i] = weight
    this.free[i] = fixed ? 0 : 1
    this.f[i * 6 + 1] = -weight
    this.touching[i] = []
    this.coarse.extend(this.nodes)
    this.coarse.forget(i)
    this.stale.add(i)
    this.change()
    return i
  }

  addBond(a: number, b: number, area: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, stiff: number): number {
    const j = this.bonds++
    if (j >= this.k.length) this.growBonds()
    const c = this.center
    this.ends[j * 2] = a
    this.ends[j * 2 + 1] = b
    this.arm.set([x - c[a * 3], y - c[a * 3 + 1], z - c[a * 3 + 2], x - c[b * 3], y - c[b * 3 + 1], z - c[b * 3 + 2]], j * 6)
    this.normal.set([nx, ny, nz], j * 3)
    this.area[j] = area
    const span = hypot(c[a * 3] - c[b * 3], c[a * 3 + 1] - c[b * 3 + 1], c[a * 3 + 2] - c[b * 3 + 2])
    this.k[j] = (STIFFNESS * stiff * area) / Math.max(0.25, span)
    this.touching[a].push(j)
    this.touching[b].push(j)
    this.drift++
    this.stale.add(a).add(b)
    this.change()
    return j
  }

  removeBond(j: number) {
    if (this.k[j] === 0) return
    this.k[j] = 0
    this.drift++
    this.stale.add(this.ends[j * 2]).add(this.ends[j * 2 + 1])
    this.change()
  }

  /** Take a piece out. Its bonds must be removed too. */
  removeNode(i: number) {
    if (!this.free[i] && this.load[i] === 0) return
    this.free[i] = 0
    this.load[i] = 0
    this.f.fill(0, i * 6, i * 6 + 6)
    this.u.fill(0, i * 6, i * 6 + 6)
    this.stale.add(i)
    this.change()
  }

  /** Add weight to a piece, for rubble or a giant standing on a roof. */
  setLoad(i: number, weight: number) {
    this.load[i] = weight
    this.f[i * 6 + 1] = -weight
    this.change()
  }

  private change() {
    this.settled = false
    this.restart = true
    this.iterations = 0
  }

  /** Improve the answer. Returns true once it is accurate enough to act on. */
  solve(iterations: number, tolerance = 0.03): boolean {
    if (this.settled) return true
    const n = this.nodes * 6
    const { u, r, p, z, kp, f, free } = this
    if (this.restart) {
      this.restart = false
      this.precondition()
      // The coarse model only guides the search, so one that is slightly out of date still works.
      if (this.nodes >= 40 && this.drift > 4 + this.bonds * 0.02) {
        this.drift = 0
        this.coarse.build(this.nodes, this.bonds, this.free, this.center, this.ends, this.touching, this.k, this.area, this.arm)
      }
      this.multiply(u, kp)
      let ff = 0
      for (let i = 0; i < n; i++) {
        const on = free[(i / 6) | 0]
        r[i] = on ? f[i] - kp[i] : 0
        if (on) ff += f[i] * f[i]
      }
      this.goal = ff * tolerance * tolerance
      this.apply(r, z)
      this.rz = 0
      for (let i = 0; i < n; i++) {
        p[i] = z[i]
        this.rz += r[i] * z[i]
      }
    }
    for (let it = 0; it < iterations; it++) {
      let rr = 0
      for (let i = 0; i < n; i++) rr += r[i] * r[i]
      if (rr <= this.goal || !(this.rz > 0)) {
        this.settled = true
        return true
      }
      this.iterations++
      this.multiply(p, kp)
      let pk = 0
      for (let i = 0; i < n; i++) pk += p[i] * kp[i]
      if (!(pk > 0)) {
        this.settled = true
        return true
      }
      const step = this.rz / pk
      for (let i = 0; i < n; i++) {
        u[i] += step * p[i]
        r[i] -= step * kp[i]
      }
      this.apply(r, z)
      let next = 0
      for (let i = 0; i < n; i++) next += r[i] * z[i]
      const turn = next / this.rz
      this.rz = next
      for (let i = 0; i < n; i++) p[i] = z[i] + turn * p[i]
    }
    // Something that never settles is hanging by a thread. Better to act on a rough answer than to wait forever.
    if (this.iterations > 600) this.settled = true
    return this.settled
  }

  /**
   * How hard one bond is working: 1 is as much as the material can take.
   * The three limits are stresses in pascals.
   */
  strain(j: number, tension: number, shear: number, compression: number): number {
    const k = this.k[j]
    if (k === 0) return 0
    const { u, ends, arm, normal } = this
    const a = ends[j * 2] * 6
    const b = ends[j * 2 + 1] * 6
    const g = j * 6
    const dx = u[b] - u[a] + (u[b + 4] * arm[g + 5] - u[b + 5] * arm[g + 4]) - (u[a + 4] * arm[g + 2] - u[a + 5] * arm[g + 1])
    const dy = u[b + 1] - u[a + 1] + (u[b + 5] * arm[g + 3] - u[b + 3] * arm[g + 5]) - (u[a + 5] * arm[g] - u[a + 3] * arm[g + 2])
    const dz = u[b + 2] - u[a + 2] + (u[b + 3] * arm[g + 4] - u[b + 4] * arm[g + 3]) - (u[a + 3] * arm[g + 1] - u[a + 4] * arm[g])
    const nx = normal[j * 3]
    const ny = normal[j * 3 + 1]
    const nz = normal[j * 3 + 2]
    const A = this.area[j]
    const along = dx * nx + dy * ny + dz * nz
    const pull = (k * along) / A
    const slide = (k * hypot(dx - along * nx, dy - along * ny, dz - along * nz)) / A
    // Bending pulls one edge of the joint apart and presses the other together.
    const spread = (k * hypot(u[b + 3] - u[a + 3], u[b + 4] - u[a + 4], u[b + 5] - u[a + 5])) / Math.sqrt(A)
    const press = Math.max(0, -pull)
    const parted = (pull + spread) / tension
    const slid = slide / (shear + 0.6 * press)
    const crushed = (press + spread) / compression
    this.crushing = crushed > parted && crushed > slid
    return Math.max(parted, slid, crushed)
  }

  /** out = K · v */
  private multiply(v: Float64Array, out: Float64Array) {
    const { ends, arm, k, area, free } = this
    const n = this.nodes
    out.fill(0, 0, n * 6)
    for (let j = 0, m = this.bonds; j < m; j++) {
      const kj = k[j]
      if (kj === 0) continue
      const a = ends[j * 2] * 6
      const b = ends[j * 2 + 1] * 6
      const g = j * 6
      const ax = arm[g]
      const ay = arm[g + 1]
      const az = arm[g + 2]
      const bx = arm[g + 3]
      const by = arm[g + 4]
      const bz = arm[g + 5]
      const vax = v[a + 3]
      const vay = v[a + 4]
      const vaz = v[a + 5]
      const vbx = v[b + 3]
      const vby = v[b + 4]
      const vbz = v[b + 5]
      const fx = kj * (v[b] - v[a] + (vby * bz - vbz * by) - (vay * az - vaz * ay))
      const fy = kj * (v[b + 1] - v[a + 1] + (vbz * bx - vbx * bz) - (vaz * ax - vax * az))
      const fz = kj * (v[b + 2] - v[a + 2] + (vbx * by - vby * bx) - (vax * ay - vay * ax))
      const kr = (kj * area[j]) / 6
      const tx = kr * (vbx - vax)
      const ty = kr * (vby - vay)
      const tz = kr * (vbz - vaz)
      out[a] -= fx
      out[a + 1] -= fy
      out[a + 2] -= fz
      out[a + 3] -= ay * fz - az * fy + tx
      out[a + 4] -= az * fx - ax * fz + ty
      out[a + 5] -= ax * fy - ay * fx + tz
      out[b] += fx
      out[b + 1] += fy
      out[b + 2] += fz
      out[b + 3] += by * fz - bz * fy + tx
      out[b + 4] += bz * fx - bx * fz + ty
      out[b + 5] += bx * fy - by * fx + tz
    }
    for (let i = 0; i < n; i++) if (!free[i]) out.fill(0, i * 6, i * 6 + 6)
  }

  /** out = (each piece's own stiffness)⁻¹ · v */
  private apply(v: Float64Array, out: Float64Array) {
    const { inv, free } = this
    for (let i = 0, n = this.nodes; i < n; i++) {
      const o = i * 6
      if (!free[i]) {
        out.fill(0, o, o + 6)
        continue
      }
      const m = i * 36
      const a = v[o]
      const b = v[o + 1]
      const c = v[o + 2]
      const d = v[o + 3]
      const e = v[o + 4]
      const f = v[o + 5]
      for (let row = 0; row < 6; row++) {
        const q = m + row * 6
        out[o + row] = inv[q] * a + inv[q + 1] * b + inv[q + 2] * c + inv[q + 3] * d + inv[q + 4] * e + inv[q + 5] * f
      }
    }
    if (this.coarse.size) this.coarse.apply(v, out, free, this.nodes)
  }

  private precondition() {
    const { k, ends, arm, area, inv } = this
    for (const i of this.stale) {
      block.fill(0)
      let any = false
      for (const j of this.touching[i]) {
        const kj = k[j]
        if (kj === 0) continue
        any = true
        const g = j * 6 + (ends[j * 2] === i ? 0 : 3)
        const x = arm[g]
        const y = arm[g + 1]
        const z = arm[g + 2]
        const kr = (kj * area[j]) / 6
        block[0] += kj
        block[7] += kj
        block[14] += kj
        // Force from turning, and torque from moving.
        block[4] += kj * z
        block[5] -= kj * y
        block[9] -= kj * z
        block[11] += kj * x
        block[15] += kj * y
        block[16] -= kj * x
        block[21] += kj * (y * y + z * z) + kr
        block[28] += kj * (x * x + z * z) + kr
        block[35] += kj * (x * x + y * y) + kr
        block[22] -= kj * x * y
        block[23] -= kj * x * z
        block[29] -= kj * y * z
      }
      for (let r = 1; r < 6; r++) for (let c = 0; c < r; c++) block[r * 6 + c] = block[c * 6 + r]
      if (any) invert6(block, inv, i * 36)
      else inv.fill(0, i * 36, i * 36 + 36)
    }
    this.stale.clear()
  }

  private growNodes() {
    const grow = (a: Float64Array) => {
      const b = new Float64Array(a.length * 2)
      b.set(a)
      return b
    }
    this.u = grow(this.u)
    this.f = grow(this.f)
    this.r = grow(this.r)
    this.p = grow(this.p)
    this.z = grow(this.z)
    this.kp = grow(this.kp)
    this.inv = grow(this.inv)
    this.load = grow(this.load)
    this.center = grow(this.center)
    const free = new Uint8Array(this.free.length * 2)
    free.set(this.free)
    this.free = free
  }

  private growBonds() {
    const grow = (a: Float64Array) => {
      const b = new Float64Array(a.length * 2)
      b.set(a)
      return b
    }
    this.arm = grow(this.arm)
    this.normal = grow(this.normal)
    this.area = grow(this.area)
    this.k = grow(this.k)
    const ends = new Int32Array(this.ends.length * 2)
    ends.set(this.ends)
    this.ends = ends
  }

  /** A copy that can be damaged without changing this one. */
  clone(): StressSolver {
    const s = new StressSolver(this.nodes, this.bonds)
    const n = this.nodes
    s.nodes = n
    s.bonds = this.bonds
    s.settled = this.settled
    s.u.set(this.u.subarray(0, n * 6))
    s.f.set(this.f.subarray(0, n * 6))
    s.inv.set(this.inv.subarray(0, n * 36))
    s.load.set(this.load.subarray(0, n))
    s.free.set(this.free.subarray(0, n))
    s.center.set(this.center.subarray(0, n * 3))
    s.ends.set(this.ends.subarray(0, this.bonds * 2))
    s.arm.set(this.arm.subarray(0, this.bonds * 6))
    s.normal.set(this.normal.subarray(0, this.bonds * 3))
    s.area.set(this.area.subarray(0, this.bonds))
    s.k.set(this.k.subarray(0, this.bonds))
    s.touching = this.touching.map((t) => t.slice())
    for (const i of this.stale) s.stale.add(i)
    return s
  }
}

/** Regions in the coarse model. More make each step better and dearer. */
const REGIONS = 26

/**
 * The same structure as about two dozen rigid lumps. Solving that exactly
 * moves whole walls into place at once, which the fine solver would need
 * hundreds of steps to do, one piece passing its load to the next.
 */
class Coarse {
  size = 0
  private lump = new Int32Array(0)
  private offset = new Float64Array(0)
  private m = new Float64Array(0)
  private v = new Float64Array(0)

  build(
    n: number,
    bonds: number,
    free: Uint8Array,
    center: Float64Array,
    ends: Int32Array,
    touching: number[][],
    k: Float64Array,
    area: Float64Array,
    arm: Float64Array,
  ) {
    if (this.lump.length < n) {
      this.lump = new Int32Array(n * 2)
      this.offset = new Float64Array(n * 6)
    }
    const { lump, offset } = this
    lump.fill(-1, 0, n)
    let standing = 0
    for (let i = 0; i < n; i++) standing += free[i]
    const goal = Math.max(4, Math.ceil(standing / REGIONS))
    const sums: number[][] = []
    const queue: number[] = []
    const next: number[] = []
    // Grow each lump outward from the edge of the last one, so lumps stay compact.
    for (let start = 0; start < n; start++) {
      if (!free[start] || lump[start] >= 0) continue
      next.push(start)
      while (next.length) {
        const seed = next.shift() as number
        if (lump[seed] >= 0) continue
        const id = sums.length
        const sum = [0, 0, 0, 0]
        sums.push(sum)
        queue.length = 0
        queue.push(seed)
        lump[seed] = id
        for (let q = 0; q < queue.length; q++) {
          const i = queue[q]
          sum[0] += center[i * 3]
          sum[1] += center[i * 3 + 1]
          sum[2] += center[i * 3 + 2]
          sum[3]++
          for (const j of touching[i]) {
            if (k[j] === 0) continue
            const o = ends[j * 2] === i ? ends[j * 2 + 1] : ends[j * 2]
            if (!free[o] || lump[o] >= 0) continue
            if (queue.length < goal) {
              lump[o] = id
              queue.push(o)
            } else next.push(o)
          }
        }
        // Too small to be worth its own row: join a neighbor.
        if (queue.length < goal * 0.3 && id > 0) {
          let into = -1
          for (const i of queue)
            for (const j of touching[i]) {
              const o = ends[j * 2] === i ? ends[j * 2 + 1] : ends[j * 2]
              if (k[j] !== 0 && free[o] && lump[o] >= 0 && lump[o] !== id) into = lump[o]
            }
          if (into >= 0) {
            for (const i of queue) lump[i] = into
            for (let c = 0; c < 4; c++) sums[into][c] += sum[c]
            sums.pop()
          }
        }
      }
    }
    const size = sums.length * 6
    this.size = size
    if (this.m.length < size * size) {
      this.m = new Float64Array(size * size)
      this.v = new Float64Array(size)
    }
    const { m } = this
    m.fill(0, 0, size * size)
    for (let i = 0; i < n; i++) {
      if (lump[i] < 0) continue
      const s = sums[lump[i]]
      offset[i * 3] = center[i * 3] - s[0] / s[3]
      offset[i * 3 + 1] = center[i * 3 + 1] - s[1] / s[3]
      offset[i * 3 + 2] = center[i * 3 + 2] - s[2] / s[3]
    }
    const add = (
      A: number,
      B: number,
      k: number,
      kr: number,
      x: number,
      y: number,
      z: number,
      p: number,
      q: number,
      r: number,
      sign: number,
    ) => {
      if (B > A) return
      const o = A * 6 * size + B * 6
      const s = size
      const g = k * sign
      m[o] += g
      m[o + s + 1] += g
      m[o + s * 2 + 2] += g
      m[o + 4] += g * r
      m[o + 5] -= g * q
      m[o + s + 3] -= g * r
      m[o + s + 5] += g * p
      m[o + s * 2 + 3] += g * q
      m[o + s * 2 + 4] -= g * p
      const t = o + s * 3
      m[t + 1] -= g * z
      m[t + 2] += g * y
      m[t + s] += g * z
      m[t + s + 2] -= g * x
      m[t + s * 2] -= g * y
      m[t + s * 2 + 1] += g * x
      const h = kr * sign
      m[t + 3] += g * (y * q + z * r) + h
      m[t + 4] -= g * y * p
      m[t + 5] -= g * z * p
      m[t + s + 3] -= g * x * q
      m[t + s + 4] += g * (x * p + z * r) + h
      m[t + s + 5] -= g * z * q
      m[t + s * 2 + 3] -= g * x * r
      m[t + s * 2 + 4] -= g * y * r
      m[t + s * 2 + 5] += g * (x * p + y * q) + h
    }
    for (let j = 0; j < bonds; j++) {
      const kj = k[j]
      if (kj === 0) continue
      const a = ends[j * 2]
      const b = ends[j * 2 + 1]
      const A = lump[a]
      const B = lump[b]
      if (A === B) continue
      const kr = (kj * area[j]) / 6
      const g = j * 6
      const ax = arm[g] + offset[a * 3]
      const ay = arm[g + 1] + offset[a * 3 + 1]
      const az = arm[g + 2] + offset[a * 3 + 2]
      const bx = arm[g + 3] + offset[b * 3]
      const by = arm[g + 4] + offset[b * 3 + 1]
      const bz = arm[g + 5] + offset[b * 3 + 2]
      if (A >= 0) add(A, A, kj, kr, ax, ay, az, ax, ay, az, 1)
      if (B >= 0) add(B, B, kj, kr, bx, by, bz, bx, by, bz, 1)
      if (A >= 0 && B >= 0) {
        add(A, B, kj, kr, ax, ay, az, bx, by, bz, -1)
        add(B, A, kj, kr, bx, by, bz, ax, ay, az, -1)
      }
    }
    // Cholesky, lower triangle in place. The small extra keeps lumps with nothing under them from dividing by zero.
    let scale = 0
    for (let i = 0; i < size; i++) scale = Math.max(scale, m[i * size + i])
    for (let i = 0; i < size; i++) {
      const row = i * size
      for (let j = 0; j <= i; j++) {
        const col = j * size
        let s = m[row + j]
        for (let c = 0; c < j; c++) s -= m[row + c] * m[col + c]
        m[row + j] = i === j ? Math.sqrt(Math.max(s, scale * 1e-7)) : s / m[col + j]
      }
    }
  }

  /** out += P (Pᵀ K P)⁻¹ Pᵀ v */
  apply(v: Float64Array, out: Float64Array, free: Uint8Array, n: number) {
    const { m, v: x, lump, offset, size } = this
    x.fill(0, 0, size)
    for (let i = 0; i < n; i++) {
      if (!free[i] || lump[i] < 0) continue
      const o = i * 6
      const L = lump[i] * 6
      const [fx, fy, fz] = [v[o], v[o + 1], v[o + 2]]
      const px = offset[i * 3]
      const py = offset[i * 3 + 1]
      const pz = offset[i * 3 + 2]
      x[L] += fx
      x[L + 1] += fy
      x[L + 2] += fz
      x[L + 3] += py * fz - pz * fy + v[o + 3]
      x[L + 4] += pz * fx - px * fz + v[o + 4]
      x[L + 5] += px * fy - py * fx + v[o + 5]
    }
    for (let i = 0; i < size; i++) {
      const row = i * size
      let s = x[i]
      for (let c = 0; c < i; c++) s -= m[row + c] * x[c]
      x[i] = s / m[row + i]
    }
    for (let i = size - 1; i >= 0; i--) {
      const t = (x[i] /= m[i * size + i])
      const row = i * size
      for (let c = 0; c < i; c++) x[c] -= m[row + c] * t
    }
    for (let i = 0; i < n; i++) {
      if (!free[i] || lump[i] < 0) continue
      const o = i * 6
      const L = lump[i] * 6
      const px = offset[i * 3]
      const py = offset[i * 3 + 1]
      const pz = offset[i * 3 + 2]
      out[o] += x[L] + x[L + 4] * pz - x[L + 5] * py
      out[o + 1] += x[L + 1] + x[L + 5] * px - x[L + 3] * pz
      out[o + 2] += x[L + 2] + x[L + 3] * py - x[L + 4] * px
      out[o + 3] += x[L + 3]
      out[o + 4] += x[L + 4]
      out[o + 5] += x[L + 5]
    }
  }

  /** Nodes added since the model was built have no lump yet. */
  extend(n: number) {
    if (this.lump.length >= n) return
    const lump = new Int32Array(n * 2).fill(-1)
    lump.set(this.lump)
    this.lump = lump
    const offset = new Float64Array(n * 6)
    offset.set(this.offset)
    this.offset = offset
  }
  forget(i: number) {
    if (i < this.lump.length) this.lump[i] = -1
  }
}

const block = new Float64Array(36)
const work = new Float64Array(72)

/** Gauss–Jordan elimination with pivoting. Six by six is too small for anything cleverer to pay off. */
function invert6(m: Float64Array, out: Float64Array, at: number) {
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 6; c++) {
      work[r * 12 + c] = m[r * 6 + c]
      work[r * 12 + c + 6] = r === c ? 1 : 0
    }
  for (let c = 0; c < 6; c++) {
    let pivot = c
    for (let r = c + 1; r < 6; r++) if (Math.abs(work[r * 12 + c]) > Math.abs(work[pivot * 12 + c])) pivot = r
    const v = work[pivot * 12 + c]
    if (Math.abs(v) < 1e-12) {
      out.fill(0, at, at + 36)
      return
    }
    for (let k = 0; k < 12; k++) {
      const t = work[pivot * 12 + k] / v
      work[pivot * 12 + k] = work[c * 12 + k]
      work[c * 12 + k] = t
    }
    for (let r = 0; r < 6; r++) {
      if (r === c) continue
      const s = work[r * 12 + c]
      if (s !== 0) for (let k = c; k < 12; k++) work[r * 12 + k] -= s * work[c * 12 + k]
    }
  }
  for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) out[at + r * 6 + c] = work[r * 12 + c + 6]
}
