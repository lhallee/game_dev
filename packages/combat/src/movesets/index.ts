import type { Moveset } from '../moves.ts'
import { bow } from './bow.ts'
import { dualBlades } from './dual-blades.ts'
import { greatsword } from './greatsword.ts'
import { hammer } from './hammer.ts'
import { longsword } from './longsword.ts'
import { spear } from './spear.ts'
import { staff } from './staff.ts'
import { unarmed } from './unarmed.ts'

export { arrow, heavyArrow, javelin, knife } from './bow.ts'
export { bow, dualBlades, greatsword, hammer, longsword, spear, staff, unarmed }

/** The weapons every game starts with. Importing `@gf/combat` registers them all. */
export const defaultMovesets: readonly Moveset[] = [longsword, greatsword, dualBlades, spear, hammer, staff, unarmed, bow]
