import { clamp, type Entity, type Game, hash01, type Impact, Order, Player, simplex2, Transform, tune } from '@gf/core'
import { Layer, type StaticHandle } from '@gf/physics'
import { Flora, type Plant } from '@gf/procgen/flora/flora'
import { buildPlant, type PlantBody, plantBody } from '@gf/procgen/flora/grow'
import { type PlantSeason, speciesOf } from '@gf/procgen/flora/species'
import { InstanceList, type RenderService, Scatter, type ScatterChunk } from '@gf/render'
import { Quaternion, Vector3 } from 'three'
import type * as THREE from 'three/webgpu'
import type { LandService } from '../module.ts'
import type { LandTile } from '../source.ts'
import { applyEdits, editBounds, type LandEdit } from '../terrain/edits.ts'
import type { GroundPalette, Season } from '../terrain/palette.ts'
import { type Biome, type BiomeLayer, biomeOf } from './biomes.ts'
import { Falls } from './fall.ts'
import { Grass, type GrassOptions } from './grass.ts'
import { type LandGrass, landGrass } from './land-grass.ts'
import { type Circle, clearOfFeatures, isTall, type PlantSpot, plantArea, plantRequest, seedNumber } from './placement.ts'

/** A biome, its name, or a rule that picks one for each place. */
export type BiomeChoice = string | Biome | ((x: number, z: number) => string | Biome)

export interface PlantFieldOptions {
  biome: BiomeChoice
  seed?: number | string
  season?: PlantSeason
  /** Snow resting on branches, 0..1. */
  snow?: number
  /** Meters to which trees stand one by one, at full quality. Beyond, the terrain draws a canopy. */
  reach?: number
  /** Meters to which shrubs, ferns, and flowers grow, at full quality. */
  lowReach?: number
  /** Grass blades around the camera. On by default. */
  grass?: boolean | Omit<GrassOptions, 'reach'>
  /** Ground colors for the grass to match. Use the same as the land. Defaults to the season's. */
  palette?: Season | GroundPalette
  /**
   * Return true where nothing may grow. Villages, roads, and rivers from the land
   * source are already kept clear, and so is ground changed with `land.flatten`
   * and `land.road`. For places that come and go, see `PlantField.keepOut`.
   */
  keepOut?: KeepOut
  /** Let `world:impact` flatten grass, scorch leaves, and knock trees down. On by default. */
  reactions?: boolean
}

/** Is a plant that needs this much room, in meters around its foot, in the way? */
export type KeepOut = (x: number, z: number, radius: number) => boolean

/** What draws the plants. */
export interface PlantView {
  readonly scatter: Scatter
  readonly flora: Flora
  /** Null if the field was made with `grass: false`. */
  readonly grass: Grass | null
}

/** One plant still standing somewhere near. */
export interface StandingPlant {
  /** The same every time this place is visited. */
  id: string
  plant: PlantBody
  /** Where it meets the ground, in world coordinates. */
  position: Vector3
  yaw: number
  /** Which way it leans: the x and z of its up direction. */
  lean: [x: number, z: number]
  scale: number
  /** Meters. */
  height: number
  /** Trunk radius in meters. */
  girth: number
  /** 0..1, its own random number. */
  seed: number
  /** @internal */
  art: Plant | null
}

/** One shape of a species, as it grows in some season. */
interface Kind {
  body: PlantBody
  /** What to draw, and its number in the scatter. Null where nothing is drawn. */
  art: { plant: Plant; id: number } | null
}

/** Somewhere plants are wanted, and how many meters around it for tall ones and low ones. */
interface Eye {
  x: number
  z: number
  tall: number
  low: number
}

type Box = [minX: number, minZ: number, maxX: number, maxZ: number]

/** What the land source says stands in a stretch of country. */
interface Survey {
  box: Box
  /** Rejects ground taken by villages, roads, and rivers. Null until the source has answered. */
  taken: KeepOut | null
}

interface Chunk {
  key: string
  x: number
  z: number
  size: number
  tall: boolean
  state: 'waiting' | 'loading' | 'arrived' | 'planted' | 'gone'
  tile: LandTile | null
  scatter: ScatterChunk | null
  /** How many plants it holds. */
  count: number
  /** Plants big enough to matter to gameplay: they block, can be cut, or shade others. */
  solid: PlantSpot[]
  /** Where each solid plant is in the scatter list. */
  at: number[]
  /** Solid plants that would stand here if they hadn't been cut. */
  cut: PlantSpot[]
  trunks: Circle[]
  /** Stumps added since it was planted. */
  extras: ScatterChunk[]
  /** What will grow here, until every kind of plant in it has been grown. */
  plan: Plan | null
  priority: number
}

type Plan = { biome: Biome; spots: PlantSpot[] }[]

interface Burn {
  x: number
  z: number
  radius: number
  amount: number
}

