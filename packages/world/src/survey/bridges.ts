import { clamp, hypot, lerp } from '@gf/core'
import { DRY, type LandSource } from '../source.ts'
import { heightIn, type LandRaster, readLand, sampleAt } from './ground.ts'

/** What carries a road over a stream: planks for people on foot, planks for carts, a stone arch, or ropes. */
export type BridgeKind = 'wood' | 'cart' | 'stone' | 'rope'

/** Where a road meets a stream that's narrow enough for a bridge. */
export interface Bridge {
  id: string
  /** The road's id. */
  road: string
  kind: BridgeKind
  /** The middle of the deck, at the height where it leaves the banks. */
  x: number
  y: number
  z: number
  /** Radians. The deck runs along its own Z axis. */
  yaw: number
  /** Meters from one end to the other. */
  length: number
  /** Meters along the road where it begins and ends. */
  from: number
  to: number
}

interface Point {
  x: number
  y: number
  z: number
}

/** Meters between samples of the land, and of the 64 by 64 squares it's read in. */
const CELL = 2
const SQUARE = CELL * 64
/** Meters of water that a bridge can cross. A road goes down to anything wider, as to a ford or a ferry. */
const MOST: Record<BridgeKind, number> = { wood: 22, cart: 22, stone: 13, rope: 26 }
/** Meters of each bank that the deck lies on. The land near a player has a sample every meter or two, so its shore isn't known better than that. */
export const LANDING = 1.8
/** Meters above the water. */
const CLEAR = 0.55
/** Two channels with less dry ground than this in between share one bridge. */
const ISLAND = 5

/**
 * Find where bridges belong along part of a road. `along` says how many meters
 * from its start each point is. Only those whose middle lies between `from` and
 * `to` count, so that neighboring parts never both report one.
 */
export async function findBridges(
  source: LandSource,
  road: { id: string; kind: BridgeKind; points: readonly Point[]; along: Float64Array },
  from: number,
  to: number,
): Promise<Bridge[]> {
  const { points, along, kind } = road
  const most = MOST[kind]
  const end = along[along.length - 1]
  const [a, b] = [Math.max(0, from - most - LANDING), Math.min(end, to + most + LANDING)]
  let k = 0
  const at = (d: number): Point => {
    while (k > 0 && along[k] > d) k--
    while (k + 2 < along.length && along[k + 1] < d) k++
    const t = clamp((d - along[k]) / Math.max(1e-6, along[k + 1] - along[k]), 0, 1)
    const [p, q] = [points[k], points[k + 1]]
    return { x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t), z: lerp(p.z, q.z, t) }
  }
  const squares = new Map<string, Promise<LandRaster>>()
  const landAt = (p: Point) => {
    const [i, j] = [Math.floor(p.x / SQUARE), Math.floor(p.z / SQUARE)]
    let s = squares.get(`${i},${j}`)
    if (!s) squares.set(`${i},${j}`, (s = readLand(source, (i + 0.5) * SQUARE, (j + 0.5) * SQUARE, 1, CELL)))
    return s
  }

  /** Stretches of water, in meters along the road, and how high it stands. */
  const wet: { from: number; to: number; level: number }[] = []
  const line = Array.from({ length: Math.floor(b - a) + 1 }, (_, i) => a + i)
  const lands = await Promise.all(line.map((d) => landAt(at(d))))
  for (const [i, d] of line.entries()) {
    const p = at(d)
    const level = lands[i].water[sampleAt(lands[i], p.x, p.z)]
    if (level === DRY || level - heightIn(lands[i], p.x, p.z) < 0.1) continue
    const last = wet[wet.length - 1]
    if (last && d - last.to < ISLAND) {
      last.to = d
      last.level = Math.max(last.level, level)
    } else wet.push({ from: d, to: d, level })
  }

  const out: Bridge[] = []
  for (const w of wet) {
    const [start, stop] = [w.from - 0.5 - LANDING, w.to + 0.5 + LANDING]
    const middle = (start + stop) / 2
    // Water at the end of the road isn't something to cross.
    if (middle < from || middle >= to || w.to - w.from > most || start < 0 || stop > end) continue
    const [p, q] = [at(start), at(stop)]
    const [lp, lq] = await Promise.all([landAt(p), landAt(q)])
    const banks = (heightIn(lp, p.x, p.z) + heightIn(lq, q.x, q.z)) / 2
    out.push({
      id: `${road.id}@${Math.round(middle)}`,
      road: road.id,
      kind,
      x: (p.x + q.x) / 2,
      // Between the two banks, so that one side is cut and the other filled by as little as possible.
      y: Math.max(banks, w.level + CLEAR),
      z: (p.z + q.z) / 2,
      yaw: Math.atan2(q.x - p.x, q.z - p.z),
      length: hypot(q.x - p.x, q.z - p.z),
      from: start,
      to: stop,
    })
  }
  return out
}
