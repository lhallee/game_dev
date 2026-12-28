import { tune } from '@gf/core'
import { type Content, contentKind, idOf, type Made, made, type Ref, refKind } from '@gf/story'
import type { LootDef } from './loot.ts'

/**
 * The numbers behind an enemy: what it's worth, and enough about how it fights
 * for the balance tools. How it looks and behaves is up to `@gf/ai`. `foeFor`
 * makes one for an enemy that already exists there.
 */
export interface FoeDef {
  id: string
  name: string
  /** The level these numbers are for. */
  level: number
  hp: number
  /** Damage of a typical blow, and seconds between blows. */
  damage: number
  every: number
  defense?: number
  xp: number
  loot?: Ref<'loot'>
  /** Groups it belongs to. Quests and masteries can ask for these: 'boss', 'undead'. */
  tags?: readonly string[]
}
export const defineFoe = (foe: FoeDef): Made<'foe', FoeDef> => made('foe', foe)
/**
 * What an enemy or boss made with `@gf/ai` is worth, under its own name and
 * with its own health, so the two can't drift apart.
 *
 *   export const wolf = foeFor(ridgeWolf, { level: 1, damage: 9, every: 2, xp: 24, loot: wolfLoot })
 */
export const foeFor = (
  enemy: { id: string; name: string; hp: number },
  worth: Omit<FoeDef, 'id' | 'name' | 'hp'> & Partial<Pick<FoeDef, 'name'>>,
): Made<'foe', FoeDef> => defineFoe({ id: enemy.id, name: enemy.name, hp: enemy.hp, ...worth })

declare module '@gf/story' {
  interface ContentKinds {
    foe: FoeDef
  }
}
contentKind('foe', {
  noun: 'enemy',
  visit: (f, v) => {
    v.ref('loot', f.loot)
    if (f.loot) v.can('loot', idOf(f.loot))
    if (!(f.hp > 0)) v.error(`It has ${f.hp} health.`)
    if (!(f.every > 0)) v.error('`every` is the seconds between its blows, so it has to be more than 0.')
  },
  strings: (f, add) => add(`foe.${f.id}.name`, f.name),
})
// Quests may ask for a tag instead of a kind: defeat('undead', 5).
refKind('foe', {
  noun: 'enemy',
  known: (c) => {
    const foes = c.all('foe')
    return foes.length ? foes.flatMap((f) => [f.id, ...(f.tags ?? [])]) : null
  },
})

export const foeRules = tune('rpg.foes', {
  /** How much stronger an enemy gets with each level above its own, as a share of what it was. */
  hpPerLevel: 0.16,
  damagePerLevel: 0.09,
  xpPerLevel: 0.15,
  /** Experience lost for each level the player is ahead by, after the first two. */
  xpFade: 0.15,
})

const growth = (level: number, per: number) => 1 + (level - 1) * per

/** How an enemy's numbers change when it appears at another level. */
export function foeAtLevel(
  foe: FoeDef,
  level = foe.level,
): { level: number; hp: number; damage: number; xp: number; defense: number; hpScale: number; damageScale: number } {
  const hpScale = growth(level, foeRules.hpPerLevel) / growth(foe.level, foeRules.hpPerLevel)
  const damageScale = growth(level, foeRules.damagePerLevel) / growth(foe.level, foeRules.damagePerLevel)
  const xp = foe.xp * (growth(level, foeRules.xpPerLevel) / growth(foe.level, foeRules.xpPerLevel))
  return { level, hp: foe.hp * hpScale, damage: foe.damage * damageScale, xp, defense: foe.defense ?? 0, hpScale, damageScale }
}
/** Weak enemies teach less and less. */
export const xpShare = (heroLevel: number, foeLevel: number): number =>
  Math.max(0.1, 1 - Math.max(0, heroLevel - foeLevel - 2) * foeRules.xpFade)

export const lootOf = (content: Content, foe: string): LootDef | undefined => {
  const ref = content.find('foe', foe)?.loot
  return ref === undefined ? undefined : content.find('loot', ref)
}
