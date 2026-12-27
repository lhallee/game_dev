import { ellipsoid, limb, type Sdf, scut, smin, sphere } from '@gf/anim/model/sdf'
import { lerp } from '@gf/core'
import * as THREE from 'three/webgpu'
import { blade, carve } from './carve.ts'

type P = [number, number, number]
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** A seated hare, looking along +X. About 60 cm to the tips of its ears. */
export function hare(): THREE.BufferGeometry {
  const body: Sdf[] = [
    ellipsoid(-0.07, 0.135, 0, 0.135, 0.128, 0.098),
    ellipsoid(0.045, 0.175, 0, 0.082, 0.125, 0.074),
    limb([0.055, 0.25, 0], 0.052, [0.1, 0.335, 0], 0.045),
    ellipsoid(0.118, 0.352, 0, 0.068, 0.05, 0.045),
    limb([0.135, 0.345, 0], 0.037, [0.18, 0.33, 0], 0.021),
    sphere(-0.205, 0.105, 0, 0.036),
  ]
  const limbs: Sdf[] = []
  for (const s of [-1, 1]) {
    limbs.push(
      ellipsoid(-0.045, 0.1, s * 0.068, 0.096, 0.088, 0.046),
      ellipsoid(0.02, 0.022, s * 0.08, 0.088, 0.021, 0.028),
      limb([0.07, 0.14, s * 0.036], 0.03, [0.1, 0.02, s * 0.036], 0.02),
      ellipsoid(0.12, 0.016, s * 0.036, 0.034, 0.016, 0.02),
    )
  }
  const ears: Sdf[] = []
  const hollows: Sdf[] = []
  for (const s of [-1, 1]) {
    const mid = v(0.052, 0.492, s * 0.043)
    const along = v(-0.42, 1, s * 0.2)
    const thin = v(0.75, 0.3, s * 0.72)
    ears.push(blade(mid, along, thin, 0.13, 0.037, 0.0115))
    hollows.push(blade(mid.clone().addScaledVector(thin.clone().normalize(), 0.0105), along, thin, 0.108, 0.025, 0.008))
  }
  const f: Sdf = (x, y, z) => {
    let d = 1e3
    for (const b of body) d = smin(d, b(x, y, z), 0.05)
    for (const l of limbs) d = smin(d, l(x, y, z), 0.022)
    for (const e of ears) d = smin(d, e(x, y, z), 0.02)
    for (const h of hollows) d = scut(d, h(x, y, z), 0.008)
    // A carver's marks: a spiral on each haunch and rings around the neck.
    const hx = x + 0.05
    const hy = y - 0.105
    const r = Math.hypot(hx, hy)
    if (Math.abs(z) > 0.05 && r < 0.085) {
      const turn = Math.atan2(hy, hx) / (Math.PI * 2)
      const k = Math.abs(((r / 0.0235 - turn + 40) % 1) - 0.5) * 2
      d += 0.0042 * Math.max(0, 1 - k / 0.42) * Math.min(1, Math.max(0, (0.082 - r) / 0.012)) * Math.min(1, r / 0.012)
    }
    d = scut(d, Math.hypot(x - 0.142, y - 0.364, Math.abs(z) - 0.0435) - 0.0085, 0.004)
    // It sits on a disc cut from the same stone.
    const disc = Math.max(Math.hypot(x + 0.01, z) - 0.235, Math.abs(y - 0.0) - 0.016)
    return smin(d, disc, 0.014)
  }
  return carve((x, y, z) => f(x, y - 0.016, z), [0.27, 0.68, 0.27], 0.0052)
}

