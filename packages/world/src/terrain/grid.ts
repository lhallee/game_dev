/**
 * The shape every terrain tile shares. A tile is `CELLS` squares across, each
 * split along the diagonal from (x, z + 1) to (x + 1, z), which is how the
 * physics engine splits its height fields. Drawing, collision, and `heightAt`
 * all use this one surface, so feet land exactly on what the eye sees.
 */
export const CELLS = 64
export const VERTS = CELLS + 1
/** Color, normals, and materials are stored twice as finely as the mesh. */
export const MAP = CELLS * 2
export const TEXELS = MAP + 1

/** Height at a fractional grid position on the triangulated surface. */
export function heightOnGrid(h: ArrayLike<number>, verts: number, fx: number, fz: number): number {
  const last = verts - 2
  const i = fx < 0 ? 0 : fx > last ? last : Math.floor(fx)
  const j = fz < 0 ? 0 : fz > last ? last : Math.floor(fz)
  const u = fx - i
  const v = fz - j
  const k = j * verts + i
  const right = h[k + 1]
  const down = h[k + verts]
  if (u + v <= 1) return h[k] + u * (right - h[k]) + v * (down - h[k])
  const far = h[k + verts + 1]
  return far + (1 - u) * (down - far) + (1 - v) * (right - far)
}

/**
 * The parent's surface at each vertex of one of its four children. Fully
 * blended toward these heights, a tile looks exactly like its parent, so one
 * can replace the other without a visible change or a gap at the seams.
 */
export function parentHeights(parent: ArrayLike<number>, qx: number, qz: number, out = new Float32Array(VERTS * VERTS)): Float32Array {
  const half = CELLS / 2
  for (let j = 0, k = 0; j < VERTS; j++)
    for (let i = 0; i < VERTS; i++, k++) {
      const p = (qz * half + (j >> 1)) * VERTS + qx * half + (i >> 1)
      if (!(i & 1)) out[k] = j & 1 ? (parent[p] + parent[p + VERTS]) / 2 : parent[p]
      else out[k] = j & 1 ? (parent[p + 1] + parent[p + VERTS]) / 2 : (parent[p] + parent[p + 1]) / 2
    }
  return out
}

/**
 * Grid positions and triangles, plus a skirt: a strip that hangs from each edge
 * to hide hairline cracks. `position` holds x and z in cells and y = 1 on the skirt.
 */
export function gridGeometry(): { position: Float32Array; index: Uint16Array } {
  const position: number[] = []
  const index: number[] = []
  for (let j = 0; j < VERTS; j++) for (let i = 0; i < VERTS; i++) position.push(i, 0, j)
  for (let j = 0; j < CELLS; j++)
    for (let i = 0; i < CELLS; i++) {
      const a = j * VERTS + i
      const right = a + 1
      const down = a + VERTS
      index.push(a, down, right, right, down, down + 1)
    }
  const edge = (at: (n: number) => [number, number], flip: boolean) => {
    const start = position.length / 3
    for (let n = 0; n < VERTS; n++) {
      const [i, j] = at(n)
      position.push(i, 1, j)
    }
    for (let n = 0; n < CELLS; n++) {
      const [i0, j0] = at(n)
      const [i1, j1] = at(n + 1)
      const a = j0 * VERTS + i0
      const b = j1 * VERTS + i1
      const c = start + n
      if (flip) index.push(a, c, b, b, c, c + 1)
      else index.push(a, b, c, b, c + 1, c)
    }
  }
  edge((n) => [n, 0], false)
  edge((n) => [n, CELLS], true)
  edge((n) => [0, n], true)
  edge((n) => [CELLS, n], false)
  return { position: new Float32Array(position), index: new Uint16Array(index) }
}
