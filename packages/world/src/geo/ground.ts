import { clamp, lerp, saturate, simplex2, smoothstep } from '@gf/core'
import { GROUND_KINDS } from '../source.ts'
import type { GroundKind } from '../types.ts'
import { type GameDate, yearFraction } from './calendar.ts'
import type { CleanElevation } from './clean.ts'
import type { Climate } from './climate.ts'
import { healed, riverLevels, winding } from './edits.ts'
import { anomalyAt, type Era, farmlandAt, landfillDone, type Position, packAt, seaLevelAt, settlementRadius } from './era.ts'
import type { Gazetteer } from './gazetteer.ts'
import { mercToGeo, mercU, mercV, pixelSize, TILE } from './mercator.ts'
import { blur, components, distanceTo, erode, fillPits, inverse, maskedBlur, maskOf, nearest } from './raster.ts'
import { basinAt, CANALS, drainedAt, isBareGround, lakesMadeAt } from './regions.ts'
import { farmable, SiteTable } from './sites.ts'
import type { MappedWaters } from './waters.ts'

/** Classes of the ESA WorldCover map. */
export const COVER = {
  none: 0,
  tree: 10,
  shrub: 20,
  grass: 30,
  crop: 40,
  built: 50,
  bare: 60,
  snow: 70,
  water: 80,
  wetland: 90,
  mangrove: 95,
  moss: 100,
} as const

/** Everything about a square of map except its raw heights, for one era. Grids are 256 by 256, from the northwest. */
export interface GroundTile {
  z: number
  x: number
  y: number
  /** Distance to the nearest shore in quarter meters. Negative is in the water. */
  shore: Int16Array
  /** Surface of the nearest water, in decimeters above -500 m. The sea is at 0 m in every year. */
  level: Uint16Array
  /** What to add to today's heights to get heights above that year's sea, in decimeters. */
  delta: Int16Array
  /** Index into `GROUND_KINDS`. */
  kind: Uint8Array
  /** Tree cover, 0..255. */
  trees: Uint8Array
  /** Wetness of the soil, 0..255. */
  wet: Uint8Array
  /** How steeply the bed falls away from the shore: rise over run = (value / 255)². */
  bed: Uint8Array
  /** What the shore is made of: index into `GROUND_KINDS`. */
  edge: Uint8Array
}

export const LEVEL_BASE = -500
/** Shore distances are only known up to here, in meters. */
export const SHORE_LIMIT = 1600

/** Reads WorldCover classes for a rectangle of map pixels. Null where there is no data. */
export type ReadCover = (z: number, x0: number, y0: number, width: number, height: number) => Promise<Uint8Array | null>

export interface GroundSources {
  elevation: CleanElevation
  climate: Climate
  waters: MappedWaters
  gazetteer: Gazetteer
  era: Era
  /** Decides seasonal snow. Null leaves only snow that lasts all year. */
  date: GameDate | null
  cover?: ReadCover
}

const K = Object.fromEntries(GROUND_KINDS.map((k, i) => [k, i])) as Record<GroundKind, number>
/** Pixels around the tile that decisions may look at. Neighbors agree because none looks farther. */
const APRON = 128
const N = TILE + 2 * APRON
/** Steps to the four cells beside one. */
const BESIDE = [-1, 1, -N, N]

/**
 * Turns today's survey into the ground of a chosen year: where water lies and
 * how high, what covers the land, and how the land's shape differed. Every tile
 * is computed from the same data in the same way, so neighbors fit together.
 */
