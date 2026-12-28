/**
 * Finds what the tools draw by name, among ours and whatever a game has
 * defined. To bring a game's own, have Node load its file first:
 *
 *   node --import ./games/my-game/src/looks.ts packages/anim/tools/preview.ts out.png miller
 */
import '../src/cast.ts'
import '../src/creature/presets.ts'
import '../src/clips/index.ts'
import { type Clip, clips, findClip } from '../src/clip/clip.ts'
import { motions } from '../src/creature/acts.ts'
import { creatureAsset } from '../src/creature/asset.ts'
import type { CreatureDef } from '../src/creature/define.ts'
import { resolve } from '../src/creature/resolve.ts'
import { isCreature, looks } from '../src/looks.ts'
import type { CharacterDef, CharacterModel } from '../src/model/character.ts'
import { buildCharacter } from '../src/model/character.ts'

const named = (creature: boolean) => [...looks].filter(([, d]) => isCreature(d) === creature).map(([id]) => id)
/** Everybody with a painted face. */
export const people = () => named(false)
/** Every creature that has a body here, and not in another package. */
export const creatures = () => named(true).filter((id) => resolve(looks.get(id) as CreatureDef).plan !== 'none')

const unknown = (what: string, names: string[]) =>
  new Error(
    `${what} There are: ${names.join(', ')}. To add your game's own, start with: node --import ./games/my-game/src/looks.ts packages/anim/tools/...`,
  )

export function person(name: string): CharacterDef {
  const def = looks.get(name)
  if (!def) throw unknown(`Nobody is called "${name}".`, people())
  if (isCreature(def)) throw new Error(`"${name}" is a creature. Draw it with tools/creatures.ts, or its motions with tools/motions.ts.`)
  return def
}

export function creature(name: string): CreatureDef {
  const def = looks.get(name)
  if (!def) throw unknown(`There is no creature "${name}".`, creatures())
  if (!isCreature(def)) throw new Error(`"${name}" is a person. Draw them with tools/preview.ts, or their motions with tools/strip.ts.`)
  if (def.plan === 'none')
    throw new Error(`"${name}" gets its body from ${def.drawnBy ?? 'another package'}, so it can only be seen with pnpm shot.`)
  return def
}

/** The model of anyone who moves like a person, which some monsters do. */
export function upright(name: string, detail: number): CharacterModel {
  const def = looks.get(name)
  if (!def)
    throw unknown(`Nobody is called "${name}".`, [...people(), ...creatures().filter((id) => resolve(creature(id)).plan === 'fiend')])
  if (!isCreature(def)) return buildCharacter(def, detail)
  const asset = creatureAsset(def)
  if (asset.kind !== 'person') throw new Error(`"${name}" doesn't move like a person. Draw its motions with tools/motions.ts.`)
  return asset.person.model
}

/** A clip by name, for people. */
export function motion(name: string): Clip {
  const c = findClip(name)
  if (!c) throw unknown(`There is no clip "${name}".`, [...clips.keys()])
  return c
}
/** Complain about a motion that a creature doesn't have. */
export const noMotion = (who: string, name: string) => unknown(`"${who}" has no motion for "${name}".`, [...motions.keys()])
