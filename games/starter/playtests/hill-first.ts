import { defineScenario } from '@gf/kit/playtest'

/** Players wander. This one climbs the hill before anyone asks for it, and the story still has to work out. */
export default defineScenario({
  name: 'hill-first',
  about: 'Beats the Warden before talking to anyone, then finishes the story',
  async run(bot) {
    const story = bot.game.service('story')
    await bot.until(() => {
      if (story.scenes.playing) story.scenes.skip()
      return !story.busy
    }, 10)

    const hill = story.places.positionOf('bell-hill')
    const won = () => story.encounters.won.has('warden-fight')
    while (!won() && bot.report.seconds < 480) {
      if (bot.enemies(30).length) await bot.fight({ seconds: 30, skill: 'expert', radius: 60 })
      else await bot.goTo(hill, { within: 8, timeout: 5, sprint: true, quiet: true })
      await bot.wait(0.25)
    }
    if (!won()) return bot.problem('The Warden can’t be beaten before the quest asks for it')
    await bot.shot('nobody asked')

    if (!(await bot.story({ minutes: 10 }))) bot.problem('The story can’t be finished once the Warden is gone')
  },
})
