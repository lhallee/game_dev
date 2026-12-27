import { Combatant, combatModule } from '@gf/combat'
import { longsword } from '@gf/combat/movesets/longsword'
import { Fighter } from '@gf/combat/state'
import { at, type Entity, Game, MemoryStorage, Player, Transform } from '@gf/core'
import { Motor, movementModule } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import { aiModule } from '../module.ts'
import type { Ai } from '../service.ts'

export interface HeroOptions {
  hp?: number
  /** Moveset to fight with. */
  weapon?: string
  /** Movement profile. */
  moves?: string
  at?: readonly [x: number, y: number, z: number]
  yaw?: number
}

/**
 * A headless place to run fights in: flat ground, real physics, movement, and
 * combat. Tests and the lab use it, and so can anyone with a question about
 * how an enemy behaves.
 */
export class Arena {
  readonly game: Game
  readonly ai: Ai
  hero: Entity = 0

  private constructor(game: Game) {
    this.game = game
    this.ai = game.service('ai')
  }

  static async create(o: { seed?: number; floor?: boolean } = {}): Promise<Arena> {
    const game = new Game({ id: 'ai-lab', storage: new MemoryStorage() })
    await game.use(physicsModule(), movementModule(), combatModule({ feel: false, control: false }), aiModule({ seed: o.seed ?? 1 }))
    const a = new Arena(game)
    if (o.floor !== false) a.box([0, -1, 0], [600, 2, 600])
    return a
  }

  /** A solid box by its center and full size. Returns a function that removes it. */
  box(center: readonly [number, number, number], size: readonly [number, number, number], surface = 'stone'): () => void {
    const h = this.game
      .service('physics')
      .addStatic({ kind: 'box', half: [size[0] / 2, size[1] / 2, size[2] / 2] }, new Vector3(...center), null, { surface })
    return () => h.remove()
  }

  spawnHero(o: HeroOptions = {}): Entity {
    const { hp = 100, weapon = longsword.id, moves = 'hero', yaw = 0 } = o
    this.hero = this.game.world.spawn(
      at(...(o.at ?? [0, 0, 0])),
      Player(),
      Motor({ profile: moves, yaw }),
      Combatant({ team: 'heroes', hp, maxHp: hp, poise: 45, maxPoise: 45 }),
      Fighter({ weapons: [weapon] }),
    )
    return this.hero
  }

  where(e: Entity): Vector3 {
    return this.game.world.need(e, Transform).position
  }
  /** Advance one fixed step. */
  step() {
    this.game.tick(this.game.time.fixedDt, { draw: false })
  }
  run(seconds: number, each?: () => void) {
    const steps = Math.round(seconds * 60)
    for (let i = 0; i < steps; i++) {
      each?.()
      this.step()
    }
  }
  /** Run until something is true. Returns how long it took, or null after `limit` seconds. */
  until(done: () => boolean, limit = 20): number | null {
    for (let i = 0; i <= limit * 60; i++) {
      if (done()) return i / 60
      this.step()
    }
    return null
  }
}
