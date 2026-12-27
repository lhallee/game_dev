import { hashString, Rng } from '@gf/core/math/rng'
import { findInstrument } from './instruments.ts'
import { invert, type Motif, type MotifNote, resolve, shift } from './motif.ts'
import { type Meter, type Mood, type MoodDef, meters, moodOf, type Part, type ScoreDef } from './score.ts'
import { type Chord, type Key, makeKey, midiToStep, nearestChordTone, readProgression, stepToMidi, voiceChord } from './theory.ts'

/**
 * Writes music, one phrase at a time. The same score, seed, and phrase number
 * always give the same notes. Nothing here makes a sound.
 */

export interface NoteEvent {
  part: string
  /** Steps from the start of the phrase. */
  at: number
  /** How long it is held, in steps. */
  length: number
  midi: number
  /** 0..1. */
  velocity: number
  /** Drums: which one. */
  drum?: string
}

export interface PlacedChord {
  chord: Chord
  at: number
  length: number
}

/** What carries over from one phrase to the next, so voices keep moving smoothly. */
export interface Memory {
  voicing: Record<string, number[]>
  last: Record<string, number>
}
export const freshMemory = (): Memory => ({ voicing: {}, last: {} })

export interface Phrase {
  score: string
  mood: Mood
  index: number
  key: Key
  meter: Meter
  bars: number
  /** Seconds per step. */
  step: number
  /** Total length in steps. */
  length: number
  chords: PlacedChord[]
  /** In order of time. */
  events: NoteEvent[]
  /** The tune being played, or `-`. */
  melody: string
  memory: Memory
}

export interface ComposeOptions {
  mood: Mood
  /** Counts phrases since the mood began. */
  index: number
  seed?: number
  /** A tune that takes the place of the score's own, for whoever the scene is about. */
  theme?: Motif | null
  memory?: Memory
}

interface Work {
  rng: Rng
  score: ScoreDef
  def: MoodDef
  key: Key
  meter: Meter
  step: number
  bars: number
  length: number
  chords: PlacedChord[]
  memory: Memory
  /** The finished melody, for parts that listen to it. */
  tune: NoteEvent[]
}

export function compose(score: ScoreDef, o: ComposeOptions): Phrase {
  const mood = moodOf(score, o.mood)
  const def = score.moods[mood] as MoodDef
  const rng = new Rng(hashString(`${score.name}:${mood}:${o.seed ?? 1}:${o.index}`))
  const key = makeKey(score.key, def.scale ?? score.scale, def.scale ? def.harmony : (def.harmony ?? score.harmony), def.shift)
  const meter: Meter = meters[def.meter ?? score.meter]
  const progression = readProgression(def.progressions[o.index % def.progressions.length], key)
  const bars = progression.length
  const chords: PlacedChord[] = []
  progression.forEach((bar, b) => {
    // Several chords share a bar by its beats.
    const starts = bar.map((_, i) => meter.pulses[Math.min(meter.pulses.length - 1, Math.round((i * meter.pulses.length) / bar.length))])
    bar.forEach((chord, i) => {
      chords.push({ chord, at: b * meter.steps + starts[i], length: (starts[i + 1] ?? meter.steps) - starts[i] })
    })
  })
  const w: Work = {
    rng,
    score,
    def,
    key,
    meter,
    step: 60 / (def.tempo ?? score.tempo) / meter.beat,
    bars,
    length: bars * meter.steps,
    chords,
    memory: { voicing: { ...o.memory?.voicing }, last: { ...o.memory?.last } },
    tune: [],
  }

  let slot = def.melody[o.index % def.melody.length] ?? '-'
  const first = def.melody.findIndex((m) => m !== '-')
  if (o.theme && o.index % def.melody.length === first) slot = o.theme.name
  const motif = slot === '-' ? null : o.theme?.name === slot ? o.theme : score.motifs[slot.replace('~', '')]

  const plays = (p: Part) => !p.turns || p.turns[o.index % p.turns.length] === 'x'
  const parts = Object.keys(def.parts).map((name) => ({ name, part: score.parts[name] }))
  const events: NoteEvent[] = []
  // The tune comes first, because everything else makes room for it.
  const leads = parts.filter((p) => p.part.role === 'melody' && plays(p.part))
  if (motif)
    for (const [i, { name, part }] of leads.entries()) {
      const line = writeMelody(w, name, part, motif, slot.endsWith('~'), i)
      if (i === 0) w.tune = line
      events.push(...line)
    }
  for (const { name, part } of parts) {
    if (!plays(part)) continue
    const r = rng.fork(name)
    switch (part.role) {
      case 'chords':
        events.push(...writeChords(w, name, part, r))
        break
      case 'arpeggio':
        events.push(...writeArpeggio(w, name, part, r))
        break
      case 'bass':
        events.push(...writeBass(w, name, part, r))
        break
      case 'counter':
        events.push(...writeCounter(w, name, part))
        break
      case 'shadow':
        events.push(...writeShadow(w, name, part, r))
        break
      case 'drone':
        events.push(...writeDrone(w, name, part))
        break
      case 'drums':
        events.push(...writeDrums(w, name, part, r))
        break
      case 'sparkle':
        events.push(...writeSparkle(w, name, part, r))
        break
    }
  }
  const swing = score.swing ?? 0
  for (const e of events) {
    if (swing > 0 && Math.round(e.at) % meter.beat === meter.beat / 2) e.at += (swing * meter.beat) / 2
    e.at = Math.max(0, e.at)
    e.velocity = Math.min(1, Math.max(0.05, e.velocity))
  }
  events.sort((a, b) => a.at - b.at || a.midi - b.midi)
  return {
    score: score.name,
    mood,
    index: o.index,
    key,
    meter,
    bars,
    step: w.step,
    length: w.length,
    chords,
    events,
    melody: motif ? slot : '-',
    memory: w.memory,
  }
}

