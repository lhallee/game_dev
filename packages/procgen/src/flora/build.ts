import { clamp, hypot, lerp, Rng, smoothstep } from '@gf/core'
import type { BufferGeometry } from 'three'
import { Vector3 } from 'three'
import { type FoliageCell, foliageCell } from './atlas.ts'
import type { LeafLook } from './look.ts'
import { type Card, type Flex, LeafMesh, WoodMesh } from './mesh.ts'
import { crownProfiles, growSkeleton, type Limb, profileAt, type Skeleton, type TreeForm } from './skeleton.ts'
import type { ConiferForm, FrondForm, Species, StemForm } from './species.ts'

/** Raw geometry for one level of detail. Leaves are grouped by atlas page and colors. */
export interface BuiltLod {
  wood: BufferGeometry | null
  leaves: BuiltLeaves[]
  triangles: number
}

export interface BuiltLeaves {
  page: number
  geometry: BufferGeometry
  /** Colors when they aren't the plant's own leaves: 'bark' for bare twigs, or a look for ivy and moss. */
  look?: LeafLook | 'bark'
}

export interface Built {
  lods: BuiltLod[]
  height: number
  /** Trunk radius at chest height, 0 for plants without one. */
  girth: number
  /** Height below which the trunk is bare, for collision. */
  clear: number
  center: [number, number, number]
  radius: number
}

export interface BuildOptions {
  seed: number
  /** 0 is a sapling, 1 is mature. */
  age: number
  /** Painting for the leaves this season, or null for bare. */
  foliage: string | null
  /** Share of leaves. */
  leaves: number
  /** 0..1, weighs branches down. */
  snow: number
  ivy: number
}

/** Colors of ivy on a trunk. */
const IVY: LeafLook = { shade: '#16402f', base: '#37703c', light: '#94bb60', glow: 0.35 }

/** The most triangles each level may use. Levels aim for these, and tests hold them to it. */
export const LOD_BUDGET = [12000, 3000, 600]

interface Detail {
  /** Leave out wood thinner than this share of the trunk. */
  thinnest: number
  sides(r: number): number
  /** Keep every nth point along a limb. */
  skip: number
  budget: number
}
const details = (girth: number): Detail[] => [
  { thinnest: 0, sides: (r) => clamp(Math.round(4 + (r / girth) * 11), 4, 14), skip: 1, budget: LOD_BUDGET[0] },
  { thinnest: 0.11, sides: (r) => clamp(Math.round(3 + (r / girth) * 5), 3, 8), skip: 2, budget: LOD_BUDGET[1] },
  { thinnest: 0.4, sides: () => 4, skip: 4, budget: LOD_BUDGET[2] },
]

const v0 = new Vector3()
const v1 = new Vector3()
const UP = new Vector3(0, 1, 0)

/** Draws the trunk, branches, and roots of a skeleton. `leafy` is its share of leaves, which darken the wood they surround. */
function wood(
  sk: Skeleton,
  form: TreeForm['trunk'],
  sp: Species,
  d: Detail,
  rng: Rng,
  o: { cutTop?: boolean; leafy?: number } = {},
): WoodMesh {
  const mesh = new WoodMesh()
  const g = sk.girth
  const flare = form.flare ?? 0.7
  const lobes = Math.round(rng.range(4, 7))
  const lobePhase = rng.range(0, 6.28)
  const buttress = form.buttress ?? 0.25
  const meters = sp.bark.scale ?? 0.9
  const leafy = o.leafy ?? 0
  for (const l of sk.limbs) {
    const thick = l.radii[0]
    if (l.level > 0 && thick < g * d.thinnest) continue
    let points = l.points
    let radii = l.radii
    if (d.skip > 1 && points.length > 3) {
      const keep = points.map((_, i) => i).filter((i) => i === 0 || i === points.length - 1 || i % d.skip === 0)
      points = keep.map((i) => l.points[i])
      radii = keep.map((i) => l.radii[i])
    }
    const trunk = l.level === 0
    if (trunk) {
      // More rings where the roots flare, so the curve is smooth.
      const extra = d.skip === 1 ? [0.0, 0.12, 0.28, 0.5] : [0, 0.3]
      const [p0, p1] = points
      points = [...extra.map((t) => p0.clone().lerp(p1, t)), ...points.slice(1)]
      radii = [...extra.map((t) => lerp(radii[0], radii[1], t)), ...radii.slice(1)]
      points[0].y -= g * 0.9
    }
    const h = (i: number) => Math.max(0, points[i].y)
    const swell = (i: number) => (trunk ? Math.exp(-h(i) / (g * 2.1)) : 0)
    const reach = l.points[l.points.length - 1].distanceTo(l.points[0])
    mesh.tube({
      points,
      radii: trunk ? radii.map((r, i) => r * (1 + flare * swell(i) ** 1.4)) : radii,
      sides: trunk ? Math.max(d.sides(thick), d.skip === 1 ? 14 : 5) : d.sides(thick),
      flex: (i) => flexAt(sk, sp, points[i], l, reach, i / (points.length - 1)),
      shade: (i) =>
        (trunk ? smoothstep(-0.05, g * 1.6, h(i)) * 0.35 + 0.65 : 1) *
        lerp(1, 0.55, inCrown(sk, points[i])) *
        lerp(1, 0.3, amongLeaves(sk, points[i]) * leafy),
      around: Math.max(1, Math.round((thick * Math.PI * 2) / meters)),
      along: meters,
      offset: l.from,
      shape:
        trunk && buttress > 0
          ? (a, i) => 1 + buttress * swell(i) * (Math.abs(Math.cos((a + lobePhase) * lobes * 0.5)) ** 0.8 * 1.7 - 0.85)
          : undefined,
      cap: l.broken || (trunk && o.cutTop),
    })
  }
  if (d.skip === 1) roots(mesh, sk, form, meters, rng)
  return mesh
}

