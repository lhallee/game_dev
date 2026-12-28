import { hashString } from '@gf/core'
import type { LandFeature, LandSource } from '../source.ts'
import { readGround, settle } from './ground.ts'
import { builtRadius, fieldsOf } from './layout.ts'
import { townPool } from './pool.ts'
import type { Lot, Spot, TownKind, TownPlan, TownSite, WallKind } from './types.ts'

/** A site may leave out what the land already knows about the place. */
export type TownSiteOptions = Omit<TownSite, 'style' | 'radius'> & Partial<Pick<TownSite, 'style' | 'radius'>>

export interface TownsOptions {
  /**
   * Towns of your own. Where the land already has a settlement, yours takes its
   * place and inherits whatever it doesn't say: size, style, people, walls.
   */
  sites?: readonly TownSiteOptions[]
  /** Building style for settlements that come without one, such as those on a modern map. Without it they're left to the land. */
  style?: string | readonly string[]
  /** Other towns in the same places. */
  seed?: number
}

export interface Towns {
  /** Goes up when a town is added. */
  readonly version: number
  /** Add a town. Do it before the land there loads, because ground that's in use doesn't change. */
  add(site: TownSiteOptions): void
  /** Towns that touch a rectangle, planned. */
  near(minX: number, minZ: number, maxX: number, maxZ: number): Promise<TownPlan[]>
  /** One of your own sites, or one that has come up already, by id. */
  town(id: string): Promise<TownPlan | null>
  /** A building by its id: one that a story placed, or any other from a town that has come up already. */
  lot(id: string): Promise<Lot | null>
}

/** Meters per side of the squares in which sites are looked up. */
const CELL = 1024
/** Meters around a square in which sites may reach it. Places on a modern map are only listed where their middle is. */
const [MARGIN, WIDE_MARGIN] = [700, 2300]
/** Coarser land than this is too far away to show a street. Meters between samples. */
const COARSE = 12

type Box = readonly [minX: number, minZ: number, maxX: number, maxZ: number]

interface Found {
  site: TownSite
  /** Meters from its middle to the last thing it could touch. */
  reach: number
  data: Record<string, unknown>
}

/**
 * Turn settlements into towns. Gives back the same land with level ground
 * where houses go, streets, yards, and fields, and with every street and
 * building listed among its features.
 *
 *   const source = withTowns(noiseSource({ seed: 4 }), { sites: [{ id: 'elmford', x: 0, z: 0, radius: 110, style: 'cottage' }] })
 *   game.use(landModule({ source })).use(townsModule())
 *
 * Nothing needs saving: a town follows from its site, its seed, and the land.
 */
export function withTowns<S extends LandSource>(source: S, o: TownsOptions = {}): S & { readonly towns: Towns } {
  const towns = new Survey(source, o)
  return {
    ...source,
    frame: source.frame,
    planetRadius: source.planetRadius,
    towns,
    async tile(x, z, size, cells, signal) {
      if (size / cells > COARSE) return source.tile(x, z, size, cells, signal)
      const [tile, plans] = await Promise.all([source.tile(x, z, size, cells, signal), towns.near(x, z, x + size, z + size)])
      if (!plans.length) return tile
      await turn()
      return settle(tile, plans)
    },
    features: (minX, minZ, maxX, maxZ) => towns.features(minX, minZ, maxX, maxZ),
    dispose: () => source.dispose?.(),
  }
}

/** Shaping a tile takes a millisecond or two on the main thread. When many arrive at once, let frames through in between. */
const turn = typeof document === 'undefined' ? async () => {} : () => (line = line.then(() => new Promise((done) => setTimeout(done, 0))))
let line: Promise<void> = Promise.resolve()

const touches = (b: Box, x: number, z: number, reach: number) =>
  Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3])) <= reach
const between = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z)
const isKind = (k: unknown): k is TownKind =>
  ['city', 'town', 'village', 'farm', 'castle', 'temple', 'port', 'camp', 'ruin'].includes(k as string)
const isWall = (k: unknown): k is WallKind => ['stone', 'earth', 'timber', 'brick', 'moat'].includes(k as string)
const number = (v: unknown) => (typeof v === 'number' ? v : undefined)

/** How far a site could reach before its plan is known. */
function reachOf(site: TownSite): number {
  const r = builtRadius(site)
  return Math.max(
    r * 1.5 + 40,
    fieldsOf(site, r) + 60,
    ...(site.fixed ?? []).map((f) => between(f, site) + 50),
    ...(site.wall?.ring ?? []).map((p) => between(p, site) + 20),
  )
}

