/**
 * Render a gallery demo or a game to an image, headlessly.
 *
 *   pnpm shot rim-lighting                      one demo
 *   pnpm shot rim-lighting --query style=cel    extra URL parameters
 *   pnpm shot rune-circles --at 0.3,0.8,1.4     the same scene at several moments, and a sheet of all of them
 *   pnpm shot --game starter --at 3             a game, three seconds in
 *   pnpm shot --all --thumbs                    every demo, and refresh the gallery's pictures
 *
 * Works without a GPU by using a software WebGPU device. Slow, but exact.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type { Page } from 'playwright-core'
import { launchBrowser, openPage } from './lib/browser.ts'
import { ensureServer } from './lib/server.ts'
import { contactSheet } from './lib/sheet.ts'
import { takeSlot } from './lib/slots.ts'

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    game: { type: 'string' },
    all: { type: 'boolean' },
    /** Seconds into the scene. Several values, separated by commas, give one image each. */
    at: { type: 'string' },
    frames: { type: 'string', default: '2' },
    width: { type: 'string', default: '960' },
    height: { type: 'string', default: '540' },
    query: { type: 'string', multiple: true, default: [] },
    eval: { type: 'string' },
    out: { type: 'string' },
    timeout: { type: 'string', default: '150' },
    thumbs: { type: 'boolean' },
    jobs: { type: 'string', default: '2' },
    quiet: { type: 'boolean' },
  },
})

const root = resolve(import.meta.dirname, '..')
const outDir = join(root, '.shots')
mkdirSync(outDir, { recursive: true })

if (o.all) process.exit(await renderAll())

await takeSlot(root)
const base = await ensureServer(o.game ? join(root, 'games', o.game) : join(root, 'apps/gallery'))
const browser = await launchBrowser()
let failed = 0
try {
  const names = o.game ? [o.game] : positionals
  if (names.length === 0) throw new Error('Name a demo, or use --all or --game')
  for (const name of names) if (!(await render(name))) failed++
} finally {
  await browser.close()
  base.stop()
}
process.exit(failed ? 1 : 0)

async function render(name: string): Promise<boolean> {
  const t0 = Date.now()
  const query = new URLSearchParams([
    ...(o.game ? [] : [['demo', name]]),
    ['shot', '1'],
    ...o.query.flatMap((q) => [...new URLSearchParams(q)]),
  ])
  let errors = 0
  const page = await openPage(browser, `${base.url}/?${query}`, Number(o.width), Number(o.height), (line) => {
    if (line.startsWith('error')) errors++
    if (!o.quiet || line.startsWith('error')) console.log(`  ${line}`)
  })
  const moments = o.at?.split(',').map(Number) ?? [null]
  try {
    page.setDefaultTimeout(Number(o.timeout) * 1000)
    let previous = 0
    const taken: { path: string; label: string }[] = []
    for (const at of moments) {
      await within(
        page.evaluate(capture, {
          advance: at === null ? null : at - previous,
          frames: Number(o.frames),
          code: previous ? null : (o.eval ?? null),
        }),
      )
      previous = at ?? 0
      const suffix = moments.length > 1 ? `-${at}` : ''
      const path = o.out ? resolve(o.out.replace(/(\.\w+)?$/, (ext) => `${suffix}${ext || '.png'}`)) : join(outDir, `${name}${suffix}.png`)
      const png = await page.screenshot({ path, timeout: 60_000 })
      if (o.thumbs && !o.game) await saveThumb(page, name, png)
      taken.push({ path, label: `${at ?? ''} s` })
      console.log(`${name}${suffix}: ${path} (${((Date.now() - t0) / 1000).toFixed(1)}s)`)
    }
    if (taken.length > 1) {
      const sheet = o.out ? resolve(o.out.replace(/(\.\w+)?$/, '-sheet.png')) : join(outDir, `${name}-sheet.png`)
      await contactSheet(browser, taken, sheet)
      console.log(`${name} sheet: ${sheet}`)
    }
    if (errors) console.log(`${name}: ${errors} errors in the console`)
    return errors === 0
  } catch (err) {
    console.error(`${name}: FAILED ${String((err as Error).message).split('\n')[0]}`)
    return false
  } finally {
    await page.close()
  }
}

/** Runs in the page: simulate up to the moment, draw a few frames, and show the result as an image. */
async function capture({ advance, frames, code }: { advance: number | null; frames: number; code: string | null }) {
  const gf = (window as any).__gf
  await gf.ready
  const game = gf.game
  if (code) await new Function('game', 'gf', `return (async () => { ${code} })()`)(game, gf)
  if (!game) return
  document.getElementById('gf-shot')?.remove()
  game.advance(Math.max(0, advance ?? gf.shotAt ?? 1))
  // A few drawn frames let temporal effects settle.
  let image = ''
  const canvas = document.querySelector('canvas')
  for (let i = 0; i < frames; i++) {
    game.tick(1 / 60)
    if (canvas && i === frames - 1) image = canvas.toDataURL('image/png')
    await game.maybe('render')?.renderer.backend.device?.queue.onSubmittedWorkDone()
  }
  // Headless Chromium leaves WebGPU canvases out of page screenshots. Lay the
  // frame over the canvas as an image, so menus and HUDs still composite on top.
  if (canvas && image) {
    const img = new Image()
    img.id = 'gf-shot'
    img.src = image
    img.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none'
    canvas.after(img)
    await img.decode()
  }
}

function within<T>(work: Promise<T>): Promise<T> {
  const seconds = Number(o.timeout)
  return Promise.race([work, new Promise<T>((_, no) => setTimeout(() => no(new Error(`Timed out after ${seconds}s`)), seconds * 1000))])
}

/** Small WebP pictures for the gallery's front page. */
async function saveThumb(page: Page, name: string, png: Buffer) {
  const data = await page.evaluate(
    async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const c = document.createElement('canvas')
      c.width = 560
      c.height = 315
      const g = c.getContext('2d') as CanvasRenderingContext2D
      g.imageSmoothingQuality = 'high'
      g.drawImage(img, 0, 0, c.width, c.height)
      return c.toDataURL('image/webp', 0.82)
    },
    `data:image/png;base64,${png.toString('base64')}`,
  )
  const dir = join(root, 'apps/gallery/public/thumbs')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${name}.webp`), Buffer.from(data.split(',')[1], 'base64'))
}

/** Split every demo across a few processes; one browser renders pages one at a time. */
async function renderAll(): Promise<number> {
  const { readdirSync } = await import('node:fs')
  const names = readdirSync(join(root, 'apps/gallery/src/demos'))
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => f.replace(/\.tsx?$/, ''))
  const jobs = Math.max(1, Math.min(Number(o.jobs), names.length))
  const groups = Array.from({ length: jobs }, (_, j) => names.filter((_, i) => i % jobs === j))
  const pass = process.argv.slice(2).filter((a, i, all) => a !== '--all' && a !== '--jobs' && all[i - 1] !== '--jobs')
  const codes = await Promise.all(
    groups.map(
      (g) =>
        new Promise<number>((done) => {
          spawn(process.execPath, [import.meta.filename, ...g, ...pass], { stdio: 'inherit' }).on('exit', (c) => done(c ?? 1))
        }),
    ),
  )
  return codes.some((c) => c !== 0) ? 1 : 0
}
