/**
 * Photograph spells at their telling moments and lay them out in one sheet:
 * gather, hold, release, peak, and what's left behind.
 *
 *   node packages/magic/tools/reel.ts stillwater,thunderhead
 *   node packages/magic/tools/reel.ts all --moments release,peak
 *   node packages/magic/tools/reel.ts fallen-ember --land --quality high --width 960 --height 540
 *   node packages/magic/tools/reel.ts quietus --with games/my-game/src/spells.ts
 *
 * Without `--land` the hills are one plain mesh, which draws many times faster.
 * Spells of your own are filmed from a view worked out for them. Set
 * `spellScenes.quietus` (from `@gf/magic/book/scenes`) in your file to choose one.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchBrowser } from '../../../tools/lib/browser.ts'
import { readArgs } from '../../../tools/lib/help.ts'
import { contactSheet } from '../../../tools/lib/sheet.ts'
import { spellbook } from '../src/book/index.ts'
import { MOMENTS, momentsOf, type SpellMoment, sceneLength, sceneOf } from '../src/book/scenes.ts'
import { brought, pick } from './brought.ts'

const { values: o, positionals } = readArgs({
  allowPositionals: true,
  options: {
    moments: { type: 'string' },
    land: { type: 'boolean' },
    quality: { type: 'string', default: 'low' },
    width: { type: 'string', default: '480' },
    height: { type: 'string', default: '270' },
    query: { type: 'string', multiple: true, default: [] },
    with: { type: 'string' },
    out: { type: 'string' },
    timeout: { type: 'string', default: '400' },
  },
})
const root = resolve(import.meta.dirname, '../../..')
const wanted = positionals.join(',')
const mine = await brought(o.with)
const spells = wanted && wanted !== 'all' ? pick(wanted.split(','), mine) : mine.length ? mine : spellbook
const ids = spells.map((s) => s.id)
const moments = (o.moments?.split(',') ?? MOMENTS) as SpellMoment[]

/** Frames drawn for each picture. They move the clock too. */
const DRAWN = 2

let start = 0
let last = 0
const shots: { at: string; label: string }[] = []
for (const spell of spells) {
  const { id } = spell
  const scene = sceneOf(spell)
  const when = momentsOf(spell, scene)
  for (const m of moments) {
    // Counted in whole frames, or every rounding would make the rest of the reel later. No two pictures can share one.
    last = Math.max(Math.round((start + when[m]) * 60), last + DRAWN + 1)
    shots.push({ at: String(Number(((last - DRAWN * (shots.length + 1)) / 60).toFixed(4))), label: `${id}: ${m}` })
  }
  start += sceneLength(spell, scene)
}

const dir = join(root, '.shots/reel')
mkdirSync(dir, { recursive: true })
const name = ids.length > 3 ? `reel-${ids[0]}-and-${ids.length - 1}-more` : ids.join('+')
const base = join(dir, `${name}.png`)
const args = [
  'tools/shot.ts',
  'magic',
  '--at',
  shots.map((s) => s.at).join(','),
  '--width',
  o.width,
  '--height',
  o.height,
  '--frames',
  String(DRAWN),
  '--timeout',
  o.timeout,
  '--out',
  base,
]
const query = [
  `reel=${ids.join(',')}`,
  `quality=${o.quality}`,
  ...(o.land ? [] : ['land=0']),
  ...(o.with ? [`with=${o.with}`] : []),
  ...o.query,
]
for (const q of query) args.push('--query', q)
const run = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })

const browser = await launchBrowser()
const out = o.out ? resolve(o.out) : join(root, '.shots', `${name}.png`)
const suffix = (t: string) => (shots.length > 1 ? `-${t}` : '')
await contactSheet(
  browser,
  shots.map((s) => ({ path: join(dir, `${name}${suffix(s.at)}.png`), label: s.label })),
  out,
  { columns: moments.length, width: moments.length * Math.min(400, Number(o.width)) },
)
await browser.close()
console.log(`Sheet: ${out}`)
process.exit(run.status ?? 1)
