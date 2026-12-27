import '../../ai/src/enemies/samples.ts'
import '../../ai/src/bosses/samples.ts'
import '../../ai/src/life/samples.ts'
import { enemies } from '../../ai/src/enemies/define.ts'
import { bosses } from '../../ai/src/bosses/define.ts'
import * as people from '../../ai/src/life/people.ts'
import * as animals from '../../ai/src/life/animals.ts'
import '../src/index.ts'
import { looks } from '../src/looks.ts'
const show = (kind: string, all: Iterable<any>) => {
  for (const d of all) console.log(kind.padEnd(8), String(d.id).padEnd(16), 'look', String(d.look).padEnd(16), looks.has(d.look) ? 'ok     ' : 'MISSING', 'h', d.height, 'r', d.radius, 'scale', d.scale, 'moves', d.moves ?? d.motor ?? d.profile, 'w', JSON.stringify(d.weapons ?? d.weapon), 'death', d.death, 'mode', d.mode ?? d.flies, 'weight', d.weight, 'team', d.team)
}
show('enemy', enemies.values())
show('boss', (bosses as Map<string, any>).values())
for (const [k, v] of Object.entries({ ...people, ...animals })) if (v instanceof Map) show(k, v.values())
process.exit(0)
