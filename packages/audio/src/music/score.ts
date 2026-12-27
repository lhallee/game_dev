import type { Motif } from './motif.ts'
import type { ScaleName } from './theory.ts'

/** What the moment feels like. A score defines the ones it needs; the rest fall back to the nearest one. */
export type Mood = 'explore' | 'tension' | 'combat' | 'boss1' | 'boss2' | 'boss3' | 'wonder' | 'sorrow' | 'home' | 'victory'

/** Where to look when a score doesn't define a mood. */
export const moodFallback: Record<Mood, readonly Mood[]> = {
  explore: ['home', 'wonder'],
  tension: ['combat', 'explore'],
  combat: ['boss1', 'tension', 'explore'],
  boss1: ['combat', 'tension', 'explore'],
  boss2: ['boss1', 'combat', 'tension', 'explore'],
  boss3: ['boss2', 'boss1', 'combat', 'tension', 'explore'],
  wonder: ['explore', 'home'],
  sorrow: ['home', 'explore'],
  home: ['explore', 'wonder'],
  victory: ['wonder', 'home', 'explore'],
}

/**
 * How time is divided. `steps` is the finest grid in a bar, `pulses` are the
 * steps where a foot would tap, and `beat` is how many steps one count of the
 * tempo lasts.
 */
export interface Meter {
  steps: number
  beat: number
  pulses: readonly number[]
}
export const meters = {
  '4/4': { steps: 16, beat: 4, pulses: [0, 4, 8, 12] },
  '3/4': { steps: 12, beat: 4, pulses: [0, 4, 8] },
  '6/8': { steps: 12, beat: 6, pulses: [0, 6] },
  '12/8': { steps: 24, beat: 6, pulses: [0, 6, 12, 18] },
  '5/4': { steps: 20, beat: 4, pulses: [0, 6, 12, 16] },
  '7/8': { steps: 14, beat: 4, pulses: [0, 4, 8] },
} satisfies Record<string, Meter>
export type MeterName = keyof typeof meters

/** Patterns are one character per step, for one or more bars. */
export type Part =
  /** Holds the chord, moving each voice as little as possible. `rhythm` restrikes it: `x...x...`. */
  | (PartBase & { role: 'chords'; voices?: number; rhythm?: string })
  /** Plays chord tones by number, low to high: `0.1.2.3.2.1.`. */
  | (PartBase & { role: 'arpeggio'; pattern: string; voices?: number })
  /** `R` root, `5` fifth, `8` octave, `3` third, `A` a step below the next root. `-` holds. */
  | (PartBase & { role: 'bass'; pattern: string })
  /** Carries the tune. */
  | (PartBase & { role: 'melody' })
  /** A slower second line that moves against the tune. */
  | (PartBase & { role: 'counter' })
  /** Home note, its fifth, and its octave, held for the whole phrase. Turn the fifth off where the scale clashes with it. */
  | (PartBase & { role: 'drone'; fifth?: boolean })
  /**
   * One pattern per sound: `X` strong, `x` normal, `o` soft. `fill` replaces it
   * in the last bar of a phrase.
   */
  | (PartBase & { role: 'drums'; hits: Record<string, string>; fill?: Record<string, string> })
  /**
   * Follows the tune in its own way, an octave or more apart: leaves out
   * quick notes and arrives a little late. Two players on one melody is how
   * much of the world makes harmony.
   */
  | (PartBase & { role: 'shadow'; octaves?: number })
  /** Occasional single notes high above, like light catching on something. */
  | (PartBase & { role: 'sparkle'; chance: number })

interface PartBase {
  instrument: string
  /** Decibels compared with other parts. */
  gain?: number
  /** Lowest and highest MIDI note. */
  range?: readonly [number, number]
  /** -1..1. */
  pan?: number
  /** Share sent to the hall. */
  wet?: number
  /** Length of each note compared with written: 0.4 is short and detached, 1 is joined. */
  touch?: number
  /** Phrases it plays in, repeating: `x.xx` rests in the second. Music needs people to come and go. */
  turns?: string
  /** Melody: how often long notes are decorated with a quick one from next door, 0..1. */
  grace?: number
}

