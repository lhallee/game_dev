import { hypot } from '@gf/core'
import { Vector2, Vector3 } from 'three'
import { GROUND_KINDS, type LandSource } from '../source.ts'
import type { GroundSample } from '../types.ts'
import { editBounds, type LandEdit } from './edits.ts'
import { CELLS, heightOnGrid, MAP, parentHeights, VERTS } from './grid.ts'
import { landPool } from './pool.ts'
import { type LandNode, LandTree, soonest } from './quadtree.ts'
import { borderedRequest, type ShapedTile } from './shape.ts'

export interface StoreOptions {
  /** From `packPalette`. */
  palette: Float32Array
  /** Meters per side of the finest tile. A power of two. */
  minSize?: number
  /** Each level is twice as wide as the one below. */
  levels?: number
  /** Tiles to keep before forgetting the least recently used. */
  capacity?: number
}

/** Tiles at or below this level keep their source data, so edits show at once. */
const KEEP_RAW = 1
/** Share of the capacity that is left after forgetting tiles, and that tiles nobody needs yet may fill. */
const TRIMMED = 0.92
const SPARE = 0.9

/**
 * Loads land as tiles, remembers it, and answers questions about it. Knows
 * nothing about drawing, so it runs the same in tests and on a server.
 */
export class LandStore {
  readonly source: LandSource
  readonly tree: LandTree
  readonly edits: LandEdit[] = []
  /** Advances once per update. */
  frame = 1
  /** Tiles in memory. */
  loaded = 0
  /** Tiles being fetched or shaped. */
  busy = 0
  /** Told when a tile arrives, changes shape, or is about to be forgotten. */
  onReady: (n: LandNode) => void = () => {}
  onChange: (n: LandNode) => void = () => {}
  onDrop: (n: LandNode) => void = () => {}
  capacity: number

  private palette: Float32Array
  private readonly queue: LandNode[] = []
  /** Tiles in the works at once. Each needs two jobs in turn and may wait for its parent, so have plenty. */
  private readonly limit = landPool().size * 8
  private last: LandNode | null = null

  constructor(source: LandSource, o: StoreOptions) {
    this.source = source
    this.palette = o.palette
    this.tree = new LandTree(o.minSize ?? 32, o.levels ?? 11)
    this.capacity = o.capacity ?? 700
  }

  // --- questions ---

  /** Height of the ground, from the finest tile loaded there. NaN where nothing has loaded yet. */
  heightAt(x: number, z: number): number {
    const n = this.locate(x, z)
    return n ? heightIn(n, x, z) : Number.NaN
  }

  normalAt(x: number, z: number, out = new Vector3()): Vector3 {
    const n = this.locate(x, z)
    if (!n) return out.set(0, 1, 0)
    const e = Math.max(0.5, n.size / CELLS)
    const here = heightIn(n, x, z)
    return out
      .set(this.near(x - e, z, here) - this.near(x + e, z, here), 2 * e, this.near(x, z - e, here) - this.near(x, z + e, here))
      .normalize()
  }
  /** Height at a point next to one of height `here`. Next door may not have loaded. */
  private near(x: number, z: number, here: number): number {
    const n = this.locate(x, z)
    return n ? heightIn(n, x, z) : here
  }

  /** Could there be water somewhere in an area? Quick, and never wrong when it says no. */
  mayBeWet(minX: number, minZ: number, maxX: number, maxZ: number): boolean {
    const s = this.tree.minSize
    for (let z = Math.floor(minZ / s); z * s < maxZ; z++)
      for (let x = Math.floor(minX / s); x * s < maxX; x++) if (this.locate((x + 0.5) * s, (z + 0.5) * s)?.data?.water) return true
    return false
  }

  /** Water level above the ground here, or null. */
  waterAt(x: number, z: number): number | null {
    const n = this.locate(x, z)
    const w = n?.data?.water
    if (!n || !w) return null
    const level = heightOnGrid(w, VERTS, ((x - n.x) / n.size) * CELLS, ((z - n.z) / n.size) * CELLS)
    return level > heightIn(n, x, z) ? level : null
  }

