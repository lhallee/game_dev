import { Combatant } from '@gf/combat'
import { clamp, type Entity, Transform } from '@gf/core'
import { combatFeel } from '@gf/kit/feel/index'
import type * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'

export interface CombatFxOptions {
  /** Color of a fighter's trails. */
  palette?: (e: Entity) => string
  /** Bodies to leave afterimages of and to dissolve. */
  bodies: () => { entity: Entity; person: { rig: { object: THREE.Object3D } } }[]
  /** Seconds a fallen enemy lies there before fading. 0 leaves them. */
  fade?: number
}

/** How a fight looks in every game, plus dust underfoot and a way for the fallen to leave. */
export function combatFx({ game }: DemoContext, o: CombatFxOptions) {
  const vfx = game.service('vfx')
  const { world, events } = game
  const bodyOf = (e: Entity) => o.bodies().find((b) => b.entity === e)?.person.rig.object
  combatFeel(game, { palette: o.palette, body: bodyOf })

  events.on('move', (m) => {
    if (m.kind === 'step' && m.speed > 4.5) vfx.play('dust-step', { at: m.at, quiet: true })
    else if (m.kind === 'jump') vfx.play('dust-jump', { at: m.at, quiet: true, scale: 0.8 })
    else if (m.kind === 'land' && m.speed > 5) vfx.play('dust-land', { at: m.at, quiet: true, scale: clamp(m.speed / 14, 0.5, 1.3) })
    else if (m.kind === 'slide') vfx.play('dust-slide', { at: m.at, attach: m.entity, seconds: 0.5, quiet: true })
    else if (m.kind === 'dodge' || m.kind === 'dash') vfx.play('dust-jump', { at: m.at, quiet: true })
  })

  const fade = o.fade ?? 2.6
  if (fade > 0)
    events.on('combat:death', ({ entity }) => {
      game.timeline.after(fade, () => {
        const body = bodyOf(entity)
        const t = world.exists(entity) ? world.get(entity, Transform) : undefined
        if (!body || !t || !world.get(entity, Combatant)?.dead) return
        vfx
          .play('death-dissolve', { at: t.position, palette: 'fire', quiet: true, scale: 0.9 })
          .dissolve(body, { seconds: 1.3, palette: 'fire', done: () => world.exists(entity) && world.destroy(entity) })
      })
    })
}
