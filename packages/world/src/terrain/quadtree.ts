import type { LandTile } from '../source.ts'
import type { ShapedTile } from './shape.ts'

/** One square of land at one level of detail. Level 0 is the finest. */
export class LandNode {
  readonly level: number
  /** Position in the grid of tiles at this level. */
  readonly ix: number
  readonly iz: number
  /** World coordinates of the -X, -Z corner. */
  readonly x: number
  readonly z: number
  readonly size: number
  readonly parent: LandNode | null
  kids: LandNode[] | null = null

  /** Null until loaded. */
  data: ShapedTile | null = null
  /** Kept for fine tiles, so craters can reshape them at once. */
  raw: LandTile | null = null
  state: 'idle' | 'loading' | 'waiting' | 'shaping' | 'ready' = 'idle'
  /** Guesses from the parent until the tile loads. */
  minY: number
  maxY: number
  /** Frame in which something last needed this. */
  touched = 0
  /** Smaller loads sooner. */
  priority = 0
  /** Meters from the camera, and whether it's in the picture or a reflection. As of the last `select`. */
  away = 0
  seen = false
  /** Goes up when the shape changes after loading. */
  version = 0
  failures = 0
  retryAt = 0
  abort: AbortController | null = null
  /** Whoever is waiting for this to load. */
  waiting: { resolve(): void; reject(e: unknown): void }[] = []

  /** Where the renderer keeps it. -1 is nowhere. */
  slot = -1
  waterSlot = -1
  /** Seconds since it was first drawn. */
  shown = 0
  /** Is it in the picture itself, not just in a reflection? */
  front = false

  constructor(level: number, ix: number, iz: number, size: number, parent: LandNode | null) {
    this.level = level
    this.ix = ix
    this.iz = iz
    this.size = size
    this.x = ix * size
    this.z = iz * size
    this.parent = parent
    this.minY = parent?.minY ?? -600
    this.maxY = parent?.maxY ?? 3000
  }

  /** Which quarter of its parent this fills: 0 or 1 along each axis. */
  get qx() {
    return this.ix & 1
  }
  get qz() {
    return this.iz & 1
  }

  /** Meters from a point to the nearest part of the tile. */
  distance(x: number, y: number, z: number): number {
    const dx = Math.max(this.x - x, 0, x - this.x - this.size)
    const dy = Math.max(this.minY - y, 0, y - this.maxY)
    const dz = Math.max(this.z - z, 0, z - this.z - this.size)
    return Math.sqrt(dx * dx + dy * dy + dz * dz)
  }
}

/**
 * How soon a view needs a tile:
 *   NOW    for a complete picture, with full detail close by and nothing more than one level short
 *   SOON   to sharpen what's in the picture
 *   LATER  in case the camera turns
 */
export const NOW = 0
export const SOON = 1
export const LATER = 2
export type Need = typeof NOW | typeof SOON | typeof LATER

/** Ground this near is needed at full detail in every direction. In meters. */
const CLOSE = 60

export interface TreeView {
  x: number
  y: number
  z: number
  /**
   * How far each level reaches, as a multiple of its tile size. Higher is
   * sharper and slower. Keep it above 3, or tiles two levels apart can touch.
   */
  detail: number
  /** Meters to draw. */
  far: number
  /** Is this tile in the picture? Without this, everything is. */
  sees?(n: LandNode): boolean
  /** Can this tile be drawn right now? */
  ready(n: LandNode): boolean
  /** Called for every tile of the finished picture, and those above them, with `priority` set. */
  want(n: LandNode, need: Need): void
}

/** Squares inside squares, covering the whole plane. */
export class LandTree {
  readonly minSize: number
  readonly levels: number
  readonly rootSize: number
  readonly roots = new Map<number, LandNode>()
  /** How many tiles the running `select` has chosen. */
  private chosen = 0

  constructor(minSize: number, levels: number) {
    this.minSize = minSize
    this.levels = levels
    this.rootSize = minSize * 2 ** (levels - 1)
  }

  root(ix: number, iz: number): LandNode {
    const key = (ix + 2 ** 20) * 2 ** 21 + iz + 2 ** 20
    let n = this.roots.get(key)
    if (!n) this.roots.set(key, (n = new LandNode(this.levels - 1, ix, iz, this.rootSize, null)))
    return n
  }