const feel = tune('plants', {
  /** Milliseconds each frame spent planting newly loaded ground. */
  budget: 3,
  /** Meters around each player where trunks are solid. */
  solid: 26,
  /** Meters around each player where trees stand even if no camera is near, for spells and blasts to reach. */
  around: 90,
  /** Impact power that fells a sapling, and how much more it takes for each meter of trunk radius. */
  topple: 11,
  sturdy: 62,
  /** Most trees that may be falling at once. The rest of a flattened forest is simply gone. */
  falling: 28,
})

interface Memory {
  /** Ids of plants cut down. */
  gone: Set<string>
  burns: Burn[]
  field: PlantField | null
}
const memories = new WeakMap<Game, Memory>()

/** What has been cut and burnt. It outlives any one field, so replacing the field for a new season keeps every stump. */
function memoryOf(game: Game): Memory {
  const known = memories.get(game)
  if (known) return known
  const m: Memory = { gone: new Set(), burns: [], field: null }
  memories.set(game, m)
  const restore = (gone: string[], burns: Burn[]) => {
    m.gone.clear()
    for (const id of gone) m.gone.add(id)
    m.burns.splice(0, m.burns.length, ...burns)
    m.field?.replant(-1e12, -1e12, 1e12, 1e12)
  }
  game.saves.register({
    key: 'plants',
    version: 1,
    save: () => ({ gone: [...m.gone], burns: m.burns }),
    load: (d: { gone: string[]; burns: Burn[] }) => restore(d.gone, d.burns),
    reset: () => restore([], []),
  })
  return m
}

const TREES = { size: 128, step: 2, margin: 16 }
const LOW = { size: 32, step: 0.5, margin: 4 }

/**
 * Everything that grows, streamed around the camera: trees to the horizon,
 * undergrowth nearby, grass at your feet. Give it land and a biome.
 *
 *   const plants = new PlantField(game, { biome: 'temperate deciduous', season: 'autumn' })
 *   await plants.settled()
 *
 * Trees near players are solid. `near` finds them again to cut or burn, and
 * whatever is cut down stays gone, also in saved games.
 *
 * Without a renderer the same trees grow around the players, to bump into and
 * to fell. Only nobody sees them.
 */
export class PlantField {
  readonly game: Game
  /** Null when the game has no renderer. */
  readonly view: PlantView | null
  readonly stats = { trees: 0, low: 0, loading: 0, planted: 0 }

  private readonly o: PlantFieldOptions
  private readonly land: LandService
  private readonly render: RenderService | null
  private readonly trees = new Map<string, Chunk>()
  private readonly low = new Map<string, Chunk>()
  private readonly kinds = new Map<string, Kind>()
  /** Kinds of plant some square is waiting for. */
  private readonly ungrown = new Map<string, () => void>()
  private readonly offs: (() => void)[] = []
  private readonly gone: Set<string>
  private readonly burns: Burn[]
  private readonly solids = new Map<string, StaticHandle>()
  private readonly tracked = new Set<Vector3 | Entity>()
  private readonly claims = new Set<{ box: Box; taken: KeepOut }>()
  private readonly grassMap: LandGrass | null = null
  private readonly falls: Falls
  private surveys: Survey[] = []
  private edits: LandEdit[] = []
  private roads: KeepOut = () => false
  private step = 0
  /** Where plants were wanted when squares were last chosen. Null before the first look. */
  private swept: Eye[] | null = null
  /** Something changed since. */
  private stirred = true

  constructor(game: Game, o: PlantFieldOptions) {
    this.game = game
    this.o = o
    this.land = game.service('land')
    const render = game.maybe('render') ?? null
    this.render = render
    this.falls = new Falls(game, render, (x, z) => this.land.heightAt(x, z))
    let grass: Grass | null = null
    if (render && o.grass !== false) {
      this.grassMap = landGrass(render, this.land, {
        biome: (x, z) => this.biomeAt(x, z),
        seed: seedNumber(o.seed),
        palette: o.palette ?? o.season ?? 'summer',
        bare: (x, z) => this.claimed(x, z, 0),
      })
      grass = new Grass(render, this.grassMap, { vivid: 0.8, ...(typeof o.grass === 'object' ? o.grass : {}) })
    }
    this.view = render && { scatter: new Scatter(render), flora: new Flora(render), grass }
    this.learnEdits()

    const plant = () => this.update(feel.budget)
    this.offs.push(
      render
        ? game.system('render', Order.render.prepare + 5, 'plants', plant)
        : game.system('update', Order.update.world + 1, 'plants', plant),
      game.system('fixed', Order.fixed.intent - 9, 'plants:solid', () => {
        if (this.step++ % 6 === 0) this.solidify()
      }),
    )
    if (o.reactions !== false) this.offs.push(game.events.on('world:impact', (i) => this.impact(i)))
    const memory = memoryOf(game)
    memory.field = this
    this.gone = memory.gone
    this.burns = memory.burns
    this.offs.push(() => {
      if (memory.field === this) memory.field = null
    })
    // The land raises its own distant canopy where single trees end.
    const from = this.land.view?.uniforms.canopyFrom
    if (from) {
      const before = from.value
      this.offs.push(() => (from.value = before))
    }
  }

