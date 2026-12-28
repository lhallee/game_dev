import { clamp } from '@gf/core'
import { worldRepeat } from '@gf/procgen/surfaces/mapping'
import { noiseAt, type RenderService } from '@gf/render'
import { sendPatch } from '@gf/render/patch'
import { floor, fract, int, ivec2, mix, type N, texture, textureLoad, uniform, vec3 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import type { GrassGround, GrassSpot } from './grass.ts'

/** What grows at one spot, for the CPU side of a `GrassMap`. */
export interface GrassLook {
  /** Average color of grass and ground here. */
  color: THREE.Color
  /** Share of the ground covered, 0..1. */
  amount: number
  /** Blade height as a multiple of the default, up to 2. */
  tall: number
  /** 0 lush, 1 straw. */
  dry: number
  /** 0..1 */
  flowers: number
}

export interface GrassMapOptions {
  /** Ground height at a world position. */
  height(x: number, z: number): number
  /** Describe what grows at a world position by writing into `out`. */
  look(x: number, z: number, out: GrassLook): void
  /** Meters per side. A power of two, more than twice the grass's reach. */
  size?: number
  /** Samples per side. A power of two. */
  cells?: number
}

/** Cells per side of the squares that are filled together. */
const BLOCK = 16
/** With more changed blocks than this, sending the whole map is faster. */
const PATCHES = 64

/**
 * Grass on any land: ask two plain functions about height and growth, and keep
 * the answers in textures that follow the player. Works on real terrain,
 * rooftops, floating islands, anything with a height.
 *
 * Call `refresh` where the ground changed. Nearby squares are filled first,
 * within a small time budget each frame.
 */
export class GrassMap implements GrassGround {
  readonly size: number
  readonly cells: number
  private readonly o: GrassMapOptions
  private readonly render: RenderService
  private readonly heights: Float32Array
  private readonly colors: Uint8Array
  private readonly growth: Uint8Array
  private readonly textures: [THREE.DataTexture, THREE.DataTexture, THREE.DataTexture]
  /** Which world block each block of the map holds, and whether it must be filled again. */
  private readonly holds: Int32Array
  private readonly stale: Uint8Array
  private left = 0
  /** Blocks to send to the graphics card, and for each block whether all of it changed (2), only its colors (1), or nothing. */
  private readonly outbox: Int32Array
  private readonly changed: Uint8Array
  private waiting = 0
  private readonly uOrigin: N = uniform(0)
  private readonly look: GrassLook = { color: new THREE.Color(), amount: 0, tall: 1, dry: 0, flowers: 0 }

  constructor(render: RenderService, o: GrassMapOptions) {
    this.render = render
    this.o = o
    this.size = o.size ?? 256
    this.cells = o.cells ?? 512
    const n = this.cells * this.cells
    this.heights = new Float32Array(n)
    this.colors = new Uint8Array(n * 4)
    this.growth = new Uint8Array(n * 4)
    // A dull green until the real colors are in. Without it, ground that takes its color from here starts out black.
    for (let k = 0; k < n; k++) this.colors.set([76, 84, 56], k * 4)
    const make = (data: Float32Array | Uint8Array, format: THREE.PixelFormat, type: THREE.TextureDataType, linear: boolean) => {
      const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, this.cells, this.cells, format, type)
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.magFilter = t.minFilter = linear ? THREE.LinearFilter : THREE.NearestFilter
      t.needsUpdate = true
      return t
    }
    this.textures = [
      make(this.heights, THREE.RedFormat, THREE.FloatType, false),
      make(this.colors, THREE.RGBAFormat, THREE.UnsignedByteType, true),
      make(this.growth, THREE.RGBAFormat, THREE.UnsignedByteType, true),
    ]
    const blocks = (this.cells / BLOCK) ** 2
    this.holds = new Int32Array(blocks * 2).fill(0x7fffffff)
    this.stale = new Uint8Array(blocks).fill(1)
    this.outbox = new Int32Array(blocks)
    this.changed = new Uint8Array(blocks)
  }

  sample(xz: N): GrassSpot {
    const { size, cells } = this
    const at = xz.add(this.render.environment.u.originTile.xz).toVar()
    const f = at
      .mul(cells / size)
      .sub(0.5)
      .toVar()
    const i = ivec2(floor(f)).toVar()
    const t = fract(f).toVar()
    const load = (dx: number, dz: number) =>
      textureLoad(this.textures[0], ivec2(int(i.x.add(dx)).bitAnd(int(cells - 1)), int(i.y.add(dz)).bitAnd(int(cells - 1)))).x
    const h00 = load(0, 0).toVar()
    const h10 = load(1, 0).toVar()
    const h01 = load(0, 1).toVar()
    const h11 = load(1, 1).toVar()
    const height = mix(mix(h00, h10, t.x), mix(h01, h11, t.x), t.y).sub(this.uOrigin)
    const cell = size / cells
    const sx = mix(h10.sub(h00), h11.sub(h01), t.y).div(cell)
    const sz = mix(h01.sub(h00), h11.sub(h10), t.x).div(cell)
    const uv = at.div(size)
    const c = texture(this.textures[1], uv).level(0).toVar()
    const g = texture(this.textures[2], uv).level(0).toVar()
    return {
      height,
      normal: vec3(sx.negate(), 1, sz.negate()).normalize().toVar(),
      color: c.rgb.mul(c.rgb).toVar(),
      amount: c.a,
      tall: g.x.mul(2),
      dry: g.y,
      flowers: g.z,
    }
  }

  update(x: number, z: number) {
    this.uOrigin.value = this.render.game.origin.y
    this.fill(x, z, 1.6)
  }

  /** Fill everything around a point now, however long it takes, or only the squares that `wanted` picks. For loading screens. */
  settle(x: number, z: number, wanted?: (x: number, z: number, size: number) => boolean) {
    this.uOrigin.value = this.render.game.origin.y
    this.fill(x, z, Infinity, wanted)
  }

  /** The ground or its cover changed here: look again. */
  refresh(minX: number, minZ: number, maxX: number, maxZ: number) {
    const m = (this.size / this.cells) * BLOCK
    const n = this.cells / BLOCK
    for (let b = 0; b < n * n; b++) {
      const bx = this.holds[b * 2] * m
      const bz = this.holds[b * 2 + 1] * m
      if (bx > maxX || bz > maxZ || bx + m < minX || bz + m < minZ || this.stale[b]) continue
      this.stale[b] = 1
      this.left++
    }
  }

  dispose() {
    for (const t of this.textures) t.dispose()
  }

  private fill(x: number, z: number, ms: number, wanted?: (x: number, z: number, size: number) => boolean) {
    const m = (this.size / this.cells) * BLOCK
    const n = this.cells / BLOCK
    const cx = Math.round(x / m)
    const cz = Math.round(z / m)
    // Every block of the map stands for the nearest world block that wraps onto it.
    if (cx !== this.at[0] || cz !== this.at[1]) {
      this.at = [cx, cz]
      this.left = 0
      for (let j = cz - n / 2; j < cz + n / 2; j++)
        for (let i = cx - n / 2; i < cx + n / 2; i++) {
          const b = (j & (n - 1)) * n + (i & (n - 1))
          if (this.holds[b * 2] !== i || this.holds[b * 2 + 1] !== j) {
            this.holds[b * 2] = i
            this.holds[b * 2 + 1] = j
            this.stale[b] = 1
            this.erase(b)
          }
          this.left += this.stale[b]
        }
    }
    if (this.left === 0) return
    const until = performance.now() + ms
    let changed = false
    // Work outward from the middle, ring by ring.
    for (let r = 0; r <= n / 2 && this.left > 0; r++)
      for (let j = -r; j < r; j++)
        for (let i = -r; i < r; i++) {
          if (Math.max(Math.abs(i + 0.5), Math.abs(j + 0.5)) < r - 1) continue
          const b = ((cz + j) & (n - 1)) * n + ((cx + i) & (n - 1))
          if (!this.stale[b] || wanted?.((cx + i) * m, (cz + j) * m, m) === false) continue
          if (changed && performance.now() > until) return this.upload()
          this.stale[b] = 0
          this.left--
          this.fillBlock(cx + i, cz + j)
          this.note(b, 2)
          changed = true
        }
    if (changed) this.upload()
  }
  private at: [number, number] = [NaN, NaN]

  private erase(b: number) {
    const n = this.cells / BLOCK
    const x0 = (b % n) * BLOCK
    const z0 = Math.floor(b / n) * BLOCK
    for (let j = z0; j < z0 + BLOCK; j++) for (let i = x0; i < x0 + BLOCK; i++) this.colors[(j * this.cells + i) * 4 + 3] = 0
    this.note(b, 1)
  }

  private note(b: number, how: 1 | 2) {
    if (this.changed[b] === 0) this.outbox[this.waiting++] = b
    if (this.changed[b] < how) this.changed[b] = how
  }

  private fillBlock(bx: number, bz: number) {
    const { cells, look, o } = this
    const step = this.size / cells
    for (let j = 0; j < BLOCK; j++)
      for (let i = 0; i < BLOCK; i++) {
        const wi = bx * BLOCK + i
        const wj = bz * BLOCK + j
        const x = (wi + 0.5) * step
        const z = (wj + 0.5) * step
        const k = (wj & (cells - 1)) * cells + (wi & (cells - 1))
        this.heights[k] = o.height(x, z)
        o.look(x, z, look)
        const c = this.colors
        // Square roots keep dark greens smooth in eight bits.
        c[k * 4] = Math.sqrt(clamp(look.color.r, 0, 1)) * 255
        c[k * 4 + 1] = Math.sqrt(clamp(look.color.g, 0, 1)) * 255
        c[k * 4 + 2] = Math.sqrt(clamp(look.color.b, 0, 1)) * 255
        c[k * 4 + 3] = clamp(look.amount, 0, 1) * 255
        const g = this.growth
        g[k * 4] = clamp(look.tall / 2, 0, 1) * 255
        g[k * 4 + 1] = clamp(look.dry, 0, 1) * 255
        g[k * 4 + 2] = clamp(look.flowers, 0, 1) * 255
      }
  }

  private upload() {
    const [, colors] = this.textures
    const whole = this.waiting > PATCHES
    if (whole) for (const t of this.textures) t.needsUpdate = true
    const n = this.cells / BLOCK
    for (let k = 0; k < this.waiting; k++) {
      const b = this.outbox[k]
      const all = this.changed[b] === 2
      this.changed[b] = 0
      if (whole) continue
      const [x, y] = [(b % n) * BLOCK, Math.floor(b / n) * BLOCK]
      for (const t of this.textures) if (all || t === colors) sendPatch(this.render.renderer, t, x, y, BLOCK, BLOCK)
    }
    this.waiting = 0
  }
}

