import { animals, bosses, Enemy, enemies, Person, people } from '@gf/ai'
import { Voice } from '@gf/audio'
import { Combatant, Fighter } from '@gf/combat'
import { type Entity, type Game, Order, Player, Transform, yawOf } from '@gf/core'
import { Motor, movementProfile, PlayerControl } from '@gf/movement'
import { Vector3 } from 'three'
import { heightOf } from './who.ts'

/** What a blow to a body sounds like, by the tags of its definition. Flesh, if none of these fits. */
const MADE_OF: readonly (readonly [tag: string, body: string])[] = [
  ['construct', 'stone'],
  ['stone', 'stone'],
  ['metal', 'metal'],
  ['armored', 'metal'],
  ['bone', 'bone'],
  ['undead', 'bone'],
  ['wood', 'wood'],
  ['spirit', 'spirit'],
]

export interface BodyOptions {
  /** Which character each one is drawn as, by the id of the person, enemy, or animal. Wins over what their definition says. */
  looks?: Readonly<Record<string, string>>
  /** The player's look. */
  player?: string
}

/**
 * Gives everyone something to be seen by, and passes on what the story wants
 * them to do: turn, speak, look, and walk to their mark.
 */
export class Bodies {
  private readonly game: Game
  private readonly o: BodyOptions
  /** Who the story has taken over, and what to give back. */
  private readonly borrowed = new Set<Entity>()
  /** The two who are talking. */
  private talking: readonly Entity[] = []
  private readonly turning = new Map<Entity, number>()
  /** Design of the weapon in someone's hands, when an item says which: 'sword/curved'. */
  readonly designs = new Map<Entity, string>()

  constructor(game: Game, o: BodyOptions = {}) {
    this.game = game
    this.o = o
    const { world, events } = game
    if (game.maybe('anim')) {
      world.onAdd(Player, (e) => this.dress(e, o.player ?? 'traveler'))
      world.onAdd(Enemy, (e) => {
        const { kind } = world.need(e, Enemy)
        const def = enemies.get(kind) ?? bosses.get(kind)
        if (def) this.dress(e, o.looks?.[def.id] ?? def.look, def.scale, def.death)
      })
      world.onAdd(Person, (e) => {
        const def = people.get(world.need(e, Person).kind)
        if (def && !this.dressed(e)) this.dress(e, o.looks?.[def.id] ?? def.look)
      })
      // Everyone holds something that suits their moves. Only an item with a design of its own changes that.
      events.on('combat:weapon', ({ entity }) => this.arm(entity))
      events.on('ai:spawn', ({ entity, kind }) => {
        const animal = animals.get(kind)
        if (animal && !this.dressed(entity)) this.dress(entity, o.looks?.[kind] ?? animal.look)
      })
    }
    world.onAdd(Enemy, (e) => {
      const { kind, voice } = world.need(e, Enemy)
      const tags = (enemies.get(kind) ?? bosses.get(kind))?.tags ?? []
      if (!world.has(e, Voice)) world.add(e, Voice({ name: voice, body: MADE_OF.find(([tag]) => tags.includes(tag))?.[1] ?? '' }))
    })
    game.system('fixed', Order.fixed.intent + 60, 'kit:marks', () => this.turn())
    world.onRemove(Transform, (e) => {
      this.borrowed.delete(e)
      this.turning.delete(e)
      this.designs.delete(e)
    })
  }

  /** Bodies of everyone who is here now. */
  looks(): string[] {
    const anim = this.game.maybe('anim')
    if (!anim) return []
    const { world } = this.game
    const looks = new Set<string>([this.o.player ?? 'traveler'])
    world.each([Enemy], (_, { kind }) => {
      const look = this.o.looks?.[kind] ?? (enemies.get(kind) ?? bosses.get(kind))?.look
      if (look) looks.add(look)
    })
    world.each([Person], (_, { kind }) => {
      const look = this.o.looks?.[kind] ?? people.get(kind)?.look
      if (look) looks.add(look)
    })
    return [...looks].filter((l) => anim.has(l))
  }

  dressed(e: Entity) {
    return this.game.maybe('anim')?.of(e) !== undefined
  }

  dress(e: Entity, look: string, scale = 1, death?: 'fall' | 'burst' | 'dissolve' | 'crumble') {
    const anim = this.game.maybe('anim')
    if (!anim) return
    if (!anim.has(look))
      throw new Error(
        `Nobody looks like "${look}". Make one with defineCharacter or defineCreature, or use one of the ready-made cast in @gf/anim.`,
      )
    anim.dress(e, look, { scale, death })
  }

