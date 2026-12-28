import { clamp, lerp, Rng, smoothstep } from '@gf/core'
import { Vector3 } from 'three'
import { foliageCell } from './atlas.ts'
import type { BuildOptions, Built, BuiltLod } from './build.ts'
import { OPEN } from './depth.ts'
import { type Flex, LeafMesh, WoodMesh } from './mesh.ts'
import type { CactusForm, LogForm, MushroomForm, PatchForm, Species } from './species.ts'

const UP = new Vector3(0, 1, 0)
const STILL: Flex = { lean: 0, sway: 0, phase: 0 }

const one = (wood: WoodMesh | null, leaves: LeafMesh | null, page: number): BuiltLod => ({
  wood: wood && wood.triangles > 0 ? wood.build() : null,
  leaves: leaves && leaves.triangles > 0 ? [{ page, geometry: leaves.build() }] : [],
  triangles: (wood?.triangles ?? 0) + (leaves?.triangles ?? 0),
})

/** Flowers, reeds, grain, ground cover, and litter: painted cards that stand, lie, or cover a cushion. */
export function buildPatch(sp: Species, form: PatchForm, o: BuildOptions): Built {
  const rng = new Rng(o.seed)
  const height = rng.fork('size').range(sp.height[0], sp.height[1]) * lerp(0.5, 1, o.age)
  const cell = foliageCell(o.foliage ?? sp.leaf.foliage)
  const spread = form.spread * height
  const lods = [1, 0.5, 0.25].map((share) => {
    const m = new LeafMesh()
    const r = rng.fork('cards')
    const n = Math.max(1, Math.round(form.cards * share))
    const grow = 1 / Math.sqrt(Math.max(0.3, share)) ** 0.7
    for (let i = 0; i < form.cards; i++) {
      const a = i * 2.39996 + r.range(-0.5, 0.5)
      const d = spread * Math.sqrt((i + 0.4) / form.cards) * (form.cards > 1 ? 1 : 0)
      const h = height * r.range(0.72, 1.08) * grow
      const hue = r.float()
      const phase = r.float()
      const tilt = (form.lean ?? 0.22) * (d / Math.max(0.01, spread))
      const flip = r.chance(0.5)
      const roll = r.range(0, 6.28)
      if (i >= n) continue
      const dir = new Vector3(Math.cos(a), 0, Math.sin(a))
      if (form.flat) {
        const s = height * form.aspect * 0.5 * r.range(0.8, 1.2) * grow
        const c = Math.cos(roll) * s
        const q = Math.sin(roll) * s
        const y = 0.012 + i * 0.004
        const at = dir.clone().multiplyScalar(d)
        flatCard(
          m,
          [
            new Vector3(at.x - c + q, y, at.z - q - c),
            new Vector3(at.x + c + q, y, at.z + q - c),
            new Vector3(at.x + c - q, y, at.z + q + c),
            new Vector3(at.x - c - q, y, at.z - q + c),
          ],
          cell,
          hue,
        )
        continue
      }
      if (form.dome !== undefined) {
        // Cards over a cushion, like a small round crown sitting on the ground.
        const y = clamp(1 - ((i + 0.5) / form.cards) * 1.12, -0.1, 1)
        const q = Math.sqrt(Math.max(0, 1 - y * y))
        const out = new Vector3(Math.cos(a) * q, y, Math.sin(a) * q)
        const s = height * form.dome * r.range(0.8, 1.2) * grow
        m.add({
          center: new Vector3(out.x * spread * 0.8, Math.max(s * 0.55, out.y * height * 0.72 + s * 0.2), out.z * spread * 0.8),
          width: s,
          height: s,
          roll: r.range(-0.6, 0.6),
          normal: out.clone().addScaledVector(UP, 0.4).normalize(),
          facing: 0.78,
          puff: new Vector3(0, height * 0.1, 0),
          light: clamp(0.25 + y * 0.6, 0, 1),
          hue: hue * 0.6 + 0.2,
          snow: smoothstep(0, 0.7, y),
          open: clamp(0.4 + y * 0.6, 0.2, 1),
          flex: { lean: 0, sway: sp.wind.sway * 0.05 * height, phase },
          flutter: sp.wind.flutter,
          flip,
          cell: cell.cell,
          grid: cell.grid,
        })
        continue
      }
      const axis = UP.clone().addScaledVector(dir, tilt).normalize()
      m.add({
        center: dir
          .clone()
          .multiplyScalar(d)
          .addScaledVector(axis, h * 0.5 - 0.02),
        width: h * form.aspect * 0.5,
        height: h * 0.5,
        roll: 0,
        normal: UP.clone().addScaledVector(dir, 0.35).normalize(),
        facing: 1,
        axis,
        puff: new Vector3(0, -height * 0.4, 0),
        puffWeight: 0.35,
        light: 0.42 + r.range(-0.08, 0.14),
        hue,
        snow: 0.35,
        open: 1,
        flex: { lean: 0, sway: 0, phase },
        flutter: sp.wind.flutter,
        flip,
        cell: cell.cell,
        grid: cell.grid,
      })
      // Bend from the root: only the top of the card moves.
      const last = m.flex.length
      for (let k = 0; k < 4; k++) m.flex[last - 16 + k * 4] = k > 1 ? sp.wind.lean * height * 0.32 : 0
    }
    return one(null, m, cell.page)
  })
  const cy = form.flat ? 0.05 : height / 2
  return { lods, height, girth: 0, clear: 0, center: [0, cy, 0], radius: Math.hypot(spread + height * form.aspect * 0.6, cy) * 1.1 }
}

