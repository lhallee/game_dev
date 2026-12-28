import { clamp, lerp, simplex2, smoothstep } from '@gf/core'
import { DRY, GROUND_KINDS, type LandSource, type LandTile } from '../source.ts'
import type { GroundKind } from '../types.ts'
import { along, gap, heightOfSquare, outside, type Rect, rect, rectOf } from './shapes.ts'
import type { TownGround, TownPlan, TownSite } from './types.ts'

const K = Object.fromEntries(GROUND_KINDS.map((k, i) => [k, i])) as Record<GroundKind, number>

/** A rectangle of land in memory. Grids run row by row from -Z to +Z. */
export interface Raster {
  x: number
  z: number
  /** Meters between samples. */
  cell: number
  /** Samples per side. */
  side: number
  heights: Float32Array
  water: Float32Array
  kinds: Uint8Array
}

/** Read the land a town will stand on, before anything has been built there: closely out to the last houses, roughly out to the last fields. */
export async function readGround(source: LandSource, site: TownSite, radius: number, reach: number): Promise<Raster[]> {
  const near = radius * 1.35 + 40
  const cell = near < 260 ? 2 : near < 620 ? 4 : 8
  const jobs = [read(source, site.x, site.z, near, cell)]
  if (reach > near) jobs.push(read(source, site.x, site.z, reach, cell < 8 ? 8 : 16))
  return Promise.all(jobs)
}

async function read(source: LandSource, x: number, z: number, reach: number, cell: number): Promise<Raster> {
  // Squares the land asks for anyway, so that sources which remember them don't work twice.
  const [cells, size] = [64, 64 * cell]
  const [i0, j0] = [Math.floor((x - reach) / size), Math.floor((z - reach) / size)]
  const n = Math.max(Math.floor((x + reach) / size) - i0, Math.floor((z + reach) / size) - j0) + 1
  const side = n * cells + 1
  const out: Raster = {
    x: i0 * size,
    z: j0 * size,
    cell,
    side,
    heights: new Float32Array(side * side),
    water: new Float32Array(side * side),
    kinds: new Uint8Array(side * side),
  }
  await Promise.all(
    Array.from({ length: n * n }, async (_, k) => {
      const [i, j] = [k % n, Math.floor(k / n)]
      const t = await source.tile((i0 + i) * size, (j0 + j) * size, size, cells)
      for (let row = 0; row <= cells; row++) {
        const from = row * (cells + 1)
        const to = (j * cells + row) * side + i * cells
        out.heights.set(t.heights.subarray(from, from + cells + 1), to)
        out.water.set(t.water.subarray(from, from + cells + 1), to)
        out.kinds.set(t.kinds.subarray(from, from + cells + 1), to)
      }
    }),
  )
  return out
}

/** Answers from the finest raster that reaches. Beyond them all, from the nearest edge. */
export function groundOf(rasters: readonly Raster[]): TownGround {
  const pick = (x: number, z: number) =>
    rasters.find((r) => x >= r.x && z >= r.z && x <= r.x + (r.side - 1) * r.cell && z <= r.z + (r.side - 1) * r.cell) ??
    rasters[rasters.length - 1]
  const nearest = (r: Raster, x: number, z: number) =>
    clamp(Math.round((z - r.z) / r.cell), 0, r.side - 1) * r.side + clamp(Math.round((x - r.x) / r.cell), 0, r.side - 1)
  return {
    heightAt(x, z) {
      const r = pick(x, z)
      const [fx, fz] = [clamp((x - r.x) / r.cell, 0, r.side - 1.001), clamp((z - r.z) / r.cell, 0, r.side - 1.001)]
      const [i, j] = [Math.floor(fx), Math.floor(fz)]
      const k = j * r.side + i
      const h = r.heights
      return lerp(lerp(h[k], h[k + 1], fx - i), lerp(h[k + r.side], h[k + r.side + 1], fx - i), fz - j)
    },
    waterAt(x, z) {
      const r = pick(x, z)
      const w = r.water[nearest(r, x, z)]
      return w > DRY ? w : null
    },
    kindAt(x, z) {
      const r = pick(x, z)
      return GROUND_KINDS[r.kinds[nearest(r, x, z)]]
    },
  }
}

// --- leveling and painting ---

/** Ground that a town replaces with whatever grows in the open around it. */
const replaced = new Set([K.dirt, K.crops, K.forest, K.needles, K.moss])

/**
 * Fit the land to a town: level ground under houses, even streets, and paint
 * for streets, yards, and fields. Returns a new tile. Everything depends only
 * on where a sample is and how high the land was there, so neighboring tiles
 * and different levels of detail agree wherever they share a sample.
 */
export function settle(tile: LandTile, plans: readonly TownPlan[]): LandTile {
  const out: LandTile = {
    ...tile,
    heights: tile.heights.slice(),
    water: tile.water.slice(),
    kinds: tile.kinds.slice(),
    trees: tile.trees.slice(),
  }
  for (const p of plans) new Settling(tile, out, p).run()
  for (let i = 0; i < out.water.length; i++)
    if (out.water[i] > DRY && out.heights[i] > tile.heights[i] && out.heights[i] >= out.water[i]) out.water[i] = DRY
  return out
}