const chordAt = (w: Work, at: number): PlacedChord => {
  let found = w.chords[0]
  for (const c of w.chords) if (c.at <= at + 0.01) found = c
  return found
}

/** People lean into the middle of a phrase and ease off at its end. */
const arc = (w: Work, at: number) => 0.9 + 0.14 * Math.sin(Math.PI * Math.min(1, at / w.length) ** 1.35)

/** Downbeats weigh most, then the other beats, then what falls between. */
function accent(w: Work, at: number): number {
  const s = Math.round(at) % w.meter.steps
  if (s === 0) return 0.84
  return w.meter.pulses.includes(s) ? 0.74 : s % 2 === 0 ? 0.62 : 0.55
}

/** Timing is never perfect. Returns steps. */
const human = (w: Work, r: Rng, ms = 5) => (r.gauss() * ms) / 1000 / w.step

const rangeOf = (p: Part) => p.range ?? findInstrument(p.instrument).range

// --- melody ---

interface Line {
  at: number
  length: number
  /** Scale step before it is fitted to the harmony. Null rests. */
  step: number | null
  bend: number
}

function writeMelody(w: Work, name: string, part: Part, motif: Motif, varied: boolean, voice: number): NoteEvent[] {
  const { key, meter } = w
  const r = w.rng.fork(`melody${voice > 0 ? voice : ''}`)
  const [low, high] = rangeOf(part)
  let source = resolve(motif, key.scale)
  if (varied) {
    const kind = r.pick(['invert', 'higher', 'lower', 'simple'])
    if (kind === 'invert') source = invert(source)
    if (kind === 'higher') source = shift(source, 2)
    if (kind === 'lower') source = shift(source, -2)
    if (kind === 'simple') source = simplify(source)
  }

  // Put the tune in the octave where it sits best, and keep it there.
  const steps = source.filter((n) => n.step !== null).map((n) => n.step as number)
  const middle = steps.reduce((a, b) => a + b, 0) / Math.max(1, steps.length)
  let base = low
  let gap = Infinity
  const used = w.memory.last[`${name}:octave`]
  for (let b = low - 12; b < high; b += 12) {
    // Stay where the last tune was unless another octave is clearly better.
    const d = Math.abs(stepToMidi(key, Math.round(middle), b) - (low * 0.45 + high * 0.55)) + (used === undefined || used === b ? 0 : 4)
    if (d < gap) {
      gap = d
      base = b
    }
  }

  w.memory.last[`${name}:octave`] = base

  const bars = splitBars(source, motif.bars)
  const line: Line[] = []
  const put = (notes: MotifNote[], bar: number, by: number) => {
    let t = 0
    const fine = notes.some((n) => n.length * meter.steps < 1.5)
    const grid = fine ? 1 : 2
    const onsets = notes.map((n) => {
      const at = Math.round((t * meter.steps) / grid) * grid
      t += n.length
      return at
    })
    notes.forEach((n, i) => {
      const end = onsets[i + 1] ?? meter.steps
      if (end > onsets[i])
        line.push({ at: bar * meter.steps + onsets[i], length: end - onsets[i], step: n.step === null ? null : n.step + by, bend: n.bend })
    })
  }
  /** The shift that makes a bar's strong notes agree with the chord under it. */
  const fitting = (notes: MotifNote[], bar: number, wish: number): number => {
    let best = wish
    let least = Infinity
    for (let k = wish - 3; k <= wish + 3; k++) {
      let cost = Math.abs(k - wish) * 0.8
      let t = 0
      for (const n of notes) {
        const at = bar * meter.steps + t * meter.steps
        if (n.step !== null) {
          const midi = stepToMidi(key, n.step + k, base) + n.bend
          if (!rests(chordAt(w, at).chord, midi)) cost += n.length * 4 + (t === 0 ? 1.5 : 0)
          if (midi < low || midi > high) cost += 8
        }
        t += n.length
      }
      if (cost < least) {
        least = cost
        best = k
      }
    }
    return best
  }

  // Say it, say it again somewhere else, break it up, and bring it home.
  const closing = motif.bars >= w.bars ? 0 : w.bars >= 8 ? 2 : motif.bars === 1 ? 1 : 2
  const room = w.bars - closing
  let bar = 0
  let round = 0
  while (bar < room) {
    const left = room - bar
    if (round === 0) {
      for (let k = 0; k < Math.min(motif.bars, left); k++) put(bars[k], bar + k, 0)
      bar += motif.bars
    } else if (round === 1 && left >= 2 && motif.bars >= 2) {
      // A sequence: the same shape from another step, chosen to suit the harmony.
      const by = fitting([...bars[0]], bar, r.pick([-1, 1, 2]))
      for (let k = 0; k < 2; k++) put(bars[k], bar + k, k === 0 ? by : fitting(bars[k], bar + k, by))
      bar += 2
    } else {
      put(bars[0], bar, fitting(bars[0], bar, r.pick([1, 2, 3])))
      bar++
    }
    round++
  }

  const out: NoteEvent[] = []
  let prev = w.memory.last[name] ?? null
  line.forEach((n, i) => {
    if (n.step === null) return
    const before = line[i - 1]?.step ?? null
    const after = line[i + 1]?.step ?? null
    let midi = agree(w, stepToMidi(key, n.step, base) + n.bend, {
      chord: chordAt(w, n.at).chord,
      strong: heavy(meter, n.at),
      length: n.length,
      from: before === null ? null : before - n.step,
      to: after === null ? null : after - n.step,
      prev: before === n.step ? null : prev,
      r,
    })
    while (midi > high) midi -= 12
    while (midi < low) midi += 12
    if (prev !== null && i > 0 && Math.abs(midi - prev) > 12) midi += midi > prev ? -12 : 12
    prev = midi
    out.push({ part: name, at: n.at, length: n.length, midi, velocity: accent(w, n.at) * arc(w, n.at) })
  })
  if (closing > 0) out.push(...writeCadence(w, name, bars[0], base, prev ?? stepToMidi(key, 0, base), closing, [low, high], r))

  const touch = part.touch ?? 0.97
  const grace = part.grace ?? 0
  const decorated: NoteEvent[] = []
  out.forEach((e, i) => {
    e.velocity *= 1 + (e.midi - (low + high) / 2) * 0.006
    e.velocity += r.range(-0.04, 0.04)
    // Join notes, but breathe before the next idea.
    e.length *= touch
    const before = out[i - 1]
    if (grace > 0 && e.length >= meter.beat && r.chance(grace)) {
      const side = before && before.midi < e.midi ? -1 : 1
      const from = stepToMidi(key, midiToStep(key, e.midi, base) + side, base)
      const quick = Math.min(1, 0.085 / w.step)
      if (from !== e.midi) {
        decorated.push({ ...e, midi: from, length: quick, velocity: e.velocity * 0.8 })
        e.at += quick
        e.length -= quick
      }
    }
    e.at += human(w, r, 7)
    decorated.push(e)
  })
  w.memory.last[name] = out[out.length - 1]?.midi ?? w.memory.last[name]
  return decorated
}