function flatCard(m: LeafMesh, corners: Vector3[], cell: { cell: number; grid: number }, hue: number) {
  const first = m.position.length / 3
  const cu = (cell.cell % cell.grid) / cell.grid
  const cv = Math.floor(cell.cell / cell.grid) / cell.grid
  const uv = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
  corners.forEach((p, k) => {
    m.position.push(p.x, p.y, p.z)
    m.normal.push(0, 1, 0)
    m.uv.push(cu + uv[k][0] / cell.grid, cv + uv[k][1] / cell.grid)
    m.flex.push(0, 0, 0, 0)
    m.card.push(0, 0, 0, 0)
    m.bits.push(127 << 8, (Math.round(0.6 * 255) | (Math.round(hue * 255) << 8) | (255 << 16) | (255 << 24)) >>> 0, 0, OPEN)
  })
  m.index.push(first, first + 2, first + 1, first, first + 3, first + 2)
}

/** Ribbed columns, barrels, and stacks of pads. */
export function buildCactus(sp: Species, form: CactusForm, o: BuildOptions): Built {
  const rng = new Rng(o.seed)
  const height = rng.fork('size').range(sp.height[0], sp.height[1]) * lerp(0.4, 1, o.age)
  const girth = height * sp.girth
  const lods = [0, 1, 2].map((level) => {
    const m = new WoodMesh()
    const r = rng.fork('arms')
    const rows = [14, 7, 4][level]
    const sides = level === 0 ? form.ribs * 4 : level === 1 ? form.ribs : 6
    const ribbed =
      level < 2
        ? (a: number) => 1 + form.depth * (Math.abs(Math.cos(a * form.ribs * 0.5)) ** 0.7 * 2 - 1) * (level === 0 ? 1 : 0.4)
        : undefined
    const column = (points: Vector3[], radius: number, from: number) => {
      const n = points.length
      m.tube({
        points,
        radii: points.map((_, i) => {
          const t = i / (n - 1)
          return (
            radius *
            (from > 0 ? smoothstep(-0.25, 0.25, t) : lerp(0.86, 1, smoothstep(0, 0.4, t))) *
            Math.sqrt(Math.max(0.0004, 1 - clamp((t - 0.86) / 0.14, 0, 1) ** 2))
          )
        }),
        sides,
        flex: () => STILL,
        shade: () => 1,
        around: Math.max(1, form.ribs / 4),
        along: 0.7,
        shape: ribbed,
      })
    }
    if (form.shape === 'pads') {
      const pads: [Vector3, Vector3, number][] = [[new Vector3(0, -0.02, 0), UP.clone(), height * 0.24]]
      for (let i = 0; i < pads.length && pads.length < 11; i++) {
        const [p, d, s] = pads[i]
        const tip = p.clone().addScaledVector(d, s * 1.8)
        for (let k = 0; k < 2; k++) {
          const a = r.range(-1.0, 1.0) + (k ? 0.5 : -0.5)
          const b = r.range(-0.4, 0.4)
          if (s > height * 0.11)
            pads.push([
              tip.clone().addScaledVector(d, -s * 0.12),
              new Vector3(Math.sin(a) + d.x * 0.4, Math.cos(a) + 0.3, Math.sin(b)).normalize(),
              s * r.range(0.74, 0.92),
            ])
        }
      }
      for (const [p, d, s] of pads) {
        const n = level === 0 ? 7 : 4
        m.tube({
          points: Array.from({ length: n + 1 }, (_, i) => p.clone().addScaledVector(d, (i / n) * s * 1.9)),
          radii: Array.from({ length: n + 1 }, (_, i) => s * Math.max(0.03, Math.sin(((i / n) * 0.94 + 0.05) * Math.PI) ** 0.62) * 0.8),
          sides: level === 0 ? 12 : 6,
          flex: () => STILL,
          shade: () => 1,
          around: 2,
          along: 0.4,
          // Flat across, round along.
          shape: (a) => 0.24 + 0.76 * Math.abs(Math.cos(a)) ** 0.9,
        })
      }
      return one(m, null, 0)
    }
    const lean = r.range(-0.03, 0.03)
    column(
      Array.from(
        { length: rows + 1 },
        (_, i) => new Vector3(lean * height * (i / rows) ** 2, (i / rows) * height - (i === 0 ? 0.05 : 0), 0),
      ),
      girth,
      0,
    )
    const arms = Math.round(form.arms * o.age * r.range(0.6, 1.3))
    for (let i = 0; i < arms; i++) {
      const a = i * 2.39996 + r.range(-0.4, 0.4)
      const y = height * r.range(0.32, 0.58)
      const out = girth * r.range(2.6, 3.8)
      const up = height * r.range(0.2, 0.42)
      const dir = new Vector3(Math.cos(a), 0, Math.sin(a))
      const n = level === 0 ? 9 : 5
      const points = Array.from({ length: n + 1 }, (_, k) => {
        const t = k / n
        const bend = smoothstep(0, 0.45, t)
        return new Vector3(0, y + up * Math.max(0, t - 0.22) * 1.28 + bend * girth * 0.3, 0).addScaledVector(
          dir,
          girth * 0.3 + out * Math.sin(Math.min(1, t * 2.1) * Math.PI * 0.5),
        )
      })
      column(points, girth * r.range(0.6, 0.78), 1)
    }
    return one(m, null, 0)
  })
  const reach = form.shape === 'pads' ? height * 0.6 : girth * 5
  return { lods, height, girth, clear: height, center: [0, height / 2, 0], radius: Math.hypot(height / 2, reach) * 1.05 }
}

