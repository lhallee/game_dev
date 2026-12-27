import { clamp, lerp, simplex2 } from '@gf/core'
import { GROUND_KINDS, type LandFeature, type LandTile } from '../source.ts'
import { formatYear, type GameDate } from './calendar.ts'
import { CleanElevation } from './clean.ts'
import { Climate } from './climate.ts'
import { ElevationTiles } from './elevation.ts'
import { type Era, type EraRoad, seaLevelAt, settlementRadius } from './era.ts'
import { createFetcher, type FetchBytes } from './fetcher.ts'
import { Gazetteer } from './gazetteer.ts'
import { type EarthFrame, type FrameSpec, makeFrame } from './geodesy.ts'
import { type GroundSources, type GroundTile, makeGround, type ReadCover } from './ground.ts'
import { Lines } from './lines.ts'
import { mercToGeo, mercU, mercV, pixelSize, TILE } from './mercator.ts'
import { LandPack } from './pack.ts'
import { bicubic, bilinear } from './raster.ts'
import { basinAt, finestZoom } from './regions.ts'
import { findWay } from './roads.ts'
import { type SamplerParts, sampleLand } from './sampler.ts'
import { BLOCK, type StreamBlock, traceStreams } from './streams.ts'
import { MappedWaters } from './waters.ts'

/** Everything that decides what the land looks like. Plain data, so workers can have a copy. */
export interface EarthSpec {
  frame: FrameSpec
  era: Era
  /** Season for snow. Null leaves only snow that never melts. */
  date: GameDate | null
  /** Folders baked with `pnpm world bake`, as absolute addresses. */
  packs: string[]
  seed: number
  detail: number
  /** Address of elevation tiles with `{z}`, `{x}`, and `{y}`, if not the public ones. */
  elevation?: string
}

export interface EarthTools {
  fetch?: FetchBytes
  /** Reads today's land cover. Only possible in Node; games get it through packs. */
  cover?: ReadCover
  /** Tiles to keep in memory. */
  keep?: number
  /** Zoom levels of ground to work out, finest first. Tools use more of them than games, which would rather reuse one. */
  zooms?: number[]
}

/** Coarser ground, for the distance. */
export const FAR_ZOOMS = [11, 9, 7]

/** Produces land for one frame and era. Runs the same in a worker, on the main thread, and in Node. */
export class EarthCore {
  readonly frame: EarthFrame
  readonly era: Era
  readonly climate: Climate
  readonly gazetteer: Gazetteer
  readonly waters: MappedWaters
  readonly elevation: CleanElevation
  readonly packs: LandPack[]
  readonly sources: GroundSources
  readonly spec: EarthSpec
  private readonly parts: SamplerParts
  private readonly keep: number
  private readonly tiles = new Map<string, Promise<GroundTile>>()
  private readonly blocks = new Map<string, Promise<Lines>>()
  private readonly ways = new Map<string, Promise<Lines>>()

  static async create(spec: EarthSpec, tools: EarthTools = {}): Promise<EarthCore> {
    // Baked files may change between visits, so only the public tiles are kept for good.
    const files = tools.fetch ?? createFetcher({ cache: null })
    const [climate, gazetteer, waters, ...packs] = await Promise.all([
      Climate.load(),
      Gazetteer.load(),
      MappedWaters.load(),
      ...spec.packs.map((p) => LandPack.open(p, files)),
    ])
    return new EarthCore(spec, tools, climate as Climate, gazetteer as Gazetteer, waters as MappedWaters, packs as LandPack[])
  }

