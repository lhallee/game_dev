import { clamp } from '@gf/core'
import { deflateSync, inflateSync } from 'fflate'
import type { FetchBytes } from './fetcher.ts'
import { type GroundTile, SHORE_LIMIT } from './ground.ts'
import { mercToGeo, pixelSize, TILE } from './mercator.ts'
import type { StreamBlock } from './streams.ts'

/** What `pnpm world bake` wrote, from the pack's `index.json`. */
export interface PackInfo {
  format: 1
  name: string
  /** The year its ground was made for. */
  year: number
  /** Ids of the era packs that shaped it. */
  eras: string[]
  /** Zoom levels of ground, finest first. */
  zooms: number[]
  /** Zoom levels of heights, finest first. Empty when heights are streamed. */
  heights: number[]
  /** Files that exist, as `zoom/x-y`. Each holds up to 4 by 4 map tiles. */
  files: string[]
  /** Roads, already laid. `key` names the stretch, and points are longitude and latitude in turn. */
  roads: { key: string; width: number; kind: number; points: number[] }[]
  /** Show these to players, for example in the credits screen. */
  credits: string[]
}

export type PackEntry =
  | { type: 'ground'; tile: GroundTile }
  | { type: 'streams'; block: StreamBlock }
  | { type: 'heights'; z: number; x: number; y: number; heights: Float32Array }

/** Map tiles per file, along each side. */
const SIDE = 4
const MAGIC = 0x504c4647 // "GFLP"
/** Heights are stored in steps of this many meters. */
const HEIGHT_STEP = 0.25

/** The file that holds a map tile. Stream blocks are two tiles wide. */
export const fileOf = (z: number, x: number, y: number) => `${z}/${Math.floor(x / SIDE)}-${Math.floor(y / SIDE)}`

interface Header {
  t: 'g' | 's' | 'h'
  z: number
  x: number
  y: number
  /** Bytes. */
  n: number
  /** Points and lines in a stream block. */
  p?: number
  l?: number
}

/** Group entries into files. Returns each file's name and bytes. */
export function writePack(entries: PackEntry[]): Map<string, Uint8Array> {
  const groups = new Map<string, { head: Header; body: Uint8Array }[]>()
  for (const e of entries) {
    const at = e.type === 'ground' ? e.tile : e.type === 'streams' ? e.block : e
    const span = e.type === 'streams' ? 2 : 1
    const name = fileOf(at.z, at.x * span, at.y * span)
    const raw = e.type === 'ground' ? packGround(e.tile) : e.type === 'streams' ? packStreams(e.block) : packHeights(e.heights)
    const body = deflateSync(raw, { level: 9, mem: 9 })
    const head: Header = { t: e.type[0] as Header['t'], z: at.z, x: at.x, y: at.y, n: body.length }
    if (e.type === 'streams') Object.assign(head, { p: e.block.width.length, l: e.block.starts.length })
    const group = groups.get(name)
    if (group) group.push({ head, body })
    else groups.set(name, [{ head, body }])
  }
  const files = new Map<string, Uint8Array>()
  for (const [name, group] of groups) {
    const head = new TextEncoder().encode(JSON.stringify(group.map((g) => g.head)))
    const out = new Uint8Array(8 + head.length + group.reduce((sum, g) => sum + g.body.length, 0))
    const view = new DataView(out.buffer)
    view.setUint32(0, MAGIC, true)
    view.setUint32(4, head.length, true)
    out.set(head, 8)
    let at = 8 + head.length
    for (const g of group) {
      out.set(g.body, at)
      at += g.body.length
    }
    files.set(name, out)
  }
  return files
}

/** Ground baked ahead of time, read from a folder on a web server or disk. Files load only when needed. */
export class LandPack {
  readonly info: PackInfo
  private readonly base: string
  private readonly fetch: FetchBytes
  private readonly known: Set<string>
  private readonly files = new Map<string, Promise<Map<string, { head: Header; body: Uint8Array }>>>()

  private constructor(base: string, info: PackInfo, fetch: FetchBytes) {
    this.base = base
    this.info = info
    this.fetch = fetch
    this.known = new Set(info.files)
  }

  static async open(folder: string, fetch: FetchBytes): Promise<LandPack> {
    const base = folder.endsWith('/') ? folder : `${folder}/`
    const bytes = await fetch(`${base}index.json`)
    if (!bytes) throw new Error(`No baked land at ${base}. Run "pnpm world bake" and put its folder in the game's public directory.`)
    const text = new TextDecoder().decode(bytes)
    // A development server answers missing files with a web page.
    if (!text.startsWith('{')) throw new Error(`${base}index.json isn't a land pack. Check the path, or bake it with "pnpm world bake".`)
    const info = JSON.parse(text) as PackInfo
    if (info.format !== 1)
      throw new Error(`The land pack at ${base} has format ${info.format}, but this version reads format 1. Bake it again.`)
    return new LandPack(base, info, fetch)
  }

