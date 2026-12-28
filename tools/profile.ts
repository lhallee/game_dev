/**
 * Find out what makes a game slow or lets it stutter: the time each system
 * takes, the functions behind it, the garbage each of them leaves, and the
 * longest frames.
 *
 *   pnpm profile starter                       stand where a new game begins
 *   pnpm profile starter --from the-warden     begin at a later act, chapter, or beat
 *   pnpm profile starter wander                while a playtest scenario plays: wander, mash, or the game's own
 *   pnpm profile starter --browser             in a real page, with everything that drawing costs the processor
 *   pnpm profile starter --after 20 --seconds 10 --rows 30
 *   pnpm profile starter --browser --inside render     look into one function, libraries included
 *   pnpm profile starter --eval "await kit.travel('old-road')"
 *
 * Without --browser the game runs in Node and nothing is drawn. The graphics
 * card is never measured: add ?perf to the address on a real one for that.
 * Other computers are faster or slower, but the order stays the same, and so
 * does the garbage.
 */
import { existsSync } from 'node:fs'
import { Session } from 'node:inspector/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { PerformanceObserver } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type { Kit } from '@gf/kit'
import { launchBrowser, openPage } from './lib/browser.ts'
import { type Costs, type CpuProfile, effort, formatShares, formatSystems, garbage, type HeapNode, watch } from './lib/costs.ts'
import { loadGame } from './lib/game-land.ts'
import { type GameInfo, main, pickGame, root, UserError } from './lib/games.ts'
import { ensureServer } from './lib/server.ts'
import { takeSlot } from './lib/slots.ts'

/** From the performance budgets in docs/ARCHITECTURE.md. */
const BUDGET = { ms: 6, garbage: 50 }

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: 'string' },
    after: { type: 'string', default: '10' },
    seconds: { type: 'string' },
    rows: { type: 'string', default: '16' },
    inside: { type: 'string' },
    seed: { type: 'string', default: '1' },
    browser: { type: 'boolean' },
    quality: { type: 'string', default: 'medium' },
    eval: { type: 'string' },
  },
})

interface Measured {
  costs: Costs
  cpu: CpuProfile
  heap: { head: HeapNode; frames: number }
  /** Pauses of the garbage collector in ms. Only Node tells. */
  pauses: number[] | null
}

main(async () => {
  const game = pickGame(positionals[0])
  const scenario = positionals[1]
  const own = scenario !== undefined && existsSync(join(game.dir, 'playtests', `${scenario}.ts`))
  const seconds = Number(o.seconds ?? (o.browser ? 3 : 20))
  const m = await (o.browser ? inPage : inNode)(game, scenario, own, seconds)
  const rows = Number(o.rows)
  const { costs } = m
  const trash = garbage(m.heap.head, Math.max(1, m.heap.frames), game.slug)
  const over = (value: number, most: number) => (value > most ? `  over the budget of ${most}` : '')
  const from = o.from === undefined ? '' : ` from ${o.from}`
  console.log(`${game.slug}${from}, ${scenario ?? 'standing still'}, ${costs.frames} frames in ${o.browser ? 'a page' : 'Node'}\n`)
  console.log(
    `time a frame     ${costs.median.toFixed(1)} ms, one in a hundred over ${costs.slow.toFixed(1)}${over(costs.slow, BUDGET.ms)}`,
  )
  console.log(`garbage a frame  ${trash.total.toFixed(0)} KB${over(trash.total, BUDGET.garbage)}`)
  if (m.pauses?.length) {
    const all = m.pauses.reduce((a, b) => a + b, 0)
    console.log(
      `collecting it    ${m.pauses.length} pauses, ${all.toFixed(0)} ms in all, the longest ${Math.max(...m.pauses).toFixed(1)} ms`,
    )
  }
  console.log(`\n      ms  longest  systems\n${formatSystems(costs, rows)}`)
  console.log(`\n      ms  functions\n${formatShares(effort(m.cpu, Math.max(1, costs.frames), game.slug), rows)}`)
  console.log(`\n      KB  garbage\n${formatShares(trash.functions, rows)}`)
  if (o.inside !== undefined) {
    const time = effort(m.cpu, Math.max(1, costs.frames), game.slug, o.inside)
    const made = garbage(m.heap.head, Math.max(1, m.heap.frames), game.slug, o.inside).functions
    console.log(
      `\n      ms  inside ${o.inside}\n${formatShares(time, rows)}\n\n      KB  garbage inside ${o.inside}\n${formatShares(made, rows)}`,
    )
  }
  console.log(
    `\n      ms  longest frames, and when\n${costs.worst.map((w) => `${w.ms.toFixed(1).padStart(8)}  ${w.at.toFixed(1)} s: ${w.what}`).join('\n')}`,
  )
})

/** Let what other threads made come in, such as land. */
const breathe = () => new Promise<void>((next) => setTimeout(next))