/** Keep only the notes that carry the tune. */
function simplify(notes: readonly MotifNote[]): MotifNote[] {
  const out: MotifNote[] = []
  let filled = 0
  for (const n of notes) {
    // Short notes are swallowed by the one before, but never across a bar line.
    const inside = Math.abs(filled - Math.round(filled)) > 1e-3
    if (out.length > 0 && n.length < 0.2 && inside)
      out[out.length - 1] = { ...out[out.length - 1], length: out[out.length - 1].length + n.length }
    else out.push({ ...n })
    filled += n.length
  }
  return out
}

/** Cut a motif into bars. Each bar's lengths add up to one. */
function splitBars(notes: readonly MotifNote[], bars: number): MotifNote[][] {
  const out: MotifNote[][] = Array.from({ length: bars }, () => [])
  let t = 0
  for (const n of notes) {
    out[Math.min(bars - 1, Math.floor(t + 1e-4))].push(n)
    t += n.length
  }
  return out
}

/** The beats where a wrong note would stand out: the first of the bar, and its middle in longer bars. */
export function heavy(m: Meter, at: number): boolean {
  const s = Math.round(at) % m.steps
  return s === 0 || (m.pulses.length > 3 && s === m.pulses[2]) || (m.pulses.length === 2 && s === m.pulses[1])
}