class Survey implements Towns {
  version = 0
  private readonly source: LandSource
  private readonly o: TownsOptions
  private readonly own = new Map<string, TownSiteOptions>()
  private readonly met = new Map<string, Found>()
  private readonly cells = new Map<string, Promise<Found[]>>()
  private readonly sites = new Map<string, Promise<Found>>()
  private readonly plans = new Map<string, Promise<TownPlan | null>>()

  constructor(source: LandSource, o: TownsOptions) {
    this.source = source
    this.o = o
    for (const s of o.sites ?? []) this.add(s)
  }

  add(site: TownSiteOptions) {
    if (this.own.has(site.id)) throw new Error(`There are two towns with the id "${site.id}". Give each its own.`)
    this.own.set(site.id, site)
    this.version++
    // It may take over a settlement, or crowd its neighbors.
    for (const m of [this.met, this.cells, this.sites, this.plans]) m.clear()
  }

  async near(minX: number, minZ: number, maxX: number, maxZ: number): Promise<TownPlan[]> {
    const plans = await this.planned([minX, minZ, maxX, maxZ])
    return plans.filter(({ bounds: b }) => b[0] <= maxX && b[2] >= minX && b[1] <= maxZ && b[3] >= minZ)
  }

  async town(id: string): Promise<TownPlan | null> {
    const own = this.own.get(id)
    const found = own ? await this.adopt(own) : this.met.get(id)
    return found ? this.plan(found) : null
  }

  async lot(id: string): Promise<Lot | null> {
    const at = (s: Pick<TownSite, 'id' | 'fixed'>) => id.startsWith(`${s.id}/`) || s.fixed?.some((f) => f.id === id)
    const site = [...this.own.values()].find(at) ?? [...this.met.values()].map((f) => f.site).find(at)
    return (site && (await this.town(site.id))?.lots.find((l) => l.id === id)) ?? null
  }