  /** Meters around the camera to which single trees stand right now. */
  get reach(): number {
    return (this.o.reach ?? 1050) * (this.render?.quality.viewDistance ?? 1)
  }
  /** The same for shrubs, ferns, and flowers. */
  get lowReach(): number {
    return (this.o.lowReach ?? 105) * Math.sqrt(this.render?.quality.viewDistance ?? 1)
  }

  /** How much of what should grow around here does, 0..1. For loading screens. */
  get progress(): number {
    const wanted = this.trees.size + this.low.size
    if (!this.swept) return 0
    return wanted > 0 ? clamp(1 - this.stats.loading / wanted, 0, 1) : 1
  }

  // --- what grows where ---

  biomeAt(x: number, z: number): Biome {
    const { biome } = this.o
    const b = typeof biome === 'function' ? biome(x, z) : biome
    return typeof b === 'string' ? biomeOf(b) : b
  }

  /** The biomes in a square. Usually one, more where they meet. */
  private biomesIn(x: number, z: number, size: number): Biome[] {
    if (typeof this.o.biome !== 'function') return [this.biomeAt(x, z)]
    const found = new Set<Biome>()
    for (let j = -0.2; j <= 1.2; j += 0.35) for (let i = -0.2; i <= 1.2; i += 0.35) found.add(this.biomeAt(x + size * i, z + size * j))
    return [...found]
  }

  /** Where biomes meet they mingle over some forty meters, rather than stopping at a line. */
  private where(b: Biome) {
    if (typeof this.o.biome !== 'function') return undefined
    return (x: number, z: number) => {
      const i = Math.floor(x * 4)
      const j = Math.floor(z * 4)
      return this.biomeAt(x + (hash01(i, j, 1) - 0.5) * 44, z + (hash01(i, j, 2) - 0.5) * 44) === b
    }
  }

  private kindKey(species: string, shape: number, b: Biome): string {
    return `${species}:${shape}:${b.season ?? this.o.season ?? 'summer'}`
  }

  private kindOf(species: string, shape: number, b: Biome): Kind {
    const key = this.kindKey(species, shape, b)
    const known = this.kinds.get(key)
    if (known) return known
    const how = { seed: shape * 7 + 3, season: b.season ?? this.o.season ?? 'summer', snow: this.o.snow ?? 0 }
    const kind = this.view ? this.draw(this.view, species, how) : { body: bodyOf(species, how), art: null }
    this.kinds.set(key, kind)
    return kind
  }

  private draw({ scatter, flora }: PlantView, species: string, how: { seed: number; season: PlantSeason; snow: number }): Kind {
    const plant = flora.make(species, how)
    const def = plant.model()
    // Nothing may end beyond where its square loads, or it would pop in.
    const tall = plant.species.height[1] > 3
    const spare = ((tall ? TREES.size : LOW.size) * 0.7) / (this.render?.quality.viewDistance ?? 1)
    const limit = ((tall ? (this.o.reach ?? 1050) : (this.o.lowReach ?? 105)) - spare) / scatter.detail
    for (const l of def.lods) l.until = Math.min(l.until, limit)
    return { body: plant, art: { plant, id: scatter.model(def) } }
  }

  // --- streaming ---

  /**
   * Plant everything around the camera and the players, without waiting for
   * frames. For loading screens, after `land.settled()`. After a jump across
   * the world it waits for the new place.
   */
  async settled(): Promise<void> {
    const start = performance.now()
    for (;;) {
      this.update(60)
      if (this.stats.loading === 0) break
      if (performance.now() - start > 90_000) {
        console.warn(`Plants: still waiting for ${this.stats.loading} squares. Showing what there is.`)
        break
      }
      await new Promise((r) => setTimeout(r, 2))
    }
    if (!this.render) return
    const { x, z } = this.render.view.position
    this.grassMap?.settle(x, z)
  }

  /** Where plants are wanted: before the camera, and around players and whatever is tracked, who may be elsewhere. */
  private eyes(): Eye[] {
    const out: Eye[] = []
    const add = (x: number, z: number, tall: number, low: number) => {
      // Most of the time a player stands right in front of the camera.
      for (const e of out) if (Math.hypot(e.x - x, e.z - z) <= Math.min(e.tall - tall, e.low - low)) return
      out.push({ x, z, tall, low })
    }
    const { reach, lowReach } = this
    if (this.render) add(this.render.view.position.x, this.render.view.position.z, reach, lowReach)
    for (const p of this.points()) add(p.x, p.z, Math.min(reach, feel.around), Math.min(lowReach, feel.solid + 10))
    return out
  }

