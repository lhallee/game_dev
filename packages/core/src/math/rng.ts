/** Hash a string to a 32-bit unsigned integer (FNV-1a with a final mix). */
export function hashString(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return mix32(h)
}

function mix32(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** Hash integer coordinates to a 32-bit unsigned integer. */
export function hashInt(x: number, y = 0, z = 0, seed = 0): number {
  let h = seed | 0
  h = Math.imul(h ^ (x | 0), 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15) ^ (y | 0), 0x85ebca77)
  h = Math.imul(h ^ (h >>> 13) ^ (z | 0), 0xc2b2ae3d)
  return mix32(h)
}

/** Hash integer coordinates to [0, 1). The same inputs always give the same value. */
export const hash01 = (x: number, y = 0, z = 0, seed = 0) => hashInt(x, y, z, seed) / 4294967296

/**
 * Seeded random numbers. Gameplay and generation must use this, never
 * Math.random, so that worlds, loot, and test runs can be reproduced.
 */
export class Rng {
  private a: number
  private b: number
  private c: number
  private d: number
  constructor(seed: number | string = 1) {
    let h = typeof seed === 'string' ? hashString(seed) : seed >>> 0
    const next = () => {
      h = (h + 0x9e3779b9) >>> 0
      return mix32(h)
    }
    this.a = next()
    this.b = next()
    this.c = next()
    this.d = next()
  }
  /** Uniform in [0, 1). */
  float(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0
    this.d = (this.d + 1) | 0
    this.a = this.b ^ (this.b >>> 9)
    this.b = (this.c + (this.c << 3)) | 0
    this.c = (this.c << 21) | (this.c >>> 11)
    this.c = (this.c + t) | 0
    return (t >>> 0) / 4294967296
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
  sign(): number {
    return this.float() < 0.5 ? -1 : 1
  }
  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.float() * items.length)]
  }
  /** Pick by weight. Entries with a weight of zero are never chosen. */
  weighted<T>(items: readonly T[], weight: (item: T) => number): T {
    let total = 0
    for (const it of items) total += Math.max(0, weight(it))
    let r = this.float() * total
    for (const it of items) {
      const w = Math.max(0, weight(it))
      if (w > 0 && r < w) return it
      r -= w
    }
    return items[items.length - 1]
  }
  /** Normal distribution. */
  gauss(mean = 0, sigma = 1): number {
    const u = 1 - this.float()
    return mean + sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * this.float())
  }
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.float() * (i + 1))
      ;[items[i], items[j]] = [items[j], items[i]]
    }
    return items
  }
  /** An independent stream. Use one per feature so adding a roll in one place doesn't change another. */
  fork(label: string | number): Rng {
    const s = typeof label === 'string' ? hashString(label) : label
    return new Rng(hashInt(this.a, this.b, s, this.c))
  }
}