export interface MoodDef {
  /** Which parts play, and the intensity at which each fades in, 0..1. */
  parts: Record<string, readonly [from: number, full: number]>
  /** Eight or four bars each, one chosen per phrase, in order. */
  progressions: readonly string[]
  /**
   * What the melody does in each phrase, in order: a motif's name, `name~` for
   * a varied version, or `-` for silence. Silence matters. It lets the world in.
   */
  melody: readonly string[]
  tempo?: number
  meter?: MeterName
  scale?: ScaleName
  harmony?: ScaleName
  /** Semitones to move the whole mood from the home key. */
  shift?: number
  /** Decibels, to even out moods that are naturally loud or quiet. */
  level?: number
}

export interface ScoreDef {
  name: string
  about: string
  key: string
  scale: ScaleName
  harmony?: ScaleName
  /** Beats per minute. */
  tempo: number
  meter: MeterName
  motifs: Record<string, Motif>
  parts: Record<string, Part>
  moods: Partial<Record<Mood, MoodDef>>
  /** 0 is straight, 0.33 is a triplet swing. */
  swing?: number
  /** Overall level in decibels, so every score is equally loud. */
  level?: number
  /**
   * Recordings to play in place of the synthesized parts, per mood. All stems of
   * a mood loop together from the first beat, so give them the same length, a
   * whole number of bars, and record them in the mood's key and tempo. Together
   * they are brought to the mood's level. If one is missing, the parts play instead.
   */
  stems?: Partial<Record<Mood, readonly Stem[]>>
}

/** One layer of a recording. It comes in at the intensity `from` and is fully there at `full`. */
export interface Stem {
  url: string
  from: number
  full: number
  /** Decibels relative to the other stems. */
  gain?: number
}

const scores = new Map<string, ScoreDef>()

export function registerScores(...defs: ScoreDef[]) {
  for (const d of defs) scores.set(d.name, d)
}
export const allScores = () => [...scores.values()]
export function findScore(name: string): ScoreDef {
  const s = scores.get(name)
  if (!s) throw new Error(`There is no score called "${name}". Choose from: ${[...scores.keys()].join(', ')}.`)
  return s
}

/** The mood a score will really use when asked for this one. */
export function moodOf(s: ScoreDef, mood: Mood): Mood {
  if (s.moods[mood]) return mood
  for (const m of moodFallback[mood]) if (s.moods[m]) return m
  return Object.keys(s.moods)[0] as Mood
}

/** Check a score and return it. Mistakes are found here, not in the middle of a fight. */
export function defineScore(d: ScoreDef): ScoreDef {
  const problem = (what: string) => {
    throw new Error(`Score "${d.name}": ${what}`)
  }
  for (const [mood, m] of Object.entries(d.moods) as [Mood, MoodDef][]) {
    const meter = meters[m.meter ?? d.meter]
    for (const p of m.progressions) {
      const bars = p.split('|').length
      if (bars !== 4 && bars !== 8) problem(`${mood} has a progression of ${bars} bars. Use 4 or 8: "${p}".`)
    }
    for (const name of m.melody)
      if (name !== '-' && !d.motifs[name.replace('~', '')]) problem(`${mood} uses the motif "${name}", which isn't defined.`)
    for (const name of Object.keys(m.parts)) {
      const part = d.parts[name]
      if (!part) problem(`${mood} uses the part "${name}", which isn't defined.`)
      const patterns =
        part.role === 'drums'
          ? [...Object.values(part.hits), ...Object.values(part.fill ?? {})]
          : 'pattern' in part
            ? [part.pattern]
            : 'rhythm' in part && part.rhythm
              ? [part.rhythm]
              : []
      for (const p of patterns)
        if (p.length % meter.steps !== 0)
          problem(`"${name}" in ${mood}: a pattern has ${p.length} steps, but a bar of ${m.meter ?? d.meter} has ${meter.steps}. "${p}"`)
    }
  }
  return d
}
