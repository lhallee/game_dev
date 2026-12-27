import { clamp, damp, type Game, Order } from '@gf/core'
import type { Effect, Shape, VfxService } from '@gf/vfx'
import type { BossFight } from '../bosses/fight.ts'
import { type CurtainOptions, curtain } from './curtain.ts'

/** The edge of a locked arena: a low rim of light that rises where someone comes close, so nobody runs into it blind. */
export class ArenaWalls {
  /** Palette of the wall. */
  palette = 'arcane'
  private readonly walls = new Map<BossFight, { fx: Effect; rim: Shape<CurtainOptions>; radius: number; near: number }>()

  constructor(game: Game, vfx: VfxService) {
    vfx.gpu?.batch(curtain)
    game.system('update', Order.update.vfx - 9, 'ai:walls', (dt) => {
      const { fights, crowd } = game.service('ai')
      for (const f of fights) {
        let w = this.walls.get(f)
        if (!f.locked) {
          w?.fx.stop(0.8)
          this.walls.delete(f)
          continue
        }
        if (!w) {
          const fx = vfx.spawn({ at: f.at, palette: this.palette, seconds: Number.POSITIVE_INFINITY, quiet: true })
          w = {
            fx,
            rim: fx.add(curtain, {
              form: 'ring',
              size: f.radius,
              height: 1,
              lean: -0.05,
              torn: 0.8,
              rise: 0.7,
              drift: 0.5,
              body: 0.15,
              enter: 1.2,
              exit: 0.8,
            } as CurtainOptions),
            radius: f.radius,
            near: 0,
          }
          this.walls.set(f, w)
        }
        let near = 0
        for (const p of crowd.players)
          near = Math.max(near, clamp(1 - (f.radius - Math.hypot(p.t.position.x - f.at.x, p.t.position.z - f.at.z)) / 5, 0, 1))
        w.near = damp(w.near, near, 4, dt)
        w.radius = damp(w.radius, f.radius, 9, dt)
        const { o } = w.rim
        o.size = w.radius
        o.height = 0.55 + w.near * 2.4
        o.glow = 0.35 + w.near * 0.7
        o.body = 0.1 + w.near * 0.2
      }
      for (const [f, w] of this.walls)
        if (!fights.includes(f)) {
          w.fx.stop(0.5)
          this.walls.delete(f)
        }
    })
  }
}