  private constructor(spec: EarthSpec, tools: EarthTools, climate: Climate, gazetteer: Gazetteer, waters: MappedWaters, packs: LandPack[]) {
    this.spec = spec
    this.frame = makeFrame(spec.frame)
    this.era = spec.era
    this.climate = climate
    this.gazetteer = gazetteer
    this.waters = waters
    // The survey is the same in every year, so packs for other years can still lend their heights.
    this.packs = packs.filter((p) => p.info.year === spec.era.year)
    if (packs.length > 0 && this.packs.length === 0)
      throw new Error(
        `The land pack "${packs[0].info.name}" was baked for the year ${formatYear(packs[0].info.year)}, but this game is set in ${formatYear(spec.era.year)}. Bake it again with --year ${spec.era.year}.`,
      )
    this.keep = tools.keep ?? 32
    this.elevation = new PackedElevation(
      new ElevationTiles({ url: spec.elevation, fetch: tools.fetch, keep: this.keep * 2 }),
      packs,
      this.keep * 3,
    )
    this.sources = { elevation: this.elevation, climate, waters, gazetteer, era: spec.era, date: spec.date, cover: tools.cover }
    const home = this.frame.origin
    // Without a baked map every tile costs a good part of a second, so ask for no more than the survey can fill.
    const finest = this.packs[0]?.info.zooms[0] ?? Math.min(13, finestZoom(home.lat, home.lon))
    this.parts = {
      frame: this.frame,
      elevation: this.elevation,
      zooms: tools.zooms ?? [finest, ...FAR_ZOOMS.filter((z) => z < finest)],
      sharp: tools.zooms ? 0.65 : this.packs.length > 0 ? 0.45 : 0.9,
      heights: packs.find((p) => p.info.heights.length > 0)?.info.heights ?? null,
      ground: (z, x, y) => this.ground(z, x, y),
      sea: (z, x, y) => {
        const at = mercToGeo((x + 0.5) / 2 ** z, (y + 0.5) / 2 ** z)
        return basinAt(at.lat, at.lon, spec.era.year) ? 0 : seaLevelAt(spec.era, at.lat, at.lon)
      },
      streams: (a, b, c, d) => this.streams(a, b, c, d),
      roads: (a, b, c, d) => this.roads(a, b, c, d),
      seed: spec.seed,
      detail: spec.detail,
    }
  }

  tile(x: number, z: number, size: number, cells: number, signal?: AbortSignal): Promise<LandTile> {
    return sampleLand(this.parts, x, z, size, cells, signal)
  }

  // --- ground ---

  ground(z: number, x: number, y: number): Promise<GroundTile> {
    const n = 2 ** z
    const tx = ((x % n) + n) % n
    const key = `${z}/${tx}/${y}`
    let t = this.tiles.get(key)
    if (t) {
      this.tiles.delete(key)
      this.tiles.set(key, t)
      return t
    }
    t = this.findGround(z, tx, y)
    this.tiles.set(key, t)
    t.catch(() => this.tiles.delete(key))
    if (this.tiles.size > this.keep) this.tiles.delete(this.tiles.keys().next().value as string)
    return t
  }

  private async findGround(z: number, x: number, y: number): Promise<GroundTile> {
    for (const p of this.packs) {
      const t = await p.ground(z, x, y)
      if (t) return t
    }
    // Past the baked area, a coarser baked tile still beats a guess.
    for (const up of FAR_ZOOMS) {
      if (up >= z) continue
      const k = 2 ** (z - up)
      for (const p of this.packs) {
        const t = await p.ground(up, Math.floor(x / k), Math.floor(y / k))
        if (t) return enlarge(t, z, x, y)
      }
    }
    return makeGround(this.sources, z, x, y)
  }

  // --- streams ---

  /** Zoom at which streams are traced around a place: one step coarser than the survey, where valleys are clearest. */
  private streamZoom = (lat: number, lon: number) => clamp(finestZoom(lat, lon) - 1, 12, 13)

  /** One block of streams, from a pack or traced now. */
  async streamBlock(z: number, x: number, y: number): Promise<StreamBlock> {
    for (const p of this.packs) {
      const b = await p.streams(z, x, y)
      if (b) return b
    }
    return traceStreams(
      { elevation: this.elevation, climate: this.climate, era: this.era, ground: (a, b, c) => this.ground(a, b, c) },
      z,
      x,
      y,
    )
  }