/** Roots that leave the trunk and dive into the soil. */
function roots(mesh: WoodMesh, sk: Skeleton, form: TreeForm['trunk'], meters: number, rng: Rng) {
  const n = form.roots ?? 5
  const g = sk.girth
  const base = sk.limbs[0].points[0]
  for (let i = 0; i < n; i++) {
    const a = ((i + rng.range(-0.3, 0.3)) / n) * Math.PI * 2
    const len = g * rng.range(3, 5.4)
    const r = g * rng.range(0.26, 0.42)
    const turn = rng.range(-0.5, 0.5)
    const points: Vector3[] = []
    const radii: number[] = []
    for (let k = 0; k <= 5; k++) {
      const t = k / 5
      const b = a + turn * t * t
      const out = g * 0.55 + len * t
      points.push(
        new Vector3(
          base.x + Math.cos(b) * out,
          base.y + g * 0.95 * (1 - t) ** 2.6 - r * 0.95 * t ** 1.5 - g * 0.05,
          base.z + Math.sin(b) * out,
        ),
      )
      radii.push(r * (1 - t * 0.72))
    }
    mesh.tube({ points, radii, sides: 6, flex: () => STILL, shade: (k) => 0.62 + k * 0.03, around: 1, along: meters })
  }
  for (let i = 0; i < (form.knees ?? 0); i++) {
    const a = i * 2.39996 + rng.range(-0.5, 0.5)
    const out = g * rng.range(3.2, 8)
    const h = g * rng.range(0.5, 1.7)
    const r = h * rng.range(0.2, 0.32)
    const lean = new Vector3(rng.range(-0.14, 0.14), 1, rng.range(-0.14, 0.14))
    const foot = new Vector3(base.x + Math.cos(a) * out, -0.06, base.z + Math.sin(a) * out)
    mesh.tube({
      points: [0, 0.18, 0.5, 0.85, 1].map((t) => foot.clone().addScaledVector(lean, h * t)),
      radii: [r * 1.9, r * 1.25, r * 0.85, r * 0.62, r * 0.12],
      sides: 7,
      flex: () => STILL,
      shade: (k) => 0.6 + k * 0.1,
      around: 1,
      along: meters,
    })
  }
}
const STILL: Flex = { lean: 0, sway: 0, phase: 0 }

/** Trunks lean like springs fixed at the ground; branches add their own swing toward the tip. */
function flexAt(sk: Skeleton, sp: Species, p: Vector3, l: Limb | null, reach: number, t: number): Flex {
  const w = sp.wind
  const h = clamp(p.y / sk.height, 0, 1.2)
  return { lean: w.lean * sk.height * 0.01 * h * h, sway: l && l.level > 0 ? w.sway * 0.06 * reach * t * t : 0, phase: l?.phase ?? 0 }
}

/** 1 deep inside the crown, 0 outside it. */
function inCrown(sk: Skeleton, p: Vector3): number {
  if (sk.puffs.length === 0) return 0
  const e = v0.subVectors(p, sk.center).divide(sk.spread).length()
  return smoothstep(1, 0.45, e)
}

/** How closely masses of leaves surround a spot, from 0 in the open to 1 inside one. */
function amongLeaves(sk: Skeleton, p: Vector3): number {
  let near = 0
  for (const q of sk.puffs) {
    v0.subVectors(p, q.center)
    v0.y /= q.flat
    near = Math.max(near, smoothstep(1.7, 0.8, v0.length() / q.radius))
  }
  return near
}

/** Tells how far a spot is from the surface of the nearest thick limb, in meters. */
function limbsOf(sk: Skeleton): (p: Vector3) => number {
  const parts: { a: Vector3; ab: Vector3; r: number }[] = []
  for (const l of sk.limbs)
    for (let i = 1; i < l.points.length; i++) {
      const r = (l.radii[i - 1] + l.radii[i]) / 2
      if (r > sk.girth * 0.16) parts.push({ a: l.points[i - 1], ab: l.points[i].clone().sub(l.points[i - 1]), r })
    }
  return (p) => {
    let near = Infinity
    for (const { a, ab, r } of parts) {
      const t = clamp(v0.subVectors(p, a).dot(ab) / Math.max(1e-6, ab.lengthSq()), 0, 1)
      near = Math.min(near, v0.copy(a).addScaledVector(ab, t).distanceTo(p) - r)
    }
    return near
  }
}

class Leaves {
  readonly groups: { page: number; look?: LeafLook | 'bark'; mesh: LeafMesh }[] = []
  page(c: FoliageCell, look?: LeafLook | 'bark'): LeafMesh {
    let g = this.groups.find((e) => e.page === c.page && e.look === look)
    if (!g) this.groups.push((g = { page: c.page, look, mesh: new LeafMesh() }))
    return g.mesh
  }
  get triangles() {
    return this.groups.reduce((n, g) => n + g.mesh.triangles, 0)
  }
  build(): BuiltLeaves[] {
    return this.groups.filter((g) => g.mesh.triangles > 0).map((g) => ({ page: g.page, look: g.look, geometry: g.mesh.build() }))
  }
}

