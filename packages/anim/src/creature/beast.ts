import { clamp, DEG, lerp, smoothstep, TAU } from '@gf/core'
import { Vector3 } from 'three'
import { mixRgb, paint, rgb, type Skin, scaleRgb } from '../model/mesh.ts'
import type { Sdf } from '../model/sdf.ts'
import { FEEL, sheetSkin } from '../model/sheet.ts'
import type { BodyCollider } from '../rig/cloth.ts'
import { coatOf } from './coat.ts'
import type { BeastShape } from './define.ts'
import { horns, sculptHead } from './head.ts'
import { coreGlow, ribbon } from './parts.ts'
import type { LegPlan, Plan } from './plan.ts'
import type { Full } from './resolve.ts'
import { type Coat, cone, curve, Frame, type Lump, oval, type P3, type Rgb, Sculptor } from './sculpt.ts'
import { addWings, wingFrame } from './wings.ts'

const V = (x: number, y: number, z: number) => new Vector3(x, y, z)

/** Four-legged animals, from a hare to a dragon. */
export function buildBeast(def: Full, detail: number): Plan {
  const b = def.beast
  const S = def.size
  const L = b.length * S
  const F = -L / 2
  const H = L / 2
  const { legs, neck, tail } = b
  const yc = S * (0.985 - b.chest[1])
  const yh = S * (0.965 - b.hips[1])
  const ym = lerp(yc, yh, 0.5) + b.arch * S + (lerp(b.chest[1], b.hips[1], 0.5) - b.waist[1]) * S * 0.55

  // --- bones ---
  const f = new Frame()
  f.add('hips', null, [0, yh, H * 0.8])
  f.add('spine', 'hips', [0, ym, H * 0.18])
  f.add('chest', 'spine', [0, yc, F * 0.52])
  const nl = neck.length * S
  const rise = neck.rise * DEG
  const n0 = V(0, yc + 0.42 * b.chest[1] * S, F - 0.02 * S)
  const dir = (a: number) => V(0, Math.sin(a), -Math.cos(a))
  const n1 = n0.clone().addScaledVector(dir(rise * 0.86), nl * 0.5)
  const joint = n1.clone().addScaledVector(dir(rise * 1.12), nl * 0.5)
  f.add('neck1', 'chest', n0)
  f.add('neck2', 'neck1', n1)
  f.add('head', 'neck2', joint)
  const hr = def.head.size * S
  headBones(f, def, joint, hr)

  const paw = legs.foot === 'paw' || legs.foot === 'claw' || legs.foot === 'pad'
  const sole = (paw ? 0.05 : 0.075) * S * lerp(1, legs.size, 0.6)
  const sx = legs.stance * S
  const plans: LegPlan[] = []
  const joints: Record<string, Vector3[]> = {}
  for (const row of [0, 1])
    for (const side of [-1, 1] as const) {
      const fore = row === 0
      const id = `${fore ? 'fore' : 'hind'}${side < 0 ? 'L' : 'R'}`
      const pts = fore
        ? [
            V(0.86 * sx, lerp(legs.elbow * S, S, 0.44), F - 0.045 * S),
            V(1.02 * sx, legs.elbow * S, F + 0.085 * S),
            V(0.98 * sx, legs.wrist * S, F + 0.035 * S),
            V(0.96 * sx, sole, F + 0.02 * S),
          ]
        : [
            V(0.67 * sx, 0.8 * S, H - 0.05 * S),
            V(1.05 * sx, 1.02 * legs.elbow * S, H - 0.155 * S),
            V(0.92 * sx, legs.hock * S, H + 0.075 * S),
            V(0.92 * sx, sole, H + 0.02 * S),
          ]
      for (const p of pts) p.x *= side
      joints[id] = pts
      let up = fore ? 'chest' : 'hips'
      const bones = ['A', 'B', 'C', 'D'].map((c, i) => {
        const at = f.add(`${id}${c}`, up, pts[i])
        up = `${id}${c}`
        return at
      })
      plans.push({ id, side, row, bones, style: 'dog', home: V(pts[3].x, 0, pts[3].z), ankle: pts[3], bend: fore ? -1 : 1 })
    }

  const tl = tail.length * S
  const tn = tail.tip === 'scut' ? 2 : 7
  const t0 = V(0, yh + b.hips[1] * S * 0.42, H * 0.8 + 0.17 * L)
  const lift = tail.lift * DEG
  const tailPts: Vector3[] = []
  {
    const p = t0.clone()
    for (let i = 0; i <= tn; i++) {
      tailPts.push(p.clone())
      // Leaves level, then follows its lift.
      const a = lift * smoothstep(-0.2, 0.45, i / tn)
      p.add(V(0, Math.sin(a), Math.cos(a)).multiplyScalar(tl / tn))
    }
  }
  const tails = f.chain('tail', 'hips', tailPts.slice(0, tn))
  const half = def.wings ? (def.wings.span * L) / 2 : 0
  wingFrame(f, def.wings, V(b.chest[0] * S * 0.5, yc + b.chest[1] * S * 0.62, F * 0.66), 'chest', half)

  const s = new Sculptor(f, def.seed, detail, f.names.length)

  // --- paint ---
  const wrist = legs.wrist * S
  const coat = coatOf(
    def.coat,
    S,
    (p) => {
      const leg = smoothstep(wrist * 1.7, wrist * 0.8, p.y) * (p.z > joint.z ? 1 : 0)
      const ahead = (joint.z - p.z) / hr
      const muzzle = ahead > 0 && p.y > joint.y - hr * 3 ? smoothstep(1.1, 1.8, ahead) : 0
      const end = tl > 0.2 * S ? smoothstep(0.55, 0.9, (p.z - t0.z) / tl) : 0
      return Math.max(leg, muzzle, end)
    },
    (p) => smoothstep(0.6 * S, 0.86 * S, p.y),
  )

  // --- trunk ---
  const chest = s.bone('chest')
  const spine = s.bone('spine')
  const hips = s.bone('hips')
  const q = legs.thick * S
  const m = legs.muscle
  const lumps: Lump[] = [
    oval([0, yc, F * 0.66], [b.chest[0] * S, b.chest[1] * S, 0.27 * L], chest, { blend: 0.1 * S }),
    oval(
      [0, lerp(yc, ym, 0.45), F * 0.16],
      [lerp(b.chest[0], b.waist[0], 0.4) * S, lerp(b.chest[1], b.waist[1], 0.55) * S, 0.25 * L],
      [
        [f.id('chest'), 0.55],
        [f.id('spine'), 0.45],
      ],
      { blend: 0.1 * S },
    ),
    oval([0, ym, H * 0.36], [b.waist[0] * S, b.waist[1] * S, 0.26 * L], spine, { blend: 0.1 * S }),
    oval([0, yh, H * 0.8], [b.hips[0] * S, b.hips[1] * S, 0.2 * L], hips, { blend: 0.09 * S, pitch: 14 }),
    // Breastbone, between the front legs.
    cone(
      [0, yc - b.chest[1] * S * 0.45, F * 0.98],
      0.36 * b.chest[0] * S + 0.02 * S,
      [0, yc - b.chest[1] * S * 0.72, F * 0.5],
      0.4 * b.chest[0] * S + 0.02 * S,
      chest,
      { blend: 0.08 * S },
    ),
  ]
  if (b.hump > 0)
    lumps.push(
      oval([0, yc + b.chest[1] * S * 0.62, F * 0.62], [b.chest[0] * S * 0.62, (0.4 * b.chest[1] + b.hump) * S, 0.17 * L], chest, {
        blend: 0.12 * S,
        pitch: -8,
      }),
    )

  // --- neck ---
  const nt0 = neck.thick[0] * S
  const nt1 = neck.thick[1] * S
  const nm = lerp(nt0, nt1, 0.55)
  lumps.push(
    cone(n0.clone().add(V(0, -nt0 * 0.35, 0.1 * S)), nt0 * 1.02, n1, nm, s.bone('neck1'), { blend: 0.09 * S, wide: 0.78 }),
    cone(n1, nm, joint, nt1, s.bone('neck2'), { blend: 0.06 * S, wide: 0.84 }),
  )

  // --- legs ---
  for (const side of [-1, 1] as const) {
    const n = side < 0 ? 'L' : 'R'
    const [a, k, c, d] = joints[`fore${n}`]
    const A = s.bone(`fore${n}A`)
    const B = s.bone(`fore${n}B`)
    const C = s.bone(`fore${n}C`)
    lumps.push(
      // Shoulder blade.
      oval(
        [side * b.chest[0] * S * 0.72, lerp(a.y, S, 0.42), F * 0.8 + 0.02 * S],
        [0.052 * q * (0.7 + 0.5 * m), 0.19 * S, 0.115 * q * (0.8 + 0.3 * m)],
        chest,
        { blend: 0.07 * S, pitch: 16 },
      ),
      cone(a, 0.078 * q * (0.8 + 0.25 * m), k, 0.056 * q, A, { blend: 0.05 * S }),
      cone(k, 0.055 * q * (0.85 + 0.2 * m), k.clone().lerp(c, 0.55), 0.036 * q, B, { blend: 0.022 * S }),
      cone(k.clone().lerp(c, 0.5), 0.037 * q, c, 0.033 * q, B, { blend: 0.02 * S }),
      cone(c, 0.034 * q, d, 0.029 * q, C, { blend: 0.018 * S }),
    )
    const [a2, k2, c2, d2] = joints[`hind${n}`]
    const A2 = s.bone(`hind${n}A`)
    const B2 = s.bone(`hind${n}B`)
    const C2 = s.bone(`hind${n}C`)
    lumps.push(
      oval(
        a2
          .clone()
          .lerp(k2, 0.3)
          .add(V(side * 0.01 * S, 0, 0.03 * S)),
        [0.075 * q * (0.75 + 0.35 * m), 0.17 * S, 0.125 * q * (0.8 + 0.3 * m)],
        A2,
        { blend: 0.07 * S, pitch: -14 },
      ),
      cone(a2.clone().lerp(k2, 0.35), 0.1 * q * (0.75 + 0.3 * m), k2, 0.06 * q, A2, { blend: 0.05 * S }),
      cone(k2, 0.058 * q * (0.85 + 0.2 * m), c2, 0.03 * q, B2, { blend: 0.025 * S }),
      // The tendon stands off behind the shin.
      cone(
        k2
          .clone()
          .lerp(c2, 0.35)
          .add(V(0, 0, 0.028 * q)),
        0.04 * q,
        c2.clone().add(V(0, 0.01 * S, 0.012 * q)),
        0.024 * q,
        B2,
        { blend: 0.02 * S },
      ),
      cone(c2, 0.033 * q, d2, 0.029 * q, C2, { blend: 0.018 * S }),
    )
  }

  // --- tail ---
  const tb = (i: number) => s.bone(tails[clamp(i, 0, tails.length - 1)])
  const bare = tail.tip === 'bare' || tail.tip === 'taper' || tail.tip === 'spikes' || tail.tip === 'club'
  const tr = (t: number) => tail.thick * S * (bare ? lerp(1, tail.tip === 'club' ? 0.55 : 0.12, t) : lerp(1, 0.5, t))
  for (let i = 0; i < tn; i++)
    lumps.push(cone(tailPts[i], tr(i / tn), tailPts[i + 1], tr((i + 1) / tn), tb(i), { blend: i === 0 ? 0.06 * S : 0.012 * S }))
  if (tail.tip === 'club')
    lumps.push(oval(tailPts[tn], [tail.thick * S * 1.9, tail.thick * S * 1.3, tail.thick * S * 1.9], tb(tn - 1), { blend: 0.03 * S }))

  if (b.wool > 0) wool(lumps, b, S, F, H, yc, yh, s)
  const surface = s.body(lumps, 0.0175 * S * (S < 0.5 ? 1.15 : 1), coat)

  // --- head, feet, and everything that grows on it ---
  const head = sculptHead(s, joint, def.head, S, coat)
  for (const h of def.horns) horns(s, h, head.space, head.r, s.bone('head'), def.head.width, head.surface)
  for (const p of plans) feet(s, joints[p.id][3], p, b, S, coat)
  tailEnd(s, tail, tailPts, tb, tr, coat, S)
  if (b.mane.kind !== 'none') mane(s, b, S, { F, H, n0, n1, joint, surface, coat, space: head.space })
  if (b.shag > 0) shag(s, b, S, { F, H, yc, joints, surface, coat })
  const wings = addWings(s, def.wings, half, coat, { at: V(b.waist[0] * S * 0.8, ym, H * 0.25), skin: spine })
  coreGlow(
    s,
    def,
    { chest: V(0, yc, F), brow: head.space(0, 0.62, 0.95), back: V(0, S, 0), belly: V(0, ym - b.waist[1] * S, 0) },
    S,
    surface,
  )

  // --- what cloth and hair collide with ---
  const id = (n: string) => f.id(n)
  const rel = (n: string, p: Vector3): P3 => {
    const a = f.pos(n)
    return [p.x - a.x, p.y - a.y, p.z - a.z]
  }
  const colliders: BodyCollider[] = [
    {
      group: 'torso',
      a: id('chest'),
      ao: rel('chest', V(0, yc, F * 0.7)),
      b: id('spine'),
      bo: rel('spine', V(0, ym, H * 0.3)),
      ra: Math.min(b.chest[0], b.chest[1]) * S * 1.05,
      rb: b.waist[0] * S * 1.05,
    },
    {
      group: 'torso',
      a: id('spine'),
      ao: rel('spine', V(0, ym, H * 0.3)),
      b: id('hips'),
      bo: rel('hips', V(0, yh, H * 0.9)),
      ra: b.waist[0] * S * 1.05,
      rb: b.hips[0] * S * 1.05,
    },
    { group: 'torso', a: id('neck1'), ao: [0, 0, 0], b: id('neck2'), bo: [0, 0, 0], ra: nt0 * 0.85, rb: nm * 0.9 },
    { group: 'head', a: id('neck2'), ao: [0, 0, 0], b: id('head'), bo: [0, 0, 0], ra: nm * 0.9, rb: nt1 },
  ] as BodyCollider[]
  for (const p of plans)
    colliders.push({
      group: 'legs',
      a: p.bones[0],
      ao: [0, 0, 0],
      b: p.bones[1],
      bo: [0, 0, 0],
      ra: 0.09 * q,
      rb: 0.06 * q,
    } as BodyCollider)

  const top = head.space(0, 0.98, 0.35)
  return {
    kind: 'beast',
    size: S,
    legLength: 0.8 * S,
    height: Math.max(S, top.y),
    frame: f,
    mesh: s.mesh,
    sheets: s.sheets.sheets,
    boneCount: s.sheets.boneCount,
    colliders,
    root: id('hips'),
    spine: [id('spine'), id('chest')],
    neck: [id('neck1'), id('neck2')],
    head: id('head'),
    jaw: id('jaw'),
    gape: def.head.skull ? 44 : 34,
    tail: tails.map(id),
    legs: plans,
    wings,
    ears: def.head.ears.kind === 'none' ? [] : [id('earL'), id('earR')],
    eyes: [id('eyeL'), id('eyeR')],
    spacing: 0,
    belly: Math.max(b.chest[1], b.hips[1]) * S * 0.96,
    side: Math.max(b.chest[0], b.hips[0]) * S * 0.94,
    sockets: [
      { name: 'head', bone: id('head'), at: top.clone().sub(joint) },
      { name: 'eyes', bone: id('head'), at: head.space(0, 0.3, 0.9).sub(joint) },
      { name: 'mouth', bone: id('head'), at: head.space(0, -0.1, 0.98 + def.head.snout.length * 0.95).sub(joint) },
      { name: 'back', bone: id('spine'), at: V(0, S - ym, 0) },
      { name: 'hip', bone: id('hips'), at: V(-b.hips[0] * S, 0, 0) },
      { name: 'chest', bone: id('chest'), at: V(0, 0, F * 0.6) },
      { name: 'handL', bone: plans[0].bones[3], at: V(0, -sole * 0.5, -0.05 * S) },
      { name: 'handR', bone: plans[1].bones[3], at: V(0, -sole * 0.5, -0.05 * S) },
      { name: 'footL', bone: plans[2].bones[3], at: V(0, -sole, 0) },
      { name: 'footR', bone: plans[3].bones[3], at: V(0, -sole, 0) },
      { name: 'tail', bone: id(tails[tn - 1]), at: V(0, 0, tl / tn) },
    ],
  }
}

