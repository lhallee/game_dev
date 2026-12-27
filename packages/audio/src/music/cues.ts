import { type Mood, moodFallback } from './score.ts'

/**
 * Names for musical moments. Stories, places, and bosses ask for music by a
 * cue, and the game decides what each cue means:
 *
 *   defineCue('winter-camp', { score: 'hearthlight', mood: 'home', intensity: 0.3 })
 */
export interface Cue {
  /** Change to this score. Leave it out to stay with the one playing. */
  score?: string
  mood?: Mood
  intensity?: number
  /** Motif to weave in. */
  theme?: string | null
  /** Play this on the way in. */
  stinger?: string
}

const cues = new Map<string, Cue>()
export function defineCue(name: string, cue: Cue): Cue {
  cues.set(name, cue)
  return cue
}
export const allCues = () => [...cues.keys()]

/** Every mood is a cue. So is `score/mood`. */
export function readCue(name: string, isScore: (n: string) => boolean): Cue | null {
  const known = cues.get(name)
  if (known) return known
  if (name in moodFallback) return { mood: name as Mood }
  const [score, mood = 'explore'] = name.split('/')
  return isScore(score) && mood in moodFallback ? { score, mood: mood as Mood } : null
}

defineCue('boss', { mood: 'boss1', intensity: 0.75, stinger: 'boss' })
defineCue('boss-high', { mood: 'boss2', intensity: 0.95 })
defineCue('boss-last', { mood: 'boss3', intensity: 1 })
defineCue('battle', { mood: 'combat', intensity: 0.7 })
defineCue('calm', { mood: 'explore', intensity: 0.3 })
defineCue('rest', { mood: 'home', intensity: 0.3 })
defineCue('village', { mood: 'home', intensity: 0.4 })
defineCue('road', { mood: 'explore', intensity: 0.4 })
defineCue('sad', { mood: 'sorrow', intensity: 0.5 })
defineCue('mystery', { mood: 'wonder', intensity: 0.3 })
defineCue('dread', { mood: 'tension', intensity: 0.6 })
