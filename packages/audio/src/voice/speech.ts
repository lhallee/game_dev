import { clamp, hashString, Rng } from '@gf/core'
import type { Layer, SoundDef, Vowel } from '../synth/types.ts'
import type { VoiceDef } from './voices.ts'

/** Seconds of rest after each mark. The typewriter in `@gf/ui` rests for the same time, so they stay together. */
const rests: Record<string, number> = {
  '.': 0.3,
  '!': 0.3,
  '?': 0.32,
  '…': 0.4,
  ',': 0.13,
  ';': 0.18,
  ':': 0.18,
  '—': 0.2,
  '–': 0.2,
  '。': 0.3,
  '、': 0.14,
  '！': 0.3,
  '？': 0.32,
}

export interface Manner {
  /** Semitones above the usual pitch. */
  pitch?: number
  /** Multiplies how fast syllables come. */
  speed?: number
  /** Multiplies how much the pitch moves. */
  lilt?: number
  /** Decibels. */
  gain?: number
  /** Pitch falls (negative) or rises across each sentence, in semitones. */
  slope?: number
}

/** How feelings change a voice. Games can add their own. */
export const manners: Record<string, Manner> = {
  neutral: {},
  warm: { pitch: -0.5, speed: 0.95, lilt: 1.15, slope: -1.5 },
  happy: { pitch: 2, speed: 1.12, lilt: 1.5, gain: 1 },
  amused: { pitch: 1, speed: 1.05, lilt: 1.5 },
  wry: { pitch: -0.5, speed: 0.9, lilt: 1.3, slope: -3 },
  sad: { pitch: -1.5, speed: 0.72, lilt: 0.6, gain: -3, slope: -4 },
  tired: { pitch: -2, speed: 0.7, lilt: 0.5, gain: -3, slope: -4 },
  grim: { pitch: -2, speed: 0.82, lilt: 0.5, slope: -3 },
  angry: { pitch: 1.5, speed: 1.15, lilt: 1.3, gain: 3.5, slope: -1 },
  bitter: { pitch: -1, speed: 0.9, lilt: 0.8, slope: -3 },
  cold: { pitch: -1.5, speed: 0.88, lilt: 0.35 },
  wary: { pitch: 0.5, speed: 0.9, lilt: 0.7, gain: -2, slope: 1 },
  afraid: { pitch: 3, speed: 1.25, lilt: 1.2, gain: -1, slope: 2 },
  surprised: { pitch: 3.5, speed: 1.1, lilt: 1.7, gain: 1.5, slope: 2 },
  thoughtful: { pitch: -0.5, speed: 0.75, lilt: 0.9, gain: -1.5 },
  proud: { pitch: 0.5, speed: 0.9, lilt: 1.1, gain: 1.5 },
  ashamed: { pitch: -1, speed: 0.78, lilt: 0.5, gain: -4, slope: -3 },
  determined: { pitch: 0, speed: 0.95, lilt: 0.8, gain: 2, slope: -1.5 },
  whisper: { pitch: 0, speed: 0.9, lilt: 0.4, gain: -9 },
  shout: { pitch: 4, speed: 1, lilt: 1.2, gain: 6 },
}

type Onset = 'stop' | 'soft' | 'air' | 'open'
const VOWELS = ['a', 'e', 'i', 'o', 'u', 'uh'] as const
type Spoken = (typeof VOWELS)[number]

export interface Syllable {
  /** Seconds from the start of the line. */
  at: number
  /** Such as `stop-a`. */
  shape: string
  /** Pitch multiplier. */
  pitch: number
  gain: number
  /** How many characters have appeared by now. */
  chars: number
  /** Opening of the mouth, 0..1, for lip movement. */
  open: number
}

export interface SpeechPlan {
  syllables: Syllable[]
  /** Total length, with the closing rest. */
  seconds: number
}