/** Can a tune stop on this note without asking for more? Bare fifths leave room for anything that isn't right next to them. */
export function rests(chord: Chord, midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12
  if (chord.notes.includes(pc)) return true
  return chord.notes.length < 3 && chord.notes.every((c) => ![1, 11].includes((((c - pc) % 12) + 12) % 12))
}

interface Setting {
  chord: Chord
  /** On a beat that matters. */
  strong: boolean
  length: number
  /** Scale steps from this note to its neighbors. */
  from: number | null
  to: number | null
  /** Pitch of the note before, to avoid landing on it again. */
  prev: number | null
  r: Rng
}

/**
 * Make a melody note agree with the chord. Notes that matter should belong to
 * it. Others may pass by step. A note that clashes on a strong beat is kept
 * now and then if it resolves to its neighbor, because that tension is most
 * of what makes a tune ache.
 */
function agree(w: Work, midi: number, o: Setting): number {
  const pc = ((midi % 12) + 12) % 12
  if (rests(o.chord, midi)) return midi
  const { key } = w
  // A chord may raise or lower a step of the scale. The tune follows it.
  const altered = o.chord.notes.find((c) => {
    const d = (((c - pc) % 12) + 12) % 12
    return (d === 1 || d === 11) && !key.scale.includes((((c - key.tonic) % 12) + 12) % 12)
  })
  if (altered !== undefined) return midi + ((((altered - pc) % 12) + 12) % 12 === 1 ? 1 : -1)
  const near = (d: number | null) => d !== null && Math.abs(d) === 1
  // Just above a chord tone is harsher than just below it, so don't linger there.
  const sour = o.chord.notes.some((c) => (((pc - c) % 12) + 12) % 12 === 1)
  const passing = (near(o.to) || near(o.from)) && o.length <= w.meter.beat * (sour ? 0.51 : 1.01)
  if (!o.strong && passing) return midi
  if (near(o.to) && o.length <= w.meter.beat * 1.51 && o.r.chance(sour ? 0.15 : o.strong ? 0.35 : 0.6)) return midi
  // Move to the closest note that fits, but not onto the one just played.
  let best = midi
  let least = Infinity
  for (let d = -5; d <= 5; d++) {
    const m = midi + d
    if (!rests(o.chord, m) || !(key.scale.includes((((m - key.tonic) % 12) + 12) % 12) || o.chord.notes.includes(((m % 12) + 12) % 12)))
      continue
    const cost = Math.abs(d) + (m === o.prev ? 2.2 : 0) + (o.to !== null && Math.sign(d) === Math.sign(o.to) ? 0 : 0.3)
    if (cost < least) {
      least = cost
      best = m
    }
  }
  return best
}

