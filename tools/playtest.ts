/**
 * Have bots play a game and report what broke.
 *
 *   pnpm playtest starter                    the standard checks plus the game's own scenarios
 *   pnpm playtest starter story              one scenario
 *   pnpm playtest starter --seed 7           different random choices
 *   pnpm playtest starter story --from the-warden   begin at a later act, chapter, or beat
 *   pnpm playtest starter --browser          play in a real page: pictures, and errors in drawing and menus
 *   pnpm playtest starter --browser --built  the standard checks on what `pnpm build` made
 *
 * Standard scenarios: story follows the campaign to its end, wander runs
 * around, mash presses everything. A game's own live in
 * games/<slug>/playtests/*.ts.
 *
 * Without --browser the whole game runs in Node, several scenarios at a time
 * and much faster than real time. Reports and pictures go to
 * .shots/playtest-<slug>/.
 */
import { fork } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type { PlaytestReport, Scenario } from '@gf/kit/playtest'
import { launchBrowser, openPage } from './lib/browser.ts'
import { loadGame } from './lib/game-land.ts'
import { type GameInfo, main, pickGame, root } from './lib/games.ts'
import { ensureServer } from './lib/server.ts'
import { takeSlot } from './lib/slots.ts'

const STANDARD = ['story', 'wander', 'mash']

type Result = PlaytestReport & { errors: string[]; pictures: string[]; took: number }

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    seed: { type: 'string', default: '1' },
    from: { type: 'string' },
    browser: { type: 'boolean' },
    built: { type: 'boolean' },
    query: { type: 'string', multiple: true, default: [] },
    timeout: { type: 'string', default: '600' },
    /** Play one scenario in this process and send the report to the parent. */
    child: { type: 'boolean' },
  },
})

main(async () => {
  const game = pickGame(positionals[0])
  const dir = join(game.dir, 'playtests')
  const own = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.ts'))
        .map((f) => f.replace(/\.ts$/, ''))
    : []
  if (o.child) {
    const name = positionals[1]
    process.send?.(await playHere(game, name, own.includes(name)))
    process.exit(0)
  }
  // A game's own scenarios are source code, so they aren't part of a build.
  const names = positionals.slice(1).length ? positionals.slice(1) : o.built ? STANDARD : [...STANDARD, ...own]
  for (const n of names)
    if (![...STANDARD, ...own].includes(n)) {
      console.error(`No scenario named "${n}". There are: ${[...STANDARD, ...own].join(', ')}`)
      return 1
    }
  const out = join(root, '.shots', `playtest-${game.slug}`)
  mkdirSync(out, { recursive: true })
  const reports = o.browser || o.built ? await playInBrowser(game, names, own, out) : await playInNode(names)
  const path = join(out, 'report.json')
  writeFileSync(path, `${JSON.stringify(reports, null, 2)}\n`)
  const bad = reports.filter((r) => !r.passed).length
  console.log(
    `\n${bad ? `${bad} of ${reports.length} scenarios found problems.` : `All ${reports.length} scenarios passed.`} Full report: ${path}`,
  )
  return bad ? 1 : 0
})

// --- in Node ---

/** Several processes, so one scenario that hangs or crashes can't take the others with it. */
async function playInNode(names: string[]): Promise<Result[]> {
  const waiting = names.map((name, i) => ({ name, i }))
  const reports: Result[] = []
  const worker = async () => {
    for (let job = waiting.shift(); job; job = waiting.shift()) {
      reports[job.i] = await playInChild(job.name)
      print(reports[job.i])
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(names.length, cpus().length - 1)) }, worker))
  return reports
}

function playInChild(name: string): Promise<Result> {
  const t0 = Date.now()
  return new Promise((done) => {
    const from = o.from === undefined ? [] : ['--from', o.from]
    const child = fork(import.meta.filename, [positionals[0], name, '--child', '--seed', o.seed, ...from], {
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    })
    let trouble = ''
    let report: Result | null = null
    child.stderr?.on('data', (d) => {
      trouble += d
    })
    const limit = setTimeout(() => {
      trouble = `It was still going after ${o.timeout} s, so it was stopped. Something may be looping forever.`
      child.kill('SIGKILL')
    }, Number(o.timeout) * 1000)
    child.on('message', (r) => {
      report = r as Result
    })
    child.on('exit', () => {
      clearTimeout(limit)
      done({ ...(report ?? failed(name, trouble.trim() || 'The process ended without a word')), took: (Date.now() - t0) / 1000 })
    })
  })
}

