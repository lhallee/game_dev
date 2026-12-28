/**
 * Quaternion and vector math on flat arrays. Animation runs this for every
 * bone of every character each frame, so it allocates nothing.
 *
 * A fraction handed to a function the browser didn't inline becomes a small
 * object. In code that runs thousands of times a frame, use the ones that end
 * in `V`: they read their vectors from arrays.
 */
export type Arr = Float32Array | Float64Array | number[]

/** o = a * b */
export function qMul(o: Arr, oi: number, a: Arr, ai: number, b: Arr, bi: number) {
  const ax = a[ai]
  const ay = a[ai + 1]
  const az = a[ai + 2]
  const aw = a[ai + 3]
  const bx = b[bi]
  const by = b[bi + 1]
  const bz = b[bi + 2]
  const bw = b[bi + 3]
  o[oi] = aw * bx + ax * bw + ay * bz - az * by
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz
}

/** o = inverse(a) * b */
export function qInvMul(o: Arr, oi: number, a: Arr, ai: number, b: Arr, bi: number) {
  const ax = -a[ai]
  const ay = -a[ai + 1]
  const az = -a[ai + 2]
  const aw = a[ai + 3]
  const bx = b[bi]
  const by = b[bi + 1]
  const bz = b[bi + 2]
  const bw = b[bi + 3]
  o[oi] = aw * bx + ax * bw + ay * bz - az * by
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz
}

/** Rotate (x, y, z) by a quaternion. */
export function qRot(o: Arr, oi: number, q: Arr, qi: number, x: number, y: number, z: number) {
  const qx = q[qi]
  const qy = q[qi + 1]
  const qz = q[qi + 2]
  const qw = q[qi + 3]
  const tx = 2 * (qy * z - qz * y)
  const ty = 2 * (qz * x - qx * z)
  const tz = 2 * (qx * y - qy * x)
  o[oi] = x + qw * tx + qy * tz - qz * ty
  o[oi + 1] = y + qw * ty + qz * tx - qx * tz
  o[oi + 2] = z + qw * tz + qx * ty - qy * tx
}

/** Rotate the vector at `v[vi]` by a quaternion. */
export function qRotV(o: Arr, oi: number, q: Arr, qi: number, v: Arr, vi: number) {
  const x = v[vi]
  const y = v[vi + 1]
  const z = v[vi + 2]
  const qx = q[qi]
  const qy = q[qi + 1]
  const qz = q[qi + 2]
  const qw = q[qi + 3]
  const tx = 2 * (qy * z - qz * y)
  const ty = 2 * (qz * x - qx * z)
  const tz = 2 * (qx * y - qy * x)
  o[oi] = x + qw * tx + qy * tz - qz * ty
  o[oi + 1] = y + qw * ty + qz * tx - qx * tz
  o[oi + 2] = z + qw * tz + qx * ty - qy * tx
}

/** Rotate by the inverse of a quaternion. */
export function qUnrot(o: Arr, oi: number, q: Arr, qi: number, x: number, y: number, z: number) {
  const qx = -q[qi]
  const qy = -q[qi + 1]
  const qz = -q[qi + 2]
  const qw = q[qi + 3]
  const tx = 2 * (qy * z - qz * y)
  const ty = 2 * (qz * x - qx * z)
  const tz = 2 * (qx * y - qy * x)
  o[oi] = x + qw * tx + qy * tz - qz * ty
  o[oi + 1] = y + qw * ty + qz * tx - qx * tz
  o[oi + 2] = z + qw * tz + qx * ty - qy * tx
}

/** Blend along the shorter way and normalize. Close to slerp for the angles found in poses, and much cheaper. */
export function qLerp(o: Arr, oi: number, a: Arr, ai: number, b: Arr, bi: number, t: number) {
  const d = a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3]
  const s = d < 0 ? -t : t
  const r = 1 - t
  const x = a[ai] * r + b[bi] * s
  const y = a[ai + 1] * r + b[bi + 1] * s
  const z = a[ai + 2] * r + b[bi + 2] * s
  const w = a[ai + 3] * r + b[bi + 3] * s
  const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w)
  o[oi] = x * l
  o[oi + 1] = y * l
  o[oi + 2] = z * l
  o[oi + 3] = w * l
}

export function qNormalize(q: Arr, i: number) {
  const l = 1 / Math.sqrt(q[i] ** 2 + q[i + 1] ** 2 + q[i + 2] ** 2 + q[i + 3] ** 2)
  q[i] *= l
  q[i + 1] *= l
  q[i + 2] *= l
  q[i + 3] *= l
}