  private update(budget: number) {
    this.watchEdits()
    const eyes = this.eyes()
    // Standing still with everything planted, there is nothing to do.
    const moved = eyes.length !== this.swept?.length || eyes.some((e, i) => strayed(e, this.swept?.[i]))
    if (!moved && this.stats.loading === 0 && !this.stirred) return
    this.stirred = false
    if (moved) {
      this.swept = eyes
      this.survey(eyes)
      this.want(this.trees, eyes, true)
      this.want(this.low, eyes, false)
      if (this.land.view) this.land.view.uniforms.canopyFrom.value = this.reach * 0.88
    }
    let busy = 0
    const arrived: Chunk[] = []
    for (const set of [this.trees, this.low])
      for (const c of set.values()) {
        if (c.state === 'loading') busy++
        else if (c.state === 'arrived') arrived.push(c)
      }
    const queue = [...this.trees.values(), ...this.low.values()]
      .filter((c) => c.state === 'waiting')
      .sort((a, b) => a.priority - b.priority)
    let waiting = queue.length
    for (const c of queue) {
      if (busy >= 12) break
      busy++
      waiting--
      void this.fetch(c)
    }
    const until = performance.now() + budget
    for (const [key, grow] of this.ungrown) {
      this.ungrown.delete(key)
      grow()
      if (performance.now() > until) break
    }
    arrived.sort((a, b) => a.priority - b.priority)
    let left = arrived.length
    for (const c of arrived) {
      if (this.plant(c)) left--
      if (performance.now() > until) break
    }
    this.stats.loading = waiting + busy + left
  }

  private want(set: Map<string, Chunk>, eyes: Eye[], tall: boolean) {
    const { size } = tall ? TREES : LOW
    for (const c of set.values()) c.priority = 1e9
    for (const eye of eyes) {
      const reach = tall ? eye.tall : eye.low
      for (let j = Math.floor((eye.z - reach) / size); j <= Math.floor((eye.z + reach) / size); j++)
        for (let i = Math.floor((eye.x - reach) / size); i <= Math.floor((eye.x + reach) / size); i++) {
          const d = distanceTo(eye, i * size, j * size, size)
          if (d > reach) continue
          const key = `${i},${j}`
          let c = set.get(key)
          if (!c) {
            c = {
              key,
              x: i * size,
              z: j * size,
              size,
              tall,
              state: 'waiting',
              tile: null,
              scatter: null,
              count: 0,
              solid: [],
              at: [],
              cut: [],
              trunks: [],
              extras: [],
              plan: null,
              priority: 1e9,
            }
            set.set(key, c)
          }
          c.priority = Math.min(c.priority, tall ? d * 0.35 : d + 20)
        }
    }
    // Squares just behind stay a little longer, for when someone turns back.
    for (const c of set.values())
      if (c.priority === 1e9 && eyes.every((e) => distanceTo(e, c.x, c.z, size) > (tall ? e.tall : e.low) + size * 0.75)) this.drop(set, c)
  }

  /** Ask the source about villages, roads, and rivers wherever plants are wanted. Trees that grew before the answer would have to vanish again. */
  private survey(eyes: Eye[]) {
    for (const { x, z, tall } of eyes) {
      // The far corner of the farthest square that is kept, and the trees just past it.
      const near = tall + TREES.size * 2.4
      if (this.surveys.some(({ box: b }) => b[0] <= x - near && b[1] <= z - near && b[2] >= x + near && b[3] >= z + near)) continue
      const far = near * 2
      const s: Survey = { box: [x - far, z - far, x + far, z + far], taken: null }
      this.surveys.push(s)
      this.land.features(...s.box).then(
        (list) => {
          s.taken = clearOfFeatures(list)
        },
        () => {
          s.taken = () => false
        },
      )
    }
    this.surveys = this.surveys.filter(({ box: b }) => eyes.some((e) => e.x > b[0] && e.z > b[1] && e.x < b[2] && e.z < b[3]))
  }

  private async fetch(c: Chunk) {
    c.state = 'loading'
    const { step, margin } = c.tall ? TREES : LOW
    try {
      const tile = await this.land.source.tile(...plantRequest(c.x, c.z, c.size, step, margin))
      if (c.state !== 'loading') return
      c.tile = tile
      c.state = 'arrived'
    } catch {
      // The land source reports its own trouble; try again when it comes round.
      if (c.state === 'loading') setTimeout(() => c.state === 'loading' && (c.state = 'waiting'), 2000)
    }
  }

  /** Decide what grows and hand it to the scatter. False if it has to wait for something else first. */
  private plant(c: Chunk): boolean {
    if (!c.tile) return true
    c.plan ??= this.planFor(c, c.tile)
    if (!c.plan) return false
    // Growing a new kind of plant takes a while, so each gets a frame of its own.
    let ready = true
    for (const { biome, spots } of c.plan)
      for (const { species, shape } of spots) {
        const key = this.kindKey(species, shape, biome)
        if (this.kinds.has(key)) continue
        ready = false
        if (!this.ungrown.has(key)) this.ungrown.set(key, () => this.kindOf(species, shape, biome))
      }
    if (!ready) return false
    this.commit(c, c.tile, c.plan)
    c.plan = null
    return true
  }