  async ground(z: number, x: number, y: number): Promise<GroundTile | null> {
    const e = await this.entry('g', z, x, y, 1)
    return e && unpackGround(inflateSync(e.body), z, x, y)
  }

  async streams(z: number, x: number, y: number): Promise<StreamBlock | null> {
    const e = await this.entry('s', z, x, y, 2)
    return e && unpackStreams(inflateSync(e.body), z, x, y, e.head.p ?? 0, e.head.l ?? 1)
  }

  async heights(z: number, x: number, y: number): Promise<Float32Array | null> {
    const e = await this.entry('h', z, x, y, 1)
    return e && unpackHeights(inflateSync(e.body))
  }

  async hasHeights(z: number, x: number, y: number): Promise<boolean> {
    return (await this.entry('h', z, x, y, 1)) !== null
  }

  private async entry(t: Header['t'], z: number, x: number, y: number, span: number) {
    const name = fileOf(z, x * span, y * span)
    if (!this.known.has(name)) return null
    let file = this.files.get(name)
    if (!file) {
      if (this.files.size > 24) this.files.delete(this.files.keys().next().value as string)
      this.files.set(name, (file = this.load(name)))
      file.catch(() => this.files.delete(name))
    }
    return (await file).get(`${t}${x},${y}`) ?? null
  }

  private async load(name: string) {
    const bytes = await this.fetch(`${this.base}${name}.bin`)
    if (!bytes) throw new Error(`The land pack at ${this.base} is missing ${name}.bin. Copy the whole folder, or bake it again.`)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (bytes.length < 8 || view.getUint32(0, true) !== MAGIC) throw new Error(`${this.base}${name}.bin is damaged. Bake the pack again.`)
    const length = view.getUint32(4, true)
    const heads = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length))) as Header[]
    const out = new Map<string, { head: Header; body: Uint8Array }>()
    let at = 8 + length
    for (const head of heads) {
      out.set(`${head.t}${head.x},${head.y}`, { head, body: bytes.subarray(at, at + head.n) })
      at += head.n
    }
    return out
  }
}

// --- one tile of ground ---

const P = TILE * TILE
/** Distances get coarser the farther the shore is: 10 cm at the waterline, 5 m at a hundred meters. */
const CURVE = 127 / Math.log1p(SHORE_LIMIT / 2)

export function packGround(t: GroundTile): Uint8Array {
  const out = new Uint8Array(P * 10)
  const shore = new Uint8Array(P)
  for (let i = 0; i < P; i++) {
    const d = t.shore[i] / 4
    // Zero is on the water's side, so nothing may round across the waterline.
    const c = Math.round(Math.log1p(Math.abs(d) / 2) * CURVE)
    shore[i] = d < 0 ? 256 - Math.max(1, c) : c
  }
  // Nobody asks what the shore is like where there is none, and soil isn't wet to the meter. Leaving that out saves a third.
  const inland = (320 + 3 * pixelSize(t.z, mercToGeo(0.5, (t.y + 0.5) / 2 ** t.z).lat)) * 4
  const nearShore = (a: Uint8Array, per: number) => Uint8Array.from(a, (v, i) => (t.shore[i] > inland ? 0 : Math.round(v / per)))
  const wet = Uint8Array.from(t.wet, (_, i) => {
    const k = i - (i % 2) - (i & TILE)
    return Math.round((t.wet[k] + t.wet[k + 1] + t.wet[k + TILE] + t.wet[k + TILE + 1]) / 68)
  })
  const delta = Int16Array.from(t.delta, (v) => Math.round(v / 2) * 2)
  const planes = [
    predict(shore),
    predict(Uint8Array.from(t.level, (v) => v & 255)),
    predict(Uint8Array.from(t.level, (v) => v >> 8)),
    predict(Uint8Array.from(delta, (v) => v & 255)),
    predict(Uint8Array.from(delta, (v) => (v >> 8) & 255)),
    t.kind,
    Uint8Array.from(t.trees, (v) => Math.round(v / 17)),
    predict(wet),
    predict(nearShore(t.bed, 8.226)),
    nearShore(t.edge, 1),
  ]
  for (const [i, p] of planes.entries()) out.set(p, i * P)
  return out
}

export function unpackGround(raw: Uint8Array, z: number, x: number, y: number): GroundTile {
  const plane = (i: number) => raw.subarray(i * P, (i + 1) * P)
  const t: GroundTile = {
    z,
    x,
    y,
    shore: new Int16Array(P),
    level: new Uint16Array(P),
    delta: new Int16Array(P),
    kind: plane(5).slice(),
    trees: Uint8Array.from(plane(6), (v) => v * 17),
    wet: Uint8Array.from(restore(plane(7)), (v) => v * 17),
    bed: Uint8Array.from(restore(plane(8)), (v) => Math.round(v * 8.226)),
    edge: plane(9).slice(),
  }
  const [shore, l0, l1, d0, d1] = [0, 1, 2, 3, 4].map((i) => restore(plane(i)))
  for (let i = 0; i < P; i++) {
    const c = shore[i] > 127 ? shore[i] - 256 : shore[i]
    const d = Math.expm1(Math.abs(c) / CURVE) * 8
    t.shore[i] = c < 0 ? -Math.round(d) : Math.round(d)
    t.level[i] = l0[i] | (l1[i] << 8)
    t.delta[i] = ((d0[i] | (d1[i] << 8)) << 16) >> 16
  }
  return t
}

