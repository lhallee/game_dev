/**
 * Old steps, a slope, and rubble, and a walker with a dog who go over them and
 * stop where standing is awkward. No rendering in here, so tools can run it.
 */
import { at, clamp, DEG, type Entity, type Game, Order, Rng, Transform } from '@gf/core'
import { Motor, type MotorData } from '@gf/movement'
import { Layer } from '@gf/physics'
import { type Model, makeModel, type V3 } from '@gf/procgen'
import { Quaternion, Vector3 } from 'three'

/** Where things are along X. The course runs from left to right, level at both ends. */
export const STEPS = { x: -3.7, deep: 0.34, high: 0.165, count: 6 }
export const TOP = STEPS.high * STEPS.count
const LANDING = STEPS.x + STEPS.deep * STEPS.count
const RAMP = LANDING + 1.05
const RUBBLE = RAMP + 2.35
/** Half the width of the course, along Z. */
export const HALF = 1.15
const END = 3.5

/** Steps, landing, and slope, in one piece. */
export const stair = (): Model =>
  makeModel(
    (b) => {
      b.use({ surface: 'cut-stone', bevel: 0.022, wear: 0.9, loose: 0.006, tint: '#cfc6b4' })
      const slab = (size: V3, spot: V3, turn: V3 = [0, 0, 0]) => b.solid('hull', () => void b.box(size, { at: spot, turn, from: 'base' }))
      for (let i = 0; i < STEPS.count; i++) {
        const x = STEPS.x + (i + 0.5) * STEPS.deep
        // Two or three stones to a step, with the joints never in line.
        const cuts = i % 2 ? [-HALF, -0.28, HALF] : [-HALF, -0.55, 0.36, HALF]
        for (let k = 0; k + 1 < cuts.length; k++) {
          const wide = cuts[k + 1] - cuts[k]
          slab([STEPS.deep + 0.05, STEPS.high + 0.03, wide - 0.014], [x + 0.025, i * STEPS.high - 0.03, (cuts[k] + cuts[k + 1]) / 2])
        }
        if (i > 0) slab([STEPS.deep, i * STEPS.high, HALF * 2 - 0.1], [x + 0.06, -0.03, 0])
      }
      for (let i = 0; i < 2; i++)
        for (let k = 0; k < 2; k++) slab([0.52, 0.16, HALF - 0.012], [LANDING + 0.27 + i * 0.53, TOP - 0.16, (k - 0.5) * HALF])
      slab([1.02, TOP - 0.16, HALF * 2 - 0.1], [LANDING + 0.53, 0, 0])
      // Flagstones on a bank of earth, each settled a little its own way.
      const angle = Math.atan2(TOP, RUBBLE - RAMP - 0.1)
      const long = Math.hypot(TOP, RUBBLE - RAMP - 0.1)
      b.group({ at: [RAMP + 0.02, TOP, 0], turn: [0, 0, -angle] }, () => {
        for (let i = 0; i < 5; i++)
          for (let k = 0; k < 2; k++)
            slab(
              [long / 5 - 0.02, 0.14, HALF - 0.012],
              [((i + 0.5) * long) / 5, -0.15 + b.rng.range(-0.012, 0.012), (k - 0.5) * HALF],
              [b.rng.range(-3, 3) * DEG, 0, b.rng.range(-3.5, 3.5) * DEG],
            )
      })
      b.use({ surface: 'dirt', tint: '#ffffff' })
      b.poly(wedge([RAMP, TOP - 0.1], [RUBBLE - 0.05, -0.12], HALF - 0.06), { surface: 'dirt' })
    },
    { seed: 4, collide: 'none', lods: false },
  )

/** A bank of earth from a high point down to a low one, seen from the side. */
function wedge([x0, y0]: [number, number], [x1, y1]: [number, number], half: number) {
  const verts: V3[] = [
    [x0, -0.2, -half],
    [x0, y0, -half],
    [x1, y1, -half],
    [x0, -0.2, half],
    [x0, y0, half],
    [x1, y1, half],
  ]
  return {
    verts,
    faces: [
      [0, 1, 2],
      [3, 5, 4],
      [0, 3, 4, 1],
      [1, 4, 5, 2],
      [0, 2, 5, 3],
    ],
  }
}

/** Broken stones to pick a way across. */
export const rubble = (): Model =>
  makeModel(
    (b) => {
      b.use({ surface: 'cut-stone', bevel: 0.03, wear: 1, tint: '#c9bfac' })
      const rng = new Rng(11)
      for (let i = 0; i < 46; i++) {
        const x = RUBBLE + 0.1 + ((i * 0.618) % 1) * 1.75
        const z = rng.range(-HALF - 0.15, HALF + 0.1)
        const big = rng.range(0, 1) ** 1.6
        const size: V3 = [0.16 + big * 0.36, 0.1 + big * 0.16, 0.14 + big * 0.3]
        b.solid(
          'hull',
          () =>
            void b.stone(size, {
              at: [x, size[1] * rng.range(0.12, 0.34), z],
              turn: [rng.range(-0.34, 0.34), rng.range(0, 6.28), rng.range(-0.34, 0.34)],
              rounded: 0.2,
              cuts: 5,
            }),
        )
      }
    },
    { seed: 6, collide: 'none', lods: false },
  )

/** Add what a model collides with to the world. */
export function solid(game: Game, model: Model, position = new Vector3(), turn = new Quaternion()) {
  const physics = game.service('physics')
  for (const c of model.colliders)
    physics.addStatic(
      c.shape,
      new Vector3(...c.position).applyQuaternion(turn).add(position),
      turn.clone().multiply(new Quaternion(...c.quaternion)),
      { layer: Layer.static, surface: c.surface },
    )
}

