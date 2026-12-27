import { clamp, DEG, lerp, smoothstep } from '@gf/core'
import { Vector3 } from 'three'
import { mixRgb, paint, rgb, type Skin, scaleRgb } from '../model/mesh.ts'
import { coatOf, noise3 } from './coat.ts'
import type { Hinge, LegPlan, Plan } from './plan.ts'
import type { Full } from './resolve.ts'
import { type Coat, cone, curve, Frame, type Lump, oval, type Rgb, Sculptor } from './sculpt.ts'
import { addWings, wingFrame } from './wings.ts'

const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const UP = V(0, 1, 0)

/** Beetles, spiders, and brood queens: a body slung between jointed legs. */
export function buildCrawler(def: Full, detail: number): Plan {
  const c = def.crawler
  const S = def.size
  const [fw, fh, fl] = c.front.map((x) => x * S)
  const [rw, rh, rl] = c.rear.map((x) => x * S)
  const yr = c.ride * S + rh
  const yf = c.ride * S + Math.max(fh, rh * 0.72)
  // The middle of the feet is under the waist.
  const zr = rl * 0.78
  const zf = -fl * 0.72
  const f = new Frame()
  f.add('hips', null, [0, yr, 0.12 * S])
  f.add('chest', 'hips', [0, yf, zf + fl * 0.5])
  const hr = def.head.size * S
  const joint = V(0, yf - 0.05 * fh, zf - fl * 0.86)
  f.add('neck1', 'chest', joint.clone().add(V(0, 0, hr * 0.5)))
  f.add('head', 'neck1', joint)
  const face = (x: number, y: number, fwd: number) => V(joint.x + x * hr, joint.y + y * hr, joint.z - fwd * hr)
  const petals: Hinge[] = []
  for (const x of [-1, 1]) petals.push({ bone: f.add(`jaw${x < 0 ? 'L' : 'R'}`, 'head', face(x * 0.5, -0.32, 0.9)), axis: [0, -x, 0] })
  for (const x of [-1, 1]) f.add(`ear${x < 0 ? 'L' : 'R'}`, 'head', face(x * 0.42, 0.55, 0.7))
  f.add('tail1', 'hips', [0, yr, 0.1 * S])
  f.add('tail2', 'tail1', [0, yr, zr + rl * 0.35])
  const split = c.shell === 'split'
  const lids: Hinge[] = []
  if (split)
    for (const x of [-1, 1])
      lids.push({
        bone: f.add(`case${x < 0 ? 'L' : 'R'}`, 'tail1', [x * 0.12 * rw, yr + rh * 0.75, zr - rl * 0.86]),
        axis: [-0.55, x * 0.8, 0.1],
      })

  const rows = Math.max(2, Math.round(c.legs / 2))
  const legs: LegPlan[] = []
  const joints: Vector3[][] = []
  const thick = c.thick * S
  for (let row = 0; row < rows; row++)
    for (const side of [-1, 1] as const) {
      const u = rows === 1 ? 0.5 : row / (rows - 1)
      const swing = lerp(-46, 48, u) * DEG
      const out = V(side * Math.cos(swing), 0, Math.sin(swing))
      const hip = V(side * fw * 0.72, yf - fh * 0.35, lerp(zf - fl * 0.35, 0.16 * S, u))
      const reach = c.reach * S
      const foot = V(hip.x, 0, hip.z).addScaledVector(out, reach * (0.86 + 0.14 * Math.abs(u * 2 - 1)))
      const knee = hip
        .clone()
        .addScaledVector(out, reach * 0.42)
        .setY(c.knee * S + hip.y * 0.35)
      const tip = foot
        .clone()
        .addScaledVector(out, -0.05 * reach)
        .setY(0.16 * hip.y)
      const id = `leg${row + 1}${side < 0 ? 'L' : 'R'}`
      const pts = [hip, knee, tip]
      joints.push([...pts, foot])
      let up = row < rows * 0.67 ? 'chest' : 'hips'
      const bones = ['A', 'B', 'C'].map((k, i) => {
        const b = f.add(`${id}${k}`, up, pts[i])
        up = `${id}${k}`
        return b
      })
      legs.push({ id, side, row, bones, style: 'spider', home: V(foot.x, 0, foot.z), ankle: tip, bend: 1 })
    }
  const half = def.wings ? def.wings.span * rl : 0
  wingFrame(f, def.wings, V(rw * 0.3, yr + rh * 0.8, zr - rl * 0.7), 'tail1', half)

  const s = new Sculptor(f, def.seed, detail, f.names.length)
  const { rng } = s
  const coat = coatOf(def.coat, S)
  const chest = s.bone('chest')
  const rearSkin: Skin = s.bone('tail1')
  const end = s.bone('tail2')

  // --- body ---
  const lumps: Lump[] = [
    oval([0, yf, zf], [fw, fh, fl], chest, { blend: 0.05 * S }),
    cone([0, yf - fh * 0.1, zf + fl * 0.6], fh * 0.55, [0, yr - rh * 0.15, zr - rl * 0.75], rh * 0.5, s.bone('hips'), { blend: 0.05 * S }),
    oval([0, yr, zr - rl * 0.1], [rw, rh, rl * 0.86], rearSkin, { blend: 0.09 * S }),
    oval([0, yr - rh * 0.02, zr + rl * 0.42], [rw * 0.76, rh * 0.78, rl * 0.6], end, { blend: 0.12 * S }),
    oval(face(0, 0, 0.3), [hr * 1.02 * def.head.width, hr * 0.8, hr], s.bone('head'), { blend: 0.025 * S }),
  ]
  // Bands around the abdomen.
  const banded: Coat = {
    ...coat,
    color: (p, n) => {
      const z = (p.z - (zr - rl)) / rl
      const band = p.z > zr - rl * 0.8 ? 0.72 + 0.34 * Math.abs(Math.sin(z * Math.PI * 2.6)) ** 0.5 : 1
      return scaleRgb(coat.color(p, n), band) as Rgb
    },
  }
  const surface = s.body(lumps, 0.021 * S, banded)

  // --- legs ---
  const hide = rgb(def.coat.points)
  const chitin = (t: number) => paint(mixRgb(hide, scaleRgb(hide, 1.7), Math.abs(t - 0.5) * 1.2), { roughness: 0.32, pattern: 'plain' })
  legs.forEach((l, i) => {
    const [hip, knee, tip, foot] = joints[i]
    const bone = (k: number): Skin => [[l.bones[k], 1]]
    const mid = hip
      .clone()
      .lerp(knee, 0.5)
      .add(V(0, 0.07 * S, 0))
    s.spike(
      curve([hip, mid, knee], 7),
      (t) => thick * (0.72 + 0.5 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.8)) * (t > 0.9 ? 1.08 : 1),
      chitin,
      bone(0),
      { sides: 7 },
    )
    const shin = knee
      .clone()
      .lerp(tip, 0.45)
      .add(V(l.side * 0.03 * S, 0.02 * S, 0))
    s.spike(curve([knee.clone().add(V(0, 0.012 * S, 0)), shin, tip], 7), (t) => thick * lerp(0.92, 0.42, t), chitin, bone(1), { sides: 7 })
    s.spike(
      curve(
        [
          tip,
          tip
            .clone()
            .lerp(foot, 0.6)
            .add(V(l.side * 0.012 * S, 0, 0)),
          foot,
        ],
        5,
      ),
      (t) => thick * 0.42 * (1 - t) ** 0.6 + 0.0005,
      chitin,
      bone(2),
      { sides: 6 },
    )
    // Barbs along the shin.
    for (let k = 0; k < 3; k++) {
      const p = knee.clone().lerp(tip, 0.2 + k * 0.24)
      const d = V(l.side * 0.7, -0.1, k % 2 ? 0.6 : -0.6).normalize()
      s.spike(
        [
          p,
          p.clone().addScaledVector(d, thick * 0.9),
          p
            .clone()
            .addScaledVector(d, thick * 1.7)
            .add(V(0, -thick * 0.5, 0)),
        ],
        (t) => thick * 0.24 * (1 - t) ** 0.8,
        chitin,
        bone(1),
        { sides: 5 },
      )
    }
  })

  // --- mouth, eyes, feelers ---
  const horn = paint(mixRgb(hide, [0, 0, 0], 0.35), { roughness: 0.22, pattern: 'bone' })
  if (c.jaws > 0)
    for (const [i, x] of [-1, 1].entries()) {
      const k = c.jaws
      const skin: Skin = [[petals[i].bone, 1]]
      s.spike(
        curve(
          [
            face(x * 0.5, -0.32, 0.8),
            face(x * (0.6 + 0.34 * k), -0.38, 1 + 0.42 * k),
            face(x * (0.5 + 0.22 * k), -0.42, 1 + 0.92 * k),
            face(x * 0.1, -0.42, 1 + 1.22 * k),
          ],
          10,
        ),
        (t) => hr * 0.23 * Math.sqrt(k) * (1 - t) ** 0.6 + 0.0005,
        horn,
        skin,
        { flat: 0.7, facing: UP, sides: 7 },
      )
      for (let j = 0; j < 3; j++) {
        const root = face(x * (0.66 + 0.14 * k - j * 0.13), -0.4, 1.02 + (0.34 + j * 0.24) * k)
        s.spike(
          [root, root.clone().add(V(-x * 0.15 * hr * k, 0, -0.04 * hr)), root.clone().add(V(-x * 0.26 * hr * k, 0, -0.1 * hr))],
          (t) => hr * 0.08 * (1 - t) ** 0.8,
          horn,
          skin,
          { sides: 5 },
        )
      }
    }
  const e = def.head.eyes
  const pairs = e.pairs ?? 1
  const light = rgb(e.color ?? '#ff8a3a')
  for (let i = 0; i < pairs; i++)
    for (const x of [-1, 1]) {
      const p = face(x * (0.74 - i * 0.2) * def.head.width, 0.3 + i * 0.26, 0.86 - i * 0.1)
      const n = s.settle(p, 0.02 * hr, surface)
      const r = hr * 0.23 * (e.size ?? 1) * (1 - i * 0.22)
      s.body([oval(p.addScaledVector(n, -r * 0.25), [r, r * 0.86, r], s.bone('head'), { blend: 0.001 })], r * 0.42, {
        color: () => light,
        roughness: 0.12,
        pattern: 'plain',
        glow: () => e.glow ?? 1.2,
      })
    }
  if (c.feelers > 0)
    for (const x of [-1, 1]) {
      const l = c.feelers * S * 0.5
      const root = face(x * 0.42, 0.55, 0.7)
      s.spike(
        curve(
          [
            root,
            root.clone().add(V(x * 0.3 * l, 0.55 * l, -0.35 * l)),
            root.clone().add(V(x * 0.6 * l, 0.62 * l, -0.8 * l)),
            root.clone().add(V(x * 0.85 * l, 0.36 * l, -1.1 * l)),
          ],
          9,
        ),
        (t) => thick * 0.3 * (1 - t * 0.75),
        horn,
        s.bone(`ear${x < 0 ? 'L' : 'R'}`),
        { sides: 5 },
      )
    }

  // --- shell ---
  const shellInk = rgb(c.shellColor)
  const mark = def.coat.marks
  const crack = mark ? coatOf({ ...def.coat, color: c.shellColor, back: c.shellColor, belly: c.shellColor }, S) : null
  const dome = (x: number, skin: Skin, o: { a0: number; a1: number; z0: number; z1: number; lift: number; tint?: number }) => {
    const p = V(0, 0, 0)
    const n = V(0, 0, 0)
    const start = s.mesh.count
    const first = s.mesh.index.length
    // Fine enough to carry its markings.
    const fine = crack ? 2.4 : 1
    const cols = Math.max(6, Math.round(11 * fine * Math.sqrt(detail)))
    const lines = Math.max(6, Math.round(12 * fine * Math.sqrt(detail)))
    s.mesh.grid(
      cols + 1,
      lines,
      (_u, v, i) => {
        // The last column folds in under the rim, so the shell has a thickness.
        const rim = i > cols
        const u = Math.min(1, i / cols)
        const a = lerp(o.a0, o.a1, u) * DEG
        const z = lerp(o.z0, o.z1, v)
        const k = Math.sqrt(Math.max(0, 1 - z * z * 0.98))
        const lift = o.lift - (rim ? 0.09 : 0) + 0.02 * smoothstep(0.75, 1, u)
        n.set(Math.sin(a) * x, Math.cos(a), z * 0.6).normalize()
        p.set(Math.sin(a) * rw * k * lift * x, yr + Math.cos(a) * rh * k * lift, zr + z * rl * 1.06)
        const groove = split ? 0.8 + 0.2 * Math.abs(Math.sin(u * Math.PI * 4)) ** 0.4 : 1
        const tint = crack ? crack.color(p, n) : scaleRgb(shellInk, 0.85 + 0.3 * noise3(p.x * 9, p.y * 9, p.z * 9))
        return s.mesh.vertex(
          p,
          u,
          v,
          paint(scaleRgb(tint, groove * (o.tint ?? 1) * (rim ? 0.4 : 1)), {
            roughness: 0.24,
            pattern: 'plain',
            glow: crack?.glow?.(p) ?? 0,
          }),
          skin,
        )
      },
      x < 0,
    )
    // The top faces up.
    s.mesh.smooth(start, first)
    let up = 0
    for (let i = start; i < s.mesh.count; i++) up += s.mesh.normal[i * 3 + 1]
    if (up < 0) {
      const { index } = s.mesh
      for (let i = first; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]]
      s.mesh.smooth(start, first)
    }
  }
  if (split) {
    for (const [i, l] of lids.entries()) dome(i === 0 ? -1 : 1, [[l.bone, 1]], { a0: 3, a1: 104, z0: -0.97, z1: 0.99, lift: 1.09 })
    // What burns underneath.
    if (c.glow > 0) {
      const hot = rgb(c.sacColor)
      s.body([oval([0, yr + rh * 0.12, zr], [rw * 0.93, rh * 0.93, rl * 0.93], rearSkin, { blend: 0.01 })], 0.045 * S, {
        color: () => hot,
        roughness: 0.5,
        pattern: 'plain',
        glow: () => c.glow,
      })
    }
  } else if (c.shell === 'dome') for (const x of [-1, 1]) dome(x, rearSkin, { a0: 0, a1: 98, z0: -0.97, z1: 0.99, lift: 1.1 })
  else if (c.shell === 'plates')
    for (let i = 0; i < 5; i++)
      for (const x of [-1, 1])
        dome(x, i < 3 ? rearSkin : end, {
          a0: 0,
          a1: 86,
          z0: -0.92 + i * 0.36,
          z1: Math.min(0.97, -0.5 + i * 0.36),
          lift: 1.14 - i * 0.012,
          tint: 0.8 + (i % 2) * 0.35,
        })
  if (c.shell !== 'none') {
    // A collar over the shoulders.
    const n = 5
    for (let i = 0; i < n; i++) {
      const a = lerp(-66, 66, i / (n - 1)) * DEG
      const d = V(Math.sin(a), Math.cos(a), -0.28).normalize()
      const root = V(Math.sin(a) * fw * 0.8, yf + Math.cos(a) * fh * 0.8, zf + fl * 0.1)
      const k = 0.17 * S * (1 - 0.35 * Math.abs(i - 2) * 0.5)
      s.spike(
        curve(
          [
            root,
            root.clone().addScaledVector(d, k * 0.7),
            root
              .clone()
              .addScaledVector(d, k)
              .add(V(0, 0, -k * 0.5)),
          ],
          6,
        ),
        (t) => k * 0.26 * (1 - t) ** 0.8,
        paint(shellInk, { roughness: 0.25, pattern: 'bone' }),
        chest,
        { sides: 7 },
      )
    }
  }

  // --- swollen sacs, and what is growing in them ---
  if (c.sacs > 0) {
    const inner = rgb(c.sacColor)
    const skinColor = rgb(def.coat.color)
    for (let i = 0; i < c.sacs; i++) {
      const u = (i + 0.5) / c.sacs
      const a = (((i * 0.618) % 1) * 2 - 1) * 1.9
      const z = lerp(-0.45, 0.8, u)
      const k = Math.sqrt(1 - z * z * 0.9)
      const p = V(Math.sin(a) * rw * k, yr + Math.cos(a) * rh * k * 0.96, zr + z * rl * 0.9)
      const r = S * (0.075 + 0.045 * rng.float()) * lerp(1.15, 0.8, Math.abs(z))
      const skin = z > 0.35 ? end : rearSkin
      const mid = p.clone()
      s.body([oval(p, [r, r * 1.05, r], skin, { blend: 0.002 })], r * 0.3, {
        // Clearest at the top, where the light comes through.
        color: (q) =>
          mixRgb(
            skinColor,
            inner,
            smoothstep(
              -0.2,
              0.7,
              q
                .clone()
                .sub(mid)
                .normalize()
                .dot(V(Math.sin(a), Math.cos(a), 0)),
            ),
          ) as Rgb,
        roughness: 0.16,
        pattern: 'skin',
        thin: 0.6,
        glow: (q) =>
          c.glow *
          smoothstep(
            0.1,
            0.9,
            q
              .clone()
              .sub(mid)
              .normalize()
              .dot(V(Math.sin(a), Math.cos(a), 0)),
          ),
      })
    }
  }
  // A crown for whoever rules the brood.
  if (def.horns.some((h) => h.kind === 'crown'))
    for (let i = 0; i < 7; i++) {
      const a = lerp(-72, 72, i / 6) * DEG
      const root = face(Math.sin(a) * 0.72, 0.36 + Math.cos(a) * 0.32, 0.1)
      const l = hr * (1.5 - Math.abs(i - 3) * 0.22)
      s.spike(
        curve(
          [root, root.clone().add(V(Math.sin(a) * l * 0.4, l * 0.6, l * 0.14)), root.clone().add(V(Math.sin(a) * l * 0.62, l, l * 0.02))],
          7,
        ),
        (t) => hr * 0.15 * (1 - t) ** 0.8,
        horn,
        s.bone('head'),
        { sides: 6 },
      )
    }
  const wings = addWings(s, def.wings, half, coat, { at: V(rw * 0.5, yr, zr), skin: rearSkin })

  const id = (n: string) => f.id(n)
  const L = Math.max(yf, 0.6 * clamp(c.knee * S, 0.3 * yf, 2 * yf))
  return {
    kind: 'crawler',
    size: S,
    legLength: L,
    height: Math.max(yr + rh, yf + fh),
    frame: f,
    mesh: s.mesh,
    sheets: s.sheets.sheets,
    boneCount: s.sheets.boneCount,
    colliders: [],
    root: id('hips'),
    spine: [id('chest')],
    neck: [id('neck1')],
    head: id('head'),
    jaw: -1,
    gape: 42,
    petals,
    lids,
    tail: [id('tail1'), id('tail2')],
    legs,
    wings,
    ears: [id('earL'), id('earR')],
    eyes: [],
    spacing: 0,
    belly: rh * 0.98,
    side: rh * 0.98,
    sockets: [
      { name: 'head', bone: id('head'), at: V(0, hr * 0.8, -hr * 0.3) },
      { name: 'eyes', bone: id('head'), at: V(0, hr * 0.3, -hr) },
      { name: 'mouth', bone: id('head'), at: V(0, -hr * 0.4, -hr * 1.5) },
      { name: 'back', bone: id('tail1'), at: V(0, rh, zr - 0.1 * S) },
      { name: 'hip', bone: id('hips'), at: V(-rw, 0, 0) },
      { name: 'chest', bone: id('chest'), at: V(0, -fh * 0.5, -fl * 0.4) },
      { name: 'handL', bone: legs[0].bones[2], at: V(0, -joints[0][2].y, 0) },
      { name: 'handR', bone: legs[1].bones[2], at: V(0, -joints[1][2].y, 0) },
      { name: 'footL', bone: legs[legs.length - 2].bones[2], at: V(0, -joints[0][2].y, 0) },
      { name: 'footR', bone: legs[legs.length - 1].bones[2], at: V(0, -joints[0][2].y, 0) },
      { name: 'tail', bone: id('tail2'), at: V(0, 0, rl * 0.6) },
    ],
  }
}
