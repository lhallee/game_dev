/**
 * Start a new game from the starter.
 *
 *   pnpm new-game sky-courier --title "Sky Courier" --pitch "Deliver letters between floating islands"
 *   pnpm new-game edo-nights --title "Edo Nights" --place "Edo, Japan" --year 1701 --style cel
 *
 * Creates games/<slug> with a playable copy of the starter and a design bible
 * to fill in. Nothing outside that folder changes.
 */

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { main, root, UserError } from './lib/games.ts'

const SKIP = /(^|\/)(node_modules|dist|\.shots|\.vite)(\/|$)/

main(() => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      title: { type: 'string' },
      pitch: { type: 'string', default: '...' },
      place: { type: 'string', default: '...' },
      year: { type: 'string', default: '...' },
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
  edit('index.html', (s) => s.replace(/<title>.*?<\/title>/, `<title>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>`))
  edit('src/game.ts', (s) => s.replace(/id: '[^']*'/, `id: '${slug}'`).replace(/title: '[^']*'/, `title: ${JSON.stringify(title)}`))

  const bible = readFileSync(join(import.meta.dirname, 'templates/GAME.md'), 'utf8')
  const answers: Record<string, string> = { title, pitch: values.pitch, place: values.place, year: values.year, style: values.style }
  writeFileSync(
    join(dir, 'GAME.md'),
    bible.replace(/\{\{(\w+)\}\}/g, (_, k) => answers[k] ?? '...'),
  )

  if (!values['skip-install']) execFileSync('pnpm', ['install', '--ignore-scripts', '--prefer-offline'], { cwd: root, stdio: 'inherit' })

  console.log(`
${title} is ready in games/${slug}

  Play it          pnpm dev ${slug}
  Shape it         games/${slug}/GAME.md, then games/${slug}/src/game.ts
  See a picture    pnpm shot --game ${slug} --at 3

With Claude Code, run /start-game ${slug} to turn the idea into a plan and a first playable slice.`)
})
