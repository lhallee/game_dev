import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LandPool } from '../src/terrain/pool.ts'

interface Message {
  id: number
  request: { op: string }
}

/** Does one step of work per `step()`. Plants take forty, everything else takes one. */
class SlowWorker {
  static all: SlowWorker[] = []
  onmessage: ((e: { data: object }) => void) | null = null
  onerror: ((e: { message: string }) => void) | null = null
  private readonly inbox: Message[] = []
  private left = 0

  constructor() {
    SlowWorker.all.push(this)
  }
  postMessage(m: Message) {
    this.inbox.push(m)
  }
  terminate() {}
  step() {
    const m = this.inbox[0]
    if (!m) return
    if (this.left === 0) this.left = m.request.op === 'flora' ? 40 : 1
    if (--this.left > 0) return
    this.inbox.shift()
    this.onmessage?.({ data: { id: m.id, result: m.request.op } })
  }
}

async function poolFor(cores: number): Promise<LandPool> {
  vi.resetModules()
  SlowWorker.all = []
  vi.stubGlobal('Worker', SlowWorker)
  vi.stubGlobal('navigator', { hardwareConcurrency: cores })
  return (await import('../src/terrain/pool.ts')).landPool()
}

describe('land workers', () => {
  afterEach(() => void vi.unstubAllGlobals())

  it.each([4, 8])('keep the land coming while plants grow, with %i cores', async (cores) => {
    const pool = await poolFor(cores)
    const done = { flora: 0, noise: 0 }
    for (let i = 0; i < 24; i++) void pool.flora({} as never).then(() => done.flora++)
    for (let i = 0; i < 60; i++) void pool.noise({} as never, i, 0, 64, 16).then(() => done.noise++)
    let steps = 0
    for (; done.noise < 60; steps++) {
      for (const w of SlowWorker.all) w.step()
      await Promise.resolve()
      await Promise.resolve()
    }
    // At worst it waits for one round of plants. After that it has half of the workers.
    expect(steps).toBeLessThanOrEqual(40 + 60 / (pool.size / 2))
    for (; done.flora < 24; steps++) {
      for (const w of SlowWorker.all) w.step()
      await Promise.resolve()
      await Promise.resolve()
    }
    expect(steps).toBeLessThan((24 * 40) / (pool.size / 2) + 60)
  })

  it('pass on the jobs of a worker that cannot start', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const pool = await poolFor(6)
    const jobs = Promise.all(Array.from({ length: 20 }, (_, i) => pool.noise({} as never, i, 0, 64, 16)))
    const [bad, ...good] = SlowWorker.all
    bad.onerror?.({ message: 'not found' })
    for (let i = 0; i < 20; i++) for (const w of good) w.step()
    expect(await jobs).toHaveLength(20)
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})