/**
 * A path of single steps between two notes that lasts exactly `moves` notes.
 * With time to spare it wanders off first, toward `side`, and comes back.
 */
export function walk(from: number, to: number, moves: number, side: number): number[] {
  const far = Math.abs(to - from)
  if (moves <= far) return Array.from({ length: moves }, (_, i) => Math.round(from + ((to - from) * (i + 1)) / moves))
  const spare = moves - far
  const out: number[] = []
  const away = Math.floor(spare / 2)
  // Wander past the end that lies on that side.
  const turn = side > 0 ? Math.max(from, to) + away : Math.min(from, to) - away
  let s = from
  while (s !== turn) out.push((s += Math.sign(turn - s)))
  // An odd note out becomes a small leap at the turn.
  if (spare % 2 === 1) out.push((s += Math.sign(turn - from || side)))
  while (out.length < moves) out.push((s += Math.sign(to - s) || -side))
  out[moves - 1] = to
  return out.slice(0, moves)
}

/** Walk to a resting note and stay there. */
function writeCadence(
  w: Work,
  name: string,
  rhythm: readonly MotifNote[],
  base: number,
  from: number,
  bars: number,
  [low, high]: readonly [number, number],
  r: Rng,
): NoteEvent[] {
  const { key, meter } = w
  const end = w.chords[w.chords.length - 1]
  const lastBar = (w.bars - 1) * meter.steps
  const restAt = Math.max(lastBar, end.at)
  // Ending on the home chord closes the thought on the home note. Any other chord leaves it open.
  const home = end.chord.root === key.tonic && r.chance(0.85)
  const goals: number[] = []
  for (let m = from - 9; m <= from + 7; m++) {
    const pc = ((m % 12) + 12) % 12
    if (m < low || m > high || !end.chord.notes.includes(pc)) continue
    if (home && pc !== key.tonic) continue
    goals.push(m)
  }
  const goal =
    goals.length > 0 ? goals.reduce((a, b) => (Math.abs(b - from + 2) < Math.abs(a - from + 2) ? b : a)) : nearestChordTone(end.chord, from)
  const out: NoteEvent[] = []
  if (bars > 1) {
    const start = (w.bars - bars) * meter.steps
    const span = restAt - start
    // Borrow the rhythm of the tune, so the ending belongs to it.
    const onsets: number[] = []
    let t = 0
    for (const n of rhythm) {
      const at = Math.round((t * meter.steps) / 2) * 2
      if (n.step !== null && !onsets.includes(at) && at < span) onsets.push(at)
      t += n.length
    }
    if (onsets.length < 2) onsets.splice(0, onsets.length, 0, meter.pulses[Math.floor(meter.pulses.length / 2)])
    const a = midiToStep(key, from, base)
    const b = midiToStep(key, goal, base)
    // Come to rest from the step above, or from below when rising.
    const last = b + (a >= b ? 1 : -1)
    let before = from
    walk(a, last, onsets.length, stepToMidi(key, Math.max(a, last) + 1, base) <= high ? 1 : -1).forEach((step, i) => {
      const at = start + onsets[i]
      let midi = agree(w, stepToMidi(key, step, base), {
        chord: chordAt(w, at).chord,
        strong: heavy(meter, at) && i < onsets.length - 1,
        length: 2,
        from: 1,
        to: 1,
        prev: before,
        r,
      })
      while (midi > high) midi -= 12
      while (midi < low) midi += 12
      before = midi
      out.push({ part: name, at, length: (onsets[i + 1] ?? span) - onsets[i], midi, velocity: accent(w, at) * arc(w, at) })
    })
  }
  const stay = w.length - restAt
  out.push({ part: name, at: restAt, length: Math.max(meter.beat, stay * 0.8), midi: goal, velocity: 0.7 * arc(w, restAt) })
  return out
}