async function inNode(game: GameInfo, name: string | undefined, own: boolean, seconds: number): Promise<Measured> {
  const def = await loadGame(game)
  // The game's own copy, whatever version that is.
  const theirs = createRequire(join(game.dir, 'package.json'))
  const load = async (what: string) => import(pathToFileURL(theirs.resolve(what)).href)
  const kit: Kit = await (await load('@gf/kit')).headless(def, { from: o.from })
  const play = await player(name, own && join(game.dir, 'playtests', `${name}.ts`), () => load('@gf/kit/playtest'))
  if (o.eval) await evaluate(o.eval, kit)
  await stand(kit, Number(o.after))
  // Without threads of its own, Node grows trees and builds houses between frames. Get that over with.
  for (const what of ['land', 'towns', 'plants'] as const) await settle(kit, what)

  const pauses: number[] = []
  const gc = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) pauses.push(e.duration)
  })
  gc.observe({ entryTypes: ['gc'] })
  const session = new Session()
  session.connect()
  await session.post('Profiler.enable')
  await session.post('Profiler.setSamplingInterval', { interval: 500 })
  await session.post('Profiler.start')
  const costs = await timed(kit, play, seconds)
  const cpu = (await session.post('Profiler.stop')).profile as CpuProfile
  await breathe()
  gc.disconnect()

  await session.post('HeapProfiler.enable')
  await session.post('HeapProfiler.startSampling', SAMPLING)
  const { frames } = await timed(kit, play, seconds)
  const { profile } = await session.post('HeapProfiler.stopSampling')
  session.disconnect()
  kit.game.dispose()
  return { costs, cpu, heap: { head: profile.head as HeapNode, frames }, pauses }
}

/** Play on until a service has everything near the player ready. */
async function settle(kit: Kit, what: 'land' | 'towns' | 'plants') {
  let ready = false
  void kit.game
    .maybe(what)
    ?.settled()
    .then(() => {
      ready = true
    })
  for (let i = 0; !ready && kit.game.maybe(what) && i < 3000; i++) {
    kit.game.tick(1 / 60)
    await breathe()
  }
}

/** Counts what was thrown away again too, which is the point. */
const SAMPLING = { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }

type Play = (kit: Kit, seconds: number) => Promise<void>

const stand: Play = async (kit, seconds) => {
  for (let i = 0; i < seconds * 60; i++) {
    kit.game.tick(1 / 60)
    if (i % 20 === 0) await breathe()
  }
}

async function player(name: string | undefined, file: string | false, bots: () => Promise<any>): Promise<Play> {
  if (name === undefined) return stand
  const { playScenario, standardScenarios } = await bots()
  const all = standardScenarios as { name: string }[]
  const scenario = file ? (await import(pathToFileURL(file).href)).default : all.find((s) => s.name === name)
  if (!scenario) throw new UserError(`No scenario named "${name}". There are: ${all.map((s) => s.name).join(', ')}, and any in playtests/`)
  return async (kit) => void (await playScenario(kit.game, scenario, { seed: Number(o.seed) }))
}

/** Play for a while and time it. A scenario that goes on for longer is cut short. */
async function timed(kit: Kit, play: Play, seconds: number): Promise<Costs> {
  const stop = watch(kit.game, seconds * 60)
  await play(kit, seconds)
  return stop()
}

const evaluate = (code: string, kit: Kit) =>
  new Function('game', 'kit', 'ahead', `return (async () => { ${code} })()`)(kit.game, kit, kit.ahead.bind(kit))

async function inPage(game: GameInfo, name: string | undefined, own: boolean, seconds: number): Promise<Measured> {
  await takeSlot(root)
  const server = await ensureServer(game.dir)
  const browser = await launchBrowser()
  try {
    const query = new URLSearchParams([
      ['shot', '1'],
      ['play', '1'],
      ['quality', o.quality],
      ...(o.from === undefined ? [] : [['from', o.from]]),
    ])
    const page = await openPage(browser, `${server.url}/?${query}`, 640, 360, (line) => console.log(`  ${line}`))
    page.setDefaultTimeout(900_000)
    await page.evaluate(`window.__gfWatch = ${watch}`)
    await page.evaluate(
      async ({ after, code }) => {
        const w = window as any
        await w.__gf.ready
        const { game, kit } = w.__gf
        if (code) await new Function('game', 'kit', 'ahead', `return (async () => { ${code} })()`)(game, kit, kit.ahead.bind(kit))
        game.advance(after)
        // The first frames make shaders and textures. Draw them for real.
        await w.__gfShow(3)
        // From here on the page prepares every frame in full, but the slow software graphics card never gets it.
        GPUQueue.prototype.submit = () => undefined
        // The browser only makes code fast that it has seen often, and until then every fraction leaves garbage.
        for (let i = 0; i < 600; i++) {
          game.tick(1 / 60)
          if (i % 10 === 0) await new Promise((next) => setTimeout(next))
        }
      },
      { after: Number(o.after), code: o.eval },
    )
    const run = () =>
      page.evaluate(
        async ({ name, own, seconds, seed }) => {
          const w = window as any
          const { game, playtest } = w.__gf
          const stop = w.__gfWatch(game, seconds * 60)
          if (name === undefined)
            for (let i = 0; i < seconds * 60; i++) {
              game.tick(1 / 60)
              await new Promise((next) => setTimeout(next))
            }
          else {
            const bots = await playtest()
            const scenario = own
              ? (await import(/* @vite-ignore */ `/playtests/${name}.ts`)).default
              : bots.standardScenarios.find((s: { name: string }) => s.name === name)
            if (!scenario) throw new Error(`No scenario named "${name}"`)
            await bots.playScenario(game, scenario, { seed })
          }
          return stop() as Costs
        },
        { name, own, seconds, seed: Number(o.seed) },
      )
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
    await cdp.send('Profiler.start')
    const costs = await run()
    const cpu = (await cdp.send('Profiler.stop')).profile as CpuProfile
    await cdp.send('HeapProfiler.enable')
    await cdp.send('HeapProfiler.startSampling', SAMPLING)
    const { frames } = await run()
    const { profile } = await cdp.send('HeapProfiler.stopSampling')
    return { costs, cpu, heap: { head: profile.head as HeapNode, frames }, pauses: null }
  } finally {
    await browser.close()
    server.stop()
  }
}
