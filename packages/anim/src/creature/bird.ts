import { DEG, lerp, smoothstep, TAU } from '@gf/core'
import { Vector3 } from 'three'
import { mixRgb, paint, rgb, type Skin, scaleRgb } from '../model/mesh.ts'
import { headBones } from './beast.ts'
import { coatOf } from './coat.ts'
import { horns, sculptHead } from './head.ts'
import type { LegPlan, Plan } from './plan.ts'
import type { Full } from './resolve.ts'
import { type Coat, cone, curve, Frame, type Lump, oval, type Rgb, Sculptor } from './sculpt.ts'
import { addWings, wingFrame } from './wings.ts'

const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const UP = V(0, 1, 0)

/** Birds, and bats when the beak is left out. They are modelled level, as they fly. */
export function buildBird(def: Full, detail: number): Plan {
  const b = def.bird
  const S = def.size
  const beaked = b.beak.length > 0
  const bw = b.body[0] * S
  const bh = b.body[1] * S
  const bl = b.body[2] * S
  const yb = b.legs * S + bh * 0.8

  // --- bones ---
  const f = new Frame()
  f.add('hips', null, [0, yb, 0.16 * bl])
  f.add('chest', 'hips', [0, yb + 0.04 * bh, -0.3 * bl])
  const nl = b.neck * S
  const way = (deg: number) => V(0, Math.sin(deg * DEG), -Math.cos(deg * DEG))
  const n0 = V(0, yb + 0.22 * bh, -0.72 * bl)
  const n1 = n0.clone().addScaledVector(way(beaked ? 34 : 18), nl * 0.5)
  const joint = n1.clone().addScaledVector(way(beaked ? 24 : 12), nl * 0.5)
  f.add('neck1', 'chest', n0)
  f.add('neck2', 'neck1', n1)
  f.add('head', 'neck2', joint)
  const r = (beaked ? b.head : def.head.size) * S
  if (beaked) {
    f.add('jaw', 'head', joint.clone().add(V(0, -0.12 * r, -0.72 * r)))
    f.add('eyeL', 'head', joint.clone().add(V(-0.72 * r, 0.3 * r, -0.72 * r)))
    f.add('eyeR', 'head', joint.clone().add(V(0.72 * r, 0.3 * r, -0.72 * r)))
  } else headBones(f, def, joint, r)

  const legs: LegPlan[] = []
  const joints: Vector3[][] = []
  const zl = beaked ? 0.02 * S : 0.5 * bl
  for (const side of [-1, 1] as const) {
    const n = side < 0 ? 'L' : 'R'
    const pts = [
      V(side * 0.42 * bw, yb - 0.25 * bh, zl + 0.08 * S),
      V(side * 0.62 * bw, yb - 0.85 * bh, zl - 0.06 * S),
      V(side * 0.5 * bw, b.legs * S * 0.52, zl + 0.09 * S),
      V(side * 0.5 * bw, 0.04 * S, zl),
    ]
    joints.push(pts)
    let up = 'hips'
    const bones = ['A', 'B', 'C', 'D'].map((c, i) => {
      const at = f.add(`hind${n}${c}`, up, pts[i])
      up = `hind${n}${c}`
      return at
    })
    legs.push({ id: `hind${n}`, side, row: 0, bones, style: 'dog', home: V(pts[3].x, 0, pts[3].z), ankle: pts[3], bend: 1 })
  }
  const t0 = V(0, yb + 0.16 * bh, 0.8 * bl)
  f.add('tail1', 'hips', t0)
  const half = def.wings ? def.wings.span * bl : 0
  wingFrame(f, def.wings, V(0.66 * bw, yb + 0.42 * bh, -0.5 * bl), 'chest', half)

  const s = new Sculptor(f, def.seed, detail, f.names.length)
  const coat = coatOf(def.coat, S, (p) => (beaked ? 0 : smoothstep(0.9 * r, 1.7 * r, joint.z - p.z)))
  const plume: Coat = beaked ? { ...coat, pattern: 'plain', roughness: 0.5 } : coat
  const chest = s.bone('chest')
  const hips = s.bone('hips')

  // --- body ---
  const both: Skin = [
    [f.id('chest'), 0.5],
    [f.id('hips'), 0.5],
  ]
  const lumps: Lump[] = [
    oval([0, yb - 0.04 * bh, -0.4 * bl], [bw * 0.95, bh * 0.98, 0.56 * bl], chest, { blend: 0.1 * S }),
    oval([0, yb, -0.02 * bl], [bw, bh, 0.62 * bl], both, { blend: 0.1 * S }),
    oval([0, yb + 0.06 * bh, 0.46 * bl], [bw * 0.66, bh * 0.62, 0.5 * bl], hips, { blend: 0.1 * S }),
    cone(n0.clone().add(V(0, -0.12 * bh, 0.2 * bl)), bh * 0.82, n1, lerp(bh * 0.7, r, 0.5), s.bone('neck1'), {
      blend: 0.08 * S,
      wide: Math.min(1, bw / bh),
    }),
    cone(n1, lerp(bh * 0.7, r, 0.5), joint, r * 0.92, s.bone('neck2'), { blend: 0.05 * S }),
  ]
  for (const [i, side] of [-1, 1].entries()) {
    const [hip, knee, hock] = joints[i]
    const n = side < 0 ? 'L' : 'R'
    lumps.push(
      cone(hip, 0.42 * bw, knee, 0.27 * bw, s.bone(`hind${n}A`), { blend: 0.05 * S }),
      cone(knee, 0.27 * bw, knee.clone().lerp(hock, 0.72), 0.11 * bw, s.bone(`hind${n}B`), { blend: 0.03 * S }),
    )
  }
  const surface = s.body(lumps, 0.034 * S, plume)

  // --- head ---
  const shade = () => 0.86 + 0.3 * s.rng.float()
  let mouth: Vector3
  let brow: Vector3
  if (beaked) {
    const at = (x: number, y: number, fwd: number) => V(joint.x + x * r, joint.y + y * r, joint.z - fwd * r)
    const skull = s.body(
      [
        oval(at(0, 0.16, 0.4), [0.86 * r, 0.86 * r, 1.02 * r], s.bone('head'), { blend: 0.2 * r }),
        cone(at(0, 0.02, 0.9), 0.55 * r, at(0, -0.04, 1.36), 0.36 * r, s.bone('head'), { blend: 0.35 * r }),
      ],
      0.15 * r,
      plume,
    )
    const l = b.beak.length
    const k = b.beak.thick
    const ink = rgb(b.beak.color)
    const horn = (t: number) => paint(mixRgb(ink, scaleRgb(ink, 1.7), t), { roughness: 0.32, pattern: 'bone' })
    s.spike(
      curve(
        [
          at(0, 0.05, 1.02),
          at(0, 0.08, 1.02 + l * 0.45),
          at(0, -0.02 - b.beak.hook * 0.35, 1.02 + l * 0.86),
          at(0, -0.1 - b.beak.hook, 1.02 + l),
        ],
        8,
      ),
      (t) => k * r * (1 - t) ** 0.62 + 0.004 * r,
      horn,
      s.bone('head'),
      { flat: 1.15, facing: UP, sides: 8 },
    )
    s.spike(
      curve([at(0, -0.16, 1.0), at(0, -0.17, 1.0 + l * 0.5), at(0, -0.12, 1.0 + l * 0.86)], 6),
      (t) => k * 0.62 * r * (1 - t) ** 0.6 + 0.004 * r,
      horn,
      s.bone('jaw'),
      { flat: 0.7, facing: UP, sides: 8 },
    )
    const iris = rgb(def.head.eyes.color ?? '#3a2a1c')
    for (const x of [-1, 1])
      s.eye(
        at(x * 0.72, 0.3, 0.72),
        V(x, 0.08, -0.42).normalize(),
        {
          width: 0.4 * r * (def.head.eyes.size ?? 1),
          height: 0.4 * r * (def.head.eyes.size ?? 1),
          iris,
          lift: 0.014 * r,
          glow: def.head.eyes.glow ?? 0,
          size: 0.9,
        },
        s.bone(x < 0 ? 'eyeL' : 'eyeR'),
        skull,
      )
    // Shaggy throat and nape.
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU
      const out = V(Math.sin(a), Math.cos(a), 0)
      const p = n1.clone().lerp(joint, 0.4).addScaledVector(out, r)
      const n = s.settle(p, -0.02 * r, surface)
      const c = scaleRgb(plume.color(p, n), shade()) as Rgb
      s.tuft(p, V(out.x * 0.35, out.y * 0.35 - 0.3, 1).normalize(), n, 1.15 * r, 0.62 * r, [c, scaleRgb(c, 1.25) as Rgb], s.skinAt(p), {
        pattern: 'plain',
        rough: 0.5,
        thick: 0.08 * r,
        rows: 3,
      })
    }
    for (let i = 0; i < Math.round(b.crest * 5); i++) {
      const u = i / Math.max(1, Math.round(b.crest * 5) - 1)
      const p = at(0, 0.98, 0.7 - u * 0.7)
      const c = plume.color(p, UP)
      s.tuft(
        p,
        V(0, 0.8, 0.7 + u * 0.4).normalize(),
        V(1, 0, 0),
        b.crest * r * (1.3 - u * 0.4),
        0.34 * r,
        [c, scaleRgb(c, 1.6) as Rgb],
        s.bone('head'),
        { pattern: 'plain', rough: 0.5 },
      )
    }
    mouth = at(0, -0.1, 1.02 + l)
    brow = at(0, 0.95, 0.3)
  } else {
    const head = sculptHead(s, joint, def.head, S, coat)
    for (const h of def.horns) horns(s, h, head.space, head.r, s.bone('head'), def.head.width, head.surface)
    mouth = head.space(0, -0.1, 0.98 + def.head.snout.length * 0.95)
    brow = head.space(0, 0.98, 0.35)
    // A collar of fur.
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 11; i++) {
        const a = ((i + j * 0.5) / 11) * TAU
        const out = V(Math.sin(a), Math.cos(a), 0)
        const p = n0
          .clone()
          .lerp(joint, 0.55 - j * 0.4)
          .addScaledVector(out, 0.2 * S)
        const n = s.settle(p, -0.008 * S, surface)
        const c = scaleRgb(coat.color(p, n), shade()) as Rgb
        s.tuft(p, V(out.x * 0.6, out.y * 0.6, 1).normalize(), n, 0.17 * S, 0.085 * S, [c, scaleRgb(c, 1.2) as Rgb], s.skinAt(p), {
          curl: -0.1,
          thick: 0.012 * S,
        })
      }
  }

  // --- feathers on the back and tail ---
  if (beaked) {
    const rows = 5
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < 5; i++) {
        const x = ((i + (j % 2) * 0.5) / 4.5 - 0.5) * 1.7
        const p = V(x * bw, yb + bh * 1.2, lerp(-0.6, 0.62, j / (rows - 1)) * bl)
        const n = s.settle(p, -0.006 * S, surface)
        const c = scaleRgb(plume.color(p, n), shade()) as Rgb
        s.tuft(p, V(x * 0.05, -0.1, 1).normalize(), n, 0.52 * bl, 0.36 * bw * 1.6, [c, scaleRgb(c, 1.3) as Rgb], s.skinAt(p), {
          pattern: 'plain',
          rough: 0.48,
          thick: 0.05 * bw,
          rows: 3,
          full: 0.55,
        })
      }
  }
  const long = b.tail * S
  if (long > 0) {
    const quills = beaked ? 9 : 5
    const wing = def.wings
    const c0 = beaked && wing ? rgb(wing.color) : plume.color(t0, UP)
    const c1 = beaked && wing ? rgb(wing.tip) : c0
    for (let i = 0; i < quills; i++) {
      const u = (i / (quills - 1)) * 2 - 1
      const a = u * 24 * DEG
      const c = scaleRgb(c0, shade()) as Rgb
      s.tuft(
        t0.clone().add(V(u * 0.24 * bw, (1 - Math.abs(u)) * 0.05 * bh, -0.05 * S)),
        V(Math.sin(a), -0.04, Math.cos(a)),
        UP,
        long * (1 - 0.14 * u * u),
        0.12 * S,
        [c, mixRgb(c, c1, 0.8)],
        s.bone('tail1'),
        { pattern: 'plain', rough: 0.52, full: 0.7, thick: 0.006 * S, rows: 5, thin: 0.2 },
      )
    }
  }

  // --- feet ---
  const claw = paint(rgb(beaked ? b.beak.color : '#2a2222'), { roughness: 0.45, pattern: 'scale' })
  for (const [i, side] of [-1, 1].entries()) {
    const [, knee, hock, foot] = joints[i]
    const n = side < 0 ? 'L' : 'R'
    const thin = 0.021 * S
    s.spike([knee.clone().lerp(hock, 0.6), hock], () => thin, claw, s.bone(`hind${n}B`), { sides: 6 })
    s.spike([hock, hock.clone().lerp(foot, 0.5), foot], (t) => thin * lerp(1.15, 0.95, t), claw, s.bone(`hind${n}C`), { sides: 6 })
    const D = s.bone(`hind${n}D`)
    for (const [deg, k] of [
      [-32, 0.9],
      [0, 1.1],
      [32, 0.9],
      [178, 0.75],
    ]) {
      const e = V(Math.sin(deg * DEG), 0, -Math.cos(deg * DEG))
      const l = 0.15 * S * k * (beaked ? 1 : 0.6)
      s.spike(
        curve(
          [
            foot,
            foot
              .clone()
              .addScaledVector(e, l * 0.4)
              .setY(0.028 * S),
            foot
              .clone()
              .addScaledVector(e, l * 0.85)
              .setY(0.022 * S),
            foot
              .clone()
              .addScaledVector(e, l * 1.15)
              .setY(0.002 * S),
          ],
          7,
        ),
        (t) => thin * 0.85 * (1 - t) ** 0.5 + 0.0004,
        claw,
        D,
        { sides: 6 },
      )
    }
  }
  const wings = addWings(s, def.wings, half, plume, { at: V(bw * 0.7, yb - 0.1 * bh, 0.7 * bl), skin: hips })

  const id = (n: string) => f.id(n)
  const tilt = beaked ? 30 : 0
  const headUp = (Math.sin(tilt * DEG) * (0.16 * bl - joint.z) + Math.cos(tilt * DEG) * (brow.y - yb)) as number
  return {
    kind: 'bird',
    size: S,
    legLength: yb - 0.25 * bh,
    height: yb + headUp,
    frame: f,
    mesh: s.mesh,
    sheets: s.sheets.sheets,
    boneCount: s.sheets.boneCount,
    colliders: [],
    root: id('hips'),
    spine: [id('chest')],
    neck: [id('neck1'), id('neck2')],
    head: id('head'),
    jaw: id('jaw'),
    gape: beaked ? 24 : 40,
    tail: [id('tail1')],
    legs,
    wings,
    ears: f.has('earL') && def.head.ears.kind !== 'none' ? [id('earL'), id('earR')] : [],
    eyes: [id('eyeL'), id('eyeR')],
    spacing: 0,
    belly: bh * 0.95,
    side: bw * 0.95,
    tilt,
    sockets: [
      { name: 'head', bone: id('head'), at: brow.clone().sub(joint) },
      { name: 'eyes', bone: id('head'), at: V(0, 0.3 * r, -0.9 * r) },
      { name: 'mouth', bone: id('head'), at: mouth.clone().sub(joint) },
      { name: 'back', bone: id('chest'), at: V(0, bh, 0) },
      { name: 'hip', bone: id('hips'), at: V(-bw, 0, 0) },
      { name: 'chest', bone: id('chest'), at: V(0, -bh * 0.4, -bl * 0.4) },
      { name: 'handL', bone: legs[0].bones[3], at: V(0, -0.03 * S, 0) },
      { name: 'handR', bone: legs[1].bones[3], at: V(0, -0.03 * S, 0) },
      { name: 'footL', bone: legs[0].bones[3], at: V(0, -0.04 * S, 0) },
      { name: 'footR', bone: legs[1].bones[3], at: V(0, -0.04 * S, 0) },
      { name: 'tail', bone: id('tail1'), at: V(0, 0, long) },
    ],
  }
}
