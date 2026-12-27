import { at, type Entity, Game, type GameEvents, MemoryStorage, Player, Transform, yawToDir } from '@gf/core'
import { Motor, type MotorData, movementModule } from '@gf/movement'
import { Layer, physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import {
  type Combat,
  Combatant,
  type CombatantData,
  type CombatOptions,
  combatModule,
  Fighter,
  type FighterData,
  type HitEvent,
  Reaction,
  type ReactionData,
} from '../src/index.ts'

export interface Spawn {
  x?: number
  y?: number
  z?: number
  yaw?: number
  team?: string
  weapon?: string
  player?: boolean
  combatant?: Partial<CombatantData>
  motor?: Partial<MotorData>
}

/** A flat, empty floor to fight on, with nothing drawn. */
export class Arena {
  readonly game: Game
  readonly combat: Combat
  readonly hits: HitEvent[] = []
  readonly log: { tick: number; name: string; data: unknown }[] = []

  private constructor(game: Game) {
    this.game = game
    this.combat = game.service('combat') as Combat
    game.events.on('combat:hit', (h) => this.hits.push(h))
    game.events.tap((name, data) => {
      if (name.startsWith('combat:')) this.log.push({ tick: game.time.tick, name, data })
    })
  }

  static async create(o: CombatOptions = {}): Promise<Arena> {
    const game = new Game({ id: 'combat-test', storage: new MemoryStorage() })
    await game.use(physicsModule(), movementModule(), combatModule({ control: false, feel: false, ...o }))
    game
      .service('physics')
      .addStatic({ kind: 'box', half: [60, 1, 60] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'stone' })
    return new Arena(game)
  }

  wall(x: number, y: number, z: number, hx: number, hy: number, hz: number) {
    return this.game
      .service('physics')
      .addStatic({ kind: 'box', half: [hx, hy, hz] }, new Vector3(x, y, z), null, { layer: Layer.static, surface: 'stone' })
  }

  spawn(o: Spawn = {}): Entity {
    const { x = 0, y = 0, z = 0, yaw = 0, team = 'hero', weapon = 'longsword' } = o
    const parts = [at(x, y, z, yaw), Motor({ yaw, ...o.motor }), Combatant({ team, ...o.combatant }), Fighter({ weapons: [weapon] })]
    const e = o.player ? this.game.world.spawn(...parts, Player()) : this.game.world.spawn(...parts)
    return e
  }
  /** A foe in front of the origin, facing back at it. */
  foe(distance = 1.8, o: Spawn = {}): Entity {
    return this.spawn({ z: -distance, yaw: Math.PI, team: 'foe', ...o })
  }

  c(e: Entity): CombatantData {
    return this.game.world.need(e, Combatant)
  }
  f(e: Entity): FighterData {
    return this.game.world.need(e, Fighter)
  }
  m(e: Entity): MotorData {
    return this.game.world.need(e, Motor)
  }
  r(e: Entity): ReactionData {
    return this.game.world.need(e, Reaction)
  }
  pos(e: Entity): Vector3 {
    return this.game.world.need(e, Transform).position
  }
  /** Hold the stick toward a heading in radians, or let go. */
  push(e: Entity, yaw: number | null) {
    const i = this.m(e).intent
    if (yaw === null) i.move.set(0, 0, 0)
    else yawToDir(yaw, i.move)
  }

  /** Advance whole fixed steps, however long the clock is stopped in between. */
  step(n = 1, each?: () => void) {
    const goal = this.game.time.tick + n
    let last = this.game.time.tick
    each?.()
    while (this.game.time.tick < goal) {
      this.game.tick(this.game.time.fixedDt, { draw: false })
      if (each && this.game.time.tick !== last && this.game.time.tick < goal) {
        last = this.game.time.tick
        each()
      }
    }
  }
  until(done: () => boolean, limit = 600): number | null {
    for (let i = 0; i < limit; i++) {
      if (done()) return i
      this.step()
    }
    return null
  }
  /** Let everyone settle on the floor. */
  settle() {
    this.step(12)
    this.hits.length = 0
    this.log.length = 0
    return this
  }
  events<K extends keyof GameEvents>(name: K): { tick: number; data: GameEvents[K] }[] {
    return this.log.filter((l) => l.name === name) as { tick: number; data: GameEvents[K]; name: string }[]
  }
}
