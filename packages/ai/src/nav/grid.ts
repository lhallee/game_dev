import type { Entity, Game } from '@gf/core'
import { hypot } from '@gf/core'
import { Layer, type PhysicsService, type QueryFilter } from '@gf/physics'
import type { Land } from '@gf/world'
import { Vector3 } from 'three'

/** Edge of one cell in meters: small enough that a one-meter doorway always contains a free cell. */
export const CELL = 0.4
/** Cells per side of a tile. */
export const TILE = 32
/** Floors that can lie above one another in the same spot: ground, bridge, upper story. */
export const LEVELS = 3
export const TILE_SIZE = CELL * TILE

/** What a body needs to be able to get around. */
export interface Ability {
  radius: number
  /** Tallest step taken in stride, and steepest slope in degrees. */
  step: number
  slope: number
  /** How high it can jump up, how wide a gap it can clear, and how far it will drop on purpose. */
  jump: number
  leap: number
  drop: number
  swim: boolean
  fly: boolean
  /** Can open doors. */
  doors: boolean
}

export const ability = (o: Partial<Ability> = {}): Ability => ({
  radius: 0.35,
  step: 0.45,
  slope: 46,
  jump: 0,
  leap: 0,
  drop: 1.2,
  swim: false,
  fly: false,
  doors: true,
  ...o,
})

/** Body sizes the grid is measured for. A cell stores the largest that fits. */
const SIZES = [
  { radius: 0.3, height: 1.7 },
  { radius: 0.7, height: 2.4 },
  { radius: 1.4, height: 3.6 },
  { radius: 2.8, height: 7 },
]
/** Which size class a body belongs to, 1..4. */
export function sizeClass(radius: number): number {
  for (let i = 0; i < SIZES.length; i++) if (radius <= SIZES[i].radius * 1.35) return i + 1
  return SIZES.length
}

/** How deep a person can wade, in meters. Deeper water needs swimming. */
const WADE = 0.75
/** Obstacles lower than this are stepped over. */
const STEP = 0.4
const SOLID = Layer.terrain | Layer.static
/** Ticks without a change before a tile is measured again, and the most it waits when changes don't stop. */
const REST = 15
const MOST = 120

/** Flags for one floor of one cell. */
export const Cell = { walk: 1, water: 2 } as const

export class NavTile {
  readonly tx: number
  readonly tz: number
  /** Floor height per cell and level, lowest first. NaN where there's none. */
  readonly heights = new Float64Array(TILE * TILE * LEVELS).fill(Number.NaN)
  readonly flags = new Uint8Array(TILE * TILE * LEVELS)
  /** Largest body that fits, 0..4. */
  readonly room = new Uint8Array(TILE * TILE * LEVELS)
  ready = false
  /** Next cell to measure while building. */
  next = 0
  /** Ticks left until it's worth measuring again. */
  rest = 0
  most = 0
  /** Something changed while it was being measured. */
  again = false
  /** Height the tile was built around, for places with no land underneath. */
  around: number
  /** Something stands here besides the land itself, so physics has to be asked. */
  built = true
  constructor(tx: number, tz: number, around: number) {
    this.tx = tx
    this.tz = tz
    this.around = around
  }
}

/**
 * Where characters can stand. The world is measured a tile at a time, only
 * where somebody needs it, and measured again when something breaks or freezes.
 */
export class NavGrid {
  /** Bumped whenever a finished tile changes, so paths know to check themselves. */
  version = 0
  private readonly tiles = new Map<number, NavTile>()
  private readonly queue: NavTile[] = []
  private readonly game: Game
  private physics: PhysicsService | undefined
  private land: Land | undefined
  private readonly from = new Vector3()
  private readonly to = new Vector3()
  private readonly down = new Vector3(0, -1, 0)

  constructor(game: Game) {
    this.game = game
  }