/** A little family of mushrooms, or shelves growing from bark. */
export function buildMushrooms(sp: Species, form: MushroomForm, o: BuildOptions): Built {
  const rng = new Rng(o.seed)
  const height = rng.fork('size').range(sp.height[0], sp.height[1])
  const lods = [0, 1].map((level) => {
    const m = new WoodMesh()
    const r = rng.fork('caps')
    for (let i = 0; i < form.count; i++) {
      const a = i * 2.39996 + r.range(-0.5, 0.5)
      const d = height * 0.75 * Math.sqrt(i) * r.range(0.8, 1.2)
      const h = height * r.range(0.45, 1) * (i === 0 ? 1.05 : 0.9)
      const cap = h * form.cap * r.range(0.85, 1.15)
      const tilt = r.range(0, 0.22)
      const b = r.range(0, 6.28)
      if (level === 1 && i >= Math.ceil(form.count / 2)) continue
      const foot = new Vector3(Math.cos(a) * d, -0.01, Math.sin(a) * d)
      const lean = new Vector3(Math.cos(b) * tilt, 1, Math.sin(b) * tilt).normalize()
      const top = foot.clone().addScaledVector(lean, h)
      const sides = level === 0 ? 10 : 5
      if (!form.shelf)
        m.tube({
          points: [foot, foot.clone().lerp(top, 0.4), top.clone().addScaledVector(lean, -cap * 0.1)],
          radii: [cap * 0.26, cap * 0.17, cap * 0.15],
          sides: level === 0 ? 7 : 4,
          flex: () => STILL,
          shade: (k) => 0.7 + k * 0.1,
          around: 1,
          along: 0.3,
          offset: 300,
        })
      // The cap: a dome with a rolled edge, then the gills underneath.
      const n = level === 0 ? 5 : 3
      const points: Vector3[] = []
      const radii: number[] = []
      const deep = cap * lerp(0.35, 1.2, form.bell)
      points.push(top.clone().addScaledVector(lean, -deep * 0.3))
      radii.push(cap * 0.16)
      points.push(top.clone().addScaledVector(lean, -deep * 0.42))
      radii.push(cap * 0.97)
      for (let k = 0; k <= n; k++) {
        const t = k / n
        points.push(top.clone().addScaledVector(lean, -deep * 0.4 + deep * Math.sin(t * Math.PI * 0.5)))
        radii.push(cap * Math.max(0.01, Math.cos(t * Math.PI * 0.5) ** 0.75))
      }
      const from = m.uv.length
      m.tube({ points, radii, sides, flex: () => STILL, shade: (k) => (k < 2 ? 0.55 : 1), around: 2, along: 0.3 })
      // The underside and stem borrow the pale "cut wood" color.
      for (let k = from; k < from + (sides + 1) * 2 * 2; k += 2) {
        m.uv[k] = 100
        m.uv[k + 1] = 100
      }
    }
    // Stems were given a far offset along the bark; turn them pale too.
    for (let k = 0; k < m.uv.length; k += 2) if (m.uv[k + 1] >= 900) m.uv[k] = m.uv[k + 1] = 100
    return one(m, null, 0)
  })
  const reach = height * (1 + Math.sqrt(form.count) * 0.8)
  return { lods, height, girth: 0, clear: 0, center: [0, height / 2, 0], radius: reach * 1.1 }
}

