import { type EaseName, ease } from './math/ease.ts'

interface Cue {
  start: number
  duration: number
  run?: () => void
  tick?: (t: number, dt: number) => void
  ease?: EaseName
  fired: boolean
}

/**
 * A timeline of cues. Spells, attacks, boss patterns, and cutscenes are all
 * "at this moment do that, and over this span drive this value".
 *
 *   new Sequence()
 *     .at(0, () => circle.open())
 *     .during(0, 0.8, (t) => (circle.scale = t), 'backOut')
 *     .at(0.8, () => beam.fire())
 */
export class Sequence {
  time = 0
  done = false
  private readonly cues: Cue[] = []
  private readonly endings: (() => void)[] = []
  private minLength = 0

  /** Total length in seconds. */
  get length() {
    let end = this.minLength
    for (const c of this.cues) end = Math.max(end, c.start + c.duration)
    return end
  }

  at(time: number, run: () => void): this {
    this.cues.push({ start: time, duration: 0, run, fired: false })
    return this
  }

  /** Call `tick` every update from `start` for `duration` seconds. Always ends with exactly t = 1. */
  during(start: number, duration: number, tick: (t: number, dt: number) => void, easing?: EaseName): this {
    this.cues.push({ start, duration, tick, ease: easing, fired: false })
    return this
  }

  /** Keep the sequence alive until at least this time. */
  hold(until: number): this {
    this.minLength = Math.max(this.minLength, until)
    return this
  }

  /** Runs once, whether the sequence finishes or is cancelled. Use it to clean up. */
  finally(fn: () => void): this {
    this.endings.push(fn)
    return this
  }

  update(dt: number): boolean {
    if (this.done) return true
    this.time += dt
    for (const c of this.cues) {
      if (this.time < c.start || (c.fired && !c.tick)) continue
      if (c.run && !c.fired) {
        c.fired = true
        c.run()
      } else if (c.tick && !c.fired) {
        const t = c.duration > 0 ? (this.time - c.start) / c.duration : 1
        if (t >= 1) c.fired = true
        c.tick(ease(c.ease, Math.min(1, t)), dt)
      }
      if (this.done) return true
    }
    if (this.time >= this.length) this.cancel()
    return this.done
  }

  /** Stop now. `finally` callbacks still run. */
  cancel() {
    if (this.done) return
    this.done = true
    for (const fn of this.endings) fn()
  }
}

/** Runs any number of sequences. `Game` owns one on game time and one on real time. */
export class SequenceRunner {
  private readonly active = new Set<Sequence>()
  play(seq: Sequence): Sequence {
    this.active.add(seq)
    return seq
  }
  /** Run a callback after a delay. */
  after(seconds: number, fn: () => void): Sequence {
    return this.play(new Sequence().at(seconds, fn))
  }
  update(dt: number) {
    for (const s of [...this.active]) if (s.update(dt)) this.active.delete(s)
  }
  get size() {
    return this.active.size
  }
  clear() {
    for (const s of this.active) s.cancel()
    this.active.clear()
  }
}
