import type { SpellDef } from '../cast/spell.ts'
import * as arcane from './arcane.ts'
import * as dawn from './dawn.ts'
import * as ember from './ember.ts'
import * as gale from './gale.ts'
import * as hollow from './hollow.ts'
import * as hours from './hours.ts'
import * as rime from './rime.ts'
import * as storm from './storm.ts'
import * as tide from './tide.ts'
import * as verdant from './verdant.ts'

const isSpell = (x: unknown): x is SpellDef => typeof x === 'object' && x !== null && 'cost' in x && 'aim' in x

/** Every spell that comes with the factory, by tier. A game can take only some of them with `magicModule({ spells: ['stillwater', ...] })`. */
export const spellbook: SpellDef[] = [ember, rime, storm, gale, tide, verdant, dawn, hollow, hours, arcane]
  .flatMap((school) => Object.values(school).filter(isSpell))
  .sort((a, b) => a.tier - b.tier)
