import { clamp, DEG, hash01, lerp } from '@gf/core'
import { Vector3 } from 'three'
import { mixRgb, paint, rgb, type Skin, scaleRgb } from '../model/mesh.ts'
import type { WingShape } from './define.ts'
import type { WingPlan } from './plan.ts'
import { type Coat, cone, curve, type Frame, type Rgb, type Sculptor } from './sculpt.ts'

/** Degrees each finger or feather group points back from straight out, in the spread wing. */
const FINGERS = [6, 36, 66, 98]
const FINGER_LENGTH = [0.58, 0.6, 0.54, 0.46]
const PRIMARY = [10, 32, 54, 74]
const SECOND = [84, 90, 96]

const back = (side: number, deg: number) => new Vector3(side * Math.cos(deg * DEG), 0, Math.sin(deg * DEG))

/** Bones of both wings, spread flat to the sides. `root` is the right shoulder and `half` the reach of one wing. */
export function wingFrame(f: Frame, w: WingShape | null, root: Vector3, parent: string, half: number) {
  if (!w) return
  for (const side of [-1, 1] as const) {
    const n = `wing${side < 0 ? 'L' : 'R'}`
    const a = root.clone()
    a.x *= side
    const b = a.clone().add(new Vector3(side * 0.24 * half, 0.05 * half, 0.07 * half))
    const c = b.clone().add(new Vector3(side * 0.25 * half, 0.02 * half, -0.1 * half))
    f.add(`${n}A`, parent, a)
    if (w.style === 'insect') {
      f.add(`${n}B`, parent, a.clone().add(new Vector3(0, -0.01 * half, 0.08 * half)))
      continue
    }
    f.add(`${n}B`, `${n}A`, b)
    f.add(`${n}C`, `${n}B`, c)
    if (w.style === 'membrane') for (let i = 0; i < 4; i++) f.add(`${n}F${i}`, `${n}C`, c)
    else {
      for (let i = 0; i < 4; i++) f.add(`${n}F${i}`, `${n}C`, c.clone().add(new Vector3(side * 0.13 * half * (1 - i / 3), 0, 0.02 * half)))
      for (let i = 0; i < 3; i++)
        f.add(
          `${n}S${i}`,
          `${n}B`,
          c
            .clone()
            .lerp(b, 0.12 + i * 0.4)
            .add(new Vector3(0, 0, 0.015 * half)),
        )
    }
  }
}

/** Skin, feathers, or veined blades on the bones of `wingFrame`. `flank` is where the skin of the right wing meets the body. */
export function addWings(s: Sculptor, w: WingShape | null, half: number, coat: Coat, flank: { at: Vector3; skin: Skin }): WingPlan[] {
  if (!w) return []
  const f = s.frame
  const color = rgb(w.color)
  const tip = rgb(w.tip)
  const plans: WingPlan[] = []
  for (const side of [-1, 1] as const) {
    const n = `wing${side < 0 ? 'L' : 'R'}`
    const A = f.pos(`${n}A`)
    const bone = (k: string): Skin => [[f.id(`${n}${k}`), 1]]
    if (w.style === 'insect') {
      const up = new Vector3(0, 1, 0)
      for (const [k, deg, long, wide] of [
        ['A', 8, 1, 0.3],
        ['B', 34, 0.74, 0.27],
      ] as const)
        s.tuft(f.pos(`${n}${k}`).clone(), back(side, deg), up, long * half, wide * half * w.chord, [color, tip], bone(k), {
          full: 0.62,
          thick: 0.004 * half,
          rows: 8,
          pattern: 'scale',
          thin: 0.9,
          rough: 0.2,
        })
      plans.push({ side, arm: f.id(`${n}A`), fore: f.id(`${n}B`), hand: f.id(`${n}B`), fingers: [], second: [], style: w.style })
      continue
    }
    const B = f.pos(`${n}B`)
    const C = f.pos(`${n}C`)
    const r = w.style === 'membrane' ? 0.032 : 0.036
    s.body(
      [
        cone(A, r * 1.5 * half, B, r * half, bone('A'), { blend: 0.02 * half }),
        cone(B, r * half, C, r * 0.75 * half, bone('B'), { blend: 0.02 * half }),
      ],
      0.02 * half,
      w.style === 'membrane' ? { ...coat, color: () => mixRgb(color, tip, 0.35) } : coat,
    )
    const fingers = [0, 1, 2, 3].map((i) => f.id(`${n}F${i}`))
    const second = w.style === 'feather' ? [0, 1, 2].map((i) => f.id(`${n}S${i}`)) : []
    plans.push({ side, arm: f.id(`${n}A`), fore: f.id(`${n}B`), hand: f.id(`${n}C`), fingers, second, style: w.style })
    if (w.style === 'membrane') membrane(s, w, side, half, A, B, C, fingers, n, flank, color, tip)
    else feathers(s, w, side, half, A, B, C, fingers, second, n, color, tip)
  }
  return plans
}