/** Jaw, eyes, and ears, where `sculptHead` puts them. `r` is the radius of the skull. */
export function headBones(f: Frame, def: Full, joint: Vector3, r: number) {
  for (const [name, at] of Object.entries(headJoints(def, joint, r))) f.add(name, 'head', at)
}
/** Where the moving parts of a head turn. */
export function headJoints(def: Full, joint: Vector3, r: number) {
  const t = -def.head.hang * DEG
  const at = (x: number, y: number, fwd: number) =>
    V(x * r + joint.x, joint.y + (y * Math.cos(t) + fwd * Math.sin(t)) * r, joint.z - (fwd * Math.cos(t) - y * Math.sin(t)) * r)
  const fwd = def.head.eyes.forward ?? 0.5
  const eye = lerp(0.62, 0.45, fwd) * def.head.width
  const deep = 0.98 * lerp(0.74, 0.9, fwd)
  return {
    jaw: at(0, -0.12, 0.3),
    eyeL: at(-eye, 0.3, deep),
    eyeR: at(eye, 0.3, deep),
    earL: at(-0.46 * def.head.width, 0.78, 0.12),
    earR: at(0.46 * def.head.width, 0.78, 0.12),
  }
}

/** A fleece is a pile of soft balls over the whole trunk. */
function wool(lumps: Lump[], b: BeastShape, S: number, F: number, H: number, yc: number, yh: number, s: Sculptor) {
  const n = 9
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1)
    const z = lerp(F * 1.04, H * 1.02, u)
    const y = lerp(yc, yh, u)
    const w = lerp(b.chest[0], b.hips[0], u) * S
    const h = lerp(b.chest[1], b.hips[1], u) * S
    const skin: Skin = u < 0.4 ? s.bone('chest') : u < 0.7 ? s.bone('spine') : s.bone('hips')
    for (let k = 0; k < 7; k++) {
      const a = ((k + (i % 2) * 0.5) / 7) * TAU
      const r = (0.075 + 0.02 * s.rng.float()) * S * (0.7 + b.wool * 0.6)
      lumps.push(
        oval([Math.sin(a) * w * 0.98, y + Math.cos(a) * h * 0.92, z + (s.rng.float() - 0.5) * 0.05 * S], [r, r, r], skin, {
          blend: 0.022 * S,
        }),
      )
    }
  }
}

