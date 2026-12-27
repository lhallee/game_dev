import type { Arena } from '../src/lab.ts'

/**
 * Milliseconds of processor time per step that the AI's own systems take.
 * Counts time on the processor, not on the clock, so other programs running
 * at the same time don't fail the test.
 */
export function costOf(a: Arena, seconds: number): number {
  let spent = 0
  let steps = 0
  const { ai } = a
  const kept = { _step: ai._step, _pose: ai._pose, _settle: ai._settle }
  for (const name of ['_step', '_pose', '_settle'] as const) {
    ai[name] = (dt: number) => {
      const from = process.cpuUsage()
      kept[name].call(ai, dt)
      const { user, system } = process.cpuUsage(from)
      spent += (user + system) / 1000
    }
  }
  a.run(seconds, () => {
    steps++
  })
  Object.assign(ai, kept)
  return spent / steps
}
