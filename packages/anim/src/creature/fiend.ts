import { clamp, DEG, lerp, smoothstep, TAU } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { B, bone, HUMAN_BONES, PARENT, SIDES, type Side, sideSign } from '../bones.ts'
import { toGeometry } from '../look/model.ts'
import { type CharacterAsset, LEVELS } from '../look/person.ts'
import { Body } from '../model/body.ts'
import { faceData } from '../model/face.ts'
import { buildHead } from '../model/head.ts'
import { MeshBuilder, mixRgb, paint, rgb, type Skin, scaleRgb } from '../model/mesh.ts'
import { bakeOcclusion } from '../model/occlusion.ts'
import { Tailor } from '../model/outfit.ts'
import { bodyColliders } from '../rig/cloth.ts'
import { humanShape } from '../rig/skeleton.ts'
import { headJoints } from './beast.ts'
import { coatOf, noise3 } from './coat.ts'
import { horns, sculptHead } from './head.ts'
import { coreGlow, ribbon } from './parts.ts'
import type { Full } from './resolve.ts'
import { type Coat, cone, curve, Frame, type Lump, oval, type Rgb, Sculptor } from './sculpt.ts'
import { block, moss } from './stone.ts'

const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const UP = V(0, 1, 0)
const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'] as const
const JOINTS = { Thumb: ['Metacarpal', 'Proximal', 'Distal'], other: ['Proximal', 'Intermediate', 'Distal'] } as const

/** Measurements of a monster that stands like a person, with its bones pulled to where they belong. */
function measure(def: Full) {
  const d = def.fiend
  const H = def.size
  const body = new Body({
    age: 30,
    height: H,
    heads: d.heads,
    figure: 0.2,
    weight: clamp((d.bulk - 1) * 2.4, -1, 1),
    muscle: clamp(0.6 + (d.bulk - 1) * 1.6 - d.gaunt * 0.5, 0, 1),
    legs: d.legs,
    arms: d.arms,
  })
  // Ask for heights before anything moves.
  const heights = Array.from({ length: 9 }, (_, i) => body.torsoY(i / 8))
  const move = (b: number, by: Vector3) => {
    body.offsets[b].add(by)
    for (let i = b; i < HUMAN_BONES.length; i++) if (within(i, b)) body.joints[i].add(by)
  }
  for (const s of SIDES) {
    const x = sideSign(s)
    move(bone(s, 'UpperArm'), V(x * Math.abs(body.offsets[bone(s, 'UpperArm')].x) * (d.shoulders - 1) * 1.2, 0, -0.012 * H * bent(d.hunch)))
    move(bone(s, 'UpperLeg'), V(x * Math.abs(body.offsets[bone(s, 'UpperLeg')].x) * (d.hips - 1), 0, 0))
    // Hands grow about the wrist, and claws come on longer fingers.
    const wrist = bone(s, 'Hand')
    const was = body.joints.map((p) => p.clone())
    for (let i = wrist + 1; i < HUMAN_BONES.length; i++) {
      if (!within(i, wrist)) continue
      const k = d.hands * (PARENT[i] === wrist ? 1 : 1 + 0.24 * d.claws)
      body.offsets[i].multiplyScalar(k)
      body.joints[i].sub(was[PARENT[i]]).multiplyScalar(k).add(body.joints[PARENT[i]])
    }
  }
  const u = bent(d.hunch)
  move(B.neck, V(0, -0.04 * H * u, -0.062 * H * u))
  const up = body.offsets[B.head].clone()
  move(
    B.head,
    up
      .clone()
      .applyAxisAngle(V(1, 0, 0), -72 * DEG * u)
      .sub(up),
  )
  const joint = body.joints[B.head]
  const r = def.head.size * H
  const at = headJoints(def, joint, r)
  for (const [b, p] of [
    [B.jaw, at.jaw],
    [B.leftEye, at.eyeL],
    [B.rightEye, at.eyeR],
  ] as const)
    move(b, p.clone().sub(body.joints[b]))
  return { body, heights, joint, r }
}
const bent = (deg: number) => clamp(deg / 40, 0, 1)
const within = (i: number, root: number) => {
  for (let k = i; k >= 0; k = PARENT[k]) if (k === root) return true
  return false
}
type Measured = ReturnType<typeof measure>

