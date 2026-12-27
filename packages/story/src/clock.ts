import { tune } from '@gf/core'

const settings = tune('story.clock', {
  /** Game hours per real second. At 0.0083, a day lasts about 48 minutes. */
  hoursPerSecond: 0.0083,
})

/** The date, hour, and weather inside the story. */
export class Clock {
  /** Hours since midnight before day 1. */
  total = 8
  weather = 'clear'
  /** Turn off to hold time still, for example during a fixed scene. */
  running = true
  private readonly hourly = new Set<(hours: number) => void>()
  private readonly changed = new Set<() => void>()

  /** The first day is 1. */
  get day(): number {
    return Math.floor(this.total / 24) + 1
  }
  /** 0 to 24. */
  get hour(): number {
    return this.total % 24
  }

  /** Game hours that pass in one real second. */
  get hoursPerSecond(): number {
    return settings.hoursPerSecond
  }

  /** @internal Time going by, a little each frame. Nobody is told; the story looks at the hour by itself now and then. */
  _tick(dt: number) {
    if (this.running) this.pass(dt * settings.hoursPerSecond)
  }

  /** Jump forward in time. Everything scheduled in between happens in order. */
  advance(hours: number) {
    if (!(hours > 0)) return
    this.pass(hours)
    for (const fn of [...this.changed]) fn()
  }
  private pass(hours: number) {
    const end = this.total + hours
    while (Math.floor(this.total) < Math.floor(end)) {
      this.total = Math.floor(this.total) + 1
      for (const fn of [...this.hourly]) fn(this.total)
    }
    this.total = end
  }
  /** Wait until the next time it's this hour. */
  skipTo(hour: number) {
    const wait = (hour - this.hour + 24) % 24
    this.advance(wait === 0 ? 24 : wait)
  }
  set(day: number, hour: number) {
    this.total = (day - 1) * 24 + hour
    for (const fn of [...this.changed]) fn()
  }
  setWeather(weather: string) {
    if (weather === this.weather) return
    this.weather = weather
    for (const fn of [...this.changed]) fn()
  }

  /** Called on every full hour, with the total hours so far. */
  onHour(fn: (total: number) => void) {
    this.hourly.add(fn)
  }
  /** @internal Called after a jump in time or a change of weather. */
  _onChange(fn: () => void) {
    this.changed.add(fn)
  }

  save() {
    return { total: this.total, weather: this.weather }
  }
  load(d: { total: number; weather: string }) {
    this.total = d.total
    this.weather = d.weather
  }
}