  /** How fast the water moves here, in m/s along X and Z. Zero where it's still or dry. */
  flowAt(x: number, z: number, out = new Vector2()): Vector2 {
    out.set(0, 0)
    const n = this.locate(x, z)
    const w = n?.data?.waterVerts
    if (!n || !w) return out
    const i = Math.min(CELLS, Math.max(0, Math.round(((x - n.x) / n.size) * CELLS)))
    const j = Math.min(CELLS, Math.max(0, Math.round(((z - n.z) / n.size) * CELLS)))
    const k = (j * VERTS + i) * 4
    return out.set(w[k + 2], w[k + 3])
  }

  sampleAt(x: number, z: number): GroundSample {
    const n = this.locate(x, z)
    if (!n?.data) return { height: Number.NaN, water: null, kind: 'grass', treeCover: 0, slope: 0 }
    const normal = this.normalAt(x, z, scratch)
    const i = Math.min(CELLS, Math.max(0, Math.round(((x - n.x) / n.size) * CELLS)))
    const j = Math.min(CELLS, Math.max(0, Math.round(((z - n.z) / n.size) * CELLS)))
    const k = (j * VERTS + i) * 3
    return {
      height: heightIn(n, x, z),
      water: this.waterAt(x, z),
      kind: GROUND_KINDS[n.data.cover[k]],
      treeCover: n.data.cover[k + 1] / 255,
      slope: hypot(normal.x, normal.z) / Math.max(1e-4, normal.y),
    }
  }

  /** What is known about the land at a point. Something else as soon as it loads, sharpens, or changes shape. */
  tileAt(x: number, z: number): object | null {
    return this.locate(x, z)?.data ?? null
  }

  /** Meters between height samples at a point right now. */
  resolutionAt(x: number, z: number): number {
    const n = this.locate(x, z)
    return n ? n.size / CELLS : Number.POSITIVE_INFINITY
  }

  private locate(x: number, z: number): LandNode | null {
    const n = this.last
    if (n && n.level === 0 && n.data && x >= n.x && z >= n.z && x < n.x + n.size && z < n.z + n.size) return n
    this.last = this.tree.finest(x, z)
    return this.last
  }

  // --- loading ---

  /** Ask for a tile. Call every frame it's needed. With `keep` off it only gets, and keeps, room that nothing else needs. */
  want(n: LandNode, keep = true) {
    if (keep) n.touched = this.frame
    if (n.state === 'idle') this.queue.push(n)
  }

  /** Start the most urgent loads and forget tiles nobody has needed for a while. */
  update() {
    const { queue } = this
    if (queue.length > 0) {
      const now = performance.now()
      // Once there's no room, a hundred tiles wait every frame for nothing. Don't even sort those.
      const spare = this.loaded + this.busy < this.capacity * SPARE
      let count = 0
      for (const n of queue)
        if (this.busy < this.limit && n.state === 'idle' && n.retryAt <= now && (spare || n.touched === this.frame)) queue[count++] = n
      queue.length = count
      queue.sort(soonest)
      for (const n of queue) {
        if (this.busy >= this.limit) break
        if (n.state !== 'idle') continue
        if (n.touched === this.frame || this.loaded + this.busy < this.capacity * SPARE) void this.start(n)
      }
      queue.length = 0
    }
    if (this.loaded + this.busy > this.capacity) this.trim()
    this.frame++
  }

  /** Load one tile and everything above it. */
  ensure(n: LandNode): Promise<void> {
    n.touched = this.frame
    if (n.data) return Promise.resolve()
    if (n.parent) this.ensure(n.parent).catch(() => {})
    return new Promise((resolve, reject) => {
      n.waiting.push({ resolve, reject })
      if (n.state === 'idle') void this.start(n)
    })
  }

  /** Load the finest tiles around a point if need be, and keep them from being forgotten. */
  hold(x: number, z: number, radius: number): LandNode[] {
    const nodes = this.around(x, z, radius)
    for (const n of nodes) {
      for (let a: LandNode | null = n; a; a = a.parent) a.touched = this.frame
      // Failures try again later, and `ensure` has told whoever asked for this one.
      if (n.state === 'idle' && n.retryAt <= performance.now()) this.ensure(n).catch(() => {})
    }
    return nodes
  }

