import { type EaseName, ease } from './math/ease.ts'
import { lerp } from './math/scalar.ts'

interface SlowMo {
  left: number
  total: number
  scale: number
  blendIn: number
  blendOut: number
  ease: EaseName
}

/**
 * The game clock. Real time always advances; game time is real time
 * multiplied by `scale`, which hit stop, slow motion, and pausing control.
 */
export class Time {
  /** Fixed simulation step, in seconds. */
  fixedDt = 1 / 60
  /** Unscaled seconds since the last frame. Use for UI and camera feel. */
  realDt = 0
  /** Scaled seconds since the last frame. Use for everything in the world. */
  dt = 0
  elapsed = 0
  realElapsed = 0
  frame = 0
  /** Fixed steps taken so far. */
  tick = 0
  /** Position between the last two fixed steps, for smoothing rendered motion. */
  alpha = 0
  /** Slow the whole game down (accessibility option, debugging). */
  baseScale = 1

  private stopLeft = 0
  private stopScale = 0
  private slow: SlowMo | null = null
  private readonly pauses = new Set<string>()

  /**
   * Freeze the world for a moment to sell an impact. Overlapping calls keep
   * the longest remaining stop, so a flurry of hits doesn't lock the game.
   */
  hitStop(seconds: number, scale = 0.02) {
    if (seconds > this.stopLeft) {
      this.stopLeft = seconds
      this.stopScale = scale
    }
  }

  slowMo(seconds: number, scale = 0.25, opts: { blendIn?: number; blendOut?: number; ease?: EaseName } = {}) {
    const { blendIn = 0.05, blendOut = 0.25, ease = 'sineInOut' } = opts
    this.slow = { left: seconds, total: seconds, scale, blendIn, blendOut, ease }
  }

  /** Pause by reason. The game resumes when every reason has been released. */
  pause(reason: string) {
    this.pauses.add(reason)
  }
  resume(reason: string) {
    this.pauses.delete(reason)
  }
  get paused() {
    return this.pauses.size > 0
  }
  get inHitStop() {
    return this.stopLeft > 0
  }

  get scale(): number {
    if (this.pauses.size > 0) return 0
    let s = this.baseScale
    if (this.slow) {
      const { left, total, scale, blendIn, blendOut } = this.slow
      const inK = blendIn > 0 ? Math.min(1, (total - left) / blendIn) : 1
      const outK = blendOut > 0 ? Math.min(1, left / blendOut) : 1
      s *= lerp(1, scale, ease(this.slow.ease, Math.min(inK, outK)))
    }
    if (this.stopLeft > 0) s *= this.stopScale
    return s
  }

  /** @internal Called once per frame by `Game`. */
  _begin(realDt: number) {
    this.realDt = realDt
    this.dt = realDt * this.scale
    this.realElapsed += realDt
    this.elapsed += this.dt
    this.frame++
    if (this.pauses.size > 0) return
    this.stopLeft = Math.max(0, this.stopLeft - realDt)
    if (this.slow) {
      this.slow.left -= realDt
      if (this.slow.left <= 0) this.slow = null
    }
  }
}