class Settling {
  private readonly from: LandTile
  private readonly out: LandTile
  private readonly plan: TownPlan
  private readonly side: number
  private readonly cell: number
  /** Sum of weights, of weighted heights, and how little of the raw land is left. */
  private readonly weight: Float32Array
  private readonly level: Float32Array
  private readonly pull: Float32Array

  constructor(from: LandTile, out: LandTile, plan: TownPlan) {
    this.from = from
    this.out = out
    this.plan = plan
    this.side = from.cells + 1
    this.cell = from.size / from.cells
    const n = this.side * this.side
    this.weight = new Float32Array(n)
    this.level = new Float32Array(n)
    this.pull = new Float32Array(n)
  }

  run() {
    const { plan, from, out } = this
    this.clearGreen()
    for (const f of plan.fields) this.plot(f, 0.5)
    // The more feet, the less grows between the houses.
    const worn = { city: 5, port: 3.4, town: 2.4 }[plan.site.kind as string] ?? 1.1
    for (const l of plan.lots) {
      const r = rectOf(l.x, l.z, l.yaw, l.box)
      const busy = l.role === 'home' ? worn : Math.max(2.4, worn)
      this.each(r.x, r.z, Math.hypot(r.hw, r.hd) + 12, (k, x, z) => {
        const d = outside(r, x, z)
        // Banks no steeper than people would leave them. The floor of a house counts for more than the street beside it.
        this.lean(k, l.y, 1 - smoothstep(1.5, 1.5 + clamp(3 + 1.9 * Math.abs(l.y - from.heights[k]), 3.6, 11), d), d < 1 ? 8 : 1)
        if (inside(d - busy, 0.8, x, z)) this.paint(k, K.dirt)
        if (d < 2.6) out.trees[k] = 0
      })
      this.path(l.door.x, l.door.z, l.way.x, l.way.z)
    }
    for (const f of plan.gardens) this.plot(f, 0.3)
    if (plan.square) {
      const s = plan.square
      const r = rect(s.x, s.z, s.yaw, s.width, s.depth)
      this.each(s.x, s.z, Math.hypot(r.hw, r.hd) + 8, (k, x, z) => {
        const d = outside(r, x, z, s.round)
        this.lean(k, heightOfSquare(s, x, z), 1 - smoothstep(0, 7, d))
        if (inside(d - 0.4, 0.5, x, z)) this.paint(k, K[s.ground])
        if (d < 2) out.trees[k] = 0
      })
    }
    // Lanes first, so that the main street is on top where they meet.
    for (const s of [...plan.streets].sort((a, b) => b.rank - a.rank)) this.street(s)
    for (let k = 0; k < this.pull.length; k++)
      if (this.pull[k] > 0) out.heights[k] = lerp(out.heights[k], this.level[k] / this.weight[k], this.pull[k])
    for (const w of plan.walls) this.rampart(w)
  }

