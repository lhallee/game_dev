/**
 * Combine pictures into one labelled sheet.
 *
 *   node tools/sheet.ts .shots/a.png .shots/b.png --out .shots/compare.png
 *   node tools/sheet.ts --all --columns 4        every gallery picture in .shots
 */
import { existsSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { launchBrowser } from './lib/browser.ts'
import { main, root, UserError } from './lib/games.ts'
import { contactSheet } from './lib/sheet.ts'

main(async () => {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      columns: { type: 'string' },
      width: { type: 'string' },
      all: { type: 'boolean' },
      per: { type: 'string', default: '12' },
    },
  })
  let files = positionals
  if (o.all) {
    files = readdirSync(join(root, 'apps/gallery/src/demos'))
      .map((f) => join(root, '.shots', f.replace(/\.tsx?$/, '.png')))
      .filter((f) => existsSync(f))
  }
  if (!files.length) throw new UserError('Name some pictures, or use --all.')
  const missing = files.filter((f) => !existsSync(f))
  if (missing.length) throw new UserError(`There is no picture at ${missing.join(', ')}. Make it with pnpm shot first.`)
  const browser = await launchBrowser()
  try {
    const per = Number(o.per)
    const pages = Math.ceil(files.length / per)
    for (let i = 0; i < pages; i++) {
      const base = o.out ?? join(root, '.shots/sheet.png')
      const out = pages > 1 ? base.replace(/\.png$/, `-${i + 1}.png`) : base
      const items = files.slice(i * per, (i + 1) * per).map((path) => ({ path, label: basename(path, '.png') }))
      await contactSheet(browser, items, out, {
        columns: o.columns ? Number(o.columns) : undefined,
        width: o.width ? Number(o.width) : undefined,
      })
      console.log(out)
    }
  } finally {
    await browser.close()
  }
})