  /** Decide what grows where. Null while the villages and trees around it are still unknown. */
  private planFor(c: Chunk, tile: LandTile): Plan | null {
    const { taken } =
      this.surveys.find((s) => s.taken && s.box[0] <= c.x && s.box[1] <= c.z && s.box[2] >= c.x + c.size && s.box[3] >= c.z + c.size) ?? {}
    if (!taken) return null
    let avoid: Circle[] | undefined
    if (!c.tall) {
      avoid = []
      const { size } = TREES
      for (const [dx, dz] of CORNERS) {
        const around = this.trees.get(`${Math.floor((c.x + dx) / size)},${Math.floor((c.z + dz) / size)}`)
        if (around?.state !== 'planted') return null
        for (const t of around.trunks) if (t.x > c.x - 8 && t.z > c.z - 8 && t.x < c.x + c.size + 8 && t.z < c.z + c.size + 8) avoid.push(t)
      }
    }
    // The source knows nothing of craters and roads made since.
    const grown = { ...tile, heights: tile.heights.slice(), kinds: tile.kinds.slice() }
    const edits = this.edits.filter((e) => touches(e, tile.x, tile.z, tile.size))
    applyEdits(edits, tile.x, tile.z, tile.size / tile.cells, tile.cells + 1, grown.heights, grown.kinds)
    const cleared = edits.flatMap((e) =>
      e.kind === 'pad' ? [e] : e.kind === 'crater' && e.depth > 0.4 ? [{ x: e.x, z: e.z, radius: e.radius * 0.8 }] : [],
    )
    const keepOut = (x: number, z: number, r: number) =>
      cleared.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (p.radius + r * 0.5) ** 2) ||
      this.roads(x, z, r * 0.5) ||
      taken(x, z, r) ||
      this.claimed(x, z, r)

