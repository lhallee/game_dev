import { hash01, hypot } from '@gf/core'
import { type ConvexSolid, OUTER } from '@gf/physics'
import { BufferAttribute, BufferGeometry, Matrix4, Quaternion, Vector3 } from 'three'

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
  /** Make room for this many vertices. True if its arrays are new ones now. */
  reserve(n: number): boolean {
    if (n <= this.room) return false
    this.room = Math.max(n, this.room * 2)
    for (const c of this.channels) {
      const next = c.make(this.room * c.size)
      const old = this.arrays.get(c.name)
      if (old) next.set(old as any)
      this.arrays.set(c.name, next)
    }
    return true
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
  private readonly balls = new Map<number, Float32Array>()
  private readonly tints = new Map<number, number[]>()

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
   *
   * A thatched roof is nine thousand triangles, and each of its chunks looks at
   * them all. So the planes move into the mesh's coordinates, and nothing else
   * is worked out for a triangle that turns out to lie elsewhere.
   */
  cut(part: number, solid: ConvexSolid, center: Vector3, place: { position: Vector3; quaternion: Quaternion }, out: Block) {
    const from = this.starts[part]
    const to = this.starts[part + 1]
    if (from === to) return
    const { corners } = this
    const pos = this.geometry.attributes.position.array
    let planes = 0
    for (const f of solid.faces) {
      if (f.tag === OUTER) continue
      tmp.set(f.nx, f.ny, f.nz).applyQuaternion(place.quaternion)
      tmp.toArray(cuts, planes * 4)
      cuts[planes++ * 4 + 3] = f.d + tmp.dot(place.position)
    }
    this.lanes(out)
    back.makeRotationFromQuaternion(turn.copy(place.quaternion).invert())
    shift.copy(place.position).applyMatrix4(back).add(center)
    const balls = this.ballsOf(part)
    const ends = planes * 4
    // This runs for every triangle and every plane, so it's written to be quick before it has been compiled, too.
    for (let i = from; i < to; i++) {
      const o = (i - from) * 4
      const x = balls[o]
      const y = balls[o + 1]
      const z = balls[o + 2]
      const r = balls[o + 3]
      // Zero while nothing has cut it, and after that the corners of what's left.
      let n = 0
      let inside = true
      for (let p = 0; p < ends; p += 4) {
        const nx = cuts[p]
        const ny = cuts[p + 1]
        const nz = cuts[p + 2]
        const d = cuts[p + 3]
        const far = x * nx + y * ny + z * nz - d
        if (far < -r) continue
        if (far > r) {
          inside = false
          break
        }
        const a = corners[i * 3] * 3
        const b = corners[i * 3 + 1] * 3
        const c = corners[i * 3 + 2] * 3
        const da = pos[a] * nx + pos[a + 1] * ny + pos[a + 2] * nz - d
        const db = pos[b] * nx + pos[b + 1] * ny + pos[b + 2] * nz - d
        const dc = pos[c] * nx + pos[c + 1] * ny + pos[c + 2] * nz - d
        if (da <= EPS && db <= EPS && dc <= EPS) continue
        if (da > -EPS && db > -EPS && dc > -EPS) {
          inside = false
          break
        }
        if (n === 0) {
          // Corners as shares of the three original ones, which makes clipping and blending the same few multiplications.
          poly.fill(0, 0, 9)
          poly[0] = poly[4] = poly[8] = 1
          n = 3
        }
        n = clipShares(n, da, db, dc)
        if (n < 3) {
          inside = false
          break
        }
      }
      if (!inside) continue
      if (out.reserve(out.count + Math.max(1, n - 2) * 3)) this.lanes(out)
      const t = i * 3
      if (n === 0) {
        copy(out.count++, corners[t])
        copy(out.count++, corners[t + 1])
        copy(out.count++, corners[t + 2])
      }
      for (let k = 1; k < n - 1; k++) {
        blend(out.count++, corners, t, 0)
        blend(out.count++, corners, t, k)
        blend(out.count++, corners, t, k + 1)
      }
    }
  }

  /** A ball around each triangle of a part: its middle, and how far that is from the corners. Most triangles need no closer look. */
  private ballsOf(part: number): Float32Array {
    let out = this.balls.get(part)
    if (out) return out
    const { corners } = this
    const from = this.starts[part]
    const n = this.starts[part + 1] - from
    const pos = this.geometry.attributes.position.array
    this.balls.set(part, (out = new Float32Array(n * 4)))
    for (let i = 0; i < n; i++) {
      const a = corners[(from + i) * 3] * 3
      const b = corners[(from + i) * 3 + 1] * 3
      const c = corners[(from + i) * 3 + 2] * 3
      const x = (pos[a] + pos[b] + pos[c]) / 3
      const y = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3
      const z = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3
      const r = Math.max(
        hypot(pos[a] - x, pos[a + 1] - y, pos[a + 2] - z),
        hypot(pos[b] - x, pos[b + 1] - y, pos[b + 2] - z),
        hypot(pos[c] - x, pos[c + 1] - y, pos[c + 2] - z),
      )
      out[i * 4] = x
      out[i * 4 + 1] = y
      out[i * 4 + 2] = z
      // A little larger, since these numbers are rounded.
      out[i * 4 + 3] = r + 1e-4
    }
    return out
  }

  /** Line up where each of a block's numbers comes from. */
  private lanes(out: Block) {
    laneCount = 0
    for (const c of out.channels) {
      const from = this.geometry.attributes[c.name]?.array as Numbers | undefined
      if (!from) continue
      const to = out.arrays.get(c.name) as Numbers
      const lane = (lanes[laneCount++] ??= { from, to, size: 0, how: 'blend' })
      lane.from = from
      lane.to = to
      lane.size = c.size
      // Numbers that name something, such as a surface, can't be blended.
      const names = !c.normalized && !(to instanceof Float32Array)
      lane.how = c.name === 'position' || c.name === 'normal' ? c.name : names ? 'first' : 'blend'
    }
  }

  /** Average of a part's color channel, or white. */
  tint(part: number, out: number[]) {
    const known = this.tints.get(part)
    if (known) {
      for (let e = 0; e < 3; e++) out[e] = known[e]
      return
    }
    const a = this.geometry.attributes.tint as BufferAttribute | undefined
    out[0] = out[1] = out[2] = 255
    const from = this.starts[part] * 3
    const to = this.starts[part + 1] * 3
    if (!a || from === to) return
    out[0] = out[1] = out[2] = 0
    for (let i = from; i < to; i++) for (let e = 0; e < 3; e++) out[e] += a.array[this.corners[i] * 4 + e] / (to - from)
    this.tints.set(part, [out[0], out[1], out[2]])
  }
}

