import { clamp, damp, type Game, hypot, Order } from '@gf/core'
import type { Effect, Shape, VfxService } from '@gf/vfx'
import type { Fenced } from '../bosses/fence.ts'
import { type CurtainOptions, curtain } from './curtain.ts'

/** The edge of a locked arena: a low rim of light that rises next to whoever comes close, so nobody runs into it blind. */
export class ArenaWalls {
  /** Palette of the wall. */
  palette = 'arcane'
  private readonly walls = new Map<Fenced, { fx: Effect; rim: Shape<CurtainOptions>; radius: number; toward: [number, number] }>()

  constructor(game: Game, vfx: VfxService) {
    vfx.gpu?.batch(curtain)
    game.system('update', Order.update.vfx - 9, 'ai:walls', (dt) => {
      const { fights, fences, crowd } = game.service('ai')
      for (const f of [...fights, ...fences]) {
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
              height: 3,
              rest: 0.5,
              inside: true,
              lean: -0.05,
              torn: 0.8,
              rise: 0.7,
              drift: 0.5,
              body: 0.15,
              glow: 0.5,
              enter: 1.2,
              exit: 0.8,
            } as CurtainOptions),
            radius: f.radius,
            toward: [0, 0],
          }
          this.walls.set(f, w)
        }
        let [near, x, z] = [0, 0, 0]
        for (const p of crowd.players) {
          const [dx, dz] = [p.t.position.x - f.at.x, p.t.position.z - f.at.z]
          const d = hypot(dx, dz)
          const n = clamp(1 - (f.radius - d) / 6, 0, 1)
          if (n > near) [near, x, z] = [n, dx / d, dz / d]
        }
        w.toward[0] = damp(w.toward[0], x * near, 6, dt)
        w.toward[1] = damp(w.toward[1], z * near, 6, dt)
        w.radius = damp(w.radius, f.radius, 9, dt)
        const { o } = w.rim
        o.size = w.radius
        o.toward = w.toward
      }
      for (const [f, w] of this.walls)
        if (!fences.has(f as never) && !fights.includes(f as never)) {
          w.fx.stop(0.5)
          this.walls.delete(f)
        }
    })
  }
}
