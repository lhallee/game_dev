import '../cast.ts'
import { creatureAsset } from '../creature/asset.ts'
import { characterAsset, LEVELS } from '../look/person.ts'
import { isCreature, type LookDef, looks } from '../looks.ts'
import { Actor } from '../play/actor.ts'
import { Beast } from '../play/beast.ts'
import type { Performer } from '../play/performer.ts'
import type { ActorOptions } from '../play/puppet.ts'

const warned = new Set<string>()

/** Find a look by id. Unknown ones are reported once and get a plain stand-in, so a typo never stops a game. */
export function findLook(id: string): LookDef {
  const def = looks.get(id)
  if (def) return def
  if (!warned.has(id)) {
    warned.add(id)
    console.warn(
      `Nobody looks like "${id}", so a stand-in plays the part. Make one with defineCharacter({ id: '${id}', ... }) or defineCreature, or use one of: ${[...looks.keys()].sort().join(', ')}`,
    )
  }
  return looks.get('traveler') as LookDef
}

/** Whether everything heavy about a look has been built already. */
export function isBuilt(def: LookDef): boolean {
  return isCreature(def) ? creatureAsset.has(def) : characterAsset.has(def)
}

/**
 * Put a look on stage by hand, for scenes, tools, and tests:
 *
 *   const wolf = perform(PRESETS.wolf)
 *   render.add(wolf.object)
 *   wolf.act('howl')
 *   // each frame
 *   wolf.update(dt)
 */
export function perform(what: LookDef | string, o: ActorOptions = {}): Performer {
  const def = typeof what === 'string' ? findLook(what) : what
  const look = o.look ?? def.id ?? def.name ?? ''
  if (!isCreature(def)) return new Actor(characterAsset(def), { ...o, look })
  const asset = creatureAsset(def)
  return asset.kind === 'person' ? new Actor(asset.person, { ...o, look }) : new Beast(asset, { ...o, look })
}

/** Build every level of detail of a look now, instead of when it is first needed. */
export function buildAll(def: LookDef): void {
  const asset = isCreature(def) ? creatureAsset(def) : characterAsset(def)
  const levels = 'person' in asset ? asset.person : asset
  for (let i = 0; i < LEVELS.length; i++) levels.level(i)
}