  /** Every tile of a level that touches a circle. */
  around(x: number, z: number, radius: number, level = 0): LandNode[] {
    const s = this.tree.minSize * 2 ** level
    const out: LandNode[] = []
    for (let iz = Math.floor((z - radius) / s); iz <= Math.floor((z + radius) / s); iz++)
      for (let ix = Math.floor((x - radius) / s); ix <= Math.floor((x + radius) / s); ix++) {
        const dx = Math.max(ix * s - x, 0, x - (ix + 1) * s)
        const dz = Math.max(iz * s - z, 0, z - (iz + 1) * s)
        if (dx * dx + dz * dz <= radius * radius) out.push(this.tree.node(level, (ix + 0.5) * s, (iz + 0.5) * s))
      }
    return out
  }

  private async start(n: LandNode) {
    n.state = 'loading'
    this.busy++
    n.abort = new AbortController()
    try {
      const r = borderedRequest(n.x, n.z, n.size)
      const tile = await this.source.tile(r.x, r.z, r.size, r.cells, n.abort.signal)
      n.raw = tile
      n.state = 'waiting'
      await this.shape(n)
    } catch (e) {
      this.fail(n, e)
    } finally {
      this.busy--
      n.abort = null
    }
  }

  /** Turn source data into a finished tile. Waits for the parent, whose shape this one blends into. */
  private async shape(n: LandNode): Promise<void> {
    const p = n.parent
    if (!n.raw || (p && !p.data)) return
    n.state = 'shaping'
    const wanted = n.version
    const above = p?.data
    const data = await landPool().shape({
      tile: n.raw,
      parent: above ? { heights: above.heights, water: above.water, qx: n.qx, qz: n.qz } : null,
      palette: this.palette,
      edits: this.editsFor(n),
    })
    // Something changed while this was in the works, so do it again.
    if (n.version !== wanted) return this.shape(n)
    const before = n.data
    n.data = data
    if (p?.data && p.data !== above) blendToward(n, p.data)
    n.minY = data.minHeight
    n.maxY = data.water ? Math.max(data.maxHeight, data.minHeight + data.maxDepth) : data.maxHeight
    nest(n)
    n.state = 'ready'
    n.failures = 0
    if (n.level > KEEP_RAW) n.raw = null
    this.last = null
    if (before) {
      this.onChange(n)
      this.reblend(n)
    } else {
      this.loaded++
      this.onReady(n)
    }
    for (const w of n.waiting.splice(0)) w.resolve()
    for (const k of n.kids ?? []) if (k.state === 'waiting') this.shape(k).catch((e) => this.fail(k, e))
  }

  /** A parent changed shape, so update what its quarters blend toward. */
  private reblend(n: LandNode) {
    for (const k of n.kids ?? []) {
      if (!k.data || !n.data) continue
      blendToward(k, n.data)
      this.onChange(k)
    }
  }

  private fail(n: LandNode, e: unknown) {
    n.raw = null
    n.state = 'idle'
    if ((e as Error)?.name === 'AbortError') return
    n.failures++
    n.retryAt = performance.now() + Math.min(30_000, 1000 * 2 ** n.failures)
    if (n.waiting.length === 0) return
    if (n.failures < 3) {
      setTimeout(() => n.state === 'idle' && void this.start(n), 300 * n.failures)
      return
    }
    const why = new Error(
      `Couldn't load the land around ${Math.round(n.x)}, ${Math.round(n.z)} after ${n.failures} tries: ${(e as Error)?.message ?? e}`,
    )
    for (const w of n.waiting.splice(0)) w.reject(why)
  }

