import { clamp, hypot } from '@gf/core'
import * as THREE from 'three/webgpu'
import type { Environment } from './environment.ts'
import { type N, positionWorld, smoothstep, texture, uniform, vec2 } from './tsl.ts'

/** What the ground remembers at one spot. Everything is 0..1 except the push direction. */
export interface GroundState {
  /** Burning right now. */
  heat: number
  /** Scorched. Stays after the fire. */
  char: number
  frost: number
  wet: number
  /** Extra plant growth from magic. */
  growth: number
  /** Flattened by feet, bodies, and blasts. Clears snow and lays grass down. */
  press: number
  /** Which way flattened grass leans, -1..1 along world X and Z. */
  pushX: number
  pushZ: number
}
export type GroundChannel = keyof GroundState

const CHANNELS: GroundChannel[] = ['heat', 'char', 'frost', 'wet', 'growth', 'press', 'pushX', 'pushZ']
/** Meters per side. Divides ORIGIN_TILE, so world cells keep their texel when the origin moves. */
const SIZE = 128
const CELLS = 256

/**
 * The ground around the player, as something the game can change. Fire, frost,
 * rain, footsteps, and blasts write to it. Terrain, grass, snow, and water read it.
 *
 * It is one grid that wraps: a world cell always lives at the same texel, so
 * following the player only means clearing the strip that comes into range.
 */
export class GroundField {
  readonly size = SIZE
  readonly cells = CELLS
  readonly cell = SIZE / CELLS
  /** Eight values per cell in the order of `GroundState`. Call `touch` after writing directly. */
  readonly data = new Float32Array(CELLS * CELLS * 8)
  /** World position of the middle, snapped to cells. */
  readonly center = new THREE.Vector2(NaN, NaN)
  /** Counts writes, so readers can skip work when nothing changed. */
  version = 0

  private readonly bytes: [Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>]
  private readonly textures: [THREE.DataTexture, THREE.DataTexture]
  private readonly uCenter: N = uniform(new THREE.Vector2())
  private readonly env: Environment
  private dirty = true

  constructor(env: Environment) {
    this.env = env
    this.bytes = [new Uint8Array(new ArrayBuffer(CELLS * CELLS * 4)), new Uint8Array(new ArrayBuffer(CELLS * CELLS * 4))]
    this.textures = [make(this.bytes[0]), make(this.bytes[1])]
  }

  /**
   * Read the field in a shader at a position in shader world space.
   * Works in vertex and fragment shaders. Fades to nothing at the edge.
   */
  sample(pos: N = positionWorld): { heat: N; char: N; frost: N; wet: N; growth: N; press: N; push: N } {
    const uv = pos.xz.add(this.env.u.originTile.xz).div(SIZE)
    const d = pos.xz.sub(this.uCenter).abs()
    const fade = smoothstep(SIZE * 0.5 - 1, SIZE * 0.5 - 12, d.x.max(d.y)).toVar()
    const a = texture(this.textures[0], uv).level(0).mul(fade).toVar()
    const b = texture(this.textures[1], uv).level(0).toVar()
    return {
      heat: a.x,
      char: a.y,
      frost: a.z,
      wet: a.w,
      growth: b.x.mul(fade),
      press: b.y.mul(fade),
      push: vec2(b.z, b.w).mul(2).sub(1).mul(fade),
    }
  }

  /** Is this spot within the area the field covers? */
  covers(x: number, z: number, margin = 0) {
    const h = SIZE / 2 - margin
    return Math.abs(x - this.center.x) < h && Math.abs(z - this.center.y) < h
  }

  /** Index of the cell at a world position, for direct access to `data`. */
  index(x: number, z: number) {
    const i = Math.floor(x / this.cell) & (CELLS - 1)
    const j = Math.floor(z / this.cell) & (CELLS - 1)
    return (j * CELLS + i) * 8
  }

  /** Is there more than `least` of something anywhere in an area? */
  any(what: GroundChannel, minX: number, minZ: number, maxX: number, maxZ: number, least = 0): boolean {
    const c = this.cell
    const h = SIZE / 2
    const i0 = Math.ceil(Math.max(minX, this.center.x - h) / c)
    const i1 = Math.floor(Math.min(maxX, this.center.x + h) / c)
    const j0 = Math.ceil(Math.max(minZ, this.center.y - h) / c)
    const j1 = Math.floor(Math.min(maxZ, this.center.y + h) / c)
    const channel = CHANNELS.indexOf(what)
    for (let j = j0 - 1; j <= j1; j++)
      for (let i = i0 - 1; i <= i1; i++) if (this.data[((j & (CELLS - 1)) * CELLS + (i & (CELLS - 1))) * 8 + channel] > least) return true
    return false
  }

