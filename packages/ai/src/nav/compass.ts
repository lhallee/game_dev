import { hypot, TAU } from '@gf/core'
import type { Vector3 } from 'three'

/** Directions considered for each step. */
export const POINTS = 16
/** Unit vectors for each direction, starting at +X and turning toward +Z. */
export const DX = Array.from({ length: POINTS }, (_, i) => Math.cos((i / POINTS) * TAU))
export const DZ = Array.from({ length: POINTS }, (_, i) => Math.sin((i / POINTS) * TAU))

/**
 * Chooses a direction by scoring all of them. Each reason to go somewhere adds
 * interest, each reason not to adds danger, and the best direction left over
 * wins. Unlike adding up forces, two reasons never cancel out into standing
 * still in front of a wall.
 */
export class Compass {
  readonly interest = new Float32Array(POINTS)
  readonly danger = new Float32Array(POINTS)

  clear() {
    this.interest.fill(0)
    this.danger.fill(0)
  }

  /** Prefer going this way. `width` 0 also accepts sideways, 1 wants it straight. */
  want(x: number, z: number, weight: number, width = 0.5) {
    for (let i = 0; i < POINTS; i++) {
      const d = DX[i] * x + DZ[i] * z
      const v = (d + (1 - width)) / (2 - width)
      if (v > 0) this.interest[i] += v * weight
    }
  }

  /** Don't go this way. 1 rules it out. `narrow` higher than 1 affects only directions close to it. */
  avoid(x: number, z: number, strength: number, narrow = 1) {
    for (let i = 0; i < POINTS; i++) {
      const d = DX[i] * x + DZ[i] * z
      if (d <= 0) continue
      const v = d ** narrow * strength
      if (v > this.danger[i]) this.danger[i] = v
    }
  }

  block(i: number, strength: number) {
    if (strength > this.danger[i]) this.danger[i] = strength
  }

  /** Writes the best direction and returns how good it is. 0 means every way is bad. */
  pick(out: Vector3): number {
    const { interest, danger } = this
    let best = 0
    let top = 0
    for (let i = 0; i < POINTS; i++) {
      const v = interest[i] * Math.max(0, 1 - danger[i])
      if (v > top) {
        top = v
        best = i
      }
    }
    out.set(0, 0, 0)
    if (top <= 1e-4) return 0
    // Lean toward the better neighbor, so headings aren't limited to sixteen.
    const a = (best + POINTS - 1) % POINTS
    const b = (best + 1) % POINTS
    const va = interest[a] * Math.max(0, 1 - danger[a])
    const vb = interest[b] * Math.max(0, 1 - danger[b])
    const x = DX[best] * top + DX[a] * va * 0.5 + DX[b] * vb * 0.5
    const z = DZ[best] * top + DZ[a] * va * 0.5 + DZ[b] * vb * 0.5
    const len = hypot(x, z)
    out.set(x / len, 0, z / len)
    return top
  }
}
