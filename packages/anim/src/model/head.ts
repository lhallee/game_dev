import { lerp, smoothstep, TAU } from '@gf/core'
import { Vector3 } from 'three'
import { B, type Side, sideSign } from '../bones.ts'
import type { Body } from './body.ts'
import { type MeshBuilder, mixRgb, type Paint, type Skin } from './mesh.ts'
import { ellipsoid, gradient, limb, reach, type Sdf, scut, smin } from './sdf.ts'

/** The bones of a face. Eyes, brows, and mouth are drawn on it by the face material. */
export interface HeadShape {
  /** 0 is a soft pointed chin, 1 is a square jaw. Defaults from figure. */
  jaw?: number
  /** Face length: negative is round and young, positive is long and lean. */
  long?: number
  /** Fullness of the cheeks, -1..1. */
  cheeks?: number
  /** How far the nose stands out, 0..1. */
  nose?: number
  noseWidth?: number
  /** 0 is round, 1 is long and pointed. */
  ears?: number
  /** Tilt of long ears: 0 swept back, 1 straight up. */
  earLift?: number
  /** Leave the ears off, for hoods and helmets. */
  noEars?: boolean
}

/** Position on the head in head lengths: x right, y up from the chin, z back from the ear line. */
export const FACE_ORIGIN_Z = 0

export function headOrigin(body: Body, out = new Vector3()): Vector3 {
  return out.set(0, body.height - body.headHeight, body.joints[B.head].z + body.headHeight * 0.02)
}

/** The shape of a skull and face, in head lengths. */
export function headSdf(body: Body, s: HeadShape = {}): Sdf {
  const fig = body.figure
  const grown = smoothstep(6, 19, body.age)
  const old = smoothstep(50, 85, body.age)
  const jaw = s.jaw ?? lerp(0.18, lerp(0.62, 0.2, fig), grown)
  const long = (s.long ?? 0) + lerp(-0.45, lerp(0.35, -0.05, fig), grown)
  const cheeks = (s.cheeks ?? 0) + lerp(0.5, 0, grown) + Math.max(0, body.weight) * 0.8 - old * 0.35
  const noseOut = s.nose ?? lerp(0.22, lerp(0.62, 0.38, fig), grown)
  const nw = s.noseWidth ?? lerp(0.45, 0.3, fig)

  const cranium = ellipsoid(0, 0.645, 0.05, 0.342, 0.352, 0.398)
  const face = ellipsoid(0, 0.4, -0.088, 0.298 + cheeks * 0.012, 0.32, 0.262)
  const chinY = 0.056 - long * 0.012
  const chin: [number, number, number] = [0, chinY, -0.268 - long * 0.012]
  const cw = lerp(0.027, 0.062, jaw)
  const cornerX = lerp(0.182, 0.22, jaw)
  const cornerY = lerp(0.262, 0.215, jaw)
  const jawR = limb([cw * 0.6, chin[1], chin[2]], 0.05, [cornerX, cornerY, -0.028], 0.072)
  const jawL = limb([-cw * 0.6, chin[1], chin[2]], 0.05, [-cornerX, cornerY, -0.028], 0.072)
  const cheekR = ellipsoid(0.142, 0.268, -0.172, 0.105 + cheeks * 0.02, 0.1 + cheeks * 0.015, 0.1 + cheeks * 0.018)
  const cheekL = ellipsoid(-0.142, 0.268, -0.172, 0.105 + cheeks * 0.02, 0.1 + cheeks * 0.015, 0.1 + cheeks * 0.018)
  const under = ellipsoid(0, 0.16, -0.12, 0.15, 0.1, 0.16)
  const tip: [number, number, number] = [0, 0.272 - long * 0.012, -0.344 - noseOut * 0.05]
  const nose = limb([0, 0.43, -0.318], 0.012 + nw * 0.01, tip, 0.012 + nw * 0.018)
  const wing = (x: number) => ellipsoid(x, 0.261 - long * 0.012, -0.336 - noseOut * 0.018, 0.02 + nw * 0.012, 0.018, 0.022)
  const wingR = wing(0.022 + nw * 0.018)
  const wingL = wing(-0.022 - nw * 0.018)
  const lips = ellipsoid(0, 0.162, -0.3, 0.075, 0.036, 0.036)
  const socketR = ellipsoid(0.158, 0.435, -0.476, 0.142, 0.096, 0.142)
  const socketL = ellipsoid(-0.158, 0.435, -0.476, 0.142, 0.096, 0.142)
  const brow = lerp(0, lerp(0.02, 0.004, fig), grown)

  return (x, y, z) => {
    let d = smin(cranium(x, y, z), face(x, y, z), 0.12)
    d = smin(d, smin(jawR(x, y, z), jawL(x, y, z), 0.05), 0.1)
    d = smin(d, smin(cheekR(x, y, z), cheekL(x, y, z), 0.05), 0.09)
    d = smin(d, under(x, y, z), 0.09)
    d = smin(d, lips(x, y, z), 0.05)
    d = scut(d, Math.min(socketR(x, y, z), socketL(x, y, z)), 0.045 + brow)
    d = smin(d, nose(x, y, z), 0.036)
    d = smin(d, Math.min(wingR(x, y, z), wingL(x, y, z)), 0.022)
    return d
  }
}

