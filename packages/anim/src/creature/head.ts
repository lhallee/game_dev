import { DEG, lerp, smoothstep } from '@gf/core'
import { Vector3 } from 'three'
import { mixRgb, paint, rgb, type Skin, scaleRgb } from '../model/mesh.ts'
import type { Sdf } from '../model/sdf.ts'
import { type Coat, cone, curve, type Lump, oval, type Rgb, type Sculptor } from './sculpt.ts'

export interface HornDef {
  kind: 'spike' | 'bull' | 'goat' | 'ibex' | 'ram' | 'antler' | 'crown' | 'nose' | 'branch'
  /** Length as a multiple of what's usual. */
  length?: number
  thick?: number
  color?: string
  tip?: string
  /** Light at the tips. */
  glow?: number
}

export interface EyeDef {
  color?: string
  /** 1 is natural for the animal. */
  size?: number
  /** 0 looks to the sides like prey, 1 looks ahead like a hunter. */
  forward?: number
  /** Raises the outer corner, in degrees. */
  tilt?: number
  /** Heavy lids that slant inward, 0..1. */
  angry?: number
  pupil?: 'round' | 'slit' | 'bar' | 'none'
  glow?: number
  /** Show the white of the eye. */
  white?: boolean
  /** Pairs of eyes, for things that should not have so many. */
  pairs?: number
}

/** Shape of a head. Lengths are in skull radii unless noted. */
export interface HeadShape {
  /** Skull radius as a share of the shoulder height. */
  size: number
  width: number
  snout: {
    length: number
    width: number
    height: number /** Degrees it slopes down from the brow. */
    drop: number /** Width and height at the tip. */
    tip: readonly [number, number]
  }
  brow: number
  cheek: number
  jaw: number
  nose: 'pad' | 'disc' | 'soft' | 'none'
  noseColor?: string
  ears: {
    kind: 'point' | 'leaf' | 'round' | 'long' | 'flop' | 'torn' | 'none'
    size: number /** Degrees out from straight up. */
    out: number
  }
  eyes: EyeDef
  horns?: HornDef[]
  /** Length of the canines when the mouth opens. */
  fangs: number
  /** Tusks curving up from the lower jaw. */
  tusks: number
  /** Bare bone instead of skin and fur. */
  skull: boolean
  /** Hair on the chin. */
  beard: number
  /** Fur at the cheeks, 0..1. */
  ruff: number
  /** Degrees the head hangs down when at ease. */
  hang: number
}

const BONE = rgb('#d9ccb0')
const BONE_DARK = rgb('#8d7a5c')
const MOUTH = rgb('#5a1c22')
const GUM = rgb('#8a3a3e')

/** Where a point of the head is, given in skull radii: right, up, forward. */
export type HeadSpace = (x: number, y: number, f: number) => Vector3

/**
 * Shapes a head on the `head` and `jaw` bones. `joint` is where it meets the
 * neck. Gives the space it was built in, for masks and crowns.
 */
