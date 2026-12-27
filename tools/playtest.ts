/**
 * Have bots play a game and report what broke.
 *
 *   pnpm playtest starter                    the standard checks plus the game's own scenarios
 *   pnpm playtest starter first-minutes      one scenario
 *   pnpm playtest starter --seed 7           different random choices
 *   pnpm playtest starter --no-pictures      faster: skips screenshots
 *
 * Scenarios live in games/<slug>/playtests/*.ts. Simulation runs as fast as the
 * machine allows, so two minutes of play usually takes a few seconds.
 * Reports and pictures go to .shots/playtest-<slug>/.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { PlaytestReport } from '@gf/kit/playtest'
import { launchBrowser, openPage } from './lib/browser.ts'
import { main, pickGame, root } from './lib/games.ts'
import { ensureServer } from './lib/server.ts'
import { takeSlot } from './lib/slots.ts'

const STANDARD = ['wander', 'mash']

main(async () => {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      seed: { type: 'string', default: '1' },
      'no-pictures': { type: 'boolean' },
      query: { type: 'string', multiple: true, default: [] },
      timeout: { type: 'string', default: '300' },
    },
  })
  const game = pickGame(positionals[0])
  const dir = join(game.dir, 'playtests')
  const own = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.ts'))
        .map((f) => f.replace(/\.ts$/, ''))
    : []
  const names = positionals.slice(1).length ? positionals.slice(1) : [...STANDARD, ...own]
  const out = join(root, '.shots', `playtest-${game.slug}`)
  mkdirSync(out, { recursive: true })

  await takeSlot(root)
  const server = await ensureServer(game.dir)
  const browser = await launchBrowser()
  const reports: (PlaytestReport & { errors: string[]; pictures: string[] })[] = []
  try {
    for (const name of names) {
      const t0 = Date.now()
      const errors: string[] = []
      const pictures: string[] = []
      const query = new URLSearchParams([
        ['shot', '1'],
        ['quality', 'low'],
        ['play', '1'],
        ...o.query.flatMap((q) => [...new URLSearchParams(q)]),
      ])
      const page = await openPage(browser, `${server.url}/?${query}`, 960, 540, (line) => {
        if (line.startsWith('error')) errors.push(line)
      })
      page.setDefaultTimeout(Number(o.timeout) * 1000)
      await page.exposeFunction('__gfShot', async (label: string, data: string) => {
        const path = join(out, `${name}-${label.replace(/[^\w-]+/g, '-')}.png`)
        writeFileSync(path, Buffer.from(data.split(',')[1], 'base64'))
        pictures.push(path)
      })
      try {
        const report = (await page.evaluate(
          async ({ name, seed, own, pictures }) => {
            const gf = (window as any).__gf
            await gf.ready
            const kit = await gf.playtest()
            const scenario = own
              ? (await import(/* @vite-ignore */ `/playtests/${name}.ts`)).default
              : kit.standardScenarios.find((s: any) => s.name === name)
            if (!scenario) throw new Error(`No scenario named "${name}"`)
            const onShot = pictures
              ? async (label: string) => {
                  gf.game.tick(1 / 60)
                  gf.game.tick(1 / 60)
                  const c = document.querySelector('canvas')
                  if (c) await (window as any).__gfShot(label, c.toDataURL('image/png'))
                }
              : null
            return kit.playScenario(gf.game, scenario, { seed, onShot })
          },
          { name, seed: Number(o.seed), own: own.includes(name), pictures: !o['no-pictures'] },
        )) as PlaytestReport
        if (errors.length) report.passed = false
        reports.push({ ...report, errors, pictures })
      } catch (err) {
        const what = String((err as Error).message).split('\n')[0]
        reports.push({
          scenario: name,
          passed: false,
          seconds: 0,
          findings: [{ severity: 'blocker', what, time: 0, at: null, count: 1 }],
          log: [],
          stats: {},
          errors,
          pictures,
        })
      }
      await page.close()
      print(reports.at(-1)!, (Date.now() - t0) / 1000)
    }
  } finally {
    await browser.close()
    server.stop()
  }
  const path = join(out, 'report.json')
  writeFileSync(path, `${JSON.stringify(reports, null, 2)}\n`)
  const bad = reports.filter((r) => !r.passed).length
  console.log(
    `\n${bad ? `${bad} of ${reports.length} scenarios found problems.` : `All ${reports.length} scenarios passed.`} Full report: ${path}`,
  )
  return bad ? 1 : 0
})

function print(r: PlaytestReport & { errors: string[]; pictures: string[] }, took: number) {
  console.log(`\n${r.passed ? 'pass' : 'FAIL'}  ${r.scenario}  (${r.seconds.toFixed(0)} s played in ${took.toFixed(0)} s)`)
  for (const f of r.findings) {
    const where = f.at ? ` at (${f.at.map((v) => v.toFixed(0)).join(', ')})` : ''
    console.log(`  ${f.severity}: ${f.what}${where}, ${f.time.toFixed(1)} s in${f.count > 1 ? `, ${f.count} times` : ''}`)
  }
  for (const e of new Set(r.errors)) console.log(`  console ${e.slice(0, 300)}`)
  const stats = Object.entries(r.stats).map(([k, v]) => `${k} ${Math.round(v * 10) / 10}`)
  if (stats.length) console.log(`  ${stats.join(', ')}`)
  for (const p of r.pictures) console.log(`  picture: ${p}`)
}