export async function makeGround(s: GroundSources, z: number, tx: number, ty: number): Promise<GroundTile> {
  const { era } = s
  const x0 = tx * TILE - APRON
  const y0 = ty * TILE - APRON
  const world = TILE * 2 ** z
  const center = mercToGeo((tx + 0.5) / 2 ** z, (ty + 0.5) / 2 ** z)
  const px = pixelSize(z, center.lat)
  const [h, cover, slow, tide] = await Promise.all([
    s.elevation.window(z, x0, y0, N, N),
    s.cover?.(z + 1, x0 * 2, y0 * 2, N * 2, N * 2) ?? null,
    slowly(s, z, tx, ty),
    tidalFlats(s, z, x0, y0),
  ])
  const n2 = N * N
  const modern = era.year >= 1990
  const pack = packAt(era, center.lat, center.lon)
  const edits = era.packs.flatMap((p) => p.edits ?? [])
  const isOpen = (i: number) => slow('open', (i % N) - APRON, Math.floor(i / N) - APRON)
  const seaAt = (i: number) => slow('sea', (i % N) - APRON, Math.floor(i / N) - APRON)
  const basin = basinAt(center.lat, center.lon, era.year)
  const cells = (meters: number) => Math.max(1, Math.round(meters / px))
  /** Position of a pixel in fractions of the world. */
  const toPixel = ([lat, lon]: Position) => ({ x: mercU(lon) * world - x0 - 0.5, y: mercV(lat) * world - y0 - 0.5 })
  /** Slow, uneven variation from place to place, about -1..1. `scale` is the size of a patch in meters. */
  const perPixel = 40_075_017 / world / 1.33
  const wavy = (i: number, scale: number, seed: number) => {
    const x = (((i % N) + x0) * perPixel) / scale
    const y = ((Math.floor(i / N) + y0) * perPixel) / scale
    return simplex2(x, y, seed) * 0.68 + simplex2(x * 2.3 + 9, y * 2.3, seed) * 0.32
  }
  /** The ragged edges of woods and heaths, 0..1, evenly spread so that a share of the land is a simple threshold. */
  const mottled = (i: number, scale: number, seed: number) => {
    const x = (((i % N) + x0) * perPixel) / scale
    const y = ((Math.floor(i / N) + y0) * perPixel) / scale
    // Each finer layer is turned, so the noise's own grid doesn't show.
    const n =
      simplex2(x * 0.8 + y * 0.6, y * 0.8 - x * 0.6, seed) * 0.5 +
      simplex2(x * 2.6 - y * 0.75 + 5, y * 2.6 + x * 0.75, seed) * 0.3 +
      simplex2(x * 5.1 + y * 5 + 9, y * 5.1 - x * 5, seed) * 0.2
    return saturate(0.5 + n * 0.86)
  }

  // --- cover ---
  // Today's main class in each pixel, and shares of water, trees, and buildings.
  const cls = new Uint8Array(n2)
  const wetShare = new Float32Array(n2)
  const treeShare = new Float32Array(n2)
  const built = new Float32Array(n2)
  if (cover) {
    const count = new Uint8Array(256)
    for (let y = 0, i = 0; y < N; y++)
      for (let x = 0; x < N; x++, i++) {
        const q = y * 2 * N * 2 + x * 2
        let best = 0
        for (let j = 0; j < 4; j++) {
          const c = cover[q + (j & 1) + (j >> 1) * N * 2]
          // Open sea has no class at all.
          const k = c === COVER.none ? (h[i] < 1.5 ? COVER.water : COVER.bare) : c
          count[k]++
          if (count[k] > count[best]) best = k
        }
        cls[i] = best
        wetShare[i] = count[COVER.water] / 4
        treeShare[i] = (count[COVER.tree] + count[COVER.mangrove] + count[COVER.shrub] * 0.15) / 4
        built[i] = count[COVER.built] / 4
        for (let j = 0; j <= 100; j += 5) count[j] = 0
      }
  } else guessCover(s, h, cls, wetShare, built, center.lat, center.lon, z, x0, y0, px, basin !== null)

  // --- roofs ---
  const land = h.slice()
  const bare = isBareGround(center.lat, center.lon)
  const town = built.some((b) => b > 0) ? blur(built, N, N, cells(60), 2) : null
  if (town?.some((t) => t > 0.1)) {
    // Towers and building pits are short in every direction, whatever their height. What is longer than a few city blocks is a hill or a valley.
    const cut = fillPits(
      h.map((v) => -v),
      N,
      N,
      cells(130),
    ).map((v) => -v)
    const filled = fillPits(h, N, N, cells(300))
    // Surveys from space measure rooftops. Follow the ground between the buildings instead.
    const r = cells(70)
    const low = bare ? null : blur(erode(h, N, N, r), N, N, r, 2)
    for (let i = 0; i < n2; i++) {
      if (town[i] < 0.1) continue
      const ground = clamp(h[i], filled[i] - 2, cut[i] + 2)
      const over = low ? Math.max(0, ground - low[i] - 0.8) : 0
      land[i] = lerp(h[i], ground - Math.min(over, 8) * (1 - smoothstep(14, 28, over)), smoothstep(0.1, 0.4, town[i]))
    }
  }

  // --- water ---
  const water = new Uint8Array(n2)
  for (let i = 0; i < n2; i++) water[i] = wetShare[i] >= 0.5 ? 1 : 0
  if (cover) openBridges(water, cls, built, land, cells(era.year < 1900 ? 90 : 45))
  if (cover) dropShadows(water, h, px)
  dropSpecks(water, cover ? 2 : 6, cover ? 3 : 12)
  // Where the tide runs out for kilometers, the survey saw bare sand. It's still the sea.
  if (tide) for (let i = 0; i < n2; i++) if (water[i] && h[i] < 9 && tide(i)) h[i] = Math.min(h[i], 0)
  const level = waterLevels(water, h, basin?.level ?? null, basin !== null, px)
  const tidal = new Uint8Array(n2)
  for (let i = 0; i < n2; i++) tidal[i] = water[i] && level[i] === 0 ? 1 : 0

  /** Ground that people or the era changed: 0 is untouched, otherwise a kind of change. */
  const change = new Uint8Array(n2)
  const near = (radius: number) => blur(land, N, N, cells(radius), 2)

  if (!modern) {
    drainReservoirs(s, water, level, land, change, center.lat, center.lon, px, { x0, y0, world })
    // Canals, filled back up to the height of their banks.
    const banks = new Uint8Array(n2)
    for (const c of CANALS) if (era.year < c.year) stamp(c.path.map(toPixel), c.width / 2 / px + 2, (i) => (banks[i] = 1))
    for (const e of edits) if (e.change === 'close-channel') stamp(e.path.map(toPixel), e.width / 2 / px + 1, (i) => (banks[i] = 1))
    if (banks.some((b) => b)) {
      const dry = maskOf(n2, (i) => !water[i] && !banks[i])
      const across = maskedBlur(land, dry, N, N, cells(180))
      for (let i = 0; i < n2; i++)
        if (banks[i] && water[i]) {
          water[i] = tidal[i] = 0
          land[i] = Math.max(1.2, Number.isNaN(across[i]) ? 2 : across[i])
          change[i] = CHANGED.land
        }
    }
    const sw = mercToGeo(x0 / world, (y0 + N) / world)
    const ne = mercToGeo((x0 + N) / world, y0 / world)
    for (const d of drainedAt(sw.lat, sw.lon, ne.lat, ne.lon, era.year)) {
      const a = toPixel([d.box[2], d.box[1]])
      const b = toPixel([d.box[0], d.box[3]])
      for (let y = Math.max(0, Math.ceil(a.y)); y < Math.min(N, b.y); y++)
        for (let x = Math.max(0, Math.ceil(a.x)); x < Math.min(N, b.x); x++) {
          const i = y * N + x
          if (land[i] >= d.below && !water[i]) continue
          water[i] = tidal[i] = 1
          level[i] = 0
        }
      dropSpecks(water, 40, 60)
    }
    if (cover && pack?.landfill !== 'keep') removeLandfill(water, tidal, level, land, built, change, isOpen, era.year, px, bare, wavy)
  }

  for (const e of edits) {
    if (e.change === 'channel') {
      const levels = e.level === undefined ? await once(s, e.path, riverLevels) : null
      const course = e.straight ? { points: e.path, at: e.path.map((_, k) => k) } : winding(e.path, e.width)
      stamp(course.points.map(toPixel), Math.max(0.6, e.width / 2 / px), (i, k, t) => {
        const along = lerp(course.at[k], course.at[k + 1], t)
        const from = Math.min(e.path.length - 2, Math.floor(along))
        const l = levels ? lerp(levels[from], levels[from + 1], along - from) : (e.level as number)
        setWater(i, l < 0.6 ? 0 : l)
      })
    } else if (e.change === 'water') fill(e.ring.map(toPixel), (i) => setWater(i, e.level ?? 0))
    else if (e.change === 'land')
      fill(e.ring.map(toPixel), (i) => {
        water[i] = tidal[i] = 0
        land[i] = e.height
        change[i] = CHANGED.land
      })
    else if (e.change === 'smooth') {
      const under = await once(s, e.ring, healed)
      fill(e.ring.map(toPixel), (i) => {
        if (water[i]) return
        land[i] = under(((i % N) + x0 + 0.5) / world, (Math.floor(i / N) + y0 + 0.5) / world)
        change[i] = CHANGED.land
      })
    }
  }
  function setWater(i: number, l: number) {
    water[i] = 1
    level[i] = l
    if (l === 0) tidal[i] = 1
  }

  // --- the sea at its old height ---
  const middle = (N / 2) * N + N / 2
  if (Math.abs(seaAt(middle)) > 0.05 && !basin) {
    if (seaAt(middle) > 0) {
      const low = maskOf(n2, (i) => tidal[i] || (!water[i] && land[i] < seaAt(i) - 0.3))
      const { labels, sizes } = components(low, N, N)
      const wet = new Uint8Array(sizes.length)
      for (let i = 0; i < n2; i++) if (tidal[i]) wet[labels[i]] = 1
      for (let i = 0; i < n2; i++) if (low[i] && wet[labels[i]]) water[i] = tidal[i] = 1
    } else {
      const from = distanceTo(inverse(water), N, N)
      // Far enough down, the old coast lies kilometers out, and only a map of the seabed can place it.
      const seabed = seaAt(middle) < -4 ? await seabedWindow(s.elevation, z, x0, y0) : null
      for (let i = 0; i < n2; i++) {
        if (!tidal[i]) continue
        // Waves keep a beach far steeper than the seabed beyond it.
        const bed = seabed ? Math.min(-0.3, seabed[i]) : -(from[i] - 0.5) * px * 0.05
        if (bed > seaAt(i)) {
          water[i] = tidal[i] = 0
          land[i] = Math.max(bed, seaAt(i) + 0.3)
          change[i] = CHANGED.shore
        }
      }
    }
  }
  if (!basin) for (let i = 0; i < n2; i++) if (tidal[i]) level[i] = seaAt(i)

  // --- distance to the shore ---
  // Shares place the shoreline between pixels. Where the era changed the water, a smoothed mask does.
  const share = new Float32Array(n2)
  for (let i = 0; i < n2; i++) share[i] = water[i] === (wetShare[i] >= 0.5 ? 1 : 0) ? wetShare[i] : water[i]
  const soft = blur(share, N, N, 1, 1)
  const shore = signedDistance(soft, water)
  const source = nearest(water, N, N)

  // --- what covers it ---
  const [nw, ne, sw, se] = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([dx, dy]) => siteTable(s, mercToGeo((tx + dx) / 2 ** z, (ty + dy) / 2 ** z)))
  let fx = 0
  let fy = 0
  /** Climate and plant life at a height, blended between the tile's corners. */
  const site = (key: SiteValue, at: number) =>
    lerp(lerp(nw.value(key, at), ne.value(key, at), fx), lerp(sw.value(key, at), se.value(key, at), fx), fy)
  const out: GroundTile = {
    z,
    x: tx,
    y: ty,
    shore: new Int16Array(TILE * TILE),
    level: new Uint16Array(TILE * TILE),
    delta: new Int16Array(TILE * TILE),
    kind: new Uint8Array(TILE * TILE),
    trees: new Uint8Array(TILE * TILE),
    wet: new Uint8Array(TILE * TILE),
    bed: new Uint8Array(TILE * TILE),
    edge: new Uint8Array(TILE * TILE),
  }
  // Height above the nearest water, averaged over the neighborhood: how bold the coast is.
  const above = new Float32Array(n2)
  const dry = new Uint8Array(n2)
  for (let i = 0; i < n2; i++) {
    dry[i] = water[i] ? 0 : 1
    above[i] = water[i] || source[i] < 0 ? 0 : Math.max(0, land[i] - level[source[i]])
  }
  const bold = maskedBlur(above, dry, N, N, cells(260))
  // Far out, the bed goes on the way it left the nearest shore. Nothing past the apron can be seen, so by then every tile falls back to a gentle shelf.
  const ashore = nearest(dry, N, N)
  const limit = Math.min(SHORE_LIMIT, (APRON - 4) * px)
  const ease = cells(110)
  const sight = Math.min(SHORE_LIMIT, (APRON - 4 - 2 * ease) * px)
  for (let i = 0; i < n2; i++)
    if (water[i]) bold[i] = ashore[i] < 0 ? 3 : lerp(bold[ashore[i]], 3, smoothstep(0.55, 0.95, (-shore[i] * px) / sight))
  // Halfway between a cliff and a beach, one kind of bed has to lead into the other.
  const eased = blur(bold, N, N, ease, 2)
  for (let i = 0; i < n2; i++) if (water[i]) bold[i] = lerp(bold[i], eased[i], smoothstep(0, 60, -shore[i] * px))
  const broad = near(220)
  // How the land tilts over a couple of kilometers. Floods leave plains almost as level as a lake, while deserts slope.
  const plain = modern || !cover ? null : blur(land, N, N, Math.min(48, cells(800)), 2)
  const stride = Math.min(30, cells(500))
  /** Whether a spot belongs to the second of two neighbors. The noise can't matter far from the middle. */
  const later = (f: number, i: number, seed: number) => f > 0.8 || (f > 0.2 && f + 0.3 * wavy(i, 900, seed) >= 0.5)

  for (let y = 0, o = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++, o++) {
      const i = (y + APRON) * N + x + APRON
      const e = land[i]
      const d = shore[i] * px
      const w = source[i]
      const lv = w < 0 ? LEVEL_BASE : level[w]
      const atSea = w >= 0 && tidal[w] === 1
      fx = (x + 0.5) / TILE
      fy = (y + 0.5) / TILE
      const open = slow('open', x, y)
      const farmland = slow('farmland', x, y)
      // Which corner's plant life rules here, picked at random near the middle so no line shows.
      const corner = later(fy, i, 1) ? (later(fx, i, 2) ? se : sw) : later(fx, i, 2) ? ne : nw
      const slope = Math.hypot(land[i + 1] - land[i - 1], land[i + N] - land[i - N]) / (2 * px)
      const here = corner.at(e + wavy(i, 420, 3) * 60)
      const arid = here.biome === 'desert' || here.biome === 'semi-desert'
      // In dry country farms follow water, and on such a plain a river brought it long before pumps did.
      const oasis =
        arid &&
        plain !== null &&
        cls[i] !== COVER.bare &&
        Math.hypot(plain[i + stride] - plain[i - stride], plain[i + stride * N] - plain[i - stride * N]) / (2 * stride * px) <
          0.0017 + 0.0005 * wavy(i, 900, 81)
      const steep = clamp(bold[i] / 350, atSea ? lerp(0.008, 0.014, smoothstep(0.1, 0.3, open)) : 0.008, 0.95)
      out.shore[o] = Math.round(clamp(d, -limit, limit) * 4)
      // Everything so far counts from today's sea. Games count from the sea of their own year.
      const sea = basin ? 0 : seaAt(i)
      out.level[o] = Math.round(((w < 0 || atSea ? 0 : lv - sea) - LEVEL_BASE) * 10)
      out.delta[o] = clamp(Math.round((land[i] - h[i] - sea) * 10), -32000, 32000)
      out.bed[o] = Math.round(Math.sqrt(steep) * 255)
      out.edge[o] = edgeKind(atSea, open, steep, arid, center.lat, d > 400 ? 0 : wavy(i, 600, 11))

      const hollow = saturate(0.5 + (broad[i] - e) / 24)
      let moist =
        0.12 + (oasis ? 0.35 : 0) + 0.3 * Math.min(1.5, site('wetness', e)) * (0.5 + hollow) + 0.5 * Math.exp(-Math.max(0, d) / 90)
      let kind: number
      let trees: number
      const natural = () => {
        const patch = mottled(i, 640, 21)
        let share = Math.max(site('trees', e), oasis ? 0.1 : 0)
        // Where trees only just manage, they fill the hollows and the shaded slopes first.
        const shade = clamp(((land[i + N] - land[i - N]) / (2 * px)) * (center.lat < 0 ? -1 : 1), -0.5, 0.5)
        share += 4 * share * (1 - share) * (0.75 * (hollow - 0.5) + 0.7 * shade)
        share = saturate(share) * (1 - smoothstep(0.85, 1.4, slope))
        // Salt wind keeps trees back from an open coast.
        if (atSea) share *= lerp(1, smoothstep(10, 90 + open * 250, d), 0.35 + open * 0.65)
        // Trees reach far into dry country along water.
        if (share < 0.4) share = Math.max(share, 0.55 * Math.exp(-Math.max(0, d) / 45) * (atSea ? 0 : 1))
        trees = patch < share ? 0.55 + 0.45 * smoothstep(0, 0.25, share - patch) : 0.08 * share
        kind = trees > 0.4 ? woods(i, e) : openGround(i, e, slope)
      }
      const woods = (j: number, at: number) => (mottled(j, 1100, 31) < site('conifers', at) ? K.needles : K.forest)
      const openGround = (j: number, at: number, tilt: number): number => {
        const k = oasis ? 'grass' : corner.at(at + wavy(j, 300, 5) * 80).open
        if (oasis && hollow > 0.55 + 0.05 * wavy(j, 90, 41)) return K.reed
        if (tilt > 0.9) return K.rock
        if (tilt > 0.62 && at > 400) return K.scree
        return k === 'grass' || k === 'meadow' ? (mottled(j, 700, 7) > 0.52 ? K.grass : K.meadow) : K[k]
      }
      const today = cls[i]
      trees = treeShare[i]
      kind = K.grass
      if (change[i] === CHANGED.marsh || (today === COVER.wetland && !change[i])) {
        kind = atSea || hollow < 0.4 ? K.marsh : wavy(i, 90, 41) > 0.1 ? K.reed : K.marsh
        trees = change[i] ? 0 : trees
        moist = 1
      } else if (change[i] === CHANGED.valley || change[i] === CHANGED.land || change[i] === CHANGED.shore) {
        natural()
        if (change[i] === CHANGED.shore) {
          kind = out.edge[o]
          trees = 0
        }
      } else if (!cover) {
        natural()
        if (e < lv + 0.9 && d < 700 && atSea && open < 0.3) {
          kind = K.marsh
          trees = 0
        }
      } else if (today === COVER.mangrove) kind = K.mud
      else if (today === COVER.snow) {
        kind = slope < 0.5 ? K.ice : K.snow
        trees = 0
      } else if (today === COVER.moss) {
        kind = here.biome === 'tundra' || here.biome === 'alpine' ? K.tundra : K.moss
        if (slope > 0.9) kind = K.rock
      } else if (today === COVER.bare) {
        // Behind a sandy beach, steep bare ground is a bluff of sand and clay.
        if (d < 260 && out.edge[o] === K.sand && e < lv + 70) kind = slope < 0.3 || wavy(i, 60, 52) > 0 ? K.sand : K.dirt
        else if (d < 260 && slope < 0.25 && e < lv + 14) kind = steep > 0.2 ? K.pebbles : K.sand
        else if (arid) kind = slope > 0.55 ? K.rock : wavy(i, 1500, 51) > 0.35 ? K.sand : K.desert
        else kind = slope > 0.7 ? K.rock : slope > 0.3 || e > 900 ? K.scree : K.dirt
      } else if (today === COVER.tree) kind = woods(i, e)
      else if (today === COVER.shrub) kind = arid ? K.desert : openGround(i, e, slope)
      else if (today === COVER.grass) kind = openGround(i, e, slope)
      else if (today === COVER.crop) kind = K.crops
      else if (today === COVER.built) kind = modern ? K.cobble : K.dirt

      if (!modern && !change[i] && cover) {
        // Woods in a desert are orchards, unless they stand by water.
        const human = today === COVER.crop || today === COVER.built || (today === COVER.tree && arid && d > 60)
        // Ground that suits farming today suited it then. People cleared the best of it first.
        const worth =
          (oasis || today === COVER.crop ? 1.35 : today === COVER.built ? 1.1 : today === COVER.grass ? 0.8 : 0.3) * farmable(slope)
        const tilled = farmland * worth > 0 && 0.5 + 0.33 * wavy(i, 760, 22) + 0.17 * wavy(i, 140, 24) < farmland * worth
        if (tilled && today !== COVER.wetland && today !== COVER.bare && (oasis || here.trees > 0.01)) {
          kind = 0.5 + 0.5 * wavy(i, 240, 23) < 0.5 ? K.crops : K.meadow
          trees = 0.03
        } else if (human || ((today === COVER.grass || today === COVER.shrub) && here.trees > 0.5)) natural()
        else if (today === COVER.tree && trees > 0.3) trees = Math.max(trees, 0.85 * here.trees)
      }

      // Glaciers and the season's snow. Wind sweeps peaks and ridges and fills hollows, so that is where old snow lasts.
      const swept = 3 * Math.max(0, 1 - 2 * hollow)
      const lasting = site('lasting', e + 90) > 0.5 ? site('lasting', e + wavy(i, 700, 61) * 90) - swept : 0
      if (lasting > 0.5 && slope < 0.9 && !(cover && modern)) {
        kind = lasting > 2 && slope < 0.45 ? K.ice : K.snow
        trees = 0
      } else if (s.date && kind !== K.ice && slope < 1.1 && site('snow', e + wavy(i, 240, 62) * 70) > 0.62 + 0.1 * wavy(i, 60, 63))
        kind = K.snow
      if (water[i]) {
        trees = 0
        kind = out.edge[o]
      }
      out.kind[o] = kind
      out.trees[o] = Math.round(saturate(trees) * 255)
      out.wet[o] = Math.round(saturate(moist) * 255)
    }

  for (const e of edits)
    if (e.change === 'cover')
      fill(e.ring.map(toPixel), (i) => {
        const o = core(i)
        if (o < 0 || water[i]) return
        out.kind[o] = K[e.ground]
        out.trees[o] = Math.round(e.trees * 255)
      })
  for (const t of era.packs.flatMap((p) => p.settlements ?? []))
    settle(toPixel(t.at), settlementRadius(t) / px, (t.fields ?? settlementRadius(t) * 3.2) / px)

  /** Clear the ground of a settlement: trodden earth inside, fields and pasture around it. */
  function settle(at: { x: number; y: number }, radius: number, fields: number) {
    const reach = Math.max(radius, fields) * 1.3
    for (let y = Math.max(APRON, Math.floor(at.y - reach)); y < Math.min(APRON + TILE, at.y + reach); y++)
      for (let x = Math.max(APRON, Math.floor(at.x - reach)); x < Math.min(APRON + TILE, at.x + reach); x++) {
        const i = y * N + x
        const o = core(i)
        const k = out.kind[o]
        if (water[i] || k === K.marsh || k === K.reed) continue
        const r = Math.hypot(x - at.x, y - at.y) * (1 + 0.28 * wavy(i, 380, 71))
        const slope = Math.hypot(land[i + 1] - land[i - 1], land[i + N] - land[i - N]) / (2 * px)
        if (r < radius) {
          out.kind[o] = K.dirt
          out.trees[o] = 6
        } else if (r < fields && farmable(slope) > 0.5 + 0.5 * wavy(i, 170, 72)) {
          out.kind[o] = wavy(i, 90, 73) > -0.1 ? K.crops : K.meadow
          out.trees[o] = 8
        }
      }
  }
  function core(i: number) {
    const x = (i % N) - APRON
    const y = Math.floor(i / N) - APRON
    return x >= 0 && y >= 0 && x < TILE && y < TILE ? y * TILE + x : -1
  }
  return out
}