  async features(minX: number, minZ: number, maxX: number, maxZ: number): Promise<LandFeature[]> {
    const box: Box = [minX, minZ, maxX, maxZ]
    const [raw, plans, near] = await Promise.all([this.source.features(...box), this.planned(box), this.around(box)])
    const planned = new Map(plans.map((p) => [p.site.id, p]))
    const out: LandFeature[] = []
    for (const f of raw) {
      if (f.kind !== 'settlement') out.push(f)
      else if (planned.has(f.id)) out.push({ ...f, data: { ...f.data, planned: true } })
      else if (!this.claimant(f)) out.push(f)
    }
    for (const { site, data } of near)
      if (this.own.has(site.id) && planned.has(site.id) && touches(box, site.x, site.z, site.radius))
        out.push({
          id: site.id,
          kind: 'settlement',
          name: site.name ?? site.id,
          points: [{ x: site.x, z: site.z }],
          size: site.radius,
          data: { ...data, planned: true },
        })
    for (const p of plans) {
      const town = p.site.id
      p.streets.forEach((s, i) => {
        const points = s.points.map(({ x, z }) => ({ x, z }))
        if (s.closed) points.push(points[0])
        if (crosses(points, box, s.width))
          out.push({
            id: `${town}/street-${i}`,
            kind: 'road',
            name: '',
            points,
            size: s.width,
            data: { town, rank: s.rank, surface: s.ground },
          })
      })
      const q = p.square
      if (q && touches(box, q.x, q.z, Math.hypot(q.width, q.depth) / 2)) {
        // A short, wide street. Its round ends reach about as far as the corners of the square.
        const [long, short] = [Math.max(q.width, q.depth) / 2, Math.min(q.width, q.depth) / 2]
        const [dx, dz] = q.width > q.depth ? [Math.cos(q.yaw), -Math.sin(q.yaw)] : [Math.sin(q.yaw), Math.cos(q.yaw)]
        const half = Math.max(0.1, long - (short + q.round) / 2)
        out.push({
          id: `${town}/square`,
          kind: 'road',
          name: '',
          points: [-half, half].map((d) => ({ x: q.x + dx * d, z: q.z + dz * d })),
          size: short * 2,
          data: { town, rank: 0, surface: q.ground },
        })
      }
      for (const l of p.lots)
        if (touches(box, l.x, l.z, Math.hypot(l.width, l.depth))) {
          const { box: b } = l
          const [cx, cz] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]
          const [sin, cos] = [Math.sin(l.yaw), Math.cos(l.yaw)]
          out.push({
            id: l.id,
            kind: 'building',
            name: l.role,
            // The middle of the footprint, which isn't always where the front door's corner is.
            points: [{ x: l.x + cx * cos + cz * sin, z: l.z - cx * sin + cz * cos }],
            size: Math.hypot(l.width, l.depth),
            data: { town, role: l.role, style: l.model.style, width: l.width, depth: l.depth, yaw: l.yaw },
          })
        }
      if (!p.site.wall?.ring)
        p.walls.forEach((w, i) => {
          const points = [...w.ring, w.ring[0]]
          if (crosses(points, box, 4))
            out.push({ id: `${town}/wall-${i}`, kind: 'wall', name: '', points, size: 2, data: { town, material: w.kind } })
        })
    }
    return out
  }

  private async planned(box: Box): Promise<TownPlan[]> {
    const plans = await Promise.all((await this.around(box)).map((f) => this.plan(f)))
    return plans.filter((p) => p !== null)
  }

  /** Sites that could touch a rectangle. */
  private async around(box: Box): Promise<Found[]> {
    const jobs: Promise<Found[]>[] = []
    for (let j = Math.floor(box[1] / CELL); j <= Math.floor(box[3] / CELL); j++)
      for (let i = Math.floor(box[0] / CELL); i <= Math.floor(box[2] / CELL); i++) jobs.push(this.cell(i, j))
    const found = new Map<string, Found>()
    for (const list of await Promise.all(jobs)) for (const f of list) if (touches(box, f.site.x, f.site.z, f.reach)) found.set(f.site.id, f)
    return [...found.values()].sort((a, b) => (a.site.id < b.site.id ? -1 : 1))
  }

  private cell(i: number, j: number): Promise<Found[]> {
    return once(this.cells, `${i},${j}`, async () => {
      const box: Box = [i * CELL, j * CELL, (i + 1) * CELL, (j + 1) * CELL]
      const margin = this.o.style ? WIDE_MARGIN : MARGIN
      const features = await this.source.features(box[0] - margin, box[1] - margin, box[2] + margin, box[3] + margin)
      const places = new Map(features.filter((f) => f.kind === 'settlement').map((f) => [f.id, f]))
      // Fields reach further than houses, so they can be the only sign of a town.
      for (const f of features) {
        const [p] = f.points
        if (f.kind !== 'field' || f.points.length > 1 || [...places.values()].some((s) => between(s.points[0], p) < 1)) continue
        for (const s of await this.source.features(p.x - 1, p.z - 1, p.x + 1, p.z + 1)) if (s.kind === 'settlement') places.set(s.id, s)
      }
      const jobs = [...places.values()].filter((s) => (s.data.style || this.o.style) && !this.claimant(s)).map((s) => this.describe(s))
      // Someone may travel a whole continent, so ask only about sites that could matter here.
      for (const s of this.own.values())
        if (touches(box, s.x, s.z, reachOf({ ...s, style: '', radius: s.radius ?? 600 }))) jobs.push(this.adopt(s))
      return Promise.all(jobs)
    })
  }

  /** A settlement of the land's, as a site. */
  private describe(s: LandFeature): Promise<Found> {
    return this.site(s.id, async () => {
      const { data } = s
      const [p] = s.points
      const nearby = await this.source.features(p.x - s.size, p.z - s.size, p.x + s.size, p.z + s.size)
      const wall = nearby.find((f) => f.kind === 'wall' && f.id.startsWith(`${s.id}/`))
      const material = wall?.data.material
      return {
        data,
        site: {
          id: s.id,
          name: s.name,
          x: p.x,
          z: p.z,
          radius: s.size,
          kind: isKind(data.kind) ? data.kind : 'village',
          style: (data.style as string | undefined) ?? this.o.style ?? 'cottage',
          people: number(data.population) ?? number(data.size),
          fields: number(data.fields),
          wall: wall && isWall(material) ? { kind: material, ring: wall.points.slice(0, -1) } : undefined,
          roads: roadsBy(nearby, p, s.size),
        },
      }
    })
  }

  /** A site of the game's own, with what the land knows about the place. */
  private adopt(own: TownSiteOptions): Promise<Found> {
    return this.site(own.id, async () => {
      const reach = own.radius ?? 600
      const nearby = await this.source.features(own.x - reach, own.z - reach, own.x + reach, own.z + reach)
      const there = nearby
        .filter((f) => f.kind === 'settlement' && claims(own, f))
        .sort((a, b) => between(a.points[0], own) - between(b.points[0], own))[0]
      const known = there ? await this.site(`${there.id}#`, () => this.describe(there)) : null
      const radius = own.radius ?? known?.site.radius ?? 100
      const resized = own.radius !== undefined && known && Math.abs(own.radius - known.site.radius) > 1
      return {
        data: known?.data ?? {},
        site: {
          ...own,
          radius,
          name: own.name ?? known?.site.name,
          kind: own.kind ?? known?.site.kind,
          style: own.style ?? known?.site.style ?? this.o.style ?? 'cottage',
          people: own.people ?? (resized ? undefined : known?.site.people),
          fields: own.fields ?? (resized ? undefined : known?.site.fields),
          wall: own.wall === undefined && !resized ? known?.site.wall : own.wall,
          roads: own.roads ?? known?.site.roads ?? roadsBy(nearby, own, radius),
        },
      }
    })
  }

  private site(id: string, find: () => Promise<Omit<Found, 'reach'>>): Promise<Found> {
    return once(this.sites, id, async () => {
      const { site, data } = await find()
      const seed = site.seed ?? hashString(this.o.seed === undefined ? site.id : `${this.o.seed}:${site.id}`)
      const found: Found = { data, site: { ...site, seed }, reach: 0 }
      found.reach = reachOf(found.site)
      if (!id.endsWith('#')) this.met.set(id, found)
      return found
    })
  }

  /** The game's own site that stands in for a settlement of the land's. */
  private claimant(s: LandFeature) {
    for (const o of this.own.values()) if (claims(o, s)) return o
    return null
  }

  private plan({ site, reach }: Found): Promise<TownPlan | null> {
    return once(this.plans, site.id, async () => {
      // Neighbors meet halfway.
      let { radius } = site
      const box: Box = [site.x - radius, site.z - radius, site.x + radius, site.z + radius]
      for (const { site: n } of await this.around(box)) {
        const d = between(n, site)
        if (n.id !== site.id && d < site.radius + n.radius)
          radius = Math.min(radius, Math.max(20, (d * site.radius) / (site.radius + n.radius)))
      }
      const people = site.people && Math.round(site.people * (radius / site.radius) ** 2)
      const fit: TownSite = { ...site, radius, people }
      const ground = await readGround(this.source, fit, builtRadius(fit), reach)
      try {
        const plan = await townPool().plan(fit, ground)
        if (!plan.lots.length)
          console.warn(
            `There is no room for houses at the town "${site.id}": the ground within ${Math.round(radius)} m is too steep or too wet. Move it, or give it a larger radius.`,
          )
        return plan
      } catch (e) {
        // The rest of the land still works, so say what's wrong and carry on without this town.
        console.error(`The town "${site.id}" couldn't be planned, so its land stays as it was.`, e)
        return null
      }
    })
  }
}