  /** Put the weapon they're using in their hands. `designs` says which model, if an item does. */
  arm(e: Entity) {
    const anim = this.game.maybe('anim')
    const f = this.game.world.get(e, Fighter)
    if (!anim || !f) return
    const set = f.weapons[f.weapon] ?? 'unarmed'
    const design = this.designs.get(e)
    if (!design) return anim.wield(e, set)
    const [type, style] = design.split('/')
    // One in each hand for moves that need two.
    anim.wield(e, set, ...Array.from({ length: /^dual/.test(set) ? 2 : 1 }, () => anim.weapon({ type, style, seed: design })))
  }

  // --- what the story asks for ---

  /**
   * These two have stopped to talk: nobody wanders off, weapons are put away,
   * and they turn and look at each other. Null lets both go.
   */
  attend(pair: readonly [Entity, Entity] | null) {
    const before = this.talking
    this.talking = pair ?? []
    for (const e of before) if (!this.talking.includes(e)) this.release(e)
    if (!pair) return
    const anim = this.game.maybe('anim')
    for (const [e, other] of [pair, [pair[1], pair[0]] as const]) {
      if (!before.includes(e)) anim?.bear(e, 'rest')
      this.turnTo(e, other)
      this.lookAt(e, other)
    }
  }

  /** Take someone away from the player's buttons or their own mind. */
  borrow(e: Entity) {
    if (this.borrowed.has(e)) return
    this.borrowed.add(e)
    const { world } = this.game
    const control = world.get(e, PlayerControl)
    if (control) control.enabled = false
    const mind = this.game.maybe('ai')?.mind(e)
    if (mind) mind.held = true
    const m = world.get(e, Motor)
    if (m) {
      m.intent.move.set(0, 0, 0)
      m.intent.sprint = false
    }
  }
  release(e: Entity) {
    this.borrowed.delete(e)
    this.turning.delete(e)
    const { world } = this.game
    const control = world.get(e, PlayerControl)
    if (control) control.enabled = true
    const mind = this.game.maybe('ai')?.mind(e)
    if (mind) mind.held = false
    const m = world.get(e, Motor)
    if (m) {
      m.intent.face = null
      m.intent.move.set(0, 0, 0)
    }
    const anim = this.game.maybe('anim')
    anim?.of(e)?.lookAt(null)
    anim?.bear(e, 'auto')
  }

  releaseAll() {
    this.talking = []
    for (const e of [...this.borrowed]) this.release(e)
  }

  face(e: Entity, yaw: number) {
    this.borrow(e)
    this.turning.set(e, yaw)
  }
  turnTo(e: Entity, toward: Entity) {
    const { world } = this.game
    const a = world.get(e, Transform)?.position
    const b = world.get(toward, Transform)?.position
    if (a && b) this.face(e, yawOf(b.x - a.x, b.z - a.z))
  }
  private turn() {
    for (const [e, yaw] of this.turning) {
      const m = this.game.world.get(e, Motor)
      if (m) m.intent.face = yaw
    }
  }

  lookAt(e: Entity, target: Entity) {
    const t = this.game.world.get(target, Transform)
    if (!t) return
    this.game
      .maybe('anim')
      ?.of(e)
      ?.lookAt(t.viewPosition.clone().setY(t.viewPosition.y + heightOf(this.game, target) * 0.92))
  }

  say(e: Entity, text: string, mood: string, seconds: number) {
    const anim = this.game.maybe('anim')
    anim?.express(e, mood, seconds + 0.6)
    anim?.say(e, text, seconds)
  }
  play(e: Entity, clip: string) {
    this.game.events.emit('ai:act', { entity: e, act: clip, seconds: Number.POSITIVE_INFINITY })
  }

  private readonly way = new Vector3()
  /** Walk so as to arrive in exactly `left` seconds. Call it every step. */
  walkTo(e: Entity, to: Vector3, left: number) {
    this.borrow(e)
    const m = this.game.world.get(e, Motor)
    const p = this.game.world.need(e, Transform).position
    const d = this.way.set(to.x - p.x, 0, to.z - p.z).length()
    if (!m) {
      // Nothing walks for them, so move them along the line.
      if (left > 0) p.addScaledVector(this.way, Math.min(1, 1 / 60 / Math.max(1 / 60, left)))
      return
    }
    if (left <= 0 || d < 0.05) {
      m.intent.move.set(0, 0, 0)
      return
    }
    const { run } = movementProfile(m.profile)
    const need = d / Math.max(0.05, left) / Math.max(0.1, m.speedScale)
    m.intent.sprint = need > run.speed * 1.02
    m.intent.move.copy(this.way).multiplyScalar(Math.min(1, need / (m.intent.sprint ? run.sprint : run.speed)) / d)
    this.turning.set(e, yawOf(this.way.x, this.way.z))
  }

  /** Health, balance, and everything else back to full. */
  heal(e: Entity) {
    if (this.game.world.has(e, Combatant)) this.game.maybe('combat')?.restore(e)
  }
}