type SiteValue = Parameters<SiteTable['value']>[0]

const tables = new WeakMap<GroundSources, Map<string, SiteTable>>()
/** Neighboring tiles share corners, and so do tiles of different sizes, so each corner is worked out once. */
function siteTable(s: GroundSources, at: { lat: number; lon: number }): SiteTable {
  let known = tables.get(s)
  if (!known) tables.set(s, (known = new Map()))
  const key = `${at.lat.toFixed(5)},${at.lon.toFixed(5)}`
  let t = known.get(key)
  if (!t) {
    if (known.size > 300) known.clear()
    t = new SiteTable(s.climate, at.lat, at.lon, anomalyAt(s.era, at.lat, at.lon), s.date ? yearFraction(s.date) : null)
    known.set(key, t)
  }
  return t
}

const answers = new WeakMap<GroundSources, Map<Position[], Promise<any>>>()
/** Several tiles touch the same edit, so what it needs from the survey is worked out once. */
function once<T>(s: GroundSources, shape: Position[], work: (elevation: CleanElevation, shape: Position[]) => Promise<T>): Promise<T> {
  let known = answers.get(s)
  if (!known) answers.set(s, (known = new Map()))
  let answer = known.get(shape)
  if (!answer) {
    known.set(shape, (answer = work(s.elevation, shape)))
    answer.catch(() => known.delete(shape))
  }
  return answer
}