/** Monsters on two legs. They use the human skeleton, so every clip and weapon works on them. */
export function buildFiend(def: Full): CharacterAsset {
  const m = measure(def)
  const { body, joint, r } = m
  const make = (detail: number) => {
    const made = (def.fiend.stone ? rock : flesh)(def, m, detail)
    bakeOcclusion([made.s.mesh], 0.03 * def.size, 0.75)
    return made
  }
  const full = make(1)
  const { s } = full
  const shape = humanShape(body)
  const worn = { torso: 0.004, arms: 0.004, legs: 0.004 }
  const colliders = bodyColliders(body, worn)
  // The head is not where a person's would be, nor as large.
  colliders[0] = { group: 'head', a: B.head, ao: [0, 0.24 * r, -0.4 * r], b: B.head, bo: [0, 0.1 * r, -0.9 * r], ra: 0.86 * r, rb: 0.6 * r }
  const places: Record<string, Vector3> = { head: full.top, eyes: full.eyes, mouth: full.mouth }
  for (const k of shape.sockets) {
    if (places[k.name]) k.at.copy(places[k.name]).sub(joint)
    if (k.name === 'handL' || k.name === 'handR') k.at.multiplyScalar(def.fiend.hands)
  }
  const tone = def.coat.color
  const levels: { head: null; rest: ReturnType<typeof toGeometry> }[] = []
  return {
    def: { id: def.id, name: def.id, manner: def.manner },
    model: {
      def: {},
      body,
      head: new MeshBuilder(),
      faceUv: [],
      rest: s.mesh,
      sheets: s.sheets.sheets,
      boneCount: s.sheets.boneCount,
      face: faceData(body, {}, tone, def.coat.back),
      worn,
      headBuild: buildHead(new MeshBuilder(), body, {}, paint(tone), 0.2),
    },
    shape,
    colliders,
    jaw: 36,
    level(i) {
      levels[i] ??= { head: null, rest: toGeometry((i === 0 ? full : make(LEVELS[i].detail)).s.mesh) }
      return levels[i]
    },
    built: (i) => levels[i] !== undefined,
  }
}

interface Made {
  s: Sculptor
  top: Vector3
  eyes: Vector3
  mouth: Vector3
}

function start(def: Full, body: Body, detail: number) {
  const f = new Frame()
  for (const [i, n] of HUMAN_BONES.entries()) f.add(n, PARENT[i] < 0 ? null : HUMAN_BONES[PARENT[i]], body.joints[i])
  for (const [a, b] of [
    ['eyeL', 'leftEye'],
    ['eyeR', 'rightEye'],
    ['earL', 'head'],
    ['earR', 'head'],
  ])
    f.alias.set(a, b)
  return new Sculptor(f, def.seed, detail, HUMAN_BONES.length)
}
const on = (...w: [number, number][]): Skin => w

// --- flesh ------------------------------------------------------------------