function membrane(
  s: Sculptor,
  w: WingShape,
  side: -1 | 1,
  half: number,
  A: Vector3,
  B: Vector3,
  C: Vector3,
  fingers: number[],
  n: string,
  flank: { at: Vector3; skin: Skin },
  color: Rgb,
  tip: Rgb,
) {
  const m = s.mesh
  const id = (k: string) => s.frame.id(`${n}${k}`)
  const len = (i: number) => FINGER_LENGTH[i] * half * lerp(1, w.chord, i / 3)
  const sag = (i: number, t: number) => -0.05 * half * t * t * (0.4 + i * 0.3)
  const dark = paint(mixRgb(tip, [0, 0, 0], 0.25), { roughness: 0.6, pattern: 'leather' })
  for (let i = 0; i < 4; i++) {
    const d = back(side, FINGERS[i])
    const pts = [0, 0.35, 0.7, 1].map((t) =>
      C.clone()
        .addScaledVector(d, len(i) * t)
        .add(new Vector3(0, sag(i, t), 0)),
    )
    s.spike(curve(pts, 8), (t) => half * lerp(0.015, 0.004, t), dark, [[fingers[i], 1]], { sides: 5 })
  }
  // Thumb claw.
  s.spike(
    curve(
      [
        C,
        C.clone().add(new Vector3(side * 0.02 * half, 0.03 * half, -0.05 * half)),
        C.clone().add(new Vector3(side * 0.03 * half, 0, -0.09 * half)),
      ],
      6,
    ),
    (t) => 0.013 * half * (1 - t) ** 0.8,
    paint(rgb('#cbbd9c'), { roughness: 0.4, pattern: 'bone' }),
    [[id('C'), 1]],
    { sides: 6 },
  )

  // Rags: the free edge is bitten in at random places.
  const bite = (u: number, k: number) => {
    const x = u * 7 + k * 13.7
    const i = Math.floor(x)
    const deep = hash01(i, k, side > 0 ? 5 : 9)
    return 1 - w.torn * 0.55 * (deep > 0.45 ? deep : 0) * Math.sin((x - i) * Math.PI) ** 0.6
  }
  const p = new Vector3()
  const a = new Vector3()
  const b = new Vector3()
  const cols = Math.max(5, Math.round((w.torn > 0 ? 16 : 9) * Math.sqrt(s.detail)))
  const rows = Math.max(4, Math.round(8 * Math.sqrt(s.detail)))
  const sheet = (at: (u: number, v: number) => Skin) => {
    for (const under of [false, true]) {
      const start = m.count
      const first = m.index.length
      m.grid(
        cols,
        rows,
        (u, v) => {
          const skin = at(u, v)
          const edge = Math.max(v ** 3, (Math.abs(u - 0.5) * 2) ** 6 * 0.5)
          const c = mixRgb(color, tip, edge * 0.8)
          p.y += under ? -0.004 * half : 0
          return m.vertex(
            p,
            u,
            v,
            paint(under ? scaleRgb(c, 0.8) : c, { roughness: 0.55, pattern: 'leather', thin: 0.75, glow: w.glow * (1 - edge) * 0.3 }),
            skin,
          )
        },
        side > 0 === under,
      )
      m.smooth(start, first)
      // Whichever way the winding came out, the top faces up.
      let up = 0
      for (let i = start; i < m.count; i++) up += m.normal[i * 3 + 1]
      if (up < 0 !== under) {
        for (let i = first; i < m.index.length; i += 3) {
          const k = m.index[i + 1]
          m.index[i + 1] = m.index[i + 2]
          m.index[i + 2] = k
        }
        m.smooth(start, first)
      }
    }
  }
  for (let i = 0; i < 3; i++)
    sheet((u, v) => {
      const d = lerp(FINGERS[i], FINGERS[i + 1], u)
      const l = lerp(len(i), len(i + 1), u) * (1 - 0.17 * Math.sin(u * Math.PI) * v) * (v > 0.5 ? lerp(1, bite(u, i), (v - 0.5) * 2) : 1)
      p.copy(C)
        .addScaledVector(back(side, d), l * v)
        .add(a.set(0, lerp(sag(i, v), sag(i + 1, v), u) - 0.045 * half * Math.sin(u * Math.PI) * v, 0))
      return [
        [fingers[i], 1 - u],
        [fingers[i + 1], u],
      ]
    })
  const end = C.clone()
    .addScaledVector(back(side, FINGERS[3]), len(3))
    .add(new Vector3(0, sag(3, 1), 0))
  const root = flank.at.clone()
  root.x *= side
  sheet((u, v) => {
    // From the last finger to the flank.
    if (u < 0.5) a.lerpVectors(C, B, u * 2)
    else a.lerpVectors(B, A, u * 2 - 1)
    b.lerpVectors(end, root, u)
    b.z -= 0.14 * half * Math.sin(u * Math.PI) * w.chord
    p.lerpVectors(a, b, v * (v > 0.5 ? lerp(1, bite(u, 7), (v - 0.5) * 2) : 1))
    p.y -= 0.05 * half * Math.sin(u * Math.PI) * Math.sin(v * Math.PI * 0.7)
    const lead: [number, number][] =
      u < 0.25
        ? [
            [id('C'), 1 - u * 4],
            [id('B'), u * 4],
          ]
        : u < 0.7
          ? [[id('B'), 1]]
          : [
              [id('B'), (1 - u) / 0.3],
              [id('A'), 1 - (1 - u) / 0.3],
            ]
    const trail: [number, number][] = [[fingers[3], 1 - u], ...flank.skin.map(([k, x]): [number, number] => [k, x * u])]
    return [...lead.map(([k, x]): [number, number] => [k, x * (1 - v)]), ...trail.map(([k, x]): [number, number] => [k, x * v])]
  })
}

