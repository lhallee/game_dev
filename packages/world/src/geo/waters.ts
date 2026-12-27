import { inflateSync } from 'fflate'
import { loadData } from './data.ts'

/** A lake or river on the map, from Natural Earth. Good to about 100 meters. */
export interface MappedWater {
  kind: 'lake' | 'reservoir' | 'river' | 'canal'
  name: string
  /** When a reservoir was filled or a canal opened, if known. */
  year: number | null
  /** Longitude and latitude in turn. Rings for lakes, lines for rivers. */
  parts: Float32Array[]
  west: number
  south: number
  east: number
  north: number
}

const KINDS = { l: 'lake', r: 'reservoir', v: 'river', c: 'canal' } as const

/** Names and outlines of the world's larger lakes and rivers. */
export class MappedWaters {
  readonly all: MappedWater[]
  private static shared: Promise<MappedWaters> | null = null

  static load(): Promise<MappedWaters> {
    MappedWaters.shared ??= loadData(new URL('../../data/waters.bin', import.meta.url)).then((b) => new MappedWaters(b))
    return MappedWaters.shared
  }

  constructor(bytes: Uint8Array) {
    const raw = inflateSync(bytes)
    const length = new DataView(raw.buffer, raw.byteOffset).getUint32(0, true)
    const head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + length))) as {
      unit: number
      shapes: { t: keyof typeof KINDS; n: string; y?: number; p: number }[]
    }
    let at = 4 + length
    const next = () => {
      let v = 0
      let scale = 1
      for (;;) {
        const b = raw[at++]
        v += (b & 127) * scale
        if (b < 128) break
        scale *= 128
      }
      return v % 2 ? -(v + 1) / 2 : v / 2
    }
    this.all = head.shapes.map((s) => {
      let [west, south, east, north] = [180, 90, -180, -90]
      const parts = Array.from({ length: s.p }, () => {
        const points = new Float32Array(next() * 2)
        let x = 0
        let y = 0
        for (let i = 0; i < points.length; i += 2) {
          x += next()
          y += next()
          const lon = x * head.unit
          const lat = y * head.unit
          points[i] = lon
          points[i + 1] = lat
          if (lon < west) west = lon
          if (lon > east) east = lon
          if (lat < south) south = lat
          if (lat > north) north = lat
        }
        return points
      })
      return { kind: KINDS[s.t], name: s.n, year: s.y ?? null, parts, west, south, east, north }
    })
  }

  /** Waters whose bounds touch a box, in degrees. */
  within(south: number, west: number, north: number, east: number): MappedWater[] {
    return this.all.filter((w) => w.south <= north && w.north >= south && w.west <= east && w.east >= west)
  }
}
