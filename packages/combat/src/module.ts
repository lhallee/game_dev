import { type GameModule, Order } from '@gf/core'
import { Combat } from './combat.ts'
import { landBlows } from './contacts.ts'
import { installFeel } from './feel.ts'
import { Hazards } from './hazards.ts'
import { playerControl } from './player.ts'
import { Fighter, Reaction, rules } from './state.ts'
import { stepStatus } from './status.ts'
import { Combatant } from './types.ts'
import { bodyOf } from './util.ts'

export interface CombatOptions {
  /** Hit stop, shake, rumble, and slow motion. Turn off to supply your own. */
  feel?: boolean
  /** Drive the entity marked `Player` from the input actions. */
  control?: boolean
}

/** Installs combat for every entity with a `Combatant`, and attacks for every one with a `Fighter`. */
export function combatModule(o: CombatOptions = {}): GameModule {
  const { feel = true, control = true } = o
  return {
    name: 'combat',
    needs: ['physics'],
    init(game) {
      const { world, events } = game
      const combat = new Combat(game)
      const hazards = new Hazards(combat)
      game.provide('combat', combat)

      const react = (e: number) => {
        if (!world.has(e, Reaction)) world.add(e, Reaction())
      }
      world.onAdd(Combatant, react)
      world.onAdd(Fighter, react)
      events.on('move', ({ entity, kind }) => {
        const r = world.get(entity, Reaction)
        const f = world.get(entity, Fighter)
        if (r && (kind === 'dash' || kind === 'dodge')) {
          r.sinceDodge = 0
          r.perfect = false
          const body = bodyOf(game, entity)
          r.image = body && { body: { ...body, at: body.at.clone() }, left: rules.perfectDodge }
        }
        if (f && kind === 'walljump') f.sinceWall = 0
      })
      // Magic depends on this package, so listen by name: starting a spell ends an attack that allows it.
      events.tap((name, p) => {
        if ((name as string) !== 'magic:cast') return
        const cast = p as { entity: number; phase: string }
        if (cast.phase === 'gather') combat.attacks.cancel(cast.entity, 'cast')
      })

      const { fixed } = Order
      game.system('fixed', fixed.intent - 50, 'combat hold', () => combat.reactions._hold())
      if (control) {
        const run = playerControl(combat)
        game.system('fixed', fixed.intent + 20, 'combat control', (dt) => run(dt))
      }
      game.system('fixed', fixed.ability, 'combat attacks', (dt) => combat.attacks._ability(dt))
      game.system('fixed', fixed.movement - 1, 'combat motion', (dt) => combat.reactions._before(dt))
      game.system('fixed', fixed.movement + 1, 'combat motion after', () => combat.reactions._after())
      game.system('fixed', fixed.contact, 'combat contact', (dt) => {
        landBlows(combat)
        combat.reactions._contact(dt)
        combat.projectiles._step(dt)
        hazards._step(dt)
      })
      // After everything else that can land a blow, so every clock counts whole steps.
      game.system('fixed', fixed.logic + 90, 'combat clocks', (dt) => {
        combat.attacks._tick(dt)
        combat.reactions._tick(dt)
        combat.crowd._step(dt)
        stepStatus(game, dt)
      })
      if (feel) installFeel(combat)
    },
  }
}