function flesh(def: Full, { body, heights, joint, r }: Measured, detail: number): Made {
  const d = def.fiend
  const H = def.size
  const j = body.joints
  const s = start(def, body, detail)
  const thin = lerp(1, 0.66, d.gaunt)
  const hunch = bent(d.hunch)
  const ends = [B.leftHand, B.rightHand, B.leftToes, B.rightToes].map((b) => j[b])
  const coat = coatOf(def.coat, H * 0.6, (p) => Math.max(...ends.map((e) => smoothstep(0.2 * H, 0.04 * H, p.distanceTo(e)))))

  // --- trunk: a chest, a belly, and a pelvis, from the body's own measurements ---
  const lumps: Lump[] = []
  const spine = [
    on([B.hips, 1]),
    on([B.hips, 0.6], [B.spine, 0.4]),
    on([B.spine, 1]),
    on([B.spine, 0.4], [B.chest, 0.6]),
    on([B.chest, 1]),
    on([B.chest, 0.4], [B.upperChest, 0.6]),
    on([B.upperChest, 1]),
    on([B.upperChest, 1]),
  ]
  const slab = (i: number) => {
    const y = heights[i]
    const back = body.torso(y, 0).z
    const front = body.torso(y, Math.PI).z
    return { y, w: body.torso(y, Math.PI / 2).x, d: (back - front) / 2, z: (back + front) / 2 }
  }
  const gap = heights[1] - heights[0]
  for (let i = 0; i < 8; i++) {
    const c = slab(i)
    const k =
      i < 2
        ? d.hips
        : i < 5
          ? lerp(d.waist, 1, Math.abs(i - 3) * 0.3) * lerp(1, 0.74, d.gaunt * (1 - Math.abs(i - 3) * 0.3))
          : lerp(1, d.shoulders, 0.6) * lerp(1, 0.84, d.gaunt)
    lumps.push(
      oval(
        [0, c.y, c.z + 0.02 * H * hunch * smoothstep(3, 6, i)],
        [c.w * k, gap * 1.35, c.d * lerp(1, 0.8, d.gaunt * (i > 1 ? 1 : 0)) * (i < 5 ? lerp(1, d.waist, 0.5) : 1)],
        spine[i],
        { blend: 0.055 * H },
      ),
    )
  }
  if (d.gaunt > 0) {
    // Ribs, sloping down toward the front, stopping short of the breastbone.
    const c = slab(6)
    const cage = oval(
      [0, lerp(heights[5], heights[6], 0.6), c.z + 0.02 * H * hunch],
      [c.w * 1.0, gap * 2.6, c.d * 1.08],
      on([B.upperChest, 0.6], [B.chest, 0.4]),
      { blend: 0.012 * H },
    )
    const base = cage.f
    const every = 0.031 * H
    cage.f = (x, y, z) => {
      const q = base(x, y, z)
      if (q > 0.03 * H) return q
      const around = Math.atan2(Math.abs(x), z - c.z) / Math.PI
      const rib = Math.cos(((y + around * 0.07 * H) / every) * TAU)
      return q - d.gaunt * 0.0062 * H * (rib + 0.35) * smoothstep(0.1, 0.24, around) * smoothstep(0.96, 0.84, around)
    }
    lumps.push(cage)
    for (let i = 0; i < 9; i++) {
      const t = i / 8
      const p = body.torso(lerp(heights[1], heights[7], t), 0).setX(0)
      p.z += 0.02 * H * hunch * smoothstep(0.4, 0.8, t)
      lumps.push(oval(p, [0.011 * H, 0.0135 * H, 0.017 * H * d.gaunt], spine[Math.min(7, Math.round(1 + t * 6))], { blend: 0.012 * H }))
    }
  }
  // Neck and the muscles that carry it.
  const neck = body.neckRadius(0.3) * lerp(1, 0.8, d.gaunt)
  const nape = V(0, heights[7], slab(7).z + 0.01 * H * hunch)
  lumps.push(
    cone(nape, neck * 1.7, j[B.neck], neck * 1.25, on([B.upperChest, 0.7], [B.neck, 0.3]), { blend: 0.045 * H }),
    cone(j[B.neck], neck * 1.2, joint, Math.min(neck, 0.62 * r) * 1.05, on([B.neck, 1]), { blend: 0.03 * H }),
  )
  if (hunch > 0.2)
    lumps.push(
      oval(
        [0, lerp(heights[6], heights[7], 0.5), slab(7).z + 0.035 * H * hunch],
        [slab(6).w * 0.8, 0.075 * H, 0.07 * H * hunch + 0.02 * H],
        on([B.upperChest, 1]),
        { blend: 0.05 * H },
      ),
    )

  for (const side of SIDES) {
    const x = sideSign(side)
    const [collar, upper, lower, hand] = ['Shoulder', 'UpperArm', 'LowerArm', 'Hand'].map((k) => bone(side, k))
    const ra = (t: number) => ((body.armShape(t).across + body.armShape(t).deep) / 2) * thin
    const a = (t: number) => (t <= 1 ? j[upper].clone().lerp(j[lower], t) : j[lower].clone().lerp(j[hand], t - 1))
    lumps.push(
      cone(
        V(x * 0.03 * H, heights[7] - 0.012 * H, slab(7).z),
        0.032 * H * thin,
        j[upper].clone().add(V(0, 0.006 * H, 0)),
        ra(0.1) * 0.9,
        on([collar, 0.6], [B.upperChest, 0.4]),
        { blend: 0.04 * H },
      ),
      oval(a(0.06), [ra(0.2) * 1.16, ra(0.2) * 1.2, ra(0.2) * 1.12], on([upper, 0.7], [collar, 0.3]), { blend: 0.04 * H }),
      cone(a(0.1), ra(0.2), a(0.45), ra(0.5) * 1.04, on([upper, 1]), { blend: 0.02 * H }),
      cone(a(0.45), ra(0.5) * 1.04, a(0.96), ra(0.9) * 0.92, on([upper, 1]), { blend: 0.02 * H }),
      oval(a(1), [ra(1) * 1.03, ra(1) * 1.03, ra(1) * 1.03], on([upper, 0.5], [lower, 0.5]), { blend: 0.012 * H }),
      cone(a(1.05), ra(1) * 0.95, a(1.3), ra(1.22) * lerp(1.12, 0.95, d.gaunt), on([lower, 1]), { blend: 0.015 * H }),
      cone(a(1.3), ra(1.22) * lerp(1.12, 0.95, d.gaunt), a(1.97), ra(1.9) * lerp(1, 1.1, d.gaunt) * lerp(1, d.hands, 0.5), on([lower, 1]), {
        blend: 0.02 * H,
      }),
    )
    if (d.feet === 'none') continue
    const [thigh, shin, foot] = ['UpperLeg', 'LowerLeg', 'Foot'].map((k) => bone(side, k))
    const rl = (t: number) => ((body.legShape(t).across + body.legShape(t).deep) / 2) * thin
    const l = (t: number) => {
      const c = t <= 1 ? j[thigh].clone().lerp(j[shin], t) : j[shin].clone().lerp(j[foot], t - 1)
      return c.add(V(x * body.legShape(t).x, 0, body.legShape(t).z))
    }
    lumps.push(
      cone(l(0.02), rl(0.12), l(0.4), rl(0.4), on([thigh, 1]), { blend: 0.05 * H }),
      cone(l(0.4), rl(0.4), l(0.95), rl(0.92), on([thigh, 1]), { blend: 0.03 * H }),
      oval(l(1).add(V(0, 0, -0.004 * H)), [rl(1) * 0.98, rl(1) * 1.08, rl(1) * 1.06], on([thigh, 0.5], [shin, 0.5]), { blend: 0.015 * H }),
      cone(l(1.08), rl(1.05) * 0.95, l(1.36), rl(1.34), on([shin, 1]), { blend: 0.02 * H }),
      cone(l(1.36), rl(1.34), l(1.96), rl(1.95) * 1.08, on([shin, 1]), { blend: 0.025 * H }),
    )
  }
  const parts: [number, number][] = []
  const part = (make: () => void) => {
    const from = s.mesh.count
    make()
    parts.push([from, s.mesh.count])
  }
  part(() => s.body(lumps, 0.0082 * H, coat))
  for (const side of SIDES) {
    part(() => hand(s, def, body, side, coat, thin))
    if (d.feet !== 'none') part(() => foot(s, def, body, side, coat, thin))
  }
  s.mesh.weld(parts, 0.018 * H)

  // --- head ---
  let top = joint.clone()
  let eyes = joint.clone()
  let mouth = joint.clone()
  if (d.face !== 'none') {
    const h = sculptHead(s, joint, { ...def.head, skull: def.head.skull || d.face === 'skull' }, H, coat)
    for (const k of def.horns) horns(s, k, h.space, h.r, s.bone('head'), def.head.width, h.surface)
    top = h.space(0, 0.98, 0.35)
    eyes = h.space(0, 0.3, 0.9)
    mouth = h.space(0, -0.1, 0.98 + def.head.snout.length * 0.95)
  }
  if (d.hair > 0 && d.face !== 'none') locks(s, def, joint, r)
  coreGlow(
    s,
    def,
    { chest: V(0, heights[6], -H), brow: top.clone().add(V(0, 0, -r)), back: V(0, heights[6], H), belly: V(0, heights[3], -H) },
    H * 0.55,
    s.surface,
  )
  weeds(s, def, body, coat)
  drape(s, def, body, detail)
  return { s, top, eyes, mouth }
}