/** Store each value as its difference from a guess made from its neighbors, which squeezes smooth grids to almost nothing. */
function predict(a: Uint8Array): Uint8Array {
  const out = new Uint8Array(P)
  for (let y = 0, i = 0; y < TILE; y++) for (let x = 0; x < TILE; x++, i++) out[i] = a[i] - guess(a, i, x, y)
  return out
}
function restore(a: Uint8Array): Uint8Array {
  const out = new Uint8Array(P)
  for (let y = 0, i = 0; y < TILE; y++) for (let x = 0; x < TILE; x++, i++) out[i] = a[i] + guess(out, i, x, y)
  return out
}
const guess = (a: Uint8Array, i: number, x: number, y: number) =>
  y === 0 ? (x === 0 ? 0 : a[i - 1]) : x === 0 ? a[i - TILE] : a[i - 1] + a[i - TILE] - a[i - TILE - 1]

// --- heights ---

export function packHeights(h: Float32Array): Uint8Array {
  const out = new Uint8Array(P * 2)
  const q = Int32Array.from(h, (v) => clamp(Math.round(v / HEIGHT_STEP), -32000, 32000))
  for (let y = 0, i = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++, i++) {
      const g = y === 0 ? (x === 0 ? 0 : q[i - 1]) : x === 0 ? q[i - TILE] : q[i - 1] + q[i - TILE] - q[i - TILE - 1]
      const d = q[i] - g
      // Small steps up and down alternate as small numbers.
      const s = ((d << 1) ^ (d >> 31)) & 65535
      out[i] = s & 255
      out[i + P] = s >> 8
    }
  return out
}

export function unpackHeights(raw: Uint8Array): Float32Array {
  const q = new Int32Array(P)
  for (let y = 0, i = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++, i++) {
      const g = y === 0 ? (x === 0 ? 0 : q[i - 1]) : x === 0 ? q[i - TILE] : q[i - 1] + q[i - TILE] - q[i - TILE - 1]
      const s = raw[i] | (raw[i + P] << 8)
      q[i] = (((s >>> 1) ^ -(s & 1)) + g) | 0
    }
  return Float32Array.from(q, (v) => v * HEIGHT_STEP)
}

// --- streams ---

/** Points are stored to about 20 cm, water to 1 cm, widths to 3%. */
const GRAIN = 32768
const WIDER = Math.log(1.03)

export function packStreams(b: StreamBlock): Uint8Array {
  const out: number[] = []
  const put = (v: number) => {
    let n = v < 0 ? -v * 2 - 1 : v * 2
    while (n > 127) {
      out.push((n & 127) | 128)
      n = Math.floor(n / 128)
    }
    out.push(n)
  }
  for (let l = 1; l < b.starts.length; l++) put(b.starts[l] - b.starts[l - 1])
  for (const pick of [
    (i: number) => b.at[i * 2] * GRAIN,
    (i: number) => b.at[i * 2 + 1] * GRAIN,
    (i: number) => b.level[i] * 100,
    (i: number) => Math.log(Math.max(0.1, b.width[i])) / WIDER,
  ]) {
    let last = 0
    for (let i = 0; i < b.width.length; i++) {
      const v = Math.round(pick(i))
      put(v - last)
      last = v
    }
  }
  return Uint8Array.from(out)
}

export function unpackStreams(raw: Uint8Array, z: number, x: number, y: number, points: number, starts: number): StreamBlock {
  let at = 0
  const next = () => {
    let v = 0
    let scale = 1
    let byte: number
    do {
      byte = raw[at++]
      v += (byte & 127) * scale
      scale *= 128
    } while (byte > 127)
    return v % 2 ? -(v + 1) / 2 : v / 2
  }
  const b: StreamBlock = {
    z,
    x,
    y,
    starts: new Uint32Array(starts),
    at: new Float32Array(points * 2),
    width: new Float32Array(points),
    level: new Float32Array(points),
  }
  for (let l = 1; l < starts; l++) b.starts[l] = b.starts[l - 1] + next()
  const read = (set: (i: number, v: number) => void) => {
    let v = 0
    for (let i = 0; i < points; i++) set(i, (v += next()))
  }
  read((i, v) => (b.at[i * 2] = v / GRAIN))
  read((i, v) => (b.at[i * 2 + 1] = v / GRAIN))
  read((i, v) => (b.level[i] = v / 100))
  read((i, v) => (b.width[i] = Math.exp(v * WIDER)))
  return b
}