  /** Visit the samples within `reach` meters of a place. */
  private each(x: number, z: number, reach: number, fn: (k: number, x: number, z: number) => void) {
    const { side, cell, from } = this
    const [i0, i1] = [Math.max(0, Math.ceil((x - reach - from.x) / cell)), Math.min(side - 1, Math.floor((x + reach - from.x) / cell))]
    const [j0, j1] = [Math.max(0, Math.ceil((z - reach - from.z) / cell)), Math.min(side - 1, Math.floor((z + reach - from.z) / cell))]
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * side + i, from.x + i * cell, from.z + j * cell)
  }
  /** Pull a sample toward a height. Full strength wins outright; weaker pulls share. */
  private lean(k: number, y: number, strength: number, say = 1) {
    if (strength <= 0) return
    const w = (say * strength * strength) / (1.01 - strength)
    this.weight[k] += w
    this.level[k] += w * y
    // Between a house and its street both have a say, so that no ditch is left there.
    this.pull[k] = 1 - (1 - this.pull[k]) * (1 - Math.min(1, strength))
  }
  private paint(k: number, kind: number) {
    if (this.from.water[k] <= DRY || this.from.heights[k] > this.from.water[k]) this.out.kinds[k] = kind
  }

  /** Between the houses it's grass or whatever grows here, with a few trees left standing. */
  private clearGreen() {
    const { plan, out, from } = this
    const { site, radius } = plan
    const green = plan.green ? K[plan.green] : null
    const crowded = site.kind === 'city' || site.kind === 'town' || site.kind === 'port'
    const [mx, mz] = [site.x, site.z]
    const spared = crowded ? 0.06 : 0.3
    // A great city's plan stops short of its real edge, and the land may have been worn bare that far.
    this.each(mx, mz, Math.max(radius * 1.3, site.radius * 1.05), (k, x, z) => {
      const d = Math.sqrt((x - mx) ** 2 + (z - mz) ** 2) / radius
      if (d > 1.3) {
        if (green !== null && from.kinds[k] === K.dirt) this.paint(k, green)
        return
      }
      const built = d < 0.76 ? 1 : 1 - smoothstep(0.86, 1.16, d + 0.1 * simplex2(x / 34, z / 34, 3))
      if (built <= 0) return
      if (from.trees[k] > 0) out.trees[k] = Math.round(from.trees[k] * lerp(1, spared, built))
      if (green !== null && built > 0.5 && replaced.has(from.kinds[k])) this.paint(k, green)
    })
  }

  private plot(f: TownPlan['fields'][number], rough: number) {
    const r: Rect = rect(f.x, f.z, f.yaw, f.width, f.depth)
    this.each(f.x, f.z, Math.hypot(r.hw, r.hd) + 4, (k, x, z) => {
      const d = outside(r, x, z)
      if (inside(d, rough, x, z)) this.paint(k, K[f.ground])
      if (d < 3) this.out.trees[k] = 0
    })
  }

  private path(ax: number, az: number, bx: number, bz: number) {
    const long = Math.hypot(bx - ax, bz - az)
    this.each((ax + bx) / 2, (az + bz) / 2, long / 2 + 2, (k, x, z) => {
      const t = along(ax, az, bx, bz, x, z)
      const d = gap(lerp(ax, bx, t) - x, lerp(az, bz, t) - z)
      if (inside(d - 0.75, 0.35, x, z)) this.paint(k, K.dirt)
      if (d < 2) this.out.trees[k] = 0
    })
  }

  private street(s: TownPlan['streets'][number]) {
    const { from, cell, side } = this
    const reach = s.width / 2 + 6
    const [x1, z1] = [from.x + from.size + reach, from.z + from.size + reach]
    const n = s.points.length
    const near: number[] = []
    for (let i = 0; i < n - (s.closed ? 0 : 1); i++) {
      const [a, b] = [s.points[i], s.points[(i + 1) % n]]
      if (Math.max(a.x, b.x) > from.x - reach && Math.min(a.x, b.x) < x1 && Math.max(a.z, b.z) > from.z - reach && Math.min(a.z, b.z) < z1)
        near.push(i)
    }
    if (!near.length) return
    // Distance to the whole street rather than to each piece, so that joints don't count twice.
    const best = new Float32Array(side * side).fill(1e9)
    const height = new Float32Array(side * side)
    const touched = new Set<number>()
    for (const i of near) {
      const [a, b] = [s.points[i], s.points[(i + 1) % n]]
      this.each((a.x + b.x) / 2, (a.z + b.z) / 2, Math.hypot(b.x - a.x, b.z - a.z) / 2 + reach, (k, x, z) => {
        const t = along(a.x, a.z, b.x, b.z, x, z)
        const d = gap(lerp(a.x, b.x, t) - x, lerp(a.z, b.z, t) - z)
        if (d >= best[k] || d > reach) return
        best[k] = d
        height[k] = lerp(a.y, b.y, t)
        touched.add(k)
      })
    }
    const kind = K[s.ground]
    const rough = s.paved ? 0.25 : 0.7
    for (const k of touched) {
      const d = best[k] - s.width / 2
      const [x, z] = [from.x + (k % side) * cell, from.z + Math.floor(k / side) * cell]
      this.lean(k, height[k], 1 - smoothstep(0.2, 5.6, d))
      if (inside(d, rough, x, z)) this.paint(k, kind)
      if (d < 1.4) this.out.trees[k] = 0
    }
  }

  /** Banks and ditches are made of the land itself. */
  private rampart(w: TownPlan['walls'][number]) {
    const { from, out } = this
    const n = w.ring.length
    const wide = w.kind === 'earth' ? 5 : w.kind === 'moat' ? 5.5 : 1.6
    for (let i = 0; i < n; i++) {
      const [a, b] = [w.ring[i], w.ring[(i + 1) % n]]
      this.each((a.x + b.x) / 2, (a.z + b.z) / 2, Math.hypot(b.x - a.x, b.z - a.z) / 2 + wide, (k, x, z) => {
        const t = along(a.x, a.z, b.x, b.z, x, z)
        const d = gap(lerp(a.x, b.x, t) - x, lerp(a.z, b.z, t) - z)
        if (d > wide) return
        out.trees[k] = 0
        if (w.kind !== 'earth' && w.kind !== 'moat') return
        // Streets go through on the level.
        const gate = Math.min(...w.gates.map((g) => smoothstep(g.width / 2 + 0.5, g.width / 2 + 5, Math.hypot(g.x - x, g.z - z))), 1)
        const target = from.heights[k] + w.height * gate * (1 - smoothstep(0.8, wide, d))
        out.heights[k] = w.height > 0 ? Math.max(out.heights[k], target) : Math.min(out.heights[k], target)
      })
    }
  }
}

/** Is a place `d` meters outside an edge that wanders in and out by `rough` meters inside after all? */
const inside = (d: number, rough: number, x: number, z: number) =>
  d < -rough || (d < rough && d < rough * (0.6 * simplex2(x / 2.6, z / 2.6, 11) + 0.4 * simplex2(x / 0.9, z / 0.9, 12)))
