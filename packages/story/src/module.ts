// Type only: this makes combat events known without depending on how combat works.
import type {} from '@gf/combat'
import { type Entity, type Game, type GameModule, hypot, Order, Player, Transform, teleport, tune, yawToDir } from '@gf/core'
import { Vector3 } from 'three'
import { Actor, Interactable, Interaction, type Look } from './interact.ts'
import { Story, type StoryOptions, type StorySave } from './story.ts'

export interface StoryModuleOptions extends Omit<StoryOptions, 'events' | 'strings'> {
  /** Input action that uses whatever the player is looking at. Moving conversations along is up to the screen that shows them. */
  useAction?: string
  /** Begin the campaign when the game starts. True by default if the content has one. */
  begin?: boolean
  /** Raise this when a new release renames or removes quests, facts, or items that old saves mention. */
  version?: number
  /** Bring an older save up to date: rename things in `save` and return it. `from` is the version that wrote it. */
  migrate?: (save: StorySave, from: number) => StorySave
}

/** What `game.service('story')` returns: the story, plus what the player can use right now. */
export type StoryService = Story & { readonly interaction: Interaction; look: () => Look | null }

const settings = tune('story.interact', {
  /** Seconds that a press is remembered, so tapping a little early still works. */
  buffer: 0.12,
})

/**
 * Story, people, quests, dialogue, scenes, and encounters.
 *
 *   await game.use(storyModule({ content: village }))
 *   game.service('story').campaign.begin()
 */
export function storyModule(options: StoryModuleOptions): GameModule {
  return {
    name: 'story',
    init(game) {
      const useAction = options.useAction ?? 'interact'
      const story = new Story({
        ...options,
        events: game.events,
        strings: game.strings,
        project:
          options.project ??
          ((lat, lon) => {
            const frame = neighbor(game, 'land')?.frame
            if (!frame)
              throw new Error(
                'This story has places given by latitude and longitude. Install the world module before the story, or pass `project` to storyModule.',
              )
            const p = frame.toWorld(lat, lon)
            return { x: p.x, z: p.z }
          }),
      }) as StoryService
      const interaction = new Interaction(story, game.world)
      const service = Object.assign(story, { interaction, look: () => null as Look | null })
      game.provide('story', service)

      connectCombat(game, story)
      const settleIn = placePlayer(game)

      const forward = new Vector3()
      const lookOf = (e: Entity): Look => {
        const own = service.look()
        if (own) return own
        return forward.set(0, 0, -1).applyQuaternion(game.world.need(e, Transform).quaternion)
      }
      game.system('fixed', Order.fixed.logic, 'story', (dt) => {
        const player = game.world.first(Player, Transform)
        if (player !== undefined) {
          settleIn(player)
          const p = game.world.need(player, Transform).position
          story.places.movePlayer(p.x, p.z)
          const pressed =
            !story.busy && interaction.focus !== null && !interaction.focus.needsHold && game.input.consume(useAction, settings.buffer)
          interaction._tick(dt, player, lookOf(player), pressed, game.input.down(useAction))
        }
        story.update(dt)
      })

      game.saves.register({
        key: 'story',
        version: 1,
        save: () => ({ content: options.version ?? 1, story: story.save(), interaction: interaction.save() }),
        load: (d) => {
          const now = options.version ?? 1
          if (d.content > now)
            throw new Error(`This save comes from a newer version of the game (story version ${d.content}, and this one is ${now}).`)
          interaction.load(d.interaction)
          story.load(d.content < now && options.migrate ? options.migrate(d.story, d.content) : d.story)
        },
        reset: () => {
          interaction.reset()
          story.reset()
        },
      })

      if (options.begin ?? story.content.all('campaign').length > 0) {
        game.events.once('game:start', () => {
          if (!story.campaign.current) story.campaign.begin()
        })
      }
      // People who can be talked to get a prompt by themselves.
      game.world.onAdd(Actor, (e, a) => {
        const person = story.content.find('person', a.id)
        if (person && !game.world.has(e, Interactable)) {
          game.world.add(e, Interactable({ label: `Talk to ${story.nameOf(person.id)}`, talk: person.id, range: 2.8, height: 1.4 }))
        }
      })
    },
  }
}

/** Deaths and wounds reach the story through combat's events. */
function connectCombat(game: Game, story: Story) {
  game.events.on('combat:death', ({ entity }) => {
    const { world } = game
    if (world.has(entity, Player)) return
    const a = world.get(entity, Actor)
    if (!a) return
    if (story.content.has('person', a.id)) story.people.setAlive(a.id, false)
    else story.signal({ type: 'defeat', what: a.id, tags: a.tags, encounter: a.encounter || undefined })
  })
  game.events.on('combat:hit', ({ target, damage }) => {
    if (damage <= 0 || !game.world.has(target, Player)) return
    // Read by name, so the story works with any component that has these numbers.
    const c = game.world.inspect(target).Combatant as { hp: number; maxHp: number } | undefined
    if (c) story.director.stress((damage / c.maxHp) * 1.2 + (c.hp < c.maxHp * 0.25 ? 0.15 : 0))
  })
}

/**
 * Put the player where the story says: at the start, after a defeat, or after
 * loading. If there is no player yet, they're put there when they appear, which
 * is what the returned function is for.
 */
function placePlayer(game: Game): (player: Entity) => void {
  let waiting: { x: number; z: number } | null = null
  const put = (e: Entity, x: number, z: number) => {
    const t = game.world.need(e, Transform)
    const y = neighbor(game, 'land')?.heightAt?.(x, z) ?? t.position.y
    // Movement also has to forget what the body was in the middle of.
    const movement = 'Motor' in game.world.inspect(e) ? neighbor(game, 'movement') : undefined
    if (movement) movement.place(e, x, y, z)
    else teleport(t, x, y, z)
  }
  game.events.on('story:respawn', ({ x, z, why }) => {
    const e = game.world.first(Player, Transform)
    waiting = e === undefined ? { x, z } : null
    if (e === undefined) return
    const p = game.world.need(e, Transform).position
    if (why !== 'load' || hypot(p.x - x, p.z - z) > 0.5) put(e, x, z)
  })
  return (player) => {
    if (waiting) put(player, waiting.x, waiting.z)
    waiting = null
  }
}

/** The parts of other services that the story uses when they're there, so it doesn't depend on their packages. */
interface Neighbors {
  land: { frame?: { toWorld(lat: number, lon: number): { x: number; z: number } }; heightAt?(x: number, z: number): number }
  movement: { place(e: Entity, x: number, y: number, z: number): void }
}
const neighbor = <K extends keyof Neighbors>(game: Game, name: K) =>
  (game as unknown as { maybe(name: string): Neighbors[K] | undefined }).maybe(name)

export const lookAlong = (yaw: number): Look => yawToDir(yaw)

declare module '@gf/core' {
  interface ServiceMap {
    story: StoryService
  }
}
