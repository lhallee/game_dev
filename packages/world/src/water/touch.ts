import { clamp, hypot } from '@gf/core'

/** Cells per side of the grid, and meters per cell. The grid wraps every 32 m. */
export const TOUCH_CELLS = 128
export const TOUCH_CELL = 0.25
export const TOUCH_SIZE = TOUCH_CELLS * TOUCH_CELL
const N = TOUCH_CELLS
const MASK = N - 1
/** Speed of small waves in m/s. */
const SPEED = 2.4
const STEP = 1 / 60

/**
 * Rings and wakes on the water around the player: a small grid of heights that
 * spread like real ripples. A world cell always has the same place in the
 * grid, so following the player only means clearing the strip that comes into range.
 */
export class TouchRipples {
  /** Slope along X and Z, height, and foam, for the shader. */
  readonly bytes = new Uint8Array(new ArrayBuffer(N * N * 4))
  /** World position of the middle. */
  x = 0
  z = 0
  /** True when `bytes` has changed since the last upload. */
  dirty = true
  private now = new Float32Array(N * N)
  private before = new Float32Array(N * N)
  private readonly foam = new Float32Array(N * N)
  private energy = 0
  private left = 0
  private started = false

  constructor() {
    this.pack()
  }

  /** Is anything still moving? */
  get active() {
    return this.energy > 1e-4
  }

  covers(x: number, z: number, margin = 1) {
    const h = TOUCH_SIZE / 2 - margin
    return Math.abs(x - this.x) < h && Math.abs(z - this.z) < h
  }

  /** Keep the grid around a point. */
  follow(x: number, z: number) {
    const c = TOUCH_CELL
    const [nx, nz] = [Math.round(x / c), Math.round(z / c)]
    const [ox, oz] = [Math.round(this.x / c), Math.round(this.z / c)]
    if (this.started && nx === ox && nz === oz) return
    this.x = nx * c
    this.z = nz * c
    const far = !this.started || Math.abs(nx - ox) >= N || Math.abs(nz - oz) >= N
    this.started = true
    if (!this.active) return
    if (far) {
      this.clear()
      return
    }
    const wipe = (i: number, j: number) => {
      const k = (j & MASK) * N + (i & MASK)
      this.now[k] = this.before[k] = this.foam[k] = 0
    }
    const half = N / 2
    const columns = nx > ox ? [ox + half, nx + half] : [nx - half, ox - half]
    for (let i = columns[0]; i < columns[1]; i++) for (let j = nz - half; j < nz + half; j++) wipe(i, j)
    const rows = nz > oz ? [oz + half, nz + half] : [nz - half, oz - half]
    for (let j = rows[0]; j < rows[1]; j++) for (let i = nx - half; i < nx + half; i++) wipe(i, j)
  }

  private clear() {
    this.now.fill(0)
    this.before.fill(0)
    this.foam.fill(0)
    this.energy = 0
    this.pack()
  }

  /** Push the water down (or up, if negative) in a round patch, by up to `depth` meters. */
  press(x: number, z: number, radius: number, depth: number, foam = 0) {
    if (!this.covers(x, z, 0)) return
    const c = TOUCH_CELL
    const r = Math.max(radius, c * 1.5)
    const steps = Math.min(N / 2 - 1, Math.ceil(r / c))
    const [ci, cj] = [Math.floor(x / c), Math.floor(z / c)]
    for (let j = -steps; j <= steps; j++)
      for (let i = -steps; i <= steps; i++) {
        const wx = (ci + i + 0.5) * c
        const wz = (cj + j + 0.5) * c
        if (!this.covers(wx, wz, 0)) continue
        const d = hypot(wx - x, wz - z) / r
        if (d >= 1) continue
        const w = (1 - d * d) ** 2
        const k = ((cj + j) & MASK) * N + ((ci + i) & MASK)
        // Move both states, so the water starts from rest instead of being thrown.
        const h = clamp(this.now[k] - depth * w, -0.6, 0.6)
        this.before[k] += h - this.now[k]
        this.now[k] = h
        this.foam[k] = Math.min(1, this.foam[k] + foam * w)
      }
    this.energy = Math.max(this.energy, Math.abs(depth) + foam)
  }

  /** Let the rings spread. */
  update(dt: number) {
    if (!this.active) {
      this.left = 0
      return
    }
    this.left = Math.min(this.left + dt, STEP * 3)
    let moved = false
    while (this.left >= STEP) {
      this.left -= STEP
      this.step()
      moved = true
    }
    if (moved) this.pack()
  }

  private step() {
    const { now, before, foam } = this
    const k2 = ((SPEED * STEP) / TOUCH_CELL) ** 2
    let top = 0
    for (let j = 0; j < N; j++) {
      const row = j * N
      const up = ((j - 1) & MASK) * N
      const down = ((j + 1) & MASK) * N
      for (let i = 0; i < N; i++) {
        const k = row + i
        const h = now[k]
        const around = now[up + i] + now[down + i] + now[row + ((i - 1) & MASK)] + now[row + ((i + 1) & MASK)]
        const next = (h * 2 - before[k] + (around - 4 * h) * k2) * 0.988
        // `before` becomes the new state once the arrays trade places.
        before[k] = next
        foam[k] *= 0.985
        const e = Math.abs(next) + foam[k] * 0.1
        if (e > top) top = e
      }
    }
    this.now = before
    this.before = now
    this.energy = top > 0.0015 ? top : 0
    if (this.energy === 0) this.clear()
  }

  private pack() {
    const { now, foam, bytes } = this
    const g = 127 / (2 * TOUCH_CELL)
    for (let j = 0, k = 0; j < N; j++) {
      const up = ((j - 1) & MASK) * N
      const down = ((j + 1) & MASK) * N
      for (let i = 0; i < N; i++, k++) {
        const sx = (now[j * N + ((i + 1) & MASK)] - now[j * N + ((i - 1) & MASK)]) * g
        const sz = (now[down + i] - now[up + i]) * g
        const o = k * 4
        // Storing drops the fraction, so add half to round.
        bytes[o] = clamp(128.5 + sx, 0, 255)
        bytes[o + 1] = clamp(128.5 + sz, 0, 255)
        bytes[o + 2] = clamp(128.5 + now[k] * 212, 0, 255)
        bytes[o + 3] = foam[k] * 255
      }
    }
    this.dirty = true
  }
}