type Slow = 'open' | 'sea' | 'farmland'
const facts = new WeakMap<GroundSources, Map<number, Promise<Record<Slow, number>>>>()

/**
 * Facts that change over tens of kilometers: how open the sea is, how high it
 * stood, how much land was farmed. Worked out at the corners of zoom 12 tiles and
 * blended, so nothing jumps where two tiles meet, and near and far tiles agree.
 */
async function slowly(s: GroundSources, z: number, tx: number, ty: number) {
  // Tiles that span half a country make do with a wider net.
  const zoom = Math.min(12, z + 4)
  const k = 2 ** (zoom - z)
  const n = 2 ** zoom
  const [u0, v0] = [Math.floor((tx - 0.5) * k), Math.floor((ty - 0.5) * k)]
  const width = Math.floor((tx + 1.5) * k) - u0 + 2
  const height = Math.floor((ty + 1.5) * k) - v0 + 2
  let known = facts.get(s)
  if (!known) facts.set(s, (known = new Map()))
  if (known.size > 4000) known.clear()
  const find = async (u: number, v: number): Promise<Record<Slow, number>> => {
    const at = mercToGeo(u / n, clamp(v / n, 0, 1))
    return {
      open: await openSea(s.elevation, at.lat, at.lon),
      sea: seaLevelAt(s.era, at.lat, at.lon),
      farmland: farmlandAt(s.era, at.lat, at.lon),
    }
  }
  const net = await Promise.all(
    Array.from({ length: width * height }, (_, i) => {
      const [u, v] = [u0 + (i % width), v0 + Math.floor(i / width)]
      const key = (zoom * n + v) * n * 4 + u
      let fact = known.get(key)
      if (!fact) {
        known.set(key, (fact = find(u, v)))
        fact.catch(() => known.delete(key))
      }
      return fact
    }),
  )
  const grids = Object.fromEntries(
    (['open', 'sea', 'farmland'] as const).map((key) => [key, Float64Array.from(net, (f) => f[key])]),
  ) as Record<Slow, Float64Array>
  /** `x` and `y` count pixels from the tile's corner. */
  return (key: Slow, x: number, y: number) => {
    const g = grids[key]
    // Counted across the whole map, where these divisions are exact, so that neighbors get the same bits.
    const u = ((tx * TILE + x + 0.5) * k) / TILE - u0
    const v = ((ty * TILE + y + 0.5) * k) / TILE - v0
    const i = Math.floor(v) * width + Math.floor(u)
    const [a, b] = [u % 1, v % 1]
    return lerp(lerp(g[i], g[i + 1], a), lerp(g[i + width], g[i + width + 1], a), b)
  }
}

