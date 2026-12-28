/**
 * Start a new game from the starter.
 *
 *   pnpm new-game sky-courier --title "Sky Courier" --pitch "Deliver letters between floating islands"
 *   pnpm new-game last-boats --title "The Last Boats" --place "Lofoten, Norway" --year 1890
 *
 * Creates games/<slug> with a playable copy of the starter and a design bible
 * to fill in. Nothing outside that folder changes.
 *
 * With --place, the game's world is that real place at true scale, in that
 * year. The command looks at the land, finds level ground for a village and a
 * hill to climb, and starts the story there. More about the place:
 *
 *   --year 1890         or "1250 BC". Today if left out
 *   --date 12-21        month and day, for the seasons, the sun, and the weather. September 10 if left out
 *   --houses longhall   what towns are built of. Left out, it's a guess from the climate
 *   --size 10km         how much land to keep with the game. Whatever lies beyond is downloaded while playing
 *   --no-bake           keep none of it for now, which saves a few minutes
 */

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { main, root, UserError } from './lib/games.ts'
import { parseLength } from './lib/geo-setup.ts'
import type { NewLand } from './lib/new-land.ts'

/** A string the way the formatter writes it, so a new game passes `pnpm check`. */
const quoted = (text: string) => {
  const s = JSON.stringify(text).slice(1, -1)
  const count = (q: string) => text.split(q).length - 1
  return count("'") > count('"') ? `"${s}"` : `'${s.replace(/\\"/g, '"').replace(/'/g, "\\'")}'`
}

const SKIP = /(^|\/)(node_modules|dist|\.shots|\.vite)(\/|$)/

main(async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      title: { type: 'string' },
      pitch: { type: 'string', default: '...' },
      place: { type: 'string' },
      year: { type: 'string' },
      date: { type: 'string' },
      houses: { type: 'string' },
      size: { type: 'string', default: '10km' },
      'no-bake': { type: 'boolean' },
      style: { type: 'string', default: 'painterly' },
      'skip-install': { type: 'boolean' },
    },
  })
  const slug = positionals[0]
  if (!slug) throw new UserError('Name it: pnpm new-game <slug> --title "The Title"')
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(slug))
    throw new UserError(`"${slug}" won't work as a folder and save name. Use lowercase letters, digits, and dashes.`)
  const dir = join(root, 'games', slug)
  if (existsSync(dir)) throw new UserError(`games/${slug} already exists.`)
  const template = join(root, 'games/starter')
  const title = values.title ?? slug.replace(/(^|-)([a-z])/g, (_, dash, c) => (dash ? ' ' : '') + c.toUpperCase())

  // Look at the land first. If anything is wrong with the place, no half-made game is left behind.
  const say = (line: string) => console.log(line)
  let land: NewLand | null = null
  let tools: typeof import('./lib/new-land.ts') | null = null
  if (values.place) {
    tools = await import('./lib/new-land.ts')
    const { place, year, date, houses } = values
    land = await tools.chooseLand({ place, year, date, houses }, say)
    say(`\n${land.title}, ${year ?? 'today'}`)
    for (const line of land.report) say(`  ${line}`)
    say('')
  }

  cpSync(template, dir, { recursive: true, filter: (src) => !SKIP.test(src.slice(template.length)) })

  const edit = (file: string, change: (text: string) => string) => {
    const p = join(dir, file)
    const before = readFileSync(p, 'utf8')
    const after = change(before)
    if (after === before)
      throw new Error(`The starter's ${file} no longer has the text this command replaces. Update tools/new-game.ts to match.`)
    writeFileSync(p, after)
  }
  edit('package.json', (s) => {
    const p = JSON.parse(s)
    p.name = `@game/${slug}`
    p.title = title
    p.description = values.pitch === '...' ? title : values.pitch
    return `${JSON.stringify(p, null, 2)}\n`
  })
  edit('index.html', (s) => s.replace(/<title>.*?<\/title>/, () => `<title>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>`))
  edit('src/game.ts', (s) => s.replace(/id: '[^']*'/, `id: '${slug}'`).replace(/title: '[^']*'/, () => `title: ${quoted(title)}`))

  if (land && tools) writeFileSync(join(dir, 'src/world.ts'), tools.worldFile(land, false))

  const bible = readFileSync(join(import.meta.dirname, 'templates/GAME.md'), 'utf8')
  const answers: Record<string, string> = {
    title,
    pitch: values.pitch,
    place: values.place ?? '...',
    year: values.year ?? (values.place ? 'today' : '...'),
    style: values.style,
  }
  writeFileSync(
    join(dir, 'GAME.md'),
    bible.replace(/\{\{(\w+)\}\}/g, (_, k) => answers[k] ?? '...'),
  )

  if (!values['skip-install']) execFileSync('pnpm', ['install', '--ignore-scripts', '--prefer-offline'], { cwd: root, stdio: 'inherit' })

  if (land && tools && !values['no-bake']) {
    const again = `pnpm world bake ${JSON.stringify(values.place)}${values.year ? ` --year ${JSON.stringify(values.year)}` : ''} --width ${values.size} --heights --game ${slug}`
    say(
      `\nSaving ${values.size} of land with the game. The first time takes a few minutes, since it's downloaded and turned into that year's`,
    )
    try {
      const bytes = await tools.bakeLand(land, dir, parseLength(values.size, '--size'), (line) => say(`  ${line}`))
      writeFileSync(join(dir, 'src/world.ts'), tools.worldFile(land, true))
      say(`  ${(bytes / 1e6).toFixed(1)} MB in games/${slug}/public/land/${land.name}`)
    } catch (err) {
      say(`  That didn't work: ${(err as Error).message}\n  The game downloads its land while playing instead. To try again: ${again}`)
    }
  }

  console.log(`
${title} is ready in games/${slug}

  Play it          pnpm dev ${slug}
  Shape it         games/${slug}/GAME.md, then games/${slug}/src/game.ts
  See a picture    pnpm shot --game ${slug} --at 3

With Claude Code, run /start-game ${slug} to turn the idea into a plan and a first playable slice.`)
})
