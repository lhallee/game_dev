import { hash01 } from '@gf/core'
import { type ConvexSolid, OUTER } from '@gf/physics'
import { BufferAttribute, BufferGeometry, Quaternion, Vector3 } from 'three'

type Numbers = Float32Array | Uint8Array | Uint16Array | Uint32Array | Int8Array | Int16Array | Int32Array

/** One attribute of a vertex. */
export interface Channel {
  name: string
  size: number
  normalized: boolean
  make: (n: number) => Numbers
}

/** What generated models carry. Fresh break surfaces always use this. */
export const modelChannels: Channel[] = [
  { name: 'position', size: 3, normalized: false, make: (n) => new Float32Array(n) },
  { name: 'normal', size: 3, normalized: false, make: (n) => new Float32Array(n) },
  { name: 'uv', size: 2, normalized: false, make: (n) => new Float32Array(n) },
  { name: 'shade', size: 4, normalized: true, make: (n) => new Uint8Array(n) },
  { name: 'tint', size: 4, normalized: true, make: (n) => new Uint8Array(n) },
  { name: 'slot', size: 1, normalized: false, make: (n) => new Uint32Array(n) },
  { name: 'piece', size: 1, normalized: false, make: (n) => new Uint32Array(n) },
]

/** The channels of someone else's mesh, ready for its own pool. */
export function channelsOf(g: BufferGeometry): Channel[] {
  const out: Channel[] = []
  for (const [name, a] of Object.entries(g.attributes)) {
    if (name === 'piece' || name === 'layer') continue
    const Kind = (a as BufferAttribute).array.constructor as new (n: number) => Numbers
    out.push({ name, size: a.itemSize, normalized: a.normalized, make: (n) => new Kind(n) })
  }
  out.push(modelChannels[6])
  return out
}

/** A stretch of vertices under construction. Reused, so that breaking things makes no garbage. */
export class Block {
  readonly channels: Channel[]
  count = 0
  readonly arrays = new Map<string, Numbers>()
  private room = 0

  constructor(channels: Channel[]) {
    this.channels = channels
    this.reserve(2048)
  }
  reserve(n: number) {
    if (n <= this.room) return
    this.room = Math.max(n, this.room * 2)
    for (const c of this.channels) {
      const next = c.make(this.room * c.size)
      const old = this.arrays.get(c.name)
      if (old) next.set(old as any)
      this.arrays.set(c.name, next)
    }
  }
  /** A copy of what's in it, as geometry of its own. */
  toGeometry(): BufferGeometry {
    const g = new BufferGeometry()
    for (const c of this.channels)
      g.setAttribute(c.name, new BufferAttribute(this.arrays.get(c.name)?.slice(0, this.count * c.size) as Numbers, c.size, c.normalized))
    return g
  }
}

/** A mesh with its triangles sorted by the part they belong to. */
export class PartedMesh {
  readonly geometry: BufferGeometry
  /** Vertex numbers, three for each triangle, and where each part's begin. */
  private readonly corners: Uint32Array
  private readonly starts: Uint32Array

  /** `from` and `count` pick a stretch of its corners, for meshes with several materials. */
  constructor(geometry: BufferGeometry, parts: number, from = 0, count = Infinity) {
    this.geometry = geometry
    const { index } = geometry
    const owner = geometry.getAttribute('piece')
    const n = Math.floor(Math.min(count, (index ? index.count : geometry.getAttribute('position').count) - from) / 3)
    const corner = (i: number) => (index ? index.getX(from + i) : from + i)
    this.starts = new Uint32Array(parts + 1)
    for (let t = 0; t < n; t++) this.starts[Math.min(parts - 1, owner.getX(corner(t * 3))) + 1]++
    for (let i = 0; i < parts; i++) this.starts[i + 1] += this.starts[i]
    const next = this.starts.slice()
    this.corners = new Uint32Array(n * 3)
    for (let t = 0; t < n; t++) {
      const at = next[Math.min(parts - 1, owner.getX(corner(t * 3)))]++ * 3
      for (let k = 0; k < 3; k++) this.corners[at + k] = corner(t * 3 + k)
    }
  }

