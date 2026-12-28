import type { PhysicsService, StaticHandle } from '@gf/physics'
import { Layer } from '@gf/physics'
import { Vector3 } from 'three'
import { SOLID_ICE, type Water } from './water.ts'

/** Meters per side of one sheet, and cells along it. */
const SHEET = 16
const CELLS = 16
/** Depth the sheet drops to where there is no ice, so its rim is a steep edge. */
const HOLE = 60
/** Seconds between looks at what has changed. Ice grows slowly enough that nobody notices a fifth of a second. */
const PAUSE = 0.2

interface Sheet {
  i: number
  j: number
  handle: StaticHandle | null
  /** Where there is ice, and how high, boiled down to a number. Tells whether anything has changed. */
  mark: number
  /** The round that last needed it. */
  used: number
  /** Something may have changed since it was made. */
  due: boolean
  /** How deep the cold had gone back then, whether magic had a hand in it, and which tile it was made from. */
  frozen: number
  frosty: boolean
  land: object | null
}

/** Makes ice something to stand on, in sheets around whoever needs them. */
export class IceSheets {
  private readonly water: Water
  private readonly physics: PhysicsService
  private readonly sheets: Sheet[] = []
  private readonly heights = new Float32Array((CELLS + 1) ** 2)
  private round = 0
  private wait = 0
  /** Whose turn it is to be measured. */
  private next = 0

  constructor(water: Water, physics: PhysicsService) {
    this.water = water
    this.physics = physics
  }

  /** Sheets that are solid right now. */
  get count() {
    let n = 0
    for (const s of this.sheets) if (s.handle) n++
    return n
  }

  /** `now` freezes everything at once, for loading screens. */
  update(dt: number, points: readonly { x: number; z: number }[], reach = 20, now = false) {
    this.wait -= dt
    if (this.wait <= 0 || now) {
      this.wait = PAUSE
      this.look(points, reach)
    }
    // Measuring a sheet takes a while, so that's one at a time, and every sheet gets its turn.
    const { sheets } = this
    for (let n = sheets.length; n > 0; n--) {
      this.next = (this.next + 1) % sheets.length
      const s = sheets[this.next]
      if (!s.due) continue
      this.freeze(s)
      if (!now) break
    }
  }

  /** Find the sheets that somebody needs, and those that may have changed. */
  private look(points: readonly { x: number; z: number }[], reach: number) {
    const { water, sheets } = this
    this.round++
    for (const p of points) {
      const last = Math.floor((p.x + reach) / SHEET)
      const end = Math.floor((p.z + reach) / SHEET)
      for (let j = Math.floor((p.z - reach) / SHEET); j <= end; j++)
        for (let i = Math.floor((p.x - reach) / SHEET); i <= last; i++) this.need(i, j)
    }
    let kept = 0
    for (const s of sheets) {
      if (s.used < this.round) {
        s.handle?.remove()
        continue
      }
      sheets[kept++] = s
      const [x, z] = [s.i * SHEET, s.j * SHEET]
      const frosty = water.isFrosty(x, z, x + SHEET, z + SHEET)
      const land = water.store.tileAt(x + SHEET / 2, z + SHEET / 2)
      // The cold deepens over days, and frost from magic comes and goes.
      if (frosty || s.frosty || Math.abs(water.frozen - s.frozen) > 0.004 || land !== s.land) s.due = true
      s.frosty = frosty
      s.land = land
    }
    sheets.length = kept
  }

  private need(i: number, j: number) {
    for (const s of this.sheets)
      if (s.i === i && s.j === j) {
        s.used = this.round
        return
      }
    this.sheets.push({ i, j, handle: null, mark: 0, used: this.round, due: true, frozen: 0, frosty: false, land: null })
  }

  private freeze(s: Sheet) {
    const { water, heights } = this
    s.due = false
    s.frozen = water.frozen
    const x0 = s.i * SHEET
    const z0 = s.j * SHEET
    let mark = 0
    let solid = 0
    let lowest = Number.POSITIVE_INFINITY
    // Dry land and summer are the usual case, and cost nothing.
    if ((water.frozen > 0 || s.frosty) && water.store.mayBeWet(x0, z0, x0 + SHEET, z0 + SHEET))
      for (let b = 0, k = 0; b <= CELLS; b++)
        for (let a = 0; a <= CELLS; a++, k++) {
          const x = x0 + (a * SHEET) / CELLS
          const z = z0 + (b * SHEET) / CELLS
          heights[k] = Number.NaN
          if (water.iceAt(x, z) < SOLID_ICE) continue
          heights[k] = water.store.waterAt(x, z) as number
          lowest = Math.min(lowest, heights[k])
          mark = (Math.imul(mark, 31) + Math.imul(k + 1, 7919) + Math.round(heights[k] * 100)) | 0
          solid++
        }
    if (mark === s.mark && solid > 0 === (s.handle !== null)) return
    s.mark = mark
    s.handle?.remove()
    s.handle = null
    if (solid === 0) return
    for (let k = 0; k < heights.length; k++) if (Number.isNaN(heights[k])) heights[k] = lowest - HOLE
    s.handle = this.physics.addStatic(
      { kind: 'heightfield', cells: CELLS, size: SHEET, heights },
      new Vector3(x0 + SHEET / 2, 0, z0 + SHEET / 2),
      null,
      { layer: Layer.terrain, surface: 'ice', friction: 0.05 },
    )
  }

  dispose() {
    for (const s of this.sheets) s.handle?.remove()
    this.sheets.length = 0
  }
}
