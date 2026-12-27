/** Hands out runs of neighboring places in one big buffer, and takes them back. */
export class Ranges {
  size: number
  /** Places in use. */
  used = 0
  private readonly gaps: { from: number; count: number }[]

  constructor(size: number) {
    this.size = size
    this.gaps = size > 0 ? [{ from: 0, count: size }] : []
  }

  /** The first place of a free run, or -1 if there is none that long. */
  take(count: number): number {
    for (let i = 0; i < this.gaps.length; i++) {
      const g = this.gaps[i]
      if (g.count < count) continue
      const { from } = g
      g.from += count
      g.count -= count
      if (g.count === 0) this.gaps.splice(i, 1)
      this.used += count
      return from
    }
    return -1
  }

  give(from: number, count: number) {
    if (count <= 0) return
    this.used -= count
    const { gaps } = this
    let i = 0
    while (i < gaps.length && gaps[i].from < from) i++
    const before = gaps[i - 1]
    const after = gaps[i]
    const joins = before !== undefined && before.from + before.count === from
    if (joins) before.count += count
    else gaps.splice(i, 0, { from, count })
    const mine = joins ? before : gaps[i]
    if (after && mine.from + mine.count === after.from) {
      mine.count += after.count
      gaps.splice(gaps.indexOf(after), 1)
    }
  }

  grow(size: number) {
    if (size <= this.size) return
    const added = size - this.size
    const from = this.size
    this.size = size
    this.used += added
    this.give(from, added)
  }

  /** Everything from here on is free. */
  get end(): number {
    const last = this.gaps[this.gaps.length - 1]
    return last && last.from + last.count === this.size ? last.from : this.size
  }
}
