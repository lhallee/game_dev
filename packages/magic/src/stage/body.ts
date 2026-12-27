import { clamp, type Entity } from '@gf/core'
import type { Cast } from '../cast/cast.ts'
import type { Magic } from '../cast/service.ts'
import { Ward } from '../cast/ward.ts'
import { schoolOf } from './schools.ts'

/** What a caster's body should be doing right now. */
export interface BodyCue {
  /** Name of an animation clip. */
  clip: string
  /** Seconds into it. */
  time: number
  /** Seconds to blend in from whatever was showing before. */
  blend: number
  /** Changes when a new motion starts. */
  key: string
}

/** Looks up a clip: how long it is, and when the spell leaves the hand. Null if there's no such clip. */
export type ClipInfo = (name: string) => { length: number; release?: number } | null

/**
 * Which clip a caster's body should play, and how far into it. A release clip
 * starts early, so that its release frame lands on the very step the spell
 * goes off. Returns null when nothing is being cast.
 *
 *   const cue = castBody(magic, wizard, (name) => clipInfo(name), 'staff')
 *   if (cue) clip(cue.clip).sample(cue.time, pose)
 *
 * With a staff, `cast-point` becomes `staff-point` where there is one. With
 * anything else in the right hand, the left hand casts: `cast-point~`.
 */
export function castBody(magic: Magic, e: Entity, info: ClipInfo, holding: 'nothing' | 'staff' | 'weapon' = 'nothing'): BodyCue | null {
  const c = magic.casts.get(e)
  const named = (name: string) => {
    if (holding === 'nothing') return name
    const staff = name.replace(/^cast-/, 'staff-')
    return holding === 'staff' && info(staff) ? staff : `${name}~`
  }
  // A raised ward is held up for as long as it stands.
  const ward = magic.constructs.find((x) => x instanceof Ward && x.owner === e && !x.done && !x.o.fixed)
  if (ward) return { clip: named('cast-ward'), time: ward.age, blend: 0.06, key: `ward${ward.cast.id}` }
  if (!c) return null

  const poses = { ...schoolOf(c.spell.school).pose, ...c.spell.pose }
  const go = named(poses.release ?? 'cast-point')
  const lead = info(go)?.release ?? info(go.replace(/~$/, ''))?.release ?? 0
  if (c.phase === 'channel') return { clip: named(poses.channel ?? 'cast-channel'), time: c.time, blend: 0.12, key: `channel${c.id}` }
  if (c.phase === 'recover' || c.phase === 'release') {
    // Its body never saw this coming, so it starts just before the release.
    const early = c.spell.timing.gather + (c.spell.timing.hold ?? 0)
    return { clip: go, time: lead + c.time, blend: early < 0.1 ? 0.04 : 0.09, key: `go${c.id}` }
  }
  const left = untilRelease(c)
  if (left <= lead) return { clip: go, time: clamp(lead - left, 0, lead), blend: 0.12, key: `go${c.id}` }
  const phase = c.phase === 'hold' ? 'hold' : 'gather'
  return { clip: named(poses[phase] ?? 'cast-gather'), time: c.time, blend: phase === 'gather' ? 0.18 : 0.12, key: `${phase}${c.id}` }
}

/** Seconds until it goes off by itself, or Infinity while it's up to the caster. */
export function untilRelease(c: Cast): number {
  const { style, timing } = c.spell
  const hold = timing.hold ?? 0
  if (c.phase === 'hold') return Math.max(0, hold - c.time)
  if (c.phase !== 'gather') return 0
  if ((style.kind === 'grow' || style.kind === 'charge') && !c.letGo) return Number.POSITIVE_INFINITY
  const build = style.kind === 'ritual' ? style.stages.reduce((a, b) => a + b, 0) : 0
  return Math.max(0, timing.gather + build - c.time) / c.mods.haste + hold
}