function feet(s: Sculptor, d: Vector3, leg: LegPlan, b: BeastShape, S: number, coat: Coat) {
  const { foot, size, thick } = b.legs
  const skin: Skin = [[leg.bones[3], 1]]
  const k = size * S * lerp(1, thick, 0.4)
  const dark = paint(rgb('#1c1718'), { roughness: 0.4, pattern: 'bone' })
  if (foot === 'hoof' || foot === 'cloven') {
    // Pastern, then a hoof that flares toward the ground.
    s.body([cone(d, 0.031 * k, V(d.x, 0.032 * k, d.z - 0.026 * k), 0.034 * k, skin, { blend: 0.02 * k })], 0.013 * S, coat)
    for (const h of foot === 'cloven' ? [-1, 1] : [0]) {
      const top = V(d.x + h * 0.017 * k, 0.05 * k, d.z - 0.024 * k)
      s.spike(
        [top, V(top.x + h * 0.003 * k, 0.03 * k, top.z - 0.01 * k), V(top.x + h * 0.004 * k, 0.001, top.z - 0.02 * k)],
        (t) => (foot === 'cloven' ? lerp(0.021, 0.026, t) : lerp(0.034, 0.045, t)) * k,
        dark,
        skin,
        { sides: 10, flat: 1.25, facing: V(0, 0, -1), smooth: 50 },
      )
    }
    return
  }
  // Paws: a pad with toes and claws.
  const toes = foot === 'pad' ? 3 : 4
  const claw = foot === 'claw' ? 1.9 : foot === 'pad' ? 1.2 : 1
  const lumps: Lump[] = [
    cone(d, 0.033 * k, V(d.x, 0.036 * k, d.z - 0.03 * k), 0.042 * k, skin, { blend: 0.02 * k }),
    oval([d.x, 0.03 * k, d.z - 0.03 * k], [0.052 * k, 0.031 * k, 0.055 * k], skin, { blend: 0.025 * k }),
  ]
  for (let i = 0; i < toes; i++) {
    const u = (i / (toes - 1)) * 2 - 1
    const at = V(d.x + u * 0.042 * k, 0.026 * k, d.z - (0.092 - Math.abs(u) * 0.022) * k)
    lumps.push(cone(V(d.x + u * 0.026 * k, 0.036 * k, d.z - 0.045 * k), 0.022 * k, at, 0.022 * k, skin, { blend: 0.012 * k }))
    const from = at.clone().add(V(u * 0.004 * k, 0.004 * k, -0.014 * k))
    s.spike(
      curve(
        [
          from,
          from.clone().add(V(u * 0.004 * k, 0.004 * k, -0.018 * claw * k)),
          from.clone().add(V(u * 0.008 * k, -0.022 * k, -0.034 * claw * k)),
        ],
        5,
      ),
      (t) => 0.0085 * Math.sqrt(claw) * k * (1 - t) ** 0.8,
      dark,
      skin,
      { sides: 6 },
    )
  }
  if (foot === 'claw')
    s.spike(
      curve([V(d.x, 0.04 * k, d.z + 0.02 * k), V(d.x, 0.04 * k, d.z + 0.05 * k), V(d.x, 0.012 * k, d.z + 0.075 * k)], 5),
      (t) => 0.012 * k * (1 - t) ** 0.8,
      dark,
      skin,
      { sides: 6 },
    )
  s.body(lumps, 0.0115 * S * Math.max(1, size * 0.8), coat)
}