export function sculptHead(
  s: Sculptor,
  joint: Vector3,
  h: HeadShape,
  unit: number,
  coat: Coat,
  o: { flesh?: Rgb; cell?: number } = {},
): { space: HeadSpace; surface: Sdf; r: number } {
  const r = h.size * unit
  const t = -h.hang * DEG
  const cs = Math.cos(t)
  const sn = Math.sin(t)
  const space: HeadSpace = (x, y, f) => new Vector3(x * r + joint.x, joint.y + (y * cs + f * sn) * r, joint.z - (f * cs - y * sn) * r)
  const way = (x: number, y: number, f: number) =>
    space(x, y, f)
      .sub(space(0, 0, 0))
      .normalize()
  const head = s.bone('head')
  const jaw = s.bone('jaw')
  const W = h.width
  const { snout } = h
  const drop = Math.tan(snout.drop * DEG)
  const brow = 0.98
  const end = brow + snout.length
  const top = 0.2
  const tipY = top - drop * snout.length
  // Heads bend no further inward than bone allows.
  const k = r * 0.3
  const lumps: Lump[] = [
    oval(space(0, 0.24, 0.42), [0.74 * W * r, 0.72 * r, 0.86 * r], head, { blend: k, pitch: -h.hang }),
    cone(space(0, top - 0.12, brow * 0.72), 0.62 * snout.height * r, space(0, tipY, end - snout.tip[1] * 0.6), snout.tip[1] * r, head, {
      blend: k * 0.9,
      wide: (snout.width / snout.height) * lerp(1, snout.tip[0] / snout.tip[1], 0.5),
    }),
    oval(space(0, tipY + 0.02, end - snout.tip[1] * 0.7), [snout.tip[0] * r, snout.tip[1] * 0.95 * r, snout.tip[1] * 0.95 * r], head, {
      blend: k * 0.5,
    }),
  ]
  for (const x of [-1, 1]) {
    lumps.push(
      oval(space(x * 0.44 * W, -0.05, 0.5), [0.32 * h.cheek * r, 0.42 * h.cheek * r, 0.46 * h.cheek * r], head, { blend: k * 0.9 }),
    )
    if (h.brow > 0)
      lumps.push(
        cone(space(x * 0.2 * W, 0.56, brow * 0.98), 0.13 * h.brow * r, space(x * 0.62 * W, 0.62, 0.62), 0.12 * h.brow * r, head, {
          blend: k * 0.55,
        }),
      )
  }
  // Eyes sit where the snout meets the skull.
  const fwd = h.eyes.forward ?? 0.5
  const pairs = h.eyes.pairs ?? 1
  const sockets: { at: Vector3; face: Vector3; x: number; k: number }[] = []
  for (let i = 0; i < pairs; i++)
    for (const x of [-1, 1]) {
      const a = lerp(72, 34, fwd) * DEG
      const up = 0.3 + i * 0.27
      const spread = 1 - i * 0.2
      sockets.push({
        at: space(x * lerp(0.62, 0.45, fwd) * W * spread + x * i * 0.05, up, brow * lerp(0.74, 0.9, fwd) - i * 0.12),
        face: way(x * Math.sin(a), 0.12, Math.cos(a)),
        x,
        k: 1 - i * 0.24,
      })
    }
  if (h.skull) {
    // Deep sockets and an open nose.
    for (const e of sockets)
      lumps.push(
        oval(e.at.clone().addScaledVector(e.face, 0.12 * r), [0.24 * e.k * r, 0.22 * e.k * r, 0.24 * e.k * r], head, {
          blend: k * 0.25,
          cut: true,
        }),
      )
    for (const x of [-1, 1])
      lumps.push(
        cone(space(x * 0.07, tipY + 0.22, end - 0.25), 0.055 * r, space(x * 0.1, tipY + 0.06, end + 0.02), 0.075 * r, head, {
          blend: k * 0.12,
          cut: true,
        }),
      )
  }
  const bone: Coat = {
    ...coat,
    pattern: 'bone',
    roughness: 0.62,
    color: (p, n) => {
      const d = mixRgb(BONE, BONE_DARK, smoothstep(0.35, -0.7, n.y) * 0.55)
      let dark = 0
      for (const e of sockets) dark = Math.max(dark, smoothstep(0.3 * r, 0.17 * r, p.distanceTo(e.at)))
      return mixRgb(d, [0.02, 0.014, 0.012], dark)
    },
  }
  const skinCoat = h.skull ? bone : coat
  const cell = o.cell ?? r * 0.085
  const surface = s.body(lumps, cell, skinCoat)

  // --- lower jaw: its own piece, so mouths really open ---
  const flesh = o.flesh ?? MOUTH
  const jawTop = -0.26
  const jawEnd = end - 0.12
  const depth = 0.24 * h.jaw
  // Closed at rest: its lip meets the upper one all the way to the tip.
  const jy = tipY - snout.tip[1] * 0.95 - depth * 0.42
  const jawCoat: Coat = {
    ...skinCoat,
    color: (p, n) => {
      const c = skinCoat.color(p, n)
      // Inside of the mouth.
      const inner = smoothstep(0.35, 0.8, n.y * cs) * smoothstep(space(0, 0, 0.35).z, space(0, 0, 0.6).z, p.z)
      return mixRgb(c, flesh, h.skull ? 0 : inner)
    },
  }
  s.body(
    [
      cone(
        space(0, jawTop - 0.06, 0.34),
        depth * 1.25 * r,
        space(0, (jawTop + jy) / 2 - depth * 0.35, lerp(0.34, jawEnd, 0.55)),
        depth * 0.95 * r,
        jaw,
        { blend: k * 0.6, wide: (snout.width / 0.62) * 1.15 * (W * 0.8 + 0.2) },
      ),
      cone(
        space(0, (jawTop + jy) / 2 - depth * 0.35, lerp(0.34, jawEnd, 0.55)),
        depth * 0.9 * r,
        space(0, jy - depth * 0.25, jawEnd - depth * 0.6),
        depth * 0.72 * r,
        jaw,
        { blend: k * 0.5, wide: (snout.tip[0] / Math.max(0.12, depth)) * 0.84 },
      ),
    ],
    cell,
    jawCoat,
  )
  // Roof of the mouth, seen when it opens.
  if (!h.skull) {
    const roof = curve(
      [
        space(0, -0.16, 0.45),
        space(0, lerp(-0.16, tipY - snout.tip[1] * 0.9, 0.5), lerp(0.45, end, 0.5)),
        space(0, tipY - snout.tip[1] * 0.72, end - 0.22),
      ],
      5,
    )
    s.spike(roof, (u) => lerp(0.3 * snout.width, snout.tip[0] * 0.75, u) * r, paint(flesh, { roughness: 0.45 }), head, {
      flat: 0.3,
      facing: way(0, 1, 0),
    })
  }

  // --- teeth ---
  const ivory = paint(h.skull ? BONE : rgb('#efe6cf'), { roughness: 0.35, pattern: 'bone' })
  const tooth = (from: Vector3, dir: Vector3, len: number, thick: number, skin: Skin, bend = 0) => {
    const mid = from
      .clone()
      .addScaledVector(dir, len * 0.5)
      .addScaledVector(way(0, 0, 1), bend * len)
    s.spike(curve([from, mid, from.clone().addScaledVector(dir, len)], 4), (u) => thick * (1 - u) ** 0.8, ivory, skin, { sides: 6 })
  }
  if (h.fangs > 0) {
    const teeth = h.skull ? 7 : 5
    for (const x of [-1, 1]) {
      const place = (u: number, up: number) => {
        const f = lerp(brow * 0.95, end - 0.22, u)
        const wide = lerp(snout.width * 0.52, snout.tip[0] * 0.86, u) * (h.skull ? 0.92 : 0.8)
        return space(x * wide, lerp(-0.16, tipY - snout.tip[1] * 0.62, u) + up, f)
      }
      const down = way(x * 0.06, -1, 0.06)
      tooth(place(0.86, 0), down, 0.34 * h.fangs * r, 0.07 * r, head, -0.14)
      for (let i = 0; i < teeth; i++)
        tooth(place(0.1 + (i / teeth) * 0.68, 0.02), down, (0.11 + 0.05 * ((i * 7) % 3)) * h.fangs * r, 0.05 * r, head)
      for (let i = 0; i < 3; i++)
        tooth(
          space(x * snout.tip[0] * (0.2 + i * 0.24), tipY - snout.tip[1] * 0.66, end - 0.1 - i * 0.05),
          down,
          0.1 * h.fangs * r,
          0.034 * r,
          head,
        )
      const lower = (u: number) =>
        space(
          x * lerp(snout.width * 0.5, snout.tip[0] * 0.7, u) * 0.86,
          lerp(jawTop + 0.05, jy + depth * 0.32, u),
          lerp(brow * 0.9, jawEnd - 0.14, u),
        )
      tooth(lower(0.94), way(x * 0.1, 1, 0.1), 0.26 * h.fangs * r, 0.06 * r, jaw, -0.1)
      for (let i = 0; i < teeth - 1; i++) tooth(lower(0.16 + (i / teeth) * 0.68), way(0, 1, 0), 0.11 * h.fangs * r, 0.042 * r, jaw)
    }
  }
  if (h.tusks > 0)
    for (const x of [-1, 1]) {
      const a = space(x * snout.tip[0] * 0.9, jy + depth * 0.2, jawEnd - 0.28)
      const l = 0.62 * h.tusks
      s.spike(
        curve(
          [
            a,
            a.clone().add(space(x * 0.3 * l, 0.1 * l, 0.26 * l).sub(space(0, 0, 0))),
            a.clone().add(space(x * 0.42 * l, 0.62 * l, 0.3 * l).sub(space(0, 0, 0))),
            a.clone().add(space(x * 0.24 * l, 1.0 * l, 0.1 * l).sub(space(0, 0, 0))),
          ],
          9,
        ),
        (u) => 0.1 * r * (1 - u * 0.92),
        ivory,
        jaw,
      )
    }

  // --- nose ---
  const dark = rgb(h.noseColor ?? '#1a1416')
  const tip = space(0, tipY + snout.tip[1] * 0.42, end + 0.0)
  if (h.nose === 'pad' && !h.skull) {
    s.body(
      [
        oval(tip, [snout.tip[0] * 0.5 * r, snout.tip[1] * 0.36 * r, snout.tip[1] * 0.42 * r], head, {
          blend: 0.01 * r,
          pitch: -h.hang - 12,
        }),
      ],
      cell * 0.8,
      { color: () => dark, roughness: 0.28, pattern: 'skin' },
    )
  } else if (h.nose === 'disc' && !h.skull) {
    const c = space(0, tipY + 0.02, end + 0.02)
    s.body([oval(c, [snout.tip[0] * 0.96 * r, snout.tip[1] * 0.92 * r, 0.1 * r], head, { blend: 0.01 * r, pitch: -h.hang })], cell * 0.8, {
      color: () => mixRgb(dark, GUM, 0.35),
      roughness: 0.4,
      pattern: 'skin',
    })
    for (const x of [-1, 1])
      s.body(
        [oval(space(x * snout.tip[0] * 0.36, tipY + 0.04, end + 0.1), [0.07 * r, 0.1 * r, 0.05 * r], head, { blend: 0.01 * r })],
        cell * 0.7,
        { color: () => [0.02, 0.01, 0.01], roughness: 0.7, pattern: 'skin' },
      )
  } else if (h.nose === 'soft' && !h.skull) {
    for (const x of [-1, 1])
      s.body(
        [
          oval(space(x * snout.tip[0] * 0.62, tipY + snout.tip[1] * 0.3, end - 0.02), [0.07 * r, 0.09 * r, 0.1 * r], head, {
            blend: 0.01 * r,
          }),
        ],
        cell * 0.7,
        { color: () => dark, roughness: 0.4, pattern: 'skin' },
      )
  }

  // --- eyes ---
  const iris = rgb(h.eyes.color ?? '#c98a2a')
  const size = h.eyes.size ?? 1
  sockets.forEach((e, i) => {
    const skin = s.frame.has(e.x < 0 ? 'eyeL' : 'eyeR') && i < 2 ? s.bone(e.x < 0 ? 'eyeL' : 'eyeR') : head
    if (h.skull) {
      // A light far back in the socket.
      const c = e.at.clone().addScaledVector(e.face, -0.05 * r)
      s.body([oval(c, [0.085 * e.k * r * size, 0.085 * e.k * r * size, 0.085 * e.k * r * size], skin, { blend: 0.001 })], 0.04 * r, {
        color: () => iris,
        roughness: 0.3,
        pattern: 'plain',
        glow: () => h.eyes.glow ?? 5,
      })
      return
    }
    s.eye(
      e.at.clone(),
      e.face,
      {
        width: 0.36 * size * e.k * r,
        height: 0.3 * size * e.k * r,
        tilt: (h.eyes.tilt ?? 0) * DEG * e.x,
        iris,
        pupil: h.eyes.pupil,
        glow: h.eyes.glow ?? 0,
        white: h.eyes.white ? rgb('#e9e4d8') : null,
        lift: 0.012 * r,
        angry: h.eyes.angry ?? 0,
      },
      skin,
      surface,
    )
  })

  // --- ears ---
  if (h.ears.kind !== 'none')
    for (const x of [-1, 1]) {
      const bone2 = s.bone(x < 0 ? 'earL' : 'earR')
      ear(s, h, x, space, r, bone2, coat, surface)
    }

  // --- horns ---
  for (const d of h.horns ?? []) horns(s, d, space, r, head, W, surface)

  // --- beard and cheek fur ---
  const back = way(0, -0.35, -1)
  if (h.ruff > 0 && !h.skull) {
    const n = Math.round(5 * Math.sqrt(s.detail)) + 1
    for (const x of [-1, 1])
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1)
        const p = space(x * lerp(0.74, 0.5, u) * W, lerp(0.3, -0.42, u), lerp(0.28, 0.5, u))
        const nrm = s.settle(p, -0.01 * r, surface)
        const c = coat.color(p, nrm)
        const dir = back
          .clone()
          .addScaledVector(nrm, 0.62)
          .add(new Vector3(0, -0.25 * u, 0))
          .normalize()
        s.tuft(p, dir, nrm, (0.5 + 0.3 * Math.sin(u * Math.PI)) * h.ruff * r, 0.34 * r, [c, scaleRgb(c, 1.12) as Rgb], head, {
          droop: 0.12,
        })
      }
  }
  if (h.beard > 0) {
    const n = 5
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) - 0.5
      const p = space(u * 0.3, jy - depth * 0.9, jawEnd - 0.3 - Math.abs(u) * 0.2)
      const c = coat.color(p, new Vector3(0, -1, 0))
      s.tuft(
        p,
        way(u * 0.4, -1, -0.12).normalize(),
        way(0, 0, 1),
        (0.9 - Math.abs(u) * 0.7) * h.beard * r,
        0.22 * r,
        [c, scaleRgb(c, 0.7) as Rgb],
        jaw,
        { curl: -0.1, rows: 5 },
      )
    }
  }
  return { space, surface, r }
}