    // Where nothing is drawn, only what can be bumped into or cut matters. Skipping the rest moves nothing.
    const matters = (l: BiomeLayer) => this.view !== null || c.tall || l.plants.some((p) => speciesOf(p.species).solid)
    const layers = (l: BiomeLayer) => isTall(l) === c.tall && matters(l)
    return this.biomesIn(c.x, c.z, c.size).map((biome) => ({
      biome,
      spots: plantArea(grown, { x: c.x, z: c.z, size: c.size }, biome, {
        seed: this.o.seed,
        where: this.where(biome),
        keepOut,
        avoid,
        layers,
      }),
    }))
  }

  private commit(c: Chunk, tile: LandTile, plan: Plan) {
    const list = this.view && new InstanceList(c.tall ? 256 : 300)
    const anchor = { x: c.x + c.size / 2, y: tile.heights[(tile.heights.length - 1) / 2], z: c.z + c.size / 2 }
    this.unplant(c)
    for (const { biome, spots } of plan)
      for (const s of spots) {
        const { body, art } = this.kindOf(s.species, s.shape, biome)
        if (body.collider || c.tall) {
          if (this.gone.has(s.id)) {
            c.cut.push(s)
            // A stump marks the place.
            if (list && c.tall && body.girth * s.scale > 0.1) this.pushStump(list, s, body.girth * s.scale, biome, anchor)
            continue
          }
          c.solid.push(s)
          c.at.push(list?.count ?? 0)
          if (body.girth > 0) c.trunks.push({ x: s.x, z: s.z, radius: body.girth * s.scale * 1.5 + 0.2 })
        }
        c.count++
        if (!list || !art) continue
        // Hillsides shift slowly between warmer and cooler greens.
        const warm = c.tall ? simplex2(s.x / 130, s.z / 130, 5) * 0.09 + (s.seed - 0.5) * 0.1 : 0
        list.push(art.id, {
          x: s.x - anchor.x,
          y: s.y - anchor.y,
          z: s.z - anchor.z,
          yaw: s.yaw,
          scale: s.scale,
          seed: s.seed,
          tiltX: s.tiltX,
          tiltZ: s.tiltZ,
          tint: [1 + warm, 1 + warm * 0.35, 1 - warm],
          state: this.burnAt(s.x, s.z, s.seed),
        })
      }
    c.scatter = list && this.view ? this.view.scatter.addChunk(anchor, list) : null
    c.state = 'planted'
    this.stats[c.tall ? 'trees' : 'low'] += c.count
    this.stats.planted++
  }

  private pushStump(list: InstanceList, s: PlantSpot, girth: number, b: Biome, anchor: { x: number; y: number; z: number }) {
    const { body, art } = this.kindOf('stump', s.shape % 2, b)
    if (art)
      list.push(art.id, { x: s.x - anchor.x, y: s.y - anchor.y, z: s.z - anchor.z, yaw: s.yaw, scale: girth / body.girth, seed: s.seed })
  }

  private unplant(c: Chunk) {
    this.stats[c.tall ? 'trees' : 'low'] -= c.count
    c.count = c.solid.length = c.at.length = c.cut.length = c.trunks.length = 0
    if (!this.view) return
    for (const e of c.extras.splice(0)) this.view.scatter.removeChunk(e)
    if (c.scatter) this.view.scatter.removeChunk(c.scatter)
    c.scatter = null
  }

  private drop(set: Map<string, Chunk>, c: Chunk) {
    this.unplant(c)
    c.state = 'gone'
    c.tile = null
    set.delete(c.key)
  }

  private watchEdits() {
    const now = this.land.store.edits
    const old = this.edits
    if (now.length === old.length && now[now.length - 1] === old[old.length - 1]) return
    const changed = [...now.filter((e) => !old.includes(e)), ...old.filter((e) => !now.includes(e))]
    this.learnEdits()
    for (const e of changed) this.replant(...editBounds(e))
  }

  private learnEdits() {
    this.edits = [...this.land.store.edits]
    // Placement samples the ground every other meter. A street needs a cleaner edge than that.
    this.roads = clearOfFeatures(
      this.edits.flatMap((e) =>
        e.kind === 'road'
          ? [{ kind: 'road', size: e.width, points: Array.from(e.heights, (_, i) => ({ x: e.points[i * 2], z: e.points[i * 2 + 1] })) }]
          : [],
      ),
    )
  }

  /**
   * Let nothing grow in a place from now on: a house, a street, a whole town.
   * What stands there goes. `taken` narrows it down to a shape within the box:
   * is anything built within `radius` of this point? Grass asks with a radius
   * of 0. Returns a function that gives the ground back.
   *
   *   const free = plants.keepOut(x - 6, z - 4, x + 6, z + 4)
   *   plants.keepOut(...town.bounds, (x, z, radius) => town.isBuiltWithin(x, z, radius))
   */
  keepOut(minX: number, minZ: number, maxX: number, maxZ: number, taken: KeepOut = () => true): () => void {
    const claim = { box: [minX, minZ, maxX, maxZ] as Box, taken }
    // Wide crowns reach in from outside.
    const again = () => this.replant(minX - 10, minZ - 10, maxX + 10, maxZ + 10)
    this.claims.add(claim)
    again()
    return () => {
      if (this.claims.delete(claim)) again()
    }
  }

  /** Has someone asked for this ground to stay clear? */
  private claimed(x: number, z: number, r: number): boolean {
    for (const { box, taken } of this.claims)
      if (x > box[0] - r && z > box[1] - r && x < box[2] + r && z < box[3] + r && taken(x, z, r)) return true
    return this.o.keepOut?.(x, z, r) ?? false
  }

  /** Something changed on the ground here, so work out again what grows. Every plant that can stay does. */
  replant(minX: number, minZ: number, maxX: number, maxZ: number) {
    for (const set of [this.trees, this.low])
      for (const c of set.values()) {
        if (c.x >= maxX || c.z >= maxZ || c.x + c.size <= minX || c.z + c.size <= minZ) continue
        c.plan = null
        if (c.state === 'planted') c.state = 'arrived'
      }
    this.stirred = true
    this.grassMap?.refresh(minX, minZ, maxX, maxZ)
  }

  // --- gameplay ---

  /** Trees and other solid plants within reach of a point, nearest first. */
  near(x: number, z: number, radius: number): StandingPlant[] {
    const out: StandingPlant[] = []
    this.each(x, z, radius, (chunk, index) => out.push(this.standing(chunk, index)))
    const d = (p: StandingPlant) => (p.position.x - x) ** 2 + (p.position.z - z) ** 2
    return out.sort((a, b) => d(a) - d(b))
  }

  private each(x: number, z: number, radius: number, visit: (c: Chunk, index: number) => void) {
    for (const [set, { size }] of [
      [this.trees, TREES],
      [this.low, LOW],
    ] as const)
      for (let j = Math.floor((z - radius) / size); j <= Math.floor((z + radius) / size); j++)
        for (let i = Math.floor((x - radius) / size); i <= Math.floor((x + radius) / size); i++) {
          const c = set.get(`${i},${j}`)
          if (c)
            for (let k = 0; k < c.solid.length; k++)
              if ((c.solid[k].x - x) ** 2 + (c.solid[k].z - z) ** 2 < radius * radius && !this.gone.has(c.solid[k].id)) visit(c, k)
        }
  }

  private standing(chunk: Chunk, index: number): StandingPlant {
    const s = chunk.solid[index]
    const { body, art } = this.kindOf(s.species, s.shape, this.biomeFor(s))
    return {
      id: s.id,
      plant: body,
      position: new Vector3(s.x, s.y, s.z),
      yaw: s.yaw,
      lean: [s.tiltX, s.tiltZ],
      scale: s.scale,
      height: body.height * s.scale,
      girth: body.girth * s.scale,
      seed: s.seed,
      art: art?.plant ?? null,
    }
  }
  private biomeFor = (s: PlantSpot) => {
    const b = this.biomeAt(s.x, s.z)
    return s.id.startsWith(`${b.name}/`) ? b : biomeOf(s.id.slice(0, s.id.indexOf('/')))
  }

  /** Where a plant is now. Its square may have been planted anew since someone asked about it. */
  private locate({ id, position: { x, z } }: Pick<StandingPlant, 'id' | 'position'>): [chunk: Chunk, index: number] | null {
    for (const [set, { size }] of [
      [this.trees, TREES],
      [this.low, LOW],
    ] as const) {
      const c = set.get(`${Math.floor(x / size)},${Math.floor(z / size)}`)
      const index = c?.solid.findIndex((s) => s.id === id) ?? -1
      if (c && index >= 0) return [c, index]
    }
    return null
  }

  /** Cut a plant down. It stays gone until `regrow`. */
  remove(p: Pick<StandingPlant, 'id' | 'position'>) {
    if (this.gone.has(p.id)) return
    this.gone.add(p.id)
    this.solids.get(p.id)?.remove()
    this.solids.delete(p.id)
    const [c, index] = this.locate(p) ?? []
    if (c?.scatter && index !== undefined) this.view?.scatter.hide({ chunk: c.scatter, index: c.at[index] })
  }

  /**
   * Fell a tree. It leaves a stump, tips over in the given direction, and
   * crashes down as a small `world:impact` of its own. `push` is how fast it
   * starts to turn, in radians per second.
   */
  fell(p: StandingPlant, toward: { x: number; z: number }, push = 0.15) {
    const [chunk, index] = this.locate(p) ?? []
    // Cut already, or lost to a crater since someone took aim.
    if (this.gone.has(p.id) || !chunk || index === undefined) return
    const group = this.view ? this.mesh(p) : null
    this.remove(p)
    if (this.view && p.girth > 0.1) {
      const s = chunk.solid[index]
      const stumps = new InstanceList(1)
      this.pushStump(stumps, s, p.girth, this.biomeFor(s), p.position)
      const stump = this.view.scatter.addChunk(p.position, stumps)
      // The next time this ground is planted, the stump comes with it.
      if (stump) chunk.extras.push(stump)
    }
    const { events } = this.game
    const length = Math.hypot(toward.x, toward.z) || 1
    events.emit('sound', { name: 'branch/creak', at: p.position.clone() })
    this.falls.add({
      group,
      at: p.position.clone(),
      height: p.height,
      girth: p.girth,
      toward: { x: toward.x / length, z: toward.z / length },
      push,
      land: (middle, speed) => {
        middle.y = this.land.heightAt(middle.x, middle.z)
        const heavy = clamp((p.girth * speed) / 6, 0, 1)
        this.render?.ground.paint(middle.x, middle.z, p.height * 0.3, { press: 0.9, push: [toward.x / length, toward.z / length] })
        events.emit('sound', { name: 'branch/snap', at: middle, volume: 0.5 + heavy * 0.5, pitch: 1 - heavy * 0.4 })
        events.emit('camera:shake', { strength: heavy * 0.35, at: middle })
        // Enough to break fences and carts under it, not enough to start a chain of falling trees.
        events.emit('world:impact', {
          at: middle,
          radius: Math.max(1.5, p.height * 0.18),
          power: Math.min(feel.topple - 1, 3 + heavy * 8),
          element: 'physical',
        })
      },
    })
  }

  /** What a blast, a spell, or a heavy landing does to everything growing nearby. */
  private impact(i: Impact) {
    const { x, z } = i.at
    const lift = i.at.y - this.land.heightAt(x, z)
    if (lift > i.radius + 6) return
    if (i.power >= 5)
      this.render?.ground.paint(x, z, i.radius * 1.25, {
        press: Math.min(1, i.power / 18),
        push: i.direction ? [i.direction.x, i.direction.z] : 'out',
      })
    if (i.element === 'fire') this.burn(x, z, i.radius * 1.15, Math.min(1, i.power / 24))
    if (i.power < feel.topple) return
    const reach = i.radius * 1.3 + i.power * 0.12
    for (const p of this.near(x, z, reach)) {
      const dx = p.position.x - x
      const dz = p.position.z - z
      const force = i.power * (1.15 - Math.hypot(dx, dz) / reach)
      const spare = force - feel.topple - p.girth * feel.sturdy
      if (spare < 0 || p.height < 1.5) continue
      if (this.falls.count < feel.falling)
        this.fell(
          p,
          i.direction && (i.direction.x || i.direction.z) ? i.direction : { x: dx || 0.01, z: dz },
          0.3 + (spare * 0.35) / Math.sqrt(p.height),
        )
      else this.remove(p)
    }
  }

  /** Bring back what was cut within a circle, on ground that's loaded. */
  regrow(x: number, z: number, radius: number) {
    const before = this.gone.size
    for (const set of [this.trees, this.low])
      for (const c of set.values())
        for (const s of [...c.solid, ...c.cut]) if ((s.x - x) ** 2 + (s.z - z) ** 2 < radius * radius) this.gone.delete(s.id)
    if (this.gone.size !== before) this.replant(x - radius, z - radius, x + radius, z + radius)
  }

  /** An ordinary mesh standing exactly where this plant does, for one that falls, shakes, or gets carried off. Add it with `render.add`. */
  mesh(p: StandingPlant, level = 1): THREE.Group {
    if (!p.art) throw new Error('PlantField.mesh: this game has no renderer, so its plants have no pictures. Check `plants.view` first.')
    const g = p.art.mesh(level)
    g.position.copy(p.position)
    g.quaternion.copy(tiltOf(...p.lean)).multiply(turn.setFromAxisAngle(UP, p.yaw))
    g.scale.setScalar(p.scale)
    g.traverse((o) => (o.userData.seed = p.seed))
    return g
  }

  /** Scorch everything that grows within a circle: leaves curl, then only char is left. 0..1 */
  burn(x: number, z: number, radius: number, amount: number) {
    this.burns.push({ x, z, radius, amount: clamp(amount, 0, 1) })
    if (this.burns.length > 400) this.burns.splice(0, 100)
    const scatter = this.view?.scatter
    scatter?.near(x, z, radius, (ref, i, at) => {
      const state = this.burnAt(at.x, at.z, i.seed)
      if (state > i.state) scatter.paint(ref, i.tint, state)
    })
  }

  private burnAt(x: number, z: number, seed: number): number {
    let most = 0
    for (const b of this.burns) {
      const d = Math.hypot(b.x - x, b.z - z) / b.radius
      if (d < 1) most = Math.max(most, b.amount * clamp((1 - d) * 2.2 + (seed - 0.5) * 0.3, 0, 1))
    }
    return most
  }

  /** Grow trees and keep them solid around something other than a player, wherever it goes. Returns a function that stops. */
  track(target: Vector3 | Entity): () => void {
    this.tracked.add(target)
    return () => this.tracked.delete(target)
  }

  private *points(): Generator<{ x: number; z: number }> {
    const { world } = this.game
    for (const e of world.query(Player, Transform)) yield world.need(e, Transform).position
    for (const t of this.tracked) {
      const at = t instanceof Vector3 ? t : world.get(t, Transform)?.position
      if (at) yield at
    }
  }

  /** Give trunks near the players a collider, and take it away again behind them. */
  private solidify() {
    const physics = this.game.maybe('physics')
    if (!physics) return
    const wanted = new Set<string>()
    for (const p of this.points())
      this.each(p.x, p.z, feel.solid, (c, k) => {
        const s = c.solid[k]
        wanted.add(s.id)
        if (this.solids.has(s.id)) return
        const { body } = this.kindOf(s.species, s.shape, this.biomeFor(s))
        if (!body.collider) return
        const radius = Math.max(0.08, body.collider.radius * s.scale)
        const log = body.species.form.kind === 'log'
        const length = (log ? body.radius * 1.8 : body.collider.height) * s.scale
        const spin = tiltOf(s.tiltX, s.tiltZ)
        const at = new Vector3(s.x, s.y, s.z)
        const options = { layer: Layer.static, surface: 'wood' }
        if (log) {
          // Logs lie along their own X axis.
          const lie = spin.multiply(turn.setFromAxisAngle(UP, s.yaw)).multiply(new Quaternion().setFromAxisAngle(FORWARD, Math.PI / 2))
          this.solids.set(
            s.id,
            physics.addStatic(
              { kind: 'capsule', halfHeight: Math.max(0.05, length / 2 - radius), radius },
              at.addScaledVector(UP, radius * 0.8),
              lie,
              options,
            ),
          )
        } else {
          const half = length / 2
          this.solids.set(
            s.id,
            physics.addStatic(
              { kind: 'cylinder', halfHeight: half, radius },
              at.add(new Vector3(0, half, 0).applyQuaternion(spin)),
              spin,
              options,
            ),
          )
        }
      })
    for (const [id, h] of this.solids)
      if (!wanted.has(id)) {
        h.remove()
        this.solids.delete(id)
      }
  }

  dispose() {
    for (const f of this.offs) f()
    for (const h of this.solids.values()) h.remove()
    this.solids.clear()
    this.falls.dispose()
    this.grassMap?.dispose()
    if (!this.view) return
    const { scatter, flora, grass } = this.view
    grass?.dispose()
    scatter.dispose()
    flora.impostors.dispose()
  }
}

