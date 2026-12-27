import { deflateSync } from 'node:zlib'
import { Matrix4, type Quaternion, Vector3 } from 'three'

/**
 * A tiny software renderer for previews: posed meshes to a PNG in well under a
 * second, with no browser or GPU. It shows shape, pose, and color. Judge
 * materials with `pnpm shot` instead.
 */
export interface RasterMesh {
  position: ArrayLike<number>
  normal: ArrayLike<number>
  color: ArrayLike<number>
  index: ArrayLike<number>
  /** Per vertex, 0..1. */
  ao?: ArrayLike<number>
  /** Drawn on the surface, at a place found by blending `at` between the corners. */
  paint?: { at: ArrayLike<number>; draw: (x: number, y: number, z: number, rgb: number[]) => void }
}

/** Paint surfaces seen from behind in magenta. A GPU would leave holes there. */
export const debug = { backs: false }

export interface Shot {
  from: [number, number, number]
  at: [number, number, number]
  fov?: number
  light?: [number, number, number]
}

const SS = 2

export class Raster {
  readonly w: number
  readonly h: number
  private readonly rgb: Float32Array
  private readonly depth: Float32Array

  constructor(w: number, h: number, background: [number, number, number] = [0.62, 0.68, 0.74]) {
    this.w = w * SS
    this.h = h * SS
    this.rgb = new Float32Array(this.w * this.h * 3)
    this.depth = new Float32Array(this.w * this.h).fill(Infinity)
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        for (let c = 0; c < 3; c++) this.rgb[(y * this.w + x) * 3 + c] = background[c] * (1.05 - (0.35 * y) / this.h)
  }