/** Hands sized to grab people with. */
function hand(s: Sculptor, def: Full, body: Body, side: Side, coat: Coat, thin: number) {
  const d = def.fiend
  const H = def.size
  const j = body.joints
  const wrist = bone(side, 'Hand')
  const k = 0.0118 * H * d.hands * lerp(1, 0.64, d.gaunt)
  const down = V(0, -1, 0).applyQuaternion(body.bind[wrist])
  const rw = ((body.armShape(1.95).across + body.armShape(1.95).deep) / 2) * thin * lerp(1, d.hands, 0.5)
  const lumps: Lump[] = [
    oval(j[wrist], [rw * 1.02, rw * 1.02, rw * 1.02], on([wrist, 0.7], [bone(side, 'LowerArm'), 0.3]), { blend: 0.012 * H * d.hands }),
  ]
  const ink = paint(mixRgb(rgb(def.coat.points), [0.01, 0.008, 0.008], 0.6), { roughness: 0.3, pattern: 'bone' })
  const nails: (() => void)[] = []
  for (const f of FINGERS) {
    const names = f === 'Thumb' ? JOINTS.Thumb : JOINTS.other
    const b = names.map((n) => bone(side, `${f}${n}`))
    const p = b.map((i) => j[i].clone())
    const dir = p[2].clone().sub(p[1]).normalize()
    const end = p[2].clone().addScaledVector(dir, p[2].distanceTo(p[1]) * 0.86)
    const w = f === 'Little' ? 0.82 : f === 'Thumb' ? 1.12 : 1
    // Knuckles stand out on thin fingers.
    const knob = lerp(1, 1.22, d.gaunt)
    if (f !== 'Thumb')
      lumps.push(
        cone(j[wrist].clone().lerp(p[0], 0.18), k * 1.45, p[0], k * 1.2 * w, on([wrist, 1]), { blend: k * lerp(1.5, 0.8, d.gaunt) }),
      )
    else lumps.push(cone(j[wrist].clone().lerp(p[0], 0.4), k * 1.2, p[1], k * 1.25, on([b[0], 1]), { blend: k * 1.2 }))
    if (f !== 'Thumb') lumps.push(cone(p[0], k * 1.06 * w * knob, p[1], k * 0.9 * w, on([b[0], 1]), { blend: k * 0.5 }))
    lumps.push(
      cone(p[1], k * 0.94 * w * knob, p[2], k * 0.78 * w, on([b[1], 1]), { blend: k * 0.45 }),
      cone(p[2], k * 0.82 * w * knob, end, k * 0.6 * w, on([b[2], 1]), { blend: k * 0.4 }),
    )
    if (d.claws > 0) {
      const l = 0.04 * H * d.claws * (f === 'Thumb' ? 0.8 : 1)
      nails.push(() =>
        s.spike(
          curve(
            [
              end.clone().addScaledVector(dir, -k * 0.7),
              end
                .clone()
                .addScaledVector(dir, l * 0.4)
                .addScaledVector(down, -l * 0.02),
              end
                .clone()
                .addScaledVector(dir, l * 0.95)
                .addScaledVector(down, l * 0.34),
            ],
            7,
          ),
          (t) => k * 0.7 * w * (1 - t) ** 0.75 + 0.0003,
          ink,
          on([b[2], 1]),
          { sides: 7 },
        ),
      )
    }
  }
  s.body(lumps, 0.0052 * H * lerp(1, d.hands, 0.6), coat)
  for (const n of nails) n()
}