export interface FlatGrassOptions {
  color?: THREE.ColorRepresentation
  /** Height of the plane in world space. */
  height?: number
  amount?: number
  tall?: number
  dry?: number
  flowers?: number
}

/** Grass on a flat plane, varied by noise alone. For tests, title screens, and small arenas. */
export function flatGrass(render: RenderService, o: FlatGrassOptions = {}): GrassGround {
  const { color = '#6f8f3a', height = 0, amount = 1, tall = 1, dry = 0.15, flowers = 0.5 } = o
  const level = uniform(0)
  const c = uniform(new THREE.Color(color)) as N
  return {
    sample(xz) {
      const at = xz.add(render.environment.u.originNoise.xz)
      const broad = noiseAt(at.div(worldRepeat(53)), 0).toVar()
      return {
        height: level,
        normal: vec3(0, 1, 0),
        color: c.mul(broad.x.mul(0.3).add(0.85)),
        amount: broad.y.mul(0.5).add(0.72).clamp(0, 1).mul(amount),
        tall: broad.x.mul(0.6).add(0.7).mul(tall),
        dry: broad.y.sub(0.5).mul(0.5).add(dry).clamp(0, 1),
        flowers: broad.z.mul(0.4).add(0.8).mul(flowers),
      } as GrassSpot
    },
    update() {
      level.value = height - render.game.origin.y
    },
  }
}