function tailEnd(
  s: Sculptor,
  tail: BeastShape['tail'],
  pts: Vector3[],
  bone: (i: number) => Skin,
  radius: (t: number) => number,
  coat: Coat,
  S: number,
) {
  const n = pts.length - 1
  const at = (t: number): [Vector3, Vector3, number] => {
    const x = clamp(t, 0, 0.9999) * n
    const i = Math.floor(x)
    return [pts[i].clone().lerp(pts[i + 1], x - i), pts[i + 1].clone().sub(pts[i]).normalize(), i]
  }
  const ring = (along: Vector3, a: number) => {
    const out = V(Math.cos(a), Math.sin(a), 0)
    return out.addScaledVector(along, -out.dot(along)).normalize()
  }
  const { rng } = s
  const len = tail.length * S
  switch (tail.tip) {
    case 'bush': {
      // Rows of long clumps, longest in the middle: a brush.
      const rows = Math.max(5, Math.round(9 * Math.sqrt(s.detail)))
      for (let j = 0; j < rows; j++) {
        const t = 0.1 + (j / (rows - 1)) * 0.88
        const [p, along, i] = at(t)
        const full = Math.sin(Math.min(1, t * 1.02) * Math.PI * 0.86 + 0.25)
        for (let k = 0; k < 7; k++) {
          const out = ring(along, ((k + (j % 2) * 0.5) / 7) * TAU)
          const root = p.clone().addScaledVector(out, radius(t) * 0.7)
          const c = coat.color(root, out)
          s.tuft(
            root,
            along
              .clone()
              .addScaledVector(out, 0.42 * full)
              .normalize(),
            out,
            len * (0.2 + 0.13 * full) * (0.9 + 0.2 * rng.float()),
            len * 0.13 * (0.5 + full * 0.6),
            [c, scaleRgb(c, 0.9 + 0.2 * rng.float()) as Rgb],
            bone(i),
            { droop: 0.05, curl: -0.12, thick: len * 0.02 },
          )
        }
      }
      break
    }
    case 'tuft':
    case 'hair': {
      const hair = tail.tip === 'hair'
      const rows = hair ? 8 : 3
      for (let j = 0; j < rows; j++) {
        const t = hair ? 0.05 + (j / (rows - 1)) * 0.9 : 0.86 + j * 0.06
        const [p, along, i] = at(t)
        for (let k = 0; k < 5; k++) {
          const out = ring(along, ((k + (j % 2) * 0.5) / 5) * TAU)
          const root = p.clone().addScaledVector(out, radius(t) * 0.6)
          const c = coat.color(root, V(0, 1, 0))
          s.tuft(
            root,
            along.clone().addScaledVector(out, 0.2).normalize(),
            out,
            len * (hair ? 0.62 : 0.24) * (0.85 + 0.3 * rng.float()),
            len * (hair ? 0.075 : 0.08),
            [c, scaleRgb(c, 0.8) as Rgb],
            bone(i + (hair ? 1 : 0)),
            { droop: hair ? 0.3 : 0.05, pattern: 'hair', rough: 0.6, rows: 6, full: 0.5 },
          )
        }
      }
      break
    }
    case 'scut': {
      const c0 = coat.color(pts[0], V(0, 1, 0))
      const white: Rgb = [0.86, 0.84, 0.8]
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU
        const out = V(Math.cos(a), Math.sin(a), 0.2).normalize()
        const under = out.y < 0.1
        s.tuft(
          pts[1].clone().addScaledVector(out, radius(0.5) * 0.5),
          V(out.x * 0.5, 0.7 + out.y * 0.5, 0.7).normalize(),
          out,
          len * 0.8,
          len * 0.5,
          under ? [white, white] : [c0, mixRgb(c0, white, 0.5)],
          bone(1),
          { curl: -0.2 },
        )
      }
      break
    }
    case 'spikes':
      for (let k = 0; k < 7; k++) {
        const [p, along, i] = at(0.62 + k * 0.06)
        const a = (k % 2 ? 1 : -1) * (0.5 + 0.2 * (k % 3))
        const out = V(Math.sin(a), Math.cos(a), 0)
        s.spike(
          curve(
            [
              p,
              p.clone().addScaledVector(out, len * 0.08),
              p
                .clone()
                .addScaledVector(out, len * 0.15)
                .addScaledVector(along, len * 0.05),
            ],
            6,
          ),
          (t) => len * 0.02 * (1 - t) ** 0.9,
          paint(rgb('#d9ccb0'), { roughness: 0.5, pattern: 'bone' }),
          bone(i),
        )
      }
      break
  }
}

