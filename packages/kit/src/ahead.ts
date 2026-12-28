import { bosses } from '@gf/ai'
import { type Game, hypot, Order, Player, Transform, tune } from '@gf/core'
import { Every } from './bind/live.ts'
import { foeNamed } from './check.ts'

export const aheadTuning = tune('kit.ahead', {
  /** Get ready for fights this close to the player, in meters. */
  reach: 320,
})

/**
 * Prepares what a fight needs before the player gets there: bodies, their
 * shaders, and the music. Otherwise the first glimpse of a new enemy would
 * come with a stutter.
 */
export class Ahead {
  private readonly game: Game
  private readonly every = new Every(1.5)
  private readonly ready = new Set<string>()
  /** Bodies are made one after another, so walking stays smooth meanwhile. */
  private queue = Promise.resolve()

  constructor(game: Game) {
    this.game = game
    if (!game.maybe('render')) return
    game.system('update', Order.update.logic + 40, 'kit:ahead', (dt) => {
      if (game.time.paused || !this.every.due(dt)) return
      const me = game.world.first(Player, Transform)
      if (me === undefined) return
      const { x, z } = game.world.need(me, Transform).position
      const looks = this.looksNear(x, z)
      if (looks.length) this.queue = this.queue.then(() => this.prepare(looks))
      this.tune(x, z)
    })
  }

  /** Everyone who may attack near a spot, by id. */
  private foesNear(x: number, z: number): string[] {
    const { content, places } = this.game.service('story')
    const out = new Set<string>()
    for (const e of content.all('encounter')) {
      const at = places.positionOf(e.at)
      if (hypot(at.x - x, at.z - z) > aheadTuning.reach) continue
      for (const w of e.waves) for (const id of Object.keys(w.spawn)) out.add(id)
    }
    return [...out]
  }
  /** Bodies that will be needed near a spot and haven't been made yet. */
  looksNear(x: number, z: number): string[] {
    const anim = this.game.maybe('anim')
    const looks = this.foesNear(x, z).map((id) => foeNamed(id)?.look)
    return [...new Set(looks)].filter((l): l is string => !!l && !this.ready.has(l) && anim?.has(l) === true)
  }

  async prepare(looks: readonly string[]): Promise<void> {
    const fresh = looks.filter((l) => !this.ready.has(l))
    for (const l of fresh) this.ready.add(l)
    await this.game.maybe('anim')?.prepare(fresh)
  }

  /** Battle music for wherever the player is. */
  private tune(x: number, z: number) {
    const music = this.game.maybe('audio')?.music
    const score = music?.score
    if (!music || !score) return
    const moods = this.foesNear(x, z).some((id) => bosses.has(id)) ? (['combat', 'boss1'] as const) : (['combat'] as const)
    const wanted = moods.filter((m) => !this.ready.has(`${score}/${m}`))
    if (!wanted.length) return
    for (const m of wanted) this.ready.add(`${score}/${m}`)
    void music.prepare(score, wanted)
  }
}