const UP = new Vector3(0, 1, 0)
const FORWARD = new Vector3(0, 0, 1)
const turn = new Quaternion()
const CORNERS = [
  [-2, -2],
  [34, -2],
  [-2, 34],
  [34, 34],
] as const

const bodyOf = (species: string, how: { seed: number; season: PlantSeason; snow: number }) => {
  const sp = speciesOf(species)
  return plantBody(sp, how.season, buildPlant(sp, how))
}

/** Has this place moved far enough, or its reach changed, so that other squares may be wanted? */
const strayed = (e: Eye, was: Eye | undefined) =>
  !was || Math.hypot(e.x - was.x, e.z - was.z) > 3 || e.tall !== was.tall || e.low !== was.low

const distanceTo = (p: { x: number; z: number }, x: number, z: number, size: number) =>
  Math.hypot(Math.max(x - p.x, 0, p.x - x - size), Math.max(z - p.z, 0, p.z - z - size))

function touches(e: LandEdit, x: number, z: number, size: number): boolean {
  const [x0, z0, x1, z1] = editBounds(e)
  return x0 < x + size && z0 < z + size && x1 > x && z1 > z
}

/** The same lean the scatter gives an instance. */
function tiltOf(x: number, z: number): Quaternion {
  return new Quaternion().setFromUnitVectors(UP, new Vector3(x, Math.sqrt(Math.max(0, 1 - x * x - z * z)), z))
}