/** Run a job once and remember its answer, unless it fails. */
function once<T>(jobs: Map<string, Promise<T>>, key: string, run: () => Promise<T>): Promise<T> {
  let job = jobs.get(key)
  if (!job) {
    job = run()
    jobs.set(key, job)
    job.catch(() => jobs.get(key) === job && jobs.delete(key))
  }
  return job
}

/** If the middle of one town lies inside the other, they're the same town. */
const claims = (o: TownSiteOptions, s: LandFeature) => between(o, s.points[0]) < Math.max(o.radius ?? 0, s.size, 60)

/** Roads that pass near a place, cut to the part that matters to it. */
function roadsBy(features: readonly LandFeature[], at: Spot, radius: number): TownSite['roads'] {
  // As far as its fields.
  const reach = radius * 2.4 + 80
  return features
    .filter((f) => f.kind === 'road' && f.points.length > 1)
    .flatMap((f) => {
      const out: { points: Spot[]; width: number }[] = []
      let run: Spot[] = []
      const flush = () => {
        if (run.length > 1) out.push({ points: run, width: f.size })
        run = []
      }
      for (let i = 0; i + 1 < f.points.length; i++) {
        const [a, b] = [f.points[i], f.points[i + 1]]
        const box: Box = [Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z)]
        if (!touches(box, at.x, at.z, reach)) flush()
        else {
          if (!run.length) run.push({ x: a.x, z: a.z })
          run.push({ x: b.x, z: b.z })
        }
      }
      flush()
      return out
    })
}

function crosses(points: readonly Spot[], b: Box, slack: number): boolean {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const p of points) {
    x0 = Math.min(x0, p.x)
    z0 = Math.min(z0, p.z)
    x1 = Math.max(x1, p.x)
    z1 = Math.max(z1, p.z)
  }
  return x0 - slack <= b[2] && x1 + slack >= b[0] && z0 - slack <= b[3] && z1 + slack >= b[1]
}
