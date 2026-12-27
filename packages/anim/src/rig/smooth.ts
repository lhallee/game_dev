/** Move `x` toward `target`, covering half the distance every `half` seconds. Behaves the same at any frame rate. */
export const toward = (x: number, target: number, half: number, dt: number) => target + (x - target) * 0.5 ** (dt / half)

/**
 * A value that follows a target with momentum. `rate` is roughly how many
 * times per second it could swing; `damping` 1 settles without overshoot and
 * lower values bounce.
 */
export class Follow {
  value: number
  speed = 0
  constructor(value = 0) {
    this.value = value
  }
  to(target: number, rate: number, damping: number, dt: number): number {
    if (dt <= 0) return this.value
    // Exact solution of a damped spring, so any frame length is stable.
    const w = rate * 2 * Math.PI
    const x = this.value - target
    const v = this.speed
    if (damping >= 1) {
      const e = Math.exp(-w * dt)
      const j = v + w * x
      this.value = target + e * (x + j * dt)
      this.speed = e * (v - j * w * dt)
    } else {
      const d = damping * w
      const q = w * Math.sqrt(1 - damping * damping)
      const e = Math.exp(-d * dt)
      const c = Math.cos(q * dt)
      const s = Math.sin(q * dt)
      const k = (v + d * x) / q
      this.value = target + e * (x * c + k * s)
      this.speed = e * ((k * q - d * x) * c - (x * q + d * k) * s)
    }
    return this.value
  }
  kick(speed: number) {
    this.speed += speed
  }
  snap(value: number) {
    this.value = value
    this.speed = 0
  }
}
