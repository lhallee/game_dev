import { clamp, hypot, smoothstep } from '@gf/core'
import { CleanElevation, copyTile } from './clean.ts'
import type { ElevationTiles } from './elevation.ts'
import { TILE } from './mercator.ts'
import type { LandPack } from './pack.ts'
import { bicubic } from './raster.ts'

/** Pixels over which smooth heights bend to meet a sharper neighbor. */
const BEND = 56

/**
 * Heights from baked packs, and streamed where no pack reaches. Around its
 * finest squares a pack answers with coarser ones instead of asking the
 * network, so a game looks the same online and off.
 */
export class PackedElevation extends CleanElevation {
  private readonly packs: LandPack[]
  /** Zoom levels of heights in any of the packs, finest first. */
  private readonly zooms: number[]

  constructor(tiles: ElevationTiles, packs: LandPack[], keep: number) {
    super(tiles, keep)
    this.packs = packs.filter((p) => p.info.heights.length > 0)
    this.zooms = [...new Set(this.packs.flatMap((p) => p.info.heights))].sort((a, b) => b - a)
  }

  protected override async clean(z: number, x: number, y: number): Promise<Float32Array> {
    for (const p of this.packs) {
      const t = await p.heights(z, x, y)
      if (t) return t
    }
    const up = await this.above(z, x, y)
    return up === null ? super.clean(z, x, y) : this.enlarge(z, x, y, up)
  }

  /** Whether a pack holds exactly this tile. */
  private async holds(z: number, x: number, y: number): Promise<boolean> {
    const n = 2 ** z
    for (const p of this.packs) if (await p.hasHeights(z, ((x % n) + n) % n, y)) return true
    return false
  }

  /** The finest zoom at which a pack holds a tile that contains this one, or null. */
  private async above(z: number, x: number, y: number): Promise<number | null> {
    for (const up of this.zooms) {
      const k = 2 ** (z - up)
      if (up < z && (await this.holds(up, Math.floor(x / k), Math.floor(y / k)))) return up
    }
    return null
  }

  /** A tile read smoothly from a coarser one, and bent to meet the neighbors that are baked more sharply. */
  private async enlarge(z: number, x: number, y: number, up: number): Promise<Float32Array> {
    const k = 2 ** (z - up)
    // Leaves room for the edges of the neighbors and for reading smoothly.
    const x0 = Math.floor((x * TILE - 2) / k) - 2
    const y0 = Math.floor((y * TILE - 2) / k) - 2
    const side = Math.ceil((TILE + 4) / k) + 5
    const h = await this.around(up, Math.floor(x / k), Math.floor(y / k), x0, y0, side)
    const smooth = (c: number, j: number) =>
      bicubic(h, side, side, (x * TILE + c + 0.5) / k - 0.5 - x0, (y * TILE + j + 0.5) / k - 0.5 - y0)

    /** For each sharper neighbor, how far its edge lies above the smooth heights there. */
    const rims: { dx: number; dy: number; off: (along: number) => number }[] = []
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx === 0 && dy === 0) || !(await this.holds(z, x + dx, y + dy))) continue
        const t = await this.get(z, x + dx, y + dy)
        // The pixel across the edge from pixel `i`, in this tile's count and in the neighbor's.
        const here = (d: number, i: number) => (d === 0 ? i : d < 0 ? -1 : TILE)
        const there = (d: number, i: number) => (d === 0 ? i : d < 0 ? TILE - 1 : 0)
        const gap = Float32Array.from(
          { length: dx !== 0 && dy !== 0 ? 1 : TILE },
          (_, i) => t[there(dy, i) * TILE + there(dx, i)] - smooth(here(dx, i), here(dy, i)),
        )
        rims.push({ dx, dy, off: (along) => gap[gap.length === 1 ? 0 : along] })
      }

    const out = new Float32Array(TILE * TILE)
    for (let j = 0, i = 0; j < TILE; j++)
      for (let c = 0; c < TILE; c++, i++) {
        out[i] = smooth(c, j)
        let sum = 0
        let weight = 0
        let pull = 0
        for (const r of rims) {
          const across = r.dx < 0 ? c + 1 : r.dx > 0 ? TILE - c : 0
          const down = r.dy < 0 ? j + 1 : r.dy > 0 ? TILE - j : 0
          const d = hypot(across, down)
          if (d >= BEND) continue
          const w = 1 / (d * d)
          sum += w * r.off(r.dx !== 0 ? j : c)
          weight += w
          pull = Math.max(pull, 1 - smoothstep(1, BEND, d))
        }
        if (weight > 0) out[i] += (sum / weight) * pull
      }
    return out
  }

  /** A window of a baked zoom around one of its tiles. Where no pack has the next tile over, the edge goes on flat. */
  private async around(z: number, x: number, y: number, x0: number, y0: number, side: number): Promise<Float32Array> {
    const home = await this.get(z, x, y)
    const out = new Float32Array(side * side)
    for (let j = 0, i = 0; j < side; j++)
      for (let c = 0; c < side; c++, i++)
        out[i] = home[clamp(y0 + j - y * TILE, 0, TILE - 1) * TILE + clamp(x0 + c - x * TILE, 0, TILE - 1)]
    for (let ty = Math.floor(y0 / TILE); ty * TILE < y0 + side; ty++)
      for (let tx = Math.floor(x0 / TILE); tx * TILE < x0 + side; tx++) {
        if ((tx === x && ty === y) || (!(await this.holds(z, tx, ty)) && (await this.above(z, tx, ty)) === null)) continue
        copyTile(await this.get(z, tx, ty), tx, ty, out, x0, y0, side, side)
      }
    return out
  }
}
