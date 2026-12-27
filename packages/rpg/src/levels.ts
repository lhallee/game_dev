import { contentKind, type Made, made } from '@gf/story'

/**
 * How much experience each level takes.
 *
 * - `flat`: the same every time. For short games.
 * - `gentle`: a little more each level. For stories.
 * - `steady`: clearly more each level. For most RPGs.
 * - `steep`: grows by a fifth each time. For games played for months.
 */
export type CurveName = 'flat' | 'gentle' | 'steady' | 'steep'
export type XpCurve = CurveName | { first: number; power: number } | ((level: number) => number)

const presets: Record<CurveName, (level: number) => number> = {
  flat: () => 100,
  gentle: (l) => 100 * l ** 1.15,
  steady: (l) => 100 * l ** 1.5,
  steep: (l) => 100 * 1.2 ** (l - 1) * (1 + (l - 1) * 0.25),
}

/** Experience needed to get from a level to the next one. */
export function xpForLevel(curve: XpCurve, level: number): number {
  const f = typeof curve === 'function' ? curve : typeof curve === 'string' ? presets[curve] : (l: number) => curve.first * l ** curve.power
  return Math.max(1, Math.round(f(level)))
}

export interface LevelsDef {
  id: string
  /** 50 by default. */
  max?: number
  curve?: XpCurve
  /** Skill points for each new level. 1 by default. */
  skillPoints?: number | ((level: number) => number)
}
/** Change how fast characters level. Without this, the curve is `steady` up to level 50. */
export const defineLevels = (levels: LevelsDef): Made<'levels', LevelsDef> => made('levels', levels)

declare module '@gf/story' {
  interface ContentKinds {
    levels: LevelsDef
  }
}
contentKind('levels', {
  noun: 'level curve',
  visit: (l, v) => {
    if (l.max !== undefined && l.max < 1) v.error(`The highest level is ${l.max}. It has to be at least 1.`)
    if (l.curve === undefined) return
    for (let n = 1; n < Math.min(l.max ?? 50, 200); n++) {
      if (!Number.isFinite(xpForLevel(l.curve, n))) {
        v.error(`The curve doesn't give a number at level ${n}.`)
        break
      }
    }
  },
})

/** Level and experience of one character. */
export class Levels {
  level = 1
  /** Experience toward the next level. */
  xp = 0
  readonly def: LevelsDef
  /** @internal */
  _onLevel: (level: number, points: number) => void = () => {}

  constructor(def: LevelsDef = { id: 'default' }) {
    this.def = def
  }

  get max(): number {
    return this.def.max ?? 50
  }
  /** Experience the next level takes in all, or 0 at the highest level. */
  get needed(): number {
    return this.level >= this.max ? 0 : xpForLevel(this.def.curve ?? 'steady', this.level)
  }
  /** 0 to 1. */
  get progress(): number {
    return this.needed ? this.xp / this.needed : 1
  }
  /** Everything earned since level 1. */
  get total(): number {
    let sum = this.xp
    for (let l = 1; l < this.level; l++) sum += xpForLevel(this.def.curve ?? 'steady', l)
    return sum
  }
  pointsFor(level: number): number {
    const p = this.def.skillPoints ?? 1
    return typeof p === 'number' ? p : p(level)
  }

  /** Returns how many levels it brought. */
  gain(xp: number): number {
    if (!(xp > 0) || this.level >= this.max) return 0
    this.xp += xp
    let gained = 0
    while (this.level < this.max && this.xp >= this.needed) {
      this.xp -= this.needed
      this.level++
      gained++
      this._onLevel(this.level, this.pointsFor(this.level))
    }
    if (this.level >= this.max) this.xp = 0
    return gained
  }
  /** Go straight to a level, collecting everything on the way. For testing and for joining later. */
  jumpTo(level: number) {
    while (this.level < Math.min(level, this.max)) this.gain(this.needed - this.xp)
  }

  save() {
    return { level: this.level, xp: this.xp }
  }
  load(d: { level: number; xp: number }) {
    this.level = Math.min(d.level, this.max)
    this.xp = d.xp
  }
}