// --- accompaniment ---

function writeChords(w: Work, name: string, part: Extract<Part, { role: 'chords' }>, r: Rng): NoteEvent[] {
  const [low, high] = rangeOf(part)
  const held = findInstrument(part.instrument).kind === 'held'
  const out: NoteEvent[] = []
  const sounding = new Map<number, NoteEvent>()
  for (const c of w.chords) {
    const notes = voiceChord(c.chord, w.memory.voicing[name] ?? null, { low, high, voices: part.voices ?? 4 })
    w.memory.voicing[name] = notes
    if (part.rhythm) {
      for (const hit of strikes(part.rhythm, c.at, c.length))
        notes.forEach((midi, i) => {
          out.push({
            part: name,
            at: hit.at + human(w, r, 3) + (held ? 0 : (i * 0.009) / w.step),
            length: hit.length * (part.touch ?? 0.9),
            midi,
            velocity: hit.velocity * arc(w, hit.at),
          })
        })
      continue
    }
    const now = new Set(notes)
    for (const [midi] of sounding) if (!now.has(midi)) sounding.delete(midi)
    notes.forEach((midi, i) => {
      // Bows and breath hold a shared note across the change. Strings are plucked again.
      const same = held ? sounding.get(midi) : undefined
      if (same) {
        same.length = c.at + c.length - same.at
        return
      }
      const e = {
        part: name,
        at: c.at + (held ? 0 : human(w, r, 4) + (i * 0.016) / w.step),
        length: c.length * (part.touch ?? 1),
        midi,
        velocity: 0.68 * arc(w, c.at) + r.range(-0.03, 0.03),
      }
      sounding.set(midi, e)
      out.push(e)
    })
  }
  return out
}

/** Read a rhythm pattern between two moments. */
function strikes(pattern: string, from: number, length: number) {
  const hits: { at: number; length: number; velocity: number }[] = []
  for (let s = from; s < from + length; s++) {
    const c = pattern[s % pattern.length]
    if (c === '.' || c === '-') continue
    hits.push({ at: s, length: 1, velocity: c === 'X' ? 0.92 : c === 'x' ? 0.7 : 0.46 })
  }
  hits.forEach((h, i) => {
    h.length = (hits[i + 1]?.at ?? from + length) - h.at
  })
  return hits
}

/** Chord tones stacked upward, starting near where the last stack did. */
function stack(chord: Chord, low: number, high: number, count: number, near: number | undefined): number[] {
  const pool: number[] = []
  for (let m = low; m <= high; m++) if (chord.notes.includes(m % 12)) pool.push(m)
  let start = 0
  if (near !== undefined)
    pool.forEach((m, i) => {
      if (i + count <= pool.length && Math.abs(m - near) < Math.abs(pool[start] - near)) start = i
    })
  return pool.slice(start, start + count)
}

function writeArpeggio(w: Work, name: string, part: Extract<Part, { role: 'arpeggio' }>, r: Rng): NoteEvent[] {
  const [low, high] = rangeOf(part)
  const out: NoteEvent[] = []
  for (const c of w.chords) {
    const notes = stack(c.chord, low, high, part.voices ?? 5, w.memory.last[name])
    if (notes.length === 0) continue
    w.memory.last[name] = notes[0]
    for (let s = c.at; s < c.at + c.length; s++) {
      const ch = part.pattern[s % part.pattern.length]
      if (ch < '0' || ch > '9') continue
      let gap = 1
      while (s + gap < c.at + c.length && !/\d/.test(part.pattern[(s + gap) % part.pattern.length])) gap++
      const i = Number(ch)
      const midi = notes[i % notes.length] + (i >= notes.length && notes[i % notes.length] + 12 <= high ? 12 : 0)
      // Let strings ring over each other unless told otherwise, but not into the next chord.
      const ring = Math.min(gap * (part.touch ?? 2.4), c.at + c.length - s + 0.5)
      out.push({ part: name, at: s + human(w, r, 4), length: ring, midi, velocity: accent(w, s) * arc(w, s) * 0.92 + r.range(-0.05, 0.05) })
    }
  }
  return out
}

