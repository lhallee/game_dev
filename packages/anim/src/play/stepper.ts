import { clamp, lerp, TAU } from '@gf/core'
import { Vector3 } from 'three'
import type { LegPlan, Plan } from '../creature/plan.ts'
import type { GroundAt, GroundHit } from '../rig/ik.ts'
import { toward } from '../rig/smooth.ts'

/** How legs take turns. Times are shares of one stride. */
interface Gait {
  /** Used from this speed up, where 1 is about where a walk stops being comfortable. */
  from: number
  /** Share of the stride each foot is on the ground. */
  duty: number
  /** When each foot comes down. */
  contact: (l: LegPlan) => number
  /** Height of a step, as a share of the leg. */
  lift: number
  /** Rise and fall of the body, twice per stride and once per stride. */
  bob: number
  bound: number
  /** Degrees of rocking and of bending the spine, once per stride. */
  rock: number
  flex: number
  /** Side to side. */
  sway: number
}

const at =
  (foreL: number, foreR: number, hindL: number, hindR: number) =>
  (l: LegPlan): number =>
    l.row === 0 ? (l.side < 0 ? foreL : foreR) : l.side < 0 ? hindL : hindR
const pair = (l: LegPlan) => (l.side < 0 ? 0 : 0.5)
const ripple = (l: LegPlan) => ((l.row + (l.side > 0 ? 1 : 0)) % 2) * 0.5 + l.row * 0.05

const GAITS: Record<string, Gait[]> = {
  trot: [
    { from: 0, duty: 0.64, contact: at(0.25, 0.75, 0, 0.5), lift: 0.13, bob: 0.012, bound: 0, rock: 0.6, flex: 0, sway: 1.4 },
    { from: 0.72, duty: 0.44, contact: at(0, 0.5, 0.5, 0), lift: 0.22, bob: 0.034, bound: 0, rock: 0, flex: 0, sway: 0.5 },
    { from: 1.75, duty: 0.27, contact: at(0.42, 0.54, 0, 0.11), lift: 0.3, bob: 0, bound: 0.075, rock: 7.5, flex: 13, sway: 0 },
  ],
  bound: [
    { from: 0, duty: 0.6, contact: at(0.44, 0.56, 0, 0.05), lift: 0.16, bob: 0, bound: 0.05, rock: 5, flex: 6, sway: 0 },
    { from: 0.6, duty: 0.24, contact: at(0.42, 0.52, 0, 0.04), lift: 0.36, bob: 0, bound: 0.17, rock: 12, flex: 20, sway: 0 },
  ],
  biped: [
    { from: 0, duty: 0.62, contact: pair, lift: 0.2, bob: 0.03, bound: 0, rock: 0, flex: 0, sway: 4 },
    { from: 0.9, duty: 0.38, contact: pair, lift: 0.34, bob: 0.06, bound: 0, rock: 0, flex: 0, sway: 2 },
  ],
  many: [
    { from: 0, duty: 0.62, contact: ripple, lift: 0.26, bob: 0.012, bound: 0, rock: 0, flex: 0, sway: 1 },
    { from: 1.2, duty: 0.46, contact: ripple, lift: 0.34, bob: 0.03, bound: 0, rock: 0, flex: 0, sway: 1.5 },
  ],
}

export interface Foot {
  readonly plan: LegPlan
  /** Where it is, in the world. */
  readonly at: Vector3
  readonly from: Vector3
  /** Which way the ground faces there. */
  readonly normal: Vector3
  /** 0..1 through a step, or -1 while it stands. */
  air: number
  /** How folded the leg is, 0..1. */
  fold: number
  floor: number
  sampled: boolean
  contact: number
}

const hit: GroundHit = { y: 0, nx: 0, ny: 1, nz: 0 }
const wrap = (x: number) => x - Math.floor(x)
const goal = new Vector3()

export interface Walk {
  position: Vector3
  yaw: number
  /** Radians per second. */
  turn: number
  velocity: Vector3
  scale: number
  ground: GroundAt | null
}

/**
 * Plants feet. While a foot is down it stays exactly where it is, however the
 * body moves; when its turn comes it swings to where the body will need it.
 * That is what makes an animal look as if its legs carry it, at any speed.
 */
