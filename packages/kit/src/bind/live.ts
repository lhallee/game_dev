import type { Signal } from '@preact/signals'

/**
 * Write to a signal only when something the player would notice has changed.
 * Models are read by the interface as they are written, so rebuilding a list
 * every frame would redraw it every frame.
 */
export class Live<T> {
  private readonly signal: Signal<T>
  private key = '\0'
  constructor(signal: Signal<T>) {
    this.signal = signal
  }
  /** `key` describes what matters about the value. The value is only built when the key is new. */
  set(key: string, make: () => T) {
    if (key === this.key) return
    this.key = key
    this.signal.value = make()
  }
  /** Rebuild next time, whatever the key says. */
  touch() {
    this.key = '\0'
  }
}

/** Counts down between bits of work that needn't happen every frame. */
export class Every {
  private left: number
  private readonly seconds: number
  constructor(seconds: number, offset = 0) {
    this.seconds = seconds
    this.left = offset
  }
  due(dt: number): boolean {
    this.left -= dt
    if (this.left > 0) return false
    this.left = this.seconds
    return true
  }
}

/** Compass bearing in degrees, clockwise from north. -Z is north and +X is east. */
export const bearing = (dx: number, dz: number) => (Math.atan2(dx, -dz) * 180) / Math.PI
export const compass = (degrees: number) => ((degrees % 360) + 360) % 360
