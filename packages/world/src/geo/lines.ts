import { clamp, hypot } from '@gf/core'

/** Points in between are never farther apart than about this many, so bounds stay tight. */
const RUN = 24

/** Streams or roads in world coordinates, in short runs with bounds so a tile finds the ones that cross it quickly. */
export class Lines {
  readonly x: Float64Array
  readonly z: Float64Array
  /** Meters across at each point. */
  readonly width: Float32Array
  /** Height of the water, for streams. */
  readonly level: Float32Array
  /** What a road is made of: index into `GROUND_KINDS`. */
  readonly kind: Uint8Array
  private readonly runs: { from: number; to: number; minX: number; minZ: number; maxX: number; maxZ: number; widest: number }[] = []

  constructor(count: number) {
    this.x = new Float64Array(count)
    this.z = new Float64Array(count)
    this.width = new Float32Array(count)
    this.level = new Float32Array(count)
    this.kind = new Uint8Array(count)
  }

  /** Call for each line once its points `from` up to but not including `to` are filled in. */
  add(from: number, to: number) {
    for (let a = from; a < to - 1; a += RUN) {
      const b = Math.min(to - 1, a + RUN)
      const r = { from: a, to: b, minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity, widest: 0 }
      for (let i = a; i <= b; i++) {
        r.minX = Math.min(r.minX, this.x[i])
        r.maxX = Math.max(r.maxX, this.x[i])
        r.minZ = Math.min(r.minZ, this.z[i])
        r.maxZ = Math.max(r.maxZ, this.z[i])
        r.widest = Math.max(r.widest, this.width[i])
      }
      this.runs.push(r)
    }
  }

  /**
   * Visit every grid point within `reach(width)` of a line. Reports the segment,
   * how far along it the closest point lies (0..1), and the distance in meters.
   */
  near(
    grid: { x: number; z: number; step: number; count: number },
    least: number,
    reach: (width: number) => number,
    visit: (cell: number, segment: number, t: number, distance: number, width: number) => void,
  ) {
    const { step, count } = grid
    const end = (count - 1) * step
    for (const r of this.runs) {
      if (r.widest < least) continue
      const far = reach(r.widest)
      if (r.maxX + far < grid.x || r.minX - far > grid.x + end || r.maxZ + far < grid.z || r.minZ - far > grid.z + end) continue
      for (let s = r.from; s < r.to; s++) {
        const [ax, az, bx, bz] = [this.x[s], this.z[s], this.x[s + 1], this.z[s + 1]]
        const most = Math.max(this.width[s], this.width[s + 1])
        if (most < least) continue
        const m = reach(most)
        const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - m - grid.x) / step))
        const i1 = Math.min(count - 1, Math.floor((Math.max(ax, bx) + m - grid.x) / step))
        const j0 = Math.max(0, Math.ceil((Math.min(az, bz) - m - grid.z) / step))
        const j1 = Math.min(count - 1, Math.floor((Math.max(az, bz) + m - grid.z) / step))
        const [dx, dz] = [bx - ax, bz - az]
        const l2 = dx * dx + dz * dz || 1e-9
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const px = grid.x + i * step - ax
            const pz = grid.z + j * step - az
            const t = clamp((px * dx + pz * dz) / l2, 0, 1)
            const d = hypot(px - t * dx, pz - t * dz)
            if (d <= m) visit(j * count + i, s, t, d, this.width[s] + (this.width[s + 1] - this.width[s]) * t)
          }
      }
    }
  }
}