const CHANGED = { land: 1, marsh: 2, valley: 3, shore: 4 } as const

/** Without a cover map, read water from the heights: the flat sea, and lakes the surveyors leveled. */
function guessCover(
  s: GroundSources,
  h: Float32Array,
  cls: Uint8Array,
  wetShare: Float32Array,
  built: Float32Array,
  lat: number,
  lon: number,
  z: number,
  x0: number,
  y0: number,
  px: number,
  basin: boolean,
) {
  const smooth = blur(h, N, N, 1, 1)
  for (let i = 0; i < h.length; i++) wetShare[i] = basin ? 0 : clamp(0.5 + (0.55 - smooth[i]) * 0.6, 0, 1)
  const flat = new Uint8Array(N * N)
  for (let i = N; i < h.length - N; i++)
    if (h[i] > 0.6 || basin)
      flat[i] =
        Math.max(Math.abs(h[i] - h[i - 1]), Math.abs(h[i] - h[i + 1]), Math.abs(h[i] - h[i - N]), Math.abs(h[i] - h[i + N])) < 0.012 ? 1 : 0
  const { labels, sizes } = components(flat, N, N)
  // A lake is lower than all the ground around it, save for its outlet. Plains measured in whole meters have flat patches too, but not that.
  const rim = new Float64Array(sizes.length)
  const edge = new Uint32Array(sizes.length)
  const lower = new Uint32Array(sizes.length)
  const height = new Float32Array(sizes.length)
  for (let i = 2 * N; i < h.length - 2 * N; i++) {
    const l = labels[i]
    if (!l) continue
    height[l] = h[i]
    for (const j of [i - 2, i + 2, i - 2 * N, i + 2 * N]) {
      const rise = h[j] - h[i]
      if (rise < 0.012 && rise > -0.012) continue
      rim[l] += rise
      edge[l]++
      if (rise < 0) lower[l]++
    }
  }
  const least = Math.max(24, 30_000 / px ** 2)
  for (let i = N; i < h.length - N; i++) {
    let l = labels[i]
    // Flatness fails in the outermost row, so the lake is one pixel bigger than what was found.
    if (!l) l = [labels[i - 1], labels[i + 1], labels[i - N], labels[i + N]].find((k) => k && Math.abs(h[i] - height[k]) < 0.25) ?? 0
    if (l && sizes[l] >= least && rim[l] > 1.2 * edge[l] && lower[l] <= 0.06 * edge[l]) wetShare[i] = 1
  }
  for (let i = 0; i < cls.length; i++) cls[i] = wetShare[i] >= 0.5 ? COVER.water : COVER.grass
  const world = TILE * 2 ** z
  for (const p of s.gazetteer.near(lat, lon, 60_000, 60)) {
    if (p.kind !== 'city' && p.kind !== 'town') continue
    const r = (25 * p.size ** 0.42) / px
    const cx = mercU(p.lon) * world - x0
    const cy = mercV(p.lat) * world - y0
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(N, cy + r); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(N, cx + r); x++)
        if (Math.hypot(x - cx, y - cy) < r && wetShare[y * N + x] < 0.5) built[y * N + x] = 0.7
  }
}

