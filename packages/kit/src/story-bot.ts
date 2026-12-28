import { Combatant } from '@gf/combat'
import { Transform } from '@gf/core'
import { Vector3 } from 'three'
import type { Bot, Skill } from './playtest.ts'
import { entityOf } from './who.ts'

/** What the bot does when a conversation offers a choice. */
export type Chooser = 'first' | 'random'

/**
 * Plays the story the way a person who follows every marker would: listens,
 * answers, goes where the quest points, and fights what gets in the way. It
 * reports where the story stops giving directions, which is the most common
 * way for a quest to break.
 *
 * Returns true if the story reached an ending.
 */
export async function followStory(
  bot: Bot,
  o: { minutes?: number; skill?: Skill; choose?: Chooser; spells?: boolean } = {},
): Promise<boolean> {
  const { minutes = 20, skill = 'average', choose = 'random', spells = true } = o
  const { game, report } = bot
  const story = game.service('story')
  const { menus, screens } = game.service('ui')
  const end = report.seconds + minutes * 60
  /** Seconds since anything in the story changed. */
  let idle = 0
  let since = report.seconds
  let retries = 0
  /** When the bot last talked to someone without a reason, so it asks around before it asks the same person again. */
  const asked = new Map<string, number>()
  const changed = () => {
    since = report.seconds
    asked.clear()
  }
  const off = [
    game.events.on('story:quest', ({ quest, change, view }) => {
      const now = view?.objectives.find((x) => !x.done)
      if (change !== 'progress') bot.note(`quest ${quest}: ${change}${now ? ` (${now.text})` : ''}`)
      report.stats.questsDone = (report.stats.questsDone ?? 0) + (change === 'done' ? 1 : 0)
      changed()
    }),
    game.events.on('story:beat', (b) => {
      changed()
      if (b.change !== 'start') return
      bot.note(`${b.part.kind} "${b.part.name || b.part.id}" begins`)
      if (b.part.kind === 'beat') bot.shotIn(4, `beat ${b.part.id}`)
      if (b.part.kind === 'beat') report.stats.beats = (report.stats.beats ?? 0) + 1
    }),
    game.events.on('story:encounter', ({ encounter, change }) => {
      bot.note(`fight ${encounter}: ${change}`)
      changed()
      if (change !== 'start') return
      bot.shotIn(3, `fight ${encounter}`)
      bot.shotIn(14, `fight ${encounter} later`)
    }),
    game.events.on('story:scene', ({ scene, change }) => {
      if (change === 'start') bot.shotIn(0.9, `scene ${scene}`)
    }),
    game.events.on('story:dialogue', ({ view }) => {
      if (view) bot.shotIn(0.3, `talk ${view.dialogue}`)
    }),
  ]
  const pick = <T extends { available: boolean; seen: boolean; index: number }>(all: readonly T[]) => {
    const open = all.filter((c) => c.available)
    const fresh = open.filter((c) => !c.seen)
    const from = fresh.length ? fresh : open
    return from.length ? (choose === 'first' ? from[0] : bot.rng.pick(from)).index : -1
  }

  try {
    while (report.seconds < end) {
      if (story.campaign.ended) {
        bot.note(`ending: ${story.campaign.ended}`)
        report.stats.minutesToEnd = Math.round((report.seconds / 60) * 10) / 10
        return true
      }
      // --- fallen ---
      const me = bot.player
      if (me === undefined || game.world.get(me, Combatant)?.dead || screens.isOpen('death')) {
        const back = await bot.until(() => screens.isOpen('death'), 12)
        if (!back) bot.blocker('The player died and no way to continue was offered')
        if (!back || ++retries > 12) {
          if (retries > 12) bot.problem('Died more than twelve times. The fight before this may be too hard, even for a decent player')
          return false
        }
        menus.death.actions.choose('retry')
        await bot.wait(2)
        changed()
        continue
      }
      // --- talk ---
      const scene = story.scenes.view
      const talk = story.dialogue.view
      if (scene?.choices.length) {
        story.scenes.choose(Math.max(0, pick(scene.choices)))
        await bot.wait(0.3)
        continue
      }
      if (story.scenes.playing) {
        // Watch for a moment, so anything that breaks while it plays is seen, then move on.
        await bot.wait(1.2)
        story.scenes.skip()
        await bot.wait(0.3)
        since = report.seconds
        continue
      }
      if (talk) {
        if (talk.choices.length) {
          const i = pick(talk.choices)
          if (i < 0) {
            bot.blocker(`Every answer in "${talk.dialogue}" is locked, so the conversation can't go on`)
            return false
          }
          story.dialogue.choose(i)
        } else story.dialogue.next()
        await bot.wait(0.4)
        since = report.seconds
        continue
      }
      // --- fight ---
      if (bot.enemies(26).length || story.encounters.active.length) {
        if (bot.enemies(60).length) {
          const before = report.stats.damageDealt ?? 0
          await bot.fight({ seconds: 25, skill, radius: 60, spells })
          // As long as the bot does harm, the fight is going somewhere.
          if ((report.stats.damageDealt ?? 0) > before) since = report.seconds
          continue
        }
        // More may be on their way.
        await bot.wait(0.5)
      }
      // --- go ---
      idle = report.seconds - since
      if (idle > 150) {
        const quest = story.quests.tracked
        bot.blocker(`Stuck: nothing in the story moved for two and a half minutes${quest ? `, while "${quest}" was tracked` : ''}`)
        return false
      }
      const goal = story.quests.markers().find((m) => !m.optional) ?? story.quests.markers()[0]
      if (goal) {
        const p = bot.position
        const within = goal.radius > 0 ? Math.max(3, goal.radius * 0.3) : 2.2
        if (Math.hypot(goal.x - p.x, goal.z - p.z) > within) {
          // In short legs, so a fight or a scene on the way gets the bot's attention.
          await bot.goTo(goal, { within, timeout: 5, quiet: true })
          continue
        }
        if (goal.person) {
          await converse(bot, goal.person)
          continue
        }
        // Look around the area until whatever is hidden there turns up.
        const a = bot.rng.range(0, Math.PI * 2)
        const r = Math.max(4, goal.radius * 0.7)
        await bot.goTo({ x: goal.x + Math.cos(a) * r, z: goal.z + Math.sin(a) * r }, { within: 2, timeout: 5, quiet: true })
        continue
      }
      // No marker: ask around, the way a player would.
      const next = nearestPerson(bot, (id) => report.seconds - (asked.get(id) ?? -99) > 25)
      if (!next) {
        await bot.wait(1)
        continue
      }
      const at = story.people.position(next) as { x: number; z: number }
      const p = bot.position
      if (Math.hypot(at.x - p.x, at.z - p.z) > 2.4) await bot.goTo(at, { within: 2.2, timeout: 5, quiet: true })
      else {
        asked.set(next, report.seconds)
        await converse(bot, next)
      }
    }
    bot.note(`The story wasn't finished after ${minutes} minutes`)
    return false
  } finally {
    for (const stop of off) stop()
    bot.stop()
  }
}

