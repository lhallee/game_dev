/**
 * Render a gallery demo or a game to an image, headlessly.
 *
 *   pnpm shot rim-lighting                      one demo
 *   pnpm shot rim-lighting --query style=cel    extra URL parameters
 *   pnpm shot rune-circles --at 0.3,0.8,1.4     the same scene at several moments, and a sheet of all of them
 *   pnpm shot --game starter --at 3             a new game, three seconds in
 *   pnpm shot --game starter --title            its title screen
 *   pnpm shot --game starter --from the-warden  at a later act, chapter, or beat of its story
 *   pnpm shot --game starter --built            what `pnpm build` made, instead of the source
 *   pnpm shot --game starter --at 8 --count     also list what was drawn, heaviest first
 *   pnpm shot --all --thumbs                    every demo, and refresh the gallery's pictures
 *
 * --eval runs code in the page first, with `game` in scope. In a game it also has
 * `kit`, and `ahead(8, 2)`: the ground 8 m in front of the player and 2 m to
 * their right.
 *
 *   pnpm shot --game starter --at 6 --eval "game.service('ai').spawn('raider', ahead(8))"
 *
 * Works without a GPU by using a software WebGPU device. Slow, but exact.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright-core'
import { launchBrowser, openPage } from './lib/browser.ts'
import { countDraws, formatCount } from './lib/count.ts'
import { readArgs } from './lib/help.ts'
import { ensureServer } from './lib/server.ts'
import { contactSheet } from './lib/sheet.ts'
import { takeSlot } from './lib/slots.ts'

const { values: o, positionals } = readArgs({
  allowPositionals: true,
  options: {
    game: { type: 'string' },
    title: { type: 'boolean' },
    from: { type: 'string' },
    built: { type: 'boolean' },
    all: { type: 'boolean' },
    /** Seconds into the scene. Several values, separated by commas, give one image each. */
    at: { type: 'string' },
    frames: { type: 'string', default: '2' },
    width: { type: 'string', default: '960' },
    height: { type: 'string', default: '540' },
    query: { type: 'string', multiple: true, default: [] },
    eval: { type: 'string' },
    out: { type: 'string' },
    /** Seconds. A whole game takes longer to load than a gallery page. */
    timeout: { type: 'string' },
    thumbs: { type: 'boolean' },
    /** List draw calls and triangles by what they belong to, and by pass: the picture, its shadows, reflections. */
    count: { type: 'boolean' },
    jobs: { type: 'string', default: '2' },
    quiet: { type: 'boolean' },
  },
})

const patience = Number(o.timeout ?? (o.game ? 600 : 150))
const root = resolve(import.meta.dirname, '..')
const outDir = join(root, '.shots')
mkdirSync(outDir, { recursive: true })

if (o.all) process.exit(await renderAll())

await takeSlot(root)
const base = await ensureServer(o.game ? join(root, 'games', o.game) : join(root, 'apps/gallery'), { built: o.built })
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
    ...(!o.game ? [['demo', name]] : o.title ? [] : [['play', '1']]),
    ['shot', '1'],
    ...(o.from === undefined ? [] : [['from', o.from]]),
    ...o.query.flatMap((q) => [...new URLSearchParams(q)]),
  ])
  let errors = 0
  const page = await openPage(browser, `${base.url}/?${query}`, Number(o.width), Number(o.height), (line) => {
    if (line.startsWith('error')) errors++
    if (!o.quiet || line.startsWith('error')) console.log(`  ${line}`)
  })
  const moments = o.at?.split(',').map(Number) ?? [null]
  try {
    page.setDefaultTimeout(patience * 1000)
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
      if (o.count) console.log(formatCount(await within(page.evaluate(countDraws))))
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
  const ahead = (forward: number, right = 0) => gf.kit.ahead(forward, right)
  if (code) await new Function('game', 'kit', 'ahead', 'gf', `return (async () => { ${code} })()`)(game, gf.kit, ahead, gf)
  if (!game) return
  game.advance(Math.max(0, advance ?? gf.shotAt ?? 1))
  await (window as any).__gfShow(frames)
}

function within<T>(work: Promise<T>): Promise<T> {
  return Promise.race([work, new Promise<T>((_, no) => setTimeout(() => no(new Error(`Timed out after ${patience}s`)), patience * 1000))])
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
