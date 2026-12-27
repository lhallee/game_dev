import type { Entity } from '@gf/core'
import { Vector3 } from 'three'
import type { Mind } from '../brain/mind.ts'
import type { Option } from '../brain/script.ts'
import { type Being, radiusOf } from '../crowd.ts'

/** Awake, and with nothing to be afraid of. */
export const relaxed = (me: Mind) => me.mood !== 'alert' && me.mood !== 'searching' && !me.asleep && me.recall('danger') === undefined

/** The player who's about to walk into this character, if any. */
export function oncoming(me: Mind): Being | null {
  for (const b of me.ai.crowd.players) {
    const m = b.motor
    if (!m || b.body?.dead) continue
    const x = me.at.x - b.t.position.x
    const z = me.at.z - b.t.position.z
    const speed2 = m.velocity.x ** 2 + m.velocity.z ** 2
    if (speed2 < 1.2 || x * x + z * z > 64 || Math.abs(me.at.y - b.t.position.y) > 2) continue
    const t = (x * m.velocity.x + z * m.velocity.z) / speed2
    if (t < 0 || t > 0.9) continue
    if (Math.hypot(x - m.velocity.x * t, z - m.velocity.z * t) < radiusOf(b) + radiusOf(me.being) + 0.25) return b
  }
  return null
}

/** Step out of the player's way before they have to push past. */
export const makeWay = (): Option => ({
  id: 'make-way',
  score: 55,
  urgency: 1,
  when: (me) => !me.asleep && me.recall('seated') !== true && me.mood !== 'alert' && oncoming(me) !== null,
  *run(me) {
    const b = oncoming(me)
    const m = b?.motor
    if (!b || !m) return false
    // To whichever side is already closer to clear.
    const x = me.at.x - b.t.position.x
    const z = me.at.z - b.t.position.z
    const speed = Math.hypot(m.velocity.x, m.velocity.z) || 1
    const side = m.velocity.x * z - m.velocity.z * x >= 0 ? 1 : -1
    const end = me.now + 0.55
    while (me.now < end) {
      me.legs.lookAt(b.entity)
      me.legs.drift((-m.velocity.z / speed) * side || side, (m.velocity.x / speed) * side, 'walk')
      yield
    }
    me.legs.stand()
    if (me.rng.chance(0.2)) me.say('excuse', b.entity)
    yield 0.25
    me.legs.lookAt(null)
    return true
  },
})

export const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
