import { hypot } from '@gf/core'
import { Rpg } from '@gf/rpg'
import { type Content, type Point, playAhead, type StorySave } from '@gf/story'
import type { GameDef } from './define.ts'

export interface Later {
  save: StorySave
  x: number
  z: number
  /** Which way to face, if there is something to face. */
  yaw?: number
}

/** The story as it stands when `part` begins, and where the player would be by then. `map` places latitude and longitude in the world. */
export function storyAt(def: GameDef, content: Content, part: string, map: (lat: number, lon: number) => Point): Later {
  const known = content
    .all('campaign')
    .flatMap((c) => c.acts.flatMap((a) => a.chapters.flatMap((h) => [a.id, h.id, ...h.beats.map((b) => b.id)])))
  if (!known.includes(part))
    throw new Error(`The story has no part called "${part}". There are: ${known.join(', ') || 'none, because it has no campaign'}`)
  const story = playAhead(content, part, { project: map, setup: (s) => void (def.without?.includes('rpg') || new Rpg(s, def.rpg)) })
  if (!story) throw new Error(`No simulated player ever reached "${part}". Run pnpm story to find out where they get stuck.`)
  const { places, encounters } = story
  const save = story.save()
  const here = places.at()
  if (!here) return { save, x: places.player.x, z: places.player.z }

  let at = places.standAt(here.id)
  let yaw: number | undefined
  if (encounters.active.length) {
    // Simulated players land in the middle of a fight. Arrive at its edge instead, from the last place on the way.
    const middle = places.positionOf(here.id)
    const far = (id: string) => {
      const p = places.positionOf(id)
      return hypot(p.x - middle.x, p.z - middle.z)
    }
    const before = [...places.found].filter((id) => id !== here.id).sort((a, b) => far(a) - far(b))[0]
    const from = before === undefined ? { x: middle.x, z: middle.z + 1 } : places.positionOf(before)
    const k = (here.radius * 0.9) / (hypot(from.x - middle.x, from.z - middle.z) || 1)
    at = { x: middle.x + (from.x - middle.x) * k, z: middle.z + (from.z - middle.z) * k }
    yaw = Math.atan2(at.x - middle.x, at.z - middle.z)
  }
  save.places.player = [at.x, at.z]
  const { last } = save.checkpoints
  if (last?.place === here.id) save.checkpoints.last = { ...last, ...at }
  return { save, ...at, yaw }
}