const EPS = 1e-6
const tmp = new Vector3()
const turn = new Quaternion()
const back = new Matrix4()
const shift = new Vector3()
/** Planes that cut, four numbers each: which way they face, and how far out they are. */
const cuts = new Float64Array(4 * 256)
let poly = new Float64Array(3 * 64)
let next = new Float64Array(3 * 64)

interface Lane {
  from: Numbers
  to: Numbers
  size: number
  how: 'position' | 'normal' | 'first' | 'blend'
}
const lanes: Lane[] = []
let laneCount = 0

/** Write a corner of the mesh as it is. */
function copy(at: number, i: number) {
  for (let l = 0; l < laneCount; l++) {
    const { from, to, size, how } = lanes[l]
    const o = at * size
    const s = i * size
    if (how === 'position') place(to, o, from[s], from[s + 1], from[s + 2])
    else if (how === 'normal') face(to, o, from[s], from[s + 1], from[s + 2])
    else for (let e = 0; e < size; e++) to[o + e] = from[s + e]
  }
}

/** Write a corner of what's left of a triangle, as a mix of the three it started with. */
function blend(at: number, corners: Uint32Array, t: number, j: number) {
  const u = poly[j * 3]
  const v = poly[j * 3 + 1]
  const w = poly[j * 3 + 2]
  for (let l = 0; l < laneCount; l++) {
    const { from, to, size, how } = lanes[l]
    const o = at * size
    const a = corners[t] * size
    const b = corners[t + 1] * size
    const c = corners[t + 2] * size
    if (how === 'first') for (let e = 0; e < size; e++) to[o + e] = from[a + e]
    else if (how === 'blend') for (let e = 0; e < size; e++) to[o + e] = from[a + e] * u + from[b + e] * v + from[c + e] * w
    else {
      const x = from[a] * u + from[b] * v + from[c] * w
      const y = from[a + 1] * u + from[b + 1] * v + from[c + 1] * w
      const z = from[a + 2] * u + from[b + 2] * v + from[c + 2] * w
      if (how === 'position') place(to, o, x, y, z)
      else face(to, o, x, y, z)
    }
  }
}

