import { clamp, hash01, hypot, type Saveable } from '@gf/core'
import type { ElementGrid } from './grid.ts'

/** Meters per remembered cell, and cells per side of a chunk. */
const COARSE = 2
const SIDE = 32
/** What's worth remembering: scorched earth, ice, and growth. Fires go out and puddles dry. */
const KEPT = [1, 2, 4] as const
const PER = KEPT.length
/** Fine cells per remembered cell, along one side. */
const FINE = 4

interface Chunk {
  data: Uint8Array
  /** Game time of the last change, so ice can melt while nobody is watching. */
  time: number
}

/**
 * Remembers what happened to the ground outside the area being simulated, two
 * meters at a time. A burned field is still burned when you walk back to it,
 * and it's part of the save file.
 */
export class GroundMemory implements Saveable<SavedGround> {
  readonly key = 'magic.ground'
  readonly version = 1
  /** Seconds before remembered ice is gone in mild weather. */
  meltTime = 90
  private readonly chunks = new Map<string, Chunk>()
  private readonly grid: ElementGrid
  private readonly clock: () => number
  private turn = 0
  private readonly seen = { i: Number.NaN, j: Number.NaN }

  constructor(grid: ElementGrid, clock: () => number = () => 0) {
    this.grid = grid
    this.clock = clock
    grid.onPrime = (i, j, data, at) => this.restore(i, j, data, at)
  }

  get size() {
    return this.chunks.size
  }

  /** Remember a little each step, and put back whatever just came into range. */
  update() {
    const { field } = this.grid
    if (Number.isNaN(field.center.x)) return
    const n = field.cells
    const i0 = Math.round(field.center.x / field.cell) - n / 2
    const j0 = Math.round(field.center.y / field.cell) - n / 2
    if (i0 !== this.seen.i || j0 !== this.seen.j) {
      this.enter(i0, j0, n)
      this.seen.i = i0
      this.seen.j = j0
    }
    // One 8 m block per step goes around the whole field in about four seconds.
    const t = this.turn++ % 256
    this.capture((i0 >> 4) + (t & 15), (j0 >> 4) + (t >> 4), i0, j0, n)
  }

  /** Remember everything in range right now. Runs before saving. */
  captureAll() {
    const { field } = this.grid
    if (Number.isNaN(field.center.x)) return
    const n = field.cells
    const i0 = Math.round(field.center.x / field.cell) - n / 2
    const j0 = Math.round(field.center.y / field.cell) - n / 2
    for (let bj = 0; bj <= 16; bj++) for (let bi = 0; bi <= 16; bi++) this.capture((i0 >> 4) + bi, (j0 >> 4) + bj, i0, j0, n)
  }

  /** Change ground that's too far away to simulate. It will be there on arrival. */
  paint(x: number, z: number, radius: number, add: { char?: number; frost?: number; growth?: number }) {
    const r = Math.max(COARSE, radius)
    for (let cz = Math.floor((z - r) / COARSE); cz <= Math.floor((z + r) / COARSE); cz++)
      for (let cx = Math.floor((x - r) / COARSE); cx <= Math.floor((x + r) / COARSE); cx++) {
        const k = clamp((1 - hypot((cx + 0.5) * COARSE - x, (cz + 0.5) * COARSE - z) / r) * 2, 0, 1)
        if (k <= 0) continue
        const { chunk, at } = this.cell(cx, cz, true)
        const amounts = [add.char ?? 0, add.frost ?? 0, add.growth ?? 0]
        for (let c = 0; c < PER; c++) chunk.data[at + c] = clamp(chunk.data[at + c] + amounts[c] * k * 255, 0, 255)
        chunk.time = this.clock()
      }
  }

  // --- saving ---

  save(): SavedGround {
    this.captureAll()
    const out: SavedGround = { chunks: {} }
    for (const [key, c] of this.chunks) if (c.data.some((v) => v > 7)) out.chunks[key] = [Math.round(c.time), pack(c.data)]
    return out
  }
  load(s: SavedGround) {
    this.reset()
    for (const [key, [time, text]] of Object.entries(s.chunks)) this.chunks.set(key, { data: unpack(text, SIDE * SIDE * PER), time })
  }
  reset() {
    this.chunks.clear()
    // Everything in range is read again from memory, which is now the saved one.
    this.grid.field.data.fill(0)
    this.grid.field.touch()
    this.grid.forget()
    this.seen.i = this.seen.j = Number.NaN
  }

  // --- internals ---

  private cell(cx: number, cz: number, make: true): { chunk: Chunk; at: number }
  private cell(cx: number, cz: number, make: false): { chunk: Chunk; at: number } | null
  private cell(cx: number, cz: number, make: boolean) {
    const key = `${Math.floor(cx / SIDE)},${Math.floor(cz / SIDE)}`
    let chunk = this.chunks.get(key)
    if (!chunk) {
      if (!make) return null
      chunk = { data: new Uint8Array(SIDE * SIDE * PER), time: this.clock() }
      this.chunks.set(key, chunk)
    }
    return { chunk, at: ((cz & (SIDE - 1)) * SIDE + (cx & (SIDE - 1))) * PER }
  }