export class Stepper {
  readonly feet: Foot[]
  /** 0..1 through the stride. */
  phase = 0
  /** Speed for its size: 1 is a brisk walk. */
  pace = 0
  /** How much of a stride there is right now, 0..1. */
  going = 0
  /** What the rhythm does to the body: shares of the leg, and degrees. */
  readonly bob = { up: 0, rock: 0, flex: 0, sway: 0 }
  /** How far the ground under the front and back feet is above the body's own height, in meters. */
  front = 0
  rear = 0
  /** Called when a foot comes down. */
  onStep: ((leg: LegPlan) => void) | null = null
  private readonly gaits: Gait[]
  private readonly now: { duty: number; lift: number; bob: number; bound: number; rock: number; flex: number; sway: number }
  private index = 0
  private readonly length: number

  constructor(plan: Plan, gait?: string) {
    this.length = plan.legLength
    const kind = gait && GAITS[gait] ? gait : plan.kind === 'crawler' ? 'many' : plan.legs.length === 2 ? 'biped' : 'trot'
    this.gaits = GAITS[kind]
    const { duty, lift, bob, bound, rock, flex, sway } = this.gaits[0]
    this.now = { duty, lift, bob, bound, rock, flex, sway }
    this.feet = plan.legs.map((l) => ({
      plan: l,
      at: new Vector3(),
      from: new Vector3(),
      normal: new Vector3(0, 1, 0),
      air: -1,
      fold: 0,
      floor: 0,
      sampled: false,
      contact: this.gaits[0].contact(l),
    }))
  }

  /** Where a foot belongs when the body is at rest. */
  private home(f: Foot, w: Walk, ahead: number, out: Vector3): Vector3 {
    const a = w.yaw + clamp(w.turn * ahead, -0.6, 0.6)
    const s = Math.sin(a)
    const c = Math.cos(a)
    const x = f.plan.home.x * w.scale
    const z = f.plan.home.z * w.scale
    return out.set(w.position.x + x * c + z * s, w.position.y, w.position.z - x * s + z * c)
  }
  private sample(f: Foot, w: Walk, p: Vector3) {
    const high = Math.min(1, 0.8 * this.length * w.scale)
    if (w.ground?.(p.x, w.position.y + high, p.z, hit)) {
      // Ledges far below are for falling off, not for standing on.
      f.floor = clamp(hit.y, w.position.y - 0.75 * this.length * w.scale, w.position.y + high)
      f.normal.set(hit.nx, hit.ny, hit.nz)
    } else {
      f.floor = w.position.y
      f.normal.set(0, 1, 0)
    }
  }

  /** Stand here, all feet down. */
  reset(w: Walk) {
    for (const f of this.feet) {
      this.home(f, w, 0, f.at)
      this.sample(f, w, f.at)
      f.at.y = f.floor
      f.air = -1
      f.fold = 0
    }
    this.front = this.rear = 0
  }
  /** In the air: feet hang under the body and are ready to land. */
  hang(w: Walk) {
    for (const f of this.feet) {
      this.home(f, w, 0, f.at)
      f.air = -1
      f.fold = 0
      f.normal.set(0, 1, 0)
    }
    this.going = 0
    this.front = this.rear = 0
    this.bob.up = this.bob.rock = this.bob.flex = this.bob.sway = 0
  }
  /** Put one foot down where it is now. */
  plant(i: number, w: Walk, at: Vector3) {
    const f = this.feet[i]
    f.at.copy(at)
    this.sample(f, w, at)
    f.at.y = f.floor
    f.air = -1
  }