function foot(s: Sculptor, def: Full, body: Body, side: Side, coat: Coat, thin: number) {
  const d = def.fiend
  const H = def.size
  const j = body.joints
  const x = sideSign(side)
  const [shin, foot, toes] = ['LowerLeg', 'Foot', 'Toes'].map((k) => bone(side, k))
  const ankle = j[foot]
  const ra = ((body.legShape(1.95).across + body.legShape(1.95).deep) / 2) * thin
  const ink = paint(mixRgb(rgb(def.coat.points), [0.01, 0.008, 0.008], 0.6), { roughness: 0.3, pattern: 'bone' })
  if (d.feet === 'hoof') {
    const low = ankle
      .clone()
      .setY(0.03 * H)
      .add(V(0, 0, -0.03 * H))
    s.body(
      [
        oval(ankle, [ra * 1.05, ra * 1.05, ra * 1.05], on([foot, 0.6], [shin, 0.4]), { blend: 0.012 * H }),
        cone(ankle, ra, low, ra * 1.12, on([foot, 1]), { blend: 0.012 * H }),
      ],
      0.006 * H,
      coat,
    )
    for (const k of [-1, 1])
      s.spike(
        [low.clone().add(V(k * 0.01 * H, 0.012 * H, 0)), low.clone().add(V(k * 0.013 * H, -0.03 * H, -0.012 * H))],
        (t) => ra * lerp(0.72, 0.95, t),
        ink,
        on([foot, 1]),
        { sides: 9, flat: 1.4, facing: V(0, 0, -1) },
      )
    return
  }
  const ball = j[toes].clone()
  const w = 0.017 * H * lerp(1, 0.8, d.gaunt) * lerp(1, d.bulk, 0.6)
  const lumps: Lump[] = [
    oval(ankle, [ra * 1.05, ra * 1.05, ra * 1.05], on([foot, 0.6], [shin, 0.4]), { blend: 0.012 * H }),
    cone(ankle, ra * 0.9, [ankle.x, w * 1.05, ankle.z + 0.014 * H], w * 1.05, on([foot, 1]), { blend: 0.02 * H }),
    cone(ankle, ra * 0.9, ball.clone().setY(w * 1.0), w * 1.05, on([foot, 1]), { blend: 0.022 * H, wide: 1.25 }),
  ]
  const claw = d.feet === 'claw'
  const n = claw ? 3 : 4
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * 2 - 1
    const spread = claw ? 24 : 8
    const dir = V(Math.sin((u * spread + x * 4) * DEG), 0, -Math.cos((u * spread + x * 4) * DEG))
    const l = (claw ? 0.05 : 0.034) * H * (1 - 0.12 * Math.abs(u + x * 0.5))
    const a = ball
      .clone()
      .setY(w * 0.92)
      .add(V(u * w * 1.15, 0, w * 0.4))
    const e = a
      .clone()
      .addScaledVector(dir, l)
      .setY(w * 0.62)
    lumps.push(cone(a, w * 0.72, e, w * 0.52, on([toes, 1]), { blend: w * 0.6 }))
    if (claw && d.claws > 0) {
      const c = 0.034 * H * Math.min(1.3, d.claws)
      s.spike(
        curve(
          [
            e.clone().addScaledVector(dir, w * 0.1),
            e
              .clone()
              .addScaledVector(dir, c * 0.55)
              .setY(w * 0.72),
            e
              .clone()
              .addScaledVector(dir, c)
              .setY(0.001 * H),
          ],
          6,
        ),
        (t) => w * 0.5 * (1 - t) ** 0.7 + 0.0004,
        ink,
        on([toes, 1]),
        { sides: 7 },
      )
    }
  }
  s.body(lumps, 0.0068 * H, coat)
}

/** Long, lank hair, parted down the middle so that something can look out of it. */
function locks(s: Sculptor, def: Full, joint: Vector3, r: number) {
  const { rng } = s
  const ink = rgb(def.fiend.hairColor)
  const n = 15
  const W = def.head.width
  for (let layer = 0; layer < 2; layer++)
    for (let i = 0; i < n; i++) {
      // Around the head from one temple, behind, to the other.
      const a = lerp(-2.35, 2.35, (i + layer * 0.5) / (n - 0.5)) + rng.range(-0.05, 0.05)
      const [sx, cz] = [Math.sin(a), Math.cos(a)]
      const at = (x: number, y: number, z: number) => V(joint.x + x * r, joint.y + y * r, joint.z + z * r)
      const l = def.fiend.hair * rng.range(0.7, 1.2) * (1 - 0.25 * Math.abs(a) * 0.4)
      const out = 0.95 + layer * 0.08
      const path = curve(
        [
          at(0.05 * Math.sign(sx), 0.98 + layer * 0.04, -0.42 + 0.2 * cz),
          at(sx * 0.62 * W * out, 0.86, -0.4 + cz * 0.6 * out),
          at(sx * 0.9 * W * out, 0.1, -0.38 + cz * 0.88 * out),
          at(sx * (0.92 * W + 0.1), -0.5 * l, -0.34 + cz * 0.95),
          at(sx * (0.86 * W + 0.05) + rng.range(-0.15, 0.15), -l, -0.4 + cz * 0.9),
        ],
        10,
      )
      const w = r * rng.range(0.2, 0.34)
      const c = scaleRgb(ink, rng.range(0.7, 1.35))
      const face = V(sx, 0.35, cz).normalize()
      ribbon(
        s,
        (t) => along(path, t),
        (t) => w * (1 - t ** 3) * (0.55 + 0.45 * Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5)),
        face,
        c,
        (t) => on([B.head, 1 - 0.45 * smoothstep(0.55, 1, t)], [B.neck, 0.45 * smoothstep(0.55, 1, t)]),
        10,
      )
    }
}
const along = (path: readonly Vector3[], t: number) => {
  const f = clamp(t, 0, 1) * (path.length - 1)
  const i = Math.min(path.length - 2, Math.floor(f))
  return path[i].clone().lerp(path[i + 1], f - i)
}