/** Roads and piers cut water apart on the map. Reopen every strip narrower than `width` pixels that is only buildings. */
function openBridges(water: Uint8Array, cls: Uint8Array, built: Float32Array, land: Float32Array, width: number) {
  const r = Math.ceil(width / 2)
  const away = distanceTo(water, N, N)
  // Closing: grow the water by r, then shrink it by r. What stays covered lies between two waters.
  const grown = maskOf(away.length, (i) => away[i] > r)
  const back = distanceTo(grown, N, N)
  for (let i = 0; i < water.length; i++)
    if (!water[i] && back[i] > r && (cls[i] === COVER.built || built[i] > 0.2 || (cls[i] === COVER.bare && away[i] < 2)) && land[i] < 60)
      water[i] = 1
}

/** Remove ponds and islets too small to matter. */
function dropSpecks(water: Uint8Array, pond: number, islet: number) {
  const wet = components(water, N, N, true)
  for (let i = 0; i < water.length; i++) if (water[i] && wet.sizes[wet.labels[i]] < pond) water[i] = 0
  const dry = components(inverse(water), N, N)
  for (let i = 0; i < water.length; i++) if (!water[i] && dry.sizes[dry.labels[i]] < islet) water[i] = 1
}

/** In deep valleys, satellites mistake shadows for ponds. Water lies flat and shadows don't. */
function dropShadows(water: Uint8Array, h: Float32Array, px: number) {
  const { labels, sizes } = components(water, N, N, true)
  const tilt = new Float64Array(sizes.length)
  for (let y = 1; y < N - 1; y++)
    for (let x = 1; x < N - 1; x++) {
      const i = y * N + x
      if (labels[i]) tilt[labels[i]] += Math.hypot(h[i + 1] - h[i - 1], h[i + N] - h[i - N]) / (2 * px)
    }
  for (let i = 0; i < water.length; i++) {
    const l = labels[i]
    if (l && sizes[l] < 900 && tilt[l] / sizes[l] > 0.16) water[i] = 0
  }
}

/**
 * Says which pixels lie in a broad bay that opens to the sea. In places like
 * the bay of Mont-Saint-Michel the ground between the tides rises meters above
 * the average sea, so height alone can't tell.
 */
async function tidalFlats(s: GroundSources, z: number, x0: number, y0: number): Promise<((i: number) => boolean) | null> {
  const ZOOM = 9
  if (!s.cover || z < ZOOM) return null
  const k = 2 ** (z - ZOOM)
  const APART = 90
  const cx = Math.floor(x0 / k) - APART
  const cy = Math.floor(y0 / k) - APART
  const w = Math.ceil(N / k) + 2 * APART + 1
  const [cover, h] = await Promise.all([s.cover(ZOOM, cx, cy, w, w), s.elevation.tiles.window(ZOOM, cx, cy, w, w)])
  if (!cover) return null
  const wet = maskOf(w * w, (i) => h[i] < 9 && (cover[i] === COVER.water || cover[i] === COVER.none || h[i] < 0.3))
  // Broad means at least about a kilometer and a half across.
  const away = distanceTo(inverse(wet), w, w)
  const { labels, sizes } = components(
    maskOf(w * w, (i) => away[i] > 3.2),
    w,
    w,
  )
  const deep = new Uint32Array(sizes.length)
  for (let i = 0; i < labels.length; i++) if (labels[i] && h[i] < 0.3) deep[labels[i]]++
  const bay = maskOf(w * w, (i) => labels[i] && deep[labels[i]] > 20)
  if (!bay.some((b) => b)) return null
  const reach = distanceTo(bay, w, w)
  return (i) => {
    const x = Math.floor((x0 + (i % N)) / k) - cx
    const y = Math.floor((y0 + Math.floor(i / N)) / k) - cy
    return reach[y * w + x] < 4.5
  }
}

/** Height of the water surface. Lakes come out level and rivers fall smoothly; the sea is exactly zero. */
function waterLevels(water: Uint8Array, h: Float32Array, lake: number | null, basin: boolean, px: number): Float32Array {
  const level = new Float32Array(N * N)
  const inland: number[] = []
  const low = new Float32Array(7)
  for (let y = 2; y < N - 2; y++)
    for (let x = 2; x < N - 2; x++) {
      const i = y * N + x
      if (!water[i]) continue
      if (!basin && h[i] < 0.6) continue
      // Banks and bridges raise some of the readings, so trust the lower ones: keep the smallest quarter, take its largest.
      let count = 0
      let kept = 0
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const j = i + dy * N + dx
          if (!water[j]) continue
          count++
          let k = kept < 7 ? kept++ : h[j] < low[6] ? 6 : -1
          if (k < 0) continue
          for (; k > 0 && low[k - 1] > h[j]; k--) low[k] = low[k - 1]
          low[k] = h[j]
        }
      const v = low[count >> 2]
      // Below zero is the seabed, except in the few basins that lie lower than the sea.
      if (!basin && v < 0.6) continue
      level[i] = lake !== null && v < lake + 12 ? lake : v
      if (lake === null || v >= lake + 12) inland.push(i)
    }
  // Spread values along the water. A sudden drop is a dam or a waterfall, and stays.
  for (let round = 0; round < 36 && inland.length > 0; round++) {
    const forward = round % 2 === 0
    for (let k = 0; k < inland.length; k++) {
      const i = inland[forward ? k : inland.length - 1 - k]
      const v = level[i]
      let sum = v * 0.02
      let weight = 0.02
      for (let q = 0; q < 4; q++) {
        const j = i + BESIDE[q]
        if (!water[j]) continue
        const gap = (level[j] - v) / 0.9
        const w = 1 / (1 + gap * gap)
        sum += level[j] * w
        weight += w
      }
      level[i] = sum / weight
    }
  }
  // The outermost pixels had no neighborhood to read, so they copy their neighbors.
  const rim = () => {
    for (let y = 0; y < N; y++)
      for (const x of y < 2 || y >= N - 2 ? Array.from({ length: N }, (_, k) => k) : [0, 1, N - 2, N - 1])
        level[y * N + x] = level[clamp(y, 2, N - 3) * N + clamp(x, 2, N - 3)]
  }
  if (!basin) {
    for (const i of inland) if (level[i] < 0.6) level[i] = 0
    rim()
    // Surveys guess at harbors, and docks read meters high because of the walls around them. Walk inland from the sea
    // along the water, letting the level rise no faster than rivers do: slowly where wide, quicker where narrow.
    const away = distanceTo(inverse(water), N, N)
    const wide = distanceTo(
      maskOf(away.length, (i) => away[i] * px > 55),
      N,
      N,
    )
    const vast = distanceTo(
      maskOf(away.length, (i) => away[i] * px > 160),
      N,
      N,
    )
    const most = new Float32Array(N * N).fill(1e9)
    let front: number[] = []
    for (const i of inland)
      if (level[i] > 0 && [i - 1, i + 1, i - N, i + N].some((j) => water[j] && level[j] === 0)) {
        most[i] = 0.05
        front.push(i)
      }
    while (front.length > 0) {
      const next: number[] = []
      for (const i of front)
        for (let q = 0; q < 4; q++) {
          const j = i + BESIDE[q]
          if (!water[j] || level[j] === 0) continue
          const to = most[i] + px * (vast[j] * px < 200 ? 0.0003 : wide[j] * px < 75 ? 0.002 : 0.035)
          if (to < most[j] - 0.01) {
            most[j] = to
            next.push(j)
          }
        }
      front = next
    }
    // Tides reach where the river lies within a meter of the sea.
    for (const i of inland) {
      const l = Math.min(level[i], most[i])
      level[i] = l < 0.6 ? 0 : l * smoothstep(0.6, 1.6, l)
    }
  }
  rim()
  return level
}

