import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { GameDef } from '../../packages/kit/src/define.ts'
import { Places } from '../../packages/story/src/index.ts'
import type { LandSource } from '../../packages/world/src/source.ts'
import { type GameInfo, UserError } from './games.ts'
import { useGameLand } from './geo-node.ts'

/** Read a game's definition the way every tool does, with its land ready to load from disk. */
export async function loadGame(game: GameInfo): Promise<GameDef> {
  useGameLand(game.dir)
  const { default: def } = (await import(pathToFileURL(join(game.dir, 'src/game.ts')).href)) as { default?: GameDef }
  if (!def?.world) throw new UserError(`games/${game.slug}/src/game.ts has no game in it. End it with: export default defineGame({ ... })`)
  return def
}

export interface GameLand {
  title: string
  land: LandSource
  /** Where to look, in meters. */
  center: { x: number; z: number }
  /** Name of the place in the middle, if it's one of the story's. */
  around: string | null
}

/** A game's land, and a point on it: one of its places, a position, or where the game begins. */
export async function gameLand(game: GameInfo, around?: string): Promise<GameLand> {
  const def = await loadGame(game)
  const { land: given, start } = def.world
  const land = typeof given === 'function' ? await given() : given
  const { frame } = land
  const places = def.content && new Places(def.content, frame ? (lat, lon) => frame.toWorld(lat, lon) : undefined)
  const all = def.content?.all('place') ?? []
  const [campaign] = def.content?.all('campaign') ?? []
  const wanted = around ?? start ?? campaign?.begin?.place ?? all[0]?.id
  const at = (p: unknown): { x: number; z: number } | null => {
    if (typeof p === 'object' && p !== null) {
      if ('lat' in p && 'lon' in p) return frame ? frame.toWorld(p.lat as number, p.lon as number) : null
      if (Array.isArray(p)) return { x: p[0], z: p[1] }
      if ('id' in p) return at(p.id)
    }
    const two = typeof p === 'string' && p.match(/^\s*\[?\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]?\s*$/)
    if (two) return { x: Number(two[1]), z: Number(two[2]) }
    return typeof p === 'string' && all.some((x) => x.id === p) ? (places?.positionOf(p) ?? null) : null
  }
  const center = wanted === undefined ? { x: 0, z: 0 } : at(wanted)
  if (!center)
    throw new UserError(`${def.title} has no place "${around}". Try ${all.map((p) => p.id).join(', ') || 'a position such as "120,-300"'}.`)
  const id = typeof wanted === 'string' ? wanted : (wanted as { id?: string } | undefined)?.id
  return { title: def.title, land, center, around: all.find((p) => p.id === id)?.name ?? null }
}
