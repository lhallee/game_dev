import { type Game, hypot, Player, Transform } from '@gf/core'
import { bossIntro, type ShotPlay } from '@gf/movement'
import { FILM_BAR } from '@gf/ui'
import type { Bodies } from '../bodies.ts'

/**
 * Gives a boss its entrance and its fall: the camera climbs its body, its name
 * appears, and the last blow lands slowly. The fight itself decides when, and
 * how long it takes.
 */
export function bindBosses(game: Game, bodies: Bodies): void {
  const { events, world } = game
  const { screens } = game.service('ui')
  let show: ShotPlay | null = null

  const end = () => {
    if (!show) return
    const playing = show
    show = null
    playing.stop()
    screens.close('cutscene')
    const me = world.first(Player, Transform)
    if (me !== undefined) bodies.release(me)
  }

  events.on('boss:moment', (m) => {
    if (m.moment === 'intro') {
      const camera = game.maybe('camera')
      // A pair of bosses walks in together, and one camera is enough for both.
      if (!camera || show || m.seconds < 1.2) return
      const me = world.first(Player, Transform)
      if (me !== undefined) bodies.borrow(me)
      void screens.open('cutscene', {
        skippable: true,
        onSkip: () => {
          m.fight.skip()
          end()
        },
      })
      const { boss } = m
      const { name, title, radius, height, parts = [] } = boss.def
      const mine = bossIntro(camera, m.entity, {
        seconds: m.seconds,
        reveal: (player) => void screens.open('boss-intro', { name, title, side: player === 'left' ? 'right' : 'left' }),
        reach: Math.max(radius, ...parts.map((p) => hypot(p.at[0], p.at[2]) + p.radius)),
        head: parts.some((p) => p.id === 'head') ? () => boss.toWorld(boss.part('head').at) : undefined,
        // Horns and crests rise above anything you can hit.
        top: Math.max(height, ...parts.map((p) => p.at[1] + (p.height ?? 2 * p.radius) / 2)) * 1.17,
        bars: FILM_BAR,
      })
      show = mine
      void mine.done.then(() => {
        if (show === mine) end()
      })
    } else if (m.moment === 'defeat') {
      game.time.slowMo(1.1, 0.2)
      game.maybe('render')?.fx.flash(0.5, 0.35)
    } else if (m.moment === 'start' || m.moment === 'lost' || m.moment === 'reset') end()
  })
  events.on('game:load', end)
}