  /** Addresses of the stream blocks that cover part of the world. */
  streamBlocksIn(minX: number, minZ: number, maxX: number, maxZ: number): { z: number; x: number; y: number }[] {
    const [u0, v0, u1, v1] = this.mapBox(minX, minZ, maxX, maxZ)
    const out: { z: number; x: number; y: number }[] = []
    // The zoom may only change where whole blocks of both sizes meet, so it's decided for each square of a coarse map.
    const wide = 2 ** 8
    for (let j = Math.floor(v0 * wide); j <= Math.floor(v1 * wide); j++)
      for (let i = Math.floor(u0 * wide); i <= Math.floor(u1 * wide); i++) {
        const at = mercToGeo((i + 0.5) / wide, (j + 0.5) / wide)
        const z = this.streamZoom(at.lat, at.lon)
        const n = (TILE * 2 ** z) / BLOCK
        const k = n / wide
        for (let y = Math.max(j * k, Math.floor(v0 * n)); y <= Math.min((j + 1) * k - 1, Math.floor(v1 * n)); y++)
          for (let x = Math.max(i * k, Math.floor(u0 * n)); x <= Math.min((i + 1) * k - 1, Math.floor(u1 * n)); x++) out.push({ z, x, y })
      }
    return out
  }

  private streams(minX: number, minZ: number, maxX: number, maxZ: number): Promise<Lines[]> {
    // Lines belong to the block where they start, so look a little past the edges.
    const m = 60
    return Promise.all(
      this.streamBlocksIn(minX - m, minZ - m, maxX + m, maxZ + m).map(({ z, x, y }) => {
        const key = `${z}/${x}/${y}`
        let l = this.blocks.get(key)
        if (!l) {
          if (this.blocks.size > 40) this.blocks.delete(this.blocks.keys().next().value as string)
          this.blocks.set(key, (l = this.streamBlock(z, x, y).then((b) => this.layStreams(b))))
          l.catch(() => this.blocks.delete(key))
        }
        return l
      }),
    )
  }

  /** Bring traced streams into the world and let them wander the way small streams do. */
  private layStreams(b: StreamBlock): Lines {
    const n = (TILE * 2 ** b.z) / BLOCK
    const count = b.width.length
    const [px, pz] = [new Float64Array(count), new Float64Array(count)]
    for (let i = 0; i < count; i++) {
      const g = mercToGeo((b.x + b.at[i * 2]) / n, (b.y + b.at[i * 2 + 1]) / n)
      const w = this.frame.toWorld(g.lat, g.lon)
      const sway = Math.min(4.5, b.width[i])
      px[i] = w.x + sway * simplex2(w.x / 40, w.z / 40, 801)
      pz[i] = w.z + sway * simplex2(w.x / 40, w.z / 40, 802)
    }
    const parts: number[][] = []
    const starts: number[] = []
    for (let l = 0; l + 1 < b.starts.length; l++) {
      starts.push(parts.length)
      const end = b.starts[l + 1]
      for (let i = b.starts[l]; i < end; i++) {
        parts.push([px[i], pz[i], b.width[i], b.level[i]])
        if (i + 1 >= end) break
        const length = Math.hypot(px[i + 1] - px[i], pz[i + 1] - pz[i])
        const pieces = Math.max(1, Math.round(length / 4.5))
        // Points in between lean toward the curve through their neighbors.
        const before = i > b.starts[l] ? i - 1 : i
        const after = i + 2 < end ? i + 2 : i + 1
        for (let k = 1; k < pieces; k++) {
          const t = k / pieces
          const x = curve(px[before], px[i], px[i + 1], px[after], t)
          const z = curve(pz[before], pz[i], pz[i + 1], pz[after], t)
          const w = lerp(b.width[i], b.width[i + 1], t)
          const sway = Math.min(2, 0.45 * w) * 4 * t * (1 - t)
          parts.push([
            x + sway * simplex2(x / 13, z / 13, 803),
            z + sway * simplex2(x / 13, z / 13, 804),
            w,
            lerp(b.level[i], b.level[i + 1], t),
          ])
        }
      }
    }
    starts.push(parts.length)
    const out = new Lines(parts.length)
    parts.forEach((p, i) => {
      out.x[i] = p[0]
      out.z[i] = p[1]
      out.width[i] = p[2]
      out.level[i] = p[3]
    })
    for (let l = 0; l + 1 < starts.length; l++) out.add(starts[l], starts[l + 1])
    return out
  }

  // --- roads ---

  /** Every stretch of road between two known points, as map positions. */
  legs(): { road: EraRoad; index: number; key: string }[] {
    return this.era.packs.flatMap((p) =>
      (p.roads ?? []).flatMap((road) => road.through.slice(1).map((_, index) => ({ road, index, key: `${p.id}/${road.name}/${index}` }))),
    )
  }