  private trim() {
    const old: LandNode[] = []
    for (const n of this.tree.all()) if (n.data && n.touched < this.frame - 30 && n.waiting.length === 0) old.push(n)
    // Finest first, so a tile is never forgotten before its quarters.
    old.sort((a, b) => a.touched - b.touched || a.level - b.level)
    for (const n of old) {
      if (this.loaded + this.busy <= this.capacity * TRIMMED) break
      if (n.kids?.some((k) => k.data || k.state !== 'idle')) continue
      this.onDrop(n)
      n.data = n.raw = null
      n.state = 'idle'
      n.shown = 0
      this.loaded--
      n.kids = null
      if (!n.parent) for (const [key, r] of this.tree.roots) if (r === n) this.tree.roots.delete(key)
    }
    this.last = null
  }

  // --- changes ---

  /** Change the land. Loaded tiles update within a frame or two. */
  edit(e: LandEdit) {
    this.edits.push(e)
    this.reshape(e)
  }

  /** Put back a saved list of changes. */
  setEdits(list: LandEdit[]) {
    const old = this.edits.splice(0)
    this.edits.push(...list)
    for (const e of [...old, ...list]) this.reshape(e)
  }

  /** New colors for everything loaded, nearest detail first. */
  setPalette(palette: Float32Array) {
    this.palette = palette
    const all = [...this.tree.all()].filter((n) => n.data).sort((a, b) => b.touched - a.touched || a.level - b.level)
    for (const n of all) this.redo(n)
  }

  private reshape(e: LandEdit) {
    const [minX, minZ, maxX, maxZ] = editBounds(e)
    for (const n of this.tree.all()) {
      const m = n.size / MAP
      if (n.x - m > maxX || n.z - m > maxZ || n.x + n.size + m < minX || n.z + n.size + m < minZ) continue
      if (n.state !== 'idle' && matters(e, n.size / MAP)) this.redo(n)
    }
  }

  private redo(n: LandNode) {
    n.version++
    if (n.state !== 'ready') return
    if (n.raw) this.shape(n).catch((e) => this.fail(n, e))
    else {
      const r = borderedRequest(n.x, n.z, n.size)
      this.source.tile(r.x, r.z, r.size, r.cells).then(
        (t) => {
          if (!n.data) return
          n.raw = t
          return this.shape(n)
        },
        () => {},
      )
    }
  }

  private editsFor(n: LandNode): LandEdit[] {
    const m = n.size / MAP
    return this.edits.filter((e) => {
      const [minX, minZ, maxX, maxZ] = editBounds(e)
      return minX < n.x + n.size + m && maxX > n.x - m && minZ < n.z + n.size + m && maxZ > n.z - m && matters(e, m)
    })
  }

  dispose() {
    for (const n of this.tree.all()) n.abort?.abort()
    this.tree.roots.clear()
    this.source.dispose?.()
  }
}

/** Coarse tiles can't show small changes, and trying makes spikes. */
const matters = (e: LandEdit, step: number) => (e.kind === 'road' ? e.width : e.radius) > step * 1.2

const scratch = new Vector3()

/** Now that a tile's height range is known, make those above it contain it, and those below it guess from it. */
function nest(n: LandNode) {
  for (const k of n.kids ?? []) {
    if (!k.data) continue
    n.minY = Math.min(n.minY, k.minY)
    n.maxY = Math.max(n.maxY, k.maxY)
  }
  for (let a = n.parent; a; a = a.parent) {
    a.minY = Math.min(a.minY, n.minY)
    a.maxY = Math.max(a.maxY, n.maxY)
  }
  guess(n)
}

function guess(n: LandNode) {
  for (const k of n.kids ?? []) {
    if (k.data) continue
    k.minY = n.minY
    k.maxY = n.maxY
    guess(k)
  }
}

function blendToward(n: LandNode, parent: ShapedTile) {
  const up = parentHeights(parent.heights, n.qx, n.qz)
  const { verts } = n.data as ShapedTile
  for (let v = 0; v < up.length; v++) verts[v * 2 + 1] = up[v]
}

const heightIn = (n: LandNode, x: number, z: number) =>
  heightOnGrid((n.data as ShapedTile).heights, VERTS, ((x - n.x) / n.size) * CELLS, ((z - n.z) / n.size) * CELLS)