async function playHere(game: GameInfo, name: string, own: boolean): Promise<Omit<Result, 'took'>> {
  const errors: string[] = []
  for (const level of ['error', 'warn'] as const)
    console[level] = (...a: unknown[]) => {
      errors.push(`${level}: ${a.map((x) => (x instanceof Error ? (x.stack ?? x.message) : String(x))).join(' ')}`)
    }
  try {
    const def = await loadGame(game)
    // The game's own copy, whatever version that is.
    const theirs = createRequire(join(game.dir, 'package.json'))
    const kit = await import(pathToFileURL(theirs.resolve('@gf/kit')).href)
    const bots = await import(pathToFileURL(theirs.resolve('@gf/kit/playtest')).href)
    const scenario: Scenario | undefined = own
      ? (await import(pathToFileURL(join(game.dir, 'playtests', `${name}.ts`)).href)).default
      : bots.standardScenarios.find((s: Scenario) => s.name === name)
    if (!scenario) throw new Error(`playtests/${name}.ts has no default export. End it with: export default defineScenario({ ... })`)
    const running = await kit.headless(def, { play: !scenario.fromTitle, from: o.from })
    if (scenario.fromTitle) await running.toTitle()
    const report: PlaytestReport = await bots.playScenario(running.game, scenario, { seed: Number(o.seed) })
    return { ...report, passed: report.passed && !errors.some((e) => e.startsWith('error')), errors, pictures: [] }
  } catch (err) {
    return { ...failed(name, (err as Error).stack ?? String(err)), errors }
  }
}

function failed(name: string, what: string): Result {
  return {
    scenario: name,
    passed: false,
    seconds: 0,
    findings: [{ severity: 'blocker', what, time: 0, at: null, count: 1 }],
    log: [],
    stats: {},
    errors: [],
    pictures: [],
    took: 0,
  }
}

// --- in a page ---

async function playInBrowser(game: GameInfo, names: string[], own: string[], out: string): Promise<Result[]> {
  await takeSlot(root)
  const server = await ensureServer(game.dir, { built: o.built })
  const browser = await launchBrowser()
  const reports: Result[] = []
  try {
    for (const name of names) {
      const t0 = Date.now()
      const errors: string[] = []
      const pictures: string[] = []
      const query = new URLSearchParams([
        ['shot', '1'],
        ['quality', 'low'],
        ['play', '1'],
        ...(o.from === undefined ? [] : [['from', o.from]]),
        ...o.query.flatMap((q) => [...new URLSearchParams(q)]),
      ])
      const page = await openPage(browser, `${server.url}/?${query}`, 960, 540, (line) => {
        if (line.startsWith('error')) errors.push(line)
      })
      page.setDefaultTimeout(Number(o.timeout) * 1000)
      await page.exposeFunction('__gfShot', async (label: string) => {
        const path = join(out, `${name}-${String(pictures.length + 1).padStart(2, '0')}-${label.replace(/[^\w-]+/g, '-')}.png`)
        await page.screenshot({ path, timeout: 60_000 })
        pictures.push(path)
      })
      try {
        const report = (await page.evaluate(
          async ({ name, seed, own }) => {
            const gf = (window as any).__gf
            await gf.ready
            const kit = await gf.playtest()
            const scenario = own
              ? (await import(/* @vite-ignore */ `/playtests/${name}.ts`)).default
              : kit.standardScenarios.find((s: any) => s.name === name)
            if (!scenario) throw new Error(`No scenario named "${name}"`)
            const onShot = async (label: string) => {
              await (window as any).__gfShow(3)
              await (window as any).__gfShot(label)
            }
            return kit.playScenario(gf.game, scenario, { seed, onShot })
          },
          { name, seed: Number(o.seed), own: own.includes(name) },
        )) as PlaytestReport
        if (errors.length) report.passed = false
        reports.push({ ...report, errors, pictures, took: (Date.now() - t0) / 1000 })
      } catch (err) {
        reports.push({ ...failed(name, String((err as Error).message).split('\n')[0]), errors, pictures, took: (Date.now() - t0) / 1000 })
      }
      await page.close()
      print(reports.at(-1)!)
    }
  } finally {
    await browser.close()
    server.stop()
  }
  return reports
}

function print(r: Result) {
  console.log(`\n${r.passed ? 'pass' : 'FAIL'}  ${r.scenario}  (${r.seconds.toFixed(0)} s played in ${r.took.toFixed(0)} s)`)
  for (const f of r.findings) {
    const where = f.at ? ` at (${f.at.map((v) => v.toFixed(0)).join(', ')})` : ''
    console.log(`  ${f.severity}: ${f.what}${where}, ${f.time.toFixed(1)} s in${f.count > 1 ? `, ${f.count} times` : ''}`)
  }
  for (const e of new Set(r.errors)) console.log(`  console ${e.slice(0, 300)}`)
  const stats = Object.entries(r.stats).map(([k, v]) => `${k} ${Math.round(v * 10) / 10}`)
  if (stats.length) console.log(`  ${stats.join(', ')}`)
  for (const p of r.pictures) console.log(`  picture: ${p}`)
}
