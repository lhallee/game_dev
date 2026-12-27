import type { NoteEvent } from './composer.ts'
import { defineMotif, resolve } from './motif.ts'
import { type Key, stepToMidi } from './theory.ts'

/**
 * Short figures played over whatever is going on: a horn call when a quest
 * begins, a harp run when something is found. They are written in scale
 * degrees, so they always belong to the key and mood of the moment, and they
 * wait for the next beat.
 */
export interface Stinger {
  name: string
  about?: string
  /** Beats it lasts, not counting the ring-out. */
  beats: number
  lines: readonly StingerLine[]
  /** One character per quarter of a beat: `X..x`. */
  drums?: Record<string, string>
  /** Decibels taken off the score underneath, so the figure can be heard. */
  dip?: number
}
export interface StingerLine {
  instrument: string
  /** Motif notation. One bar covers all of `beats`. Several bars play one after another in the same time. */
  notes: string
  /** Notes sounding together, as scale steps above each written note: `[0, 2, 4]` is a triad. */
  chord?: readonly number[]
  /** MIDI note the tonic sits at or above. */
  base: number
  gain?: number
  wet?: number
  pan?: number
  velocity?: number
  /** Grow or fade across the figure. */
  shape?: 'swell' | 'fall'
}

const stingers = new Map<string, Stinger>()
export function defineStinger(s: Stinger): Stinger {
  stingers.set(s.name, s)
  return s
}
export const allStingers = () => [...stingers.values()]
export const findStinger = (name: string) => stingers.get(name)

/** Write a stinger's notes. Times are in quarters of a beat. */
export function writeStinger(s: Stinger, key: Key): (NoteEvent & { line: number })[] {
  const out: (NoteEvent & { line: number })[] = []
  const total = s.beats * 4
  s.lines.forEach((l, k) => {
    const motif = defineMotif(`stinger:${s.name}:${k}`, l.notes)
    let t = 0
    for (const n of resolve(motif, key.scale)) {
      const length = (n.length / motif.bars) * total
      if (n.step !== null) {
        const u = t / total
        const shape = l.shape === 'swell' ? 0.5 + 0.5 * u : l.shape === 'fall' ? 1 - 0.45 * u : 1
        for (const up of l.chord ?? [0])
          out.push({
            part: '',
            line: k,
            at: t,
            length: length * 1.02,
            midi: stepToMidi(key, n.step + up, l.base) + n.bend,
            velocity: (l.velocity ?? 0.8) * shape,
          })
      }
      t += length
    }
  })
  for (const [drum, pattern] of Object.entries(s.drums ?? {}))
    [...pattern].forEach((c, i) => {
      if (c !== '.') out.push({ part: '', line: -1, at: i, length: 1, midi: 0, velocity: c === 'X' ? 0.95 : c === 'x' ? 0.7 : 0.45, drum })
    })
  return out.sort((a, b) => a.at - b.at)
}