  /** @internal Measure queued tiles, a set number of cells at a time so every machine does the same work. */
  _update(cells: number) {
    this.connect()
    const { queue } = this
    const all = cells === Number.POSITIVE_INFINITY
    for (const t of queue) {
      t.rest--
      t.most--
    }
    for (let i = 0; i < queue.length && cells > 0; ) {
      const t = queue[i]
      if (t.rest > 0 && t.most > 0 && !all) {
        i++
        continue
      }
      const built = t.next === 0 ? (t.built = !this.land || this.built(t)) : t.built
      // Probing walls costs far more than reading the land, so it uses up the budget faster.
      const price = built ? 4 : 1
      cells -= this.measure(t, Math.max(1, Math.floor(cells / price))) * price
      if (t.next < TILE * TILE) continue
      queue.splice(i, 1)
      if (!t.again) continue
      t.again = false
      this.remeasure(t)
    }
  }

  get pending() {
    return this.queue.length
  }

  /** Measure everything around a point right now. Use while loading. */
  prepare(at: Vector3, radius: number) {
    this.connect()
    this.request(at.x - radius, at.z - radius, at.x + radius, at.z + radius, at.y)
    this._update(Number.POSITIVE_INFINITY)
  }

  /** Ask for the tiles touching a rectangle. Returns true once all of them are usable. */
  request(minX: number, minZ: number, maxX: number, maxZ: number, y: number): boolean {
    let all = true
    for (let tz = Math.floor(minZ / TILE_SIZE); tz <= Math.floor(maxZ / TILE_SIZE); tz++)
      for (let tx = Math.floor(minX / TILE_SIZE); tx <= Math.floor(maxX / TILE_SIZE); tx++) {
        let t = this.tiles.get(key(tx, tz))
        if (!t) {
          t = new NavTile(tx, tz, y)
          this.tiles.set(key(tx, tz), t)
          this.last = null
          this.queue.push(t)
        }
        if (!t.ready) all = false
      }
    return all
  }

  /** Something changed here: a wall fell, water froze, a crater opened. */
  invalidate(at: Vector3, radius: number) {
    const lo = (v: number) => Math.floor((v - radius) / TILE_SIZE)
    const hi = (v: number) => Math.floor((v + radius) / TILE_SIZE)
    for (let tz = lo(at.z); tz <= hi(at.z); tz++)
      for (let tx = lo(at.x); tx <= hi(at.x); tx++) {
        const t = this.tiles.get(key(tx, tz))
        if (!t) continue
        const waiting = this.queue.includes(t)
        // Somebody needs it, or it has waited long enough. Let it finish, and look again after that.
        if (waiting && t.most <= 0) t.again = true
        else this.remeasure(t, waiting)
      }
  }

  /**
   * The old measurements stay in use until the new ones replace them. A house
   * takes a second or two to come down, and measuring it in the middle of that
   * would be for nothing, so this waits until nothing has changed for a moment.
   */
  private remeasure(t: NavTile, waiting = false) {
    t.next = 0
    t.rest = REST
    if (waiting) return
    t.most = MOST
    this.queue.push(t)
  }

  /** Forget tiles far from everyone, so memory stays flat on a long journey. */
  forget(keep: (x: number, z: number) => boolean) {
    for (const [k, t] of this.tiles) {
      if (keep((t.tx + 0.5) * TILE_SIZE, (t.tz + 0.5) * TILE_SIZE)) continue
      this.tiles.delete(k)
      this.last = null
      const i = this.queue.indexOf(t)
      if (i >= 0) this.queue.splice(i, 1)
    }
  }
  get size() {
    return this.tiles.size
  }

  /** The measured tile at a position, or null while it's unknown. */
  tileAt(x: number, z: number): NavTile | null {
    const tx = Math.floor(x / TILE_SIZE)
    const tz = Math.floor(z / TILE_SIZE)
    // A search asks about neighbors all the time, and nearly all of them are on the same tile.
    let t = this.last
    if (!t || t.tx !== tx || t.tz !== tz) t = this.last = this.tiles.get(key(tx, tz)) ?? null
    return t?.ready ? t : null
  }
  private last: NavTile | null = null

