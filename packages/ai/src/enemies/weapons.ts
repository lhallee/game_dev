import { retime } from '@gf/combat'
import { dualBlades } from '@gf/combat/movesets/dual-blades'
import { greatsword } from '@gf/combat/movesets/greatsword'
import { longsword } from '@gf/combat/movesets/longsword'
import { spear } from '@gf/combat/movesets/spear'

/**
 * The player's weapons in other hands: the same moves with windups long enough
 * to read. Light attacks take 18 to 30 frames to land and heavy ones 35 to 55.
 */
export const enemyBlades = retime(dualBlades, 'enemy-blades', { name: 'Raider blades', windup: 4, recovery: 1.6, damage: 0.8 })
export const enemySword = retime(longsword, 'enemy-sword', { name: 'Soldier’s sword', windup: 2.9, recovery: 1.4, damage: 0.75 })
export const enemySpear = retime(spear, 'enemy-spear', { name: 'Watch spear', windup: 3, recovery: 1.5, damage: 0.8 })
export const enemyGreatsword = retime(greatsword, 'enemy-greatsword', {
  name: 'Sentinel’s blade',
  windup: 2.4,
  recovery: 1.3,
  damage: 0.7,
  armor: 40,
})
