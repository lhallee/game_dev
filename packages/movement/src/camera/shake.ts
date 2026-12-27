import { DEG, Spring, simplex2 } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { aim, type Pose } from './pose.ts'

interface Shake {
  strength: number
  left: number
  seconds: number
}

export interface Kick {
  /** Degrees. Positive pitch looks up, positive yaw looks left, positive roll leans left. */
  pitch?: number
  yaw?: number
  roll?: number
  /** Meters the camera is pushed back. */
  back?: number
  /** Meters the camera drops. */
  down?: number
}

const offset = new Vector3()
const turn = new Quaternion()

/**
 * Everything that rattles the view, added after the rigs have placed it.
 * Shakes are smooth noise whose size follows the square of their strength, so
 * small ones stay subtle and big ones hit hard. Kicks are springs: one sharp
 * push that swings back.
 */
export class Shaker {
  private readonly shakes: Shake[] = []
  private readonly pitch = new Spring(0, 4.2, 0.55)
  private readonly yaw = new Spring(0, 4.2, 0.55)
  private readonly roll = new Spring(0, 3.6, 0.5)
  private readonly back = new Spring(0, 4.5, 0.6)
  private readonly down = new Spring(0, 3.2, 0.62)
  private readonly wide = new Spring(0, 2.6, 0.8)
  private time = 0
  /** Current shake, 0..1. */
  level = 0

  add(strength: number, seconds: number) {
    if (strength <= 0.01) return
    // The weakest gives up its place, so a storm of hits can't grow without end.
    if (this.shakes.length >= 10) {
      this.shakes.sort((a, b) => b.strength * b.left - a.strength * a.left)
      this.shakes.length = 9
    }
    this.shakes.push({ strength: Math.min(1, strength), left: seconds, seconds })
  }

  /** The amounts are how far the view swings, not how hard it is pushed. */
  kick(k: Kick) {
    push(this.pitch, k.pitch ?? 0)
    push(this.yaw, k.yaw ?? 0)
    push(this.roll, k.roll ?? 0)
    push(this.back, k.back ?? 0)
    push(this.down, k.down ?? 0)
  }

  /** Widen the view for a moment, in degrees. Negative narrows it. */
  punch(degrees: number) {
    push(this.wide, degrees)
  }

  clear() {
    this.shakes.length = 0
    for (const s of [this.pitch, this.yaw, this.roll, this.back, this.down, this.wide]) s.snap(0)
  }

  apply(p: Pose, dt: number, shakeScale: number, motionScale: number) {
    this.time += dt
    let calm = 1
    for (let i = this.shakes.length - 1; i >= 0; i--) {
      const s = this.shakes[i]
      s.left -= dt
      if (s.left <= 0) {
        this.shakes.splice(i, 1)
        continue
      }
      const f = s.left / s.seconds
      calm *= 1 - s.strength * f * (2 - f)
    }
    this.level = 1 - calm
    const k = this.level * this.level * shakeScale
    const t = this.time * 17
    const n = (row: number) => simplex2(t, row * 19.7)

    const pitch = (n(1) * 2.4 * k + this.pitch.update(dt) * shakeScale) * DEG
    const yaw = (n(2) * 2.4 * k + this.yaw.update(dt) * shakeScale) * DEG
    const roll = (n(3) * 3 * k + this.roll.update(dt) * shakeScale) * DEG
    offset.set(n(4) * 0.13 * k, n(5) * 0.13 * k - this.down.update(dt) * motionScale, this.back.update(dt) * shakeScale)
    p.position.add(offset.applyQuaternion(p.quaternion))
    p.quaternion.multiply(aim(yaw, pitch, roll, turn))
    p.fov = Math.max(5, Math.min(130, p.fov + this.wide.update(dt) * motionScale))
  }
}

/** Kick a spring at rest so that it swings out by about `amount`. */
function push(s: Spring, amount: number) {
  if (amount === 0) return
  const w = s.freq * Math.PI * 2
  const z = s.zeta
  const wd = Math.sqrt(1 - z * z)
  const peak = Math.exp((-z / wd) * Math.atan2(wd, z)) / w
  s.impulse(amount / peak)
}
