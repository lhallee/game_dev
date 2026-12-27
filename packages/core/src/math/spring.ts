import type { Vector3 } from 'three'

/**
 * One exact step of a damped spring, stable at any time step.
 * `freq` is oscillations per second; `zeta` is the damping ratio
 * (1 = no overshoot, below 1 = bouncy).
 * Writes the new position and velocity into `out` as [x, v].
 */
export function springStep(
  x: number,
  v: number,
  target: number,
  freq: number,
  zeta: number,
  dt: number,
  out: [number, number],
): [number, number] {
  const w = freq * Math.PI * 2
  const d = x - target
  if (zeta < 0.9999) {
    const wd = w * Math.sqrt(1 - zeta * zeta)
    const e = Math.exp(-zeta * w * dt)
    const c = Math.cos(wd * dt)
    const s = Math.sin(wd * dt)
    const k = (v + zeta * w * d) / wd
    out[0] = target + e * (d * c + k * s)
    out[1] = e * (v * c - (zeta * w * k + wd * d) * s)
  } else {
    // Critically damped. Higher ratios are clamped: they only feel sluggish.
    const e = Math.exp(-w * dt)
    const k = v + w * d
    out[0] = target + (d + k * dt) * e
    out[1] = (v - k * w * dt) * e
  }
  return out
}

const tmp: [number, number] = [0, 0]

/** A scalar spring with state. */
export class Spring {
  value: number
  velocity = 0
  target: number
  freq: number
  zeta: number
  constructor(value = 0, freq = 3, zeta = 0.6) {
    this.value = value
    this.target = value
    this.freq = freq
    this.zeta = zeta
  }
  update(dt: number): number {
    springStep(this.value, this.velocity, this.target, this.freq, this.zeta, dt, tmp)
    this.value = tmp[0]
    this.velocity = tmp[1]
    return this.value
  }
  /** Kick the spring without moving its target. */
  impulse(dv: number) {
    this.velocity += dv
  }
  snap(value: number) {
    this.value = this.target = value
    this.velocity = 0
  }
}

/** Spring a Vector3 toward a target in place. */
export function springVec3(x: Vector3, v: Vector3, target: Vector3, freq: number, zeta: number, dt: number) {
  springStep(x.x, v.x, target.x, freq, zeta, dt, tmp)
  x.x = tmp[0]
  v.x = tmp[1]
  springStep(x.y, v.y, target.y, freq, zeta, dt, tmp)
  x.y = tmp[0]
  v.y = tmp[1]
  springStep(x.z, v.z, target.z, freq, zeta, dt, tmp)
  x.z = tmp[0]
  v.z = tmp[1]
}
