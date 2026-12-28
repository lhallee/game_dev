import { type Game, hypot } from '@gf/core'
import { idOf, Places } from '@gf/story'
import { type ClearingSite, edgeOf, type LandSource } from '@gf/world'
import type { GameDef } from './define.ts'
import { housedPlaces } from './houses.ts'

/** Plants that need less room than this, in meters around the foot, may stay: grass, flowers, and low bushes. */
const TREE = 0.9
const OPEN: ReadonlySet<string> = new Set(['settlement', 'building', 'camp', 'arena'])

/**
 * The ground people use: villages, camps, and the arenas of fights. Trees keep
 * off it. A place tagged 'wooded' keeps its trees, and any place tagged 'clear'
 * loses them. Towns with houses decide for themselves what grows between them.
 */
export function clearingsOf(def: GameDef, land: LandSource): ClearingSite[] {
  const { content } = def
  if (!content) return []
  const { frame } = land
  const places = new Places(content, frame ? (lat, lon) => frame.toWorld(lat, lon) : undefined)
  const housed = housedPlaces(def, land)
  const all = content.all('place')
  const known = new Set(all.map((p) => p.id))
  const out: ClearingSite[] = []
  for (const p of all) {
    if (p.tags?.includes('wooded') || !(OPEN.has(p.kind ?? '') || p.tags?.includes('clear'))) continue
    if (housed.has(p.id) && !p.tags?.includes('clear')) continue
    const { x, z } = places.positionOf(p.id)
    out.push({ x, z, radius: p.radius })
  }
  for (const e of content.all('encounter')) {
    // Mistakes are reported all at once, before the game begins.
    if (!e.arena || !known.has(idOf(e.at))) continue
    const { x, z } = places.positionOf(e.at)
    out.push({ x, z, radius: e.arena.radius + 4 })
  }
  return out.filter((c) => Number.isFinite(c.x) && c.radius > 0)
}

/** Keeps trees off some ground. */
export function keepClear(game: Game, sites: readonly ClearingSite[]): void {
  for (const c of sites) {
    const reach = c.radius * 1.2
    game.maybe('plants')?.keepOut(c.x - reach, c.z - reach, c.x + reach, c.z + reach, (x, z, room) => {
      if (room < TREE) return false
      return hypot(x - c.x, z - c.z) < edgeOf(c, x, z) + room * 0.5
    })
  }
}

/** An open line of sight between two points, for a camera that looks from one to the other. */
export function lane(game: Game, ax: number, az: number, bx: number, bz: number, width: number): void {
  const dx = bx - ax
  const dz = bz - az
  const length = Math.max(1e-3, dx * dx + dz * dz)
  const box = [Math.min(ax, bx) - width, Math.min(az, bz) - width, Math.max(ax, bx) + width, Math.max(az, bz) + width] as const
  game.maybe('plants')?.keepOut(...box, (px, pz, room) => {
    if (room < TREE) return false
    const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / length))
    return hypot(px - ax - dx * t, pz - az - dz * t) < width + room
  })
}