  triangles(part: number): number {
    return this.starts[part + 1] - this.starts[part]
  }

  /**
   * Add the part of the mesh that lies inside a chunk to a block, in the
   * chunk's own coordinates. Only fresh break planes cut, so detail that sticks
   * out of the collision shape stays on whichever chunk it belongs to.
   */
  cut(part: number, solid: ConvexSolid, center: Vector3, place: { position: Vector3; quaternion: Quaternion }, out: Block) {
    const from = this.starts[part]
    const to = this.starts[part + 1]
    if (from === to) return
    const planes: number[] = []
    for (const f of solid.faces) if (f.tag !== OUTER) planes.push(f.nx, f.ny, f.nz, f.d)
    const { attributes } = this.geometry
    const pos = attributes.position
    const nor = attributes.normal
    const back = turn.copy(place.quaternion).invert()
    for (let t = from; t < to; t++) {
      for (let k = 0; k < 3; k++) {
        const i = this.corners[t * 3 + k]
        tri[k].fromBufferAttribute(pos, i).sub(place.position).applyQuaternion(back)
        ids[k] = i
      }
      // Corners as shares of the three original ones, which makes clipping and blending the same few multiplications.
      let n = 3
      poly.fill(0, 0, 9)
      poly[0] = poly[4] = poly[8] = 1
      for (let p = 0; p < planes.length && n > 0; p += 4) {
        const [nx, ny, nz, d] = [planes[p], planes[p + 1], planes[p + 2], planes[p + 3]]
        const da = tri[0].x * nx + tri[0].y * ny + tri[0].z * nz - d
        const db = tri[1].x * nx + tri[1].y * ny + tri[1].z * nz - d
        const dc = tri[2].x * nx + tri[2].y * ny + tri[2].z * nz - d
        if (da <= EPS && db <= EPS && dc <= EPS) continue
        if (da > -EPS && db > -EPS && dc > -EPS) {
          n = 0
          break
        }
        n = clipShares(n, da, db, dc)
      }
      if (n < 3) continue
      out.reserve(out.count + (n - 2) * 3)
      for (let k = 1; k < n - 1; k++) for (const j of [0, k, k + 1]) this.put(out, center, back, nor, j)
    }
  }

  private put(out: Block, center: Vector3, back: Quaternion, nor: BufferAttribute | any, j: number) {
    const [u, v, w] = [poly[j * 3], poly[j * 3 + 1], poly[j * 3 + 2]]
    const at = out.count++
    for (const c of out.channels) {
      const a = out.arrays.get(c.name) as Numbers
      const o = at * c.size
      if (c.name === 'position') {
        a[o] = tri[0].x * u + tri[1].x * v + tri[2].x * w - center.x
        a[o + 1] = tri[0].y * u + tri[1].y * v + tri[2].y * w - center.y
        a[o + 2] = tri[0].z * u + tri[1].z * v + tri[2].z * w - center.z
        continue
      }
      if (c.name === 'normal') {
        tmp.set(0, 0, 0)
        for (let k = 0; k < 3; k++) tmp.addScaledVector(side.fromBufferAttribute(nor, ids[k]), poly[j * 3 + k])
        tmp.applyQuaternion(back).normalize()
        a[o] = tmp.x
        a[o + 1] = tmp.y
        a[o + 2] = tmp.z
        continue
      }
      const s = this.geometry.attributes[c.name] as BufferAttribute | undefined
      if (!s) continue
      const { array } = s
      const whole = !c.normalized && !(a instanceof Float32Array)
      for (let e = 0; e < c.size; e++) {
        // Numbers that name something, such as a surface, can't be blended.
        if (whole) a[o + e] = array[ids[0] * c.size + e]
        else a[o + e] = array[ids[0] * c.size + e] * u + array[ids[1] * c.size + e] * v + array[ids[2] * c.size + e] * w
      }
    }
  }

