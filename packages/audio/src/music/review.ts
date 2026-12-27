import { heavy, type NoteEvent, type Phrase, rests } from './composer.ts'
import type { ScoreDef } from './score.ts'
import { inScale, midiToStep, parallel } from './theory.ts'

/**
 * Reads written music and reports what an attentive teacher would circle.
 * Run it over a new score before anyone has to listen to it.
 */
export interface Review {
  /** Tune notes that belong to neither the scale nor the chord, 0..1. */
  foreign: number
  /** Tune notes on the strongest beats that belong to the chord, 0..1. */
  settled: number
  /** Share of the time that a harsh semitone sounds between notes nobody asked for, 0..1. */
  harsh: number
  /** The worst of those, for finding them. */
  clashes: { at: number; seconds: number; notes: string }[]
  /** Fifths or octaves moving in parallel between chord voices, per change of chord. */
  parallels: number
  /** Average distance a chord voice moves, in semitones. */
  movement: number
  /** Tune moves by step rather than leap, 0..1. */
  stepwise: number
  widestLeap: number
  /** Distance from lowest to highest tune note, in semitones. */
  span: number
  /** Phrases ending on the home chord whose tune also comes home, 0..1. NaN when none do. */
  homecomings: number
  notesPerSecond: number
}

const LETTERS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
export const noteName = (midi: number) => `${LETTERS[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`
const pc = (m: number) => ((m % 12) + 12) % 12

export function review(score: ScoreDef, phrases: readonly Phrase[]): Review {
  let tune = 0
  let foreign = 0
  let beats = 0
  let settled = 0
  let seconds = 0
  let harsh = 0
  let changes = 0
  let parallels = 0
  let moves = 0
  let movement = 0
  let steps = 0
  let leaps = 0
  let widest = 0
  let low = 999
  let high = -999
  let closed = 0
  let home = 0
  let count = 0
  const clashes: Review['clashes'] = []
  const role = (e: NoteEvent) => score.parts[e.part].role
  for (const p of phrases) {
    seconds += p.length * p.step
    count += p.events.length
    const chordAt = (at: number) => p.chords.reduce((a, c) => (c.at <= at + 0.3 ? c : a), p.chords[0]).chord
    const melody = p.events.filter((e) => role(e) === 'melody')
    const lead = melody[0]?.part
    const line = melody.filter((e) => e.part === lead)
    line.forEach((e, i) => {
      tune++
      const chord = chordAt(e.at)
      if (!inScale(p.key, e.midi) && !chord.notes.includes(pc(e.midi))) foreign++
      // Decorations are over before they matter.
      if (heavy(p.meter, e.at) && e.length * p.step > 0.15) {
        beats++
        if (rests(chord, e.midi)) settled++
      }
      low = Math.min(low, e.midi)
      high = Math.max(high, e.midi)
      const prev = line[i - 1]
      if (!prev) return
      const d = Math.abs(e.midi - prev.midi)
      if (d === 0) return
      if (d <= 2 || Math.abs(midiToStep(p.key, e.midi, 48) - midiToStep(p.key, prev.midi, 48)) === 1) steps++
      else leaps++
      widest = Math.max(widest, d)
    })
    const last = p.chords[p.chords.length - 1].chord
    if (line.length > 0 && last.root === p.key.tonic) {
      closed++
      if (pc(line[line.length - 1].midi) === p.key.tonic) home++
    }

    // Harshness: held semitones that the chord doesn't contain.
    const pitched = p.events.filter((e) => e.midi > 0)
    const bad = new Uint8Array(Math.ceil(p.length * 4))
    for (let i = 0; i < pitched.length; i++) {
      const a = pitched[i]
      for (let j = i + 1; j < pitched.length && pitched[j].at < a.at + a.length; j++) {
        const b = pitched[j]
        const apart = Math.abs(a.midi - b.midi)
        if (apart % 12 !== 1 && apart % 12 !== 11) continue
        // Two octaves apart, a semitone is only color.
        if (apart > 25) continue
        const from = Math.max(a.at, b.at)
        const to = Math.min(a.at + a.length, b.at + b.length, p.length)
        const chord = chordAt(from)
        if (chord.notes.includes(pc(a.midi)) && chord.notes.includes(pc(b.midi))) continue
        const time = (to - from) * p.step
        // A drone is there for chords and tunes to lean against. Only a tune that stays on the clash counts.
        const drone = role(a) === 'drone' ? b : role(b) === 'drone' ? a : null
        if (drone && (chord.notes.includes(pc(drone.midi)) || time < 1.6)) continue
        if (time < 0.13) continue
        for (let k = Math.floor(from * 4); k < to * 4 && k < bad.length; k++) bad[k] = 1
        clashes.push({
          at: from / p.meter.steps,
          seconds: time,
          notes: `${a.part} ${noteName(a.midi)} with ${b.part} ${noteName(b.midi)} over ${chord.symbol} in ${p.mood} phrase ${p.index}`,
        })
      }
    }
    for (const b of bad) harsh += (b * p.step) / 4

    for (const name of new Set(p.events.filter((e) => role(e) === 'chords').map((e) => e.part))) {
      const events = p.events.filter((e) => e.part === name)
      let before: number[] | null = null
      for (const c of p.chords) {
        const middle = c.at + c.length / 2
        const now = events.filter((e) => e.at <= middle && e.at + e.length > c.at + 0.5 && e.at > c.at - p.length).map((e) => e.midi)
        const notes = [...new Set(now)].sort((a, b) => a - b)
        if (before && notes.length === before.length) {
          changes++
          for (let i = 0; i < notes.length; i++) {
            moves++
            movement += Math.abs(notes[i] - before[i])
            for (let j = 0; j < i; j++) if (parallel(before[j], before[i], notes[j], notes[i])) parallels++
          }
        }
        before = notes.length > 0 ? notes : before
      }
    }
  }
  clashes.sort((a, b) => b.seconds - a.seconds)
  return {
    foreign: foreign / Math.max(1, tune),
    settled: settled / Math.max(1, beats),
    harsh: harsh / seconds,
    clashes: clashes.slice(0, 6),
    parallels: parallels / Math.max(1, changes),
    movement: movement / Math.max(1, moves),
    stepwise: steps / Math.max(1, steps + leaps),
    widestLeap: widest,
    span: tune > 0 ? high - low : 0,
    homecomings: home / closed,
    notesPerSecond: count / seconds,
  }
}

/** Write a line of music as text: `G4:2 B4:1 | D5:3`. */
export function spell(p: Phrase, part: string): string {
  const bars: string[] = Array.from({ length: p.bars }, () => '')
  for (const e of p.events.filter((x) => x.part === part)) {
    const b = Math.min(p.bars - 1, Math.floor((e.at + 0.3) / p.meter.steps))
    bars[b] += `${e.drum ?? noteName(e.midi)}:${Math.max(1, Math.round(e.length))} `
  }
  return bars.map((b) => b.trim()).join(' | ')
}
