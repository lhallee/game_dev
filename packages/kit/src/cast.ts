import { people as kinds, type PersonDef, personById } from '@gf/ai'
import '@gf/ai/life/samples'
import { Voice } from '@gf/audio'
import { Combatant } from '@gf/combat'
import { type Entity, type Game, Order, Player, Transform, tune } from '@gf/core'
import { Actor } from '@gf/story'
import { Vector3 } from 'three'
import { Every } from './bind/live.ts'
import type { Bodies } from './bodies.ts'
import { groundAt } from './who.ts'

export const castTuning = tune('kit.people', {
  /** People this close to the player get a body, in meters. */
  near: 130,
  /** They lose it again beyond this. */
  far: 170,
})

/** How someone from the story lives in the world. Everything is optional. */
export interface Role {
  /** The kind of person they are: how they walk, talk, and react to danger. See `definePerson` in @gf/ai. */
  kind?: string
  /** Who they look like, if not what their definition says. Without either, a character with their own id or their role is used. Works for enemies, too. */
  look?: string
}

/**
 * Puts the story's people where their schedules say they are. Only those near
 * the player have a body; everyone else lives on as an entry in the story, so
 * a country full of people costs nothing.
 */
export class Cast {
  private readonly game: Game
  private readonly bodies: Bodies
  private readonly roles: Readonly<Record<string, Role>>
  readonly on = new Map<string, Entity>()
  private readonly look = new Every(0.5)

  constructor(game: Game, bodies: Bodies, roles: Readonly<Record<string, Role>> = {}) {
    this.game = game
    this.bodies = bodies
    this.roles = roles
    for (const id of Object.keys(roles)) {
      if (!game.service('story').content.find('person', id)) throw new Error(`The game casts "${id}", but the story has nobody by that id.`)
    }
    game.events.on('story:activity', ({ person }) => this.direct(person))
    game.events.on('story:person', ({ person }) => {
      if (game.service('story').people.state(person).alive) return
      const e = this.on.get(person)
      // Someone who fell in a fight is left lying there. Someone the story buried is simply gone.
      if (e !== undefined && game.world.get(e, Combatant)?.dead) this.on.delete(person)
      else this.exit(person)
    })
    game.events.on('game:load', () => {
      for (const id of [...this.on.keys()]) this.exit(id)
      this.look.due(1)
    })
    game.system('fixed', Order.fixed.logic + 20, 'kit:cast', (dt) => {
      if (this.look.due(dt)) this.gather()
    })
  }

  entity(id: string) {
    return this.on.get(id)
  }

  /** Bring on whoever is near, and let go of whoever is far. */
  gather() {
    const { game } = this
    const me = game.world.first(Player, Transform)
    if (me === undefined) return
    const { people, content } = game.service('story')
    const here = game.world.need(me, Transform).position
    for (const { id } of content.all('person')) {
      const at = people.position(id)
      const d = at && people.state(id).alive ? Math.hypot(at.x - here.x, at.z - here.z) : Number.POSITIVE_INFINITY
      if (this.on.has(id)) {
        if (d > castTuning.far && !this.inScene(id)) this.exit(id)
      } else if (d < castTuning.near && at) this.enter(id, at.x, at.z)
    }
  }

  private inScene(id: string) {
    const story = this.game.service('story')
    return story.busy && (story.dialogue.view?.with === id || story.scenes.playing !== null)
  }

  private kindFor(id: string): PersonDef {
    const def = this.game.service('story').content.get('person', id)
    const role = this.roles[id]
    if (role?.kind) return personById(role.kind)
    return kinds.get(id) ?? kinds.get(def.role ?? '') ?? personById('villager')
  }

  /** The kind of person someone is, and the body they get. `look` is empty if there is none that fits. */
  appearance(id: string): { kind: PersonDef; look: string } {
    const kind = this.kindFor(id)
    const def = this.game.service('story').content.get('person', id)
    const anim = this.game.maybe('anim')
    const wishes = [this.roles[id]?.look, def.look, id, def.role, kind.look].filter((l): l is string => !!l)
    return { kind, look: anim ? (wishes.find((l) => anim.has(l)) ?? '') : kind.look }
  }

  enter(id: string, x: number, z: number): Entity {
    const { game } = this
    const story = game.service('story')
    const { kind, look } = this.appearance(id)
    const def = story.content.get('person', id)
    const plan = story.people.planned(id)
    const home = def.home ? story.places.positionOf(def.home) : null
    const e = game.service('ai').life.settle(kind, new Vector3(x, groundAt(game, x, z), z), {
      name: story.nameOf(id, 'person'),
      home: home ? new Vector3(home.x, groundAt(game, home.x, home.z), home.z) : undefined,
      task: this.task(plan.doing, plan.place),
    })
    game.world.add(e, Actor({ id }))
    if (look) this.bodies.dress(e, look)
    // Everyone in the story sounds like themselves, in talk and out of it.
    if (!game.world.has(e, Voice)) game.world.add(e, Voice({ name: def.voice ?? id, body: 'flesh' }))
    this.on.set(id, e)
    return e
  }

  private exit(id: string) {
    const e = this.on.get(id)
    this.on.delete(id)
    if (e !== undefined && this.game.world.exists(e)) this.game.world.destroy(e)
  }

  private task(doing: string, place: string | null) {
    const { game } = this
    if (!place) return { doing }
    const story = game.service('story')
    const at = story.places.positionOf(place)
    return {
      doing,
      at: new Vector3(at.x, groundAt(game, at.x, at.z), at.z),
      radius: Math.min(12, story.content.get('place', place).radius * 0.6),
    }
  }

  /** Their schedule moved on: send them there on foot. */
  private direct(id: string) {
    const e = this.on.get(id)
    if (e === undefined) return
    const plan = this.game.service('story').people.planned(id)
    this.game.service('ai').life.assign(e, this.task(plan.doing, plan.place))
  }
}
