import { type GameModule, hypot, Order, Transform } from '@gf/core'
import { Motor } from './motor.ts'
import { MoveState } from './state.ts'

/** Ground soft enough to keep a mark. */
const SOFT = new Set(['grass', 'snow', 'sand', 'mud', 'dirt', 'leaves', 'ash', 'moss'])

/**
 * Optional: feet, landings, and slides press down the grass and snow they
 * touch. Marks go to `render.ground`, whose cells are half a meter wide, so
 * they read as trails. Pass extra surface names for ground of your own.
 */
export function footprintsModule(o: { surfaces?: string[] } = {}): GameModule {
  const soft = new Set([...SOFT, ...(o.surfaces ?? [])])
  return {
    name: 'footprints',
    needs: ['movement'],
    init(game) {
      const { world } = game
      const field = () => game.maybe('render')?.ground
      game.events.on('move', (e) => {
        if ((e.kind !== 'step' && e.kind !== 'land') || !soft.has(e.surface)) return
        const ground = field()
        const m = world.get(e.entity, Motor)
        if (!ground || !m || m.mode === 'climb' || m.mode === 'wallrun') return
        const size = m.radius / 0.32
        if (e.kind === 'land') {
          const hard = Math.min(1, e.speed / 20)
          ground.paint(e.at.x, e.at.z, (0.45 + hard) * size, { press: 0.35 + hard * 0.65, push: 'out' }, 0.3)
          return
        }
        const side = ((world.get(e.entity, MoveState)?.lastStep ?? 0) % 2 === 0 ? -0.13 : 0.13) * size
        const x = e.at.x + Math.cos(m.yaw) * side
        const z = e.at.z - Math.sin(m.yaw) * side
        ground.paint(x, z, 0.42 * size, { press: 0.4, push: heading(m.velocity.x, m.velocity.z) }, 0.3)
      })
      // A slide plows one long track.
      game.system('fixed', Order.fixed.movement + 1, 'footprints:slides', () => {
        const ground = field()
        if (!ground) return
        world.each([Motor, Transform], (_e, m, t) => {
          if (m.mode !== 'slide' || !soft.has(m.groundSurface)) return
          ground.paint(t.position.x, t.position.z, 0.5 * (m.radius / 0.32), { press: 0.3, push: heading(m.velocity.x, m.velocity.z) }, 0.3)
        })
      })
    },
  }
}

function heading(x: number, z: number): [number, number] {
  const speed = hypot(x, z)
  // Slow feet press straight down. Fast ones drag the grass along.
  const lean = Math.min(0.9, speed * 0.1) / Math.max(speed, 1e-3)
  return [x * lean, z * lean]
}
