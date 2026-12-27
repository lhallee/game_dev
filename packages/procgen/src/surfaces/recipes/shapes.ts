import { float, max, mix, type N, pow, saturate, sin, smoothstep, sqrt, step, vec2 } from '@gf/render/tsl'

/**
 * Small shapes for `kit.scatter`. Each takes a position in the shape's own
 * frame, -0.5..0.5 with its length along Y, and returns a height above zero
 * where the shape is.
 */

const within = (t: N) => step(0, t).mul(step(t, 1))

/** A tapering, curved blade of grass. */
export const blade =
  (width: number, bend = 0.12) =>
  (p: N, rnd: N): N => {
    const t = p.y.add(0.5).toVar()
    const x = p.x.sub(
      t
        .mul(t)
        .sub(0.35)
        .mul(rnd.y.sub(0.5))
        .mul(bend * 2),
    )
    const half = t.mul(t).oneMinus().mul(width).add(0.004)
    const h = saturate(x.abs().div(half).oneMinus())
    return smoothstep(0, 0.55, h).mul(t.mul(0.6).add(0.4)).mul(within(t))
  }

/** A leaf with a raised midrib. */
export const leaf =
  (width: number) =>
  (p: N, rnd: N): N => {
    const t = p.y.add(0.5).toVar()
    const x = p.x.sub(t.sub(0.5).mul(t.sub(0.5)).mul(rnd.y.sub(0.5)).mul(0.5))
    const half = pow(saturate(sin(t.mul(Math.PI))), 0.75)
      .mul(t.mul(-0.45).add(1.2))
      .mul(width)
      .add(0.001)
    const inside = saturate(x.abs().div(half).oneMinus())
    const cup = smoothstep(0, 0.3, inside).mul(0.75).sub(inside.mul(0.18))
    const rib = smoothstep(0.03, 0, x.abs()).mul(0.22)
    return cup
      .add(rib.mul(step(0.01, inside)))
      .mul(within(t))
      .max(0)
  }

/** A straight thin stem: needles, straw, twigs. */
export const stem =
  (width: number) =>
  (p: N, rnd: N): N => {
    const t = p.y.add(0.5)
    const x = p.x.sub(p.y.mul(p.y).mul(rnd.z.sub(0.5)).mul(0.22))
    const h = saturate(x.abs().div(width).oneMinus())
    return sqrt(h)
      .mul(within(t))
      .mul(mix(float(0.55), float(1), rnd.x))
  }

/** A rounded stone. */
export const pebble = (p: N, rnd: N): N => {
  const q = p.div(vec2(rnd.y.mul(0.16).add(0.34), rnd.z.mul(0.12).add(0.26)))
  const r = q.length().add(
    sin(q.x.mul(3).add(rnd.x.mul(20)))
      .mul(q.y)
      .mul(0.12),
  )
  return sqrt(saturate(r.oneMinus())).mul(0.95)
}

/** A flat angular chip. */
export const chip = (p: N, rnd: N): N => {
  const a = p.x.mul(rnd.y.mul(0.5).add(0.9)).add(p.y.mul(0.35))
  const b = p.y.sub(p.x.mul(rnd.z.mul(0.5)))
  const inside = max(max(a.abs(), b.abs()), a.add(b).abs().mul(0.78)).mul(2.9).oneMinus()
  return smoothstep(0, 0.16, inside).mul(p.x.mul(rnd.x.sub(0.5)).add(0.8))
}
