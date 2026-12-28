import { clamp, tune } from '@gf/core'
import { Matrix4, Vector3 } from 'three'
import { Follow } from '../rig/smooth.ts'

export const stretchTuning = tune('anim.stretch', {
  /** Share of its height a body loses for each m/s it lands or is hit with, and the most it can lose. */
  impact: 0.018,
  impactMost: 0.22,
  /** Share it gains for each m/s it leaves the ground with. */
  leap: 0.017,
  leapMost: 0.17,
  /** How fast it springs back, in swings per second, and how soon that dies down: 1 is without a bounce. */
  rate: 4.2,
  damping: 0.42,
  /** Drawn out along its path in the air: from this speed in m/s, by this share for each m/s more. */
  fast: 7,
  pull: 0.015,
  pullMost: 0.2,
})
const T = stretchTuning

const d = new Vector3()
const about = new Vector3()
const dent = new Matrix4()
/** The speed that carries the spring exactly as far as `peak`. */
const kickFor = (peak: number) => {
  const z = Math.min(0.99, T.damping)
  const q = Math.sqrt(1 - z * z)
  return peak * T.rate * 2 * Math.PI * Math.exp((z / q) * Math.atan(q / z))
}

/** How hard each reaction flattens a body, as the speed of a blow in m/s. */
export const BLOWS: Partial<Record<string, number>> = { flinch: 5, parried: 6, guardbreak: 7, stagger: 9, airborne: 12, wallsplat: 12 }

/**
 * Squash and stretch that keeps volume: what the body loses in height it gains
 * in width. Impacts kick it, speed pulls it, and it springs back.
 */
export class Stretch {
  /** 0 is realistic, 1 is a lively anime hero, 2 is a rubber ball. */
  amount: number
  /** Extra stretch along the body's height. Negative is squashed. */
  private readonly tall = new Follow()
  private readonly along = new Vector3(0, 1, 0)
  private pull = 0
  /** Extra length along the way a blow went, and that way. */
  private readonly dented = new Follow()
  private readonly blow = new Vector3(0, 0, 1)

  constructor(amount = 1) {
    this.amount = amount
  }

  /** Flatten on impact. `speed` is how fast it hit, in m/s. */
  impact(speed: number) {
    this.tall.kick(-kickFor(clamp(speed * T.impact, 0, T.impactMost)))
  }
  /** Flatten along the way of a blow, in character space. It is flattest at once, so a held frame shows it. */
  hit(direction: Vector3, speed: number) {
    if (direction.lengthSq() < 1e-6) return this.impact(speed)
    this.blow.copy(direction).normalize()
    this.dented.snap(-clamp(speed * T.impact, 0, T.impactMost))
  }
  /** Shoot upward: a jump, a launch. */
  spring(speed: number) {
    this.tall.kick(kickFor(clamp(speed * T.leap, 0, T.leapMost)))
  }
  /** Set the shape directly, for a wind-up that squashes before it springs. */
  hold(v: number) {
    this.tall.value = v
    this.tall.speed = 0
  }
  reset() {
    this.tall.snap(0)
    this.dented.snap(0)
    this.pull = 0
  }
  /** Current stretch along the height, for tests and tuning. */
  get value() {
    return this.tall.value
  }

  /**
   * Work out this frame's shape. `velocity` is in character space. `loose` is
   * how freely the body draws out along its path, 0..1: falling, leaping, and
   * dashing bodies do, running ones don't. It scales about a point `pivot`
   * meters up: the feet when they stand on something.
   */
  update(dt: number, velocity: Vector3, loose: number, pivot: number, out: Matrix4) {
    const tall = this.tall.to(0, T.rate, T.damping, dt)
    const speed = velocity.length()
    const want = clamp((speed - T.fast) * T.pull, 0, T.pullMost) * loose
    this.pull += (want - this.pull) * (1 - 0.5 ** (dt / 0.05))
    if (speed > 1) this.along.lerp(d.copy(velocity).multiplyScalar(1 / speed), 1 - 0.5 ** (dt / 0.04)).normalize()
    shape(out, clamp(tall * this.amount, -0.42, 0.4), this.pull * this.amount, this.along, pivot)
    const flat = clamp(this.dented.to(0, T.rate, T.damping, dt) * this.amount, -0.42, 0.4)
    if (Math.abs(flat) > 1e-4) out.multiply(smear(dent, this.blow, 1 + flat, about.set(0, pivot, 0)))
  }
}

/** Scale by 1 + `tall` upward and 1 + `pull` along `axis`, keeping volume, about a point `pivot` meters up. */
export function shape(out: Matrix4, tall: number, pull: number, axis: Vector3, pivot: number) {
  const y = 1 + tall
  const xz = 1 / Math.sqrt(y)
  const p = 1 + pull
  const q = 1 / Math.sqrt(p)
  // q * I + (p - q) * axis * axisT, after the vertical scale.
  const { x: ax, y: ay, z: az } = axis
  const k = p - q
  const m = [q + k * ax * ax, k * ax * ay, k * ax * az, k * ay * ay + q, k * ay * az, q + k * az * az]
  const e = out.elements
  e[0] = m[0] * xz
  e[1] = m[1] * xz
  e[2] = m[2] * xz
  e[4] = m[1] * y
  e[5] = m[3] * y
  e[6] = m[4] * y
  e[8] = m[2] * xz
  e[9] = m[4] * xz
  e[10] = m[5] * xz
  // Keep the pivot where it is.
  e[12] = -e[4] * pivot
  e[13] = pivot - e[5] * pivot
  e[14] = -e[6] * pivot
}

/** Matrix that stretches along `axis` by `s` about a point, keeping volume. For smears. */
export function smear(out: Matrix4, axis: Vector3, s: number, at: Vector3) {
  const q = 1 / Math.sqrt(s)
  const k = s - q
  const { x, y, z } = axis
  out.set(
    q + k * x * x,
    k * x * y,
    k * x * z,
    0,
    k * x * y,
    q + k * y * y,
    k * y * z,
    0,
    k * x * z,
    k * y * z,
    q + k * z * z,
    0,
    0,
    0,
    0,
    1,
  )
  const e = out.elements
  e[12] = at.x - (e[0] * at.x + e[4] * at.y + e[8] * at.z)
  e[13] = at.y - (e[1] * at.x + e[5] * at.y + e[9] * at.z)
  e[14] = at.z - (e[2] * at.x + e[6] * at.y + e[10] * at.z)
  return out
}