const finish = (w: WoodMesh | null, l: Leaves): BuiltLod => ({
  wood: w && w.triangles > 0 ? w.build() : null,
  leaves: l.build(),
  triangles: (w?.triangles ?? 0) + l.triangles,
})

type LooseCard = Omit<Card, 'cell' | 'grid'>

/** Take the first `n` of a shuffled list and enlarge them to cover the same area. */
function thin(cards: LooseCard[], n: number, cell: FoliageCell, out: Leaves, grow = 0.94, look?: LeafLook | 'bark') {
  const m = out.page(cell, look)
  const take = Math.min(n, cards.length)
  const k = Math.max(1, Math.sqrt(cards.length / Math.max(1, take)) * grow)
  for (let i = 0; i < take; i++) {
    const c = cards[i]
    m.add({ ...c, width: c.width * k, height: c.height * k, cell: cell.cell, grid: cell.grid })
  }
}

// --- broad crowns ---

export function buildTree(sp: Species, form: TreeForm, o: BuildOptions): Built {
  const rng = new Rng(o.seed)
  const size = lerp(0.3, 1, o.age ** 0.8)
  const height = rng.fork('size').range(sp.height[0], sp.height[1]) * size
  const girth = height * sp.girth * lerp(0.7, 1, o.age)
  const puffs = Math.max(4, Math.round(form.crown.puffs * lerp(0.35, 1, o.age)))
  const sk = growSkeleton(
    {
      ...form,
      crown: { ...form.crown, puffs, puff: form.crown.puff * lerp(1.35, 1, o.age) },
      branch: { ...form.branch, rise: (form.branch.rise ?? 0.3) - o.snow * 0.2 },
    },
    height,
    girth,
    rng,
    { broken: sp.broken },
  )
  const bare = 1 - o.leaves
  if (bare > 0.5 && sp.twigs !== false) growTwigs(sk, rng.fork('fine'), form.branch.tip ?? 0.022)
  const leafRng = rng.fork('leaves')
  const cards = o.foliage && o.leaves > 0 ? crownCards(sk, sp, leafRng, o) : []
  const twigs = o.leaves < 0.98 && sp.twigs !== false ? twigCards(sk, sp, rng.fork('twigs'), bare) : []
  const hanging = sp.hanging && o.leaves > 0 ? hangingCards(sk, sp, rng.fork('hanging')) : []
  const ivy = o.ivy > 0 ? ivyCards(sk, sp, rng.fork('ivy'), o.ivy) : []
  const lods = details(girth).map((d, level) => {
    const w = wood(sk, form.trunk, sp, d, rng.fork('roots'), { leafy: cards.length > 0 ? o.leaves : 0 })
    const leaves = new Leaves()
    // Bare limbs matter most when there are no leaves to hide them.
    let left = Math.max(80, d.budget - w.triangles) / 2
    if (hanging.length > 0) {
      const n = Math.min(hanging.length, Math.round(left * 0.5))
      thin(hanging, n, foliageCell(sp.hanging!.foliage), leaves, 0.8, sp.hanging!.look)
      left -= n
    }
    if (ivy.length > 0 && level < 2) {
      const n = Math.min(ivy.length, Math.round(left * 0.18))
      thin(ivy, n, foliageCell('ivy'), leaves, 0.94, IVY)
      left -= n
    }
    if (twigs.length > 0) {
      const n = Math.min(twigs.length, Math.round(left * (cards.length > 0 ? 0.25 : 1)))
      thin(twigs, n, foliageCell('twigs'), leaves, 0.8, 'bark')
      left -= n
    }
    if (cards.length > 0 && o.foliage) thin(cards, Math.round(left * (level === 0 ? 0.86 : 1)), foliageCell(o.foliage), leaves)
    return finish(w, leaves)
  })
  return { lods, height, girth, clear: height * form.crown.base, ...bounds(sk) }
}

function bounds(sk: Skeleton): { center: [number, number, number]; radius: number } {
  const top = Math.max(sk.height, sk.center.y + sk.spread.y)
  const cy = top / 2
  const side = Math.max(sk.spread.x + Math.abs(sk.center.x), sk.spread.z + Math.abs(sk.center.z), 0.3)
  return { center: [0, cy, 0], radius: hypot(side, cy) * 1.08 }
}