function writeBass(w: Work, name: string, part: Extract<Part, { role: 'bass' }>, r: Rng): NoteEvent[] {
  const [low, high] = rangeOf(part)
  const out: NoteEvent[] = []
  let prev = w.memory.last[name] ?? (low + high) / 2 - 3
  const near = (pc: number, to: number) => {
    let best = low
    let gap = Infinity
    for (let m = low; m <= high; m++) {
      if (m % 12 !== pc) continue
      const d = Math.abs(m - to) + Math.max(0, m - (low + high) / 2 - 4) * 0.5
      if (d < gap) {
        gap = d
        best = m
      }
    }
    return best
  }
  for (const [i, c] of w.chords.entries()) {
    const root = near(c.chord.bass, prev)
    const fifth = c.chord.notes[c.chord.notes.length > 2 ? 2 : 1]
    prev = root
    for (let s = c.at; s < c.at + c.length; s++) {
      const ch = part.pattern[s % part.pattern.length]
      // A new chord always gets its root, whatever the pattern says.
      const want = s === c.at && ch === '-' ? 'R' : ch
      if (want === '.' || want === '-') continue
      let gap = 1
      while (s + gap < c.at + c.length && part.pattern[(s + gap) % part.pattern.length] === '-') gap++
      let midi = root
      if (want === '5') midi = near(fifth, root + 5)
      else if (want === '3') midi = near(c.chord.notes[1], root + 4)
      else if (want === '8') midi = root + 12 <= high ? root + 12 : root
      else if (want === 'A') {
        // Step into the next chord from next door.
        const goal = near((w.chords[i + 1] ?? w.chords[0]).chord.bass, root)
        midi = stepToMidi(w.key, midiToStep(w.key, goal, low) + (goal > root ? -1 : 1), low)
        if (midi < low) midi += 12
      }
      out.push({ part: name, at: s + human(w, r, 3), length: gap * (part.touch ?? 0.95), midi, velocity: accent(w, s) * arc(w, s) + 0.06 })
    }
  }
  w.memory.last[name] = prev
  return out
}

function writeDrone(w: Work, name: string, part: Extract<Part, { role: 'drone' }>): NoteEvent[] {
  const [low, high] = rangeOf(part)
  const root = low + ((((w.key.tonic - low) % 12) + 12) % 12)
  const notes = [root]
  if (root + 7 <= high && part.fifth !== false) notes.push(root + 7)
  if (root + 12 <= high) notes.push(root + 12)
  return notes.map((midi, i) => ({ part: name, at: 0, length: w.length, midi, velocity: i === 0 ? 0.65 : 0.5 }))
}

/** A slow line of chord tones that moves opposite the tune where it can. */
function writeCounter(w: Work, name: string, part: Part): NoteEvent[] {
  const [low, high] = rangeOf(part)
  const out: NoteEvent[] = []
  let prev = w.memory.last[name] ?? Math.round((low + high) / 2)
  const tuneAt = (t: number) => {
    let last: NoteEvent | null = null
    for (const e of w.tune) if (e.at <= t + 0.2 && e.at + e.length > t) last = e
    return last?.midi ?? null
  }
  for (const c of w.chords) {
    const tune = tuneAt(c.at)
    const later = tuneAt(c.at + c.length * 0.6)
    const rising = tune !== null && later !== null ? Math.sign(later - tune) : 0
    let best = prev
    let least = Infinity
    for (let m = low; m <= high; m++) {
      const pc = m % 12
      if (!c.chord.notes.includes(pc)) continue
      let cost = Math.abs(m - prev)
      if (m === prev) cost += 1.6
      if (tune !== null) {
        const apart = Math.abs(tune - m) % 12
        if (apart === 0) cost += 4
        if (Math.abs(tune - m) < 3) cost += 6
        if (rising !== 0 && Math.sign(m - prev) === rising) cost += 1.5
      }
      // Thirds and sevenths color the chord. The bass already has the root.
      if (pc === c.chord.root) cost += 1.2
      cost += Math.abs(m - (low + high) / 2) * 0.12
      if (cost < least) {
        least = cost
        best = m
      }
    }
    // Fill a skip of a third with the note between, on the weak half of the chord before.
    const before = out[out.length - 1]
    if (before && c.length >= w.meter.beat * 2) {
      const a = midiToStep(w.key, before.midi, low)
      const b = midiToStep(w.key, best, low)
      const between = stepToMidi(w.key, (a + b) / 2, low)
      const under = chordAt(w, c.at - 1).chord
      const clash = under.notes.some((n) => ((((between - n) % 12) + 12) % 12) % 10 === 1)
      if (Math.abs(b - a) === 2 && !clash && before.length >= w.meter.beat * 2) {
        const part2 = w.meter.beat
        before.length -= part2
        out.push({ part: name, at: c.at - part2, length: part2, midi: between, velocity: 0.55 * arc(w, c.at) })
      }
    }
    const last = out[out.length - 1]
    if (last && last.midi === best) last.length = c.at + c.length - last.at
    else out.push({ part: name, at: c.at, length: c.length, midi: best, velocity: 0.62 * arc(w, c.at) })
    prev = best
  }
  w.memory.last[name] = prev
  return out
}

