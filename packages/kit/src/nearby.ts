import { type Game, hypot, Order, Player, Transform } from '@gf/core'
import { sketchProp, type TownPlan, type Towns } from '@gf/world'
import { Every } from './bind/live.ts'

/** Meters around the player within which settlements are known. */
const REACH = 260

/** The settlements around the player, whether the story knows them or not. */
export class Nearby {
  plans: readonly TownPlan[] = []
  /** Everything on the streets that gives light at night. */
  lamps: readonly { x: number; z: number }[] = []
  /** Where to look while there is no player, as behind the title. */
  around: { x: number; z: number } | null = null
  /** Told whenever the player gets near another settlement. What it returns is waited for. */
  readonly onChange: ((plans: readonly TownPlan[]) => Promise<void> | undefined)[] = []
  private readonly game: Game
  private readonly often = new Every(1)
  private asked = { x: Number.POSITIVE_INFINITY, z: 0 }

  constructor(game: Game) {
    this.game = game
    if (!this.towns) return
    game.system('fixed', Order.fixed.logic + 22, 'kit:nearby', (dt) => {
      if (!this.often.due(dt)) return
      const { here } = this
      if (here && hypot(here.x - this.asked.x, here.z - this.asked.z) > 60) void this.learn(here.x, here.z)
    })
  }
  private get towns(): Towns | undefined {
    return (this.game.service('land').source as { towns?: Towns }).towns
  }

  get here(): { x: number; z: number } | null {
    const me = this.game.world.first(Player, Transform)
    return me === undefined ? this.around : this.game.world.need(me, Transform).position
  }

  /** Find out what is built around a point. */
  async learn(x: number, z: number): Promise<void> {
    const { towns } = this
    if (!towns) return
    const mine = (this.asked = { x, z })
    const plans = await towns.near(x - REACH, z - REACH, x + REACH, z + REACH)
    if (mine !== this.asked) return
    const same = plans.length === this.plans.length && plans.every((p) => this.plans.includes(p))
    if (same) return
    this.plans = plans
    this.lamps = plans.flatMap((p) => p.props.filter((q) => sketchProp(q).anchors.some((a) => a.kind === 'light')))
    await Promise.all(this.onChange.map((tell) => tell(plans)))
  }
}
