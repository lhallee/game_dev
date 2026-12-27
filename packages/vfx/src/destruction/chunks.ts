import * as THREE from 'three/webgpu'
import type { Block, Channel } from './cut.ts'
import { Ranges } from './ranges.ts'

/** Vertices in one draw call. */
const PAGE = 49152

/** A run of vertices that belongs to one chunk. */
export interface Slice {
  pool: ChunkPool
  page: Page
  from: number
  count: number
}

class Page {
  readonly mesh: THREE.Mesh
  readonly room = new Ranges(PAGE)

  constructor(channels: Channel[], material: THREE.Material) {
    const g = new THREE.BufferGeometry()
    for (const c of channels) {
      const a = new THREE.BufferAttribute(c.make(PAGE * c.size), c.size, c.normalized)
      a.setUsage(THREE.DynamicDrawUsage)
      g.setAttribute(c.name, a)
    }
    g.setDrawRange(0, 3)
    this.mesh = new THREE.Mesh(g, material)
    this.mesh.name = 'chunks'
    this.mesh.frustumCulled = false
    this.mesh.castShadow = this.mesh.receiveShadow = true
  }
}

/**
 * Broken pieces of everything in the world, drawn together. Each chunk gets a
 * run of vertices in a shared mesh and a slot in the pose table, so a hundred
 * chunks cost the same draw call as one.
 */
export class ChunkPool {
  readonly channels: Channel[]
  readonly material: THREE.Material
  readonly pages: Page[] = []
  private readonly anchor: THREE.Vector3
  private readonly show: (mesh: THREE.Mesh) => void

  constructor(channels: Channel[], material: THREE.Material, anchor: THREE.Vector3, show: (mesh: THREE.Mesh) => void) {
    this.channels = channels
    this.material = material
    this.anchor = anchor
    this.show = show
    // The first page exists from the start, so its shaders are ready before anything breaks.
    this.addPage()
  }

  private addPage(): Page {
    const p = new Page(this.channels, this.material)
    p.mesh.userData = { firstPose: 0 }
    p.mesh.position.copy(this.anchor)
    this.pages.push(p)
    this.show(p.mesh)
    return p
  }

  add(block: Block, slot: number): Slice | null {
    const { count } = block
    if (count === 0 || count > PAGE) return null
    let page: Page | undefined
    let from = -1
    for (const p of this.pages) {
      from = p.room.take(count)
      if (from >= 0) {
        page = p
        break
      }
    }
    if (!page) {
      page = this.addPage()
      from = page.room.take(count)
    }
    ;(block.arrays.get('piece') as Uint32Array).fill(slot, 0, count)
    const { attributes } = page.mesh.geometry
    for (const c of this.channels) {
      const a = attributes[c.name] as THREE.BufferAttribute
      a.array.set(block.arrays.get(c.name)?.subarray(0, count * c.size) as any, from * c.size)
      send(a, from * c.size, count * c.size)
    }
    this.fit(page)
    return { pool: this, page, from, count }
  }

  /** Vertices of a freed chunk collapse to a point until something else needs the room. */
  free({ page, from, count }: Slice) {
    const a = page.mesh.geometry.attributes.position as THREE.BufferAttribute
    a.array.fill(0, from * 3, (from + count) * 3)
    send(a, from * 3, count * 3)
    page.room.give(from, count)
    this.fit(page)
  }

  private fit(page: Page) {
    page.mesh.geometry.setDrawRange(0, Math.max(3, page.room.end))
  }

  /** Hide pages with nothing on them, unless their shaders are still being made. */
  tidy(warming: boolean) {
    for (const p of this.pages) p.mesh.visible = warming || p.room.used > 0
  }

  /** Every page sits at one spot, and chunks are placed relative to it, so that numbers stay small. */
  place() {
    for (const p of this.pages) p.mesh.position.copy(this.anchor)
  }

  get vertices(): number {
    let n = 0
    for (const p of this.pages) n += p.room.used
    return n
  }

  dispose() {
    for (const p of this.pages) {
      p.mesh.removeFromParent()
      p.mesh.geometry.dispose()
    }
  }
}

/** Queue part of an attribute for upload. Uploads only happen in frames that draw, so long queues turn into one. */
function send(a: THREE.BufferAttribute, from: number, count: number) {
  if (a.updateRanges.length > 160) {
    a.clearUpdateRanges()
    a.addUpdateRange(0, a.array.length)
  } else a.addUpdateRange(from, count)
  a.needsUpdate = true
}