function place(to: Numbers, o: number, x: number, y: number, z: number) {
  const m = back.elements
  to[o] = m[0] * x + m[4] * y + m[8] * z - shift.x
  to[o + 1] = m[1] * x + m[5] * y + m[9] * z - shift.y
  to[o + 2] = m[2] * x + m[6] * y + m[10] * z - shift.z
}

function face(to: Numbers, o: number, x: number, y: number, z: number) {
  const m = back.elements
  const k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
  to[o] = (m[0] * x + m[4] * y + m[8] * z) * k
  to[o + 1] = (m[1] * x + m[5] * y + m[9] * z) * k
  to[o + 2] = (m[2] * x + m[6] * y + m[10] * z) * k
}

/** Cut the current polygon where a plane's distance, given at the three original corners, turns positive. */
function clipShares(n: number, da: number, db: number, dc: number): number {
  let kept = 0
  let m = 0
  for (let i = 0; i < n; i++) {
    const a = i * 3
    const b = i + 1 === n ? 0 : a + 3
    const ka = poly[a] * da + poly[a + 1] * db + poly[a + 2] * dc
    const kb = poly[b] * da + poly[b + 1] * db + poly[b + 2] * dc
    if (ka <= 0) {
      next[m] = poly[a]
      next[m + 1] = poly[a + 1]
      next[m + 2] = poly[a + 2]
      m += 3
      kept++
    }
    if (ka > 0 !== kb > 0) {
      const t = ka / (ka - kb)
      next[m] = poly[a] + (poly[b] - poly[a]) * t
      next[m + 1] = poly[a + 1] + (poly[b + 1] - poly[a + 1]) * t
      next[m + 2] = poly[a + 2] + (poly[b + 2] - poly[a + 2]) * t
      m += 3
      kept++
    }
  }
  const spare = poly
  poly = next
  next = spare
  return kept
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
  faces(out)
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
      if (out.reserve(out.count + (n - 2) * 3)) faces(out)
      for (let i = 1; i < n - 1; i++) facet(out, rim[0], rim[i], rim[i + 1], slot, look, tone, 0.5, 0.5, 0.5)
      continue
    }
    // A ring of points pushed in and out breaks the flat cut into facets, like a real fracture.
    const h = (k: number) => hash01(number, k, seed) - 0.5
    for (let i = 0; i < n; i++)
      ring[i].lerpVectors(rim[i], mid, 0.34 + 0.3 * (h(i) + 0.5)).addScaledVector(nf, h(i + 70) * 2 * amp - amp * 0.3)
    mid.addScaledVector(nf, h(140) * 2 * amp - amp * 0.4)
    if (out.reserve(out.count + n * 9)) faces(out)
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
let P: Numbers
let N: Numbers
let U: Numbers
let S: Numbers
let T: Numbers
let L: Numbers

/** Where a block keeps what a facet writes. */
function faces(out: Block) {
  const of = (name: string) => out.arrays.get(name) as Numbers
  P = of('position')
  N = of('normal')
  U = of('uv')
  S = of('shade')
  T = of('tint')
  L = of('slot')
}

/** One triangle of a break. The numbers at the end say how worn each corner is. */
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
  corner(out.count++, a, slot, look, tone, wa)
  corner(out.count++, b, slot, look, tone, wb)
  corner(out.count++, c, slot, look, tone, wc)
}

function corner(i: number, p: Vector3, slot: number, look: Inside, tone: number, wear: number) {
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
    for (let k = 0; k < 3; k++) tmp.add(ab.fromBufferAttribute(pos, t + k))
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
