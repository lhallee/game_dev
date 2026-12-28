/** Someone running back and forth with a dog, and a captain on a rock, for watching what swings. No rendering in here, so tools can run it. */
import { CAST, defineCharacter, Look } from '@gf/anim'
import { at, clamp, DEG, type Entity, type Game, Order, Transform } from '@gf/core'
import { Motor, type MotorData } from '@gf/movement'
import { Vector3 } from 'three'

/** A cape long enough to fly. */
defineCharacter({
  ...CAST.captain,
  name: 'caped-captain',
  outfit: [
    ...(CAST.captain.outfit ?? []).filter((g) => g.wear !== 'scarf'),
    {
      wear: 'cloak',
      color: '#1f3f4e',
      of: 'wool',
      lining: '#b5552f',
      length: 'calf',
      wrap: 0.1,
      flare: 0.3,
      folds: 7,
      collar: 'stand',
      clasp: '#caa552',
      trim: { color: '#caa552', width: 0.02 },
    },
  ],
})

/** Top of the rock the captain stands on. */
export const ROCK = { x: 2, y: 0.42, z: -1.4 }
/** Where the runner turns around. */
const ENDS = [-1.8, 0.8]
/** How far back from us the dog keeps, and how far behind the runner it stops. */
const DOG = { z: -0.3, gap: 1.2 }
const LAP = 4.6

export class Windy {
  readonly game: Game
  readonly runner: Entity
  readonly dog: Entity
  readonly captain: Entity
  private time = 0
  private readonly way = new Vector3()

  constructor(game: Game) {
    this.game = game
    const { world } = game
    this.runner = world.spawn(at(ENDS[1], 0, 0.45), Motor({ profile: 'hero', yaw: Math.PI / 2 }), Look({ id: 'traveler' }))
    this.dog = world.spawn(
      at(ENDS[1] - DOG.gap, 0, DOG.z),
      Motor({ profile: 'beast', yaw: Math.PI / 2, radius: 0.24, height: 0.9 }),
      Look({ id: 'hound' }),
    )
    this.captain = world.spawn(at(ROCK.x, ROCK.y, ROCK.z), Motor({ profile: 'human', yaw: -100 * DEG }), Look({ id: 'caped-captain' }))
    game.system('fixed', Order.fixed.intent, 'windy', (dt) => this.step(dt))
  }
  get everyone() {
    return [this.runner, this.dog, this.captain]
  }

  private motor(e: Entity): MotorData {
    return this.game.world.need(e, Motor)
  }
  private step(dt: number) {
    this.time += dt
    const lap = Math.floor(this.time / LAP)
    const t = this.time - lap * LAP
    const way = lap % 2 === 0 ? -1 : 1
    // Off at a run, a hard stop, a quick look back over the shoulder, and a turn to face us.
    this.run(this.runner, ENDS[way > 0 ? 1 : 0], 0.45, way, t < 1.7, t < 2.35 ? -way * 90 : t < 3.1 ? way * 120 : -way * 150)
    this.run(this.dog, ENDS[way > 0 ? 1 : 0] - way * DOG.gap, DOG.z, way, t > 0.25 && t < 1.9, -way * 118)
    // The captain turns away from the wind, and into it as the runner comes back.
    const m = this.motor(this.captain)
    m.intent.move.set(0, 0, 0)
    m.intent.face = (Math.floor((this.time - 0.12) / LAP) % 2 === 0 ? 128 : -118) * DEG
    if (lap !== this.shook && t > 2.7) {
      this.shook = lap
      this.game.service('anim').of(this.dog)?.play('shake')
    }
  }
  private shook = -1

  /** Run to `x`, stop on the spot, and then face `yaw` degrees. */
  private run(e: Entity, x: number, z: number, way: number, running: boolean, yaw: number) {
    const m = this.motor(e)
    const p = this.game.world.need(e, Transform).position
    const gap = (x - p.x) * way
    if (running && gap > 0.25) {
      this.way.set(way, 0, clamp((z - p.z) * 1.5, -0.4, 0.4)).normalize()
      m.intent.move.copy(this.way).multiplyScalar(gap > 0.7 ? 0.72 : 0.5)
      m.intent.face = null
    } else {
      m.intent.move.set(0, 0, 0)
      if (gap < 0.6 || !running) m.intent.face = yaw * DEG
    }
  }
}