function ear(s: Sculptor, h: HeadShape, x: number, space: HeadSpace, r: number, skin: Skin, coat: Coat, surface: Sdf) {
  const e = h.ears
  const m = s.mesh
  const root = space(x * 0.46 * h.width, 0.78, 0.12)
  s.settle(root, -0.06 * r, surface)
  const o = e.out * DEG
  const at0 = space(0, 0, 0)
  const dirOf = (a: number, b: number, c: number) => space(a, b, c).sub(at0).normalize()
  const long = e.kind === 'long' ? 1.9 : e.kind === 'leaf' ? 1.25 : e.kind === 'round' ? 0.62 : e.kind === 'flop' ? 1.15 : 0.95
  const wide = e.kind === 'long' ? 0.42 : e.kind === 'leaf' ? 0.5 : e.kind === 'round' ? 0.66 : e.kind === 'flop' ? 0.52 : 0.62
  const up = dirOf(x * Math.sin(o), Math.cos(o), e.kind === 'leaf' || e.kind === 'long' ? -0.18 : 0.02)
  const front = dirOf(x * 0.42, 0.05, 1)
  front.addScaledVector(up, -front.dot(up)).normalize()
  const side = new Vector3().crossVectors(up, front).normalize()
  const outside = coat.color(root, new Vector3(0, 1, 0)) as Rgb
  const inside = mixRgb(outside, rgb('#c08a80'), 0.55)
  const L = long * e.size * r
  const Wd = wide * e.size * r
  const p = new Vector3()
  const shape = (t: number) =>
    e.kind === 'round'
      ? Math.sqrt(Math.max(0, 1 - (t * 1.02 - 0.1) ** 2 * 1.2))
      : e.kind === 'leaf' || e.kind === 'long'
        ? Math.sin(Math.min(1, t * 1.15 + 0.16) * Math.PI) ** 0.7 * 0.9 + 0.08 * (1 - t)
        : e.kind === 'flop'
          ? Math.sin((0.2 + t * 0.78) * Math.PI) ** 0.5
          : (1 - t) ** 0.72
  const bend = e.kind === 'flop'
  const across = dirOf(x, 0, 0)
  const rise = dirOf(0, 1, 0)
  const ahead = dirOf(0, 0, 1)
  const cols = 6
  const rows = Math.max(4, Math.round(6 * Math.sqrt(s.detail)))
  for (const inner of [false, true]) {
    const start = m.count
    const first = m.index.length
    m.grid(
      cols,
      rows,
      (u, t) => {
        const a = (u - 0.5) * 2
        const w = shape(t) * Wd * 0.5
        // A cupped sheet: edges curl toward the front.
        if (bend) {
          // Rises a little, then hangs beside the cheek.
          p.copy(root)
            .addScaledVector(across, L * (0.42 * Math.sin(Math.min(1, t * 1.7) * Math.PI * 0.5) - 0.06 * t) + (inner ? -0.03 : 0.02) * r)
            .addScaledVector(rise, L * (0.14 * Math.sin(Math.min(1, t * 2.4) * Math.PI) - Math.max(0, t - 0.12) * 1.02))
            .addScaledVector(ahead, a * w + 0.1 * L * t)
        } else
          p.copy(root)
            .addScaledVector(up, L * t)
            .addScaledVector(side, a * w)
            .addScaledVector(front, (a * a * 0.5 - 0.42) * w + (inner ? 0.05 : -0.02) * r * (1 - t))
        if (e.kind === 'torn' && t > 0.4 && t < 0.62 && a > 0.4) p.addScaledVector(side, -w * 0.45)
        const c = inner ? mixRgb(inside, outside, Math.abs(a) ** 3 * 0.8) : mixRgb(outside, scaleRgb(outside, 0.6), t * 0.7)
        return m.vertex(p, u, t, paint(c, { roughness: 0.85, pattern: inner ? 'skin' : 'fur', thin: 0.35 }), skin)
      },
      inner,
    )
    m.smooth(start, first)
  }
}

