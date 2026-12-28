export const TAU = Math.PI * 2
export const DEG = Math.PI / 180

/** The length of (x, y, z). `Math.hypot` makes garbage each time and takes several times as long. */
export const hypot = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z)

export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x)
export const saturate = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const invLerp = (a: number, b: number, x: number) => (a === b ? 0 : (x - a) / (b - a))
export const remap = (x: number, a: number, b: number, c: number, d: number) => lerp(c, d, saturate(invLerp(a, b, x)))
export const smoothstep = (a: number, b: number, x: number) => {
  const t = saturate(invLerp(a, b, x))
  return t * t * (3 - 2 * t)
}
/** Smallest signed difference `b - a`, in (-PI, PI]. */
export const angleDelta = (a: number, b: number) => {
  let d = (b - a) % TAU
  if (d > Math.PI) d -= TAU
  if (d <= -Math.PI) d += TAU
  return d
}
/** Move `x` toward `target` by at most `step`. */
export const approach = (x: number, target: number, step: number) => (x < target ? Math.min(x + step, target) : Math.max(x - step, target))
/** Turn from angle `a` toward `b` by at most `step` radians along the short way. */
export const approachAngle = (a: number, b: number, step: number) => {
  const d = angleDelta(a, b)
  return Math.abs(d) <= step ? b : a + Math.sign(d) * step
}
/**
 * Frame-rate independent exponential smoothing. `lambda` is the decay rate:
 * roughly 63% of the gap closes every 1/lambda seconds.
 */
export const damp = (x: number, target: number, lambda: number, dt: number) => target + (x - target) * Math.exp(-lambda * dt)
export const dampAngle = (a: number, b: number, lambda: number, dt: number) => a + angleDelta(a, b) * (1 - Math.exp(-lambda * dt))
/** Positive modulo. */
export const mod = (a: number, n: number) => ((a % n) + n) % n
