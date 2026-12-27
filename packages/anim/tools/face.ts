import { clamp, lerp, smoothstep } from '@gf/core'
import type { FaceData } from '../src/model/face.ts'

/**
 * The resting face in plain numbers: a stand-in for `src/look/face-shader.ts`
 * that shows eyes, brows, and mouth in software previews, so hair and faces
 * can be judged together without a GPU. It leaves out expressions, age, marks, and glow.
 */
export function facePainter(f: FaceData): (x: number, y: number, z: number, rgb: number[]) => void {
  const { eye, lid, brow, browInk, lash, mouth, lip } = f
  const H = eye.w / eye.z
  const arch = (x: number, e: number) => Math.max(0, 1 - x * x) ** e
  const upper = (x: number) => H * arch(x, lid.y) * (1 + x * lid.z)
  const lower = (x: number) => -lid.w * arch(x, 0.72) * (1 + x * 0.22)
  const middle = (H - lid.w) * 0.5 + 0.02
  const thick = lash.w * 0.13 + 0.075
  const wing = 1 + lash.w * 0.2 + 0.06
  const mix = (rgb: number[], r: number, g: number, b: number, k: number) => {
    rgb[0] = lerp(rgb[0], r, k)
    rgb[1] = lerp(rgb[1], g, k)
    rgb[2] = lerp(rgb[2], b, k)
  }
  return (x, y, z, rgb) => {
    if (z > -0.08) return
    const ax = Math.abs(x)
    const ex = (ax - eye.x) / eye.z
    const ey0 = (y - eye.y) / eye.z
    const ey = ey0 - lid.x * ex
    const lx = clamp(ex, -1, 1)
    const U = upper(lx) + Math.max(0, ex - 1) * 0.55
    const L = lower(lx)
    if (Math.abs(ex) < 1 && ey < U && ey > L) {
      const [iris, glint] = x > 0 ? [f.iris, f.glint] : [f.irisLeft, f.glintLeft]
      const qx = (ex + 0.02) / 0.86 / iris.w
      const qy = (ey0 - middle) / iris.w
      const r = Math.hypot(qx, qy)
      const shade = smoothstep(-0.62, 0.04, ey - U)
      const up = qy * 0.5 + 0.5
      if (r < 1) {
        const k = smoothstep(0.12, 0.62, up)
        const dim = (1 - 0.7 * smoothstep(0.52, 0.98, up)) * (1 - 0.74 * smoothstep(0.8, 0.93, r)) * (1 - 0.28 * shade)
        const pupil = Math.hypot(qx / Math.max(lip.w, 0.05), qy - 0.03) < glint.w ? 0.08 : 1
        mix(rgb, lerp(glint.x, iris.x, k) * dim * pupil, lerp(glint.y, iris.y, k) * dim * pupil, lerp(glint.z, iris.z, k) * dim * pupil, 1)
      } else mix(rgb, lerp(0.93, 0.5, shade * 0.72), lerp(0.93, 0.53, shade * 0.72), lerp(0.95, 0.68, shade * 0.72), 1)
      if (Math.hypot((qx * Math.sign(x) - 0.33) / 0.25, (qy - 0.36) / 0.3) < 1) mix(rgb, 1, 1, 1, 1)
    }
    if (ex > -1.1 && ex < wing) {
      const th = thick * lerp(0.42, 1.25, smoothstep(-0.95, 0.65, ex)) * smoothstep(-1.1, -0.86, ex) * smoothstep(wing, 0.86, ex)
      if (ey < U + th && ey > U - th * 0.32) mix(rgb, lash.x, lash.y, lash.z, 1)
    }
    const t = (ax - eye.x + eye.z * 1.02) / brow.y
    if (t > 0 && t < 1) {
      const at = brow.x + brow.w * (t - 0.55) + browInk.w * (Math.sin(t * Math.PI) - 0.35) * 1.5
      if (Math.abs(y - at) < brow.z * smoothstep(-0.03, 0.16, t) * (1 - t) ** 0.62 * 1.15) mix(rgb, browInk.x, browInk.y, browInk.z, 0.94)
    }
    const mx = x / mouth.y
    if (Math.abs(mx) < 1) {
      const line = mouth.x + f.nose.w * 0.021 * (mx * mx - 0.35)
      const over = line + mouth.z * 0.0165 * arch(mx, 0.8)
      const under = line - mouth.z * 0.024 * arch(mx, 0.62)
      if (y < over && y > under) mix(rgb, lip.x, lip.y, lip.z, mouth.w)
      if (Math.abs(y - line) < 0.0042) mix(rgb, 0.12, 0.03, 0.03, 0.75)
    }
  }
}