/** Leaf clusters over the outside of every mass, brighter toward the top and the sun. */
function crownCards(sk: Skeleton, sp: Species, rng: Rng, o: BuildOptions): LooseCard[] {
  const leaf = sp.leaf
  const out: LooseCard[] = []
  const { center, spread, puffs } = sk
  const n = new Vector3()
  const dir = new Vector3()
  const crownDir = new Vector3()
  const puffMean = puffs.reduce((a, p) => a + p.radius, 0) / Math.max(1, puffs.length)
  const toLimb = limbsOf(sk)
  for (const p of puffs) {
    const count = Math.round((leaf.density ?? 88) * o.leaves * (p.radius / puffMean) ** 1.4) + 6
    const turn = rng.range(0, 6.28)
    for (let i = 0; i < count; i++) {
      // Even spacing over a ball.
      const y = 1 - (2 * (i + 0.5)) / count
      const a = i * 2.39996 + turn
      const r = Math.sqrt(1 - y * y)
      dir.set(Math.cos(a) * r, y, Math.sin(a) * r)
      if (y < -0.45 && rng.chance(0.55)) continue
      // Most sit near the surface; a few stray out and break the outline.
      const deep = rng.chance(leaf.loose ?? 0.14) ? rng.range(1, 1.2 + (leaf.loose ?? 0) * 0.5) : rng.range(0.6, 0.98)
      const c = new Vector3(dir.x * p.radius * deep, dir.y * p.radius * p.flat * deep, dir.z * p.radius * deep).add(p.center)
      // Skip leaves buried in a neighboring mass, and darken the ones near a seam.
      let buried = 0
      for (const q of puffs) {
        if (q === p) continue
        const d = v0.subVectors(c, q.center)
        d.y /= q.flat
        buried = Math.max(buried, 1 - d.length() / q.radius)
      }
      if (buried > 0.42) continue
      crownDir.subVectors(c, center).divide(spread)
      const e = clamp(crownDir.length(), 0, 1.2)
      const up = clamp((c.y - (center.y - spread.y)) / (spread.y * 2), 0, 1)
      const light = clamp(0.3 + dir.y * 0.3 + up * 0.26 + (e - 0.7) * 0.42 - buried * 0.35, 0, 1)
      n.copy(crownDir).normalize().multiplyScalar(0.62).addScaledVector(dir, 0.5).addScaledVector(UP, 0.16).normalize()
      const s = p.radius * (leaf.size ?? 0.5) * rng.range(0.74, 1.2) * (deep > 1 ? 0.7 : 1)
      // Leaves grow at the ends of branches. Around a thick limb, and on the side of a mass where its branch comes in, they
      // would hide how the tree is built. Seen from below, every limb would then look sawn off.
      if (dir.y < 0.45 && (toLimb(c) < s || (dir.dot(p.along) < -0.45 && rng.chance(0.85)))) continue
      out.push({
        center: c,
        width: s,
        height: s,
        roll: rng.range(-0.7, 0.7) + (dir.x > 0 ? -0.2 : 0.2),
        normal: n.clone(),
        facing: 0.76,
        puff: p.center.clone().lerp(center, 0.3),
        puffWeight: 0.5,
        light,
        hue: clamp(p.hue * 0.75 + rng.float() * 0.25, 0, 1),
        snow: smoothstep(0.05, 0.75, dir.y) * smoothstep(0.35, 0.8, e),
        open: clamp(smoothstep(0.25, 0.85, e) * 0.72 + 0.28 - buried * 0.9, 0.08, 1),
        flex: { ...flexAt(sk, sp, c, null, 0, 0), sway: sp.wind.sway * 0.06 * p.radius * 2.4, phase: p.hue },
        flutter: sp.wind.flutter,
        flip: rng.chance(0.5),
      })
    }
  }
  return rng.shuffle(out)
}

/** Directions fanning out from the end of a branch, mostly onward and up. */
function fanOut(p: Skeleton['puffs'][number], i: number, count: number, out: Vector3): Vector3 {
  const y = 1 - (1.5 * (i + 0.5)) / count
  const a = i * 2.39996 + p.hue * 6
  const r = Math.sqrt(Math.max(0, 1 - y * y))
  return out
    .set(Math.cos(a) * r, y * 0.85 + 0.22, Math.sin(a) * r)
    .addScaledVector(p.along, 0.6)
    .normalize()
}

/** Extra thin branches for trees with nothing to hide them. */
function growTwigs(sk: Skeleton, rng: Rng, tip: number) {
  const d = new Vector3()
  for (const p of sk.puffs) {
    for (let i = 0; i < 6; i++) {
      fanOut(p, i, 6, d)
      const len = p.radius * rng.range(0.7, 1.05)
      const side = new Vector3(rng.range(-1, 1), rng.range(-0.2, 0.8), rng.range(-1, 1)).multiplyScalar(len * 0.16)
      sk.limbs.push({
        points: [
          p.center.clone(),
          p.center
            .clone()
            .addScaledVector(d, len * 0.5)
            .add(side),
          p.center.clone().addScaledVector(d, len).addScaledVector(side, 1.3),
        ],
        radii: [tip * 0.72, tip * 0.48, tip * 0.2],
        level: 6,
        from: rng.float(),
        phase: p.hue,
      })
    }
  }
}

/** Painted twigs at the ends of bare branches. */
function twigCards(sk: Skeleton, sp: Species, rng: Rng, share: number): LooseCard[] {
  const out: LooseCard[] = []
  const dir = new Vector3()
  for (const p of sk.puffs) {
    const count = Math.max(2, Math.round(7 * share))
    for (let i = 0; i < count; i++) {
      fanOut(p, i, 6, dir)
      const s = p.radius * rng.range(0.55, 0.8)
      const e = clamp(v0.subVectors(p.center, sk.center).divide(sk.spread).length(), 0, 1)
      out.push({
        center: p.center.clone().addScaledVector(dir, s * (i < 6 ? 1.15 : 0.8)),
        width: s * 0.86,
        height: s,
        roll: 0,
        normal: dir.clone().addScaledVector(UP, 0.4).normalize(),
        facing: 0.92,
        axis: dir.clone(),
        lock: 0.9,
        puff: p.center,
        puffWeight: 0.4,
        light: 0.35 + e * 0.4,
        hue: p.hue,
        snow: 0.6,
        open: 1,
        flex: { ...flexAt(sk, sp, p.center, null, 0, 0), sway: sp.wind.sway * 0.05 * p.radius * 2, phase: p.hue },
        flutter: sp.wind.flutter * 0.25,
        flip: rng.chance(0.5),
      })
    }
  }
  return rng.shuffle(out)
}

