import { hypot } from '@gf/core'
import type { LandNode } from '../terrain/quadtree.ts'
import type { ShapedTile } from '../terrain/shape.ts'

/** Twice the planet's radius, stretched because air bends light along the curve. */
const BEND = 2 * 6_371_000 * 1.17
/** Places in a tile to look for, and steps along each line of sight. */
const SPOTS = 12
const STEPS = 20
/** Frames before a tile is looked at again. Hidden water sooner, because its mirror image must be there when it comes into view. */
const FRESH = { open: 30, hidden: 8 }
/** Tiles looked at in one frame at most. */
const PER_FRAME = 3

/**
 * Tells whether water is in plain view or behind hills. A mirror image costs
 * about as much as the picture itself, so it's worth knowing that nobody would
 * see it. Until it has looked, it assumes that the water shows.
 */
export class WaterSight {
  private readonly spots = new WeakMap<ShapedTile, Uint16Array>()
  private readonly known = new WeakMap<LandNode, { frame: number; open: boolean; data: ShapedTile }>()
  private readonly heightAt: (x: number, z: number) => number
  private frame = 0
  private left = PER_FRAME

  constructor(heightAt: (x: number, z: number) => number) {
    this.heightAt = heightAt
  }

  /** Call once per frame, before asking. */
  tick() {
    this.frame++
    this.left = PER_FRAME
  }

  open(n: LandNode, eye: { x: number; y: number; z: number }): boolean {
    const { data } = n
    if (!data?.water) return false
    const k = this.known.get(n)
    if (k && k.data === data && (this.frame - k.frame < (k.open ? FRESH.open : FRESH.hidden) || this.left <= 0)) return k.open
    if (this.left-- <= 0) return true
    const open = this.look(n, data, eye)
    this.known.set(n, { frame: this.frame, open, data })
    return open
  }

  private look(n: LandNode, data: ShapedTile, eye: { x: number; y: number; z: number }): boolean {
    let list = this.spots.get(data)
    if (!list) this.spots.set(data, (list = wetSpots(data)))
    const verts = Math.sqrt(data.heights.length)
    const cell = n.size / (verts - 1)
    const water = data.water as Float32Array
    for (const i of list) {
      const x = n.x + (i % verts) * cell
      const z = n.z + Math.floor(i / verts) * cell
      if (this.clear(eye, x, water[i], z)) return true
    }
    return false
  }

  /** Nothing but air between two points, as far as the land goes. */
  private clear(eye: { x: number; y: number; z: number }, x: number, y: number, z: number): boolean {
    const far = hypot(x - eye.x, z - eye.z)
    // The planet curves away under both the water and whatever stands in between.
    const end = y - far ** 2 / BEND
    for (let k = 1; k < STEPS; k++) {
      // Closer together near the eye, where a small rise hides a lot.
      const t = (k / STEPS) ** 1.6
      const ground = this.heightAt(eye.x + (x - eye.x) * t, eye.z + (z - eye.z) * t)
      // Generous, because waves rise and water shows through gaps between the places looked at.
      if (ground - (far * t) ** 2 / BEND > eye.y + (end - eye.y) * t + 1 + far * 0.002) return false
    }
    return true
  }
}

/** Up to `SPOTS` vertices of a tile that are under water, spread over all of them. */
function wetSpots(data: ShapedTile): Uint16Array {
  const water = data.water as Float32Array
  const wet: number[] = []
  for (let i = 0; i < water.length; i++) if (water[i] > data.heights[i] + 0.02) wet.push(i)
  if (wet.length <= SPOTS) return new Uint16Array(wet)
  return Uint16Array.from({ length: SPOTS }, (_, k) => wet[Math.floor(((k + 0.5) * wet.length) / SPOTS)])
}
