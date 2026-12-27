import { clamp, type Entity, type Game, saturate, Transform } from '@gf/core'
import type { RenderService } from '@gf/render'
import {
  Fn,
  float,
  floor,
  fract,
  If,
  length,
  log2,
  mix,
  type N,
  saturate as sat,
  smoothstep,
  storage,
  uint,
  uniform,
  vec3,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import type { GroundKind } from '../types.ts'
import type { LandStore } from './store.ts'

/** Meters per side of the map, which wraps. Prints further than half of this from the camera are forgotten. */
const SIZE = 64
/** The map is cleared, filled, and copied to the GPU in squares this many meters wide. */
const BLOCK = 4
const BLOCKS = SIZE / BLOCK
/** Smaller copies for the distance, each half as wide. */
const LEVELS = 5
/** Stored value of untouched ground. Lower is pushed up, higher is pressed in. */
const FLAT = 64
/** Meters pressed in at the highest stored value. */
export const PRINT_DEPTH = 0.2

/** Ground that keeps a shape, and how many meters a boot sinks into it. */
const SINK: Partial<Record<GroundKind, number>> = {
  snow: 0.15,
  sand: 0.05,
  desert: 0.05,
  mud: 0.07,
  ash: 0.06,
  marsh: 0.05,
  dirt: 0.015,
  crops: 0.02,
}

export interface PrintShape {
  /** Meters from heel to toe, and across. */
  length?: number
  width?: number
  /** Meters pressed in. Left out, it depends on the ground. */
  depth?: number
}

/** The part of `@gf/movement`'s move event that footprints need. */
interface Moved {
  entity: Entity
  kind: string
  speed: number
  at: THREE.Vector3
}

/** Rows of a block that changed. */
interface Dirty {
  first: number
  last: number
}

/**
 * Footprints and furrows near the camera, sharp enough to see which way they
 * point. A wrapping depth map holds them, so walking on costs nothing, and
 * fresh snow slowly fills them in.
 *
 * The map is a buffer rather than a texture, because the ground already uses
 * nearly every texture a shader may have.
 */
export class Prints {
  /** Texels per side. */
  readonly cells: number
  private readonly game: Game
  private readonly render: RenderService
  private readonly store: LandStore
  /** One byte per texel, level after level. Each level goes block by block, so a block is one stretch of memory. */
  private readonly data: Uint8Array<ArrayBuffer>
  private readonly buffer: THREE.StorageBufferAttribute
  /** Texels per side of a block at full size. A power of two. */
  private readonly per: number
  /** World block held by each block of the map, and whether anything is printed there. */
  private readonly holds = new Int32Array(BLOCKS * BLOCKS * 2)
  private readonly used = new Uint8Array(BLOCKS * BLOCKS)
  private readonly dirty = new Map<number, Dirty>()
  private readonly left = new Map<Entity, boolean>()
  private readonly uCenter: N = uniform(new THREE.Vector2())
  private readonly uOn: N = uniform(0)
  private readonly off: () => void
  private filling = 0
  private lastSnow = 0
  private turn = 0
  private amount = 0

  constructor(game: Game, store: LandStore) {
    this.game = game
    this.store = store
    this.render = game.service('render')
    const n = (this.cells = this.render.quality.name === 'low' ? 1024 : this.render.quality.name === 'medium' ? 2048 : 4096)
    this.per = n / BLOCKS
    const words = new Uint32Array(new ArrayBuffer(this.start(LEVELS)))
    this.data = new Uint8Array(words.buffer).fill(FLAT)
    this.buffer = new THREE.StorageBufferAttribute(words, 1)
    // Declared by the movement package, which this one doesn't depend on.
    this.off = (game.events as unknown as { on(name: string, fn: (e: Moved) => void): () => void }).on('move', (e) => this.moved(e))
  }

  private moved(e: Moved) {
    if (e.kind !== 'step' && e.kind !== 'land') return
    const q = this.game.world.get(e.entity, Transform)?.quaternion
    const yaw = q ? Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.x * q.x + q.y * q.y)) : 0
    const [rx, rz] = [Math.cos(yaw), -Math.sin(yaw)]
    const foot = (side: number, ahead: number, more = 1) =>
      this.stamp(
        e.at.x + rx * side - rz * ahead,
        e.at.z + rz * side + rx * ahead,
        yaw,
        more === 1 ? {} : { depth: this.sinkAt(e.at.x, e.at.z) * more },
      )
    if (e.kind === 'land') {
      foot(-0.14, 0, 1.4)
      foot(0.14, 0.06, 1.4)
      return
    }
    const left = !this.left.get(e.entity)
    this.left.set(e.entity, left)
    // Feet land closer to one line the faster you run.
    foot((left ? -1 : 1) * clamp(0.12 - e.speed * 0.008, 0.04, 0.12), 0.1)
  }

  /** Meters that a boot sinks into the ground at a point, snow included. */
  sinkAt(x: number, z: number): number {
    const s = this.store.sampleAt(x, z)
    if (s.water !== null) return 0
    return Math.max(SINK[s.kind] ?? 0, saturate(this.render.environment.u.snow.value * 1.6 - 0.2) * 0.15)
  }

  /** Press a foot into the ground. `yaw` is the direction it points, as for characters. */
  stamp(x: number, z: number, yaw: number, o: PrintShape = {}) {
    const depth = o.depth ?? this.sinkAt(x, z)
    if (depth < 0.004 || !this.near(x, z)) return
    const [a, b] = [(o.length ?? 0.3) / 2, (o.width ?? 0.115) / 2]
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)]
    const rim = 0.05
    this.paint(x, z, a + rim, (dx, dz) => {
      // u runs across the foot, and v from heel to toe.
      const u = dx * c - dz * s
      const v = -(dx * s + dz * c)
      // Narrower at the arch, wider at the ball, round at both ends.
      const w = b * (v > 0 ? 1 : 0.8) * (1 - 0.22 * Math.exp(-(((v / a + 0.12) / 0.26) ** 2)))
      const end = Math.max(0, Math.abs(v) - (a - w))
      const d = Math.hypot(end, u) - w
      // The heel and the ball carry the weight.
      if (d < 0) return depth * Math.min(1, -d / 0.018) * (0.82 + 0.18 * Math.cos((v / a) * Math.PI * 1.6) ** 2)
      return -depth * 0.32 * Math.exp(-(((d - 0.016) / 0.02) ** 2))
    })
  }

  /** Plow a furrow between two points: a slide, a dragged sword, a rolling log. */
  line(x0: number, z0: number, x1: number, z1: number, width: number, depth?: number) {
    const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2]
    const deep = depth ?? this.sinkAt(mx, mz)
    if (deep < 0.004 || !this.near(mx, mz)) return
    const [ex, ez] = [(x1 - x0) / 2, (z1 - z0) / 2]
    const half = Math.hypot(ex, ez)
    const r = width / 2
    this.paint(mx, mz, Math.min(BLOCK, half + r + 0.1), (dx, dz) => {
      const t = half > 0 ? clamp((dx * ex + dz * ez) / (half * half), -1, 1) : 0
      const d = Math.hypot(dx - ex * t, dz - ez * t) - r
      if (d < 0) return deep * Math.min(1, -d / (r * 0.6))
      return -deep * 0.35 * Math.exp(-(((d - r * 0.25) / (r * 0.3)) ** 2))
    })
  }

  private near(x: number, z: number) {
    const f = this.eye()
    return Math.abs(x - f.x) < SIZE / 2 - BLOCK && Math.abs(z - f.z) < SIZE / 2 - BLOCK
  }

  private eye() {
    const { focus, view } = this.render
    return Number.isNaN(focus.x) ? view.position : focus
  }

  /** Combine a shape with what's there. `shape` gets meters from the middle and returns meters pressed in, or up if negative. */
  private paint(x: number, z: number, radius: number, shape: (dx: number, dz: number) => number) {
    const { data, per } = this
    const cell = SIZE / this.cells
    const [i0, i1] = [Math.floor((x - radius) / cell), Math.ceil((x + radius) / cell)]
    const [j0, j1] = [Math.floor((z - radius) / cell), Math.ceil((z + radius) / cell)]
    for (let bj = Math.floor(j0 / per); bj <= Math.floor(j1 / per); bj++)
      for (let bi = Math.floor(i0 / per); bi <= Math.floor(i1 / per); bi++) this.claim(bi, bj)
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const v = shape((i + 0.5) * cell - x, (j + 0.5) * cell - z)
        if (Math.abs(v) < 0.001) continue
        const k = (this.index(Math.floor(i / per), Math.floor(j / per)) * per + (j & (per - 1))) * per + (i & (per - 1))
        const now = ((data[k] - FLAT) / (255 - FLAT)) * PRINT_DEPTH
        // A new print replaces a shallower one, and a rim only shows on ground that isn't pressed already.
        const next = v > 0 ? Math.max(now, v) : now > 0.004 ? now : Math.min(now, v)
        data[k] = clamp(Math.round(FLAT + (next / PRINT_DEPTH) * (255 - FLAT)), 0, 255)
      }
    for (let bj = Math.floor(j0 / per); bj <= Math.floor(j1 / per); bj++)
      for (let bi = Math.floor(i0 / per); bi <= Math.floor(i1 / per); bi++) {
        const b = this.index(bi, bj)
        this.touch(b, Math.max(j0 - bj * per, 0), Math.min(j1 - bj * per, per - 1))
        this.used[b] = 1
      }
  }

  private index(bi: number, bj: number) {
    return (bj & (BLOCKS - 1)) * BLOCKS + (bi & (BLOCKS - 1))
  }

  /** Where a level begins. Each holds a quarter as much as the one before. */
  private start(level: number) {
    const all = this.cells * this.cells * 4
    return (all - all / 4 ** level) / 3
  }

  /** Make a block of the map stand for this block of the world, forgetting whatever it held. */
  private claim(bi: number, bj: number) {
    const b = this.index(bi, bj)
    if (this.holds[b * 2] === bi && this.holds[b * 2 + 1] === bj) return
    this.holds[b * 2] = bi
    this.holds[b * 2 + 1] = bj
    if (!this.used[b]) return
    this.used[b] = 0
    const { per } = this
    this.data.fill(FLAT, b * per * per, (b + 1) * per * per)
    this.touch(b, 0, per - 1)
  }

  private touch(b: number, first: number, last: number) {
    const d = this.dirty.get(b)
    if (!d) this.dirty.set(b, { first, last })
    else {
      d.first = Math.min(d.first, first)
      d.last = Math.max(d.last, last)
    }
  }

  update(dt: number) {
    const o = this.game.origin
    const f = this.eye()
    this.uCenter.value.set(f.x - o.x, f.z - o.z)
    const [ci, cj] = [Math.floor(f.x / BLOCK), Math.floor(f.z / BLOCK)]
    let any = 0
    for (let b = 0; b < this.used.length; b++) {
      if (!this.used[b]) continue
      // Blocks that wrapped around to the far side belong to ground we've left.
      const [bi, bj] = [this.holds[b * 2], this.holds[b * 2 + 1]]
      if (Math.abs(bi - ci) > BLOCKS / 2 || Math.abs(bj - cj) > BLOCKS / 2) {
        this.holds[b * 2] = 0x7fffffff
        this.claim(ci - BLOCKS / 2 + ((bi - ci + BLOCKS * 1.5) & (BLOCKS - 1)), cj - BLOCKS / 2 + ((bj - cj + BLOCKS * 1.5) & (BLOCKS - 1)))
      } else any++
    }
    this.uOn.value = any > 0 ? 1 : 0
    this.snowIn(dt)
    this.upload()
  }

  /** Falling snow levels the prints, one block per frame. */
  private snowIn(dt: number) {
    const snow = this.render.environment.u.snow.value as number
    this.filling += Math.max(0, snow - this.lastSnow) * 700
    this.lastSnow = snow
    if (dt === 0) return
    if (this.turn === 0) {
      this.amount = Math.min(8, Math.floor(this.filling))
      this.filling -= this.amount
    }
    if (this.amount === 0) return
    const blocks = this.used.length
    while (this.turn < blocks && !this.used[this.turn]) this.turn++
    if (this.turn >= blocks) {
      this.turn = 0
      return
    }
    const b = this.turn++
    const { data, per } = this
    let any = false
    for (let k = b * per * per, end = k + per * per; k < end; k++) {
      const v = data[k]
      if (v === FLAT) continue
      data[k] = v > FLAT ? Math.max(FLAT, v - this.amount) : Math.min(FLAT, v + this.amount)
      any = true
    }
    if (any) this.touch(b, 0, per - 1)
    else this.used[b] = 0
  }

  /** Shrink what changed into the smaller levels, and copy it all to the GPU. */
  private upload() {
    if (this.dirty.size === 0) return
    const { data } = this
    for (const [b, d] of this.dirty) {
      let { first, last } = d
      let per = this.per
      let at = b * per * per
      for (let l = 0; ; ) {
        const from = at + first * per
        // The buffer counts in words of four bytes, and every row is at least one.
        this.buffer.addUpdateRange(from / 4, ((last - first + 1) * per) / 4)
        if (++l === LEVELS) break
        const finer = at
        const wide = per
        per >>= 1
        first >>= 1
        last >>= 1
        at = this.start(l) + b * per * per
        for (let j = first; j <= last; j++)
          for (let i = 0; i < per; i++) {
            const k = finer + (j * wide + i) * 2
            data[at + j * per + i] = (data[k] + data[k + 1] + data[k + wide] + data[k + wide + 1] + 2) >> 2
          }
      }
    }
    this.buffer.needsUpdate = true
    this.dirty.clear()
  }

  /**
   * Read the map in the ground's shader. Returns the depth in meters, and its
   * slope along X and Z. `gx` and `gy` say how fast the position changes across
   * the screen. `view` points from the ground to the eye, and its slant shifts
   * the read so prints look truly sunken.
   */
  sample(xz: N, gx: N, gy: N, view: N): N {
    const { cells } = this
    const shift = Math.log2(this.per)
    const words = storage(this.buffer, 'uint', this.buffer.count).toReadOnly()
    /** Meters pressed in at one texel. */
    const texel = (level: N, i: N, j: N): N => {
      const mask = uint(cells - 1).shiftRight(level)
      const s = uint(shift).sub(level)
      const [x, z] = [i.bitAnd(mask), j.bitAnd(mask)]
      const local = uint(this.per - 1).shiftRight(level)
      const all = uint(cells * cells * 4)
      const start = all.sub(all.shiftRight(level.mul(2))).div(3)
      const block = z.shiftRight(s).mul(BLOCKS).add(x.shiftRight(s))
      const k = start
        .add(block.shiftLeft(s).add(z.bitAnd(local)).shiftLeft(s))
        .add(x.bitAnd(local))
        .toVar()
      const byte = words.element(k.shiftRight(2)).shiftRight(k.bitAnd(3).mul(8)).bitAnd(255)
      return float(byte)
        .sub(FLAT)
        .mul(PRINT_DEPTH / (255 - FLAT))
    }
    /** Depth and slope from nine texels, blended by a curve without corners. */
    const smooth = Fn(([p, level]: N[]) => {
      const n = float(uint(cells).shiftRight(level)).toVar()
      // One lap up, so the texel to the left never goes below zero.
      const at = fract(p.div(SIZE)).mul(n).add(n).toVar()
      const base = uint(floor(at.x)).toVar()
      const down = uint(floor(at.y)).toVar()
      const f = fract(at).sub(0.5).toVar()
      const weights = (t: N) => [t.sub(0.5).pow2().mul(0.5), t.mul(t).negate().add(0.75), t.add(0.5).pow2().mul(0.5)].map((w) => w.toVar())
      const slopes = (t: N) => [t.sub(0.5), t.mul(-2), t.add(0.5)].map((w) => w.mul(n.div(SIZE)).toVar())
      const [wx, wz, sx, sz] = [weights(f.x), weights(f.y), slopes(f.x), slopes(f.y)]
      const sum = vec3(0).toVar()
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 3; i++) {
          const d = texel(level, base.add(i).sub(1), down.add(j).sub(1)).toVar()
          sum.addAssign(vec3(wx[i].mul(wz[j]), sx[i].mul(wz[j]), wx[i].mul(sz[j])).mul(d))
        }
      return sum
    })
    const nearest = (p: N, level: N): N => {
      const at = fract(p.div(SIZE)).mul(float(uint(cells).shiftRight(level)))
      return texel(level, uint(floor(at.x)), uint(floor(at.y)))
    }
    return Fn(() => {
      const result = vec3(0).toVar()
      const away = xz.sub(this.uCenter).abs()
      const near = smoothstep(SIZE / 2 - BLOCK, SIZE / 2 - BLOCK * 3, away.x.max(away.y))
        .mul(this.uOn)
        .toVar()
      If(near.greaterThan(0), () => {
        const at = xz.add(this.render.environment.u.originTile.xz).toVar()
        // Between the narrow and the wide side of what a pixel covers.
        const [a, b] = [length(gx), length(gy)]
        const wide = a.max(b).mul(0.35).max(a.min(b))
        const lod = log2(wide.mul(cells / SIZE).max(1))
          .min(LEVELS - 1.001)
          .toVar()
        const level = uint(floor(lod)).toVar()
        const lean = view.xz.div(view.y.max(0.25)).toVar()
        // Two steps along the line of sight are enough for something this shallow.
        const first = nearest(at, level).toVar()
        const deeper = nearest(at.sub(lean.mul(first)), level)
        const p = at.sub(lean.mul(mix(first, deeper, 0.7))).toVar()
        result.assign(mix(smooth(p, level), smooth(p, level.add(1)), fract(lod)).mul(near))
      })
      return result
    })()
  }

  dispose() {
    this.off()
  }
}

/** How strongly a print shows on each kind of ground, for the shader: snow and mud keep every detail, turf almost none. */
export const holdsPrints = (k: GroundKind) => saturate((SINK[k] ?? 0) / 0.05)

/** Shade a print: light barely reaches the bottom, and snow turns blue there. */
export const printShade = (depth: N, snow: N): N => {
  const dark = sat(depth.div(PRINT_DEPTH))
  return mix(vec3(1), mix(vec3(0.5), vec3(0.62, 0.74, 0.95), snow), smoothstep(0.02, float(0.7), dark))
}