/** A cat sitting upright, looking along +X, 42 cm tall. */
export function cat(): THREE.BufferGeometry {
  const body: Sdf[] = [
    ellipsoid(-0.055, 0.095, 0, 0.105, 0.094, 0.078),
    ellipsoid(0.01, 0.17, 0, 0.066, 0.11, 0.06),
    limb([0.022, 0.24, 0], 0.045, [0.044, 0.31, 0], 0.036),
    ellipsoid(0.055, 0.345, 0, 0.052, 0.045, 0.05),
    ellipsoid(0.098, 0.332, 0, 0.022, 0.017, 0.021),
  ]
  const small: Sdf[] = []
  for (const s of [-1, 1]) {
    small.push(
      ellipsoid(-0.045, 0.07, s * 0.052, 0.078, 0.068, 0.036),
      ellipsoid(0.03, 0.014, s * 0.066, 0.05, 0.014, 0.02),
      limb([0.035, 0.17, s * 0.026], 0.027, [0.062, 0.018, s * 0.026], 0.015),
      ellipsoid(0.074, 0.012, s * 0.026, 0.023, 0.012, 0.016),
    )
  }
  // The tail curls around to the front paws.
  const tail: Sdf[] = []
  let last: [number, number, number] = [-0.15, 0.03, 0.01]
  for (let i = 1; i <= 9; i++) {
    const a = lerp(Math.PI * 1.02, Math.PI * 0.2, i / 9)
    const next: [number, number, number] = [-0.03 + Math.cos(a) * 0.13, 0.02, Math.sin(a) * 0.115]
    tail.push(limb(last, 0.021 - i * 0.0006, next, 0.0205 - i * 0.0006))
    last = next
  }
  const f: Sdf = (x, y, z) => {
    let d = 1e3
    for (const b of body) d = smin(d, b(x, y, z), 0.035)
    for (const b of small) d = smin(d, b(x, y, z), 0.014)
    let t = 1e3
    for (const b of tail) t = Math.min(t, b(x, y, z))
    d = smin(d, t, 0.012)
    // Pointed ears, hollow in front.
    const side = Math.abs(z)
    const up = (y - 0.372) / 0.058
    const ear =
      Math.max(Math.hypot((x - 0.036 + up * 0.012) * 1.5, side - 0.033 - up * 0.01) - 0.026 * (1 - up), y - 0.43, 0.355 - y) * 0.75
    const cup = Math.hypot((x - 0.058 + up * 0.012) * 1.1, side - 0.034 - up * 0.01) - 0.02 * (1 - up)
    return smin(d, scut(ear, cup * 0.75, 0.004), 0.01)
  }
  return carve(f, [0.2, 0.46, 0.16], 0.0062)
}