interface Grown {
  F: number
  H: number
  surface: Sdf
  coat: Coat
}

function mane(
  s: Sculptor,
  b: BeastShape,
  S: number,
  o: Grown & { n0: Vector3; n1: Vector3; joint: Vector3; space: (x: number, y: number, f: number) => Vector3 },
) {
  const { kind, length, glow } = b.mane
  const { rng } = s
  const ink = rgb(b.mane.color)
  // A line along the crest: brow, neck, withers, and down the back.
  const N = 60
  const line = curve(
    [
      o.space(0, 0.95, 0.2),
      o.joint.clone().add(V(0, b.neck.thick[1] * S * 0.9, 0.02 * S)),
      o.n1.clone().add(V(0, b.neck.thick[0] * S * 0.9, 0.05 * S)),
      V(0, S, o.F * 0.75),
      V(0, S * 0.99, 0),
      V(0, S * 0.97, o.H * 0.8),
    ],
    N,
  )
  const at = (t: number) => {
    const p = line[Math.round(clamp(t, 0, 1) * N)].clone()
    return { p, n: s.settle(p, 0) }
  }
  const back = (t: number) => {
    const i = clamp(Math.round(t * N), 0, N - 2)
    return line[i + 2].clone().sub(line[i]).normalize()
  }
  switch (kind) {
    case 'ruff': {
      // Rings of clumps around the neck, thickest at the throat and shoulders.
      const rings = 6
      const a0 = o.joint.clone().add(V(0, 0, 0.02 * S))
      const a1 = V(0, o.n0.y - 0.05 * S, o.n0.z + 0.12 * S)
      const along = a1.clone().sub(a0).normalize()
      const around = Math.round(12 * Math.sqrt(s.detail)) + 2
      for (let j = 0; j < rings; j++)
        for (let k = 0; k < around; k++) {
          const a = ((k + (j % 2) * 0.5) / around) * TAU
          const out = V(Math.sin(a), Math.cos(a), 0)
          out.addScaledVector(along, -out.dot(along)).normalize()
          const p = a0
            .clone()
            .lerp(a1, j / (rings - 1))
            .addScaledVector(out, 0.3 * S)
          // Walk in from outside.
          for (let i = 0; i < 20; i++) {
            const d = o.surface(p.x, p.y, p.z)
            if (d < 0.004 * S) break
            p.addScaledVector(out, -Math.min(d, 0.05 * S) * 0.9)
          }
          const under = smoothstep(0.2, -0.8, out.y)
          const tint = mixRgb(o.coat.color(p, out), ink, 0.3)
          const d = along
            .clone()
            .addScaledVector(out, 0.5 + 0.2 * under)
            .add(V(0, -0.25 * under, 0))
            .normalize()
          s.tuft(
            p.addScaledVector(out, -0.012 * S),
            d,
            out,
            S * length * (0.12 + 0.05 * under + 0.03 * rng.float()),
            S * 0.066,
            [tint, scaleRgb(tint, 0.86 + 0.26 * rng.float()) as Rgb],
            s.skinAt(p),
            { droop: 0.08, curl: -0.1, thick: 0.012 * S },
          )
        }
      break
    }
    case 'crest': {
      const n = Math.round(22 * Math.sqrt(s.detail))
      for (let i = 0; i < n; i++) {
        const t = (i / (n - 1)) * 0.92
        const { p, n: nrm } = at(t)
        const full = Math.sin(Math.min(1, t * 1.2 + 0.12) * Math.PI) ** 0.6
        for (const k of [-1, 0, 1]) {
          const out = nrm
            .clone()
            .add(V(k * 0.32, 0, 0))
            .normalize()
          const c = mixRgb(ink, o.coat.color(p, nrm), 0.15)
          s.tuft(
            p.clone().add(V(k * 0.012 * S, -0.01 * S, 0)),
            back(t).multiplyScalar(0.75).add(out).normalize(),
            out,
            S * length * (0.12 + 0.1 * full) * (0.85 + 0.3 * rng.float()),
            0.036 * S,
            [scaleRgb(c, 0.8) as Rgb, scaleRgb(c, 1.35) as Rgb],
            s.skinAt(p),
            { curl: -0.16, thick: 0.008 * S, rough: 0.7, pattern: 'hair', full: 0.2 },
          )
        }
      }
      break
    }
    case 'spines':
    case 'crystals': {
      const crystal = kind === 'crystals'
      const n = crystal ? 9 : 13
      for (let i = 0; i < n; i++) {
        const t = 0.08 + (i / (n - 1)) * 0.9
        const { p, n: nrm } = at(t)
        const full = 0.35 + 0.65 * Math.sin(Math.min(1, t * 1.05) * Math.PI)
        const d = nrm.clone().addScaledVector(back(t), 0.45).normalize()
        const l = S * length * 0.3 * full
        for (const w of crystal ? [-0.4, 0, 0.45] : [0]) {
          const k = w === 0 ? 1 : 0.62
          const e = d
            .clone()
            .add(V(w, 0, (rng.float() - 0.5) * 0.4))
            .normalize()
          const root = p.clone().add(V(w * 0.05 * S, -0.03 * S, 0))
          s.spike(
            crystal
              ? [root, root.clone().addScaledVector(e, l * k * 0.7), root.clone().addScaledVector(e, l * k)]
              : curve([root, root.clone().addScaledVector(nrm, l * 0.5), root.clone().addScaledVector(e, l)], 8),
            (u) =>
              (crystal ? (u < 0.6 ? 0.055 : 0.055 * (1 - (u - 0.6) / 0.4)) * k : 0.034 * (1 - u) ** 0.85) * S * (0.5 + 0.6 * full) + 0.0005,
            (u) =>
              paint(mixRgb(scaleRgb(ink, 0.5), ink, u), {
                roughness: crystal ? 0.12 : 0.45,
                pattern: crystal ? 'plain' : 'bone',
                glow: glow * (crystal ? 0.4 + 0.6 * u : u),
                thin: crystal ? 0.5 : 0,
              }),
            s.skinAt(p),
            { sides: crystal ? 6 : 8, smooth: crystal ? 20 : 80 },
          )
        }
      }
      break
    }
    case 'hang': {
      // Hair down one side of the neck, that swings.
      // The same number at every level of detail, because each has its own bone.
      const cols = 11
      const rows = 4
      const pts: Vector3[] = []
      const anchor: Skin[] = []
      const long = S * length * 0.34
      for (let j = 0; j <= rows; j++)
        for (let i = 0; i < cols; i++) {
          const { p } = at(0.06 + (i / (cols - 1)) * 0.44)
          const l = long * (0.72 + 0.4 * Math.sin((i / (cols - 1)) * Math.PI))
          const t = j / rows
          const w = p.clone().addScaledVector(V(0.34 * smoothstep(0, 0.3, t), 0.1 * Math.sin(t * Math.PI) - t, 0.14 * t), l * 0.9)
          const d = o.surface(w.x, w.y, w.z)
          if (d < 0.012 * S) w.x += 0.012 * S - d
          pts.push(w)
          if (j === 0) anchor.push(s.skinAt(p))
        }
      const sheet = s.sheet('mane', pts, cols, anchor, FEEL.hair, ['torso', 'head'])
      for (let i = 0; i < cols; i++)
        for (const part of [0, 0.5]) {
          if (i === cols - 1 && part) continue
          const c = i + part
          const c1 = Math.min(cols - 1, i + 1)
          const lock = (t: number) => {
            const r = clamp(t * rows, 0, rows - 1e-3)
            const j = Math.floor(r)
            const a = pts[j * cols + i].clone().lerp(pts[(j + 1) * cols + i], r - j)
            return a.lerp(pts[j * cols + c1].clone().lerp(pts[(j + 1) * cols + c1], r - j), part)
          }
          ribbon(
            s,
            lock,
            (t) => 0.05 * S * (t < 0.7 ? 1 : 1 - (t - 0.7) / 0.32),
            V(1, 0.3, 0),
            ink,
            (t) => sheetSkin(sheet, c, t * rows),
          )
        }
      break
    }
  }
}