  /** Read one spot. Returns null outside the covered area. */
  read(x: number, z: number): GroundState | null {
    if (!this.covers(x, z)) return null
    const k = this.index(x, z)
    const d = this.data
    return {
      heat: d[k],
      char: d[k + 1],
      frost: d[k + 2],
      wet: d[k + 3],
      growth: d[k + 4],
      press: d[k + 5],
      pushX: d[k + 6],
      pushZ: d[k + 7],
    }
  }

  /**
   * Change a round patch. Amounts add to what is there and fade toward the rim.
   * `push: 'out'` lays grass away from the center, as a blast does.
   */
  paint(
    x: number,
    z: number,
    radius: number,
    add: Partial<Omit<GroundState, 'pushX' | 'pushZ'>> & { push?: 'out' | [number, number] },
    hardness = 0.4,
  ) {
    const c = this.cell
    const r = Math.max(radius, c * 0.75)
    const steps = Math.ceil(r / c)
    const ci = Math.floor(x / c)
    const cj = Math.floor(z / c)
    for (let j = -steps; j <= steps; j++)
      for (let i = -steps; i <= steps; i++) {
        const wx = (ci + i + 0.5) * c
        const wz = (cj + j + 0.5) * c
        if (!this.covers(wx, wz)) continue
        const dx = wx - x
        const dz = wz - z
        const dist = hypot(dx, dz)
        if (dist > r) continue
        const k = clamp((1 - dist / r) / Math.max(0.01, 1 - hardness), 0, 1)
        const at = this.index(wx, wz)
        const d = this.data
        for (let n = 0; n < 6; n++) {
          const v = add[CHANNELS[n] as 'heat']
          if (v) d[at + n] = clamp(d[at + n] + v * k, 0, 1)
        }
        if (add.push) {
          const [px, pz] = add.push === 'out' ? (dist > 0.01 ? [dx / dist, dz / dist] : [0, 0]) : add.push
          d[at + 6] += (px - d[at + 6]) * k
          d[at + 7] += (pz - d[at + 7]) * k
        }
      }
    this.touch()
  }

  /** Mark the data as changed after writing to it directly. */
  touch() {
    this.version++
    this.dirty = true
  }

  /** @internal Follow the player and upload changes. */
  _update(x: number, z: number, origin: THREE.Vector3) {
    const c = this.cell
    const cx = Math.round(x / c) * c
    const cz = Math.round(z / c) * c
    if (cx !== this.center.x || cz !== this.center.y) this.recenter(cx, cz)
    this.uCenter.value.set(this.center.x - origin.x, this.center.y - origin.z)
    if (!this.dirty) return
    this.dirty = false
    const [a, b] = this.bytes
    const d = this.data
    for (let i = 0, s = 0; i < CELLS * CELLS * 4; i += 4, s += 8) {
      a[i] = d[s] * 255
      a[i + 1] = d[s + 1] * 255
      a[i + 2] = d[s + 2] * 255
      a[i + 3] = d[s + 3] * 255
      b[i] = d[s + 4] * 255
      b[i + 1] = d[s + 5] * 255
      b[i + 2] = d[s + 6] * 127.5 + 127.5
      b[i + 3] = d[s + 7] * 127.5 + 127.5
    }
    this.textures[0].needsUpdate = this.textures[1].needsUpdate = true
  }

  private recenter(cx: number, cz: number) {
    const c = this.cell
    const half = CELLS / 2
    const old = { x: Math.round(this.center.x / c), z: Math.round(this.center.y / c) }
    this.center.set(cx, cz)
    const nx = Math.round(cx / c)
    const nz = Math.round(cz / c)
    const all = !Number.isFinite(old.x) || Math.abs(nx - old.x) >= CELLS || Math.abs(nz - old.z) >= CELLS
    const d = this.data
    const clear = (i: number, j: number) => {
      const at = ((j & (CELLS - 1)) * CELLS + (i & (CELLS - 1))) * 8
      d.fill(0, at, at + 8)
    }
    if (all) d.fill(0)
    else {
      const lo = (n: number) => n - half
      const columns = nx > old.x ? [lo(old.x) + CELLS, lo(nx) + CELLS] : [lo(nx), lo(old.x)]
      for (let i = columns[0]; i < columns[1]; i++) for (let j = lo(nz); j < lo(nz) + CELLS; j++) clear(i, j)
      const rows = nz > old.z ? [lo(old.z) + CELLS, lo(nz) + CELLS] : [lo(nz), lo(old.z)]
      for (let j = rows[0]; j < rows[1]; j++) for (let i = lo(nx); i < lo(nx) + CELLS; i++) clear(i, j)
    }
    this.touch()
  }
}

function make(bytes: Uint8Array<ArrayBuffer>) {
  const t = new THREE.DataTexture(bytes, CELLS, CELLS, THREE.RGBAFormat, THREE.UnsignedByteType)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.generateMipmaps = false
  t.colorSpace = THREE.NoColorSpace
  t.needsUpdate = true
  return t
}
