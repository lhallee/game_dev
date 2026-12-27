import { describe, expect, it } from 'vitest'
import { compose, freshMemory, type Phrase } from '../src/music/composer.ts'
import { defineCue, readCue } from '../src/music/cues.ts'
import { findInstrument, renderNote, zones } from '../src/music/instruments.ts'
import { notesNeeded, presence, zoneFor } from '../src/music/mixing.ts'
import { defineMotif, resolve } from '../src/music/motif.ts'
import { review } from '../src/music/review.ts'
import { allScores, defineScore, findScore, type Mood, moodOf, type ScoreDef } from '../src/music/score.ts'
import '../src/music/scores/index.ts'
import { allStingers, writeStinger } from '../src/music/stingers.ts'
import { inScale, makeKey, midiToStep, parallel, readChord, scales, stepToMidi } from '../src/music/theory.ts'
import { findSound } from '../src/sounds/index.ts'
import { report } from '../src/synth/analyze.ts'

const play = (score: ScoreDef, mood: Mood, count: number, seed = 1): Phrase[] => {
  const out: Phrase[] = []
  let memory = freshMemory()
  for (let i = 0; i < count; i++) {
    const p = compose(score, { mood, index: i, seed, memory })
    memory = p.memory
    out.push(p)
  }
  return out
}
const everyMood = allScores().flatMap((s) => (Object.keys(s.moods) as Mood[]).map((m) => [s, m] as const))

describe('theory', () => {
  it('counts notes up and down a scale', () => {
    const c = makeKey('C', 'ionian')
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((s) => stepToMidi(c, s, 60))).toEqual([60, 62, 64, 65, 67, 69, 71, 72])
    expect(stepToMidi(c, -1, 60)).toBe(59)
    for (let s = -8; s < 16; s++) expect(midiToStep(c, stepToMidi(c, s, 60), 60)).toBe(s)
    expect(inScale(c, 66)).toBe(false)
  })
  it('reads chords by their numerals', () => {
    const c = makeKey('C', 'ionian')
    expect(readChord('V7', c).notes).toEqual([7, 11, 2, 5])
    expect(readChord('vi', c)).toMatchObject({ root: 9, bass: 9 })
    expect(readChord('I/3', c).bass).toBe(4)
    expect(() => readChord('H', c)).toThrow()
  })
  it('notices parallel fifths and octaves', () => {
    expect(parallel(48, 55, 50, 57)).toBe(true)
    expect(parallel(48, 60, 47, 59)).toBe(true)
    expect(parallel(48, 55, 47, 55)).toBe(false)
    expect(parallel(48, 52, 50, 53)).toBe(false)
  })
  it('knows scales from more than one tradition', () => {
    expect(scales.hijaz).toEqual([0, 1, 4, 5, 7, 8, 10])
    expect(scales.in).toHaveLength(5)
  })
})

