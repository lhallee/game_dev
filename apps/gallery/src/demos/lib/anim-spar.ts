/**
 * A swordsman and a wolf in one short exchange: a pounce, a jump over it, a
 * dash through the air, and one heavy blow. Two pairs do exactly the same at
 * the same time. No rendering in here, so tools can run it.
 */
import { Look, type Performer } from '@gf/anim'
import { at, type Entity, type Game, Order } from '@gf/core'
import { defineMovement, launch, Motor, type MotorData, requestMove } from '@gf/movement'
import { type Object3D, Vector3 } from 'three'

/** Seconds from the start of one exchange to the start of the next. */
export const EXCHANGE = 5.4
/** The blow lands at this moment. */
export const BLOW = 2.98

// A shorter dash than a player's, to stay in the picture.
defineMovement({ name: 'sparring', extends: 'hero', dash: { speed: 14, seconds: 0.12, exit: 1 }, jump: { height: 1.55 } })

export interface Pair {
  /** Middle of its half of the picture. */
  x: number
  squash: number
  hero: Entity
  wolf: Entity
}
type Step = (s: Spar, p: Pair) => void

/** What happens when, in seconds. */
const SCRIPT: [number, Step][] = [
  [0.22, (s, p) => s.body(p.wolf)?.play('charge-ready', { fade: 0.12 })],
  [0.66, (s, p) => s.jump(p.hero)],
  [0.74, (s, p) => s.pounce(p.wolf, 6.8, 3.6)],
  // At the top of the jump, straight back over the wolf.
  [1.02, (s, p) => s.dash(p.hero, -1)],
  [1.15, (s, p) => s.slow(p.hero, 0.2)],
  [1.2, (s, p) => s.stand(p.wolf, 1)],
  [1.4, (s, p) => s.stand(p.hero, 1)],
  [1.62, (s, p) => s.stand(p.wolf, -1)],
  [2.28, (s, p) => s.body(p.wolf)?.play('charge-ready', { fade: 0.12 })],
  [BLOW - 0.46, (s, p) => s.swing(p.hero)],
  [2.7, (s, p) => s.pounce(p.wolf, -6.6, 3.4)],
  [BLOW, (s, p) => s.blow(p)],
  [3.55, (s, p) => s.body(p.wolf)?.react('down', RIGHT, 0.7)],
  [4.3, (s, p) => s.body(p.wolf)?.react('rising', RIGHT, 0.8)],
]
const RIGHT = new Vector3(1, 0, 0)
/** Where they begin, from the middle of their half. */
const START = { hero: 0.75, wolf: -1.5 }

export class Spar {
  readonly game: Game
  readonly pairs: Pair[] = []
  /** Seconds into the exchange. */
  time = 0
  private next = 0
  /** Hears about the blow, for sparks and shake. */
  onBlow: ((p: Pair, at: Vector3) => void) | null = null

  /** `sword` makes something to hold. */
  constructor(game: Game, halves: { x: number; squash: number }[], sword: () => Object3D) {
    this.game = game
    for (const { x, squash } of halves) {
      const hero = game.world.spawn(
        at(x + START.hero, 0, 0),
        Motor({ profile: 'sparring', yaw: Math.PI / 2 }),
        Look({ id: 'swordsman', squash }),
      )
      const wolf = game.world.spawn(
        at(x + START.wolf, 0, 0),
        Motor({ profile: 'beast', yaw: -Math.PI / 2, radius: 0.24, height: 0.9 }),
        Look({ id: 'wolf', squash }),
      )
      game.service('anim').wield(hero, 'greatsword', sword())
      this.pairs.push({ x, squash, hero, wolf })
    }
    game.system('fixed', Order.fixed.intent, 'spar', (dt) => this.step(dt))
  }

  /** How much the second pair stretches. */
  set strength(v: number) {
    this.pairs[1].squash = v
    for (const e of [this.pairs[1].hero, this.pairs[1].wolf]) this.game.world.need(e, Look).squash = v
  }

  body(e: Entity): Performer | undefined {
    return this.game.service('anim').of(e)
  }
  private motor(e: Entity): MotorData {
    return this.game.world.need(e, Motor)
  }

  restart() {
    const movement = this.game.service('movement')
    this.time = this.next = 0
    for (const p of this.pairs) {
      movement.place(p.hero, p.x + START.hero, 0, 0, Math.PI / 2)
      movement.place(p.wolf, p.x + START.wolf, 0, 0, -Math.PI / 2)
      for (const e of [p.hero, p.wolf]) {
        this.motor(e).intent.move.set(0, 0, 0)
        this.motor(e).intent.face = e === p.hero ? Math.PI / 2 : -Math.PI / 2
        const b = this.body(e)
        b?.revive()
        b?.teleported()
      }
      const [hero, wolf] = [this.body(p.hero), this.body(p.wolf)]
      if (hero) hero.alert = true
      if (wolf) wolf.alert = true
      hero?.express('determined')
    }
  }

  private step(dt: number) {
    this.time += dt
    while (this.next < SCRIPT.length && this.time >= SCRIPT[this.next][0]) {
      for (const p of this.pairs) SCRIPT[this.next][1](this, p)
      this.next++
    }
    if (this.time >= EXCHANGE) this.restart()
  }

  // --- what they can do ---
  jump(e: Entity) {
    const m = this.motor(e)
    m.intent.jumpHeld = true
    requestMove(m, 'jump')
  }
  dash(e: Entity, way: number) {
    const m = this.motor(e)
    m.intent.move.set(way, 0, 0)
    m.intent.face = way > 0 ? -Math.PI / 2 : Math.PI / 2
    requestMove(m, 'dodge')
  }
  slow(e: Entity, share: number) {
    const m = this.motor(e)
    m.intent.move.set(0, 0, 0)
    m.velocity.x *= share
  }
  /** Stop, and turn to the right (1) or left (-1). */
  stand(e: Entity, way: number) {
    const m = this.motor(e)
    m.intent.move.set(0, 0, 0)
    m.intent.face = way > 0 ? -Math.PI / 2 : Math.PI / 2
  }
  pounce(e: Entity, along: number, up: number) {
    const b = this.body(e)
    launch(this.motor(e), v.set(along, up, 0), 1)
    b?.play('leap', { fade: 0.05 })
    b?.moved('jump', up)
  }
  swing(e: Entity) {
    this.body(e)?.attack({
      anim: 'greatsword-light-1',
      name: 'spar',
      timing: { windup: 0.42, active: 0.09, recovery: 0.75 },
      volumes: [],
    })
  }
  blow(p: Pair) {
    const [hero, wolf] = [this.body(p.hero), this.body(p.wolf)]
    launch(this.motor(p.wolf), v.set(3.1, 5.6, 0), 1)
    wolf?.react('airborne', RIGHT, 0.9)
    // Hold the moment of the blow, longer when time runs slowly.
    this.game.time.hitStop(0.09 / this.game.time.baseScale)
    hero?.freeze(0, 0.01)
    wolf?.freeze(0, 0.045)
    wolf?.flash(1, 0.95, 0.85, 0.5, 0.07)
    this.onBlow?.(p, wolf?.socket('chest', w) ?? w)
  }
}
const v = new Vector3()
const w = new Vector3()