export interface HeadBuild {
  /** Head-space position per vertex, for drawing the face. */
  face: number[]
  sdf: Sdf
  origin: Vector3
  scale: number
}

const RIGID: Skin = [[B.head, 1]]

/** Build the head. Returns what hair and hats need to sit on it. */
export function buildHead(mesh: MeshBuilder, body: Body, shape: HeadShape, skin: Paint, detail = 1): HeadBuild {
  const sdf = headSdf(body, shape)
  const hh = body.headHeight
  const origin = headOrigin(body)
  const face: number[] = []
  const cols = Math.round(48 * detail)
  const rows = Math.round(38 * detail)
  const c = new Vector3(0, 0.42, -0.02)
  const dir = new Vector3()
  const p = new Vector3()
  const n = new Vector3()
  const from = mesh.count
  mesh.grid(cols, rows, (u, v) => {
    // Crowd the columns toward the face, where the detail is.
    const a = TAU * u + 0.42 * Math.sin(TAU * u)
    const e = (v - 0.5) * Math.PI * 0.998
    dir.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
    const r = reach(sdf, c, dir, 0.75)
    p.copy(c).addScaledVector(dir, r)
    gradient(sdf, p.x, p.y, p.z, 0.006, n)
    face.push(p.x, p.y, p.z)
    const i = mesh.vertex(new Vector3(p.x * hh, p.y * hh, p.z * hh).add(origin), u, v, skin, RIGID)
    // Shade the face as a simpler form than it is. Small bumps cast ugly shadows in a stylized light.
    const front = smoothstep(-0.05, -0.25, p.z) * smoothstep(0.02, 0.12, p.y)
    const round = new Vector3(p.x * 1.05, (p.y - 0.4) * 0.62, p.z + 0.02).normalize()
    n.lerp(round, 0.76 * front).normalize()
    mesh.normal[i * 3] = n.x
    mesh.normal[i * 3 + 1] = n.y
    mesh.normal[i * 3 + 2] = n.z
    return i
  })
  if (!shape.noEars) for (const s of ['left', 'right'] as const) buildEar(mesh, face, sdf, origin, hh, s, shape, skin, detail)
  void from
  return { face, sdf, origin, scale: hh }
}

