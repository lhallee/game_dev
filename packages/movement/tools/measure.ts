/**
 * Print what each movement profile can do, by making it do it:
 *
 *   node packages/movement/tools/measure.ts [profile...]
 *
 * With `--write`, update the table in docs/MOVEMENT.md.
 */
import '../../../tools/lib/help.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { measureMovement, metricsTable, movementProfiles } from '../src/index.ts'

const args = process.argv.slice(2)
const names = args.filter((a) => !a.startsWith('--'))
const table = metricsTable(await Promise.all((names.length ? names : movementProfiles()).map(measureMovement)))
if (args.includes('--write')) {
  const file = new URL('../../../docs/MOVEMENT.md', import.meta.url)
  const text = readFileSync(file, 'utf8')
  const start = '<!-- measured -->\n'
  const end = '\n<!-- /measured -->'
  const from = text.indexOf(start)
  const to = text.indexOf(end)
  if (from < 0 || to < from) throw new Error('docs/MOVEMENT.md has no place marked for the table')
  writeFileSync(file, text.slice(0, from + start.length) + table.trim() + text.slice(to))
  console.log('Updated docs/MOVEMENT.md')
} else console.log(table)
