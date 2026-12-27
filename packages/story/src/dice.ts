import { hash01, hashString } from '@gf/core'

/** Random numbers whose place in the sequence can be saved, so reloading doesn't change what happens next. */
export class Dice {
  private seed: number
  private rolls = 0
  constructor(seed: number | string = 1) {
    this.seed = typeof seed === 'string' ? hashString(seed) : seed >>> 0
  }
  /** Uniform in [0, 1). */
  float(): number {
    return hash01(this.rolls++, 0x51, 0, this.seed)
  }
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.float()
  }
  /** Integer in [lo, hi], inclusive. */
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.float() * (hi - lo + 1))
  }
  chance(p: number): boolean {
    return this.float() < p
  }
  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.float() * items.length)]
  }
  /** Pick by weight. Returns undefined when every weight is zero. */
  weighted<T>(items: readonly T[], weight: (item: T) => number): T | undefined {
    let total = 0
    for (const it of items) total += Math.max(0, weight(it))
    if (total <= 0) return undefined
    let r = this.float() * total
    let last: T | undefined
    for (const it of items) {
      const w = Math.max(0, weight(it))
      if (w === 0) continue
      if (r < w) return it
      r -= w
      last = it
    }
    return last
  }
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(0, i)
      ;[items[i], items[j]] = [items[j], items[i]]
    }
    return items
  }
  reseed(seed: number | string) {
    this.seed = typeof seed === 'string' ? hashString(seed) : seed >>> 0
    this.rolls = 0
  }
  save(): [seed: number, rolls: number] {
    return [this.seed, this.rolls]
  }
  load(d: [number, number]) {
    ;[this.seed, this.rolls] = d
  }
}