defineStinger({
  name: 'victory',
  about: 'The fight is won.',
  beats: 6,
  dip: 10,
  lines: [
    { instrument: 'brass', notes: '5,:1 1:1 3:1 | 5:3', chord: [0, 2], base: 55, gain: -4, wet: 0.4 },
    { instrument: 'strings', notes: '1:1 | 1:1', chord: [0, 2, 4, 7], base: 60, gain: -9, wet: 0.45, shape: 'swell' },
    { instrument: 'bells', notes: "_:3 | 5:1 1':1 3':1", base: 72, gain: -9, wet: 0.6 },
  ],
  drums: { snare: 'x.x.x.x.x.x.X', taiko: 'X...........X', crash: '............X' },
})
defineStinger({
  name: 'found',
  about: 'Something wonderful, or somewhere new.',
  beats: 4,
  dip: 5,
  lines: [
    { instrument: 'harp', notes: "1:1 2:1 3:1 5:1 6:1 1':1 2':1 3':1 5':8", base: 55, gain: -3, wet: 0.5, shape: 'swell' },
    { instrument: 'halo', notes: '1:1', chord: [4, 7, 9], base: 60, gain: -9, wet: 0.7 },
    { instrument: 'strings', notes: '1:1', chord: [0, 2, 4], base: 60, gain: -12, wet: 0.5, shape: 'swell' },
  ],
})
defineStinger({
  name: 'quest',
  about: 'A quest begins.',
  beats: 4,
  dip: 5,
  lines: [
    { instrument: 'horn', notes: '5,:2 1:1 2:1 3:4', base: 57, gain: -2, wet: 0.55 },
    { instrument: 'strings', notes: '1:1', chord: [0, 2, 4], base: 57, gain: -11, wet: 0.5, shape: 'swell' },
  ],
})
defineStinger({
  name: 'quest-done',
  about: 'A quest ends well.',
  beats: 5,
  dip: 7,
  lines: [
    { instrument: 'horn', notes: "3:1 4:1 5:1 | 1':3", chord: [0, -2], base: 57, gain: -3, wet: 0.5 },
    { instrument: 'harp', notes: "_:4 | 1:1 3:1 5:1 1':1", base: 60, gain: -4, wet: 0.5 },
    { instrument: 'strings', notes: '4:1 | 1:1', chord: [0, 2, 4], base: 57, gain: -10, wet: 0.5 },
  ],
})
defineStinger({
  name: 'level',
  about: 'Growing stronger.',
  beats: 4,
  dip: 6,
  lines: [
    { instrument: 'glass', notes: "1:1 3:1 5:1 1':1 3':1 5':3", base: 67, gain: -3, wet: 0.55, shape: 'swell' },
    { instrument: 'chorus', notes: '1:1', chord: [0, 2, 4], base: 60, gain: -10, wet: 0.6, shape: 'swell' },
    { instrument: 'harp', notes: "1:1 5:1 1':6", base: 43, gain: -5, wet: 0.4 },
  ],
})
defineStinger({
  name: 'danger',
  about: 'They have seen you.',
  beats: 3,
  dip: 3,
  lines: [
    { instrument: 'brass', notes: '1:1', chord: [0, 4], base: 36, gain: -3, wet: 0.4, shape: 'fall' },
    { instrument: 'spiccato', notes: '1:1 1:1 1:1 1:1 _:8', chord: [0, 1], base: 60, gain: -6, wet: 0.35 },
  ],
  drums: { odaiko: 'X...x', taiko: 'X.x.x' },
})
defineStinger({
  name: 'boss',
  about: 'Something terrible stands up.',
  beats: 6,
  dip: 9,
  lines: [
    { instrument: 'brass', notes: '1:3 2:3 | 1:6', chord: [0, 4], base: 36, gain: -2, wet: 0.45 },
    { instrument: 'chorus', notes: '1:3 2:3 | 1:6', chord: [0, 2, 4], base: 60, gain: -7, wet: 0.6 },
  ],
  drums: { gong: 'X', odaiko: 'X.....X.....X...x.x', crash: '............X' },
})
defineStinger({
  name: 'death',
  about: 'The player falls.',
  beats: 7,
  dip: 24,
  lines: [
    { instrument: 'cello', notes: '5:2 4:1 3:1 | 1:6', base: 48, gain: -2, wet: 0.55, shape: 'fall' },
    { instrument: 'choir', notes: '1:1', chord: [0, 2, 4], base: 48, gain: -9, wet: 0.7, shape: 'fall' },
    { instrument: 'piano', notes: '1:1', chord: [0, 4], base: 28, gain: -5, wet: 0.5 },
  ],
})
defineStinger({
  name: 'rest',
  about: 'A door closes on the cold. Time passes.',
  beats: 6,
  dip: 12,
  lines: [
    { instrument: 'piano', notes: "1:1 5:1 3':1 2':1 1':4", base: 48, gain: -2, wet: 0.5, shape: 'fall' },
    { instrument: 'pad', notes: '1:1', chord: [0, 2, 4], base: 50, gain: -8, wet: 0.6 },
  ],
})
defineStinger({
  name: 'secret',
  about: 'A clue, or something hidden.',
  beats: 3,
  dip: 3,
  lines: [
    { instrument: 'glass', notes: "7:1 4:1 2':1 6':3", base: 67, gain: -3, wet: 0.7 },
    { instrument: 'halo', notes: '2:1', chord: [0, 3, 5], base: 60, gain: -10, wet: 0.7 },
  ],
})
