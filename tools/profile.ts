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
 *   pnpm profile starter --then "..."          do this half a second into measuring: a blast, a spell, a door
 *   pnpm profile starter --browser --save .shots/profile     keep the recordings, to open in Chrome's developer tools
 *
 * Without --browser the game runs in Node and nothing is drawn. The graphics
 * card is never measured: add ?perf to the address on a real one for that.
 * Other computers are faster or slower, but the order stays the same, and so
 * does the garbage.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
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
const BUDGET = { ms: 6, garbage: 300, sent: 200 }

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
    then: { type: 'string' },
    save: { type: 'string' },
  },
})

interface Measured {
  costs: Costs
  cpu: CpuProfile
  heap: { head: HeapNode; frames: number }
  /** Pauses of the garbage collector in ms. */
  pauses: number[]
  /** Times in ms that the game stood still because the graphics card hadn't caught up. */
  waits: number[]
  /** What went to the graphics card during all frames. Only a page draws. */
  sent: Sent | null
}

interface Sent {
  textures: number
  /** By the label of the buffer: how many times, and how many bytes in all. */
  buffers: [label: string, times: number, bytes: number][]
}

/** What buffers are for: three numbers their labels. */
function kinds(sent: Sent): { name: string; times: number; bytes: number }[] {
  const by = new Map<string, { name: string; times: number; bytes: number }>()
  for (const [label, times, bytes] of sent.buffers) {
    const uniforms = /^bindingBuffer(?:\d+|undefined)_(.+)_\(/.exec(label)?.[1]
    const name = uniforms?.startsWith('UniformBuffer') ? 'uniform arrays' : uniforms ? `uniforms per ${uniforms}` : label
    const row = by.get(name) ?? { name, times: 0, bytes: 0 }
    by.set(name, row)
    row.times += times
    row.bytes += bytes
  }
  return [...by.values()].sort((a, b) => b.bytes - a.bytes)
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
  const times = (list: number[], what: string) =>
    `${list.length} ${what}, ${list.reduce((a, b) => a + b, 0).toFixed(0)} ms in all, the longest ${Math.max(...list).toFixed(1)} ms`
  if (m.pauses.length) console.log(`collecting it    ${times(m.pauses, 'pauses')}`)
  if (m.waits.length) {
    const real = process.env.GF_GPU === '1' ? '' : `. The one here is software, so don't count that against the game`
    console.log(`graphics card    held it up ${times(m.waits, 'times')}${real}`)
  }
  const n = Math.max(1, costs.frames)
  const sent = m.sent ? kinds(m.sent) : []
  if (m.sent) {
    const times = sent.reduce((sum, k) => sum + k.times, 0) / n
    const kb = sent.reduce((sum, k) => sum + k.bytes, 0) / n / 1024
    console.log(`sent a frame     ${times.toFixed(0)} buffers, ${kb.toFixed(0)} KB${over(times, BUDGET.sent)}`)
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
  if (m.sent) {
    const row = (k: { name: string; times: number; bytes: number }) =>
      `${(k.bytes / n / 1024).toFixed(1).padStart(8)} ${(k.times / n).toFixed(1).padStart(6)}  ${k.name}`
    console.log(
      `\n      KB  times  sent to the graphics card, and ${(m.sent.textures / n).toFixed(1)} textures\n${sent.slice(0, rows).map(row).join('\n')}`,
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
  save('cpu.cpuprofile', cpu)
  save('memory.heapprofile', profile)
  return { costs, cpu, heap: { head: profile.head as HeapNode, frames }, pauses, waits: [], sent: null }
}

/** Something the browser did, in microseconds. */
interface TraceEvent {
  name: string
  ph: string
  dur?: number
}
/** How many milliseconds each event of a kind took. */
const lasting = (events: TraceEvent[], kind: RegExp) =>
  events.filter((e) => e.ph === 'X' && kind.test(e.name)).map((e) => (e.dur ?? 0) / 1000)

/** Keep a recording. In Chrome's developer tools, the Performance panel opens the first and the last kind and Memory the other. */
function save(name: string, recording: unknown) {
  if (o.save === undefined) return
  mkdirSync(o.save, { recursive: true })
  writeFileSync(join(o.save, name), JSON.stringify(recording))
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
  const { then } = o
  if (then) kit.game.timeline.after(0.5, () => void evaluate(then, kit))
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
        const queue = GPUQueue.prototype
        queue.submit = () => undefined
        const { writeBuffer, writeTexture } = queue
        // Starts counting what is sent, until what it gives is called.
        w.__gfSent = () => {
          let textures = 0
          const buffers = new Map<string, [times: number, bytes: number]>()
          queue.writeBuffer = function (buffer, at, data: any, from, size) {
            // Vertices and instances have no label, but one can tell them by their size.
            const label = buffer.label || `data of ${(buffer.size / 1024).toFixed(1)} KB`
            const row = buffers.get(label) ?? [0, 0]
            buffers.set(label, row)
            row[0]++
            row[1] += size === undefined ? data.byteLength : size * (data.BYTES_PER_ELEMENT ?? 1)
            writeBuffer.call(this, buffer, at, data, from, size)
          }
          queue.writeTexture = function (to, data: any, layout, size) {
            textures++
            writeTexture.call(this, to, data, layout, size)
          }
          return () => {
            Object.assign(queue, { writeBuffer, writeTexture })
            return { textures, buffers: [...buffers].map(([label, [times, bytes]]) => [label, times, bytes]) }
          }
        }
        // The browser only makes code fast that it has seen often, and until then every fraction leaves garbage.
        // The land around the player must have arrived too. Its helpers work in real time, and frames here don't.
        let ready = false
        void Promise.all(['land', 'towns', 'plants'].map((what) => game.maybe(what)?.settled())).then(() => {
          ready = true
        })
        for (let i = 0; i < 600 || (!ready && i < 6000); i++) {
          game.tick(1 / 60)
          if (!ready || i % 10 === 0) await new Promise((next) => setTimeout(next))
        }
      },
      { after: Number(o.after), code: o.eval },
    )
    const run = () =>
      page.evaluate(
        async ({ name, own, seconds, seed, then }) => {
          const w = window as any
          const { game, kit, playtest } = w.__gf
          if (then) game.timeline.after(0.5, () => new Function('game', 'kit', `return (async () => { ${then} })()`)(game, kit))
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
        { name, own, seconds, seed: Number(o.seed), then: o.then },
      )
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
    await cdp.send('Profiler.start')
    await page.evaluate(() => {
      const w = window as any
      w.__gfSent = w.__gfSent()
    })
    await browser.startTracing(page, { categories: ['devtools.timeline', 'v8', 'gpu'] })
    const costs = await run()
    const trace = JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: TraceEvent[] }
    const cpu = (await cdp.send('Profiler.stop')).profile as CpuProfile
    const sent = (await page.evaluate(() => (window as any).__gfSent())) as Sent
    await cdp.send('HeapProfiler.enable')
    await cdp.send('HeapProfiler.startSampling', SAMPLING)
    const { frames } = await run()
    const { profile } = await cdp.send('HeapProfiler.stopSampling')
    save('cpu.cpuprofile', cpu)
    save('memory.heapprofile', profile)
    save('page.json', trace)
    const pauses = lasting(trace.traceEvents, /^(Minor|Major)GC$/)
    const waits = lasting(trace.traceEvents, /^CommandBufferProxyImpl::WaitFor/).filter((ms) => ms > 2)
    return { costs, cpu, heap: { head: profile.head as HeapNode, frames }, pauses, waits, sent }
  } finally {
    await browser.close()
    server.stop()
  }
}