  /** Draw into a cell given in output pixels. */
  draw(meshes: RasterMesh[], shot: Shot, cell: [number, number, number, number]) {
    const [cx, cy, cw, ch] = cell.map((v) => v * SS)
    const view = new Matrix4().lookAt(new Vector3(...shot.from), new Vector3(...shot.at), new Vector3(0, 1, 0))
    view.setPosition(...shot.from)
    view.invert()
    const f = 1 / Math.tan((((shot.fov ?? 28) / 2) * Math.PI) / 180)
    const L = new Vector3(...(shot.light ?? [-0.45, 0.75, -0.6])).normalize()
    const eye = new Vector3(...shot.from)
    const e = view.elements
    const tint = [0, 0, 0]
    for (const m of meshes) {
      const n = m.position.length / 3
      const sx = new Float32Array(n)
      const sy = new Float32Array(n)
      const sz = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        const x = m.position[i * 3]
        const y = m.position[i * 3 + 1]
        const z = m.position[i * 3 + 2]
        const vx = e[0] * x + e[4] * y + e[8] * z + e[12]
        const vy = e[1] * x + e[5] * y + e[9] * z + e[13]
        const vz = -(e[2] * x + e[6] * y + e[10] * z + e[14])
        sz[i] = vz
        sx[i] = cx + cw / 2 + ((vx * f) / vz) * (ch / 2)
        sy[i] = cy + ch / 2 - ((vy * f) / vz) * (ch / 2)
      }
      const nx = m.normal
      for (let t = 0; t < m.index.length; t += 3) {
        const a = m.index[t]
        const b = m.index[t + 1]
        const c = m.index[t + 2]
        if (sz[a] < 0.05 || sz[b] < 0.05 || sz[c] < 0.05) continue
        const area = (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sx[c] - sx[a]) * (sy[b] - sy[a])
        if (Math.abs(area) < 1e-9) continue
        // Screen y points down, so front faces wind negative.
        const side = area < 0 ? 1 : -1
        const x0 = Math.max(cx, Math.floor(Math.min(sx[a], sx[b], sx[c])))
        const x1 = Math.min(cx + cw - 1, Math.ceil(Math.max(sx[a], sx[b], sx[c])))
        const y0 = Math.max(cy, Math.floor(Math.min(sy[a], sy[b], sy[c])))
        const y1 = Math.min(cy + ch - 1, Math.ceil(Math.max(sy[a], sy[b], sy[c])))
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const px = x + 0.5
            const py = y + 0.5
            const w0 = ((sx[b] - px) * (sy[c] - py) - (sx[c] - px) * (sy[b] - py)) / area
            const w1 = ((sx[c] - px) * (sy[a] - py) - (sx[a] - px) * (sy[c] - py)) / area
            const w2 = 1 - w0 - w1
            if (w0 < 0 || w1 < 0 || w2 < 0) continue
            const z = 1 / (w0 / sz[a] + w1 / sz[b] + w2 / sz[c])
            const at = y * this.w + x
            if (z >= this.depth[at]) continue
            this.depth[at] = z
            const at3 = (k: ArrayLike<number>, o: number) => w0 * k[a * 3 + o] + w1 * k[b * 3 + o] + w2 * k[c * 3 + o]
            let nX = at3(nx, 0) * side
            let nY = at3(nx, 1) * side
            let nZ = at3(nx, 2) * side
            const l = Math.hypot(nX, nY, nZ) || 1
            nX /= l
            nY /= l
            nZ /= l
            const d = nX * L.x + nY * L.y + nZ * L.z
            const lit = Math.max(0, Math.min(1, (d + 0.08) / 0.3)) * 0.62
            const sky = 0.3 + 0.14 * nY
            const ao = m.ao ? w0 * m.ao[a] + w1 * m.ao[b] + w2 * m.ao[c] : 1
            const wx = at3(m.position, 0)
            const wy = at3(m.position, 1)
            const wz = at3(m.position, 2)
            const v = Math.hypot(eye.x - wx, eye.y - wy, eye.z - wz)
            const facing = Math.abs((nX * (eye.x - wx) + nY * (eye.y - wy) + nZ * (eye.z - wz)) / v)
            const rim = (1 - facing) ** 4 * 0.25
            const k = (lit + sky * ao) * 1.15
            if (debug.backs && side < 0) {
              this.rgb[at * 3] = k
              this.rgb[at * 3 + 1] = 0
              this.rgb[at * 3 + 2] = k
              continue
            }
            tint[0] = at3(m.color, 0)
            tint[1] = at3(m.color, 1)
            tint[2] = at3(m.color, 2)
            m.paint?.draw(at3(m.paint.at, 0), at3(m.paint.at, 1), at3(m.paint.at, 2), tint)
            for (let o = 0; o < 3; o++) this.rgb[at * 3 + o] = tint[o] * k * (o === 2 ? 1.04 : 1) + rim * 0.5
          }
      }
    }
  }

  png(): Buffer {
    const W = this.w / SS
    const H = this.h / SS
    const raw = Buffer.alloc((W * 3 + 1) * H)
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++)
        for (let c = 0; c < 3; c++) {
          let s = 0
          for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) s += Math.min(1, this.rgb[((y * SS + j) * this.w + x * SS + i) * 3 + c])
          s /= SS * SS
          raw[y * (W * 3 + 1) + 1 + x * 3 + c] = Math.round((s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055) * 255)
        }
    }
    const chunk = (type: string, body: Buffer) => {
      const out = Buffer.alloc(12 + body.length)
      out.writeUInt32BE(body.length, 0)
      out.write(type, 4, 'latin1')
      body.copy(out, 8)
      out.writeUInt32BE(crc(out.subarray(4, 8 + body.length)), 8 + body.length)
      return out
    }
    const head = Buffer.alloc(13)
    head.writeUInt32BE(W, 0)
    head.writeUInt32BE(H, 4)
    head.set([8, 2, 0, 0, 0], 8)
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', head),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ])
  }
}

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (b: Buffer) => {
  let c = 0xffffffff
  for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** A block, for floors, weapons, and markers. */
export function box(
  at: Vector3,
  q: Quaternion,
  lo: [number, number, number],
  hi: [number, number, number],
  color: [number, number, number],
): RasterMesh {
  const position: number[] = []
  const normal: number[] = []
  const tint: number[] = []
  const index: number[] = []
  const v = new Vector3()
  for (let a = 0; a < 3; a++)
    for (const s of [0, 1]) {
      const b = (a + 1) % 3
      const c = (a + 2) % 3
      const n0 = position.length / 3
      for (const [i, j] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        const e = [0, 0, 0]
        e[a] = s ? hi[a] : lo[a]
        e[b] = i ? hi[b] : lo[b]
        e[c] = j ? hi[c] : lo[c]
        v.fromArray(e).applyQuaternion(q).add(at)
        position.push(v.x, v.y, v.z)
        const n = [0, 0, 0]
        n[a] = s ? 1 : -1
        v.fromArray(n).applyQuaternion(q)
        normal.push(v.x, v.y, v.z)
        tint.push(...color)
      }
      index.push(n0, n0 + 1, n0 + 2, n0, n0 + 2, n0 + 3)
    }
  return {
    position: Float32Array.from(position),
    normal: Float32Array.from(normal),
    color: Float32Array.from(tint),
    index,
    ao: position.filter((_, i) => i % 3 === 0).map(() => 1),
  } as unknown as RasterMesh
}
