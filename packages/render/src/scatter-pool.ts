import * as THREE from 'three/webgpu'

/** Buffers shared by many pieces of geometry with the same attributes. */
export interface GeometryPage {
  attributes: Record<string, THREE.BufferAttribute>
  index: THREE.BufferAttribute
  /** How much of it is taken. */
  vertices: number
  indices: number
}

/** Where a piece of geometry lies, in the terms of an indexed draw call. */
export interface GeometryPiece {
  page: GeometryPage
  indexCount: number
  firstIndex: number
  baseVertex: number
}

/** Vertex attribute with the number a piece was added under, so a shader can tell which one it's drawing. */
export const POOL_MARK = 'gfMark'

/**
 * Keeps the geometry of many models in a few big buffers. Preparing a mesh
 * costs the CPU far more than the draw call itself, so everything on one page
 * that also shares a material can go out as one mesh with many draws.
 */
export class GeometryPool {
  private readonly layouts = new Map<string, GeometryPage[]>()
  private readonly pieces = new Map<THREE.BufferGeometry, Map<number, GeometryPiece>>()
  private readonly most: number

  /** `most` is how many vertices a page has room for at the largest, unless a single piece needs more. */
  constructor(most = 262144) {
    this.most = most
  }

  find(geometry: THREE.BufferGeometry, mark: number): GeometryPiece | undefined {
    return this.pieces.get(geometry)?.get(mark)
  }

  /** Copy geometry in. Adding the same one under the same mark again returns the first copy. */
  add(geometry: THREE.BufferGeometry, mark: number): GeometryPiece {
    const known = this.find(geometry, mark)
    if (known) return known
    const { index } = geometry
    if (!index) throw new Error('Scattered geometry needs an index. Three can add one: mergeVertices(geometry).')
    const page = this.pageFor(geometry)
    const count = geometry.attributes.position.count
    const piece = { page, indexCount: index.count, firstIndex: page.indices, baseVertex: page.vertices }
    for (const [name, a] of attributesOf(geometry)) write(page.attributes[name], page.vertices, a, count)
    const marks = page.attributes[POOL_MARK]
    marks.array.fill(mark, page.vertices, page.vertices + count)
    changed(marks, page.vertices, count)
    write(page.index, page.indices, index, index.count)
    page.vertices += count
    page.indices += index.count
    const pieces = this.pieces.get(geometry)
    if (pieces) pieces.set(mark, piece)
    else this.pieces.set(geometry, new Map([[mark, piece]]))
    return piece
  }

  private pageFor(g: THREE.BufferGeometry): GeometryPage {
    const attributes = attributesOf(g)
    const layout = attributes.map(([name, a]) => `${name}:${a.array.constructor.name}:${a.itemSize}:${a.normalized}`).join()
    let pages = this.layouts.get(layout)
    if (!pages) this.layouts.set(layout, (pages = []))
    const count = g.attributes.position.count
    const indices = g.index?.count ?? 0
    const last = pages[pages.length - 1]
    if (last && last.vertices + count <= last.attributes.position.count && last.indices + indices <= last.index.count) return last
    // Guess from the first piece how much will follow, so flat pictures don't take the room of trees.
    const guess = last ? last.attributes.position.count * 4 : Math.max(4096, count * 64)
    const room = Math.max(count, Math.min(this.most, guess))
    const page: GeometryPage = {
      attributes: {
        [POOL_MARK]: new THREE.BufferAttribute(new Uint32Array(room), 1),
        ...Object.fromEntries(attributes.map(([name, a]) => [name, blank(a, room)])),
      },
      // Pieces with the same layout are about equally dense, so the first one tells how many triangles to expect.
      index: new THREE.BufferAttribute(new Uint32Array(Math.max(indices, Math.ceil(room * Math.max(1.5, (indices / count) * 1.25)))), 1),
      vertices: 0,
      indices: 0,
    }
    pages.push(page)
    return page
  }
}

type AnyAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute

const attributesOf = (g: THREE.BufferGeometry) => Object.entries(g.attributes) as [string, AnyAttribute][]

function blank(a: AnyAttribute, room: number) {
  const Items = a.array.constructor as new (n: number) => THREE.TypedArray
  return new THREE.BufferAttribute(new Items(room * a.itemSize), a.itemSize, a.normalized)
}

function write(to: THREE.BufferAttribute, at: number, from: AnyAttribute, count: number) {
  const size = to.itemSize
  if ('data' in from) {
    const { array, stride } = from.data
    for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) to.array[(at + i) * size + k] = array[i * stride + from.offset + k]
  } else to.array.set(from.array.subarray(0, count * size), at * size)
  changed(to, at * size, count * size)
}

function changed(a: THREE.BufferAttribute, start: number, count: number) {
  a.addUpdateRange(start, count)
  a.needsUpdate = true
}