/** A fallen trunk along X, sunk a little into the ground. */
export function buildLog(sp: Species, form: LogForm, o: BuildOptions): Built {
  const rng = new Rng(o.seed)
  const length = rng.fork('size').range(sp.height[0], sp.height[1])
  const girth = length * sp.girth
  const lods = [0, 1, 2].map((level) => {
    const m = new WoodMesh()
    const r = rng.fork('log')
    const n = [10, 5, 2][level]
    const bend = r.range(-0.08, 0.08) * length
    const at = (t: number) => new Vector3((t - 0.5) * length, girth * lerp(0.72, 0.6, t), Math.sin(t * Math.PI) * bend)
    const wobble = r.range(0, 6.28)
    const points = Array.from({ length: n + 1 }, (_, i) => at(i / n))
    const sides = [14, 8, 5][level]
    const along = sp.bark.scale ?? 0.9
    const shape = (a: number, i: number) => 1 + 0.07 * Math.sin(a * 2 + wobble + i * 0.5) + 0.04 * Math.sin(a * 5 + i)
    const radii = points.map((_, i) => girth * lerp(1, 0.72, i / n) * (i === 0 ? 1.06 : 1))
    const first = m.position.length / 3
    m.tube({
      points,
      radii,
      sides,
      flex: () => STILL,
      shade: () => 0.85,
      around: Math.max(1, Math.round((girth * Math.PI * 2) / along)),
      along,
      shape,
      cap: true,
    })
    m.cap(points[0], new Vector3(-1, 0, 0), first, sides, STILL, true)
    if (level < 2)
      for (let i = 0; i < form.stubs; i++) {
        const t = r.range(0.2, 0.92)
        const a = r.range(0.35, 1.25) * r.sign()
        const d = new Vector3(r.range(0.4, 1.1), Math.cos(a), Math.sin(a)).normalize()
        const s = girth * r.range(0.14, 0.27)
        const len = girth * r.range(0.5, 1.9)
        const p = at(t)
        const bend = new Vector3(r.range(0, 0.5), r.range(-0.2, 0.4), 0).multiplyScalar(len * 0.5)
        m.tube({
          points: [
            p,
            p.clone().addScaledVector(d, girth * 0.8),
            p
              .clone()
              .addScaledVector(d, girth * 0.8 + len * 0.5)
              .addScaledVector(bend, 0.3),
            p
              .clone()
              .addScaledVector(d, girth * 0.8 + len)
              .add(bend),
          ],
          radii: [s * 1.7, s, s * 0.8, s * 0.55],
          sides: level === 0 ? 7 : 4,
          flex: () => STILL,
          shade: () => 0.95,
          around: 1,
          along,
          cap: true,
        })
      }
    return one(m, null, 0)
  })
  return { lods, height: girth * 1.7, girth, clear: length, center: [0, girth * 0.7, 0], radius: length * 0.56 }
}

/** What's left after a tree is cut or falls. */
export function buildStump(sp: Species, o: BuildOptions, girth?: number): Built {
  const rng = new Rng(o.seed)
  const height = rng.fork('size').range(sp.height[0], sp.height[1])
  const g = girth ?? height * sp.girth
  const lods = [0, 1].map((level) => {
    const m = new WoodMesh()
    const r = rng.fork('stump')
    const lobes = r.int(4, 6)
    const p0 = r.range(0, 6.28)
    const along = sp.bark.scale ?? 0.9
    const rows = level === 0 ? [-0.1, 0.02, 0.1, 0.22, 0.42, 0.7, 1] : [-0.1, 0.12, 1]
    const points = rows.map((t) => new Vector3(0, t * height, 0))
    m.tube({
      points,
      radii: points.map((p) => g * (1 + 0.75 * Math.exp(-Math.max(0, p.y) / (g * 0.6)))),
      sides: level === 0 ? 20 : 8,
      flex: () => STILL,
      shade: (i) => 0.6 + 0.4 * (i / (points.length - 1)),
      around: Math.max(1, Math.round((g * Math.PI * 2) / along)),
      along,
      shape: (a, i) =>
        1 +
        0.3 * Math.exp(-Math.max(0, points[i].y) / (g * 0.6)) * (Math.abs(Math.cos((a + p0) * lobes * 0.5)) ** 0.8 * 1.6 - 0.8) +
        0.02 * Math.sin(a * 7),
      cap: true,
    })
    return one(m, null, 0)
  })
  return { lods, height, girth: g, clear: height, center: [0, height / 2, 0], radius: Math.hypot(height / 2, g * 2.2) * 1.1 }
}
