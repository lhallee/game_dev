import { bosses, Enemy, enemies } from '@gf/ai'
import type {} from '@gf/ai/view'
import { Combatant } from '@gf/combat'
import { type Entity, type Game, Player, Transform, tune } from '@gf/core'

export const fallenTuning = tune('kit.fallen', {
  /** Seconds a fallen enemy lies there before it fades. 0 leaves everyone where they fell. */
  lie: 3,
  /** Seconds it takes to fade. */
  fade: 1.3,
  /** Seconds a giant takes to go to pieces. */
  giant: 3,
})

/**
 * The fallen lie for a moment, burn away, and are gone. Works without a screen
 * too, or a long fight in a test would leave the world full of bodies.
 */
export function clearFallen(game: Game): void {
  const { world, events } = game
  const stillDead = (e: Entity) => world.exists(e) && world.get(e, Combatant)?.dead === true
  /** Bosses stay until the fight is really over, so nothing cuts their last scene short. */
  const bossesDown = new Set<Entity>()

  const lay = (e: Entity) => {
    game.timeline.after(fallenTuning.lie, () => {
      if (!stillDead(e)) return
      const kind = world.get(e, Enemy)?.kind ?? ''
      const how = (enemies.get(kind) ?? bosses.get(kind))?.death ?? 'fall'
      const at = world.get(e, Transform)?.viewPosition
      // Whoever burst or crumbled is already gone from sight.
      if (how === 'fall' && at) {
        const height = world.get(e, Combatant)?.height ?? 1.75
        game.maybe('vfx')?.play('death-dissolve', { at, palette: 'fire', quiet: true, scale: height / 1.95 })
        game.maybe('anim')?.of(e)?.fade(0, fallenTuning.fade, [1, 0.42, 0.12])
      }
      const seconds = how !== 'fall' && bosses.has(kind) ? fallenTuning.giant : fallenTuning.fade
      game.maybe('ai:view')?.leave(e, seconds)
      game.timeline.after(seconds, () => stillDead(e) && world.destroy(e))
    })
  }
  events.on('combat:death', ({ entity }) => {
    if (world.has(entity, Player) || fallenTuning.lie <= 0) return
    // A broken limb belongs to its boss, which may grow it back.
    if ((game.maybe('ai')?.ownerOf(entity) ?? entity) !== entity) return
    if (bosses.has(world.get(entity, Enemy)?.kind ?? '')) bossesDown.add(entity)
    else lay(entity)
  })
  events.on('boss:moment', ({ moment }) => {
    if (moment !== 'won') return
    for (const e of bossesDown) lay(e)
    bossesDown.clear()
  })
}
