import type { CreatureDef } from './creature/define.ts'
import type { CharacterDef } from './model/character.ts'

/** Anything that can be put on stage: a person, an animal, a monster. */
export type LookDef = CharacterDef | CreatureDef

/**
 * Everyone who can be put on stage, by id. `defineCharacter` and
 * `defineCreature` add to it, and entities name one in their `Look`.
 */
export const looks = new Map<string, LookDef>()

/** Definitions made without a name get one from what they contain. */
const unnamed = new WeakMap<LookDef, string>()
let count = 0

/** The id a definition goes by, registering it if nobody has. */
export function lookId(def: LookDef): string {
  const named = def.id ?? def.name
  if (named) {
    if (looks.get(named) !== def) looks.set(named, def)
    return named
  }
  let id = unnamed.get(def)
  if (!id) {
    id = `look-${++count}`
    unnamed.set(def, id)
    looks.set(id, def)
  }
  return id
}

export const isCreature = (d: LookDef): d is CreatureDef => 'like' in d || 'plan' in d
