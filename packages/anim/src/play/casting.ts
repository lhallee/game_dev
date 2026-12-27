import { clamp } from '@gf/core'
import type { Vector3 } from 'three'
import { findClip } from '../clip/clip.ts'
import type { CastCue } from './performer.ts'

/** The parts of a spell being cast that a body shows. `@gf/magic` has these on `magic.casts`. */
export interface CastLike {
  id: number
  phase: 'gather' | 'hold' | 'release' | 'channel' | 'recover'
  time: number
  letGo: boolean
  spell: {
    pose?: Partial<Record<'gather' | 'hold' | 'release' | 'channel' | 'recover', string>>
    timing: { gather: number; hold?: number }
    style: { kind: string; stages?: readonly number[] }
  }
  mods: { haste: number }
  direction: Vector3
  target: number | null
}
/** A shield of magic held up in front of its owner. */
export interface WardLike {
  kind: string
  owner: number
  age: number
  done: boolean
  o?: { fixed?: boolean }
  cast: { id: number }
}

/** Seconds until a spell goes off by itself. Infinity while that is up to the caster. */
export function untilRelease(c: CastLike): number {
  const { style, timing } = c.spell
  const hold = timing.hold ?? 0
  if (c.phase === 'hold') return Math.max(0, hold - c.time)
  if (c.phase !== 'gather') return 0
  if ((style.kind === 'grow' || style.kind === 'charge') && !c.letGo) return Number.POSITIVE_INFINITY
  const build = style.kind === 'ritual' ? (style.stages ?? []).reduce((a, b) => a + b, 0) : 0
  return Math.max(0, timing.gather + build - c.time) / c.mods.haste + hold
}

/**
 * What a caster's body should be doing. The clip for the release starts early,
 * so that the moment the magic leaves the hand is the moment it appears.
 * With a staff in hand, `cast-point` becomes `staff-point`; with anything else
 * in the right hand, the left one casts.
 */
export function castCue(c: CastLike | undefined, ward: WardLike | undefined, holding: 'nothing' | 'staff' | 'weapon'): CastCue | null {
  const named = (name: string) => {
    if (holding === 'nothing') return name
    const staff = name.replace(/^cast-/, 'staff-')
    return holding === 'staff' && findClip(staff) ? staff : `${name}~`
  }
  if (ward) return { clip: named('cast-ward'), time: ward.age, blend: 0.06, key: `ward${ward.cast.id}` }
  if (!c) return null
  const pose = c.spell.pose ?? {}
  const go = named(pose.release ?? 'cast-point')
  const lead = findClip(go)?.markers.release ?? 0
  if (c.phase === 'channel') return { clip: named(pose.channel ?? 'cast-channel'), time: c.time, blend: 0.12, key: `channel${c.id}` }
  if (c.phase === 'recover' || c.phase === 'release') {
    // Instant spells never warned the body, so it catches up quickly.
    const early = c.spell.timing.gather + (c.spell.timing.hold ?? 0)
    return { clip: go, time: lead + c.time, blend: early < 0.1 ? 0.04 : 0.09, key: `go${c.id}` }
  }
  const left = untilRelease(c)
  if (left <= lead) return { clip: go, time: clamp(lead - left, 0, lead), blend: 0.12, key: `go${c.id}` }
  const phase = c.phase === 'hold' ? 'hold' : 'gather'
  return { clip: named(pose[phase] ?? `cast-${phase}`), time: c.time, blend: phase === 'gather' ? 0.18 : 0.12, key: `${phase}${c.id}` }
}