/** Long strands under the crown: willow, moss, wisteria. */
function hangingCards(sk: Skeleton, sp: Species, rng: Rng): LooseCard[] {
  const h = sp.hanging!
  const out: LooseCard[] = []
  for (const p of sk.puffs) {
    const count = Math.round(h.count * rng.range(0.7, 1.2))
    for (let i = 0; i < count; i++) {
      const a = rng.range(0, Math.PI * 2)
      const r = p.radius * Math.sqrt(rng.float()) * 0.95
      const top = p.center.y + p.radius * p.flat * 0.35 * (1 - (r / p.radius) ** 2)
      // Uneven ends, so it hangs like hair and not like a curtain.
      const room = Math.max(0.4, top - h.clear - rng.float() ** 2 * sk.height * 0.2)
      const len = Math.min(room, h.length * sk.height * rng.range(0.6, 1.1))
      const c = new Vector3(p.center.x + Math.cos(a) * r, top - len / 2, p.center.z + Math.sin(a) * r)
      const e = clamp(hypot(c.x - sk.center.x, c.z - sk.center.z) / Math.max(sk.spread.x, sk.spread.z), 0, 1)
      const out1 = new Vector3(c.x - sk.center.x, 0, c.z - sk.center.z).normalize()
      out.push({
        center: c,
        width: len * (h.width ?? 0.3) * 0.5,
        height: len / 2,
        roll: 0,
        normal: out1.clone().addScaledVector(UP, 0.55).normalize(),
        facing: 0.8,
        axis: out1.multiplyScalar(-0.06).add(UP).normalize(),
        puff: sk.center,
        puffWeight: 0.35,
        light: clamp(0.12 + e * 0.4 + (c.y / sk.height) * 0.28 + rng.range(-0.08, 0.08), 0, 1),
        hue: p.hue * 0.7 + rng.float() * 0.3,
        snow: 0.15,
        open: 0.35 + e * 0.65,
        flex: { ...flexAt(sk, sp, c, null, 0, 0), sway: sp.wind.sway * 0.11 * len, phase: rng.float() },
        flutter: sp.wind.flutter * 0.7,
        flip: rng.chance(0.5),
      })
    }
  }
  return rng.shuffle(out)
}

/** Ivy climbing the trunk and lower limbs. */
function ivyCards(sk: Skeleton, sp: Species, rng: Rng, amount: number): LooseCard[] {
  const out: LooseCard[] = []
  const top = sk.height * lerp(0.15, 0.62, amount)
  for (const l of sk.limbs) {
    if (l.level > 1) continue
    for (let i = 0; i < l.points.length - 1; i++) {
      const p = l.points[i]
      if (p.y > top) continue
      const r = l.radii[i] * 1.05
      const thinning = 1 - p.y / top
      const count = Math.round((6 + r * 34) * amount * (0.35 + thinning))
      for (let k = 0; k < count; k++) {
        const a = rng.range(0, Math.PI * 2)
        const d = new Vector3(Math.cos(a), 0, Math.sin(a))
        const s = rng.range(0.14, 0.3) * (0.7 + 0.5 * amount)
        const at = p.clone().lerp(l.points[i + 1], rng.float())
        out.push({
          center: at.addScaledVector(d, r + s * 0.25),
          width: s,
          height: s,
          roll: rng.range(-1, 1),
          normal: d.clone().addScaledVector(UP, 0.35).normalize(),
          facing: 0.42,
          puff: p,
          puffWeight: 0.6,
          light: rng.range(0.3, 0.75),
          hue: rng.float(),
          snow: 0.3,
          open: 0.8,
          flex: flexAt(sk, sp, at, null, 0, 0),
          flutter: 0.3,
          flip: rng.chance(0.5),
        })
      }
    }
  }
  return rng.shuffle(out)
}

// --- conifers ---

