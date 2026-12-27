import { clamp, hash01, tune } from '@gf/core'
import type { Environment } from '@gf/render'
import { GroundField } from '@gf/render/ground-field'
import { Vector3 } from 'three'
import { CELL_CHANNELS, type Cell, type CellChannel, type CompiledReaction, type CompiledSpread, compileRules } from './table.ts'

/** What the land is like at one spot, before anyone casts anything. */
export interface GroundInfo {
  /** Meters above sea level. */
  height: number
  /** How well it burns when dry, 0..1. Crops 1, meadow 0.7, bare rock 0. */
  fuel: number
  /** Open water here? */
  water: boolean
  /** Height of the water surface, when there is water. */
  waterLevel?: number
  /** Conducts lightning even when dry, 0..1. */
  metal?: number
}
export type GroundProbe = (x: number, z: number) => GroundInfo

/** Air and season, as far as fire and ice care. */
export interface Climate {
  /** 0 soaked, 1 tinder. Around 0.55, fires creep and die out; above 0.8, they run. */
  dryness: number
  /** -1 deep winter (ice stays), 0 cool, 1 hot (ice melts in seconds). */
  warmth: number
  /** Wind velocity in m/s. */
  windX: number
  windZ: number
}

/** Something the grid did that effects and sound may want to show. One per rule and area each tick. */
export interface GridNews {
  id: string
  x: number
  z: number
  /** Total amount changed, in cells. */
  amount: number
}

/** A 8 m square where something is happening. */
export interface LivelyBlock {
  /** Middle of the block. */
  x: number
  z: number
  /** Sums over its cells. */
  heat: number
  steam: number
  charge: number
}

const feel = tune('magic.elements', {
  /** Seconds a patch of dry meadow burns. */
  burnTime: 7,
  /** How quickly a lit patch flares up, per second. */
  flare: 1.8,
  /** How quickly flames die once nothing is left to burn, per second. */
  dieDown: 0.7,
  /** Seconds before puddles dry in mild weather. */
  dryTime: 70,
  /** Seconds before ice melts in mild weather. */
  meltTime: 55,
  /** Share of water that runs to lower ground each second. */
  flow: 1.8,
  steamTime: 5,
})

/** A patch hotter than this burns by itself. */
const IGNITE = 0.14
/** Cells per side of a block. */
const BLOCK = 16
const BLOCK_SHIFT = 4
/** Each step does one of these shares of the blocks, so the whole field ticks ten times a second. */
const SLICES = 6
/** Above this many busy cells the field ticks at half rate instead of eating the frame. */
const CROWDED = 15000
const NO_PAGE = 0x7fffffff

// Where each channel lives: 0-5 in the shared ground field, the rest in `more`, both with 8 floats per cell.
const HEAT = 0
const CHAR = 1
const FROST = 2
const WET = 3
const GROWTH = 4
const FUEL = 6
const WATER = 7
const METAL = 8
const CHARGE = 9
const STEAM = 10
const PATCH = 11
const HEIGHT = 12
const CHANNELS = CELL_CHANNELS.length

const DI = [1, -1, 0, 0, 1, -1, 1, -1]
const DJ = [0, 0, 1, -1, 1, 1, -1, -1]
const NEAR = [1, 1, 1, 1, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2]

/** A ground field with no renderer behind it, for tests, servers, and simulations. */
export const headlessGround = () => new GroundField({ u: { originTile: { value: new Vector3() } } } as unknown as Environment)

/** Which array a channel is in. Channels up to 5 are drawn; the others only matter to the rules. */
const split = (c: number) => (c < 6 ? c : c - 6)

/**
 * Fire, frost, water, growth, and lightning on the ground, reacting to each
 * other. It works on the same grid the terrain and grass are drawn from, so
 * whatever happens here can be seen, and it needs no renderer to run.
 *
 * The field ticks ten times a second, a sixth of it each fixed step. Only
 * patches where something is changing cost anything.
 */
