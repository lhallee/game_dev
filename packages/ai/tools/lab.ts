/**
 * Has bots fight a boss or a group of enemies, and says how it went.
 *
 *   node packages/ai/tools/lab.ts the-orrery
 *   node packages/ai/tools/lab.ts raider:3,raider-archer --bots average --runs 5
 *   node packages/ai/tools/lab.ts my-boss --with games/my-game/src/bosses.ts --log
 *
 * --bots   reckless never defends, average is learning, expert reads nearly everything. Default: all three
 * --runs   fights for each bot. Default 6
 * --seed   the same seed always plays out the same way. Default 1
 * --limit  seconds before a fight counts as a draw
 * --with   files that define your enemies, separated by commas
 * --log    write down everything that happens in the first fight
 */
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readArgs } from '../../../tools/lib/help.ts'
import '../src/bosses/samples.ts'
import '../src/enemies/samples.ts'
import { concerns, describe, runLab, skills } from '../src/lab.ts'

const { values: v, positionals } = readArgs({
  allowPositionals: true,
  options: {
    bots: { type: 'string', default: 'reckless,average,expert' },
    runs: { type: 'string', default: '6' },
    seed: { type: 'string', default: '1' },
    limit: { type: 'string' },
    with: { type: 'string' },
    log: { type: 'boolean', default: false },
  },
})
const [who] = positionals
if (!who) {
  console.log('Say who to fight, such as: node packages/ai/tools/lab.ts the-orrery')
  process.exit(1)
}
for (const file of v.with?.split(',') ?? []) await import(pathToFileURL(resolve(file)).href)

const group = Object.fromEntries(who.split(',').map((x) => [x.split(':')[0], Number(x.split(':')[1] ?? 1)]))
const alone = Object.keys(group).length === 1 && Object.values(group)[0] === 1
for (const name of v.bots.split(',')) {
  const bot = skills[name as keyof typeof skills]
  if (!bot) throw new Error(`No bot named "${name}". There are: ${Object.keys(skills).join(', ')}`)
  const r = await runLab({
    against: alone ? Object.keys(group)[0] : group,
    bot,
    runs: Number(v.runs),
    seed: Number(v.seed),
    limit: v.limit ? Number(v.limit) : undefined,
    log: v.log,
  })
  if (v.log) console.log(r.log.join('\n'))
  console.log(describe(r))
  for (const c of concerns(r)) console.log(`  ! ${c}`)
  console.log()
}
process.exit(0)