  /** Average of a part's color channel, or white. */
  tint(part: number, out: number[]) {
    const a = this.geometry.attributes.tint as BufferAttribute | undefined
    out[0] = out[1] = out[2] = 255
    const from = this.starts[part] * 3
    const to = this.starts[part + 1] * 3
    if (!a || from === to) return
    out[0] = out[1] = out[2] = 0
    for (let i = from; i < to; i++) for (let e = 0; e < 3; e++) out[e] += a.array[this.corners[i] * 4 + e] / (to - from)
  }
}

const EPS = 1e-6
const tri = [new Vector3(), new Vector3(), new Vector3()]
const ids = [0, 0, 0]
const tmp = new Vector3()
const side = new Vector3()
const turn = new Quaternion()
let poly = new Float64Array(3 * 64)
let next = new Float64Array(3 * 64)

/** Cut the current polygon where a plane's distance, given at the three original corners, turns positive. */
function clipShares(n: number, da: number, db: number, dc: number): number {
  let m = 0
  for (let i = 0; i < n; i++) {
    const a = i * 3
    const b = ((i + 1) % n) * 3
    const ka = poly[a] * da + poly[a + 1] * db + poly[a + 2] * dc
    const kb = poly[b] * da + poly[b + 1] * db + poly[b + 2] * dc
    if (ka <= 0) {
      next.set(poly.subarray(a, a + 3), m * 3)
      m++
    }
    if (ka > 0 !== kb > 0) {
      const t = ka / (ka - kb)
      for (let e = 0; e < 3; e++) next[m * 3 + e] = poly[a + e] + (poly[b + e] - poly[a + e]) * t
      m++
    }
  }
  const spare = poly
  poly = next
  next = spare
  return m
}

/** How the inside of a broken part looks. */
export interface Inside {
  /** Number of its surface in the shared stack, and of the one across the grain. */
  slot: number
  across: number
  /** Which way the grain runs, in the part's own axes. */
  grain: 0 | 1 | 2
  /** Unevenness of the break, 0..1. */
  rough: number
  tint: number[]
  /** Moves the pattern, so that no two parts look alike. */
  shift: [number, number]
  vary: number
}

const e1 = new Vector3()
const e2 = new Vector3()
const nf = new Vector3()
const mid = new Vector3()
const ring: Vector3[] = Array.from({ length: 64 }, () => new Vector3())
const rim: Vector3[] = Array.from({ length: 64 }, () => new Vector3())

/** Add the broken faces of a chunk to a block. With `all`, its original faces too, for parts that have no mesh of their own. */
export function capChunk(solid: ConvexSolid, center: Vector3, look: Inside, seed: number, out: Block, all = false) {
  let number = 0
  for (const f of solid.faces) {
    number++
    if (f.tag === OUTER && !all) continue
    const n = Math.min(64, f.loop.length / 3)
    nf.set(f.nx, f.ny, f.nz)
    const along = Math.abs(nf.getComponent(look.grain))
    // V runs along the grain, or down for stone.
    e2.set(0, 0, 0).setComponent(look.grain, 1)
    if (along > 0.9) e2.set(0, 0, 0).setComponent((look.grain + 1) % 3, 1)
    e2.addScaledVector(nf, -e2.dot(nf)).normalize()
    e1.crossVectors(e2, nf)
    mid.set(0, 0, 0)
    for (let i = 0; i < n; i++) mid.add(rim[i].fromArray(f.loop, i * 3).sub(center))
    mid.divideScalar(n)
    let reach = 0
    for (let i = 0; i < n; i++) reach = Math.max(reach, rim[i].distanceTo(mid))
    const slot = along > 0.75 ? look.across : look.slot
    const amp = Math.min(0.07, reach * 0.16) * look.rough
    const tone = (0.93 + 0.14 * hash01(number, seed, 3)) * 255
    if (amp < 0.004) {
      out.reserve(out.count + (n - 2) * 3)
      for (let i = 1; i < n - 1; i++) facet(out, rim[0], rim[i], rim[i + 1], slot, look, tone, 0.5, 0.5, 0.5)
      continue
    }
    // A ring of points pushed in and out breaks the flat cut into facets, like a real fracture.
    const h = (k: number) => hash01(number, k, seed) - 0.5
    for (let i = 0; i < n; i++)
      ring[i].lerpVectors(rim[i], mid, 0.34 + 0.3 * (h(i) + 0.5)).addScaledVector(nf, h(i + 70) * 2 * amp - amp * 0.3)
    mid.addScaledVector(nf, h(140) * 2 * amp - amp * 0.4)
    out.reserve(out.count + n * 9)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      facet(out, rim[i], rim[j], ring[j], slot, look, tone, 1, 1, 0)
      facet(out, rim[i], ring[j], ring[i], slot, look, tone, 1, 0, 0)
      facet(out, ring[i], ring[j], mid, slot, look, tone, 0, 0, 0)
    }
  }
}

