import { clamp, smoothstep } from '@gf/core/math/scalar'
import { fromDb } from '../synth/dsp.ts'
import { findInstrument, type Instrument, zones } from './instruments.ts'
import type { Mood, MoodDef, ScoreDef } from './score.ts'

/** Rules for turning written notes into sound, shared by the live player and the offline renderer. */

/** How loud a note is for how hard it's played. */
export const touchGain = (velocity: number) => velocity ** 1.5

/** Softer playing is darker. Returns a low-pass frequency in Hz, or 0 for none. */
export function touchCutoff(i: Instrument, velocity: number): number {
  if (!i.tone) return 0
  const [soft, loud] = i.tone
  return soft * (loud / soft) ** clamp(velocity * 1.15 - 0.1, 0, 1)
}

/** How loud each mood should be at an intensity of 0.6, in LUFS. */
export const moodLevels: Record<Mood, number> = {
  explore: -24,
  home: -24,
  wonder: -24.5,
  sorrow: -25,
  tension: -26.5,
  combat: -19.5,
  boss1: -19,
  boss2: -18.5,
  boss3: -18,
  victory: -20.5,
}

/** How much is heard of something that comes in between two intensities, 0..1. */
export const entrance = (from: number, full: number, intensity: number) =>
  full <= from ? (intensity >= from ? 1 : 0) : smoothstep(from, full, intensity)

/** How present a part is at this intensity, 0..1. */
export function presence(def: MoodDef, part: string, intensity: number): number {
  const range = def.parts[part]
  return range ? entrance(range[0], range[1], intensity) : 0
}

export const partGain = (s: ScoreDef, def: MoodDef, part: string) => fromDb((s.parts[part].gain ?? 0) + (s.level ?? 0) + (def.level ?? 0))

const zoneCache = new Map<Instrument, number[]>()
/** The rendered note closest to the one wanted. */
export function zoneFor(i: Instrument, midi: number, ready?: (note: number) => boolean): number | null {
  let list = zoneCache.get(i)
  if (!list) {
    list = zones(i)
    zoneCache.set(i, list)
  }
  let best: number | null = null
  for (const z of list) if ((best === null || Math.abs(z - midi) < Math.abs(best - midi)) && (!ready || ready(z))) best = z
  return best
}

/** Every rendered note these parts could need, so they can be made ahead of time. */
export function notesNeeded(
  s: ScoreDef,
  events: readonly { part: string; midi: number; drum?: string }[],
): { instruments: Map<Instrument, Set<number>>; drums: Set<string> } {
  const instruments = new Map<Instrument, Set<number>>()
  const drums = new Set<string>()
  for (const e of events) {
    if (e.drum) {
      drums.add(`drum/${e.drum}`)
      continue
    }
    const i = findInstrument(s.parts[e.part].instrument)
    const z = zoneFor(i, e.midi)
    if (z === null) continue
    if (!instruments.has(i)) instruments.set(i, new Set())
    instruments.get(i)?.add(z)
  }
  return { instruments, drums }
}