  /**
   * Find the floor at a spot whose height is between `y - down` and `y + up`,
   * nearest to `y`. Returns an index for `tile` data, or -1.
   */
  find(tile: NavTile, x: number, z: number, y: number, up: number, down: number): number {
    const i = Math.floor(x / CELL) - tile.tx * TILE
    const j = Math.floor(z / CELL) - tile.tz * TILE
    const at = (j * TILE + i) * LEVELS
    let best = -1
    let gap = Number.POSITIVE_INFINITY
    for (let l = 0; l < LEVELS; l++) {
      const d = tile.heights[at + l] - y
      if (!(d <= up && d >= -down)) continue
      if (Math.abs(d) < gap) {
        gap = Math.abs(d)
        best = at + l
      }
    }
    return best
  }

  /** Can this body stand here? Unknown ground counts as `unknown`. */
  stands(x: number, z: number, y: number, a: Ability, up = a.step, down = a.step, unknown = true): boolean {
    const t = this.tileAt(x, z)
    if (!t) return unknown
    const i = this.find(t, x, z, y, up, down)
    return i >= 0 && this.allows(t, i, a)
  }
  allows(t: NavTile, i: number, a: Ability): boolean {
    const f = t.flags[i]
    if (f & Cell.water) return a.swim
    return (f & Cell.walk) !== 0 && t.room[i] >= sizeClass(a.radius)
  }

  /** Height of the floor nearest to `y`, or null if none is known nearby. */
  floor(x: number, z: number, y: number, up = 1.5, down = 3): number | null {
    const t = this.tileAt(x, z)
    if (!t) return null
    const i = this.find(t, x, z, y, up, down)
    return i < 0 ? null : t.heights[i]
  }

  /** The closest place to `at` where this body can stand, or null. */
  nearest(at: Vector3, a: Ability, radius = 6, out = new Vector3()): Vector3 | null {
    const steps = Math.ceil(radius / CELL)
    let best = Number.POSITIVE_INFINITY
    for (let r = 0; r <= steps; r++) {
      // Rings grow outward, so stop once no closer cell is possible.
      if ((r - 1) * CELL > best) break
      for (let j = -r; j <= r; j++)
        for (let i = -r; i <= r; i++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue
          const x = at.x + i * CELL
          const z = at.z + j * CELL
          const t = this.tileAt(x, z)
          if (!t) continue
          const k = this.find(t, x, z, at.y, 2.5, 4)
          if (k < 0 || !this.allows(t, k, a)) continue
          const d = hypot(x - at.x, z - at.z) + Math.abs(t.heights[k] - at.y) * 0.5
          if (d < best) {
            best = d
            out.set(x, t.heights[k], z)
          }
        }
    }
    return best < Number.POSITIVE_INFINITY ? out : null
  }

  /** Is there open air between two spots, at the height of someone jumping across? */
  open(ax: number, ay: number, az: number, bx: number, by: number, bz: number, up: number): boolean {
    const p = this.physics
    if (!p) return true
    for (const h of [0.6, 0.9 + up]) if (!p.clear(this.from.set(ax, ay + h, az), this.to.set(bx, by + h, bz), this.walls())) return false
    return true
  }

  private connect() {
    this.physics ??= this.game.maybe('physics')
    this.land ??= this.game.maybe('land')
  }

  /** Measure up to `budget` cells of a tile. Returns how many it did. */
  private measure(t: NavTile, budget: number): number {
    const start = t.next
    const end = Math.min(TILE * TILE, start + budget)
    for (let c = start; c < end; c++) {
      const x = (t.tx * TILE + (c % TILE) + 0.5) * CELL
      const z = (t.tz * TILE + Math.floor(c / TILE) + 0.5) * CELL
      if (t.built) this.fromPhysics(t, c, x, z)
      else this.fromLand(t, c, x, z)
    }
    t.next = end
    if (end === TILE * TILE) {
      t.ready = true
      this.version++
    }
    return end - start
  }

  private built(t: NavTile): boolean {
    const p = this.physics
    const land = this.land
    if (!p || !land) return false
    const x = (t.tx + 0.5) * TILE_SIZE
    const z = (t.tz + 0.5) * TILE_SIZE
    // Water may have frozen over, and only physics knows about ice.
    if (land.waterAt(x, z) !== null) return true
    let found = false
    p.overlapBox(this.from.set(x, land.heightAt(x, z), z), [TILE_SIZE / 2 + 0.6, 30, TILE_SIZE / 2 + 0.6], null, {
      layers: Layer.static,
      still: true,
      accept: (e) => {
        if (this.solid(e)) found = true
        return false
      },
    })
    return found
  }

