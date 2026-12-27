/**
 * Just enough music theory for a composer that never plays a wrong note:
 * scales, chords, and moving smoothly from one chord to the next.
 * Pitches are MIDI numbers (60 is middle C). Pitch classes run from C = 0.
 */

export const scales = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  /** The Hijaz family, heard from Morocco to Iran. Its wide second step gives it away. */
  hijaz: [0, 1, 4, 5, 7, 8, 10],
  majorPentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
  /** Japanese koto tunings. `in` is the darker one. */
  hirajoshi: [0, 2, 3, 7, 8],
  in: [0, 1, 5, 7, 8],
  yo: [0, 2, 5, 7, 9],
} satisfies Record<string, readonly number[]>
export type ScaleName = keyof typeof scales

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** Pitch class of a note name such as `D`, `Bb`, or `F#`. */
export function pitchClass(name: string): number {
  const base = LETTERS[name[0]]
  if (base === undefined) throw new Error(`"${name}" isn't a note. Use a letter from A to G, with # or b if needed.`)
  let v = base
  for (const c of name.slice(1)) v += c === '#' ? 1 : c === 'b' ? -1 : 0
  return ((v % 12) + 12) % 12
}

export interface Key {
  /** Pitch class of the home note. */
  tonic: number
  /** Notes the melody uses, in semitones above the tonic. */
  scale: readonly number[]
  /** Seven notes that chords are built from. The same as `scale` unless the melody uses fewer. */
  harmony: readonly number[]
}

/** Seven-note scales that agree with the five-note ones, for building chords. */
const fuller: Partial<Record<ScaleName, ScaleName>> = {
  majorPentatonic: 'ionian',
  yo: 'mixolydian',
  minorPentatonic: 'aeolian',
  hirajoshi: 'aeolian',
  in: 'phrygian',
}

export const makeKey = (tonic: string, scale: ScaleName, harmony?: ScaleName, shift = 0): Key => ({
  tonic: (((pitchClass(tonic) + shift) % 12) + 12) % 12,
  scale: scales[scale],
  harmony: scales[harmony ?? fuller[scale] ?? scale],
})

/** Pitch of a scale step. Step 0 is the tonic at or above `base`; negative steps go down. */
export function stepToMidi(key: Key, step: number, base: number): number {
  const n = key.scale.length
  const octave = Math.floor(step / n)
  const home = base + ((((key.tonic - base) % 12) + 12) % 12)
  return home + octave * 12 + key.scale[step - octave * n]
}

/** The scale step nearest to a pitch, measured from the same `base`. */
export function midiToStep(key: Key, midi: number, base: number): number {
  const home = base + ((((key.tonic - base) % 12) + 12) % 12)
  const n = key.scale.length
  let step = Math.floor((midi - home) / 12) * n
  while (stepToMidi(key, step + 1, base) <= midi) step++
  return midi - stepToMidi(key, step, base) <= stepToMidi(key, step + 1, base) - midi ? step : step + 1
}

export const inScale = (key: Key, midi: number) => key.scale.includes((((midi - key.tonic) % 12) + 12) % 12)

export interface Chord {
  /** What was written, such as `iv7`. */
  symbol: string
  root: number
  /** Pitch classes, root first. */
  notes: number[]
  bass: number
}

const NUMERALS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii']
const mod12 = (v: number) => ((v % 12) + 12) % 12

/**
 * Read a chord written as a Roman numeral, counted along the key's own scale:
 * `VI` in a minor key is the major chord on its lowered sixth. Capitals are
 * major, small letters minor.
 *
 *   i  V  bII  iv7  VImaj7  Vsus4  VII/2  i5  Iadd9  vii°
 *
 * A number after a slash puts that step of the scale in the bass.
 */
