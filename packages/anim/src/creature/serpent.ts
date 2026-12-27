import { clamp, DEG, lerp, smoothstep, TAU } from '@gf/core'
import { Vector3 } from 'three'
import { mixRgb, paint, rgb, type Skin, scaleRgb } from '../model/mesh.ts'
import { headBones } from './beast.ts'
import { coatOf } from './coat.ts'
import { horns, sculptHead } from './head.ts'
import type { Hinge, Plan } from './plan.ts'
import type { Full } from './resolve.ts'
import { curve, Frame, type Rgb, Sculptor } from './sculpt.ts'

const V = (x: number, y: number, z: number) => new Vector3(x, y, z)

/**
 * Snakes, wyrms, and things that burst out of the ground. The body is built in
 * a straight line behind the head and bent along a path as it moves.
 */
export function buildSerpent(def: Full, detail: number): Plan {
  const b = def.serpent
  const S = def.size
  const R = b.thick * S
  const n = Math.round(clamp((S / R) * 0.8, 10, 30))
  const step = S / n
  const y0 = R
  const f = new Frame()
  let up: string | null = null
  for (let i = 0; i < n; i++) {
    f.add(`spine${i + 1}`, up, [0, y0, i * step])
    up = `spine${i + 1}`
  }
  const joint = V(0, y0, 0)
  f.add('head', 'spine1', joint)
  const radius = (t: number) => {
    // Neck, belly, and tail.
    const swell = t < b.middle ? smoothstep(0, b.middle, t) : 1
    const tail = b.buried ? 1 : 1 - smoothstep(b.middle, 1, t) ** 1.4
    return S * lerp(b.neck, b.thick, swell) * Math.max(tail, 0.02)
  }
  const petals: Hinge[] = []
  const r0 = radius(0)
  if (b.maw)
    for (let i = 0; i < 5; i++) {
      const a = ((i + 0.5) / 5) * TAU
      const bone = f.add(`petal${i + 1}`, 'head', V(Math.sin(a) * r0 * 0.98, y0 + Math.cos(a) * r0 * 0.98, -0.02 * r0))
      // Turning about this axis swings the tip outward.
      petals.push({ bone, axis: [Math.cos(a), -Math.sin(a), 0] })
    }
  else headBones(f, def, joint, def.head.size * R)

  const s = new Sculptor(f, def.seed, detail, n + 8)
  const m = s.mesh
  const coat = coatOf(def.coat, R * 5)
  const at = (z: number): Skin => {
    const x = z / step - 0.5
    const i = Math.floor(x)
    const w = x - i
    return [
      [clamp(i, 0, n - 1), 1 - w],
      [clamp(i + 1, 0, n - 1), w],
    ]
  }

  // --- skin: rings all the way down ---
  const rings = b.ridge === 'rings' || b.maw
  const ringLength = R * 0.42
  const cols = Math.max(9, Math.round(20 * Math.sqrt(detail)))
  const rows = Math.max(20, Math.round((rings ? (S / ringLength) * 4 : n * 3) * Math.sqrt(detail)))
  const groove = (z: number) => (rings ? Math.abs(Math.sin((z / ringLength) * Math.PI)) ** 0.6 : 1)
  const p = V(0, 0, 0)
  const nrm = V(0, 0, 0)
  {
    const start = m.count
    const first = m.index.length
    m.grid(cols, rows, (u, v) => {
      const z = v * S
      const a = u * TAU
      const deep = groove(z)
      const r = radius(v) * (rings ? 0.93 + 0.09 * deep : 1)
      nrm.set(Math.sin(a), Math.cos(a), 0)
      // Flatter underneath, where it rests.
      const under = nrm.y < 0 && !b.buried ? 1 + 0.16 * nrm.y : 1
      p.set(nrm.x * r * (b.buried ? 1 : 1.06), y0 + nrm.y * r * under, z)
      const c = scaleRgb(coat.color(p, nrm), rings ? 0.62 + 0.42 * deep : 1)
      return m.vertex(
        p,
        u * 6,
        v * 30,
        paint(c, { roughness: coat.roughness ?? 0.6, pattern: coat.pattern, glow: coat.glow?.(p) ?? 0 }),
        at(z),
      )
    })
    m.outward(start, first)
    m.smooth(start, first)
  }

  // --- the front end ---
  const head: Skin = s.bone('head')
  const flesh = rgb('#7c2630')
  const ivory = paint(rgb('#efe3c8'), { roughness: 0.35, pattern: 'bone' })
  let mouth = V(0, y0, -r0)
  let brow = V(0, y0 + r0, 0)
  if (b.maw) {
    // Lips, then a throat that goes down and down.
    const profile: [number, number][] = [
      [1.0, 0.16],
      [1.08, 0.02],
      [1.05, -0.1],
      [0.92, -0.14],
      [0.8, -0.06],
      [0.7, 0.2],
      [0.56, 0.62],
      [0.4, 1.1],
      [0.16, 1.5],
    ]
    const start = m.count
    const first = m.index.length
    m.grid(
      cols,
      profile.length - 1,
      (u, _v, _i, j) => {
        const a = u * TAU
        const [r, z] = profile[j]
        p.set(Math.sin(a) * r * r0, y0 + Math.cos(a) * r * r0, z * r0)
        nrm.set(Math.sin(a), Math.cos(a), 0)
        const inside = smoothstep(2.4, 4.4, j)
        const c = mixRgb(coat.color(p, nrm), scaleRgb(flesh, lerp(1.15, 0.25, smoothstep(4, 8, j))) as Rgb, inside)
        return m.vertex(
          p,
          u * 6,
          j * 0.3,
          paint(c, { roughness: lerp(0.6, 0.28, inside), glow: b.glow * smoothstep(5, 8, j) }),
          j === 0 ? [[f.id('head'), 0.5], ...at(0.16 * r0).map(([k, w]) => [k, w * 0.5] as const)] : head,
        )
      },
      true,
    )
    m.smooth(start, first)
    for (const [ring, r, z, l] of [
      [13, 0.78, 0.0, 0.3],
      [11, 0.66, 0.32, 0.24],
      [9, 0.52, 0.7, 0.18],
    ])
      for (let i = 0; i < ring; i++) {
        const a = ((i + r * 3) / ring) * TAU
        const root = V(Math.sin(a) * r * r0 * 1.02, y0 + Math.cos(a) * r * r0 * 1.02, z * r0)
        const inward = V(-Math.sin(a), -Math.cos(a), -0.35).normalize()
        s.spike(
          curve(
            [
              root,
              root.clone().addScaledVector(inward, l * r0 * 0.6),
              root
                .clone()
                .addScaledVector(inward, l * r0)
                .add(V(0, 0, 0.1 * r0)),
            ],
            5,
          ),
          (t) => 0.052 * r0 * (1 - t) ** 0.8,
          ivory,
          head,
          { sides: 6 },
        )
      }
    // Five thick lips that close to a point.
    petals.forEach(({ bone }, i) => {
      const a0 = ((i + 0.5) / 5) * TAU
      const skin: Skin = [[bone, 1]]
      const spot = (u: number, v: number, r: number, out: Vector3) => {
        const phi = v * 84 * DEG
        const a = a0 + (u - 0.5) * (TAU / 5) * 0.97
        const k = r * r0 * Math.cos(phi)
        return out.set(Math.sin(a) * k, y0 + Math.cos(a) * k, -r * r0 * 1.12 * Math.sin(phi) - 0.02 * r0)
      }
      for (const inner of [false, true]) {
        const from = m.count
        const f0 = m.index.length
        m.grid(
          6,
          7,
          (u, v) => {
            const edge = Math.abs(u - 0.5) * 2
            spot(u, v, inner ? 0.86 + 0.1 * edge ** 4 : 1 - 0.04 * edge ** 4 + 0.05 * Math.sin(v * 12) * (1 - v), p)
            nrm.set(p.x, p.y - y0, 0).normalize()
            const c = inner ? scaleRgb(flesh, 1.1 - 0.3 * v) : scaleRgb(coat.color(p, nrm), 0.82 + 0.3 * (1 - edge ** 2) - 0.2 * v)
            return m.vertex(
              p,
              u,
              v,
              paint(c, { roughness: inner ? 0.3 : (coat.roughness ?? 0.6), pattern: inner ? 'skin' : coat.pattern }),
              skin,
            )
          },
          inner,
        )
        m.smooth(from, f0)
        // The outside faces out.
        let sum = 0
        for (let k = from; k < m.count; k++) sum += m.normal[k * 3] * m.position[k * 3] + m.normal[k * 3 + 1] * (m.position[k * 3 + 1] - y0)
        if (sum < 0 !== inner) {
          for (let k = f0; k < m.index.length; k += 3) [m.index[k + 1], m.index[k + 2]] = [m.index[k + 2], m.index[k + 1]]
          m.smooth(from, f0)
        }
      }
      for (const e of [0.06, 0.94])
        for (let k = 0; k < 4; k++) {
          const root = spot(e, 0.24 + k * 0.17, 0.9, V(0, 0, 0))
          const mid = spot(0.5, 0.24 + k * 0.17, 0.35, V(0, 0, 0))
          const d = mid.sub(root).normalize()
          s.spike(
            [root, root.clone().addScaledVector(d, 0.12 * r0), root.clone().addScaledVector(d, 0.22 * r0)],
            (t) => 0.036 * r0 * (1 - t) ** 0.8,
            ivory,
            skin,
            { sides: 5 },
          )
        }
      const hook = spot(0.5, 0.94, 1, V(0, 0, 0))
      s.spike(
        curve(
          [
            hook,
            hook.clone().add(V(-Math.sin(a0) * 0.02 * r0, -Math.cos(a0) * 0.02 * r0, -0.2 * r0)),
            hook.clone().add(V(-Math.sin(a0) * 0.16 * r0, -Math.cos(a0) * 0.16 * r0, -0.34 * r0)),
          ],
          5,
        ),
        (t) => 0.07 * r0 * (1 - t) ** 0.8,
        paint(rgb('#3a2a24'), { roughness: 0.35, pattern: 'bone' }),
        skin,
        { sides: 6 },
      )
    })
    mouth = V(0, y0, -0.5 * r0)
  } else {
    const h = sculptHead(s, joint, def.head, R, coat)
    for (const d of def.horns) horns(s, d, h.space, h.r, head, def.head.width, h.surface)
    mouth = h.space(0, -0.1, 0.98 + def.head.snout.length * 0.95)
    brow = h.space(0, 0.98, 0.35)
  }

  // --- along the back ---
  const ink = rgb(b.ridgeColor)
  const spikes =
    b.ridge === 'spines' || b.ridge === 'fin' ? Math.round(n * 2.2) : b.ridge === 'plates' ? n * 2 : b.maw ? Math.round(S / ringLength) : 0
  for (let i = 1; i < spikes; i++) {
    const t = i / spikes
    const z = t * S * 0.94
    const r = radius(t)
    const tall = r * (b.ridge === 'fin' ? 1.1 : 0.62) * (0.5 + 0.5 * Math.sin(Math.min(1, t * 1.4 + 0.12) * Math.PI))
    const around = b.maw ? [-1.9, -0.95, 0, 0.95, 1.9] : [0]
    for (const a of around) {
      const out = V(Math.sin(a), Math.cos(a), 0)
      const root = V(0, y0, z).addScaledVector(out, r * 0.94)
      const k = b.maw ? 0.42 : 1
      s.spike(
        curve(
          [
            root,
            root
              .clone()
              .addScaledVector(out, tall * k * 0.55)
              .add(V(0, 0, tall * k * 0.12)),
            root
              .clone()
              .addScaledVector(out, tall * k)
              .add(V(0, 0, tall * k * 0.75)),
          ],
          5,
        ),
        (u) => r * (b.ridge === 'plates' ? 0.3 : 0.12) * (b.maw ? 0.8 : 1) * (1 - u) ** 0.8,
        (u) => paint(mixRgb(scaleRgb(ink, 0.5), ink, u), { roughness: 0.45, pattern: 'bone', glow: b.glow * u }),
        at(z),
        { flat: b.ridge === 'plates' ? 0.35 : 1, facing: V(1, 0, 0), sides: 6 },
      )
    }
  }

  const raised = Math.max(3, Math.round(n * b.raise))
  const id = (k: string) => f.id(k)
  const height = b.buried ? b.raise * S * 0.95 : Math.max(b.raise * S * 0.72, R * 2)
  return {
    kind: 'serpent',
    size: S,
    legLength: Math.max(height * 0.5, R * 2),
    height,
    frame: f,
    mesh: m,
    sheets: s.sheets.sheets,
    boneCount: s.sheets.boneCount,
    colliders: [],
    root: 0,
    spine: Array.from({ length: n }, (_, i) => i),
    neck: [],
    head: id('head'),
    jaw: b.maw ? -1 : id('jaw'),
    gape: b.maw ? 82 : 58,
    petals,
    tail: [],
    legs: [],
    wings: [],
    ears: [],
    eyes: b.maw ? [] : [id('eyeL'), id('eyeR')],
    spacing: step,
    belly: R,
    side: R,
    raised,
    buried: b.buried,
    sockets: [
      { name: 'head', bone: id('head'), at: brow.clone().sub(joint) },
      { name: 'eyes', bone: id('head'), at: V(0, 0.3 * r0, -0.6 * r0) },
      { name: 'mouth', bone: id('head'), at: mouth.clone().sub(joint) },
      { name: 'back', bone: Math.min(n - 1, raised - 1), at: V(0, R, 0) },
      { name: 'hip', bone: Math.min(n - 1, raised + 1), at: V(-R, 0, 0) },
      { name: 'chest', bone: Math.max(0, Math.round(raised * 0.4)), at: V(0, -R * 0.8, 0) },
      { name: 'tail', bone: n - 1, at: V(0, 0, step) },
    ],
  }
}