function feathers(
  s: Sculptor,
  w: WingShape,
  side: -1 | 1,
  half: number,
  A: Vector3,
  B: Vector3,
  C: Vector3,
  fingers: number[],
  second: number[],
  n: string,
  color: Rgb,
  tip: Rgb,
) {
  const up = new Vector3(0, 1, 0)
  const { rng } = s
  const group = (bones: number[], t: number): Skin => {
    const x = clamp(t, 0, 0.9999) * (bones.length - 1)
    const i = Math.floor(x)
    return [
      [bones[i], 1 - (x - i)],
      [bones[i + 1], x - i],
    ]
  }
  const along = (list: number[], t: number) => {
    const x = clamp(t, 0, 0.9999) * (list.length - 1)
    const i = Math.floor(x)
    return lerp(list[i], list[i + 1], x - i)
  }
  const shade = () => 0.9 + 0.2 * rng.float()
  const low = s.detail < 0.5
  const np = low ? 6 : 9
  for (let j = 0; j < np; j++) {
    const t = j / (np - 1)
    const root = C.clone().add(new Vector3(side * 0.13 * half * (1 - t), -0.004 * half * j, 0.012 * half))
    const long = half * lerp(0.5, 0.34, t) * (t < 0.12 ? 0.9 : 1)
    const c = scaleRgb(color, shade()) as Rgb
    s.tuft(root, back(side, along(PRIMARY, t)), up, long, half * 0.085, [c, mixRgb(c, tip, 0.9)], group(fingers, t), {
      full: 0.55,
      thick: 0.005 * half,
      rows: 6,
      pattern: 'plain',
      rough: 0.6,
      curl: -0.05,
      thin: 0.25,
    })
  }
  const ns = low ? 6 : 9
  for (let j = 0; j < ns; j++) {
    const t = j / (ns - 1)
    const root = C.clone()
      .lerp(B, t * 1.1)
      .add(new Vector3(0, -0.004 * half - 0.002 * half * j, 0.01 * half))
    const c = scaleRgb(color, shade()) as Rgb
    s.tuft(root, back(side, along(SECOND, t)), up, half * 0.3 * w.chord, half * 0.095, [c, mixRgb(c, tip, 0.7)], group(second, t), {
      full: 0.6,
      thick: 0.005 * half,
      rows: 5,
      pattern: 'plain',
      rough: 0.6,
      curl: -0.06,
      thin: 0.25,
    })
  }
  // Feathers by the shoulder, then two rows of coverts that hide every root.
  const arm = (t: number): { p: Vector3; skin: Skin } => {
    // 0 is the hand, 1 the shoulder.
    if (t < 0.5) return { p: C.clone().lerp(B, t * 2), skin: [[s.frame.id(`${n}B`), 1]] }
    return { p: B.clone().lerp(A, t * 2 - 1), skin: [[s.frame.id(`${n}A`), 1]] }
  }
  for (let j = 0; j < 4; j++) {
    const { p, skin } = arm(0.56 + j * 0.12)
    const c = scaleRgb(color, shade()) as Rgb
    s.tuft(p, back(side, 100), up, half * 0.26 * w.chord, half * 0.11, [c, mixRgb(c, tip, 0.5)], skin, {
      full: 0.6,
      thick: 0.006 * half,
      pattern: 'plain',
      rough: 0.6,
    })
  }
  for (const [row, long] of [
    [0, 0.2],
    [1, 0.12],
  ])
    for (let j = 0; j < (low ? 7 : 13); j++) {
      const t = j / (low ? 6 : 12)
      const { p, skin } = arm(t)
      const c = scaleRgb(mixRgb(color, tip, row ? 0.05 : 0.2), shade() * (row ? 1.12 : 1)) as Rgb
      for (const y of [1, -1])
        s.tuft(
          p.clone().add(new Vector3(0, y * (0.008 + row * 0.01) * half, (row ? -0.012 : 0.002) * half)),
          back(side, lerp(74, 98, Math.min(1, t * 2)))
            .add(new Vector3(0, -y * 0.05, 0))
            .normalize(),
          new Vector3(0, y, 0),
          half * long,
          half * 0.075,
          [c, scaleRgb(c, 0.92) as Rgb],
          skin,
          { full: 0.5, thick: 0.007 * half, rows: 3, pattern: 'plain', rough: 0.62 },
        )
    }
  for (let j = 0; j < 5; j++) {
    const c = scaleRgb(color, shade()) as Rgb
    s.tuft(
      C.clone().add(new Vector3(side * 0.028 * half * j, 0.012 * half, -0.005 * half)),
      back(side, 30 + 9 * (4 - j)),
      up,
      half * 0.17,
      half * 0.07,
      [c, mixRgb(c, tip, 0.3)],
      [[s.frame.id(`${n}C`), 1]],
      { full: 0.5, thick: 0.008 * half, rows: 3, pattern: 'plain', rough: 0.6 },
    )
  }
}
