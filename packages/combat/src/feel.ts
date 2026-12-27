import { Player, saturate, Transform, tune } from '@gf/core'
import type { Vector3 } from 'three'
import type { Combat } from './combat.ts'
import { Fighter } from './state.ts'
import { Combatant, type HitEvent } from './types.ts'

/** How hard impacts feel. `intensity` is the one to offer players; it scales everything below it. */
export const feel = tune('combat.feel', {
  intensity: 1,
  hitStop: 1,
  /** Hit stop at least this long, in seconds, stops the whole world. Shorter ones hold only the two fighters. */
  worldStop: 0.13,
  longest: 0.24,
  shake: 1,
  rumble: 1,
  slowMotion: 1,
})

/** Hit stop, camera shake and kicks, rumble, and slow motion, all answering the events of the fight. */
export function installFeel(combat: Combat): () => void {
  const { game } = combat
  const { events, time, world, input } = game
  const isPlayer = (e: number | null) => e !== null && world.has(e, Player)
  let lastKills: number[] = []

  const stopFor = (h: HitEvent) => {
    let s = h.spec.hitStop
    if (h.result === 'blocked') s *= 0.75
    else if (h.result === 'parried') s = Math.max(s * 1.4, 0.14)
    else if (h.result === 'killed') s *= 1.35
    if (h.critical) s *= 1.2
    return Math.min(feel.longest, s * feel.hitStop * feel.intensity)
  }

  /** Knock the view the way the blow went, so a cut to the left feels like one. */
  const punch = (d: Vector3, strength: number) => {
    const cam = game.maybe('camera')
    if (!cam || strength < 0.05) return
    const [cos, sin] = [Math.cos(cam.yaw), Math.sin(cam.yaw)]
    const right = d.x * cos - d.z * sin
    const ahead = -d.x * sin - d.z * cos
    const k = Math.min(1, strength * 1.4)
    events.emit('camera:kick', { yaw: -right * 1.5 * k, roll: -right * 1.3 * k, pitch: d.y * 2 * k, back: -ahead * 0.14 * k })
  }

  const off = [
    events.on('combat:hit', (h) => {
      if (h.result === 'dodged' || h.result === 'immune') return
      const mine = isPlayer(h.attacker) || isPlayer(h.target)
      const stop = stopFor(h)
      // Held in hand, a weapon stops with whatever it bites into. An archer doesn't.
      const inHand = h.attacker !== null && h.spec.tags.includes('melee')
      // A hair short, or rounding in the clock's countdown holds one frame too many.
      if (stop >= feel.worldStop && mine) time.hitStop(stop - 1e-3)
      else if (stop > 0) {
        combat.freeze(h.target, stop)
        if (inHand && h.attacker !== null) combat.freeze(h.attacker, stop)
      }

      const weight = h.spec.shake * (h.result === 'blocked' ? 0.7 : h.result === 'parried' ? 1.5 : h.result === 'killed' ? 1.3 : 1)
      const shake = saturate(weight * feel.shake * feel.intensity * (mine ? 1 : 0.4))
      if (shake > 0.02) events.emit('camera:shake', { strength: shake, seconds: 0.14 + shake * 0.3, at: h.at.clone() })
      if (mine) punch(h.direction, shake)
      if (mine) {
        const k = saturate((h.damage / 60 + weight) * feel.rumble * feel.intensity)
        input.rumble(isPlayer(h.target) ? k : k * 0.7, Math.min(1, k * 0.6 + 0.15), 0.06 + k * 0.16)
      }
    }),

    events.on('combat:perfectDodge', ({ entity }) => {
      if (isPlayer(entity) && feel.slowMotion > 0) time.slowMo(0.6 * feel.slowMotion, 0.3, { blendIn: 0.03, blendOut: 0.22 })
    }),

    events.on('combat:death', ({ entity, killer }) => {
      if (!isPlayer(killer) || killer === null) return
      lastKills = [...lastKills.filter((t) => time.elapsed - t < 20), time.elapsed]
      const at = world.get(killer, Transform)?.position
      if (!at || feel.slowMotion <= 0) return
      const others = combat.near(at, 24, (o) => o !== entity && world.has(o, Fighter) && combat.hostile(killer, o))
      // Save it for the end of a real fight: the last of a group, or someone tough.
      const tough = (world.get(entity, Combatant)?.maxHp ?? 0) >= 300
      if (others.length === 0 && (lastKills.length > 1 || tough)) time.slowMo(0.9 * feel.slowMotion, 0.26, { blendIn: 0.02, blendOut: 0.4 })
    }),
  ]
  return () => {
    for (const f of off) f()
  }
}