  /** Colliders to ignore: doors, which open when someone gets there. */
  readonly passable = new Set<Entity>()
  private readonly solid = (e: Entity | null) => e === null || !this.passable.has(e)
  /** Only things that stay put belong in the grid. Bodies that move are avoided as they come. */
  private readonly filter: QueryFilter = { layers: SOLID, still: true }
  private walls(): QueryFilter {
    this.filter.accept = this.passable.size > 0 ? this.solid : undefined
    return this.filter
  }

  private fromLand(t: NavTile, c: number, x: number, z: number) {
    const land = this.land as Land
    const k = c * LEVELS
    const h = land.heightAt(x, z)
    const e = CELL
    const slope = hypot(land.heightAt(x + e, z) - land.heightAt(x - e, z), land.heightAt(x, z + e) - land.heightAt(x, z - e)) / (2 * e)
    const water = land.waterAt(x, z)
    const deep = water !== null && water - h > WADE
    t.heights.fill(Number.NaN, k, k + LEVELS)
    t.flags.fill(0, k, k + LEVELS)
    t.room.fill(0, k, k + LEVELS)
    t.heights[k] = deep ? (water as number) : h
    t.flags[k] = deep ? Cell.water : slope < 1.25 ? Cell.walk : 0
    t.room[k] = SIZES.length
  }

  private fromPhysics(t: NavTile, c: number, x: number, z: number) {
    const p = this.physics
    const k = c * LEVELS
    t.heights.fill(Number.NaN, k, k + LEVELS)
    t.flags.fill(0, k, k + LEVELS)
    t.room.fill(0, k, k + LEVELS)
    if (!p) {
      // With nothing to collide with, the world is an endless floor.
      t.heights[k] = t.around
      t.flags[k] = Cell.walk
      t.room[k] = SIZES.length
      return
    }
    const ground = this.land?.heightAt(x, z)
    const base = ground ?? t.around
    const top = base + 30
    const bottom = base - 30
    const water = this.land?.waterAt(x, z) ?? null
    let level = 0
    let y = top
    let dig = 0.45
    // Walk down through everything solid, noting each surface that can be stood on.
    for (let tries = 0; tries < 24 && level < LEVELS && y > bottom; tries++) {
      const h = p.raycast(this.from.set(x, y, z), this.down, y - bottom, this.walls())
      if (!h) break
      if (h.distance < 1e-3) {
        // Inside something. Step down until out of it, in longer strides the thicker it is.
        y -= dig
        dig *= 1.6
        continue
      }
      dig = 0.45
      const floor = h.point.y
      if (h.normal.y > 0.55) {
        const deep = water !== null && water - floor > WADE
        const i = k + level
        if (deep) {
          t.heights[i] = water as number
          t.flags[i] = Cell.water
          t.room[i] = SIZES.length
          level++
        } else {
          const room = this.roomAt(p, x, floor, z, h.normal.y)
          if (room > 0) {
            t.heights[i] = floor
            t.flags[i] = Cell.walk
            t.room[i] = room
            level++
          }
        }
      }
      y = floor - 0.45
    }
  }

  private roomAt(p: PhysicsService, x: number, floor: number, z: number, up: number): number {
    // Most ground is open. If a giant fits, everyone does.
    if (this.fits(p, SIZES.length - 1, x, floor, z, up)) return SIZES.length
    let n = 0
    while (n < SIZES.length - 1 && this.fits(p, n, x, floor, z, up)) n++
    return n
  }
  private fits(p: PhysicsService, size: number, x: number, floor: number, z: number, up: number): boolean {
    const s = SIZES[size]
    const low = floor + STEP + s.radius / up
    const high = Math.max(low, floor + s.height - s.radius)
    return p.capsuleFits(this.from.set(x, (low + high) / 2, z), (high - low) / 2, s.radius, this.walls())
  }
}

const key = (tx: number, tz: number) => (tx + 4194304) * 8388608 + (tz + 4194304)