const ab = new Vector3()
const ac = new Vector3()
const flat = new Vector3()

function facet(
  out: Block,
  a: Vector3,
  b: Vector3,
  c: Vector3,
  slot: number,
  look: Inside,
  tone: number,
  wa: number,
  wb: number,
  wc: number,
) {
  flat.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a))
  if (flat.lengthSq() < 1e-14) return
  flat.normalize()
  const P = out.arrays.get('position') as Float32Array
  const N = out.arrays.get('normal') as Float32Array
  const U = out.arrays.get('uv') as Float32Array
  const S = out.arrays.get('shade') as Uint8Array
  const T = out.arrays.get('tint') as Uint8Array
  const L = out.arrays.get('slot') as Uint32Array
  for (let k = 0; k < 3; k++) {
    const p = k === 0 ? a : k === 1 ? b : c
    const wear = k === 0 ? wa : k === 1 ? wb : wc
    const i = out.count++
    P[i * 3] = p.x
    P[i * 3 + 1] = p.y
    P[i * 3 + 2] = p.z
    N[i * 3] = flat.x
    N[i * 3 + 1] = flat.y
    N[i * 3 + 2] = flat.z
    U[i * 2] = p.dot(e1) + look.shift[0]
    U[i * 2 + 1] = p.dot(e2) + look.shift[1]
    S[i * 4] = 236
    S[i * 4 + 1] = wear * 190
    S[i * 4 + 2] = look.vary * 255
    S[i * 4 + 3] = 0
    for (let e = 0; e < 3; e++) T[i * 4 + e] = Math.min(255, (look.tint[e] * tone) / 255)
    T[i * 4 + 3] = 0
    L[i] = slot
  }
}

/** Give every triangle to the nearest part of a plan, for meshes that weren't made with one in mind. */
export function assignPieces(g: BufferGeometry, homes: Vector3[], inside: (part: number, p: Vector3) => number): BufferGeometry {
  if (homes.length === 1) {
    g.setAttribute('piece', new BufferAttribute(new Uint32Array(g.getAttribute('position').count), 1))
    return g
  }
  // Triangles may go to different parts, so they can't share corners.
  const flatGeometry = g.index ? g.toNonIndexed() : g
  const pos = flatGeometry.getAttribute('position')
  const owners = new Uint32Array(pos.count)
  for (let t = 0; t + 2 < pos.count; t += 3) {
    tmp.set(0, 0, 0)
    for (let k = 0; k < 3; k++) tmp.add(side.fromBufferAttribute(pos, t + k))
    tmp.divideScalar(3)
    let best = 0
    let low = Infinity
    for (let i = 0; i < homes.length; i++) {
      const d = inside(i, tmp)
      if (d < low) {
        low = d
        best = i
      }
    }
    owners.fill(best, t, t + 3)
  }
  flatGeometry.setAttribute('piece', new BufferAttribute(owners, 1))
  return flatGeometry
}