  /** The way one stretch of road takes. */
  way(road: EraRoad, index: number) {
    return findWay(this.elevation, (z, x, y) => this.ground(z, x, y), road.through[index], road.through[index + 1])
  }

  private roads(minX: number, minZ: number, maxX: number, maxZ: number): Promise<Lines[]> {
    const jobs: Promise<Lines>[] = []
    const hits = (points: { x: number; z: number }[], slack: number) => {
      const xs = points.map((p) => p.x)
      const zs = points.map((p) => p.z)
      return (
        Math.min(...xs) - slack <= maxX &&
        Math.max(...xs) + slack >= minX &&
        Math.min(...zs) - slack <= maxZ &&
        Math.max(...zs) + slack >= minZ
      )
    }
    // A pack knows every road of its area, even if there are none.
    if (this.packs.length > 0) {
      const baked = this.packs.flatMap((p) => p.info.roads)
      const key = 'baked'
      let l = this.ways.get(key)
      if (!l) {
        l = Promise.resolve(
          this.layRoads(
            baked.map((r) => ({ width: r.width, kind: r.kind, points: pairs(r.points).map(([lon, lat]) => this.frame.toWorld(lat, lon)) })),
          ),
        )
        this.ways.set(key, l)
      }
      return Promise.all([l])
    }
    for (const { road, index, key } of this.legs()) {
      const ends = [road.through[index], road.through[index + 1]].map(([lat, lon]) => this.frame.toWorld(lat, lon))
      if (!hits(ends, 0.4 * Math.hypot(ends[0].x - ends[1].x, ends[0].z - ends[1].z) + 200)) continue
      let l = this.ways.get(key)
      if (!l) {
        l = this.way(road, index).then((way) => {
          const points = way.map((p) => {
            const g = mercToGeo(p.u, p.v)
            return this.frame.toWorld(g.lat, g.lon)
          })
          return this.layRoads([{ width: road.width, kind: GROUND_KINDS.indexOf(road.surface), points }])
        })
        this.ways.set(key, l)
        l.catch(() => this.ways.delete(key))
      }
      jobs.push(l)
    }
    return Promise.all(jobs)
  }

  private layRoads(roads: { width: number; kind: number; points: { x: number; z: number }[] }[]): Lines {
    const parts: [number, number, number, number][] = []
    const starts: number[] = []
    for (const r of roads) {
      starts.push(parts.length)
      const p = r.points
      for (let i = 0; i < p.length; i++) {
        parts.push([p[i].x, p[i].z, r.width, r.kind])
        if (i + 1 >= p.length) break
        const [a, b, c, d] = [p[Math.max(0, i - 1)], p[i], p[i + 1], p[Math.min(p.length - 1, i + 2)]]
        const pieces = Math.max(1, Math.round(Math.hypot(c.x - b.x, c.z - b.z) / 7))
        for (let k = 1; k < pieces; k++)
          parts.push([curve(a.x, b.x, c.x, d.x, k / pieces), curve(a.z, b.z, c.z, d.z, k / pieces), r.width, r.kind])
      }
    }
    starts.push(parts.length)
    const out = new Lines(parts.length)
    parts.forEach((p, i) => {
      out.x[i] = p[0]
      out.z[i] = p[1]
      out.width[i] = p[2]
      out.kind[i] = p[3]
    })
    for (let l = 0; l + 1 < starts.length; l++) out.add(starts[l], starts[l + 1])
    return out
  }

  // --- places and lines ---