  /** The four quarters of a tile: -Z then +Z, each -X then +X. */
  split(n: LandNode): LandNode[] {
    if (!n.kids) {
      const s = n.size / 2
      const [x, z] = [n.ix * 2, n.iz * 2]
      n.kids = [
        new LandNode(n.level - 1, x, z, s, n),
        new LandNode(n.level - 1, x + 1, z, s, n),
        new LandNode(n.level - 1, x, z + 1, s, n),
        new LandNode(n.level - 1, x + 1, z + 1, s, n),
      ]
    }
    return n.kids
  }

  /** The tile at a level that contains a point, created if needed. */
  node(level: number, x: number, z: number): LandNode {
    let n = this.root(Math.floor(x / this.rootSize), Math.floor(z / this.rootSize))
    while (n.level > level) n = this.split(n)[quarter(n, x, z)]
    return n
  }

  /** The finest loaded tile at a point. */
  finest(x: number, z: number): LandNode | null {
    const key = (Math.floor(x / this.rootSize) + 2 ** 20) * 2 ** 21 + Math.floor(z / this.rootSize) + 2 ** 20
    let n = this.roots.get(key)
    if (!n?.data) return null
    while (n.kids) {
      const kid: LandNode = n.kids[quarter(n, x, z)]
      if (!kid.data) break
      n = kid
    }
    return n
  }

  /**
   * Choose what to draw. The result always covers the ground exactly once: a
   * tile gives way to its quarters only when all four can be drawn. No tile
   * comes before one that could hide it, so there's no need to sort them.
   */
  select(view: TreeView, out: LandNode[] = []): LandNode[] {
    const s = this.rootSize
    const r = view.far
    const ix = Math.floor(view.x / s)
    const iz = Math.floor(view.z / s)
    const most = 2 * Math.ceil(r / s)
    this.chosen = 0
    for (let j = 0; j <= most; j++)
      for (let i = 0; i <= most; i++) {
        const x = ix + outward(i)
        const z = iz + outward(j)
        if (x * s > view.x + r || (x + 1) * s <= view.x - r || z * s > view.z + r || (z + 1) * s <= view.z - r) continue
        const root = this.root(x, z)
        look(root, view)
        // Even behind the camera, or whoever turns around at once would see a hole.
        if (root.away < r) this.visit(root, NOW, view, view.ready(root), out)
      }
    // An array that is emptied and filled again has to grow again each time.
    out.length = this.chosen
    return out
  }

  private visit(n: LandNode, need: Need, view: TreeView, draw: boolean, out: LandNode[]) {
    // The coarsest first, for a whole view early on. Then by need, and by size on the screen.
    n.priority = (n.parent ? need + 1 : 0) * 100 + n.away / n.size
    view.want(n, need)
    if (!splits(n, view)) {
      if (draw) out[this.chosen++] = n
      return
    }
    const kids = this.split(n)
    // Quarters replace their parent together, so what one of them needs, all four need.
    let theirs: Need = n.seen ? SOON : LATER
    for (const k of kids) {
      look(k, view)
      // One that gives way to its own quarters would leave them two levels short.
      if (k.away < CLOSE || (k.seen && splits(k, view))) theirs = NOW
    }
    const ready = draw && view.ready(kids[0]) && view.ready(kids[1]) && view.ready(kids[2]) && view.ready(kids[3])
    // The nearest quarter first, then the two beside it.
    const q = quarter(n, view.x, view.z)
    for (let i = 0; i < 4; i++) this.visit(kids[q ^ i], theirs, view, ready, out)
    if (draw && !ready) out[this.chosen++] = n
  }

  *all(): Generator<LandNode> {
    const stack = [...this.roots.values()]
    for (let n = stack.pop(); n; n = stack.pop()) {
      yield n
      if (n.kids) stack.push(...n.kids)
    }
  }
}

function look(n: LandNode, view: TreeView) {
  n.away = n.distance(view.x, view.y, view.z)
  n.seen = view.sees?.(n) ?? true
}

/** For sorting. A difference would make garbage for every pair that is compared. */
export const soonest = (a: LandNode, b: LandNode) => (a.priority < b.priority ? -1 : a.priority > b.priority ? 1 : 0)

/** 0, 1, -1, 2, -2, and so on. */
const outward = (i: number) => (i & 1 ? (i + 1) >> 1 : -(i >> 1))

/** Is a tile too coarse for how near it is? */
const splits = (n: LandNode, view: TreeView) => n.level > 0 && n.away < view.detail * n.size * 0.5

const quarter = (n: LandNode, x: number, z: number) => (x >= n.x + n.size / 2 ? 1 : 0) + (z >= n.z + n.size / 2 ? 2 : 0)