export function readChord(symbol: string, key: Key): Chord {
  const m = /^([b#]?)([iv]+|[IV]+)(°|\+)?(maj7|7|9|6|5|sus2|sus4|add9)?(?:\/(\d))?$/.exec(symbol)
  const degree = m ? NUMERALS.indexOf(m[2].toLowerCase()) : -1
  if (!m || degree < 0) throw new Error(`Can't read the chord "${symbol}". Write it like i, V7, bII, VImaj7, or iv/3.`)
  const [, accidental, numeral, quality, extra, slash] = m
  const root = mod12(key.tonic + key.harmony[degree] + (accidental === 'b' ? -1 : accidental === '#' ? 1 : 0))
  const minor = numeral === numeral.toLowerCase()
  const third = minor ? 3 : 4
  const fifth = quality === '°' ? 6 : quality === '+' ? 8 : 7
  let tones = [0, third, fifth]
  if (extra === '7') tones = [0, third, fifth, quality === '°' ? 9 : 10]
  else if (extra === 'maj7') tones = [0, third, fifth, 11]
  else if (extra === '9') tones = [0, third, fifth, 10, 2]
  else if (extra === '6') tones = [0, third, fifth, 9]
  else if (extra === 'add9') tones = [0, third, fifth, 2]
  else if (extra === 'sus2') tones = [0, 2, fifth]
  else if (extra === 'sus4') tones = [0, 5, fifth]
  else if (extra === '5') tones = [0, 7]
  const bass = slash ? mod12(key.tonic + key.harmony[Number(slash) - 1]) : root
  return { symbol, root, notes: tones.map((t) => mod12(root + t)), bass }
}

/**
 * Read a progression. Bars are split by `|`, and a bar may hold several chords:
 * `i | VI | iv V | i`.
 */
export const readProgression = (text: string, key: Key): Chord[][] =>
  text.split('|').map((bar) =>
    bar
      .trim()
      .split(/\s+/)
      .map((s) => readChord(s, key)),
  )

export interface VoicingRange {
  low: number
  high: number
  voices: number
}

/**
 * Spread a chord across several voices so that each moves as little as
 * possible from where it was. Keeps the third, avoids voices marching in
 * parallel fifths or octaves, and leaves room between the low notes.
 */
export function voiceChord(chord: Chord, previous: readonly number[] | null, r: VoicingRange): number[] {
  const pool: number[] = []
  for (let n = r.low; n <= r.high; n++) if (chord.notes.includes(mod12(n))) pool.push(n)
  const third = chord.notes[1]
  const center = (r.low + r.high) / 2
  let best: number[] = []
  let least = Infinity
  const pick: number[] = []
  const search = (from: number) => {
    if (pick.length === r.voices) {
      const cost = voicingCost(pick, previous, chord, third, center)
      if (cost < least) {
        least = cost
        best = pick.slice()
      }
      return
    }
    for (let i = from; i < pool.length; i++) {
      const gap = pick.length > 0 ? pool[i] - pick[pick.length - 1] : 0
      if (pick.length > 0 && gap > 12) break
      // Close intervals down low turn to mud.
      if (pick.length > 0 && gap < 3 && pool[i] < 55) continue
      pick.push(pool[i])
      search(i + 1)
      pick.pop()
    }
  }
  search(0)
  return best.length > 0 ? best : pool.slice(0, r.voices)
}

function voicingCost(notes: readonly number[], previous: readonly number[] | null, chord: Chord, third: number, center: number): number {
  let cost = 0
  const classes = new Set(notes.map(mod12))
  if (!classes.has(third)) cost += 14
  if (!classes.has(chord.root)) cost += 5
  cost += Math.max(0, Math.min(chord.notes.length, notes.length) - classes.size) * 4
  for (let i = 1; i < notes.length; i++) if (notes[i] - notes[i - 1] === 1) cost += 5
  const mean = notes.reduce((a, b) => a + b, 0) / notes.length
  if (!previous || previous.length !== notes.length) return cost + Math.abs(mean - center) * 0.8
  cost += Math.abs(mean - center) * 0.22
  for (let i = 0; i < notes.length; i++) {
    const move = Math.abs(notes[i] - previous[i])
    cost += move + (move > 4 ? (move - 4) * 1.5 : 0)
    for (let j = 0; j < i; j++) if (parallel(previous[j], previous[i], notes[j], notes[i])) cost += 9
  }
  return cost
}

/** Do two voices move together in fifths or octaves? It makes them sound like one. */
export function parallel(a0: number, b0: number, a1: number, b1: number): boolean {
  const before = Math.abs(b0 - a0) % 12
  const after = Math.abs(b1 - a1) % 12
  return a0 !== a1 && b0 !== b1 && before === after && (before === 7 || before === 0) && Math.sign(a1 - a0) === Math.sign(b1 - b0)
}

/** The nearest pitch to `midi` that belongs to a chord. Ties go toward `lean`. */
export function nearestChordTone(chord: Chord, midi: number, lean = 1): number {
  for (let d = 0; d < 12; d++) {
    for (const s of lean >= 0 ? [1, -1] : [-1, 1]) if (chord.notes.includes(mod12(midi + d * s))) return midi + d * s
  }
  return midi
}