export class ElementGrid {
  readonly field: GroundField
  probe: GroundProbe
  readonly climate: Climate = { dryness: 0.6, warmth: 0.2, windX: 2, windZ: 1.2 }
  /** What happened lately, oldest first. Whoever shows it drains it. */
  readonly news: GridNews[] = []
  /** Where fire, steam, and sparks are right now. */
  readonly lively: LivelyBlock[] = []
  /** Restores a cell the first time it comes into range. `memory.ts` sets it. */
  onPrime: ((i: number, j: number, data: Float32Array, at: number) => void) | null = null

  /** Fuel, water, metal, charge, steam, patchiness, and height, eight floats per cell. */
  private readonly more: Float32Array
  /** Which 128 m page of the world each texel currently belongs to. */
  private readonly page: Int32Array
  private readonly mark: Uint32Array
  private markNow = 0
  private step = 0
  private slices = SLICES
  private busyCells = 0
  /** Blocks where nothing is changing rest for a few ticks. Indexed like the field, by block. */
  private readonly rest = new Uint8Array(256)
  private readonly nap = new Uint8Array(256)
  private readonly owed = new Float32Array(256)
  private readonly w = new Float32Array(CHANNELS)
  private readonly box = Object.fromEntries(CELL_CHANNELS.map((c) => [c, 0])) as Cell
  private readonly tally = new Map<string, GridNews>()
  private readonly fresh: LivelyBlock[] = []
  private rules: { version: number; reactions: CompiledReaction[]; spreads: CompiledSpread[] }

  constructor(field: GroundField = headlessGround(), probe: GroundProbe = () => ({ height: 0, fuel: 0.7, water: false })) {
    this.field = field
    this.probe = probe
    const n = field.cells * field.cells
    this.more = new Float32Array(n * 8)
    this.page = new Int32Array(n).fill(NO_PAGE)
    this.mark = new Uint32Array(n)
    this.rules = compileRules()
  }

  // --- asking and changing ---

  /** Everything at one spot. Null outside the area being simulated. */
  read(x: number, z: number, out: Cell = { ...this.box }): Cell | null {
    if (!this.field.covers(x, z)) return null
    const k = this.at(x, z)
    for (let c = 0; c < CHANNELS; c++) out[CELL_CHANNELS[c]] = c < 6 ? this.field.data[k * 8 + c] : this.more[k * 8 + c - 6]
    return out
  }
  get(x: number, z: number, channel: CellChannel): number {
    if (!this.field.covers(x, z)) return 0
    const c = CELL_CHANNELS.indexOf(channel)
    return this.store(c)[this.at(x, z) * 8 + split(c)]
  }

