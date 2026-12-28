import { clamp, lerp, smoothstep, TAU } from '@gf/core'
import { Vector3 } from 'three'
import { B, bone, SIDES, type Side, sideSign } from '../bones.ts'
import type { Body } from './body.ts'
import { type MeshBuilder, mixRgb, type Paint, type Skin } from './mesh.ts'

/** A tube between two arm or leg positions. Skin, sleeves, and trouser legs are all this with different offsets. */
export interface TubeOptions {
  from: number
  to: number
  /** Meters above the skin, at `v` along the tube (0..1) and angle `a`. */
  offset?: number | ((v: number, a: number) => number)
  cols?: number
  rows?: number
  paint: Paint | ((v: number, a: number) => Paint)
  /** Turn the inside out, for linings. */
  inside?: boolean
}

export function armTube(mesh: MeshBuilder, body: Body, side: Side, o: TubeOptions) {
  tube(
    mesh,
    o,
    side,
    (t, a, off, out) => body.arm(side, t, a, off, out),
    (t) => body.armSkin(side, t),
  )
}
export function legTube(mesh: MeshBuilder, body: Body, side: Side, o: TubeOptions) {
  tube(
    mesh,
    o,
    side,
    (t, a, off, out) => body.leg(side, t, a, off, out),
    (t) => body.legSkin(side, t),
  )
}

function tube(
  mesh: MeshBuilder,
  o: TubeOptions,
  side: Side,
  at: (t: number, a: number, off: number, out: Vector3) => Vector3,
  skin: (t: number) => Skin,
) {
  const { offset = 0, cols = 14, rows = 10 } = o
  const start = mesh.count
  const first = mesh.index.length
  const p = new Vector3()
  mesh.grid(
    cols,
    rows,
    (u, v) => {
      const t = lerp(o.from, o.to, v)
      const a = u * TAU
      at(t, a, typeof offset === 'number' ? offset : offset(v, a), p)
      return mesh.vertex(p, u, v, typeof o.paint === 'function' ? o.paint(v, a) : o.paint, skin(t))
    },
    (side === 'left') !== !!o.inside,
  )
  mesh.smooth(start, first)
}

/** Skin-tight torso from `y0` to `y1`. */
export function torsoTube(
  mesh: MeshBuilder,
  body: Body,
  y0: number,
  y1: number,
  o: {
    offset?: number | ((v: number, a: number) => number)
    cols?: number
    rows?: number
    paint: Paint | ((v: number, a: number) => Paint)
    inside?: boolean
  },
) {
  const { offset = 0, cols = 28, rows = 16 } = o
  const start = mesh.count
  const first = mesh.index.length
  const p = new Vector3()
  mesh.grid(
    cols,
    rows,
    (u, v) => {
      const y = lerp(y0, y1, v)
      const a = u * TAU
      body.torso(y, a, typeof offset === 'number' ? offset : offset(v, a), p)
      return mesh.vertex(p, u, v, typeof o.paint === 'function' ? o.paint(v, a) : o.paint, body.torsoSkin(y, p.x))
    },
    o.inside,
  )
  mesh.smooth(start, first)
}

const FINGERS = ['Index', 'Middle', 'Ring', 'Little'] as const
const FINGER_R: Record<string, number> = { Index: 0.0077, Middle: 0.008, Ring: 0.0076, Little: 0.0066, Thumb: 0.0092 }

