import type { PhysicsService, StaticHandle } from '@gf/physics'
import { Layer } from '@gf/physics'
import { Vector3 } from 'three'
import { SOLID_ICE, type Water } from './water.ts'

/** Meters per side of one sheet, and cells along it. */
const SHEET = 16
const CELLS = 16
/** Depth the sheet drops to where there is no ice, so its rim is a steep edge. */
const HOLE = -60

interface Sheet {
  handle: StaticHandle | null
  /** Tells whether anything has changed. */
  mark: number
  used: number
}

/** Makes ice something to stand on, in sheets around whoever needs them. */
export class IceSheets {
  private readonly water: Water
  private readonly physics: PhysicsService
  private readonly sheets = new Map<string, Sheet>()
  private readonly heights = new Float32Array((CELLS + 1) ** 2)
  private pass = 0
  private wait = 0

  constructor(water: Water, physics: PhysicsService) {
    this.water = water
    this.physics = physics
  }

  /** Sheets that are solid right now. */
  get count() {
    let n = 0
    for (const s of this.sheets.values()) if (s.handle) n++
    return n
  }

  update(dt: number, points: Iterable<{ x: number; z: number }>, reach = 20, now = false) {
    this.wait -= dt
    if (this.wait > 0 && !now) return
    // Ice grows slowly enough that nobody notices a fifth of a second.
    this.wait = 0.2
    this.pass++
    for (const p of points) {
      const [i0, i1] = [Math.floor((p.x - reach) / SHEET), Math.floor((p.x + reach) / SHEET)]
      const [j0, j1] = [Math.floor((p.z - reach) / SHEET), Math.floor((p.z + reach) / SHEET)]
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.check(i, j)
    }
    for (const [key, s] of this.sheets)
      if (s.used < this.pass) {
        s.handle?.remove()
        this.sheets.delete(key)
      }
  }

  private check(i: number, j: number) {
    const key = `${i},${j}`
    let s = this.sheets.get(key)
    if (s?.used === this.pass) return
    if (!s) this.sheets.set(key, (s = { handle: null, mark: 0, used: 0 }))
    s.used = this.pass
    const { water, heights } = this
    const step = SHEET / CELLS
    let mark = 0
    for (let b = 0, k = 0; b <= CELLS; b++)
      for (let a = 0; a <= CELLS; a++, k++) {
        const x = i * SHEET + a * step
        const z = j * SHEET + b * step
        const solid = water.iceAt(x, z) >= SOLID_ICE
        const y = solid ? (water.store.waterAt(x, z) as number) : (water.store.waterAt(x, z) ?? 0) + HOLE
        heights[k] = y
        if (solid) mark = (mark * 31 + k + 1 + Math.round(y * 100)) % 2147483647
      }
    if (mark === s.mark) return
    s.mark = mark
    s.handle?.remove()
    s.handle =
      mark === 0
        ? null
        : this.physics.addStatic(
            { kind: 'heightfield', cells: CELLS, size: SHEET, heights },
            new Vector3((i + 0.5) * SHEET, 0, (j + 0.5) * SHEET),
            null,
            { layer: Layer.terrain, surface: 'ice', friction: 0.05 },
          )
  }

  dispose() {
    for (const s of this.sheets.values()) s.handle?.remove()
    this.sheets.clear()
  }
}