/** Horns and antlers, always in pairs unless they grow from the middle. */
export function horns(s: Sculptor, d: HornDef, space: HeadSpace, r: number, skin: Skin, W: number, surface: Sdf) {
  const k = d.length ?? 1
  const thick = d.thick ?? 1
  const base = rgb(d.color ?? '#4a3c30')
  const tip = rgb(d.tip ?? '#cdbb98')
  const at0 = space(0, 0, 0)
  const dir = (a: number, b: number, c: number) => space(a, b, c).sub(at0)
  const horn = (root: Vector3, points: [number, number, number][], x: number, rad: number, ridges: number, taper = 0.85) => {
    const path = curve(
      [root, ...points.map((q) => root.clone().add(dir(q[0] * x * k, q[1] * k, q[2] * k)))],
      Math.round(16 * Math.sqrt(s.detail)),
    )
    s.spike(
      path,
      (t) => rad * thick * r * (1 - t) ** taper * (1 + (ridges ? 0.09 * Math.sin(t * ridges * Math.PI * 2) * (1 - t) : 0)) + 0.004 * r,
      (t) =>
        paint(mixRgb(base, tip, smoothstep(0.35, 1, t)), { roughness: 0.5, pattern: 'bone', glow: (d.glow ?? 0) * smoothstep(0.55, 1, t) }),
      skin,
      { sides: 9, smooth: 80 },
    )
  }
  const pair = (rx: number, ry: number, rf: number, points: [number, number, number][], rad: number, ridges: number, taper?: number) => {
    for (const x of [-1, 1]) {
      const root = space(x * rx * W, ry, rf)
      s.settle(root, -0.08 * r, surface)
      horn(root, points, x, rad, ridges, taper)
    }
  }
  switch (d.kind) {
    case 'spike':
      pair(
        0.34,
        0.8,
        0.5,
        [
          [0.08, 0.6, -0.12],
          [0.12, 1.25, -0.4],
        ],
        0.16,
        0,
      )
      break
    case 'bull':
      pair(
        0.6,
        0.66,
        0.3,
        [
          [0.6, 0.04, 0.02],
          [1.12, 0.3, 0.16],
          [1.22, 0.86, 0.3],
        ],
        0.2,
        0,
      )
      break
    case 'goat':
      pair(
        0.26,
        0.86,
        0.46,
        [
          [0.1, 0.62, -0.2],
          [0.3, 1.12, -0.66],
          [0.62, 1.34, -1.24],
        ],
        0.17,
        9,
      )
      break
    case 'ibex':
      pair(
        0.26,
        0.86,
        0.5,
        [
          [0.14, 0.86, -0.12],
          [0.36, 1.62, -0.7],
          [0.56, 1.82, -1.6],
          [0.66, 1.42, -2.3],
        ],
        0.2,
        13,
      )
      break
    case 'ram':
      pair(
        0.42,
        0.78,
        0.36,
        [
          [0.5, 0.42, -0.36],
          [0.94, 0.1, -0.76],
          [1.1, -0.62, -0.5],
          [1.06, -0.86, 0.1],
          [1.2, -0.52, 0.44],
          [1.42, -0.24, 0.34],
        ],
        0.3,
        14,
        0.7,
      )
      break
    case 'nose': {
      const root = space(0, 0.3, 1.4)
      s.settle(root, -0.1 * r, surface)
      horn(
        root,
        [
          [0, 0.5, 0.1],
          [0, 1.02, -0.14],
        ],
        1,
        0.22,
        0,
      )
      break
    }
    case 'crown':
      for (let i = 0; i < 7; i++) {
        const a = ((i - 3) / 3) * 1.5
        const root = space(Math.sin(a) * 0.6 * W, 0.74 + 0.12 * Math.cos(a), 0.3 + Math.cos(a) * 0.3)
        s.settle(root, -0.06 * r, surface)
        horn(
          root,
          [
            [Math.sin(a) * 0.3, 0.46, 0.02],
            [Math.sin(a) * 0.42, 0.95 - Math.abs(a) * 0.25, -0.12],
          ],
          1,
          0.11,
          0,
        )
      }
      break
    case 'branch':
    case 'antler': {
      const wild = d.kind === 'branch'
      for (const x of [-1, 1]) {
        const root = space(x * 0.3 * W, 0.84, 0.28)
        s.settle(root, -0.08 * r, surface)
        const beam: [number, number, number][] = wild
          ? [
              [0.34, 0.6, -0.3],
              [0.9, 1.3, -0.34],
              [1.0, 2.1, -0.02],
              [1.5, 2.9, -0.3],
            ]
          : [
              [0.3, 0.5, -0.42],
              [0.92, 1.12, -0.66],
              [1.24, 1.9, -0.3],
              [1.02, 2.62, 0.3],
            ]
        const main = curve([root, ...beam.map((q) => root.clone().add(dir(q[0] * x * k, q[1] * k, q[2] * k)))], 22)
        const hue = (t: number) =>
          paint(mixRgb(base, tip, smoothstep(0.3, 1, t)), { roughness: 0.6, pattern: 'bone', glow: (d.glow ?? 0) * smoothstep(0.6, 1, t) })
        s.spike(main, (t) => (0.13 * (1 - t * 0.86) + (t < 0.05 ? 0.05 : 0)) * thick * r, hue, skin, { sides: 7, smooth: 80 })
        const tine = (t: number, to: [number, number, number], l: number) => {
          const p = main[Math.round(t * 22)]
          const e = dir(to[0] * x, to[1], to[2]).normalize()
          const up = dir(0, 1, 0).normalize()
          s.spike(
            curve(
              [
                p.clone(),
                p.clone().addScaledVector(e, l * 0.5 * k * r),
                p
                  .clone()
                  .addScaledVector(e, l * 0.86 * k * r)
                  .addScaledVector(up, l * 0.34 * k * r),
              ],
              7,
            ),
            (u) => 0.085 * (1 - t * 0.4) * thick * r * (1 - u * 0.9),
            hue,
            skin,
            { sides: 6, smooth: 80 },
          )
        }
        tine(0.09, [0.1, 0.35, 1], 0.85)
        tine(0.36, [0.25, 0.5, 1], 0.7)
        tine(0.6, wild ? [1, 0.5, 0.2] : [-0.1, 0.9, 0.9], 0.8)
        tine(0.78, wild ? [-0.6, 1, 0.1] : [-0.5, 1, -0.3], 0.66)
        if (wild) {
          tine(0.48, [0.2, 0.7, -1], 0.7)
          tine(0.9, [1, 0.6, 0.5], 0.5)
        }
      }
      break
    }
  }
}