/** Rotation of `angle` radians about a unit axis. */
export function qAxis(o: Arr, oi: number, x: number, y: number, z: number, angle: number) {
  const s = Math.sin(angle / 2)
  o[oi] = x * s
  o[oi + 1] = y * s
  o[oi + 2] = z * s
  o[oi + 3] = Math.cos(angle / 2)
}

/** The shortest rotation from unit vector a to unit vector b. */
export function qBetween(o: Arr, oi: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const d = ax * bx + ay * by + az * bz
  let x = ay * bz - az * by
  let y = az * bx - ax * bz
  let z = ax * by - ay * bx
  let w = 1 + d
  if (w < 1e-6) {
    // Opposite: any perpendicular axis will do.
    if (Math.abs(ax) > Math.abs(az)) {
      x = -ay
      y = ax
      z = 0
    } else {
      x = 0
      y = -az
      z = ay
    }
    w = 0
  }
  const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w)
  o[oi] = x * l
  o[oi + 1] = y * l
  o[oi + 2] = z * l
  o[oi + 3] = w * l
}

/** The shortest rotation from the unit vector at `v[vi]` to the one right after it. */
export function qBetweenV(o: Arr, oi: number, v: Arr, vi: number) {
  const ax = v[vi]
  const ay = v[vi + 1]
  const az = v[vi + 2]
  const bx = v[vi + 3]
  const by = v[vi + 4]
  const bz = v[vi + 5]
  let x = ay * bz - az * by
  let y = az * bx - ax * bz
  let z = ax * by - ay * bx
  let w = 1 + (ax * bx + ay * by + az * bz)
  if (w < 1e-6) {
    // Opposite: any perpendicular axis will do.
    const side = Math.abs(ax) > Math.abs(az)
    x = side ? -ay : 0
    y = side ? ax : -az
    z = side ? 0 : ay
    w = 0
  }
  const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w)
  o[oi] = x * l
  o[oi + 1] = y * l
  o[oi + 2] = z * l
  o[oi + 3] = w * l
}

/** A quaternion from the three axes it maps X, Y, and Z to. */
export function qBasis(
  o: Arr,
  oi: number,
  xx: number,
  xy: number,
  xz: number,
  yx: number,
  yy: number,
  yz: number,
  zx: number,
  zy: number,
  zz: number,
) {
  const t = xx + yy + zz
  if (t > 0) {
    const s = 0.5 / Math.sqrt(t + 1)
    o[oi + 3] = 0.25 / s
    o[oi] = (yz - zy) * s
    o[oi + 1] = (zx - xz) * s
    o[oi + 2] = (xy - yx) * s
  } else if (xx > yy && xx > zz) {
    const s = 2 * Math.sqrt(1 + xx - yy - zz)
    o[oi + 3] = (yz - zy) / s
    o[oi] = 0.25 * s
    o[oi + 1] = (yx + xy) / s
    o[oi + 2] = (zx + xz) / s
  } else if (yy > zz) {
    const s = 2 * Math.sqrt(1 + yy - xx - zz)
    o[oi + 3] = (zx - xz) / s
    o[oi] = (yx + xy) / s
    o[oi + 1] = 0.25 * s
    o[oi + 2] = (zy + yz) / s
  } else {
    const s = 2 * Math.sqrt(1 + zz - xx - yy)
    o[oi + 3] = (xy - yx) / s
    o[oi] = (zx + xz) / s
    o[oi + 1] = (zy + yz) / s
    o[oi + 2] = 0.25 * s
  }
}

/** Rotation vector (axis times angle) of a quaternion, by the shorter way. */
export function qLog(o: Arr, oi: number, q: Arr, qi: number) {
  const s = q[qi + 3] < 0 ? -1 : 1
  const x = q[qi] * s
  const y = q[qi + 1] * s
  const z = q[qi + 2] * s
  const w = Math.min(1, q[qi + 3] * s)
  const l = Math.sqrt(x * x + y * y + z * z)
  const k = l < 1e-6 ? 2 : (2 * Math.atan2(l, w)) / l
  o[oi] = x * k
  o[oi + 1] = y * k
  o[oi + 2] = z * k
}

/** Quaternion of a rotation vector. */
export function qExp(o: Arr, oi: number, x: number, y: number, z: number) {
  const a = Math.sqrt(x * x + y * y + z * z)
  const k = a < 1e-6 ? 0.5 : Math.sin(a / 2) / a
  o[oi] = x * k
  o[oi + 1] = y * k
  o[oi + 2] = z * k
  o[oi + 3] = Math.cos(a / 2)
}