/** Moss, weed, or hair, thickest across the shoulders. */
function weeds(s: Sculptor, def: Full, body: Body, coat: Coat) {
  const { shag, shagColor } = def.fiend
  if (shag <= 0) return
  const H = def.size
  const { rng } = s
  const ink = rgb(shagColor)
  const j = body.joints
  const strand = (p: Vector3, dir: Vector3, length: number) => {
    const n = s.settle(p, -0.004 * H, s.surface)
    const c = mixRgb(scaleRgb(ink, 0.7 + 0.6 * rng.float()), coat.color(p, n), 0.15)
    const d = dir.clone().addScaledVector(n, 0.5).normalize()
    s.tuft(
      p,
      d,
      n,
      length * H * rng.range(0.7, 1.25),
      0.03 * H * rng.range(0.8, 1.3),
      [scaleRgb(c, 0.75) as Rgb, scaleRgb(c, 1.25) as Rgb],
      s.skinAt(p),
      { droop: 0.55, thick: 0.004 * H, rows: 5, rough: 0.95 },
    )
  }
  const rows = 5
  for (let i = 0; i < rows; i++) {
    const n = Math.round(9 * shag)
    for (let k = 0; k < n; k++) {
      const a = lerp(-1.7, 1.7, (k + (i % 2) * 0.5) / Math.max(1, n - 1)) + rng.range(-0.1, 0.1)
      const y = lerp(j[B.neck].y + 0.035 * H, body.torsoY(0.45), i / (rows - 1))
      strand(
        V(Math.sin(a) * 0.2 * H, y + 0.02 * H, Math.cos(a) * 0.16 * H),
        V(Math.sin(a) * 0.3, -1, Math.cos(a) * 0.5),
        0.085 * (0.6 + 0.6 * shag),
      )
    }
  }
  for (const side of SIDES) {
    const [e, h, u] = [j[bone(side, 'LowerArm')], j[bone(side, 'Hand')], j[bone(side, 'UpperArm')]]
    const n = Math.round(6 * shag)
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n
      strand(
        e
          .clone()
          .lerp(h, t * 0.8)
          .add(V(0, 0.01 * H, (k % 2 ? 1 : -0.4) * 0.04 * H)),
        V(0, -1, k % 2 ? 0.7 : -0.2),
        0.06 * (0.6 + 0.6 * shag),
      )
      strand(
        u
          .clone()
          .lerp(e, t * 0.6)
          .add(V(sideSign(side) * 0.02 * H, 0.06 * H, (k % 2 ? 1 : -1) * 0.03 * H)),
        V(sideSign(side) * 0.5, -1, k % 2 ? 0.4 : -0.3),
        0.075 * (0.6 + 0.6 * shag),
      )
    }
  }
}

/** Cloth cut by the same tailor who dresses people. */
function drape(s: Sculptor, def: Full, body: Body, detail: number) {
  const { kind, color, tatter } = def.fiend.cloth
  if (kind === 'none') return
  const built = buildHead(new MeshBuilder(), body, {}, paint(color), 0.2)
  const tailor = new Tailor(s.mesh, body, built, s.sheets, detail, `${def.seed}/cloth`)
  tailor.pad(def.size * lerp(0.016, 0.008, def.fiend.gaunt))
  if (kind === 'loincloth' || kind === 'rags')
    tailor.wear({ wear: 'skirt', color, of: 'hide', length: 'knee', flare: 0.16, folds: 7, slit: 0.9, ragged: tatter })
  if (kind === 'shroud') {
    tailor.wear({ wear: 'skirt', color, of: 'linen', length: 'calf', flare: 0.2, folds: 9, slit: 0.5, ragged: tatter })
    tailor.wear({ wear: 'cloak', color, of: 'linen', length: 'calf', wrap: 0.66, flare: 0.16, folds: 11, ragged: tatter })
  }
  if (kind === 'mantle' || kind === 'rags')
    tailor.wear({ wear: 'cloak', color, of: 'hide', length: 'waist', wrap: 0.72, flare: 0.12, folds: 7, ragged: tatter })
}

// --- stone ------------------------------------------------------------------

