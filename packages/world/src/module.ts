import { type Entity, type Game, type GameModule, hypot, lerp, Order, Player, Transform } from '@gf/core'
import { Vector3 } from 'three'
import { GROUND_KINDS, type LandFeature, type LandSource } from './source.ts'
import { LandColliders } from './terrain/colliders.ts'
import type { LandEdit } from './terrain/edits.ts'
import { type GroundPalette, packPalette, palettes, type Season } from './terrain/palette.ts'
import { LandStore } from './terrain/store.ts'
import type { LandView, LandViewOptions } from './terrain/view.ts'
import type { GroundKind, GroundSample, Land } from './types.ts'
import { float } from './water/floats.ts'
import { IceSheets } from './water/ice.ts'
import { SOLID_ICE, Water } from './water/water.ts'

export interface LandOptions extends LandViewOptions {
  source: LandSource
  /** Colors of the ground. A season, or your own palette. */
  palette?: Season | GroundPalette
  /** Meters per side of the finest tile. A power of two. Smaller is sharper underfoot. */
  tileSize?: number
  /** Meters of solid ground kept around each player. */
  solid?: number
}

export interface DeformOptions {
  /** Height of the piled-up ring around a crater, as a share of its depth. */
  rim?: number
}

/** The land, plus the ways a game can change it. */
export interface LandService extends Land {
  readonly source: LandSource
  readonly store: LandStore
  /** Waves, currents, ice, and splashes. */
  readonly water: Water
  /** Null when running without a screen. */
  readonly view: LandView | null
  /** How much of what `settled()` waits for is there, 0..1. For loading screens. */
  readonly progress: number
  /**
   * Resolves when there is a complete view: full detail within 60 m of the
   * camera, no holes in any direction, and nothing in the picture more than one
   * level coarser than it should be. The rest fades in by itself while playing.
   * For a still picture, ask for `everything`. Place the camera first.
   */
  settled(o?: { everything?: boolean }): Promise<void>
  /**
   * Keep the ground solid around something other than the player, such as a
   * boulder that rolls away. Characters don't need it: where the ground isn't
   * solid they walk on its shape, and loose things that lie on it stay put.
   * Returns a function that stops.
   */
  track(target: Vector3 | Entity, radius?: number): () => void
  /** Dig a crater, or raise a mound with a negative depth. Seen and felt within a frame or two. */
  deform(x: number, z: number, radius: number, depth: number, o?: DeformOptions): void
  /** Level the ground for a building or a yard. Without a height, uses the average of what's there. */
  flatten(x: number, z: number, radius: number, o?: { height?: number; ease?: number; ground?: GroundKind }): Promise<number>
  /** Lay a road: evens out bumps along it and paints the ground. */
  road(points: { x: number; z: number }[], width: number, o?: { ground?: GroundKind; smooth?: number }): Promise<void>
  /** Places and lines from the source that touch a rectangle. */
  features(minX: number, minZ: number, maxX: number, maxZ: number): Promise<LandFeature[]>
  setPalette(p: Season | GroundPalette): void
}

const resolvePalette = (p: Season | GroundPalette = 'summer') => packPalette(typeof p === 'string' ? palettes[p] : p)

/**
 * The ground: loads it around the camera, draws it to the horizon, makes it
 * solid, and answers questions about it. Works without a renderer or physics,
 * in which case it leaves those parts out.
 */
export function landModule(o: LandOptions): GameModule {
  let dispose = () => {}
  return {
    name: 'land',
    async init(game) {
      const { minSize, levels } = sizes(o.tileSize ?? 32)
      const store = new LandStore(o.source, { palette: resolvePalette(o.palette), minSize, levels })
      const render = game.maybe('render')
      const physics = game.maybe('physics')
      const water = new Water(store)
      const view = render ? await (await import('./terrain/view.ts')).LandView.create(game, store, water, o) : null
      const colliders = physics ? new LandColliders(store, physics) : null
      const ice = physics ? new IceSheets(water, physics) : null
      const land = new LandImpl(game, store, water, view, colliders, ice, o.solid ?? 44)
      game.provide('land', land)
      const off = [
        // Before characters move, so there is always ground to stand on.
        game.system('fixed', Order.fixed.intent - 10, 'land', (dt) => {
          water.waves.advance(dt, render?.environment.wind ?? BREEZE)
          land.solidify()
          ice?.update(dt, land.points())
        }),
        // After everything else has pushed on the bodies, and before they move.
        physics
          ? game.system('fixed', Order.fixed.physics - 1, 'water:float', (dt) => float(game, water, -physics.world.gravity.y, dt))
          : () => {},
        game.system('update', Order.update.world, 'land', () => store.update()),
        view ? game.system('render', Order.render.prepare, 'land', (dt) => view.update(dt)) : () => {},
      ]
      game.saves.register({
        key: 'land',
        version: 1,
        save: () => store.edits.map(packEdit),
        load: (d: LandEdit[]) => store.setEdits(d.map(unpackEdit)),
        reset: () => store.setEdits([]),
      })
      dispose = () => {
        for (const f of off) f()
        view?.dispose()
        colliders?.dispose()
        ice?.dispose()
        store.dispose()
      }
    },
    dispose: () => dispose(),
  }
}

