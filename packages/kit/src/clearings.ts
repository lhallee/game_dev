import { type Game, simplex2 } from '@gf/core'

/** Plants that need less room than this, in meters around the foot, may stay: grass, flowers, and low bushes. */
const TREE = 0.9
const OPEN: ReadonlySet<string> = new Set(['settlement', 'building', 'camp', 'arena'])

/**
 * Keeps trees off the ground people use: villages, camps, and the arenas of
 * fights. A place tagged 'wooded' keeps its trees, and any place tagged
 * 'clear' loses them. Towns with houses decide for themselves what grows
 * between them.
 */
export function keepClear(game: Game, housed: ReadonlySet<string>): void {
  if (!game.maybe('plants')) return
  const { content, places } = game.service('story')
  for (const p of content.all('place')) {
    if (p.tags?.includes('wooded') || !(OPEN.has(p.kind ?? '') || p.tags?.includes('clear'))) continue
    if (housed.has(p.id) && !p.tags?.includes('clear')) continue
    const { x, z } = places.positionOf(p.id)
    clearing(game, x, z, p.radius)
  }
  for (const e of content.all('encounter')) {
    if (!e.arena) continue
    const { x, z } = places.positionOf(e.at)
    clearing(game, x, z, e.arena.radius + 4)
  }
}

/** A round clearing. Its edge wanders, because nobody clears land with a compass. */
export function clearing(game: Game, x: number, z: number, radius: number): void {
  const reach = radius * 1.2
  game.maybe('plants')?.keepOut(x - reach, z - reach, x + reach, z + reach, (px, pz, room) => {
    if (room < TREE) return false
    const edge = radius * (1 + 0.2 * simplex2(px / radius + x, pz / radius + z))
    return Math.hypot(px - x, pz - z) < edge + room * 0.5
  })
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
    return Math.hypot(px - ax - dx * t, pz - az - dz * t) < width + room
  })
}
