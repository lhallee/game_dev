/**
 * Render a gallery demo or a game to an image, headlessly.
 *
 *   pnpm shot rim-lighting                      one demo
 *   pnpm shot rim-lighting --query style=cel    extra URL parameters
 *   pnpm shot --game starter --at 3             a game, three seconds in
 *   pnpm shot --all                             every demo
 *
 * Works without a GPU by using a software WebGPU device. Slow, but exact.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { launchBrowser, openPage } from './lib/browser.ts'
import { ensureServer } from './lib/server.ts'
import { takeSlot } from './lib/slots.ts'

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    game: { type: 'string' },
    all: { type: 'boolean' },
    at: { type: 'string' },
    frames: { type: 'string', default: '2' },
    width: { type: 'string', default: '960' },
    height: { type: 'string', default: '540' },
    query: { type: 'string', multiple: true, default: [] },
    eval: { type: 'string' },
    out: { type: 'string' },
    timeout: { type: 'string', default: '150' },
    quiet: { type: 'boolean' },
  },
})

const root = resolve(import.meta.dirname, '..')
const outDir = join(root, '.shots')
mkdirSync(outDir, { recursive: true })

await takeSlot(root)
const base = await ensureServer(o.game ? join(root, 'games', o.game) : join(root, 'apps/gallery'))
const browser = await launchBrowser()
let failed = 0
try {
  let names = positionals
  if (o.all) {
    const page = await openPage(browser, base.url, 400, 300)
    names = await page.evaluate(() => (window as any).__gf.demos)
    await page.close()
  }
  if (o.game) names = [o.game]
  if (names.length === 0) throw new Error('Name a demo, or use --all or --game')

  for (const name of names) {
    const t0 = Date.now()
    const query = new URLSearchParams([
      ...(o.game ? [] : [['demo', name]]),
      ['shot', '1'],
      ...o.query.flatMap((q) => [...new URLSearchParams(q)]),
    ])
    const page = await openPage(browser, `${base.url}/?${query}`, Number(o.width), Number(o.height), (line) => {
      if (!o.quiet || line.startsWith('error')) console.log(`  ${line}`)
    })
    const path = o.out && names.length === 1 ? resolve(o.out) : join(outDir, `${name}.png`)
    try {
      page.setDefaultTimeout(Number(o.timeout) * 1000)
      const work = page.evaluate(
        async ({ at, frames, code }) => {
          const gf = (window as any).__gf
          await gf.ready
          const game = gf.game
          if (code) await new Function('game', 'gf', `return (async () => { ${code} })()`)(game, gf)
          game.advance(at ?? gf.shotAt ?? 1)
          // A few drawn frames let temporal effects settle.
          let image = ''
          const canvas = document.querySelector('canvas')
          for (let i = 0; i < frames; i++) {
            game.tick(1 / 60)
            if (canvas && i === frames - 1) image = canvas.toDataURL('image/png')
            await game.maybe('render')?.renderer.backend.device?.queue.onSubmittedWorkDone()
          }
          // Headless Chromium leaves WebGPU canvases out of page screenshots. Put the
          // frame in the page as an image, so menus and HUDs still composite over it.
          if (canvas && image) {
            const img = new Image()
            img.src = image
            img.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none'
            canvas.replaceWith(img)
            await img.decode()
          }
        },
        { at: o.at === undefined ? null : Number(o.at), frames: Number(o.frames), code: o.eval ?? null },
      )
      await Promise.race([
        work,
        new Promise((_, no) => setTimeout(() => no(new Error(`Timed out after ${o.timeout}s`)), Number(o.timeout) * 1000)),
      ])
      await page.screenshot({ path, timeout: 60_000 })
      console.log(`${name}: ${path} (${((Date.now() - t0) / 1000).toFixed(1)}s)`)
    } catch (err) {
      failed++
      console.error(`${name}: FAILED ${String((err as Error).message).split('\n')[0]}`)
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
  base.stop()
}
process.exit(failed ? 1 : 0)