/** A hand, modelled flat with the palm down and fingers straight, as the zero pose expects. */
export function buildHand(
  mesh: MeshBuilder,
  body: Body,
  side: Side,
  skin: Paint,
  o: { offset?: number; detail?: number; nails?: boolean } = {},
) {
  const { offset = 0, detail = 1 } = o
  const hand = bone(side, 'Hand')
  const s = sideSign(side)
  const f = (body.joints[bone(side, 'MiddleProximal')].distanceTo(body.joints[hand]) / 0.0924) * 1
  const slim = lerp(1.1, 0.94, body.figure) * lerp(1.12, 1, smoothstep(6, 16, body.age)) * (1 + Math.max(0, body.weight) * 0.12)
  const q = body.bind[hand]
  const o3 = body.joints[hand]
  const place = (v: Vector3) => v.multiplyScalar(f).applyQuaternion(q).add(o3)
  const warm = (k: number): Paint => ({
    ...skin,
    color: mixRgb(skin.color, [skin.color[0], skin.color[1] * 0.78, skin.color[2] * 0.74], k),
  })
  const flip = s < 0
  const start = mesh.count
  const first = mesh.index.length

  // --- palm ---
  const rows: [number, number, number, number, number][] = [
    // x, half width (z), half thickness (y), center z, center y
    [-0.014, 0.0208, 0.0165, 0, 0],
    [0.004, 0.0212, 0.0158, 0, 0],
    [0.022, 0.0262, 0.0152, -0.002, -0.001],
    [0.045, 0.0312, 0.0138, -0.002, -0.0015],
    [0.068, 0.032, 0.0118, -0.0005, -0.001],
    [0.086, 0.0312, 0.0096, 0, 0],
    [0.095, 0.0285, 0.0066, 0.0005, -0.0005],
    [0.0985, 0.022, 0.002, 0.0005, -0.001],
  ]
  const cols = Math.max(8, Math.round(14 * detail))
  mesh.grid(
    cols,
    rows.length - 1,
    (u, _v, _i, j) => {
      const [x, w, h, cz, cy] = rows[j]
      const a = u * TAU
      const c = Math.cos(a)
      const n = Math.sin(a)
      const e = 0.78
      const z = -Math.sign(n) * Math.abs(n) ** e
      const y = -Math.sign(c) * Math.abs(c) ** e
      const p = new Vector3(s * x, cy + y * (h * slim + offset), cz + z * (w * lerp(1, slim, 0.6) + offset))
      // Pads at the base of the thumb and along the outer edge of the palm.
      if (y < 0) {
        const thumb = Math.exp(-(((x - 0.034) / 0.024) ** 2) - ((p.z + 0.019) / 0.014) ** 2)
        const heel = Math.exp(-(((x - 0.03) / 0.028) ** 2) - ((p.z - 0.02) / 0.012) ** 2)
        p.y -= 0.0062 * thumb + 0.0028 * heel
      }
      return mesh.vertex(place(p), u, j / 7, skin, [
        [hand, 1 - smoothstep(-0.004, -0.014, x) * 0.5],
        [bone(side, 'LowerArm'), smoothstep(-0.004, -0.014, x) * 0.5],
      ])
    },
    flip,
  )
  mesh.outward(start, first)
  mesh.smooth(start, first)

  // --- fingers ---
  const sides = Math.max(5, Math.round(8 * detail))
  const tube = (name: string, bones: number[], pts: Vector3[], radius: number) => {
    const from = mesh.count
    const firstTri = mesh.index.length
    const len = [pts[0].distanceTo(pts[1]), pts[1].distanceTo(pts[2]), pts[2].distanceTo(pts[3])]
    const total = len[0] + len[1] + len[2]
    const stops: [number, number][] = [
      // distance along the finger, thickness
      [-0.012, 0.78],
      [0, 1],
      [len[0] * 0.5, 0.99],
      [len[0] * 0.86, 0.97],
      [len[0] * 1.12, 0.95],
      [len[0] + len[1] * 0.55, 0.88],
      [len[0] + len[1], 0.87],
      [len[0] + len[1] + len[2] * 0.42, 0.8],
      [total - radius * 0.52, 0.66],
      [total - radius * 0.14, 0.38],
      [total, 0.02],
    ]
    const axis = new Vector3()
    const up = new Vector3(0, 1, 0)
    const side3 = new Vector3()
    mesh.grid(
      sides,
      stops.length - 1,
      (u, _v, _i, j) => {
        const [d, k] = stops[j]
        let seg = 0
        let t = d
        while (seg < 2 && t > len[seg]) {
          t -= len[seg]
          seg++
        }
        axis.subVectors(pts[seg + 1], pts[seg]).normalize()
        side3.crossVectors(axis, up).normalize()
        const top = new Vector3().crossVectors(side3, axis)
        const a = u * TAU
        // The thumb grows out of a thick muscle at its base.
        const root = name === 'Thumb' ? 1 + 0.55 * smoothstep(len[0] * 0.9, 0, d) : 1
        const r = radius * k * root + offset * Math.min(1, k * 1.4)
        const p = pts[seg]
          .clone()
          .addScaledVector(axis, t)
          .addScaledVector(top, -Math.cos(a) * r * 0.94)
          .addScaledVector(side3, Math.sin(a) * r)
        const j1 = smoothstep(len[0] - 0.006, len[0] + 0.006, d)
        const j2 = smoothstep(len[0] + len[1] - 0.005, len[0] + len[1] + 0.005, d)
        const j0 = smoothstep(-0.008, 0.006, d)
        return mesh.vertex(place(p), u, j / 10, warm(smoothstep(total * 0.6, total, d) * 0.55), [
          [hand, 1 - j0],
          [bones[0], j0 * (1 - j1)],
          [bones[1], j1 * (1 - j2)],
          [bones[2], j2],
        ])
      },
      !flip,
    )
    mesh.outward(from, firstTri)
    mesh.smooth(from, firstTri)
  }
  const off = body.offsets
  for (const name of FINGERS) {
    const b = [bone(side, `${name}Proximal`), bone(side, `${name}Intermediate`), bone(side, `${name}Distal`)]
    const p0 = off[b[0]].clone().divideScalar(f)
    const p1 = p0.clone().add(off[b[1]].clone().divideScalar(f))
    const p2 = p1.clone().add(off[b[2]].clone().divideScalar(f))
    const p3 = p2.clone().addScaledVector(p2.clone().sub(p1), 0.86)
    tube(name, b, [p0, p1, p2, p3], FINGER_R[name] * slim)
  }
  {
    const b = [bone(side, 'ThumbMetacarpal'), bone(side, 'ThumbProximal'), bone(side, 'ThumbDistal')]
    const p0 = off[b[0]].clone().divideScalar(f)
    const p1 = p0.clone().add(off[b[1]].clone().divideScalar(f))
    const p2 = p1.clone().add(off[b[2]].clone().divideScalar(f))
    const p3 = p2.clone().addScaledVector(p2.clone().sub(p1), 0.84)
    tube('Thumb', b, [p0, p1, p2, p3], FINGER_R.Thumb * slim)
  }
}