  /** Average one 8 m block of the field into 4×4 remembered cells. */
  private capture(bi: number, bj: number, i0: number, j0: number, n: number) {
    const { data } = this.grid.field
    const share = 255 / (FINE * FINE)
    for (let qz = 0; qz < 4; qz++)
      for (let qx = 0; qx < 4; qx++) {
        const a = bi * 16 + qx * FINE
        const b = bj * 16 + qz * FINE
        // Half-covered cells would remember zeros for the part nobody can see.
        if (a < i0 || b < j0 || a + FINE > i0 + n || b + FINE > j0 + n) continue
        let v0 = 0
        let v1 = 0
        let v2 = 0
        for (let j = b; j < b + FINE; j++)
          for (let i = a; i < a + FINE; i++) {
            const s = ((j & (n - 1)) * n + (i & (n - 1))) * 8
            v0 += data[s + KEPT[0]]
            v1 += data[s + KEPT[1]]
            v2 += data[s + KEPT[2]]
          }
        const cx = a / FINE
        const cz = b / FINE
        const any = v0 + v1 + v2 > 0.2
        const c = any ? this.cell(cx, cz, true) : this.cell(cx, cz, false)
        if (!c) continue
        const d = c.chunk.data
        d[c.at] = v0 * share
        d[c.at + 1] = v1 * share
        d[c.at + 2] = v2 * share
        if (any) c.chunk.time = this.clock()
      }
  }

  /** Cells that just came into range. Only places with a past need any work. */
  private enter(i0: number, j0: number, n: number) {
    const { i, j } = this.seen
    const far = Number.isNaN(i) || Math.abs(i0 - i) >= n || Math.abs(j0 - j) >= n
    const area = (a: number, b: number, c: number, d: number) => {
      this.grid.arrive(a, b, c, d)
      if (this.chunks.size === 0) return
      for (let cz = Math.floor(b / FINE); cz <= Math.floor((d - 1) / FINE); cz++)
        for (let cx = Math.floor(a / FINE); cx <= Math.floor((c - 1) / FINE); cx++) {
          const key = this.cell(cx, cz, false)
          if (!key || key.chunk.data[key.at] + key.chunk.data[key.at + 1] + key.chunk.data[key.at + 2] === 0) continue
          for (let y = Math.max(b, cz * FINE); y < Math.min(d, (cz + 1) * FINE); y++)
            for (let x = Math.max(a, cx * FINE); x < Math.min(c, (cx + 1) * FINE); x++) this.grid.own(x, y)
        }
    }
    if (far) area(i0, j0, i0 + n, j0 + n)
    else {
      if (i0 > i) area(i + n, j0, i0 + n, j0 + n)
      else if (i0 < i) area(i0, j0, i, j0 + n)
      if (j0 > j) area(i0, j + n, i0 + n, j0 + n)
      else if (j0 < j) area(i0, j0, i0 + n, j)
    }
    this.grid.field.touch()
  }

  /** Put a remembered cell back, with ragged edges instead of two-meter squares. */
  private restore(i: number, j: number, data: Float32Array, s: number) {
    if (this.chunks.size === 0) return
    const u = (i + 0.5) / FINE - 0.5
    const v = (j + 0.5) / FINE - 0.5
    const x = Math.floor(u)
    const z = Math.floor(v)
    const fx = u - x
    const fz = v - z
    const sums = [0, 0, 0]
    let time = 0
    for (let q = 0; q < 4; q++) {
      const c = this.cell(x + (q & 1), z + (q >> 1), false)
      if (!c) continue
      const w = (q & 1 ? fx : 1 - fx) * (q >> 1 ? fz : 1 - fz)
      for (let n = 0; n < PER; n++) sums[n] += (c.chunk.data[c.at + n] / 255) * w
      time = Math.max(time, c.chunk.time)
    }
    const total = sums[0] + sums[1] + sums[2]
    if (total < 0.01) return
    const rough = (hash01(i, j, 11) - 0.5) * 0.35
    const melted = (Math.max(0, 0.6 + this.grid.climate.warmth) * Math.max(0, this.clock() - time)) / this.meltTime
    for (let n = 0; n < PER; n++) {
      const kept = n === 1 ? sums[n] - melted : sums[n]
      if (kept > 0.02) data[s + KEPT[n]] = Math.max(data[s + KEPT[n]], clamp(kept + rough * Math.min(1, kept * 3), 0, 1))
    }
  }
}

export interface SavedGround {
  chunks: Record<string, [time: number, data: string]>
}

/** Sixteen levels, run-length encoded, as text. Untouched ground costs almost nothing. */
function pack(d: Uint8Array): string {
  let out = ''
  // Channels are kept apart so runs stay long.
  for (let c = 0; c < PER; c++) {
    let run = 0
    let last = -1
    const flush = () => {
      if (run > 0) out += String.fromCharCode(65 + last) + (run > 1 ? run.toString(36) : '') + (run > 1 ? '.' : '')
    }
    for (let k = c; k < d.length; k += PER) {
      const v = d[k] >> 4
      if (v === last) run++
      else {
        flush()
        last = v
        run = 1
      }
    }
    flush()
    out += '/'
  }
  return out
}
function unpack(text: string, size: number): Uint8Array {
  const d = new Uint8Array(size)
  const parts = text.split('/')
  for (let c = 0; c < PER; c++) {
    let k = c
    for (const m of (parts[c] ?? '').matchAll(/([A-P])(?:([0-9a-z]+)\.)?/g)) {
      const v = m[1].charCodeAt(0) - 65
      for (let n = m[2] ? Number.parseInt(m[2], 36) : 1; n > 0 && k < size; n--, k += PER) d[k] = v * 17
    }
  }
  return d
}