function writeShadow(w: Work, name: string, part: Extract<Part, { role: 'shadow' }>, r: Rng): NoteEvent[] {
  const [low, high] = rangeOf(part)
  const by = (part.octaves ?? -1) * 12
  const out: NoteEvent[] = []
  for (const e of w.tune) {
    // Quick decorations belong to the leader.
    if (e.length * w.step < 0.16) continue
    let midi = e.midi + by
    while (midi < low) midi += 12
    while (midi > high) midi -= 12
    out.push({
      ...e,
      part: name,
      midi,
      at: e.at + Math.max(0, r.range(0.004, 0.03)) / w.step,
      velocity: e.velocity * 0.85,
      length: e.length * (part.touch ?? 1),
    })
  }
  return out
}

function writeDrums(w: Work, name: string, part: Extract<Part, { role: 'drums' }>, r: Rng): NoteEvent[] {
  const out: NoteEvent[] = []
  const drums = new Set([...Object.keys(part.hits), ...Object.keys(part.fill ?? {})])
  for (const drum of drums) {
    const main = part.hits[drum] ?? '.'
    for (let s = 0; s < w.length; s++) {
      const filling = part.fill !== undefined && s >= w.length - w.meter.steps
      const pattern = filling ? (part.fill?.[drum] ?? '.') : main
      const c = pattern[s % pattern.length]
      if (c === '.' || c === '-') continue
      const v = c === 'X' ? 0.95 : c === 'x' ? 0.7 : 0.42
      out.push({ part: name, at: s + human(w, r, 3.5), length: 1, midi: 0, velocity: v * arc(w, s) + r.range(-0.05, 0.05), drum })
    }
  }
  return out
}

function writeSparkle(w: Work, name: string, part: Extract<Part, { role: 'sparkle' }>, r: Rng): NoteEvent[] {
  const [low, high] = rangeOf(part)
  const out: NoteEvent[] = []
  for (let b = 0; b < w.bars; b++)
    for (const p of w.meter.pulses) {
      if (!r.chance(part.chance)) continue
      const at = b * w.meter.steps + p + r.pick([0, 0, 2])
      const { chord } = chordAt(w, at)
      const pool: number[] = []
      for (let m = low; m <= high; m++) if (chord.notes.includes(m % 12)) pool.push(m)
      if (pool.length === 0) continue
      // Usually one note, sometimes a little fall.
      const run = r.pick([1, 1, 2, 3])
      const top = r.int(Math.min(run - 1, pool.length - 1), pool.length - 1)
      for (let k = 0; k < run && top - k >= 0 && at + k * 2 < w.length; k++) {
        // Stop at a change of chord.
        if (chordAt(w, at + k * 2).chord !== chord) break
        out.push({ part: name, at: at + k * 2 + human(w, r, 6), length: 6, midi: pool[top - k], velocity: r.range(0.35, 0.62) - k * 0.06 })
      }
    }
  return out
}