/** Foot shape from heel to toe, in meters for a 1.7 m adult: [z, half width, height, x]. */
const FOOT: [number, number, number, number][] = [
  [0.068, 0.006, 0.03, 0],
  [0.062, 0.022, 0.05, 0],
  [0.046, 0.0305, 0.074, 0],
  [0.018, 0.0335, 0.09, 0],
  [-0.02, 0.0345, 0.084, 0.001],
  [-0.055, 0.0385, 0.062, 0.003],
  [-0.095, 0.0435, 0.0445, 0.005],
  [-0.13, 0.043, 0.035, 0.004],
  [-0.158, 0.034, 0.029, 0.001],
  [-0.172, 0.0205, 0.0245, -0.002],
  [-0.178, 0.004, 0.017, -0.003],
]

/** A foot or shoe. `offset` grows it; `sole` draws a separate sole below that height. */
export function buildFoot(
  mesh: MeshBuilder,
  body: Body,
  side: Side,
  upper: Paint,
  o: { offset?: number; sole?: Paint; soleHeight?: number; heel?: number; point?: number; detail?: number } = {},
) {
  const { offset = 0, soleHeight = 0.014, heel = 0, point = 0, detail = 1 } = o
  const k = body.k * lerp(1, 0.94, body.figure) * lerp(1.06, 1, smoothstep(6, 16, body.age))
  const s = sideSign(side)
  const ankle = body.joints[bone(side, 'Foot')]
  const toeZ = body.joints[bone(side, 'Toes')].z
  const cols = Math.max(10, Math.round(16 * detail))
  const start = mesh.count
  const first = mesh.index.length
  const skin = (z: number): Skin => {
    const t = smoothstep(toeZ + 0.016 * k, toeZ - 0.016 * k, z)
    return [
      [bone(side, 'Foot'), 1 - t],
      [bone(side, 'Toes'), t],
    ]
  }
  const ring = (j: number, a: number, grow: number, floor: number, out: Vector3) => {
    let [z, w, h, x] = FOOT[j]
    if (point > 0 && z < -0.13) {
      const t = smoothstep(-0.13, -0.178, z)
      z -= point * 0.045 * t
      w *= 1 - 0.3 * point * t
      h += point * 0.014 * t
    }
    const c = -Math.cos(a)
    const n = -Math.sin(a)
    const px = Math.sign(n) * Math.abs(n) ** 0.82
    const top = h + grow
    // Round above, flat below.
    const py = c > 0 ? 0.34 + 0.66 * Math.abs(c) ** 0.9 : 0.34 - 0.34 * Math.min(1, Math.abs(c) * 1.8) ** 0.8
    const zz = z + Math.sign(z + 0.05) * grow
    const lift = heel * 0.5 * smoothstep(-0.07, 0.03, z)
    out.set(s * (Math.abs(ankle.x) / k + x + px * (w + grow)), floor + lift + py * (top - floor), zz).multiplyScalar(k)
    out.z += ankle.z - 0.004 * k
    return out
  }
  const p = new Vector3()
  const top = new Vector3()
  const floor = o.sole ? soleHeight * 0.7 : 0.001
  const last = FOOT.length - 1
  mesh.grid(
    cols,
    last + 2,
    (u, _v, _i, row) => {
      const j = clamp(row - 1, 0, last)
      ring(j, u * TAU, offset, floor, p)
      // The rows before the first ring and after the last one close the heel and the toe.
      if (row !== j + 1) ring(j, 0, offset, floor, p).lerp(ring(j, Math.PI, offset, floor, top), 0.5)
      return mesh.vertex(p, u, j / last, upper, skin(p.z))
    },
    s < 0,
  )
  mesh.outward(start, first)
  mesh.smooth(start, first)
  if (!o.sole) return
  // The sole is a slab under the foot, with an optional heel.
  const outline: Vector3[] = []
  const half = FOOT.length
  for (let j = 0; j < half; j++) outline.push(ring(j, Math.PI * 1.5, offset + 0.0035, 0, new Vector3()))
  for (let j = half - 1; j >= 0; j--) outline.push(ring(j, Math.PI * 0.5, offset + 0.0035, 0, new Vector3()))
  const sole = o.sole
  const from = mesh.count
  const firstTri = mesh.index.length
  const n = outline.length
  mesh.grid(
    n,
    4,
    (_u, _v, i, j) => {
      const q = outline[i % n]
      // From the edge to the middle, where the last row meets in one point.
      const inset = [1, 1, 1, 0.4, 0][j]
      const under = inset === 0 ? ankle.z - 0.05 * k : q.z
      const isHeel = under > ankle.z - 0.012 * k
      const y =
        [soleHeight, soleHeight * 0.55, 0, 0, 0][j] * k +
        heel * k * smoothstep(-0.07, 0.03, (under - ankle.z) / k) * (j < 2 ? 0.5 : isHeel ? 0 : 0.5)
      p.set(ankle.x + (q.x - ankle.x) * inset, y, lerp(ankle.z - 0.05 * k, q.z, inset))
      return mesh.vertex(p, i / n, j / 4, sole, skin(p.z))
    },
    s > 0,
  )
  mesh.outward(from, firstTri)
  mesh.smooth(from, firstTri, 50)
}

/** Bare limbs and torso, for whatever the outfit leaves uncovered. */
export function buildBareBody(
  mesh: MeshBuilder,
  body: Body,
  skin: Paint,
  show: { torso?: boolean; arms?: [number, number]; legs?: [number, number]; feet?: boolean; hands?: boolean },
  detail = 1,
) {
  if (show.torso)
    torsoTube(mesh, body, body.torsoBottom, body.torsoTop, { paint: skin, cols: Math.round(32 * detail), rows: Math.round(22 * detail) })
  for (const side of SIDES) {
    if (show.arms)
      armTube(mesh, body, side, {
        from: show.arms[0],
        to: show.arms[1],
        paint: skin,
        cols: Math.round(14 * detail),
        rows: Math.round(14 * detail),
      })
    if (show.legs)
      legTube(mesh, body, side, {
        from: show.legs[0],
        to: show.legs[1],
        paint: skin,
        cols: Math.round(16 * detail),
        rows: Math.round(18 * detail),
      })
    if (show.hands !== false) buildHand(mesh, body, side, skin, { detail })
    if (show.feet) buildFoot(mesh, body, side, skin, { detail })
  }
}

export { B }
