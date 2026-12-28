import { type Entity, type Game, Order, Player, Transform } from '@gf/core'
import { Actor, type Passerby } from '@gf/story'
import type { Townsfolk } from '../townsfolk.ts'
import { Every } from './live.ts'

/** Meters within which the player catches what someone says to them, what people say to each other, and what they shout after a fight. */
const EARSHOT = 9
const OVERHEAR = 6
const SHOUT = 30
/** Seconds between the end of a fight and the first word about it. */
const BREATH = 2.5

/**
 * Lets people say what was written for them with `defineBarks`, whenever the
 * AI has them speak up: when they greet the player, watch magic, or run. Now
 * and then someone close by remarks on the weather, or on nothing much. After
 * a fight is won, whoever is nearest has a word about it.
 */
export function bindChatter(game: Game, folk: Townsfolk | null): void {
  const story = game.maybe('story')
  const ai = game.maybe('ai')
  if (!story || !ai) return
  const { world, events } = game
  const speaker = (e: Entity): string | Passerby | null => {
    const id = world.get(e, Actor)?.id
    if (id && story.content.has('person', id)) return id
    return folk?.speaker(e) ?? null
  }
  const away = (e: Entity) => {
    const me = world.first(Player, Transform)
    const [a, b] = [world.get(e, Transform)?.position, me === undefined ? undefined : world.get(me, Transform)?.position]
    return a && b ? a.distanceTo(b) : Number.POSITIVE_INFINITY
  }
  /** One voice at a time is enough. */
  let quiet = 0

  events.on('ai:bark', ({ entity, line }) => {
    if (story.busy || game.time.elapsed < quiet) return
    const who = speaker(entity)
    if (!who || away(entity) > (line === 'chat' ? OVERHEAR : EARSHOT)) return
    const said = story.barks.say(who, line)
    if (said) quiet = game.time.elapsed + said.seconds + (line === 'chat' ? 5 : 1)
  })

  events.on('story:encounter', ({ change }) => {
    if (change === 'won') game.timeline.after(BREATH, () => cheer())
  })
  const cheer = () => {
    if (story.busy) return
    const near = ai.life.people.filter((m) => !m.dead && !m.asleep && away(m.entity) < SHOUT)
    near.sort((a, b) => away(a.entity) - away(b.entity))
    for (const m of near) {
      const who = speaker(m.entity)
      const said = who && story.barks.say(who, 'victory', true)
      if (!said) continue
      quiet = game.time.elapsed + said.seconds + 4
      return
    }
  }

  const now = new Every(4, 6)
  game.system('fixed', Order.fixed.logic + 30, 'kit:chatter', (dt) => {
    if (!now.due(dt) || story.busy || game.time.elapsed < quiet) return
    const near = ai.life.people.filter(
      (m) => !m.dead && !m.asleep && m.mood === 'calm' && m.recall('chat') === undefined && away(m.entity) < OVERHEAR,
    )
    for (const m of near) {
      const who = speaker(m.entity)
      if (!who || !m.rng.chance(0.3)) continue
      const said = story.barks.say(who, story.clock.weather) ?? story.barks.say(who, 'idle')
      if (!said) continue
      quiet = game.time.elapsed + said.seconds + 8
      return
    }
  })
}