  update(dt: number, w: Walk) {
    const L = this.length * w.scale
    const { now, feet } = this
    const speed = Math.hypot(w.velocity.x, w.velocity.z)
    const pace = speed / Math.sqrt(9.8 * L)
    this.pace = toward(this.pace, pace, 0.05, dt)
    const spin = (Math.abs(w.turn) * Math.abs(feet[0]?.plan.home.z ?? 0) * w.scale) / Math.sqrt(9.8 * L)
    const moving = pace > 0.05 || spin > 0.12
    this.going = toward(this.going, moving ? 1 : 0, 0.07, dt)

    // A little slack, so it doesn't change its mind at every step.
    const { gaits } = this
    while (this.index < gaits.length - 1 && this.pace > gaits[this.index + 1].from * 1.06) this.index++
    while (this.index > 0 && this.pace < gaits[this.index].from * 0.9) this.index--
    const g = gaits[this.index]
    for (const k of ['duty', 'lift', 'bob', 'bound', 'rock', 'flex', 'sway'] as const) now[k] = toward(now[k], g[k], 0.12, dt)

    const drive = Math.max(this.pace, spin)
    const rate = ((1 + 1.9 * Math.sqrt(drive)) * Math.sqrt(9.8 / L)) / TAU
    // Legs only reach so far, so a fast stride spends less time on the ground.
    const stride = speed / rate
    const duty = Math.min(now.duty, (1.12 * L) / Math.max(stride, 1e-3))
    if (moving) this.phase = wrap(this.phase + rate * dt)
    const stand = duty / rate
    const swing = (1 - duty) / rate

    let lifted = 0
    for (const f of feet) if (f.air >= 0) lifted++
    let front = 0
    let rear = 0
    let nf = 0
    let nr = 0
    feet.forEach((f, i) => {
      // Moves over to the new rhythm by the shorter way.
      const want = g.contact(f.plan)
      const gap = want - f.contact - Math.round(want - f.contact)
      f.contact = wrap(f.contact + clamp(gap, -2.4 * rate * dt * 0.4, 2.4 * rate * dt * 0.4))
      const p = wrap(this.phase - f.contact)
      this.home(f, w, 0, goal)
      const off = Math.hypot(f.at.x - goal.x, f.at.z - goal.z) / L
      if (f.air < 0) {
        const due = moving
          ? p >= duty && p < 0.97
          : off > 0.12 && lifted < Math.max(1, Math.floor(feet.length / 4)) && feet[i ^ 1]?.air !== undefined && !(feet[i ^ 1].air >= 0)
        if (due || off > 0.95) {
          f.air = 0
          f.from.copy(f.at)
          f.sampled = false
          lifted++
        }
      }
      if (f.air >= 0) {
        if (moving && p >= duty) f.air = Math.max(f.air + dt / Math.max(swing, 0.03) / 1.6, (p - duty) / (1 - duty))
        else f.air += dt / (moving ? 0.05 : 0.17 + 0.12 * Math.sqrt(L))
        const t = Math.min(1, f.air)
        const left = moving ? (1 - t) * swing : 0
        this.home(f, w, left, goal)
        if (moving) {
          const reach = Math.min(left + stand * 0.5, (0.62 * L) / Math.max(speed, 1e-3) + left)
          goal.x += w.velocity.x * reach
          goal.z += w.velocity.z * reach
        }
        if (!f.sampled || t >= 1) {
          this.sample(f, w, goal)
          f.sampled = true
        }
        // Leaves gently, crosses quickly, and is already slowing down when it lands.
        const e = t * t * (3 - 2 * t)
        // Higher when there is a step to clear.
        const h = now.lift * L * lerp(0.6, 1, Math.min(1, off * 2 + this.going)) + Math.max(0, f.floor - f.from.y) * 0.55
        f.at.set(lerp(f.from.x, goal.x, e), lerp(f.from.y, f.floor, e) + Math.sin(Math.PI * t ** 0.8) * h, lerp(f.from.z, goal.z, e))
        f.fold = Math.sin(Math.PI * t ** 0.85) * lerp(0.35, 1, Math.min(1, this.pace))
        if (t >= 1) {
          f.air = -1
          f.fold = 0
          f.at.y = f.floor
          this.onStep?.(f.plan)
        }
      }
      const h = f.air >= 0 ? f.floor : f.at.y
      if (f.plan.home.z < 0) {
        front += h
        nf++
      } else {
        rear += h
        nr++
      }
    })
    if (nf === 0) front = rear / Math.max(1, nr)
    if (nr === 0) rear = front / Math.max(1, nf)
    this.front = toward(this.front, front / Math.max(1, nf) - w.position.y, 0.07, dt)
    this.rear = toward(this.rear, rear / Math.max(1, nr) - w.position.y, 0.07, dt)

    // The body is lowest while legs are loaded and highest between them.
    const { bob } = this
    const a = this.phase * TAU
    const k = this.going
    const hurry = Math.min(1, 0.35 + this.pace * 0.5)
    bob.up = k * (-now.bob * Math.cos(2 * (a - Math.PI * duty)) + now.bound * hurry * Math.cos(a - 0.87 * TAU))
    bob.rock = k * now.rock * hurry * Math.cos(a - 0.12 * TAU)
    bob.flex = k * now.flex * hurry * Math.cos(a - 0.9 * TAU)
    bob.sway = k * now.sway * Math.sin(a + 0.6)
  }
}
