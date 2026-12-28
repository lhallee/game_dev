import type { Entity } from '@gf/core'
import { hypot } from '@gf/core'
import { Vector3 } from 'three'
import { type Ability, CELL, Cell, LEVELS, type NavGrid, type NavTile, sizeClass, TILE } from './grid.ts'

export type StepKind = 'walk' | 'jump' | 'drop' | 'swim' | 'door'
export interface PathPoint {
  at: Vector3
  /** How to get here from the point before. */
  kind: StepKind
}

export interface PathRequest {
  readonly from: Vector3
  readonly to: Vector3
  readonly ability: Ability
  state: 'waiting' | 'searching' | 'done' | 'failed'
  points: PathPoint[]
  /** The goal couldn't be reached, so the path goes as near as it can. */
  partial: boolean
  /** Nav version the path was made with. */
  version: number
  cancelled: boolean
}

/** Something that makes ground more expensive or off limits for a while: fire, a trap, a marked attack. */
export interface Hazard {
  at: Vector3
  radius: number
  /** Extra meters each cell counts for. Infinity blocks it. */
  cost: number
  /** Game time when it ends. */
  until: number
  /** Team that ignores it, for example the one that made it. */
  team?: string
}

/** A doorway that paths may go through even while it's shut. */
export interface Door {
  at: Vector3
  /** Half its width. */
  radius: number
  /** Its collider's entity, so the shut door doesn't count as a wall. */
  entity: Entity | null
  isOpen(): boolean
  open(by: Entity): void
}

/** Cells per side of the area one search may explore. */
const SPAN = 192
const NODES = SPAN * SPAN * LEVELS
const NEIGHBORS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
] as const

/**
 * Finds ways across the nav grid with A*. Searches are spread over several
 * steps by counting visited cells, never by the clock, so results are the same
 * on every machine.
 */
export class PathFinder {
  readonly hazards: Hazard[] = []
  readonly doors: Door[] = []
  private readonly grid: NavGrid
  private readonly queue: PathRequest[] = []
  private active: Search | null = null

  // One search runs at a time, so they can share memory. `stamp` marks which entries belong to it.
  private readonly cost = new Float32Array(NODES)
  private readonly parent = new Int32Array(NODES)
  private readonly how = new Uint8Array(NODES)
  private readonly seen = new Uint32Array(NODES)
  private readonly closed = new Uint32Array(NODES)
  private stamp = 0
  private readonly heap: number[] = []
  private readonly rank = new Float32Array(NODES)

  constructor(grid: NavGrid) {
    this.grid = grid
  }

  request(from: Vector3, to: Vector3, ability: Ability): PathRequest {
    const r: PathRequest = {
      from: from.clone(),
      to: to.clone(),
      ability,
      state: 'waiting',
      points: [],
      partial: false,
      version: 0,
      cancelled: false,
    }
    this.queue.push(r)
    return r
  }

  /** Find a path right now, however long it takes. For tests, loading, and tools. */
  now(from: Vector3, to: Vector3, ability: Ability): PathRequest {
    const r = this.request(from, to, ability)
    this.queue.pop()
    this.grid.prepare(
      new Vector3((from.x + to.x) / 2, from.y, (from.z + to.z) / 2),
      Math.max(Math.abs(from.x - to.x), Math.abs(from.z - to.z)) / 2 + 8,
    )
    const s = this.begin(r)
    while (this.step(s, 1e6) === false);
    return r
  }

  get waiting() {
    return this.queue.length + (this.active ? 1 : 0)
  }

  /** @internal */
  _update(visits: number, now: number) {
    for (let i = this.hazards.length - 1; i >= 0; i--) if (this.hazards[i].until <= now) this.hazards.splice(i, 1)
    while (visits > 0) {
      if (!this.active) {
        const next = this.takeReady()
        if (!next) return
        this.active = this.begin(next)
      }
      const before = this.active.visited
      const finished = this.active.request.cancelled || this.step(this.active, visits)
      visits -= this.active.visited - before + 40
      if (finished) this.active = null
      else return
    }
  }