/** Loose clumps where fur grows long: chest, elbows, belly, and the backs of the thighs. */
function shag(s: Sculptor, b: BeastShape, S: number, o: Grown & { yc: number; joints: Record<string, Vector3[]> }) {
  const k = b.shag
  const { rng } = s
  const put = (p: Vector3, d: Vector3, l: number, w: number) => {
    const n = s.settle(p, -0.012 * S, o.surface)
    const c = o.coat.color(p, n)
    s.tuft(
      p,
      d.addScaledVector(n, 0.45).normalize(),
      n,
      l * S * k * (0.8 + 0.4 * rng.float()),
      w * S,
      [c, scaleRgb(c, 0.88 + 0.24 * rng.float()) as Rgb],
      s.skinAt(p),
      { droop: 0.12, curl: -0.12, thick: 0.01 * S },
    )
  }
  for (const x of [-1, 1]) {
    const n = x < 0 ? 'L' : 'R'
    // Elbow feathers and breeches.
    const [, el, wr] = o.joints[`fore${n}`]
    for (let i = 0; i < 4; i++)
      put(
        el
          .clone()
          .lerp(wr, i * 0.17)
          .add(V(0, 0, 0.09 * S)),
        V(0, -0.85, 0.5),
        0.13,
        0.05,
      )
    const [th, kn, hk] = o.joints[`hind${n}`]
    for (let i = 0; i < 6; i++)
      put(
        i < 3
          ? th
              .clone()
              .lerp(kn, 0.35 + i * 0.25)
              .add(V(x * 0.02 * S, 0, 0.2 * S))
          : kn
              .clone()
              .lerp(hk, (i - 2) * 0.24)
              .add(V(0, 0, 0.09 * S)),
        V(0, -0.8, 0.6),
        0.15,
        0.07,
      )
  }
  for (let i = 0; i < 7; i++) {
    const u = (i % 3) - 1
    put(V(u * 0.05 * S, o.yc - (0.02 + 0.045 * i) * S, o.F - 0.2 * S), V(u * 0.2, -1, 0.1), 0.17, 0.08)
  }
  for (let i = 0; i < 6; i++) put(V(((i % 3) - 1) * 0.04 * S, 0.3 * S, lerp(o.F * 0.4, o.H * 0.4, i / 5)), V(0, -0.5, 0.9), 0.1, 0.07)
}