/** A straight leader with boughs in rough tiers, each a drooping fan of needles. */
export function buildConifer(sp: Species, form: ConiferForm, o: BuildOptions): Built {
  const rng = new Rng(o.seed)
  const size = lerp(0.25, 1, o.age ** 0.85)
  const height = rng.fork('size').range(sp.height[0], sp.height[1]) * size
  const girth = height * sp.girth
  const w = rng.fork('boughs')
  const profile = typeof form.shape === 'string' ? crownProfiles[form.shape] : form.shape
  const base = height * form.base * o.age
  const width = (height * form.width) / 2
  const lean = w.range(-0.03, 0.03)
  const trunkAt = (y: number) => new Vector3(Math.sin(y * 0.3) * height * 0.004 + lean * y, y, Math.cos(y * 0.23) * height * 0.004)
  const steps = 16
  const trunk: Limb = {
    points: Array.from({ length: steps + 1 }, (_, i) => trunkAt((i / steps) * height * 0.985)),
    radii: Array.from({ length: steps + 1 }, (_, i) => girth * (1 - i / steps) ** 0.85 + 0.012),
    level: 0,
    from: 0,
    phase: 0,
  }
  interface Bough {
    points: Vector3[]
    across: Vector3
    dir: Vector3
    length: number
    /** 0 at the lowest bough, 1 at the top. */
    t: number
    phase: number
    hue: number
  }
  const boughs: Bough[] = []
  const load = o.snow * 0.5
  let y = base
  let turn = w.range(0, 6.28)
  while (y < height * 0.985) {
    const t = (y - base) / (height - base)
    const reach = profileAt(profile, t) * width
    const count = Math.max(3, Math.round(form.perTier * lerp(1, 0.7, t) + w.range(-0.6, 0.6)))
    turn += 1.1 + w.range(-0.2, 0.2)
    for (let i = 0; i < count; i++) {
      if (w.chance(form.gaps * (1 - t * 0.6))) continue
      const a = turn + ((i + w.range(-0.22, 0.22)) / count) * Math.PI * 2
      const dir = new Vector3(Math.cos(a), 0, Math.sin(a))
      const len = Math.max(0.22, reach * w.range(1 - form.ragged, 1 + form.ragged * 0.5))
      const angle = lerp(form.angle[0], form.angle[1], t) - load * 0.5
      const root = trunkAt(y + w.range(-0.3, 0.3) * form.spacing * height * 0.5)
      const points: Vector3[] = []
      for (let k = 0; k <= 4; k++) {
        const s = k / 4
        const drop = -(form.droop + load) * len * s * s * 0.5 + form.lift * len * s ** 4 * 0.4
        points.push(
          root
            .clone()
            .addScaledVector(dir, len * s * Math.cos(angle * 0.7))
            .add(new Vector3(0, Math.sin(angle) * len * s + drop, 0)),
        )
      }
      boughs.push({ points, across: new Vector3(-dir.z, 0, dir.x), dir, length: len, t, phase: w.float(), hue: w.float() })
    }
    y += form.spacing * height * lerp(1.15, 0.62, t) * w.range(0.85, 1.15)
  }

  const sk: Skeleton = {
    limbs: [trunk],
    puffs: [],
    height,
    girth,
    center: new Vector3(0, (base + height) / 2, 0),
    spread: new Vector3(width, (height - base) / 2, width),
  }
  const spray = foliageCell(form.spray)
  const tuft = foliageCell(form.tuft)
  const wind = sp.wind
  const flex = (p: Vector3, b: Bough, s: number): Flex => ({
    lean: flexAt(sk, sp, p, null, 0, 0).lean,
    sway: wind.sway * 0.05 * b.length * s * s,
    phase: b.phase,
  })
  const needles = o.foliage !== null && o.leaves > 0

  const lods = details(girth).map((d, level) => {
    const m = wood(sk, { flare: 0.55, buttress: 0.2, roots: 5, ...form.trunk }, sp, d, rng.fork('roots'))
    const leaves = new Leaves()
    const lr = rng.fork(`needles${level}`)
    const show = level === 2 ? boughs.filter((_, i) => i % 2 === 0) : boughs
    for (const b of show) {
      if (level === 0 || (!needles && level === 1))
        m.tube({
          points: [b.points[0], b.points[2], b.points[4]],
          radii: [girth * 0.13 * (1 - b.t * 0.7) + 0.008, girth * 0.07 * (1 - b.t * 0.7) + 0.006, 0.004],
          sides: 3,
          flex: (i) => flex(b.points[i * 2], b, i / 2),
          shade: (i) => 0.45 + i * 0.25,
          around: 1,
          along: 0.9,
        })
      if (!needles) continue
      const wide = Math.max(0.16, b.length * form.fan)
      const sun = 0.2 + b.t * 0.16
      const normal = b.dir.clone().multiplyScalar(0.55).addScaledVector(UP, 0.8).normalize()
      const fan = (points: Vector3[], half: number, across: Vector3, fold: number, from: number, dim: number) =>
        leaves.page(spray).ribbon({
          points,
          widths: points.map(() => half),
          across,
          fold,
          normal: () => normal,
          light: (i, e) =>
            clamp(sun - 0.06 + (from + (1 - from) * (i / (points.length - 1))) * 0.54 + (1 - Math.abs(e)) * 0.08 - dim, 0, 1),
          hue: b.hue,
          snow: 0.95 - dim,
          open: (i) => clamp(0.32 + (from + (1 - from) * (i / (points.length - 1))) * 0.72 - dim, 0.1, 1),
          flex: (i) => flex(points[i], b, from + (1 - from) * (i / (points.length - 1))),
          flutter: wind.flutter * 0.4,
          cell: spray.cell,
          grid: spray.grid,
        })
      if (level === 0) fan(b.points, wide, b.across, form.fold, 0, 0)
      else if (level === 1) fan([b.points[0], b.points[2], b.points[4]], wide * 1.12, b.across, form.fold, 0, 0)
      // Sprays that turn toward the viewer fill the bough out from every side, running outward along it.
      const clumps = level === 0 ? form.clumps : level === 1 ? 2 : 1
      const inner = form.core ?? 0
      for (let k = inner > 0 && level < 2 && b.t < 0.8 ? -1 : 0; k < clumps; k++) {
        const core = k < 0
        const s = level === 2 ? 0.55 : core ? 0.16 : lerp(0.36, 0.9, clumps === 1 ? 0.6 : k / (clumps - 1))
        const seg = Math.min(3, Math.floor(s * 4))
        const at = v1
          .copy(b.points[seg])
          .lerp(b.points[seg + 1], s * 4 - seg)
          .clone()
        const run = new Vector3().subVectors(b.points[Math.min(4, seg + 1)], b.points[seg]).normalize()
        const half =
          level === 2
            ? Math.max(0.35, b.length * 0.66)
            : core
              ? Math.max(wide, height * 0.022) * inner * lerp(1, 0.7, b.t)
              : wide * lr.range(0.95, 1.3) * (level === 1 ? 1.3 : 1)
        // Hang a little below the bough's own line.
        const axis = run
          .clone()
          .add(new Vector3(0, -form.hang * (0.6 + (1 - b.t) * 0.6), 0))
          .normalize()
        const light = core ? 0.05 + b.t * 0.12 : clamp(sun - 0.08 + s * 0.56 + lr.range(-0.05, 0.05), 0, 1)
        leaves.page(tuft).add({
          center: at.addScaledVector(run, core ? 0 : half * 0.12).add(new Vector3(0, -half * 0.1, 0)),
          width: half * (core ? 1.1 : 0.92),
          height: half,
          roll: lr.range(-0.22, 0.22),
          normal,
          facing: 0.86,
          axis,
          lock: core ? 0.3 : 0.62,
          puff: at
            .clone()
            .addScaledVector(b.dir, -half)
            .add(new Vector3(0, -half * 0.8, 0)),
          puffWeight: 0.3,
          light,
          hue: b.hue,
          snow: core ? 0.2 : 0.85,
          open: core ? 0.22 : 0.34 + s * 0.66,
          flex: flex(at, b, s),
          flutter: wind.flutter * 0.4,
          flip: lr.chance(0.5),
          cell: tuft.cell,
          grid: tuft.grid,
        })
      }
    }
    // The leader's own tip.
    if (needles) {
      const s = Math.max(0.2, height * 0.035)
      leaves.page(tuft).add({
        center: trunkAt(height * 0.985),
        width: s,
        height: s * 1.6,
        roll: 0,
        normal: UP,
        facing: 0.9,
        axis: UP,
        puff: trunkAt(height * 0.9),
        light: 0.85,
        hue: 0.5,
        snow: 1,
        open: 1,
        flex: { lean: wind.lean * height * 0.01, sway: 0, phase: 0 },
        flutter: 0.2,
        cell: tuft.cell,
        grid: tuft.grid,
      })
    }
    return finish(m, leaves)
  })
  return { lods, height, girth, clear: base, center: [0, height / 2, 0], radius: hypot(width, height / 2) * 1.08 }
}