/** Wind for games without weather. */
const BREEZE = { direction: { x: 0.8, y: 0.6 }, speed: 4 }

/** Enough levels that the coarsest tiles are about 32 km wide. */
function sizes(minSize: number) {
  if (!Number.isInteger(Math.log2(minSize)) || minSize < 8 || minSize > 256)
    throw new Error(`landModule: tileSize is ${minSize}. Use a power of two from 8 to 256.`)
  return { minSize, levels: Math.log2(32768 / minSize) + 1 }
}

interface Point {
  x: number
  z: number
  radius: number
}

interface Tracked {
  target: Vector3 | Entity
  radius: number
  /** Seconds left, for temporary ones. */
  until: number
}

class LandImpl implements LandService {
  readonly store: LandStore
  readonly water: Water
  readonly view: LandView | null
  private readonly game: Game
  private readonly colliders: LandColliders | null
  private readonly ice: IceSheets | null
  private readonly solid: number
  private readonly tracked = new Set<Tracked>()

  constructor(
    game: Game,
    store: LandStore,
    water: Water,
    view: LandView | null,
    colliders: LandColliders | null,
    ice: IceSheets | null,
    solid: number,
  ) {
    this.game = game
    this.store = store
    this.water = water
    this.view = view
    this.colliders = colliders
    this.ice = ice
    this.solid = solid
  }

  get source() {
    return this.store.source
  }
  get frame() {
    return this.store.source.frame
  }
  /** Frozen water counts as ground, because that is what you stand on. */
  heightAt(x: number, z: number): number {
    return this.frozenAt(x, z) ?? this.store.heightAt(x, z)
  }
  normalAt(x: number, z: number, out?: Vector3): Vector3 {
    return this.store.normalAt(x, z, out)
  }
  waterAt(x: number, z: number): number | null {
    return this.frozenAt(x, z) === null ? this.store.waterAt(x, z) : null
  }
  sampleAt(x: number, z: number): GroundSample {
    const s = this.store.sampleAt(x, z)
    const ice = this.frozenAt(x, z)
    return ice === null ? s : { height: ice, water: null, kind: 'ice', treeCover: 0, slope: 0 }
  }
  /** Height of ice thick enough to walk on, or null. */
  private frozenAt(x: number, z: number): number | null {
    return this.water.mayFreeze(x, z) && this.water.iceAt(x, z) >= SOLID_ICE ? this.store.waterAt(x, z) : null
  }
  get progress() {
    return this.view?.progress ?? 1
  }

  async load(x: number, z: number, radius: number): Promise<void> {
    const nodes = this.store.around(x, z, radius)
    await Promise.all(nodes.map((n) => this.store.ensure(n)))
    if (!this.colliders) return
    // Hold it until whoever asked has had time to arrive.
    this.tracked.add({ target: new Vector3(x, 0, z), radius, until: this.game.time.elapsed + 8 })
    this.solidify(Number.POSITIVE_INFINITY)
    this.ice?.update(0, [{ x, z }], Math.min(radius, 40), true)
  }

  settled(o: { everything?: boolean } = {}): Promise<void> {
    return this.view?.settled(o.everything) ?? Promise.resolve()
  }

  track(target: Vector3 | Entity, radius = this.solid): () => void {
    const t: Tracked = { target, radius, until: Number.POSITIVE_INFINITY }
    this.tracked.add(t)
    return () => this.tracked.delete(t)
  }

  /** @internal */
  solidify(budget?: number) {
    if (this.colliders) this.colliders.update(this.points(), budget)
    // Without physics there is nothing to stand on, but questions about the land around players still need answers.
    else for (const p of this.points()) this.store.hold(p.x, p.z, p.radius)
  }

