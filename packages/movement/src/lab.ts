import { at, type Entity, Game, hypot, MemoryStorage, Transform, yawToDir } from '@gf/core'
import { Layer, physicsModule, type Shape } from '@gf/physics'
import { Euler, Quaternion, Vector3 } from 'three'
import { Motor, type MotorData, type MoveEvent } from './motor.ts'
import { type MovementService, movementModule } from './service.ts'
import { MoveState, type MoveStateData } from './state.ts'

/**
 * A headless place to run movement through: build some geometry, drop in a
 * character, and drive it step by step. Tests and `measureMovement` use it, and
 * so can anyone checking whether a jump in their level is possible.
 */
export class MovementLab {
  readonly game: Game
  readonly movement: MovementService
  entity: Entity = 0
  /** Every move event so far, for the character being driven. */
  readonly events: MoveEvent[] = []

  private constructor(game: Game) {
    this.game = game
    this.movement = game.service('movement')
    game.events.on('move', (e) => {
      if (e.entity === this.entity) this.events.push(e)
    })
  }

  static async create(): Promise<MovementLab> {
    const game = new Game({ id: 'movement-lab', storage: new MemoryStorage() })
    await game.use(physicsModule(), movementModule())
    return new MovementLab(game)
  }

  /** Add a character and drive that one from now on. */
  spawn(x: number, y: number, z: number, init: Partial<MotorData> = {}): Entity {
    this.entity = this.game.world.spawn(at(x, y, z), Motor(init))
    this.events.length = 0
    return this.entity
  }

  /** A box by its center and full size, turned by degrees around X, Y, and Z. */
  box(center: [number, number, number], size: [number, number, number], turn: [number, number, number] = [0, 0, 0], surface = 'stone') {
    const d = Math.PI / 180
    return this.game
      .service('physics')
      .addStatic(
        { kind: 'box', half: [size[0] / 2, size[1] / 2, size[2] / 2] },
        new Vector3(...center),
        new Quaternion().setFromEuler(new Euler(turn[0] * d, turn[1] * d, turn[2] * d)),
        { layer: Layer.static, surface },
      )
  }
  /** Level ground at height 0. Rapier's casts lose precision on faces longer than about 400 m. */
  floor(size = 400) {
    return this.box([0, -1, 0], [size, 2, size])
  }
  solid(shape: Shape, x: number, y: number, z: number, layer: number = Layer.static) {
    return this.game.service('physics').addStatic(shape, new Vector3(x, y, z), null, { layer })
  }

  get m(): MotorData {
    return this.game.world.need(this.entity, Motor)
  }
  get s(): MoveStateData {
    return this.game.world.need(this.entity, MoveState)
  }
  get feet(): Vector3 {
    return this.game.world.need(this.entity, Transform).position
  }
  /** Level speed. */
  get speed(): number {
    return hypot(this.m.velocity.x, this.m.velocity.z)
  }
  get time(): number {
    return this.game.time.tick * this.game.time.fixedDt
  }
  count(kind: MoveEvent['kind']) {
    return this.events.filter((e) => e.kind === kind).length
  }

  /** Hold the stick toward a heading, in degrees. 0 is -Z and 90 is -X. */
  push(degrees: number, amount = 1) {
    yawToDir((degrees * Math.PI) / 180, this.m.intent.move).multiplyScalar(amount)
  }
  look(degrees: number, up = 0) {
    const p = (up * Math.PI) / 180
    yawToDir((degrees * Math.PI) / 180, this.m.intent.look)
      .multiplyScalar(Math.cos(p))
      .setY(Math.sin(p))
  }
  release() {
    this.m.intent.move.set(0, 0, 0)
  }

  /** Advance one fixed step. */
  step() {
    this.game.tick(this.game.time.fixedDt, { draw: false })
  }
  /** Advance until something is true. Returns the seconds it took, or null after `limit`. */
  until(done: () => boolean, limit = 10): number | null {
    const start = this.time
    while (!done()) {
      if (this.time - start > limit) return null
      this.step()
    }
    return this.time - start
  }
  run(seconds: number, each?: () => void) {
    const steps = Math.round(seconds * 60)
    for (let i = 0; i < steps; i++) {
      each?.()
      this.step()
    }
  }
}