describe('scores', () => {
  it('ships at least five, in different moods, scales, and meters', () => {
    expect(allScores().length).toBeGreaterThanOrEqual(5)
    expect(new Set(allScores().map((s) => s.scale)).size).toBeGreaterThanOrEqual(5)
    expect(new Set(allScores().map((s) => s.meter)).size).toBeGreaterThanOrEqual(3)
  })

  it('covers every mood in every score, by itself or by a near relative', () => {
    for (const s of allScores())
      for (const m of ['explore', 'tension', 'combat', 'boss1', 'boss2', 'boss3', 'wonder', 'sorrow', 'home', 'victory'] as Mood[])
        expect(s.moods[moodOf(s, m)], `${s.name} ${m}`).toBeDefined()
  })

  it.each(everyMood)('$0.name $1 is in key, agrees with its chords, and comes to rest', (score, mood) => {
    const phrases = play(score, mood, 8)
    const r = review(score, phrases)
    expect(r.foreign, 'notes outside the key').toBeLessThanOrEqual(0.001)
    expect(r.harsh, 'harsh clashes').toBeLessThan(0.16)
    expect(r.parallels, 'parallel fifths and octaves per chord change').toBeLessThan(0.25)
    for (const p of phrases) {
      expect(p.events.length).toBeGreaterThan(0)
      for (const e of p.events) {
        expect(e.at).toBeGreaterThanOrEqual(0)
        expect(e.at).toBeLessThan(p.length)
        expect(e.velocity).toBeGreaterThan(0)
        expect(e.velocity).toBeLessThanOrEqual(1.05)
      }
      // The player walks the list once, so it has to be in order.
      for (let i = 1; i < p.events.length; i++) expect(p.events[i].at).toBeGreaterThanOrEqual(p.events[i - 1].at)
    }
  })

  it('composes the same music from the same seed, and other music from another', () => {
    const s = findScore('long-road')
    const print = (p: Phrase[]) => p.flatMap((x) => x.events.map((e) => `${e.at}:${e.midi}:${e.part}`)).join(' ')
    expect(print(play(s, 'explore', 4))).toBe(print(play(s, 'explore', 4)))
    expect(print(play(s, 'explore', 4))).not.toBe(print(play(s, 'explore', 4, 2)))
  })

  it('keeps changing instead of repeating one phrase', () => {
    for (const s of allScores()) {
      const tunes = play(s, 'explore', 6).map((p) => p.events.map((e) => `${e.at}:${e.midi}`).join(','))
      expect(new Set(tunes).size, s.name).toBeGreaterThan(2)
    }
  })

  it('adds players as intensity rises, and always leaves someone playing', () => {
    for (const [s, m] of everyMood) {
      const def = s.moods[m]!
      const count = (i: number) => Object.keys(def.parts).filter((p) => presence(def, p, i) > 0.05).length
      expect(count(0), `${s.name} ${m} at rest`).toBeGreaterThan(0)
      expect(count(1), `${s.name} ${m} at full strength`).toBeGreaterThanOrEqual(count(0))
      expect(count(1)).toBeGreaterThanOrEqual(3)
    }
  })

  it('uses only instruments and drums that exist, within their range', () => {
    for (const [s, m] of everyMood) {
      const { instruments, drums } = notesNeeded(
        s,
        play(s, m, 3).flatMap((p) => p.events),
      )
      for (const [i, notes] of instruments) for (const n of notes) expect(zones(i), `${s.name} ${m}: ${i.name}`).toContain(n)
      for (const d of drums) expect(findSound(d)?.name, d).toBe(d)
    }
  })

  it('weaves in a character theme when asked', () => {
    const tune = defineMotif('test:hero', "1:1 5:1 1':2 | 7:1 5:1 6:2")
    const s = findScore('long-road')
    const themes = (theme: typeof tune | null) =>
      Array.from({ length: 6 }, (_, i) => compose(s, { mood: 'explore', index: i, seed: 1, theme, memory: freshMemory() }))
    const print = (p: Phrase[]) =>
      p
        .map((x) =>
          x.events
            .filter((e) => e.part === 'melody' || s.parts[e.part]?.role === 'melody')
            .map((e) => e.midi)
            .join(','),
        )
        .join('|')
    expect(print(themes(tune))).not.toBe(print(themes(null)))
  })

  it('explains mistakes in a score', () => {
    expect(() => findScore('no-such-score')).toThrow(/long-road/)
    expect(() => defineScore({ ...findScore('long-road'), name: 'broken', parts: {} })).toThrow()
  })
})

describe('motifs, stingers, and cues', () => {
  it('fits a tune into another scale', () => {
    const m = defineMotif('test:rise', '1:1 2:1 3:1 5:1')
    expect(resolve(m, scales.ionian).map((n) => n.step)).toEqual([0, 1, 2, 4])
    expect(resolve(m, scales.minorPentatonic).every((n) => n.step !== null && n.step >= 0)).toBe(true)
  })
  it('writes every stinger in the key of the moment', () => {
    for (const key of [makeKey('D', 'dorian'), makeKey('G', 'ionian'), makeKey('D', 'hijaz'), makeKey('E', 'in')])
      for (const s of allStingers()) {
        const notes = writeStinger(s, key)
        expect(notes.length, s.name).toBeGreaterThan(0)
        for (const n of notes) {
          expect(n.at, s.name).toBeLessThanOrEqual(s.beats * 4)
          if (n.drum) expect(findSound(`drum/${n.drum}`), `${s.name} ${n.drum}`).toBeDefined()
          else {
            expect(inScale(key, Math.round(n.midi)), `${s.name}: ${n.midi}`).toBe(true)
            expect(
              zoneFor(findInstrument(s.lines[n.line].instrument), n.midi),
              `${s.name}: ${s.lines[n.line].instrument} has no note near ${n.midi}`,
            ).not.toBeNull()
          }
        }
      }
  })
  it('finds cues by name, by mood, and by score', () => {
    const known = (n: string) => allScores().some((s) => s.name === n)
    defineCue('test-camp', { score: 'hearthlight', mood: 'home' })
    expect(readCue('test-camp', known)?.score).toBe('hearthlight')
    expect(readCue('boss', known)?.mood).toBe('boss1')
    expect(readCue('sorrow', known)?.mood).toBe('sorrow')
    expect(readCue('moon-garden/wonder', known)).toEqual({ score: 'moon-garden', mood: 'wonder' })
    expect(readCue('gibberish', known)).toBeNull()
  })
})

describe('instruments', () => {
  it('plays clean notes that can be held or left to ring', () => {
    for (const name of ['harp', 'piano', 'strings', 'flute', 'kalimba']) {
      const i = findInstrument(name)
      const z = zones(i)
      const note = z[z.length >> 1]
      const r = renderNote(i, note, 32000)
      const q = report(r.channels, 32000)
      expect(q.broken, name).toBe(false)
      expect(q.peak, name).toBeLessThan(0)
      if (r.loop) {
        expect(r.loop[1], name).toBeGreaterThan(r.loop[0])
        expect(r.loop[1], name).toBeLessThanOrEqual(r.channels[0].length / 32000 + 1e-6)
      }
    }
  }, 30_000)
})
