import { type Entity, type Game, type GameModule, Order, Transform } from '@gf/core'
import type { RenderService } from '@gf/render'
import type { Pin } from '@gf/render/pin'
import type { Object3D, Vector3 } from 'three'
import type { Boss } from '../bosses/fight.ts'
import { Fixture } from '../bosses/fight.ts'
import { type BodyContext, type BossBody, bossBodies, fixtureLooks } from './bodies.ts'
import { AiDebug } from './debug.ts'
import { RigidBody } from './rigid.ts'
import { Telegraphs } from './telegraphs.ts'
import { ArenaWalls } from './walls.ts'

declare module '@gf/core' {
  interface ServiceMap {
    'ai:view': AiView
  }
}

export interface AiViewOptions {
  /** Draw warned attacks: the marked area, what gathers over it, and the blow. Default true. */
  strikes?: boolean
  /** Draw bosses and raised pillars that have a model registered for their `look`. Default true. */
  bodies?: boolean
  /** Show the edge of a locked arena as a low wall of light. Default true. */
  walls?: boolean
  /** Start with the debug drawing on. */
  debug?: boolean
}

/** Everything the AI shows on screen. */
export class AiView {
  readonly telegraphs: Telegraphs | null
  readonly walls: ArenaWalls | null
  /** Senses, paths, slots, and what everyone is thinking. Off until you call `debug.show()`. */
  readonly debug: AiDebug
  /** The model of each boss on screen. */
  readonly bodies = new Map<Boss, BossBody>()
  private readonly entities = new Map<Boss, Entity>()
  /** Fallen bosses that are going to pieces. */
  private readonly leaving = new Map<Boss, { time: number; seconds: number }>()
  private readonly unseen = new Set<string>()
  private readonly fixtures = new Map<Entity, { object: Object3D; gone?(): void }>()
  private readonly ctx: BodyContext
  private readonly game: Game

  constructor(game: Game, render: RenderService, o: AiViewOptions = {}) {
    this.game = game
    const vfx = game.service('vfx')
    this.ctx = { game, render, vfx }
    this.telegraphs = o.strikes === false ? null : new Telegraphs(game, vfx)
    this.walls = o.walls === false ? null : new ArenaWalls(game, vfx)
    this.debug = new AiDebug(game, render)
    if (o.debug) this.debug.show()
    if (o.bodies === false) return
    const { events } = game
    events.on('boss:moment', (m) => {
      this.find(m.boss)?.moment?.(m.moment, m.seconds, m.boss)
    })
    events.on('ai:act', (a) => {
      for (const [boss, e] of this.entities) if (e === a.entity) this.find(boss)?.act?.(a.act, a.seconds)
    })
    events.on('boss:fixture', (f) => {
      if (f.change !== 'gone') return
      const shown = this.fixtures.get(f.entity)
      if (!shown) return
      this.fixtures.delete(f.entity)
      shown.gone?.()
      shown.object.removeFromParent()
    })
    game.system('update', Order.update.secondary, 'ai:bodies', (dt) => this.update(dt))
  }

  /**
   * Where something flying along `direction` through `from` enters the model of
   * a boss, as a spot that moves with it. `e` is the boss or one of its parts.
   * Undefined when its model isn't a `RigidBody` drawn here.
   */
  pin(e: Entity, from: Vector3, direction: Vector3): Pin | undefined {
    const owner = this.game.service('ai').ownerOf(e)
    for (const [boss, own] of this.entities) {
      if (own !== owner) continue
      let pin: Pin | undefined
      const whole = this.bodies.get(boss)?.object
      whole?.traverse((o) => {
        if (!pin && o instanceof RigidBody) pin = o.pin(from, direction, whole)
      })
      return pin
    }
    return undefined
  }

  /** The model of a boss, made the first time anyone asks for it. */
  private find(boss: Boss): BossBody | undefined {
    const { world } = this.game
    const e = boss.entity
    // Starting over makes the boss again, and its model with it.
    if (this.entities.get(boss) !== e) this.drop(boss)
    let body = this.bodies.get(boss)
    if (!body && world.exists(e)) {
      const make = bossBodies.get(boss.def.look ?? boss.def.id)
      if (!make) return undefined
      body = make(this.ctx, boss, boss.fight)
      this.ctx.render.add(body.object)
      this.bodies.set(boss, body)
      this.entities.set(boss, e)
    }
    return body
  }
  /**
   * A boss has been beaten and its last scene is over: let its model go to
   * pieces, before the entity is removed. Does nothing for anyone whose body
   * isn't drawn here.
   */
  leave(e: Entity, seconds: number) {
    for (const [boss, own] of this.entities) if (own === e && !this.leaving.has(boss)) this.leaving.set(boss, { time: 0, seconds })
  }

  /** An invisible boss is hard to track down, so say so once. */
  private missing(boss: Boss) {
    const look = boss.def.look ?? boss.def.id
    const anim = this.game.maybe('anim' as never) as { of(e: Entity): unknown } | undefined
    if (!anim || anim.of(boss.entity) || this.unseen.has(look)) return
    this.unseen.add(look)
    console.warn(
      `Nothing draws the boss "${boss.def.id}". Give it a \`look\` that @gf/anim knows, or a model with defineBossBody('${look}', ...). The sample bosses' models are in '@gf/ai/view/samples'.`,
    )
  }
  private drop(boss: Boss) {
    const body = this.bodies.get(boss)
    if (!body) return
    body.dispose?.()
    body.object.removeFromParent()
    this.bodies.delete(boss)
    this.entities.delete(boss)
    this.leaving.delete(boss)
  }

  private update(dt: number) {
    const { world } = this.game
    const ai = this.game.service('ai')
    for (const f of ai.fights)
      for (const b of f.bosses) {
        if (!world.exists(b.entity)) continue
        const body = this.find(b)
        if (body) body.update(dt, b)
        else if (f.time > 3) this.missing(b)
        const end = this.leaving.get(b)
        if (!body || !end) continue
        end.time += dt
        const k = Math.min(1, end.time / end.seconds)
        if (body.crumble) body.crumble(k)
        else body.object.scale.setScalar(Math.max(0.001, 1 - k ** 3))
      }
    for (const b of [...this.bodies.keys()]) if (!world.exists(b.entity) || !ai.fights.includes(b.fight)) this.drop(b)
    world.each([Fixture, Transform], (e, f, t) => {
      let shown = this.fixtures.get(e)
      if (!shown) {
        const make = fixtureLooks.get(f.look)
        if (!make) return
        shown = make(this.ctx, e)
        this.ctx.render.add(shown.object)
        this.fixtures.set(e, shown)
      }
      shown.object.position.copy(t.viewPosition)
      shown.object.quaternion.copy(t.viewQuaternion)
    })
  }
}

/** Draws what the AI does. Needs `aiModule`, `vfxModule`, and a renderer. Leave it out of tests and servers. */
export function aiViewModule(o: AiViewOptions = {}): GameModule {
  return {
    name: 'ai:view',
    needs: ['ai', 'vfx'],
    init(game) {
      game.provide('ai:view', new AiView(game, game.service('render'), o))
    },
  }
}