/** Share of the horizon with open sea beyond 40 km: 0 in a harbor or inland, about 0.5 on an ocean beach. */
async function openSea(elevation: CleanElevation, lat: number, lon: number): Promise<number> {
  const z = 7
  const px = pixelSize(z, lat)
  const reach = Math.ceil(62_000 / px)
  const size = reach * 2 + 1
  const cx = Math.floor(mercU(lon) * TILE * 2 ** z)
  const cy = Math.floor(mercV(lat) * TILE * 2 ** z)
  const h = await elevation.tiles.window(z, cx - reach, cy - reach, size, size)
  let open = 0
  for (let a = 0; a < 32; a++) {
    const dx = Math.sin((a / 32) * 2 * Math.PI)
    const dy = Math.cos((a / 32) * 2 * Math.PI)
    let sea = 0
    for (let r = 0; r <= reach; r++) {
      const wet = h[Math.round(reach + dy * r) * size + Math.round(reach + dx * r)] < 0.5
      if (wet) sea++
      else if (sea > 0 || r * px > 6000) break
    }
    if (sea * px > 40_000) open++
  }
  return open / 32
}

async function seabedWindow(elevation: CleanElevation, z: number, x0: number, y0: number): Promise<Float32Array> {
  const down = Math.max(0, z - 7)
  const k = 2 ** down
  const sx = Math.floor(x0 / k) - 2
  const sy = Math.floor(y0 / k) - 2
  const size = Math.ceil(N / k) + 5
  const g = blur(await elevation.tiles.window(z - down, sx, sy, size, size), size, size, 1, 1)
  const out = new Float32Array(N * N)
  for (let y = 0, i = 0; y < N; y++)
    for (let x = 0; x < N; x++, i++) {
      const fx = (x0 + x + 0.5) / k - 0.5 - sx
      const fy = (y0 + y + 0.5) / k - 0.5 - sy
      const [ix, iy] = [Math.floor(fx), Math.floor(fy)]
      const [u, v] = [fx - ix, fy - iy]
      const j = iy * size + ix
      out[i] = lerp(lerp(g[j], g[j + 1], u), lerp(g[j + size], g[j + size + 1], u), v)
    }
  return out
}

/** Give flooded valleys back their slopes. */
function drainReservoirs(
  s: GroundSources,
  water: Uint8Array,
  level: Float32Array,
  land: Float32Array,
  change: Uint8Array,
  lat: number,
  lon: number,
  px: number,
  w: { x0: number; y0: number; world: number },
) {
  const year = s.era.year
  const drain = new Uint8Array(N * N)
  const span = ((N / 2) * px) / 111_000 + 0.02
  const wide = span / Math.cos((lat * Math.PI) / 180)
  for (const r of s.waters.within(lat - span, lon - wide, lat + span, lon + wide)) {
    if (r.kind !== 'reservoir' || (r.year ?? 1930) <= year) continue
    // The map's outline is rough, so take everything at the same height that starts near it.
    const inside = new Uint8Array(N * N)
    for (const part of r.parts) {
      const ring: { x: number; y: number }[] = []
      for (let i = 0; i < part.length; i += 2) ring.push({ x: mercU(part[i]) * w.world - w.x0, y: mercV(part[i + 1]) * w.world - w.y0 })
      fill(ring, (i) => (inside[i] = 1))
    }
    let sum = 0
    let count = 0
    for (let i = 0; i < inside.length; i++)
      if (inside[i] && water[i]) {
        sum += level[i]
        count++
      }
    if (count < 8) continue
    const surface = sum / count
    if (surface < 1.5) continue
    const close = distanceTo(inside, N, N)
    for (let i = 0; i < drain.length; i++) if (water[i] && close[i] * px < 2500 && Math.abs(level[i] - surface) < 1.6) drain[i] = 1
  }
  const made = lakesMadeAt(lat, lon)
  if (made !== null && year < made) {
    const { labels, sizes } = components(water, N, N, true)
    const away = distanceTo(inverse(water), N, N)
    const box = sizes.map(() => [N, N, 0, 0])
    const half = new Float32Array(sizes.length)
    const sea = new Uint8Array(sizes.length)
    for (let i = 0; i < labels.length; i++) {
      const l = labels[i]
      if (!l) continue
      const [x, y] = [i % N, Math.floor(i / N)]
      const b = box[l]
      b[0] = Math.min(b[0], x)
      b[1] = Math.min(b[1], y)
      b[2] = Math.max(b[2], x)
      b[3] = Math.max(b[3], y)
      half[l] = Math.max(half[l], away[i])
      if (level[i] < 1) sea[l] = 1
    }
    for (let i = 0; i < labels.length; i++) {
      const l = labels[i]
      if (!l || sea[l]) continue
      const b = box[l]
      // Only lakes that fit in the apron are seen whole by every tile they touch, so all tiles agree about them.
      const small = b[2] - b[0] < APRON && b[3] - b[1] < APRON && b[0] > 0 && b[1] > 0 && b[2] < N - 1 && b[3] < N - 1
      const river = sizes[l] > 40 * half[l] ** 2
      if (small && !river) drain[i] = 1
    }
  }
  if (!drain.some((d) => d)) return
  const dry = inverse(water)
  const sides = maskedBlur(land, dry, N, N, Math.max(2, Math.round(300 / px)))
  const in_ = distanceTo(inverse(drain), N, N)
  for (let i = 0; i < drain.length; i++) {
    if (!drain[i]) continue
    // Valley sides go on under the water about as steeply as they start above it.
    const slope = clamp(((sides[i] || land[i]) - level[i]) / 260, 0.03, 0.5)
    const depth = in_[i] * px * slope
    water[i] = 0
    land[i] = level[i] - depth / (1 + depth / 90)
    change[i] = CHANGED.valley
  }
}