  /** @internal Where ground has to be. The list is used again, so don't keep it. */
  points(): readonly Point[] {
    const { world, time } = this.game
    const { places } = this
    let n = 0
    const add = (at: Vector3, radius: number) => {
      const p = (places[n++] ??= { x: 0, z: 0, radius: 0 })
      p.x = at.x
      p.z = at.z
      p.radius = radius
    }
    world.each([Player, Transform], (_e, _p, t) => add(t.position, this.solid))
    for (const t of this.tracked) {
      const at = t.target instanceof Vector3 ? t.target : world.get(t.target, Transform)?.position
      if (at && t.until >= time.elapsed) add(at, t.radius)
      else this.tracked.delete(t)
    }
    places.length = n
    return places
  }
  private readonly places: Point[] = []

  deform(x: number, z: number, radius: number, depth: number, o: DeformOptions = {}) {
    this.store.edit({ kind: 'crater', x, z, radius, depth, rim: o.rim ?? (depth > 0 ? 0.22 : 0) })
  }

  async flatten(x: number, z: number, radius: number, o: { height?: number; ease?: number; ground?: GroundKind } = {}): Promise<number> {
    let { height } = o
    if (height === undefined) {
      const level = Math.max(0, Math.min(4, Math.floor(Math.log2(Math.max(1, radius / 16)))))
      await Promise.all(this.store.around(x, z, radius, level).map((n) => this.store.ensure(n)))
      let sum = 0
      for (let i = 0; i < 24; i++) {
        const r = radius * Math.sqrt((i + 0.5) / 24)
        sum += this.heightAt(x + Math.cos(i * 2.4) * r, z + Math.sin(i * 2.4) * r)
      }
      height = sum / 24
    }
    const ground = o.ground && GROUND_KINDS.indexOf(o.ground)
    this.store.edit({ kind: 'pad', x, z, radius, height, ease: o.ease ?? Math.max(4, radius * 0.6), ground })
    return height
  }

  async road(points: { x: number; z: number }[], width: number, o: { ground?: GroundKind; smooth?: number } = {}): Promise<void> {
    if (points.length < 2) throw new Error('A road needs at least two points.')
    // Even spacing, so smoothing the height profile is just a moving average.
    const step = 8
    const line: number[] = []
    for (let k = 0; k < points.length - 1; k++) {
      const [a, b] = [points[k], points[k + 1]]
      const n = Math.max(1, Math.round(hypot(b.x - a.x, b.z - a.z) / step))
      for (let i = k === 0 ? 0 : 1; i <= n; i++) line.push(lerp(a.x, b.x, i / n), lerp(a.z, b.z, i / n))
    }
    const count = line.length / 2
    const nodes = new Set(Array.from({ length: count }, (_, i) => this.store.tree.node(2, line[i * 2], line[i * 2 + 1])))
    await Promise.all([...nodes].map((n) => this.store.ensure(n)))
    const raw = Array.from({ length: count }, (_, i) => this.heightAt(line[i * 2], line[i * 2 + 1]))
    const reach = Math.max(1, Math.round((o.smooth ?? 40) / step))
    const heights = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      let sum = 0
      let total = 0
      for (let d = -reach; d <= reach; d++) {
        const j = i + d
        if (j < 0 || j >= count) continue
        const w = 1 - Math.abs(d) / (reach + 1)
        sum += raw[j] * w
        total += w
      }
      heights[i] = sum / total
    }
    this.store.edit({ kind: 'road', points: Float64Array.from(line), heights, width, ground: GROUND_KINDS.indexOf(o.ground ?? 'road') })
  }

  features(minX: number, minZ: number, maxX: number, maxZ: number): Promise<LandFeature[]> {
    return this.store.source.features(minX, minZ, maxX, maxZ)
  }

  setPalette(p: Season | GroundPalette) {
    this.store.setPalette(resolvePalette(p))
    this.view?.setPalette(p)
  }
}

/** Typed arrays don't survive JSON. */
const packEdit = (e: LandEdit) => (e.kind === 'road' ? { ...e, points: [...e.points], heights: [...e.heights] } : e)
const unpackEdit = (e: any): LandEdit =>
  e.kind === 'road' ? { ...e, points: Float64Array.from(e.points), heights: Float32Array.from(e.heights) } : e