  /** Can a body walk in a straight line between two points? */
  straight(a: Vector3, b: Vector3, ability: Ability, now = 0, team?: string): boolean {
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len = hypot(dx, dz)
    const n = Math.max(1, Math.ceil(len / (CELL * 0.6)))
    const rise = ability.step + (len / n) * 0.9
    let y = a.y
    for (let i = 1; i <= n; i++) {
      const x = a.x + (dx * i) / n
      const z = a.z + (dz * i) / n
      const t = this.grid.tileAt(x, z)
      if (!t) return false
      const k = this.grid.find(t, x, z, y, rise, rise)
      if (k < 0 || !this.grid.allows(t, k, ability)) return false
      if (i > 1 && this.hazardAt(x, t.heights[k], z, now, team) > 0) return false
      y = t.heights[k]
    }
    return Math.abs(y - b.y) < 2
  }

  /** Extra cost of standing somewhere, in meters. */
  hazardAt(x: number, y: number, z: number, _now: number, team?: string): number {
    let cost = 0
    for (const h of this.hazards) {
      if (h.team !== undefined && h.team === team) continue
      const d = (x - h.at.x) ** 2 + (z - h.at.z) ** 2
      if (d < h.radius * h.radius && Math.abs(y - h.at.y) < 4) cost += h.cost
    }
    return cost
  }

  private takeReady(): PathRequest | null {
    for (let i = 0; i < this.queue.length; i++) {
      const r = this.queue[i]
      if (r.cancelled) {
        this.queue.splice(i--, 1)
        continue
      }
      const pad = 6
      const ok = this.grid.request(
        Math.min(r.from.x, r.to.x) - pad,
        Math.min(r.from.z, r.to.z) - pad,
        Math.max(r.from.x, r.to.x) + pad,
        Math.max(r.from.z, r.to.z) + pad,
        r.from.y,
      )
      if (!ok) continue
      this.queue.splice(i, 1)
      return r
    }
    return null
  }

  private begin(r: PathRequest): Search {
    r.state = 'searching'
    this.stamp++
    this.heap.length = 0
    const ox = Math.floor((r.from.x + r.to.x) / 2 / CELL) - SPAN / 2
    const oz = Math.floor((r.from.z + r.to.z) / 2 / CELL) - SPAN / 2
    const s: Search = {
      request: r,
      ox,
      oz,
      best: -1,
      bestLeft: Number.POSITIVE_INFINITY,
      visited: 0,
      goalX: r.to.x / CELL - 0.5,
      goalZ: r.to.z / CELL - 0.5,
    }
    const start = this.nodeAt(s, r.from, r.ability)
    if (start >= 0) {
      this.seen[start] = this.stamp
      this.cost[start] = 0
      this.parent[start] = -1
      this.how[start] = 0
      this.push(start, this.guess(s, start))
    }
    return s
  }

  private nodeAt(s: Search, p: Vector3, a: Ability): number {
    const spot = this.grid.nearest(p, a, 3)
    if (!spot) return -1
    const i = Math.floor(spot.x / CELL) - s.ox
    const j = Math.floor(spot.z / CELL) - s.oz
    if (i < 0 || j < 0 || i >= SPAN || j >= SPAN) return -1
    const t = this.grid.tileAt(spot.x, spot.z) as NavTile
    return (j * SPAN + i) * LEVELS + (this.grid.find(t, spot.x, spot.z, spot.y, 0.5, 0.5) % LEVELS)
  }