// --- palms, tree ferns, and ferns ---

/** Fronds bursting from one point, on a trunk or straight out of the ground. */
export function buildFronds(sp: Species, form: FrondForm, o: BuildOptions): Built {
  const rng = new Rng(o.seed)
  const size = lerp(0.4, 1, o.age)
  const height = rng.fork('size').range(sp.height[0], sp.height[1]) * size
  const r = rng.fork('shape')
  const length = form.length * (form.trunk ? 1 : height)
  const stem = form.trunk ? height : 0
  const girth = form.trunk ? height * sp.girth : 0
  const lean = form.trunk ? r.range(0.3, 1) * form.trunk.lean : 0
  const la = r.range(0, 6.28)
  const trunkAt = (t: number) => new Vector3(Math.cos(la) * lean * stem * t ** 1.8, stem * t, Math.sin(la) * lean * stem * t ** 1.8)
  const steps = 12
  const trunk: Limb = {
    points: Array.from({ length: steps + 1 }, (_, i) => trunkAt(i / steps)),
    radii: Array.from(
      { length: steps + 1 },
      (_, i) => girth * (form.trunk?.swell ?? 1) ** Math.sin((i / steps) * Math.PI) * lerp(1, 0.72, i / steps),
    ),
    level: 0,
    from: 0,
    phase: 0,
  }
  const top = trunkAt(1)
  const sk: Skeleton = {
    limbs: form.trunk ? [trunk] : [],
    puffs: [],
    height: Math.max(height, 0.1),
    girth: Math.max(girth, 0.01),
    center: top.clone(),
    spread: new Vector3(length, length * 0.6, length),
  }
  const cell = foliageCell(o.foliage ?? sp.leaf.foliage)
  const lods = details(sk.girth).map((d, level) => {
    const m = form.trunk ? wood(sk, { flare: 0.5, buttress: 0.05, roots: 0 }, sp, d, rng.fork('roots'), { cutTop: true }) : null
    const leaves = new Leaves()
    const fr = rng.fork('fronds')
    const count = Math.round(form.count * lerp(0.6, 1, o.age))
    const keep = level === 2 ? 2 : 1
    for (let i = 0; i < count; i++) {
      const ring = i / count
      const a = i * 2.39996 + fr.range(-0.2, 0.2)
      const dir = new Vector3(Math.cos(a), 0, Math.sin(a))
      // Young fronds stand up in the middle; old ones hang.
      const pitch = lerp(form.pitch[1], form.pitch[0], ring ** 0.8) + fr.range(-0.12, 0.12)
      const len = length * fr.range(0.82, 1.08) * lerp(0.8, 1, Math.sin(ring * Math.PI))
      const hue = fr.float()
      const phase = fr.float()
      const roll = fr.range(-0.25, 0.25)
      if (i % keep !== 0) continue
      const n = level === 0 ? 7 : level === 1 ? 4 : 3
      const points: Vector3[] = []
      const p = top.clone()
      let ang = pitch
      const seg = len / (n - 1)
      for (let k = 0; k < n; k++) {
        points.push(p.clone())
        p.addScaledVector(dir, Math.cos(ang) * seg)
        p.y += Math.sin(ang) * seg
        ang -= (form.curl * (0.55 + (k / n) * 0.9) * (1 + o.snow * 0.3)) / (n - 1)
      }
      const old = smoothstep(0.82, 1, ring)
      const across = new Vector3(-dir.z, roll, dir.x).normalize()
      leaves.page(cell).ribbon({
        points,
        widths: points.map(() => len * form.width * (keep > 1 ? 1.4 : 1)),
        across,
        fold: form.fold,
        normal: (k) =>
          v0
            .copy(UP)
            .multiplyScalar(0.85)
            .addScaledVector(dir, 0.25 + (k / n) * 0.35)
            .normalize(),
        light: (k, e) => clamp(0.34 + (1 - ring) * 0.28 + (k / (n - 1)) * 0.28 + (1 - Math.abs(e)) * 0.05 - old * 0.3, 0, 1),
        hue,
        snow: 0.8,
        open: (k) => clamp(0.4 + (k / (n - 1)) * 0.7 - old * 0.25, 0.1, 1),
        flex: (k, e) => ({
          lean: flexAt(sk, sp, points[k], null, 0, 0).lean,
          sway: sp.wind.sway * 0.09 * len * (k / (n - 1)) ** 2 * (1 + Math.abs(e) * 0.2),
          phase,
        }),
        flutter: sp.wind.flutter,
        cell: cell.cell,
        grid: cell.grid,
      })
    }
    return finish(m, leaves)
  })
  const reach = length * 0.95 + lean * stem
  const cy = form.trunk ? (stem + length * 0.4) / 2 : height * 0.4
  return {
    lods,
    height: form.trunk ? stem + length * 0.4 : height,
    girth,
    clear: stem * 0.9,
    center: [0, cy, 0],
    radius: hypot(reach, cy) * 1.05,
  }
}

