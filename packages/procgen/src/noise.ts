import { dot, Fn, float, floor, If, Loop, mix, type N, uint, uvec3, vec2, vec3, vec4 } from '@gf/render/tsl'

/**
 * Noise that repeats, for baking seamless textures. Coordinates count lattice
 * cells and `period` says after how many cells the pattern starts over.
 *
 * These are real functions in the compiled shader, so using one many times
 * costs little code. For cheap runtime noise, read the shared noise texture
 * (`noiseAt` in `@gf/render`) instead.
 */

const wrap = (p: N, period: N): N => p.sub(period.mul(floor(p.div(period))))

/** Three random numbers in 0..1 from three whole numbers. Integer math, so every GPU agrees. */
export const random3 = Fn(([p]: [N]) => {
  const v = uvec3(p).mul(uint(1664525)).add(uint(1013904223)).toVar()
  v.x.addAssign(v.y.mul(v.z))
  v.y.addAssign(v.z.mul(v.x))
  v.z.addAssign(v.x.mul(v.y))
  v.assign(v.bitXor(v.shiftRight(uvec3(16, 16, 16))))
  v.x.addAssign(v.y.mul(v.z))
  v.y.addAssign(v.z.mul(v.x))
  v.z.addAssign(v.x.mul(v.y))
  return vec3(v).mul(1 / 4294967295)
}).setLayout({ name: 'gf_random3', type: 'vec3', inputs: [{ name: 'p', type: 'vec3' }] })

/** Smooth gradient noise, about -1..1. */
export const gradientNoise = Fn(([p, period, seed]: [N, N, N]) => {
  const i = floor(p).toVar()
  const f = p.sub(i).toVar()
  const u = f
    .mul(f)
    .mul(f)
    .mul(f.mul(f.mul(6).sub(15)).add(10))
    .toVar()
  const corner = (x: number, y: number) => {
    const o = vec2(x, y)
    const g = random3(vec3(wrap(i.add(o), period), seed))
      .xy.mul(2)
      .sub(1)
    return dot(g.div(g.length().max(0.05)), f.sub(o))
  }
  return mix(mix(corner(0, 0), corner(1, 0), u.x), mix(corner(0, 1), corner(1, 1), u.x), u.y).mul(1.5)
}).setLayout({
  name: 'gf_gradientNoise',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'period', type: 'vec2' },
    { name: 'seed', type: 'float' },
  ],
})

/**
 * Scattered points, one per lattice cell. Returns the distance to the nearest
 * and second nearest, and two random numbers belonging to the nearest.
 */
export const cellNoise = Fn(([p, period, seed, jitter]: [N, N, N, N]) => {
  const i = floor(p).toVar()
  const f = p.sub(i).toVar()
  const near = float(9).toVar()
  const next = float(9).toVar()
  const id = vec2(0).toVar()
  Loop({ start: -1, end: 1, condition: '<=', name: 'y' }, { start: -1, end: 1, condition: '<=', name: 'x' }, ({ x, y }: any) => {
    const o = vec2(float(x), float(y))
    const r = random3(vec3(wrap(i.add(o), period), seed)).toVar()
    const d = o.add(r.xy.sub(0.5).mul(jitter).add(0.5)).sub(f).length().toVar()
    If(d.lessThan(near), () => {
      next.assign(near)
      near.assign(d)
      id.assign(vec2(r.z, r.x.add(r.y.mul(7.13)).fract()))
    }).ElseIf(d.lessThan(next), () => {
      next.assign(d)
    })
  })
  return vec4(near, next, id)
}).setLayout({
  name: 'gf_cellNoise',
  type: 'vec4',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'period', type: 'vec2' },
    { name: 'seed', type: 'float' },
    { name: 'jitter', type: 'float' },
  ],
})

/**
 * The same cells with an exact distance to the nearest border, which gives
 * even gaps between stones. Returns border distance, one random number, and
 * the offset from the cell's center.
 */
export const stoneNoise = Fn(([p, period, seed, jitter]: [N, N, N, N]) => {
  const i = floor(p).toVar()
  const f = p.sub(i).toVar()
  const near = float(9).toVar()
  const toCenter = vec2(0).toVar()
  const cell = vec2(0).toVar()
  const id = float(0).toVar()
  const pointAt = (o: N) => random3(vec3(wrap(i.add(o), period), seed))
  Loop({ start: -1, end: 1, condition: '<=', name: 'y' }, { start: -1, end: 1, condition: '<=', name: 'x' }, ({ x, y }: any) => {
    const o = vec2(float(x), float(y))
    const r = pointAt(o).toVar()
    const d = o.add(r.xy.sub(0.5).mul(jitter).add(0.5)).sub(f).toVar()
    const dd = dot(d, d)
    If(dd.lessThan(near), () => {
      near.assign(dd)
      toCenter.assign(d)
      cell.assign(o)
      id.assign(r.z)
    })
  })
  const edge = float(9).toVar()
  Loop({ start: -2, end: 2, condition: '<=', name: 'y' }, { start: -2, end: 2, condition: '<=', name: 'x' }, ({ x, y }: any) => {
    const o = cell.add(vec2(float(x), float(y)))
    const d = o.add(pointAt(o).xy.sub(0.5).mul(jitter).add(0.5)).sub(f).toVar()
    const across = d.sub(toCenter).toVar()
    If(dot(across, across).greaterThan(0.00001), () => {
      edge.assign(edge.min(dot(toCenter.add(d).mul(0.5), across.normalize())))
    })
  })
  return vec4(edge, id, toCenter.negate())
}).setLayout({
  name: 'gf_stoneNoise',
  type: 'vec4',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'period', type: 'vec2' },
    { name: 'seed', type: 'float' },
    { name: 'jitter', type: 'float' },
  ],
})

/** Flat facets, one tilted plane per cell: the look of chiseled or broken stone. About 0..1. */
export const facetNoise = Fn(([p, period, seed]: [N, N, N]) => {
  const c = stoneNoise(p, period, seed, float(0.95)).toVar()
  const r = random3(vec3(c.y.mul(977).floor(), seed, 7)).toVar()
  const dir = r.xy.sub(0.5).mul(2)
  return r.z.mul(0.5).add(0.25).add(dot(dir, c.zw).mul(0.62))
}).setLayout({
  name: 'gf_facetNoise',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'period', type: 'vec2' },
    { name: 'seed', type: 'float' },
  ],
})