  async features(minX: number, minZ: number, maxX: number, maxZ: number): Promise<LandFeature[]> {
    const out: LandFeature[] = []
    const inside = (p: { x: number; z: number }, slack = 0) =>
      p.x >= minX - slack && p.x <= maxX + slack && p.z >= minZ - slack && p.z <= maxZ + slack
    const crosses = (points: { x: number; z: number }[]) => {
      const box = points.reduce(
        (b, p) => [Math.min(b[0], p.x), Math.min(b[1], p.z), Math.max(b[2], p.x), Math.max(b[3], p.z)],
        [Infinity, Infinity, -Infinity, -Infinity],
      )
      return box[0] <= maxX && box[2] >= minX && box[1] <= maxZ && box[3] >= minZ
    }
    const world = ([lat, lon]: readonly [number, number]) => this.frame.toWorld(lat, lon)

    for (const pack of this.era.packs) {
      for (const s of pack.settlements ?? []) {
        const at = world(s.at)
        const size = settlementRadius(s)
        const fields = s.fields ?? size * 3.2
        const id = `${pack.id}/${s.name}`
        const { at: _, walls, ...data } = s
        if (inside(at, size)) out.push({ id, kind: 'settlement', name: s.name, points: [at], size, data: { ...data, era: pack.id } })
        if (inside(at, fields))
          out.push({
            id: `${id}/fields`,
            kind: 'field',
            name: `Fields of ${s.name}`,
            points: [at],
            size: fields,
            data: { era: pack.id, confidence: 'invented' },
          })
        if (walls) {
          const ring = walls.ring?.map(world) ?? circle(at, size)
          if (crosses(ring))
            out.push({
              id: `${id}/walls`,
              kind: 'wall',
              name: `Walls of ${s.name}`,
              points: [...ring, ring[0]],
              size: 2,
              data: { material: walls.kind, era: pack.id, confidence: walls.ring ? s.confidence : 'invented' },
            })
        }
      }
    }
    for (const { road, index, key } of this.legs()) {
      const ends = [world(road.through[index]), world(road.through[index + 1])]
      const slack = 0.4 * Math.hypot(ends[0].x - ends[1].x, ends[0].z - ends[1].z) + 200
      if (!ends.some((e) => inside(e, slack)) && !crosses(ends)) continue
      const { through: _, ...data } = road
      const baked = this.packs.flatMap((p) => p.info.roads).find((r) => r.key === key)
      const points = baked
        ? pairs(baked.points).map(([lon, lat]) => this.frame.toWorld(lat, lon))
        : this.packs.length > 0
          ? // Outside what was baked, a rough idea of where it leads has to do.
            ends
          : (await this.way(road, index)).map((p) => {
              const g = mercToGeo(p.u, p.v)
              return this.frame.toWorld(g.lat, g.lon)
            })
      if (crosses(points))
        out.push({
          id: key,
          kind: 'road',
          name: road.name,
          points,
          size: road.width,
          data: { ...data, between: 'The line between known points is a guess.' },
        })
    }

    const corners = [
      [minX, minZ],
      [maxX, minZ],
      [minX, maxZ],
      [maxX, maxZ],
    ].map(([x, z]) => this.frame.toGeo(x, z))
    const [south, north] = [Math.min(...corners.map((c) => c.lat)), Math.max(...corners.map((c) => c.lat))]
    const [west, east] = [Math.min(...corners.map((c) => c.lon)), Math.max(...corners.map((c) => c.lon))]
    for (const w of this.waters.within(south, west, north, east)) {
      if ((w.kind !== 'river' && w.kind !== 'canal') || !w.name || (w.year ?? -Infinity) > this.era.year) continue
      w.parts.forEach((part, i) => {
        const points = pairs(part).map(([lon, lat]) => this.frame.toWorld(lat, lon))
        if (crosses(points))
          out.push({
            id: `river/${w.name}/${i}`,
            kind: 'river',
            name: w.name,
            points,
            size: 0,
            data: { kind: w.kind, source: 'Natural Earth', accuracy: 200 },
          })
      })
    }
    const middle = this.frame.toGeo((minX + maxX) / 2, (minZ + maxZ) / 2)
    const modern = this.era.year >= 1950
    for (const p of this.gazetteer.near(middle.lat, middle.lon, Math.hypot(maxX - minX, maxZ - minZ) / 2, 400)) {
      const at = this.frame.toWorld(p.lat, p.lon)
      const town = p.kind === 'city' || p.kind === 'town'
      // Today's towns say nothing about other years. Landscapes keep their places, if not their names.
      if (!inside(at) || (town && !modern) || (p.kind === 'reservoir' && this.era.year < (p.size || 1930))) continue
      out.push({
        id: `place/${p.name}/${p.lat}`,
        kind: town ? 'settlement' : 'landmark',
        name: p.name,
        points: [at],
        size: town ? 25 * p.size ** 0.42 : 0,
        data: { kind: p.kind, size: p.size, region: p.region, source: 'Natural Earth' },
      })
    }
    return out
  }

