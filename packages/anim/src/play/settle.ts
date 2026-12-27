/**
 * Smooth transitions for plain lists of numbers. When the motion changes, the
 * difference between what was showing and what comes next is kept, with its
 * speed, and fades away. The new motion plays at full strength from its first
 * frame, so timing stays exact.
 */
export class Settle {
  readonly out: Float32Array
  private readonly speed: Float32Array
  private readonly gap: Float32Array
  private readonly rush: Float32Array
  private rate = 20
  private pending = 0
  private busy = false
  private fresh = true

  constructor(size: number) {
    this.out = new Float32Array(size)
    this.speed = new Float32Array(size)
    this.gap = new Float32Array(size)
    this.rush = new Float32Array(size)
  }
  /** The motion is about to change. Be over it in about this many seconds. */
  start(seconds: number) {
    this.pending = Math.max(this.pending, seconds, 1e-3)
  }
  reset() {
    this.fresh = true
    this.busy = false
    this.pending = 0
  }
  apply(pose: Float32Array, dt: number): Float32Array {
    const { out, speed, gap, rush } = this
    const n = out.length
    if (this.fresh) {
      this.fresh = false
      out.set(pose)
      speed.fill(0)
      gap.fill(0)
      rush.fill(0)
      return out
    }
    if (dt <= 1e-6) return out
    if (this.pending > 0) {
      for (let i = 0; i < n; i++) {
        gap[i] = out[i] - pose[i]
        rush[i] = speed[i]
      }
      this.rate = 5.5 / this.pending
      this.pending = 0
      this.busy = true
    }
    const w = this.rate
    const e = Math.exp(-w * dt)
    let left = 0
    for (let i = 0; i < n; i++) {
      let v = pose[i]
      if (this.busy) {
        const x = gap[i]
        const j = rush[i] + w * x
        gap[i] = e * (x + j * dt)
        rush[i] = e * (rush[i] - j * w * dt)
        v += gap[i]
        left = Math.max(left, Math.abs(gap[i]))
      }
      speed[i] = (v - out[i]) / dt
      out[i] = v
    }
    if (left < 1e-4) this.busy = false
    return out
  }
}