interface Stop {
  x: number
  /** Seconds to stand there. */
  wait: number
  /** Turn from the way ahead, in degrees: 90 faces whoever is watching on the way out. */
  face: number
  /** Something to do there. */
  act?: string
}
/** Out over the steps, the slope, and the rubble, and back. Feet end up on two different heights at most of these. */
const ROUTE: Stop[] = [
  { x: STEPS.x + STEPS.deep * 3, wait: 3.2, face: -62 },
  { x: RAMP + 1.05, wait: 3.4, face: -80 },
  { x: RUBBLE + 0.95, wait: 3.2, face: -55 },
  { x: END, wait: 0.8, face: 0 },
  { x: RUBBLE + 0.7, wait: 0, face: 0 },
  { x: RAMP + 0.9, wait: 2.6, face: 40 },
  { x: STEPS.x + STEPS.deep * 4, wait: 0, face: 0 },
  { x: STEPS.x - 0.85, wait: 0.9, face: 0 },
]

/** Someone who walks the course and stops along the way, with a dog that follows. */
export class Walkers {
  readonly game: Game
  readonly walker: Entity
  readonly dog: Entity
  /** Seconds left at the current stop, or 0 while walking. */
  waiting = 0
  private index = 0
  /** Where the walker has been, for the dog to follow. */
  private readonly trail: Vector3[] = []
  private readonly heading = new Vector3(1, 0, 0)

  constructor(game: Game, wear: (e: Entity, who: 'walker' | 'dog') => void) {
    this.game = game
    const { world } = game
    this.walker = world.spawn(at(STEPS.x - 0.9, 0.02, 0.3), Motor({ profile: 'human', yaw: -Math.PI / 2 }))
    this.dog = world.spawn(at(STEPS.x - 2.5, 0.02, 0.1), Motor({ profile: 'beast', yaw: -Math.PI / 2, radius: 0.24, height: 0.9 }))
    wear(this.walker, 'walker')
    wear(this.dog, 'dog')
    game.system('fixed', Order.fixed.intent, 'course:walk', (dt) => this.step(dt))
  }

  private body(e: Entity): { m: MotorData; p: Vector3 } {
    return { m: this.game.world.need(e, Motor), p: this.game.world.need(e, Transform).position }
  }

  private step(dt: number) {
    const { m, p } = this.body(this.walker)
    const stop = ROUTE[this.index]
    const gap = stop.x - p.x
    if (this.waiting > 0) {
      this.waiting -= dt
      m.intent.move.set(0, 0, 0)
      if (this.waiting <= 0) this.index = (this.index + 1) % ROUTE.length
    } else {
      const way = Math.sign(gap) || 1
      this.heading.set(way, 0, clamp((0.3 - p.z) * 0.8, -0.3, 0.3))
      if (Math.abs(gap) < 0.05 || (stop.wait === 0 && Math.abs(gap) < 0.3)) {
        if (stop.wait > 0) {
          this.waiting = stop.wait
          m.intent.face = Math.atan2(-way, 0) + stop.face * DEG
        } else this.index = (this.index + 1) % ROUTE.length
      } else {
        // Slow down in time to stop on the spot.
        const pace = stop.wait > 0 ? clamp(Math.abs(gap) * 1.8, 0.35, 1.3) : 1.3
        m.intent.face = null
        steer(m, this.heading, pace)
      }
    }
    this.follow(p)
  }

  /** The dog keeps a little way behind on the same path. */
  private follow(ahead: Vector3) {
    const { trail } = this
    const last = trail.at(-1)
    if (!last || last.distanceTo(ahead) > 0.12) trail.push(ahead.clone())
    if (trail.length > 90) trail.shift()
    const { m, p } = this.body(this.dog)
    const far = Math.hypot(ahead.x - p.x, ahead.z - p.z)
    while (trail.length > 1 && Math.hypot(trail[0].x - p.x, trail[0].z - p.z) < 0.25) trail.shift()
    const to = trail[0]
    // On the way back the two would meet on the stair, so the dog steps aside.
    const aside = (ahead.x - p.x) * this.heading.x < 0 ? -0.75 : 0
    dir.set(to.x - p.x, 0, to.z + aside - p.z)
    if (far > (aside ? 1.1 : 1.75)) steer(m, dir.normalize(), clamp((far - 1.4) * 2, 0.5, 2.2))
    else m.intent.move.set(0, 0, 0)
  }
}
const dir = new Vector3()

/** Walk this way at about `speed` m/s. */
function steer(m: MotorData, way: Vector3, speed: number) {
  const full = m.profile === 'beast' ? 4.5 : 3.6
  m.intent.move
    .copy(way)
    .normalize()
    .multiplyScalar(Math.min(1, speed / full))
  m.intent.look.copy(way).normalize()
}

/** A light that drifts around someone, high and low, near and just out of reach. */
export function drift(t: number, out: Vector3): Vector3 {
  return out.set(
    Math.sin(t * 0.53) * 0.62 + Math.sin(t * 1.31 + 0.6) * 0.16,
    1.3 + Math.sin(t * 0.71 + 1.1) * 0.42 + Math.sin(t * 1.9) * 0.06,
    0.52 + Math.cos(t * 0.53) * 0.16 + Math.sin(t * 0.97 + 2) * 0.12,
  )
}