  private guess(s: Search, node: number): number {
    const c = (node / LEVELS) | 0
    const dx = Math.abs(s.ox + (c % SPAN) - s.goalX)
    const dz = Math.abs(s.oz + ((c / SPAN) | 0) - s.goalZ)
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)
  }

  /** Visit up to `visits` cells. Returns true when the search is over. */
  private step(s: Search, visits: number): boolean {
    const { grid, stamp } = this
    const { ability, to } = s.request
    const size = sizeClass(ability.radius)
    const team = undefined
    while (visits-- > 0) {
      const node = this.pop()
      if (node < 0) return this.finish(s)
      if (this.closed[node] === stamp) continue
      this.closed[node] = stamp
      s.visited++
      const cell = (node / LEVELS) | 0
      const i = cell % SPAN
      const j = (cell / SPAN) | 0
      const x = (s.ox + i + 0.5) * CELL
      const z = (s.oz + j + 0.5) * CELL
      const here = grid.tileAt(x, z)
      if (!here) continue
      const y = here.heights[index(here, s.ox + i, s.oz + j) + (node % LEVELS)]
      const left = hypot(x - to.x, z - to.z) + Math.abs(y - to.y) * 1.5
      if (left < s.bestLeft) {
        s.bestLeft = left
        s.best = node
        if (left < CELL * 1.1) return this.finish(s)
      }
      for (let q = 0; q < NEIGHBORS.length; q++) {
        // Taking the list apart by position would make garbage for every cell.
        const next = NEIGHBORS[q]
        const di = next[0]
        const dj = next[1]
        const len = next[2]
        const ni = i + di
        const nj = j + dj
        if (ni < 0 || nj < 0 || ni >= SPAN || nj >= SPAN) continue
        const t = grid.tileAt(x + di * CELL, z + dj * CELL)
        if (!t) continue
        const at = index(t, s.ox + ni, s.oz + nj)
        let stepped = false
        for (let l = 0; l < LEVELS; l++) {
          const h = t.heights[at + l]
          if (Number.isNaN(h) || !grid.allows(t, at + l, ability)) continue
          const rise = h - y
          const reach = ability.step + len * CELL * 0.35
          if (rise <= reach && rise >= -reach) {
            // Cutting a corner diagonally would clip the wall beside it.
            if (di !== 0 && dj !== 0 && !(this.open(s, i + di, j, y, ability) && this.open(s, i, j + dj, y, ability))) continue
            stepped = true
            const tight = t.room[at + l] === size && size < 4 ? 0.35 : 0
            const wet = t.flags[at + l] & Cell.water ? 1.5 : 0
            const steep = Math.abs(rise) / (len * CELL)
            const hazard = this.hazards.length ? this.hazardAt(x + di * CELL, h, z + dj * CELL, 0, team) / CELL : 0
            this.relax(s, node, (nj * SPAN + ni) * LEVELS + l, len * (1 + tight + wet + steep * 0.8) + hazard, 1)
          } else if (rise < 0 && rise >= -ability.drop) {
            stepped = true
            this.relax(s, node, (nj * SPAN + ni) * LEVELS + l, len + 4 - rise * 2, 3)
          } else if (rise > 0 && rise <= ability.jump) {
            this.relax(s, node, (nj * SPAN + ni) * LEVELS + l, len + 6 + rise * 4, 2)
          }
        }
        // Nothing to step on: maybe there's something to jump to.
        if (!stepped && ability.leap > 0 && (di === 0 || dj === 0)) this.leap(s, node, i, j, y, di, dj, ability)
      }
    }
    return false
  }

  private leap(s: Search, node: number, i: number, j: number, y: number, di: number, dj: number, a: Ability) {
    const far = Math.floor(a.leap / CELL)
    for (let n = 2; n <= far; n++) {
      const ni = i + di * n
      const nj = j + dj * n
      if (ni < 0 || nj < 0 || ni >= SPAN || nj >= SPAN) return
      const t = this.grid.tileAt((s.ox + ni + 0.5) * CELL, (s.oz + nj + 0.5) * CELL)
      if (!t) return
      const at = index(t, s.ox + ni, s.oz + nj)
      for (let l = 0; l < LEVELS; l++) {
        const rise = t.heights[at + l] - y
        // Something taller than the jump is a wall, not a gap.
        if (rise > a.jump && rise < 3) return
        if (!(rise <= a.jump * (1 - n / (far + 2)) && rise >= -a.drop) || !this.grid.allows(t, at + l, a)) continue
        // Taller ones, and those with nothing to stand on, only show up when looking across.
        const x = (s.ox + i + 0.5) * CELL
        const z = (s.oz + j + 0.5) * CELL
        if (!this.grid.open(x, y, z, x + di * n * CELL, y + rise, z + dj * n * CELL, Math.min(a.jump, 1.2) * 0.6)) return
        this.relax(s, node, (nj * SPAN + ni) * LEVELS + l, n + 6 + Math.max(0, rise) * 4, 2)
        return
      }
    }
  }

  private open(s: Search, i: number, j: number, y: number, a: Ability): boolean {
    const x = (s.ox + i + 0.5) * CELL
    const z = (s.oz + j + 0.5) * CELL
    return this.grid.stands(x, z, y, a, a.step + 0.2, a.step + 0.2, false)
  }

  private relax(s: Search, from: number, to: number, cost: number, how: number) {
    if (this.closed[to] === this.stamp || cost === Number.POSITIVE_INFINITY) return
    const c = this.cost[from] + cost
    if (this.seen[to] === this.stamp && this.cost[to] <= c) return
    this.seen[to] = this.stamp
    this.cost[to] = c
    this.parent[to] = from
    this.how[to] = how
    this.push(to, c + this.guess(s, to))
  }

  private finish(s: Search): boolean {
    const r = s.request
    r.version = this.grid.version
    if (s.best < 0) {
      r.state = 'failed'
      return true
    }
    const raw: PathPoint[] = []
    for (let n = s.best; n >= 0; n = this.parent[n]) {
      const c = (n / LEVELS) | 0
      const gx = s.ox + (c % SPAN)
      const gz = s.oz + ((c / SPAN) | 0)
      const x = (gx + 0.5) * CELL
      const z = (gz + 0.5) * CELL
      const t = this.grid.tileAt(x, z) as NavTile
      const k = index(t, gx, gz) + (n % LEVELS)
      const swim = (t.flags[k] & Cell.water) !== 0
      raw.push({
        at: new Vector3(x, t.heights[k], z),
        kind: this.how[n] === 2 ? 'jump' : this.how[n] === 3 ? 'drop' : swim ? 'swim' : 'walk',
      })
    }
    raw.reverse()
    r.partial = s.bestLeft > CELL * 2.5
    // Finish exactly where asked, not at the middle of the nearest cell.
    const last = raw[raw.length - 1]
    if (!r.partial && last.kind === 'walk') last.at.set(r.to.x, last.at.y, r.to.z)
    r.points = this.tighten(raw, r.ability)
    r.state = 'done'
    return true
  }

  /** Drop every corner that can be skipped by walking straight, so paths look intentional instead of following a grid. */
  private tighten(raw: PathPoint[], a: Ability): PathPoint[] {
    const out: PathPoint[] = [raw[0]]
    let i = 0
    while (i < raw.length - 1) {
      let j = i + 1
      if (raw[j].kind === 'walk' || raw[j].kind === 'swim') {
        const limit = Math.min(raw.length - 1, i + 60)
        for (let k = i + 2; k <= limit; k++) {
          if (raw[k].kind !== raw[i + 1].kind) break
          if (this.straight(raw[i].at, raw[k].at, a)) j = k
          else if (k - j > 8) break
        }
      }
      out.push(raw[j])
      i = j
    }
    return out
  }

  private push(node: number, rank: number) {
    const { heap } = this
    this.rank[node] = rank
    let i = heap.length
    heap.push(node)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.rank[heap[p]] <= rank) break
      heap[i] = heap[p]
      i = p
    }
    heap[i] = node
  }
  private pop(): number {
    const { heap, rank } = this
    if (heap.length === 0) return -1
    const top = heap[0]
    const last = heap.pop() as number
    if (heap.length > 0) {
      const r = rank[last]
      let i = 0
      for (;;) {
        let c = i * 2 + 1
        if (c >= heap.length) break
        if (c + 1 < heap.length && rank[heap[c + 1]] < rank[heap[c]]) c++
        if (rank[heap[c]] >= r) break
        heap[i] = heap[c]
        i = c
      }
      heap[i] = last
    }
    return top
  }
}

interface Search {
  request: PathRequest
  /** Cell coordinates of the search area's corner. */
  ox: number
  oz: number
  best: number
  bestLeft: number
  visited: number
  goalX: number
  goalZ: number
}

const index = (t: NavTile, gx: number, gz: number) => ((gz - t.tz * TILE) * TILE + (gx - t.tx * TILE)) * LEVELS