// --- canes: bamboo, reeds with body, saplings ---

export function buildStems(sp: Species, form: StemForm, o: BuildOptions): Built {
  const rng = new Rng(o.seed)
  const height = rng.fork('size').range(sp.height[0], sp.height[1]) * lerp(0.35, 1, o.age)
  const r = rng.fork('stems')
  const girth = height * sp.girth
  const count = Math.max(1, Math.round(form.count * lerp(0.5, 1, o.age)))
  const limbs: Limb[] = []
  const cards: LooseCard[] = []
  for (let i = 0; i < count; i++) {
    const a = i * 2.39996 + r.range(-0.4, 0.4)
    const out = form.spread * height * Math.sqrt((i + 0.3) / count)
    const h = height * r.range(0.62, 1)
    const dir = new Vector3(Math.cos(a), 0, Math.sin(a))
    const arch = form.arch * h * r.range(0.6, 1.3)
    const at = (t: number) =>
      new Vector3(dir.x * (out + arch * t ** 2.6), h * (t - form.arch * 0.42 * t ** 4), dir.z * (out + arch * t ** 2.6))
    const n = 9
    limbs.push({
      points: Array.from({ length: n + 1 }, (_, k) => at(k / n)),
      radii: Array.from({ length: n + 1 }, (_, k) => girth * r.range(0.96, 1.04) * lerp(1, 0.16, (k / n) ** 1.5)),
      level: i === 0 ? 0 : 1,
      from: r.float() * 3,
      phase: r.float(),
    })
    const hue = r.float()
    const clumps = Math.round(form.leaves * r.range(0.8, 1.2))
    for (let k = 0; k < clumps; k++) {
      const t = lerp(form.bare, 1, ((k + r.float()) / clumps) ** 0.8)
      const b = r.range(0, 6.28)
      const side = new Vector3(Math.cos(b), r.range(-0.25, 0.35), Math.sin(b))
      const s = height * form.leafSize * r.range(0.75, 1.25) * (1.15 - t * 0.4)
      const c = at(t).addScaledVector(side, s * r.range(0.3, 0.9))
      const e = clamp(hypot(c.x, c.z) / (height * (form.spread + form.arch * 0.6) + 0.1), 0, 1)
      cards.push({
        center: c,
        width: s,
        height: s,
        roll: r.range(-0.5, 0.5),
        normal: side.clone().addScaledVector(UP, 0.7).addScaledVector(dir, 0.4).normalize(),
        facing: 0.8,
        puff: at(t).multiply(new Vector3(0.5, 0.92, 0.5)),
        puffWeight: 0.5,
        light: clamp(0.18 + t * 0.42 + e * 0.3 + side.y * 0.2, 0, 1),
        hue: hue * 0.6 + r.float() * 0.4,
        snow: 0.6,
        open: clamp(0.35 + e * 0.4 + t * 0.3, 0, 1),
        flex: { lean: sp.wind.lean * height * 0.01 * (c.y / height) ** 2, sway: sp.wind.sway * 0.05 * height * t * t, phase: hue },
        flutter: sp.wind.flutter,
        flip: r.chance(0.5),
      })
    }
  }
  const reach = height * (form.spread + form.arch) + height * form.leafSize
  r.shuffle(cards)
  const lods = details(girth).map((d, level) => {
    const m = new WoodMesh()
    for (const [i, l] of limbs.entries()) {
      if (level === 2 && i % 2) continue
      const keep = l.points.map((_, k) => k).filter((k) => k % [1, 3, 9][level] === 0)
      const points = keep.map((k) => l.points[k])
      m.tube({
        points,
        radii: keep.map((k) => l.radii[k]),
        sides: [6, 4, 3][level],
        flex: (k) => ({
          lean: sp.wind.lean * height * 0.01 * (points[k].y / height) ** 2,
          sway: sp.wind.sway * 0.05 * height * (k / (points.length - 1)) ** 2,
          phase: l.phase,
        }),
        shade: (k) => 0.5 + 0.5 * (k / (points.length - 1)),
        around: 1,
        along: sp.bark.scale ?? 0.4,
        offset: l.from,
      })
    }
    const leaves = new Leaves()
    if (o.foliage && o.leaves > 0) thin(cards, Math.floor((d.budget - m.triangles) / 2), foliageCell(o.foliage), leaves)
    return finish(m, leaves)
  })
  return {
    lods,
    height,
    girth: form.spread * height,
    clear: height * form.bare,
    center: [0, height / 2, 0],
    radius: hypot(reach, height / 2) * 1.05,
  }
}
