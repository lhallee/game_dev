import type { Entity, Game } from '@gf/core'
import { Combatant } from './types.ts'

/** How a status effect builds up and wears off. What it does is up to whoever listens for `combat:status`. */
export interface StatusRule {
  /** Seconds it lasts once buildup reaches 100. */
  seconds: number
  /** Buildup lost per second while it isn't active. */
  decay: number
}

export const statusRules = new Map<string, StatusRule>()
export const defineStatus = (name: string, rule: Partial<StatusRule> = {}) => statusRules.set(name, { seconds: 6, decay: 12, ...rule })

const fallback: StatusRule = { seconds: 6, decay: 12 }

/** Add buildup. At 100 the status takes hold, and buildup starts again from nothing once it ends. */
export function buildStatus(game: Game, e: Entity, status: string, amount: number) {
  const c = game.world.get(e, Combatant)
  if (!c || c.dead || c.protected || amount <= 0) return
  let s = c.status.get(status)
  if (!s) c.status.set(status, (s = { amount: 0, active: 0 }))
  if (s.active > 0) return
  s.amount += amount
  if (s.amount < 100) return
  s.amount = 0
  s.active = (statusRules.get(status) ?? fallback).seconds
  game.events.emit('combat:status', { entity: e, status, active: true })
}

/** End a status early, as a cure does. */
export function clearStatus(game: Game, e: Entity, status: string) {
  const c = game.world.get(e, Combatant)
  const s = c?.status.get(status)
  if (!c || !s) return
  c.status.delete(status)
  if (s.active > 0) game.events.emit('combat:status', { entity: e, status, active: false })
}

export function stepStatus(game: Game, dt: number) {
  game.world.each([Combatant], (e, c) => {
    if (c.status.size === 0) return
    for (const [name, s] of c.status) {
      if (s.active > 0) {
        s.active -= dt
        if (s.active <= 1e-6 || c.dead) clearStatus(game, e, name)
      } else {
        s.amount -= (statusRules.get(name) ?? fallback).decay * dt
        if (s.amount <= 0) c.status.delete(name)
      }
    }
  })
}