function buildEar(
  mesh: MeshBuilder,
  face: number[],
  sdf: Sdf,
  origin: Vector3,
  hh: number,
  side: Side,
  shape: HeadShape,
  skin: Paint,
  detail: number,
) {
  const s = sideSign(side)
  const point = shape.ears ?? 0
  const lift = shape.earLift ?? 0.35
  const around = Math.round(20 * detail)
  const rings = 5
  // The ear is a dish. `rho` runs from the ear canal to the rim, `q` around it from the lobe.
  const blush = { ...skin, color: mixRgb(skin.color, [skin.color[0] * 1.02, skin.color[1] * 0.74, skin.color[2] * 0.7], 0.5) }
  const side3 = new Vector3(s, 0, 0)
  const anchor = new Vector3(s * reach(sdf, new Vector3(0, 0.4, 0.03), side3, 0.6), 0.4, 0.03)
  const outline = (q: number) => {
    // Rounded human outline: narrow lobe, wide top.
    const a = q * TAU
    const up = -Math.cos(a)
    const back = Math.sin(a)
    const wide = lerp(0.048, 0.07, smoothstep(-1, 0.7, up))
    let y = up * 0.108
    let z = back * wide + 0.012
    if (point > 0) {
      const t = Math.exp(-(((q - 0.53) / 0.13) ** 2)) * point
      y += t * lerp(0.05, 0.3, lift)
      z += t * lerp(0.36, 0.12, lift)
    }
    return { y, z }
  }
  const build = (back: boolean) => {
    const start = mesh.count
    const first = mesh.index.length
    mesh.grid(
      around,
      rings,
      (u, v) => {
        const o = outline(u)
        const rho = back ? 1 - v : v
        // Rim height above the dish.
        const h = back
          ? 0.006 + 0.02 * rho * rho
          : 0.012 + 0.052 * rho ** 1.6 - 0.022 * smoothstep(0.86, 1, rho) + 0.016 * Math.exp(-(((rho - 0.62) / 0.12) ** 2))
        const tilt = 0.42 + point * 0.25
        const z = o.z * rho
        // Ears angle out from the head toward the back.
        const x = anchor.x + s * (h * (back ? 0.6 : 1) + Math.max(0, z) * tilt - 0.012)
        const p = new Vector3(x, anchor.y + o.y * rho + (rho < 0.3 ? -0.01 : 0), anchor.z + z)
        face.push(0, 0, 9)
        return mesh.vertex(p.multiplyScalar(hh).add(origin), u, v, back ? skin : blush, RIGID)
      },
      s > 0 ? back : !back,
    )
    mesh.smooth(start, first)
  }
  build(false)
  build(true)
}

/** The neck, from inside the collar to inside the jaw. */
export function buildNeck(mesh: MeshBuilder, body: Body, skin: Paint, detail = 1) {
  const o = headOrigin(body)
  const y0 = body.torsoTop - 0.05 * body.k
  const y1 = o.y + body.headHeight * 0.4
  const base = body.torso(body.torsoTop, 0).z + body.torso(body.torsoTop, Math.PI).z
  const start = mesh.count
  const first = mesh.index.length
  mesh.grid(Math.round(20 * detail), 9, (u, v) => {
    const y = lerp(y0, y1, v)
    const t = smoothstep(0, 0.8, (y - body.torsoTop) / (y1 - body.torsoTop))
    const z = lerp(base / 2, o.z + body.headHeight * 0.05, t)
    const r = body.neckRadius(Math.max(0, (y - body.torsoTop) / (y1 - body.torsoTop)))
    const a = u * TAU
    // Below the collarbones it only fills the gap inside the chest, so keep it well under the skin.
    const flare = lerp(0.72, 1.015, smoothstep(body.torsoTop - 0.03 * body.k, body.torsoTop + 0.004 * body.k, y))
    // Two soft cords run from behind the ears to the collarbones.
    const cord = 0.0022 * body.k * Math.exp(-(((Math.abs(Math.PI - a) - 0.55) / 0.22) ** 2)) * smoothstep(9, 18, body.age)
    const p = new Vector3(Math.sin(a) * (r * flare + cord), y, z + Math.cos(a) * (r * 1.06 * flare + cord))
    const w = smoothstep(0.15, 0.95, t)
    return mesh.vertex(p, u, v, skin, [
      [B.upperChest, (1 - w) * smoothstep(0.32, 0.05, v)],
      [B.neck, (1 - w) * (1 - smoothstep(0.32, 0.05, v)) + 1e-4],
      [B.head, w],
    ])
  })
  mesh.smooth(start, first)
}
