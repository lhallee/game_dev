import { type Content, Places } from '@gf/story'
import { type LandSource, type RoadSite, type Roads, withRoads } from '@gf/world'
import type { GameDef, RoadDef } from './define.ts'

/** What to call a road that has no id of its own. */
export const roadId = (r: RoadDef, i: number) => r.id ?? `road-${i + 1}`

/**
 * Lays the game's roads. Towns go on top afterward, so that a main street
 * follows the road that comes in.
 */
export function withWays(def: GameDef, land: LandSource): LandSource & { roads?: Roads } {
  const roads = def.world.roads ?? []
  if (!roads.length) return land
  const { frame } = land
  const project = frame ? (lat: number, lon: number) => frame.toWorld(lat, lon) : undefined
  const places = def.content && new Places(def.content, project)
  const spot = (at: RoadDef['through'][number]) => {
    if (typeof at === 'string') return places && known(def.content, at) ? places.positionOf(at) : null
    if ('lat' in at) return project ? project(at.lat, at.lon) : null
    return { x: at[0], z: at[1] }
  }
  const sites: RoadSite[] = roads.map(({ through, ...r }, i) => ({
    ...r,
    id: roadId(r as RoadDef, i),
    // Mistakes are reported all at once, before the game begins.
    through: through.map(spot).flatMap((p) => (p && Number.isFinite(p.x) ? [{ x: p.x, z: p.z }] : [])),
  }))
  return withRoads(
    land,
    sites.filter((r) => r.through.length > 1),
  )
}

const known = (content: Content | undefined, id: string) => !!content?.all('place').some((p) => p.id === id)