/** Walk up to someone, look at them, and press the button. */
async function converse(bot: Bot, id: string) {
  const { game } = bot
  const story = game.service('story')
  const e = entityOf(game, id)
  if (e === undefined) {
    bot.problem(`"${id}" should be here, but there is nobody to talk to`)
    await bot.wait(2)
    return
  }
  const at = game.world.need(e, Transform).position
  for (let i = 0; i < 12 && !story.busy; i++) {
    if (bot.position.distanceTo(at) > 2.4) await bot.goTo(at, { within: 1.8, timeout: 3, quiet: true })
    bot.aim(new Vector3(at.x, at.y + 1.4, at.z), 0.6)
    bot.steer(at, 0.4)
    await bot.wait(0.1)
    bot.stop()
    await bot.press('interact', 0.08)
    await bot.wait(0.2)
  }
  if (!story.busy && story.dialogue.available(id))
    bot.problem(`"${id}" has something to say, but pressing the button next to them does nothing`)
}

function nearestPerson(bot: Bot, fits: (id: string) => boolean): string | null {
  const story = bot.game.service('story')
  const p = bot.position
  let best: string | null = null
  let near = 400
  for (const { id } of story.content.all('person')) {
    const at = story.people.position(id)
    if (!at || !fits(id) || !story.people.state(id).alive || !story.dialogue.available(id)) continue
    const d = Math.hypot(at.x - p.x, at.z - p.z)
    if (d < near) {
      near = d
      best = id
    }
  }
  return best
}
