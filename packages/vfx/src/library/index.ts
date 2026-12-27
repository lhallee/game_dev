import type { EffectDef } from '../effect.ts'
import { blessings, conditions, passages, wards } from './arcane.ts'
import { blasts, elementals, wonders } from './cataclysm.ts'
import { elementImpacts, materialHits } from './impacts.ts'
import { meleeEffects, movementEffects } from './melee.ts'

export * from './particles.ts'
export * from './phrases.ts'

/** Named effects by family, for browsing. Every one is registered by `vfxModule`. */
export const effectFamilies: Record<string, EffectDef[]> = {
  'Element impacts': elementImpacts,
  'Material hits': materialHits,
  Melee: meleeEffects,
  Movement: movementEffects,
  Blessings: blessings,
  Conditions: conditions,
  Passages: passages,
  Wards: wards,
  Blasts: blasts,
  Elementals: elementals,
  Wonders: wonders,
}
export const effectLibrary: EffectDef[] = Object.values(effectFamilies).flat()
