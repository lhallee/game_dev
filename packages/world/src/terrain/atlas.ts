import * as THREE from 'three/webgpu'
import { TEXELS, VERTS } from './grid.ts'
import type { LandNode } from './quadtree.ts'

const PER_TILE = VERTS * VERTS
/** Texture size that every WebGPU device supports. */
const SIDE = 4096
const COLS = Math.floor(SIDE / TEXELS)
/** Tiles on their way to the GPU at once. Together about 2 MB. */
const IN_FLIGHT = 8

/**
 * All loaded tiles in GPU memory: a few big textures and one buffer, each
 * divided into equal slots. Every tile can then be drawn with a single call.
 */
export class TileAtlas {
  readonly slots: number
  /** Texture size in texels. */
  readonly width = COLS * TEXELS
  readonly height: number
  /**
   * Three layers, kept in one texture because a shader may only use sixteen:
   *   0  slope X, slope Z, tree cover, height above water
   *   1  ground color as sRGB, and the share of trees that are conifers
   *   2  ground kind. Read texels directly; don't filter.
   */
  readonly texture: THREE.DataArrayTexture
  /** Height and parent height per vertex. */
  readonly verts: THREE.StorageBufferAttribute
  private readonly free: number[] = []
  private readonly renderer: THREE.WebGPURenderer
  /** Tiles that the browser's GPU process hasn't taken in yet, and those not yet asked about. */
  private flying = 0
  private written = 0

  constructor(renderer: THREE.WebGPURenderer, slots: number) {
    this.renderer = renderer
    const rows = Math.min(COLS, Math.ceil(slots / COLS))
    this.slots = rows * COLS
    this.height = rows * TEXELS
    const t = new THREE.DataArrayTexture(new Uint8Array(this.width * this.height * 12), this.width, this.height, 3)
    t.format = THREE.RGBAFormat
    t.type = THREE.UnsignedByteType
    t.magFilter = t.minFilter = THREE.LinearFilter
    t.generateMipmaps = false
    t.needsUpdate = true
    this.texture = t
    renderer.initTexture(t)
    // The GPU has its copy, and later writes go straight there.
    ;(t.image as { data: unknown }).data = null
    this.verts = new THREE.StorageBufferAttribute(new Float32Array(this.slots * PER_TILE * 2), 2)
    for (let i = this.slots - 1; i >= 0; i--) this.free.push(i)
  }

  /**
   * Can more be sent without waiting? The copy itself takes well under a
   * millisecond, but while the GPU process is busy with a heavy frame or
   * compiling shaders, its mailbox fills up and the next write stops this
   * thread until there's room, which can take seconds.
   */
  get ready() {
    return this.flying < IN_FLIGHT
  }

  /** Copy a tile to the GPU. Returns false when there is no room. */
  store(n: LandNode): boolean {
    const d = n.data
    if (!d) return false
    if (n.slot < 0) {
      const slot = this.free.pop()
      if (slot === undefined) return false
      n.slot = slot
    }
    if (d.pixels.length > 0) {
      this.write(n.slot, d.pixels)
      // Only the GPU needs these, and they are most of a tile's memory.
      d.pixels = EMPTY
    }
    const at = n.slot * PER_TILE * 2
    ;(this.verts.array as Float32Array).set(d.verts, at)
    this.verts.addUpdateRange(at, PER_TILE * 2)
    this.verts.needsUpdate = true
    return true
  }

  release(n: LandNode) {
    if (n.slot >= 0) this.free.push(n.slot)
    n.slot = -1
  }

  /** Ask to be told when what was stored has arrived. Call after each round of `store`. */
  flush() {
    const n = this.written
    if (n === 0) return
    this.written = 0
    const { device } = this.renderer.backend as unknown as { device: GPUDevice }
    const landed = () => {
      this.flying -= n
    }
    // Answered as soon as the GPU process gets this far, without waiting for the GPU itself.
    device.pushErrorScope('validation')
    device.popErrorScope().then(landed, landed)
  }

  private write(slot: number, data: Uint8Array) {
    const backend = this.renderer.backend as unknown as { device: GPUDevice; get(t: THREE.Texture): { texture: GPUTexture } }
    backend.device.queue.writeTexture(
      { texture: backend.get(this.texture).texture, origin: [(slot % COLS) * TEXELS, Math.floor(slot / COLS) * TEXELS, 0] },
      data as Uint8Array<ArrayBuffer>,
      { bytesPerRow: TEXELS * 4, rowsPerImage: TEXELS },
      [TEXELS, TEXELS, 3],
    )
    this.flying++
    this.written++
  }

  dispose() {
    this.texture.dispose()
  }
}

export const ATLAS_COLS = COLS
const EMPTY = new Uint8Array(0)
