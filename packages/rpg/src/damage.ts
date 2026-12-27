import { clamp, type Element, tune } from '@gf/core'
import type { StatSheet } from './stats.ts'
import type { Statuses } from './status.ts'

export const damageRules = tune('rpg.damage', {
  /** Attack and spell power at which a blow deals exactly what its move or spell says. */
  power: 10,
  /** Defense that halves damage from a level 1 attacker, and how much more it takes for each attacker level. */
  defenseBase: 50,
  defensePerLevel: 10,
  /** Damage never drops below this share, so nothing is ever completely safe. */
  least: 0.1,
  /** What combat multiplies critical hits by. The character's own critical damage replaces it. */
  combatCritical: 1.5,
})

/** One side of a blow. Leave out what doesn't apply. */
export interface Fighter {
  sheet?: StatSheet | null
  statuses?: Statuses | null
  level?: number
}
export interface Blow {
  damage: number
  element?: Element
  /** The labels combat uses: 'melee', 'spell', 'status'. */
  tags?: readonly string[]
  /** Already critical for another reason, such as a hit from behind. */
  critical?: boolean
  /** Attack or spell power is already in the number. Magic does that itself, so wards and healing grow with it too. */
  powered?: boolean
}
export interface DamageResult {
  damage: number
  critical: boolean
  /** Each step and what it multiplied by, for tooltips and tests. */
  steps: { why: string; times: number }[]
}

const bonusOf = (e: Element) => `${e}Bonus`
const resistOf = (e: Element) => `${e}Resist`
const statOf = (sheet: StatSheet | null | undefined, stat: string, fallback: number) => (sheet?.has(stat) ? sheet.get(stat) : fallback)

/** The share of damage that gets through this much defense. */
export function throughDefense(defense: number, attackerLevel: number): number {
  const half = damageRules.defenseBase + damageRules.defensePerLevel * (attackerLevel - 1)
  return defense >= 0 ? half / (half + defense) : 1 + -defense / (half - defense)
}

/**
 * Work out what a blow does, from the numbers on both sheets.
 *
 *   power → element bonus → critical → defense → resistance → statuses
 *
 * `roll` between 0 and 1 decides whether it's a critical hit. Lasting damage
 * such as poison uses the better of attack and spell power, and never crits.
 */
export function workOutDamage(blow: Blow, by: Fighter, on: Fighter, roll: number): DamageResult {
  const { element = 'physical', tags = [] } = blow
  const lasting = tags.includes('status')
  const steps: DamageResult['steps'] = []
  let damage = blow.damage
  const times = (why: string, k: number) => {
    if (k === 1) return
    damage *= k
    steps.push({ why, times: k })
  }

  const attack = statOf(by.sheet, 'attack', damageRules.power)
  const spell = statOf(by.sheet, 'spellPower', damageRules.power)
  if (blow.powered) {
    // Nothing to add.
  } else if (lasting) times('power', Math.max(attack, spell) / damageRules.power)
  else if (tags.includes('spell')) times('spell power', spell / damageRules.power)
  else times('attack', attack / damageRules.power)
  times(`${element} bonus`, 1 + statOf(by.sheet, bonusOf(element), 0))

  let critical = !lasting && blow.critical === true
  if (!lasting) {
    critical ||= roll < statOf(by.sheet, 'critChance', 0)
    if (critical) times('critical', statOf(by.sheet, 'critDamage', damageRules.combatCritical))
  }

  // Poison and bleeding are already past the armor.
  if (!lasting) times('defense', throughDefense(statOf(on.sheet, 'defense', 0), by.level ?? 1))
  times(`${element} resistance`, 1 - statOf(on.sheet, resistOf(element), 0))
  times('condition', on.statuses?.takes ?? 1)
  return { damage: Math.max(damage, blow.damage * damageRules.least), critical, steps }
}

/** Health that a blow gives back to whoever dealt it. */
export function lifestealOf(sheet: StatSheet, damage: number): number {
  return damage * clamp(statOf(sheet, 'lifesteal', 0), 0, 1)
}