/** A red deer stag standing alert, looking along +X with its head turned a little to +Z. 1.25 m at the shoulder. */
export function stag(): THREE.BufferGeometry {
  const body: Sdf[] = [
    ellipsoid(0.36, 1.1, 0, 0.27, 0.3, 0.185),
    ellipsoid(0.0, 1.1, 0, 0.4, 0.245, 0.185),
    ellipsoid(-0.4, 1.13, 0, 0.26, 0.255, 0.185),
    limb([0.45, 1.2, 0], 0.2, [0.75, 1.58, 0.02], 0.105),
    limb([0.55, 1.05, 0], 0.145, [0.77, 1.46, 0.02], 0.1),
    ellipsoid(-0.67, 1.2, 0, 0.05, 0.095, 0.045),
  ]
  const head: Sdf[] = [
    ellipsoid(0.83, 1.68, 0.03, 0.115, 0.09, 0.077),
    limb([0.87, 1.665, 0.04], 0.068, [1.085, 1.55, 0.1], 0.042),
    ellipsoid(1.1, 1.545, 0.103, 0.034, 0.036, 0.04),
    limb([0.86, 1.62, 0.035], 0.05, [1.05, 1.525, 0.09], 0.03),
  ]
  const legs: Sdf[] = []
  for (const s of [-1, 1]) {
    // The left foreleg steps forward.
    const f = s > 0 ? 0.13 : 0
    legs.push(
      limb([0.36, 1.0, s * 0.1], 0.12, [0.36 + f * 0.6, 0.62, s * 0.092], 0.056),
      limb([0.36 + f * 0.6, 0.62, s * 0.092], 0.053, [0.35 + f, 0.2, s * 0.088], 0.029),
      limb([0.35 + f, 0.2, s * 0.088], 0.033, [0.375 + f, 0.06, s * 0.088], 0.03),
      ellipsoid(0.395 + f, 0.03, s * 0.088, 0.055, 0.032, 0.036),
      limb([-0.4, 1.07, s * 0.09], 0.185, [-0.31 - f * 0.5, 0.74, s * 0.105], 0.092),
      limb([-0.31 - f * 0.5, 0.74, s * 0.105], 0.082, [-0.5 - f, 0.48, s * 0.095], 0.042),
      limb([-0.5 - f, 0.48, s * 0.095], 0.043, [-0.445 - f, 0.16, s * 0.09], 0.029),
      limb([-0.445 - f, 0.16, s * 0.09], 0.032, [-0.42 - f, 0.06, s * 0.09], 0.03),
      ellipsoid(-0.4 - f, 0.03, s * 0.09, 0.055, 0.032, 0.036),
    )
  }
  const ears = [-1, 1].map((s) => blade(v(0.755, 1.755, 0.03 + s * 0.14), v(-0.3, 0.45, s * 1), v(0.9, 0.3, -s * 0.1), 0.115, 0.052, 0.013))
  const horn: Sdf[] = []
  const tine = (points: P[], from: number, to: number) => {
    // Shrink the rack toward the brow, where it grows from.
    const path = points.map(([x, y, z]): P => [0.775 + (x - 0.8) * 0.84, 1.75 + (y - 1.755) * 0.84, 0.03 + (z - 0.03) * 0.88])
    for (let i = 1; i < path.length; i++) {
      const a = from + ((to - from) * (i - 1)) / (path.length - 1)
      const b = from + ((to - from) * i) / (path.length - 1)
      horn.push(limb(path[i - 1], a, path[i], b))
    }
  }
  for (const s of [-1, 1]) {
    const z = (k: number) => 0.03 + s * k
    tine(
      [
        [0.81, 1.755, z(0.045)],
        [0.75, 1.87, z(0.105)],
        [0.65, 2.02, z(0.22)],
        [0.585, 2.2, z(0.325)],
        [0.6, 2.39, z(0.385)],
        [0.68, 2.56, z(0.385)],
      ],
      0.028,
      0.017,
    )
    tine(
      [
        [0.79, 1.8, z(0.065)],
        [0.93, 1.835, z(0.115)],
        [1.045, 1.935, z(0.14)],
        [1.08, 2.03, z(0.135)],
      ],
      0.02,
      0.006,
    )
    tine(
      [
        [0.72, 1.92, z(0.145)],
        [0.85, 1.99, z(0.225)],
        [0.94, 2.1, z(0.25)],
      ],
      0.018,
      0.006,
    )
    tine(
      [
        [0.59, 2.17, z(0.315)],
        [0.74, 2.24, z(0.4)],
        [0.84, 2.37, z(0.42)],
      ],
      0.018,
      0.006,
    )
    tine(
      [
        [0.61, 2.42, z(0.385)],
        [0.54, 2.56, z(0.45)],
        [0.545, 2.7, z(0.465)],
      ],
      0.016,
      0.005,
    )
    tine(
      [
        [0.68, 2.56, z(0.385)],
        [0.76, 2.69, z(0.345)],
      ],
      0.016,
      0.005,
    )
    tine(
      [
        [0.67, 2.54, z(0.385)],
        [0.64, 2.71, z(0.36)],
      ],
      0.015,
      0.005,
    )
  }
  const f: Sdf = (x, y, z) => {
    // Everything below the chest is legs, everything above the head is antlers. Skip what can't matter.
    let d = 1e3
    if (y > 0.72 && y < 1.95) for (const b of body) d = smin(d, b(x, y, z), 0.09)
    if (y > 1.4 && y < 1.95) for (const b of head) d = smin(d, b(x, y, z), 0.045)
    if (y < 1.32) for (const b of legs) d = smin(d, b(x, y, z), 0.045)
    if (y > 1.55 && y < 1.98) for (const b of ears) d = smin(d, b(x, y, z), 0.012)
    if (y > 1.62) {
      let h = 1e3
      for (const b of horn) h = smin(h, b(x, y, z), 0.012)
      d = smin(d, h, 0.015)
    }
    // Shaggy hair under the throat.
    if (y > 0.95 && y < 1.6 && x > 0.4) {
      const k = Math.min(1, Math.max(0, (x - 0.4) / 0.2)) * Math.min(1, Math.max(0, (1.58 - y) / 0.25))
      d += k * 0.006 * Math.sin(z * 95 + x * 30) * Math.sin(y * 26 - x * 34 + z * 12)
    }
    if (y > 1.65 && y < 1.75) d = scut(d, sphere(0.9, 1.7, 0.043 + Math.sign(z - 0.043) * 0.068, 0.017)(x, y, z), 0.006)
    return d < 900 ? d : 0.25
  }
  return carve(f, [1.18, 2.58, 0.52], 0.0135)
}
