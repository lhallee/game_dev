import { type ScaleName, scales } from './theory.ts'

/**
 * A short tune that stands for someone or something. Characters, places, and
 * ideas own motifs, and any score can play them: slow and warm at home, in
 * brass during a fight. Because notes are written as steps of a scale, a motif
 * fits whatever key and mode the music is in.
 */
export interface MotifNote {
  /** Scale step: 0 is the tonic. Null is a rest. */
  step: number | null
  /** Whole octaves above that. Set to 0 once the scale is known. */
  octave: number
  /** Semitones added to the step, for color. */
  bend: number
  /** Length in bars. */
  length: number
}

export interface Motif {
  name: string
  notes: readonly MotifNote[]
  /** Bars it lasts. */
  bars: number
  /** The scale it was written in. */
  scale: ScaleName
}

const motifs = new Map<string, Motif>()

/**
 * Write a motif as `degree:length`. Degrees count from 1 along the scale. Add
 * `'` for an octave up, `,` for an octave down, `_` for a rest, and `|`
 * between bars. Lengths are relative: each bar is stretched to fill whatever
 * meter it's played in.
 *
 *   defineMotif('mara', '5,:2 1:3 2:1 3:2 | 5:4 4:2 2:2')
 *
 * Name the scale if it has five notes, so the tune can move to scales with seven.
 */
export function defineMotif(name: string, text: string, scale: ScaleName = 'ionian'): Motif {
  const size = scales[scale].length
  const bars = text.split('|').map((b) => b.trim().split(/\s+/))
  const notes: MotifNote[] = []
  for (const bar of bars) {
    const parsed = bar.map((token): MotifNote => {
      const m = /^(?:(_)|([b#]?)(\d)([',]*)):(\d+(?:\.\d+)?)$/.exec(token)
      if (!m) throw new Error(`Motif "${name}": can't read "${token}". Write notes like 5:2, 1':3, b7,:1, or _:2 for a rest.`)
      const length = Number(m[5])
      if (m[1]) return { step: null, octave: 0, bend: 0, length }
      const degree = Number(m[3])
      if (degree < 1 || degree > size)
        throw new Error(`Motif "${name}": "${token}" is outside the ${scale} scale, which has ${size} notes.`)
      const octave = [...m[4]].reduce((a, c) => a + (c === "'" ? 1 : -1), 0)
      return { step: degree - 1, octave, bend: m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0, length }
    })
    const total = parsed.reduce((a, n) => a + n.length, 0)
    for (const n of parsed) notes.push({ ...n, length: n.length / total })
  }
  const motif = { name, notes, bars: bars.length, scale }
  motifs.set(name, motif)
  return motif
}

export function findMotif(name: string): Motif {
  const m = motifs.get(name)
  if (!m) throw new Error(`There is no motif called "${name}". Choose from: ${[...motifs.keys()].join(', ')}.`)
  return m
}
export const allMotifs = () => [...motifs.values()]

/**
 * Turn a motif's notes into steps of another scale. Between scales of the same
 * size each note keeps its place, so a tune turns sad when the mode does.
 * Otherwise each goes to the nearest pitch.
 */
export function resolve(m: Motif, target: readonly number[]): MotifNote[] {
  const source = scales[m.scale]
  const size = target.length
  return m.notes.map((n) => {
    if (n.step === null) return n
    let step = n.step
    if (source.length !== size) {
      let gap = Infinity
      const pitch = source[n.step]
      ;[...target, 12].forEach((t, i) => {
        const d = Math.abs(t - pitch)
        if (d < gap) {
          gap = d
          step = i
        }
      })
    }
    return { ...n, step: step + n.octave * size, octave: 0 }
  })
}

export const shift = (notes: readonly MotifNote[], steps: number): MotifNote[] =>
  notes.map((n) => (n.step === null ? n : { ...n, step: n.step + steps }))

/** Turn upside down around its first note: rises become falls. */
export function invert(notes: readonly MotifNote[]): MotifNote[] {
  const axis = notes.find((n) => n.step !== null)?.step ?? 0
  return notes.map((n) => (n.step === null ? n : { ...n, step: 2 * axis - n.step, bend: -n.bend }))
}