  /** Map positions around a part of the world, as fractions: west, north, east, south. */
  private mapBox(minX: number, minZ: number, maxX: number, maxZ: number): [number, number, number, number] {
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const [a, b] of [
      [0, 0],
      [0.5, 0],
      [1, 0],
      [0, 0.5],
      [1, 0.5],
      [0, 1],
      [0.5, 1],
      [1, 1],
    ]) {
      const g = this.frame.toGeo(lerp(minX, maxX, a), lerp(minZ, maxZ, b))
      const [u, v] = [mercU(g.lon), mercV(g.lat)]
      box[0] = Math.min(box[0], u)
      box[1] = Math.min(box[1], v)
      box[2] = Math.max(box[2], u)
      box[3] = Math.max(box[3], v)
    }
    return box
  }
}

/** Smooth curve through b and c (Catmull-Rom). */
const curve = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))

const pairs = (a: ArrayLike<number>) => Array.from({ length: a.length / 2 }, (_, i) => [a[i * 2], a[i * 2 + 1]] as const)
const circle = (at: { x: number; z: number }, r: number) =>
  Array.from({ length: 24 }, (_, i) => ({ x: at.x + r * Math.cos((i / 24) * 2 * Math.PI), z: at.z + r * Math.sin((i / 24) * 2 * Math.PI) }))

/** Heights from packs where they have them, streamed otherwise. */
class PackedElevation extends CleanElevation {
  private readonly packs: LandPack[]
  constructor(tiles: ElevationTiles, packs: LandPack[], keep: number) {
    super(tiles, keep)
    this.packs = packs.filter((p) => p.info.heights.length > 0)
  }
  protected override async clean(z: number, x: number, y: number): Promise<Float32Array> {
    for (const p of this.packs) {
      const t = await p.heights(z, x, y)
      if (t) return t
    }
    return super.clean(z, x, y)
  }
}

/** Cut a tile of a finer zoom out of a coarser one. */
export function enlarge(t: GroundTile, z: number, x: number, y: number): GroundTile {
  const k = 2 ** (z - t.z)
  const out: GroundTile = {
    z,
    x,
    y,
    shore: new Int16Array(t.shore.length),
    level: new Uint16Array(t.level.length),
    delta: new Int16Array(t.delta.length),
    kind: new Uint8Array(t.kind.length),
    trees: new Uint8Array(t.trees.length),
    wet: new Uint8Array(t.wet.length),
    bed: new Uint8Array(t.bed.length),
    edge: new Uint8Array(t.edge.length),
  }
  const shore = Float32Array.from(t.shore)
  const delta = Float32Array.from(t.delta)
  const px = pixelSize(z, mercToGeo(0.5, (y + 0.5) / 2 ** z).lat)
  for (let j = 0, i = 0; j < TILE; j++)
    for (let c = 0; c < TILE; c++, i++) {
      const fx = (x * TILE + c + 0.5) / k - t.x * TILE - 0.5
      const fy = (y * TILE + j + 0.5) / k - t.y * TILE - 0.5
      const near = clamp(Math.round(fy), 0, TILE - 1) * TILE + clamp(Math.round(fx), 0, TILE - 1)
      out.shore[i] = Math.round(bicubic(shore, TILE, TILE, fx, fy))
      out.delta[i] = Math.round(bilinear(delta, TILE, TILE, fx, fy))
      out.level[i] = t.level[near]
      out.trees[i] = bilinear(t.trees, TILE, TILE, fx, fy)
      out.wet[i] = bilinear(t.wet, TILE, TILE, fx, fy)
      out.bed[i] = bilinear(t.bed, TILE, TILE, fx, fy)
      // Break up the edges of the big squares.
      const gx = ((x * TILE + c) * px) / 90
      const gy = ((y * TILE + j) * px) / 90
      const jx = clamp(Math.round(fx + 0.6 * simplex2(gx, gy, 811)), 0, TILE - 1)
      const jy = clamp(Math.round(fy + 0.6 * simplex2(gx, gy, 812)), 0, TILE - 1)
      out.kind[i] = t.kind[jy * TILE + jx]
      out.edge[i] = t.edge[near]
    }
  return out
}
