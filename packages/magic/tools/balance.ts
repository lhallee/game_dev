/**
 * Cast every spell in the book headlessly and print what it does: damage,
 * area, control, and what that costs.
 *
 *   node packages/magic/tools/balance.ts                 the whole book
 *   node packages/magic/tools/balance.ts storm-needle    some of it
 *   node packages/magic/tools/balance.ts --write         and update docs/MAGIC.md
 *   node packages/magic/tools/balance.ts --with games/my-game/src/spells.ts             every spell of your own
 *   node packages/magic/tools/balance.ts quietus --with games/my-game/src/spells.ts     or the ones you name
 *
 * `--write` fills in the spell list and the table of numbers. The rest of that
 * page is written by hand.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { readArgs } from '../../../tools/lib/help.ts'
import { balanceTable, measureSpell, outliers, type SpellNumbers } from '../src/balance.ts'
import { spellbook } from '../src/book/index.ts'
import { schoolOf } from '../src/stage/schools.ts'
import { brought, pick } from './brought.ts'

const { values: o, positionals } = readArgs({
  allowPositionals: true,
  options: { write: { type: 'boolean' }, with: { type: 'string' } },
})
const ids = positionals.join(',').split(',').filter(Boolean)
if (o.write && (ids.length || o.with)) throw new Error('--write needs the whole default book, so leave out the spell names and --with.')
const mine = await brought(o.with)
const chosen = ids.length ? pick(ids, mine) : mine.length ? mine : spellbook

const list: SpellNumbers[] = []
for (const s of chosen) {
  const start = Date.now()
  list.push(await measureSpell(s, [...spellbook, ...mine]))
  process.stderr.write(`${s.id} (${((Date.now() - start) / 1000).toFixed(1)} s)\n`)
}
const table = balanceTable(list)
console.log(table)
const odd = outliers(list)
console.log(odd.length ? `\n${odd.map((x) => `- ${x}`).join('\n')}` : '\nNothing stands out.')

if (o.write) {
  const path = resolve(import.meta.dirname, '../../../docs/MAGIC.md')
  let doc = readFileSync(path, 'utf8')
  const fill = (name: string, text: string) => {
    const [from, to] = [`<!-- ${name}:start -->`, `<!-- ${name}:end -->`]
    if (!doc.includes(from) || !doc.includes(to)) throw new Error(`${path} needs the lines "${from}" and "${to}" where the ${name} go.`)
    doc = `${doc.slice(0, doc.indexOf(from) + from.length)}\n${text}\n${doc.slice(doc.indexOf(to))}`
  }
  fill(
    'spells',
    [
      '| Spell | Id | School | Tier | What it does |',
      '| --- | --- | --- | ---: | --- |',
      ...spellbook.map((s) => `| ${s.name} | \`${s.id}\` | ${schoolOf(s.school).name} | ${s.tier} | ${s.about} |`),
    ].join('\n'),
  )
  fill('numbers', table)
  writeFileSync(path, doc)
}