function rock(def: Full, { body, heights, joint, r }: Measured, detail: number): Made {
  const d = def.fiend
  const H = def.size
  const j = body.joints
  const s = start(def, body, detail)
  const { rng } = s
  const [base, dust, dark, green] = [def.coat.color, def.coat.belly, def.coat.back, d.shagColor].map(rgb)
  const hot = rgb(def.core?.color ?? def.head.eyes.color ?? '#5ad0ff')
  const lit = def.core?.glow ?? 2
  const look = (p: Vector3, n: Vector3, edge: number) => {
    const k = 7 / H
    const grain = noise3(p.x * k * 2.3, p.y * k * 2.3, p.z * k * 2.3)
    let c = mixRgb(base, dark, smoothstep(0.35, 0.75, noise3(p.x * k, p.y * k * 1.6, p.z * k)) * 0.7)
    // Edges are rubbed pale. Undersides stay damp and dark.
    c = mixRgb(c, dust, edge * 0.55)
    c = scaleRgb(c, (0.8 + 0.4 * grain) * lerp(0.72, 1, smoothstep(-0.8, 0.1, n.y)))
    return paint(mixRgb(c, scaleRgb(green, 0.7 + 0.7 * grain), moss(n, noise3(p.x * k * 1.3 + 7, p.y * k, p.z * k * 1.3), d.shag)), {
      roughness: 0.94,
      pattern: 'plain',
    })
  }
  const none = new Quaternion()
  const jitter = (q: Quaternion, deg: number) =>
    q
      .clone()
      .multiply(
        new Quaternion().setFromAxisAngle(V(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize(), rng.range(-deg, deg) * DEG),
      )
  const put = (
    c: Vector3,
    half: [number, number, number],
    q: Quaternion,
    b: number,
    o: { taper?: number; worn?: number; rough?: number } = {},
  ) => block(s, c, half.map((x) => x * H) as [number, number, number], jitter(q, 2.5), look, [[b, 1]], o)

  // --- what holds it together: a dark core that shows as light between the stones ---
  const ember: Coat = { color: () => hot, roughness: 0.6, pattern: 'plain', glow: () => lit * 0.55 }
  const g = d.bulk
  const inner: Lump[] = [
    cone(j[B.hips], 0.04 * H * g, V(0, heights[5], 0), 0.042 * H * g, on([B.spine, 1]), { blend: 0.03 * H }),
    cone(V(0, heights[5], 0), 0.045 * H * g, j[B.neck], 0.03 * H * g, on([B.upperChest, 1]), { blend: 0.03 * H }),
  ]
  for (const side of SIDES) {
    const [u, l, h, t, k, f] = ['UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot'].map((n) => bone(side, n))
    inner.push(
      cone(V(0, heights[7], 0), 0.026 * H * g, j[u], 0.026 * H * g, on([bone(side, 'Shoulder'), 1]), { blend: 0.02 * H }),
      cone(j[u], 0.022 * H * g, j[l], 0.02 * H * g, on([u, 1]), { blend: 0.012 * H }),
      cone(j[l], 0.02 * H * g, j[h], 0.017 * H * g, on([l, 1]), { blend: 0.012 * H }),
      cone(j[t], 0.026 * H * g, j[k], 0.022 * H * g, on([t, 1]), { blend: 0.02 * H }),
      cone(j[k], 0.022 * H * g, j[f], 0.019 * H * g, on([k, 1]), { blend: 0.012 * H }),
    )
  }
  s.body(inner, 0.014 * H, ember)

  // --- trunk ---
  const w = 0.092 * g
  const deep = 0.066 * g
  put(V(0, j[B.hips].y - 0.004 * H, 0.004 * H), [w * 1.02 * d.hips, 0.05, deep * 1.06], none, B.hips, { taper: 1.08 })
  put(V(0, heights[2], 0), [w * 0.86 * d.waist, 0.034, deep * 0.94], none, B.spine)
  put(V(0, heights[4] - 0.012 * H, 0), [w * 1.0 * d.waist, 0.038, deep * 1.04], none, B.chest, { taper: 1.1 })
  // Two great slabs for a chest, parted by the light behind them.
  const cy = (heights[5] + heights[7]) / 2 + 0.004 * H
  const ch = (heights[7] - heights[5]) / 2 / H + 0.03
  for (const x of [-1, 1])
    put(
      V(x * w * 0.665 * H * d.shoulders, cy, -deep * 0.3 * H),
      [w * 0.66 * d.shoulders, ch * 1.06, deep * 1.02],
      new Quaternion().setFromAxisAngle(UP, x * -7 * DEG),
      B.upperChest,
      { taper: 1.1, worn: 0.6 },
    )
  put(
    V(0, cy + 0.02 * H, deep * 0.86 * H),
    [w * 1.16 * d.shoulders, ch * 1.06, deep * 0.72],
    new Quaternion().setFromAxisAngle(V(1, 0, 0), 10 * DEG),
    B.upperChest,
    { taper: 0.86, worn: 0.8, rough: 0.8 },
  )
  put(V(0, heights[7] + 0.02 * H, deep * 0.3 * H), [w * 0.62, 0.032, deep * 0.72], none, B.upperChest, { taper: 0.8 })
  if (def.core) {
    const cr = 0.032 * H * def.core.size
    s.body(
      [oval([0, cy + 0.01 * H, -deep * 1.12 * H], [cr * 0.8, cr * 1.5, cr * 0.7], on([B.upperChest, 1]), { blend: 0.001 })],
      cr * 0.3,
      { color: () => hot, roughness: 0.2, pattern: 'plain', glow: () => lit },
    )
  }

  // --- limbs ---
  const Y = UP
  for (const side of SIDES) {
    const x = sideSign(side)
    const [u, l, h, t, k, f, toe] = ['UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot', 'Toes'].map((n) => bone(side, n))
    const along = (a: number, b: number) => new Quaternion().setFromUnitVectors(Y, j[a].clone().sub(j[b]).normalize())
    const mid = (a: number, b: number, at: number) => j[a].clone().lerp(j[b], at)
    const len = (a: number, b: number) => j[a].distanceTo(j[b]) / H
    // Boulders for shoulders.
    put(
      mid(u, l, 0.06).add(V(x * 0.012 * H, 0.02 * H, 0)),
      [0.062 * g, 0.056 * g, 0.066 * g],
      new Quaternion().setFromAxisAngle(V(0, 0, 1), -x * 26 * DEG),
      u,
      { taper: 0.78, worn: 0.9, rough: 0.8 },
    )
    put(mid(u, l, 0.6), [0.036 * g, len(u, l) * 0.34, 0.038 * g], along(u, l), u, { taper: 1.12 })
    // Forearms like pillars, wider at the wrist.
    put(mid(l, h, 0.5), [0.05 * g, len(l, h) * 0.45, 0.052 * g], along(l, h), l, { taper: 0.78, worn: 0.6 })
    put(mid(l, h, 0.02), [0.034 * g, 0.03 * g, 0.036 * g], along(l, h), l, { worn: 0.9 })
    const q = new Quaternion().setFromAxisAngle(V(0, 0, 1), 0).copy(body.bind[h])
    const palm = j[h].clone().lerp(j[bone(side, 'MiddleProximal')], 0.52)
    put(palm, [j[h].distanceTo(j[bone(side, 'MiddleProximal')]) / H / 1.9, 0.019 * d.hands, 0.036 * d.hands], q, h, { worn: 0.7 })
    for (const finger of FINGERS) {
      const names = finger === 'Thumb' ? JOINTS.Thumb : JOINTS.other
      const b = names.map((n) => bone(side, `${finger}${n}`))
      const p = b.map((i) => j[i])
      const dir = p[2].clone().sub(p[1]).normalize()
      const size = 0.0125 * d.hands * (finger === 'Thumb' ? 1.15 : 1)
      const turn = new Quaternion().setFromUnitVectors(V(x, 0, 0), dir)
      put(p[0].clone().lerp(p[1], 0.5), [(p[0].distanceTo(p[1]) / H) * 0.52, size, size * 0.86], turn, b[0], { worn: 0.8 })
      put(
        p[1].clone().addScaledVector(dir, p[1].distanceTo(p[2]) * 0.9),
        [(p[1].distanceTo(p[2]) / H) * 0.86, size * 0.92, size * 0.8],
        turn,
        b[1],
        { worn: 0.9 },
      )
    }
    put(mid(t, k, 0.42), [0.05 * g, len(t, k) * 0.42, 0.054 * g], along(t, k), t, { taper: 1.12, worn: 0.6 })
    put(j[k].clone().add(V(0, 0, -0.012 * H)), [0.036 * g, 0.034 * g, 0.036 * g], none, k, { worn: 1 })
    put(mid(k, f, 0.56), [0.052 * g, len(k, f) * 0.4, 0.056 * g], along(k, f), k, { taper: 0.76, worn: 0.6 })
    const sole = 0.026
    put(V(j[f].x, sole * H, j[f].z - 0.014 * H), [0.044 * g, sole, 0.058 * g], none, f, { taper: 0.84, worn: 0.6 })
    for (const i of [-1, 0, 1])
      put(
        V(j[toe].x + i * 0.027 * H * g, 0.019 * H, j[toe].z - 0.014 * H),
        [0.0122 * g, 0.018, 0.026],
        new Quaternion().setFromAxisAngle(UP, -i * 9 * DEG),
        toe,
        { taper: 0.8, worn: 0.9 },
      )
  }

  // --- head: a hood of stone with a light behind the slit ---
  const at = (a: number, b: number, c: number) => V(joint.x + a * r, joint.y + b * r, joint.z - c * r)
  const k = r / H
  const W = def.head.width
  const head = B.head
  put(at(0, 0.66, 0.1), [0.74 * k * W, 0.5 * k, 0.78 * k], none, head, { taper: 0.74, worn: 0.8 })
  put(at(0, 0.62, 0.74), [0.7 * k * W, 0.2 * k, 0.26 * k], new Quaternion().setFromAxisAngle(V(1, 0, 0), -16 * DEG), head, { taper: 0.86 })
  put(at(0, -0.3, 0.5), [0.5 * k * W, 0.28 * k, 0.5 * k], none, B.jaw, { taper: 1.22, worn: 0.8 })
  for (const x of [-1, 1])
    put(at(x * 0.6 * W, 0.12, 0.36), [0.15 * k * W, 0.44 * k, 0.48 * k], new Quaternion().setFromAxisAngle(UP, x * 10 * DEG), head, {
      worn: 0.7,
    })
  const eye = rgb(def.head.eyes.color ?? '#5ad0ff')
  const eyeGlow = def.head.eyes.glow ?? 4
  s.body([oval(at(0, 0.22, 0.44), [0.5 * r * W, 0.3 * r, 0.3 * r], s.bone('head'), { blend: 0.001 })], 0.1 * r, {
    color: () => [0.012, 0.012, 0.016],
    roughness: 0.9,
    pattern: 'plain',
  })
  for (const x of [-1, 1])
    s.body([oval(at(x * 0.24 * W, 0.24, 0.72), [0.14 * r * W, 0.055 * r, 0.06 * r], s.bone('head'), { blend: 0.001 })], 0.03 * r, {
      color: () => eye,
      roughness: 0.2,
      pattern: 'plain',
      glow: () => eyeGlow,
    })
  const surface = s.surface
  for (const h of def.horns) horns(s, h, (a, b, c) => at(a, b + 0.3, c), r, s.bone('head'), W, surface)
  weeds(s, { ...def, fiend: { ...d, shag: d.shag * 0.7 } }, body, { color: () => green })
  drape(s, def, body, detail)
  return { s, top: at(0, 1.15, 0.2), eyes: at(0, 0.24, 0.8), mouth: at(0, -0.1, 0.9) }
}