const vowelOf: Record<string, Spoken> = {
  a: 'a',
  á: 'a',
  à: 'a',
  ä: 'a',
  â: 'a',
  e: 'e',
  é: 'e',
  è: 'e',
  ê: 'e',
  i: 'i',
  í: 'i',
  y: 'i',
  o: 'o',
  ó: 'o',
  ö: 'o',
  ô: 'o',
  u: 'u',
  ú: 'u',
  ü: 'u',
}
const onsetOf = (c: string): Onset => ('bdgptkcqjx'.includes(c) ? 'stop' : 'sfhzßç'.includes(c) ? 'air' : 'soft')
const openness: Record<Spoken, number> = { a: 1, e: 0.65, i: 0.35, o: 0.75, u: 0.4, uh: 0.55 }

/**
 * Turn text into syllables that begin as their letters appear. The same text
 * always gives the same speech. `perSecond` is the speed of the typewriter.
 */
export function planSpeech(text: string, voice: VoiceDef, o: { perSecond?: number; mood?: string } = {}): SpeechPlan {
  const plain = text.replace(/\*/g, '')
  const chars = [...plain]
  const m = manners[o.mood ?? 'neutral'] ?? manners.neutral
  const perSecond = Math.max(4, o.perSecond ?? 48)
  const least = 1 / ((voice.speed ?? 9) * (m.speed ?? 1))
  const rng = new Rng(hashString(plain))
  const lilt = (voice.lilt ?? 0.8) * (m.lilt ?? 1)
  const out: Syllable[] = []

  let time = 0
  let word = ''
  let wordAt = 0
  let wordChars = 0
  let last = -1
  // Position in the sentence, for its rise and fall.
  let sentence = 0
  const ends = sentenceEnds(chars)
  let tune = rng.range(-1, 1)
  const speakWord = (end: number) => {
    if (!word) return
    const span = time - wordAt
    const parts = split(word.toLowerCase())
    const loud = word.length > 1 && word === word.toUpperCase() && word !== word.toLowerCase()
    const e = ends[sentence]
    const progress = clamp((end - e.from) / Math.max(1, e.to - e.from), 0, 1)
    // Voices sink as breath runs out, and lift at the end of a question.
    const arc = (m.slope ?? -2) * progress + (e.asks ? (5 * Math.max(0, progress - 0.6)) / 0.4 : 0) + (e.shouts ? 1.5 : 0)
    parts.forEach((p, i) => {
      const at = wordAt + (span * i) / parts.length
      if (at - last < least * 0.92) return
      last = at
      tune += rng.range(-1.6, 1.6)
      tune *= 0.7
      const stress = i === 0 && parts.length > 1 ? 1 : 0
      out.push({
        at,
        shape: voice.style === 'hum' ? 'hum' : `${p.onset}-${p.vowel}`,
        pitch: 2 ** (((m.pitch ?? 0) + arc + tune * lilt * 1.3 + stress * lilt) / 12),
        gain: 10 ** (((m.gain ?? 0) + (loud || e.shouts ? 2.5 : 0) + stress * 1.2 + rng.range(-1.5, 0)) / 20),
        chars: wordChars + Math.round((word.length * (i + 1)) / parts.length),
        open: openness[p.vowel],
      })
    })
    word = ''
  }
  chars.forEach((c, i) => {
    if (/[\p{L}\p{N}'’]/u.test(c)) {
      if (!word) {
        wordAt = time
        wordChars = i
      }
      word += c
      time += 1 / perSecond
      return
    }
    speakWord(i)
    time += 1 / perSecond
    const next = chars[i + 1]
    if (rests[c] && (next === undefined || /[\s”’"')]/.test(next))) time += rests[c]
    if (i >= ends[sentence].to && sentence < ends.length - 1) {
      sentence++
      tune = rng.range(-1, 1)
    }
  })
  speakWord(chars.length)
  return { syllables: out, seconds: Math.max(time, (out.at(-1)?.at ?? 0) + 0.2) }
}

function sentenceEnds(chars: string[]) {
  const out: { from: number; to: number; asks: boolean; shouts: boolean }[] = []
  let from = 0
  chars.forEach((c, i) => {
    if (!'.!?…。！？'.includes(c)) return
    out.push({ from, to: i, asks: c === '?' || c === '？', shouts: c === '!' || c === '！' })
    from = i + 1
  })
  if (from < chars.length || out.length === 0) out.push({ from, to: chars.length, asks: false, shouts: false })
  return out
}

/** Split a word into onset and vowel pairs, by its spelling. Scripts without these letters get sounds from their codes. */
function split(word: string): { onset: Onset; vowel: Spoken }[] {
  const out: { onset: Onset; vowel: Spoken }[] = []
  let onset: Onset = 'open'
  let inVowel = false
  const letters = [...word]
  letters.forEach((c, i) => {
    const v = vowelOf[c]
    // A lone "e" at the end is usually silent, and "y" before a vowel isn't one.
    const silent = c === 'e' && i === letters.length - 1 && out.length > 0
    if (v && !silent && !(c === 'y' && vowelOf[letters[i + 1] ?? ''])) {
      if (!inVowel) out.push({ onset, vowel: v })
      inVowel = true
      onset = 'soft'
      return
    }
    inVowel = false
    if (/[a-zßç]/.test(c)) onset = onsetOf(c)
    else if (/\p{L}/u.test(c)) {
      const h = hashString(c)
      out.push({ onset: (['stop', 'soft', 'air', 'open'] as const)[h % 4], vowel: VOWELS[(h >>> 4) % VOWELS.length] })
    }
  })
  if (out.length === 0) out.push({ onset: onset === 'open' ? 'soft' : onset, vowel: 'uh' })
  return out
}

/** Shapes a voice needs, for making them ahead of time. */
export const speechShapes = (v: VoiceDef): string[] =>
  v.style === 'hum'
    ? ['hum']
    : v.style === 'blip' || v.style === 'none'
      ? []
      : (['stop', 'soft', 'air', 'open'] as const).flatMap((o) => VOWELS.map((x) => `${o}-${x}`))

/** Build the sound of one syllable in someone's voice. */
export function syllable(id: string, v: VoiceDef, shape: string): SoundDef {
  const [onset, vowel] = shape.split('-') as [Onset | 'hum', Spoken | undefined]
  const f = v.pitch
  const size = v.size ?? 1
  // Low voices speak in longer syllables.
  const k = clamp((150 / f) ** 0.25, 0.8, 1.35)
  const start: Vowel = onset === 'soft' || onset === 'hum' ? 'mm' : onset === 'stop' ? 'uh' : ((vowel ?? 'mm') as Vowel)
  const target: Vowel = vowel ?? 'mm'
  const lead = onset === 'air' ? 0.035 : 0
  const attack = onset === 'stop' ? 0.007 : onset === 'open' ? 0.018 : 0.026
  const layers: Layer[] = [
    {
      kind: 'voice',
      at: lead,
      freq: [
        [0, f * 1.03],
        [0.05 * k, f * 1.01],
        [0.18 * k, f * 0.93],
      ],
      size,
      breath: 0.08 + 0.5 * (v.breath ?? 0.15),
      rasp: v.rasp ?? 0.1,
      drift: 0.15,
      vowel:
        start === target
          ? target
          : [
              [0, start],
              [0.045 * k, target],
              [0.2 * k, target],
            ],
      env: [attack, 0.055 * k, 0.085 * k],
    },
  ]
  if (onset === 'stop')
    layers.push({ kind: 'noise', env: [0.001, 0.004, 0.016], gain: -13, filters: [{ type: 'band', freq: 2300 / size ** 0.5, q: 0.8 }] })
  if (onset === 'air')
    layers.push({ kind: 'noise', env: [0.012, 0.022, 0.03], gain: -17, filters: [{ type: 'high', freq: 3400 / size ** 0.5 }] })
  return {
    name: `speech/${id}-${shape}`,
    loudness: 'normal',
    level: 2,
    bus: 'voice',
    variations: 1,
    scatter: 0.12,
    limit: 3,
    cooldown: 0,
    priority: 7,
    layers,
  }
}