/**
 * Harbors have been filled in with rubble and mud for two centuries. Nothing
 * records exactly where, but filled ground gives itself away: built over, almost
 * flat, barely above the tide, and next to wide, sheltered water. A guess, so
 * packs that know the old shore should draw it and set `landfill: 'keep'`.
 */
function removeLandfill(
  water: Uint8Array,
  tidal: Uint8Array,
  level: Float32Array,
  land: Float32Array,
  built: Float32Array,
  change: Uint8Array,
  open: (i: number) => number,
  year: number,
  px: number,
  bare: boolean,
  wavy: (i: number, scale: number, seed: number) => number,
) {
  const cells = (m: number) => Math.max(1, Math.round(m / px))
  // Deltas are full of narrow channels between old, natural banks. Only harbors and broad rivers were worth filling.
  const away = distanceTo(inverse(tidal), N, N)
  const core = maskOf(away.length, (i) => away[i] * px > 110)
  if (!core.some((c) => c)) return
  const sea = distanceTo(core, N, N)
  // Heights from space include roofs, so they say less about the ground.
  const reach = bare ? 1700 : 950
  const smooth = blur(land, N, N, cells(bare ? 25 : 110), 2)
  const town = blur(built, N, N, cells(230), 2)
  const maybe = new Float32Array(land.length)
  for (let i = 0; i < land.length; i++) {
    const far = sea[i] * px - 110
    if (tidal[i]) maybe[i] = 1
    else if (!water[i] && far < reach && smooth[i] < 4.9 && town[i] + built[i] > 0.1) {
      // An open coast has natural low ground: beaches and barrier islands.
      const sheltered = 1 - smoothstep(0.12, 0.3, open(i))
      const low = smoothstep(4.9, 3.9, smooth[i]) * smoothstep(reach, reach * 0.8, far)
      maybe[i] = sheltered * low * smoothstep(0.12, 0.3, town[i] + (built[i] > 0.4 ? 0.15 : 0))
    }
  }
  // Round off the edge, as tides do.
  const soft = blur(maybe, N, N, cells(bare ? 30 : 60), 2)
  const upland = maskOf(soft.length, (i) => !water[i] && soft[i] < 0.5)
  dropIslets(upland, cells(120) ** 2)
  const inland = distanceTo(upland, N, N)
  const keep = landfillDone(year) * 3200
  for (let i = 0; i < land.length; i++) {
    if (water[i] || upland[i]) continue
    const from = inland[i] * px
    if (from < keep) continue
    const across = from / (from + Math.max(0, sea[i] * px - 110) + 1)
    if (from > 25 && across > 0.38 + 0.12 * wavy(i, 700, 81)) {
      water[i] = tidal[i] = 1
      level[i] = 0
    } else {
      land[i] = lerp(1.1, 0.35, smoothstep(0, 160, from)) + 0.12 * wavy(i, 60, 82)
      change[i] = CHANGED.marsh
    }
  }
  dropSpecks(water, 12, 12)
}

function dropIslets(mask: Uint8Array, least: number) {
  const { labels, sizes, open } = components(mask, N, N)
  for (let i = 0; i < mask.length; i++) if (mask[i] && sizes[labels[i]] < least && !open[labels[i]]) mask[i] = 0
}

/** Pixels from each pixel to the shoreline, negative in the water. The line runs where `share` crosses one half. */
function signedDistance(share: Float32Array, water: Uint8Array): Float32Array {
  const border = new Uint8Array(N * N)
  const offset = new Float32Array(N * N)
  for (let y = 1; y < N - 1; y++)
    for (let x = 1; x < N - 1; x++) {
      const i = y * N + x
      const s = share[i] - 0.5
      if (s * (share[i - 1] - 0.5) > 0 && s * (share[i + 1] - 0.5) > 0 && s * (share[i - N] - 0.5) > 0 && s * (share[i + N] - 0.5) > 0)
        continue
      border[i] = 1
      const g = Math.hypot(share[i + 1] - share[i - 1], share[i + N] - share[i - N]) / 2
      offset[i] = clamp(-s / Math.max(0.12, g), -0.8, 0.8)
    }
  const site = nearest(border, N, N)
  const out = new Float32Array(N * N)
  for (let i = 0; i < out.length; i++) {
    const b = site[i]
    const side = share[i] === 0.5 ? water[i] : share[i] > 0.5 ? 1 : 0
    if (b < 0) {
      out[i] = side ? -N : N
      continue
    }
    const far = Math.hypot((i % N) - (b % N), Math.floor(i / N) - Math.floor(b / N))
    out[i] = (side ? -far : far) + offset[b]
  }
  return out
}

type Point = { x: number; y: number }

/** Visit every pixel inside a ring. */
function fill(ring: Point[], visit: (i: number) => void) {
  const top = Math.max(0, Math.ceil(ring.reduce((m, p) => Math.min(m, p.y), Infinity)))
  const bottom = Math.min(N - 1, Math.floor(ring.reduce((m, p) => Math.max(m, p.y), -Infinity)))
  for (let y = top; y <= bottom; y++) {
    const cross: number[] = []
    for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
      const [p, q] = [ring[a], ring[b]]
      if (p.y > y !== q.y > y) cross.push(p.x + ((y - p.y) * (q.x - p.x)) / (q.y - p.y))
    }
    cross.sort((a, b) => a - b)
    for (let k = 0; k + 1 < cross.length; k += 2)
      for (let x = Math.max(0, Math.ceil(cross[k])); x <= Math.min(N - 1, cross[k + 1]); x++) visit(y * N + x)
  }
}

/** Visit every pixel within `radius` of a line, with the stretch it's nearest to and how far along that is, 0..1. */
function stamp(path: Point[], radius: number, visit: (i: number, stretch: number, along: number) => void) {
  for (let k = 1; k < path.length; k++) {
    const [a, b] = [path[k - 1], path[k]]
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const l2 = dx * dx + dy * dy || 1
    for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - radius)); y <= Math.min(N - 1, Math.max(a.y, b.y) + radius); y++)
      for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - radius)); x <= Math.min(N - 1, Math.max(a.x, b.x) + radius); x++) {
        const t = saturate(((x - a.x) * dx + (y - a.y) * dy) / l2)
        if (Math.hypot(x - a.x - t * dx, y - a.y - t * dy) <= radius) visit(y * N + x, k - 1, t)
      }
  }
}

function edgeKind(sea: boolean, open: number, steep: number, desert: boolean, lat: number, wave: number): number {
  if (steep > 0.34) return K.rock
  if (steep > 0.13) return wave > 0.35 ? K.rock : K.pebbles
  if (desert) return K.sand
  if (sea) return open > 0.12 || steep > 0.05 ? (Math.abs(lat) > 54 && wave > -0.3 ? K.pebbles : K.sand) : wave > 0.45 ? K.sand : K.mud
  return steep > 0.05 ? K.pebbles : wave > 0.4 ? K.sand : K.mud
}