  /** Add to a round patch, fading toward the rim. */
  add(
    x: number,
    z: number,
    radius: number,
    amounts: Partial<Record<CellChannel, number>> & { push?: 'out' | [number, number] },
    hardness = 0.5,
  ) {
    const c = this.field.cell
    const r = Math.max(radius, c * 0.75)
    const list: [Float32Array, number, number][] = []
    for (let n = 0; n < CHANNELS; n++) {
      const v = amounts[CELL_CHANNELS[n]]
      if (v) list.push([this.store(n), split(n), v])
    }
    const d = this.field.data
    const push = amounts.push
    for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++)
      for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) {
        const wx = (i + 0.5) * c
        const wz = (j + 0.5) * c
        const dx = wx - x
        const dz = wz - z
        const dist = Math.hypot(dx, dz)
        if (dist > r || !this.field.covers(wx, wz)) continue
        const w = clamp((1 - dist / r) / Math.max(0.01, 1 - hardness), 0, 1)
        const s = this.own(i, j) * 8
        for (const [a, n, v] of list) a[s + n] = clamp(a[s + n] + v * w, 0, 1)
        if (push) {
          const px = push === 'out' ? (dist > 0.01 ? dx / dist : 0) : push[0]
          const pz = push === 'out' ? (dist > 0.01 ? dz / dist : 0) : push[1]
          d[s + 6] += (px - d[s + 6]) * w
          d[s + 7] += (pz - d[s + 7]) * w
        }
        this.wake(i, j)
      }
    this.field.touch()
  }

  /**
   * Lightning strikes the ground here. It runs through everything connected
   * that conducts: puddles, open water, metal. Returns how many patches it reached.
   */
  shock(x: number, z: number, strength = 1, reach = 26): number {
    const { cell: c, data: d } = this.field
    const m = this.more
    if (!this.field.covers(x, z)) return 0
    const queue: number[] = [Math.floor(x / c), Math.floor(z / c), 0]
    const now = ++this.markNow
    const limit = reach / c
    let reached = 0
    for (let q = 0; q < queue.length && reached < 9000; q += 3) {
      const i = queue[q]
      const j = queue[q + 1]
      const steps = queue[q + 2]
      const k = this.own(i, j)
      if (this.mark[k] === now) continue
      this.mark[k] = now
      const s = k * 8
      const conducts = d[s + FROST] > 0.5 ? m[s + METAL - 6] : Math.max(d[s + WET], m[s + WATER - 6], m[s + METAL - 6])
      if (steps > 2 && conducts < 0.3) continue
      const v = strength * (1 - steps / limit) * (steps > 2 ? Math.min(1, conducts + 0.25) : 1)
      if (v <= 0.05) continue
      m[s + CHARGE - 6] = Math.max(m[s + CHARGE - 6], v)
      this.wake(i, j)
      reached++
      for (let n = 0; n < 8; n++) {
        if (this.field.covers((i + DI[n] + 0.5) * c, (j + DJ[n] + 0.5) * c)) queue.push(i + DI[n], j + DJ[n], steps + 1 / NEAR[n])
      }
    }
    // Dry ground chars where it was struck; wet ground carries the charge away.
    const s = this.at(x, z) * 8
    if (d[s + WET] < 0.3 && m[s + WATER - 6] === 0) this.add(x, z, 0.9, { char: 0.5, heat: 0.5 * strength })
    return reached
  }

  /** A gust: throws sparks downwind, clears steam, and lays plants flat. */
  gust(x: number, z: number, radius: number, dirX: number, dirZ: number, strength = 1) {
    const { cell: c, data: d } = this.field
    const len = Math.hypot(dirX, dirZ) || 1
    const ux = dirX / len
    const uz = dirZ / len
    const sparks: [number, number, number][] = []
    this.each(x, z, radius, (i, j, k, w) => {
      const s = k * 8
      this.more[s + STEAM - 6] *= Math.max(0, 1 - 0.8 * w * strength)
      d[s + 5] = Math.max(d[s + 5], Math.min(1, 0.6 * w * strength))
      d[s + 6] += (ux - d[s + 6]) * w
      d[s + 7] += (uz - d[s + 7]) * w
      if (d[s] > 0.3 && hash01(i, j, this.step) < 0.12 * strength) {
        const far = 1.5 + hash01(i, j, this.step, 7) * 5 * strength
        sparks.push([(i + 0.5) * c + ux * far, (j + 0.5) * c + uz * far, d[s]])
      }
    })
    for (const [sx, sz, heat] of sparks) if (this.get(sx, sz, 'fuel') > 0.15) this.add(sx, sz, 0.8, { heat: heat * 0.7 })
    this.field.touch()
  }

  /** Total of a channel over a round area, in cells. */
  sum(x: number, z: number, radius: number, channel: CellChannel): number {
    let total = 0
    const c = CELL_CHANNELS.indexOf(channel)
    const a = this.store(c)
    this.each(x, z, radius, (_i, _j, k) => {
      total += a[k * 8 + split(c)]
    })
    return total
  }

  /** Take up to `share` of a channel out of an area. Returns how much came out, in cells. */
  take(x: number, z: number, radius: number, channel: CellChannel, share = 1): number {
    let total = 0
    const c = CELL_CHANNELS.indexOf(channel)
    const a = this.store(c)
    this.each(x, z, radius, (_i, _j, k, w) => {
      const v = a[k * 8 + split(c)] * w * share
      total += v
      a[k * 8 + split(c)] -= v
    })
    if (total > 0) this.field.touch()
    return total
  }

  private each(x: number, z: number, radius: number, fn: (i: number, j: number, k: number, weight: number) => void) {
    const c = this.field.cell
    for (let j = Math.floor((z - radius) / c); j <= Math.floor((z + radius) / c); j++)
      for (let i = Math.floor((x - radius) / c); i <= Math.floor((x + radius) / c); i++) {
        const wx = (i + 0.5) * c
        const wz = (j + 0.5) * c
        const dist = Math.hypot(wx - x, wz - z)
        if (dist > radius || !this.field.covers(wx, wz)) continue
        this.wake(i, j)
        fn(i, j, this.own(i, j), clamp((1 - dist / radius) * 2, 0, 1))
      }
  }

  // --- time ---

  /** Advance by one fixed step. */
  update() {
    const { cell: c, cells: n, center } = this.field
    if (Number.isNaN(center.x)) return
    const slice = this.step++ % this.slices
    if (slice === 0) {
      this.lively.length = 0
      this.lively.push(...this.fresh)
      this.fresh.length = 0
      this.slices = this.busyCells > CROWDED ? SLICES * 2 : SLICES
      this.busyCells = 0
      this.rules = compileRules(this.rules)
    }

    const i0 = Math.round(center.x / c) - n / 2
    const j0 = Math.round(center.y / c) - n / 2
    let changed = false
    for (let bj = j0 >> BLOCK_SHIFT; bj <= (j0 + n - 1) >> BLOCK_SHIFT; bj++)
      for (let bi = i0 >> BLOCK_SHIFT; bi <= (i0 + n - 1) >> BLOCK_SHIFT; bi++) {
        const turn = (bi * 5 + bj * 3) % this.slices
        if ((turn < 0 ? turn + this.slices : turn) !== slice) continue
        const a = Math.max(i0, bi * BLOCK)
        const b = Math.min(i0 + n, (bi + 1) * BLOCK)
        const e = Math.max(j0, bj * BLOCK)
        const f = Math.min(j0 + n, (bj + 1) * BLOCK)
        const state = this.stir(a, b, e, f)
        const slot = (bj & 15) * 16 + (bi & 15)
        if (state === 0) {
          this.owed[slot] = this.rest[slot] = this.nap[slot] = 0
          continue
        }
        const dt = this.slices / 60
        if (state === 1 && this.rest[slot] > 0) {
          this.rest[slot]--
          this.owed[slot] += dt
          continue
        }
        const moved = this.tick(bi, bj, a, b, e, f, dt + this.owed[slot], i0, j0)
        this.owed[slot] = 0
        // A quiet block checks in less and less often, down to once a second.
        this.nap[slot] = moved > 0.4 ? 0 : Math.min(9, this.nap[slot] * 2 + 1)
        this.rest[slot] = this.nap[slot]
        changed = true
      }
    if (changed) this.field.touch()
    if (slice === this.slices - 1 && this.tally.size) {
      this.news.push(...this.tally.values())
      if (this.news.length > 300) this.news.splice(0, this.news.length - 300)
      this.tally.clear()
    }
  }

  private wake(i: number, j: number) {
    const slot = ((j >> BLOCK_SHIFT) & 15) * 16 + ((i >> BLOCK_SHIFT) & 15)
    this.rest[slot] = this.nap[slot] = 0
  }

  /** 0 nothing here, 1 something that changes slowly, 2 fire, steam, or sparks. */
  private stir(a: number, b: number, e: number, f: number): 0 | 1 | 2 {
    const n = this.field.cells
    const d = this.field.data
    const m = this.more
    let slow: 0 | 1 = 0
    for (let j = e; j < f; j++) {
      const row = (j & (n - 1)) * n
      for (let i = a; i < b; i++) {
        const s = (row + (i & (n - 1))) * 8
        if (d[s] > 0.004 || m[s + CHARGE - 6] > 0.004 || m[s + STEAM - 6] > 0.004) return 2
        if (d[s + FROST] > 0.004 || d[s + WET] > 0.004 || d[s + GROWTH] > 0.004) slow = 1
      }
    }
    return slow
  }

  /** Run every rule over one block. Returns how much changed, in cells. */
  private tick(bi: number, bj: number, a: number, b: number, e: number, f: number, dt: number, i0: number, j0: number): number {
    const d = this.field.data
    const m = this.more
    const { warmth, windX, windZ } = this.climate
    const wind = Math.hypot(windX, windZ)
    const w = this.w
    const { reactions, spreads } = this.rules
    const warm = Math.max(0, warmth)
    const dry = (dt / feel.dryTime) * (0.5 + warm)
    const melt = warmth > -0.6 ? (dt / feel.meltTime) * (0.6 + warmth) : 0
    const leak = Math.exp(-dt * 5)
    const thin = Math.exp((-dt * (1 + wind * 0.12)) / feel.steamTime)
    const flare = Math.min(1, feel.flare * dt)
    let heat = 0
    let steam = 0
    let charge = 0
    let moved = 0

    for (let j = e; j < f; j++)
      for (let i = a; i < b; i++) {
        const k = this.own(i, j)
        const s = k * 8
        const h0 = d[s]
        const f0 = d[s + FROST]
        const w0 = d[s + WET]
        const g0 = d[s + GROWTH]
        const c0 = m[s + CHARGE - 6]
        const s0 = m[s + STEAM - 6]
        if (h0 + f0 + w0 + g0 + c0 + s0 < 0.004) continue
        this.busyCells++
        for (let n = 0; n < 6; n++) w[n] = d[s + n]
        for (let n = 6; n < CHANNELS; n++) w[n] = m[s + n - 6]
        let mask = 0
        for (let n = 0; n < CHANNELS; n++) if (w[n] > 0) mask |= 1 << n

        for (const r of reactions) if ((mask & r.mask) === r.mask) this.react(r, w, dt, i, j, bi, bj)

        // Fire feeds on fuel, flares up, and leaves char.
        if (w[HEAT] > 0) {
          const food = w[FUEL] + w[GROWTH] * 0.8
          const damp = clamp(1 - (w[WET] + w[FROST]) * 4, 0, 1)
          if (w[HEAT] > IGNITE && food > 0.03 && damp > 0 && w[WATER] === 0) {
            const flame = Math.min(1, 0.45 + food * 0.8)
            w[HEAT] += (flame - w[HEAT]) * flare * damp
            const eaten = (w[HEAT] * dt) / feel.burnTime
            w[FUEL] = Math.max(0, w[FUEL] - eaten)
            w[CHAR] = Math.min(1, w[CHAR] + eaten * 1.5)
          } else {
            // Something warming up keeps most of its heat until it catches.
            w[HEAT] = Math.max(0, w[HEAT] - (food > 0.03 && damp > 0.5 ? 0.12 : feel.dieDown) * dt)
          }
        }
        if (w[WET] > 0) w[WET] = Math.max(0, w[WET] - dry)
        if (w[FROST] > 0) w[FROST] = Math.max(0, w[FROST] - melt)
        w[CHARGE] = w[CHARGE] > 0.02 ? w[CHARGE] * leak : 0
        w[STEAM] = w[STEAM] > 0.01 ? w[STEAM] * thin : 0

        for (let n = 0; n < 6; n++) d[s + n] = w[n]
        m[s] = w[FUEL]
        m[s + CHARGE - 6] = w[CHARGE]
        m[s + STEAM - 6] = w[STEAM]
        heat += w[HEAT]
        steam += w[STEAM]
        charge += w[CHARGE]

        for (const sp of spreads) if (w[sp.channel] >= sp.from) moved += this.carry(sp, w[sp.channel], i, j, s, dt, wind, i0, j0)
        if (w[WET] > 0.25 && w[FROST] < 0.4) moved += this.run(i, j, s, dt, i0, j0)
        moved += Math.abs(w[HEAT] - h0) + Math.abs(w[FROST] - f0) + Math.abs(w[WET] - w0) * 0.2 + Math.abs(w[GROWTH] - g0) + c0 + s0
      }
    if (heat + steam + charge > 0.3) {
      const half = (BLOCK * this.field.cell) / 2
      this.fresh.push({ x: bi * BLOCK * this.field.cell + half, z: bj * BLOCK * this.field.cell + half, heat, steam, charge })
    }
    return moved
  }

  /** Pass a channel on to the eight neighbors. */
  private carry(sp: CompiledSpread, v: number, i: number, j: number, s: number, dt: number, wind: number, i0: number, j0: number): number {
    const n = this.field.cells
    const size = this.field.cell
    const target = this.store(sp.channel)
    const slot = split(sp.channel)
    const d = this.field.data
    const m = this.more
    const most = v * sp.keep
    const { windX, windZ, dryness } = this.climate
    const fire = sp.channel === HEAT
    let moved = 0
    for (let q = 0; q < 8; q++) {
      const ni = i + DI[q]
      const nj = j + DJ[q]
      if (ni < i0 || nj < j0 || ni >= i0 + n || nj >= j0 + n) continue
      const t = this.own(ni, nj) * 8
      const now = target[t + slot]
      if (now >= most) continue
      let take = sp.base
      for (let u = 0; u < sp.into.length; u += 2) {
        const c = sp.into[u]
        take += sp.into[u + 1] * (c < 6 ? d[t + c] : m[t + c - 6])
      }
      if (take <= 0) continue
      // Real ground is patchy. In damp weather the gaps win and a fire dies out by itself; in dry weather nothing stops it.
      if (fire) take *= clamp((dryness - 0.42 + (m[t + PATCH - 6] - 0.5) * 0.7) * 2.4, 0, 1.5)
      let rate = sp.rate * NEAR[q]
      if (sp.wind > 0 && wind > 0.1) {
        const along = ((DI[q] * windX + DJ[q] * windZ) / wind) * NEAR[q]
        rate *= Math.max(0.08, 1 + along * Math.min(3.2, wind * 0.32) * sp.wind)
      }
      if (sp.slope !== 0) rate *= clamp(1 + ((m[t + HEIGHT - 6] - m[s + HEIGHT - 6]) / size) * NEAR[q] * sp.slope, 0.2, 3)
      const add = Math.min(most - now, v * take * rate * dt)
      if (add <= 0) continue
      target[t + slot] = Math.min(1, now + add)
      moved += add
      if ((ni ^ i) >> BLOCK_SHIFT || (nj ^ j) >> BLOCK_SHIFT) this.wake(ni, nj)
    }
    return moved
  }

  /** Water runs to the lowest neighbor. What leaves here arrives there. */
  private run(i: number, j: number, s: number, dt: number, i0: number, j0: number): number {
    const n = this.field.cells
    const m = this.more
    const h = m[s + HEIGHT - 6]
    let low = h - 0.01
    let to = -1
    for (let q = 0; q < 8; q++) {
      const ni = i + DI[q]
      const nj = j + DJ[q]
      if (ni < i0 || nj < j0 || ni >= i0 + n || nj >= j0 + n) continue
      const t = this.own(ni, nj) * 8
      if (m[t + HEIGHT - 6] < low) {
        low = m[t + HEIGHT - 6]
        to = t
      }
    }
    if (to < 0) return 0
    const d = this.field.data
    const moved = Math.min(1 - d[to + WET], d[s + WET] * Math.min(0.5, feel.flow * dt * Math.min(1, (h - low) / this.field.cell + 0.1)))
    d[s + WET] -= moved
    d[to + WET] += moved
    return moved
  }

  private react(r: CompiledReaction, w: Float32Array, dt: number, i: number, j: number, bi: number, bj: number) {
    let least = 1
    for (let n = 0; n < r.needs.length; n += 2) {
      const v = w[r.needs[n]]
      if (v < r.needs[n + 1]) return
      if (v < least) least = v
    }
    for (let n = 0; n < r.unless.length; n += 2) if (w[r.unless[n]] > r.unless[n + 1]) return
    let amount = dt * (r.flat ? 1 : 0.25 + least * 0.75)
    for (let n = 0; n < r.change.length; n += 2) if (r.change[n + 1] < 0) amount = Math.min(amount, w[r.change[n]] / -r.change[n + 1])
    if (amount <= 0) return
    for (let n = 0; n < r.change.length; n += 2) w[r.change[n]] = clamp(w[r.change[n]] + r.change[n + 1] * amount, 0, 1)
    if (r.run) {
      const box = this.box
      for (let n = 0; n < CHANNELS; n++) box[CELL_CHANNELS[n]] = w[n]
      r.run(box, dt)
      for (let n = 0; n < CHANNELS; n++) w[n] = clamp(box[CELL_CHANNELS[n]], 0, 1)
    }
    if (!r.announce) return
    const key = `${r.id}:${bi}:${bj}`
    const c = this.field.cell
    const t = this.tally.get(key)
    if (!t) this.tally.set(key, { id: r.id, x: (i + 0.5) * c, z: (j + 0.5) * c, amount })
    else {
      t.amount += amount
      // Drift toward the newest spot, so effects follow the front.
      t.x += ((i + 0.5) * c - t.x) * 0.15
      t.z += ((j + 0.5) * c - t.z) * 0.15
    }
  }

  // --- storage ---

  private store(channel: number) {
    return channel < 6 ? this.field.data : this.more
  }
  private at(x: number, z: number) {
    const c = this.field.cell
    return this.own(Math.floor(x / c), Math.floor(z / c))
  }

  /** Texel of a world cell, with facts about the land filled in the first time it's used. */
  own(i: number, j: number): number {
    const n = this.field.cells
    const k = (j & (n - 1)) * n + (i & (n - 1))
    const page = ((i >> 8) << 16) | ((j >> 8) & 0xffff)
    if (this.page[k] !== page) {
      this.page[k] = page
      const s = k * 8
      const m = this.more
      m[s + CHARGE - 6] = m[s + STEAM - 6] = 0
      m[s + PATCH - 6] = hash01(i, j, 3)
      this.onPrime?.(i, j, this.field.data, s)
      this.survey(i, j, s)
    }
    return k
  }

  /** Ask what the land is like in one cell. */
  private survey(i: number, j: number, s: number) {
    const c = this.field.cell
    const g = this.probe((i + 0.5) * c, (j + 0.5) * c)
    const m = this.more
    // What burned before has nothing left to burn.
    m[s] = g.water ? 0 : g.fuel * (1 - this.field.data[s + CHAR])
    m[s + WATER - 6] = g.water ? 1 : 0
    m[s + METAL - 6] = g.metal ?? 0
    m[s + HEIGHT - 6] = g.water ? (g.waterLevel ?? g.height) : g.height
  }

  /** Look at the land again where its shape or cover changed: a crater, a felled wood, a new road. */
  relearn(x: number, z: number, radius: number) {
    const c = this.field.cell
    for (let j = Math.floor((z - radius) / c); j <= Math.floor((z + radius) / c); j++)
      for (let i = Math.floor((x - radius) / c); i <= Math.floor((x + radius) / c); i++) {
        if (!this.field.covers((i + 0.5) * c, (j + 0.5) * c)) continue
        this.survey(i, j, this.own(i, j) * 8)
        this.wake(i, j)
      }
  }

  /** Forget everything about the land, as when loading a save. It's asked again as needed. */
  forget() {
    this.page.fill(NO_PAGE)
  }
  /** @internal Cells that came into range again. Their texels were cleared, so whatever is known about them is stale. */
  arrive(i0: number, j0: number, i1: number, j1: number) {
    const n = this.field.cells
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) this.page[(j & (n - 1)) * n + (i & (n - 1))] = NO_PAGE
  }
}
