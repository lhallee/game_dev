import type { Loudness } from '../synth/types.ts'

/**
 * Decides which sounds get to play. A battle can ask for hundreds at once;
 * ears can follow about a dozen and processors a few dozen.
 */

export interface VoiceClaim {
  name: string
  /** Higher wins. See `defaultPriority`. */
  priority: number
  /** How loud it would be right now, 0..1. */
  gain: number
  /** When it started, in seconds. */
  started: number
  /** Most copies of this name at once. */
  limit: number
}

export const defaultPriority: Record<Loudness, number> = { whisper: 1, soft: 2, normal: 4, loud: 6, huge: 8, ui: 9 }

/** Importance combines the sound's own priority with how loud it is. 6 dB counts as much as one step of priority. */
export const importance = (v: VoiceClaim) => v.priority + Math.log2(Math.max(1e-4, v.gain))

export interface Verdict {
  play: boolean
  /** Index of a voice to stop first, or -1. */
  steal: number
}

/**
 * May this sound play? If its name is already at its limit, the oldest copy
 * makes room. If every voice is busy, the least important one does, unless
 * the new sound matters even less.
 */
export function admit(active: readonly VoiceClaim[], next: VoiceClaim, max: number): Verdict {
  let same = 0
  let oldest = -1
  let least = -1
  let leastValue = Infinity
  active.forEach((v, i) => {
    if (v.name === next.name) {
      same++
      if (oldest < 0 || v.started < active[oldest].started) oldest = i
    }
    const value = importance(v)
    if (value < leastValue) {
      leastValue = value
      least = i
    }
  })
  if (same >= next.limit) {
    // Don't cut off a close, loud copy for one that is barely audible.
    if (next.gain < active[oldest].gain * 0.25) return { play: false, steal: -1 }
    return { play: true, steal: oldest }
  }
  if (active.length < max) return { play: true, steal: -1 }
  if (least >= 0 && importance(next) > leastValue) return { play: true, steal: least }
  return { play: false, steal: -1 }
}
