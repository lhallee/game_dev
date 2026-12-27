import { Quaternion, Vector3 } from 'three'
import type { ConvexSolid } from './fracture.ts'
import type { StructurePlan } from './structure-types.ts'

/**
 * Some neighboring pieces of a building that stands, sharing one collider. The
 * solver spends time on every collider in every step, even on those that never
 * move, so a town in which each stone had its own would cost milliseconds
 * while nothing happens.
 */
export interface Block {
  pieces: number[]
  /** Corners and triangles of all its pieces, relative to the structure. */
  vertices: Float32Array
  indices: Uint32Array
}

/** Few enough that opening one costs next to nothing. */
const MOST = 32

const p = new Vector3()
const q = new Quaternion()

/** Split a plan into blocks. `of` says which block each piece is in. */
export function blocksOf(plan: StructurePlan, solids: ConvexSolid[], homes: Vector3[]): { blocks: Block[]; of: Uint32Array } {
  const blocks: Block[] = []
  const of = new Uint32Array(plan.pieces.length)
  const split = (list: number[]) => {
    if (list.length <= MOST) {
      for (const i of list) of[i] = blocks.length
      blocks.push(build(plan, solids, list))
      return
    }
    // In half, across its longest side.
    const low = new Vector3(Infinity, Infinity, Infinity)
    const high = new Vector3(-Infinity, -Infinity, -Infinity)
    for (const i of list) {
      low.min(homes[i])
      high.max(homes[i])
    }
    high.sub(low)
    const k = high.x >= high.y && high.x >= high.z ? 'x' : high.y >= high.z ? 'y' : 'z'
    list.sort((a, b) => homes[a][k] - homes[b][k] || a - b)
    const half = list.length >> 1
    split(list.slice(0, half))
    split(list.slice(half))
  }
  split(plan.pieces.map((_, i) => i))
  return { blocks, of }
}

function build(plan: StructurePlan, solids: ConvexSolid[], pieces: number[]): Block {
  const vertices: number[] = []
  const indices: number[] = []
  for (const i of pieces) {
    const { position, quaternion } = plan.pieces[i]
    q.fromArray(quaternion)
    const first = vertices.length / 3
    const corners: number[] = []
    const corner = (x: number, y: number, z: number) => {
      for (let j = 0; j < corners.length; j += 3)
        if (Math.abs(corners[j] - x) < 1e-4 && Math.abs(corners[j + 1] - y) < 1e-4 && Math.abs(corners[j + 2] - z) < 1e-4)
          return first + j / 3
      corners.push(x, y, z)
      p.set(x, y, z).applyQuaternion(q)
      vertices.push(p.x + position[0], p.y + position[1], p.z + position[2])
      return first + corners.length / 3 - 1
    }
    for (const { loop: l } of solids[i].faces) {
      const a = corner(l[0], l[1], l[2])
      let b = corner(l[3], l[4], l[5])
      for (let j = 6; j < l.length; j += 3) {
        const c = corner(l[j], l[j + 1], l[j + 2])
        if (a !== b && b !== c && a !== c) indices.push(a, b, c)
        b = c
      }
    }
  }
  return { pieces, vertices: new Float32Array(vertices), indices: new Uint32Array(indices) }
}
