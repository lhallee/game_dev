import type { Curve, FilterSpec } from './dsp.ts'

/**
 * How loud a sound is in the world. It sets the level a sound is balanced to
 * and how far it carries, so a mix stays believable without tuning each sound.
 *
 *   whisper  cloth, a page turning           soft    footsteps, small creatures
 *   normal   weapons, voices, most magic     loud    heavy blows, roars, big spells
 *   huge     explosions, thunder, collapse   ui      menus and pickups, never placed in the world
 */
export type Loudness = 'whisper' | 'soft' | 'normal' | 'loud' | 'huge' | 'ui'

export type BusName = 'effects' | 'ambience' | 'voice' | 'interface' | 'music'

export type Material =
  'wood' | 'hollow' | 'stone' | 'blade' | 'plate' | 'glass' | 'crystal' | 'bell' | 'bone' | 'ice' | 'skin' | 'flesh' | 'coin'

export type Vowel = 'a' | 'e' | 'i' | 'o' | 'u' | 'uh' | 'ae' | 'mm'

/**
 * `[attack, hold, decay]` in seconds, where decay falls away naturally. Or a
 * list of `[seconds, level]` points. Or `'hold'`: steady for the length of a loop.
 */
export type Envelope =
  readonly [attack: number, hold: number, decay: number] | readonly (readonly [seconds: number, level: number])[] | 'hold'

interface LayerBase {
  /** Seconds after the sound begins. */
  at?: number
  /** Decibels relative to the other layers. */
  gain?: number
  filters?: readonly FilterSpec[]
  /** Saturation, 0..1. */
  drive?: number
  /** Loudness wobble. `random` drifts instead of repeating, for flames and wind. */
  tremolo?: { rate: Curve; depth: number; shape?: 'sine' | 'random' }
  /** Position between the speakers, -1..1. Stereo sounds only. */
  pan?: number
  /** How different left and right are, 0..1. Stereo sounds only. */
  width?: number
  /** Share sent to the sound's own reverb. Defaults to 1. */
  wet?: number
  /** Random differences between variations: semitones, decibels, and seconds. */
  vary?: { pitch?: number; gain?: number; at?: number }
}

/** Air, hiss, rumble. The raw material of wind, cloth, fire, and impacts. */
export interface NoiseLayer extends LayerBase {
  kind: 'noise'
  env: Envelope
  color?: 'white' | 'pink' | 'brown'
  /** Ring a material with the noise instead of hearing it directly: scraping, dragging, bowing. */
  through?: { material: Material; freq: number; decay?: number }
}

export interface ToneLayer extends LayerBase {
  kind: 'tone'
  env: Envelope
  freq: Curve
  wave?: 'sine' | 'triangle' | 'saw' | 'square'
  /** Copies spread by `detune` cents, for thickness. */
  unison?: number
  detune?: number
  /** Notes above `freq` in semitones, played together. */
  chord?: readonly number[]
  /** Frequency modulation: bells and growls. `index` is brightness. */
  fm?: { ratio: number; index: Curve }
  vibrato?: { rate: number; depth: number; delay?: number }
  /** Random pitch drift in semitones, for unsteady and organic tones. */
  drift?: number
}

/** Something solid being struck. */
export interface StrikeLayer extends LayerBase {
  kind: 'strike'
  material: Material
  /** Lowest ringing pitch, in Hz. Bigger objects ring lower. */
  freq: number
  /** Multiplies how long it rings. */
  decay?: number
  /** 0 is a soft mallet or fist, 1 is steel on stone. */
  hardness?: number
  /** Pitch at the moment of impact relative to rest, in semitones. Drums and thuds drop. */
  bend?: number
}

/** A plucked string. */
export interface PluckLayer extends LayerBase {
  kind: 'pluck'
  freq: number
  decay: number
  /** 0 dull, 1 bright. */
  bright?: number
  /** Where along the string it is plucked, 0..0.5. */
  position?: number
  chord?: readonly number[]
  /** Seconds between the notes of a chord. */
  strum?: number
}

/** Many tiny sounds: gravel, sparks, crackling, rain, sparkles. */
export interface GrainLayer extends LayerBase {
  kind: 'grains'
  /** Grains per second over time. The curve's last point ends the layer. A single number is steady for the length of a loop. */
  density: number | readonly (readonly [seconds: number, perSecond: number])[]
  grain: 'noise' | 'ping' | 'chirp' | 'click'
  /** Range of pitches in Hz. Give curves to make the range move. */
  freq: readonly [low: Curve, high: Curve]
  /** Length of each grain in seconds. */
  length: readonly [number, number]
  /** Spread of loudness in decibels below the loudest grain. */
  range?: number
  /** For `ping` and `chirp`: choose only these notes, in semitones above D. */
  notes?: readonly number[]
  /** For `chirp`: how far the pitch travels, in semitones. */
  sweep?: number
  /** For `noise`: resonance. Higher whistles. */
  q?: number
}

/** A throat: speech, song, growls, and roars. */
export interface VoiceLayer extends LayerBase {
  kind: 'voice'
  env: Envelope
  freq: Curve
  vowel: Vowel | readonly (readonly [seconds: number, vowel: Vowel])[]
  /** Body size. 1 is an adult person, 0.7 a small animal, 2 a giant. Bigger is darker. */
  size?: number
  /** Air mixed with the voice, 0..1. */
  breath?: number
  /** Roughness from uneven pulses, 0..1. Growls are high. */
  rasp?: number
  vibrato?: { rate: number; depth: number; delay?: number }
  drift?: number
}

export type Layer = NoiseLayer | ToneLayer | StrikeLayer | PluckLayer | GrainLayer | VoiceLayer

/** A sound as data. It is rendered once per variation and then played from memory. */
export interface SoundDef {
  /** `group/thing-detail`, such as `step/snow-run`. */
  name: string
  loudness: Loudness
  layers: readonly Layer[]
  bus?: BusName
  /** Decibels above or below its loudness class. */
  level?: number
  /** How far it carries, when that differs from how loud it is mixed. A hawk is quiet in the mix but heard across a valley. */
  carry?: Loudness
  /** How many different takes to render. Repeated sounds need more. */
  variations?: number
  stereo?: boolean
  /** Make a seamless loop of this many seconds. */
  loop?: number
  /** Authored in D. During play it shifts to fit the key of the music. */
  tuned?: boolean
  /** A tail that belongs to the sound itself, on top of the room's. */
  reverb?: { decay: number; size?: number; damp?: number; mix: number }
  /** Echoes: seconds apart, and how much each repeat keeps. */
  echo?: { time: number; feedback: number; mix: number; damp?: number }
  filters?: readonly FilterSpec[]
  drive?: number
  /** Extra random pitch each time it plays, in semitones. Defaults to 0.6. */
  scatter?: number
  /** Most copies playing at once. Defaults to 6. */
  limit?: number
  /** Shortest time between two plays, in seconds. Defaults to 0.03. */
  cooldown?: number
  /** Kept when voices run out. Defaults follow the loudness class. */
  priority?: number
  /** Fade when stopped, in seconds. */
  release?: number
  /** One sentence for people choosing sounds. */
  about?: string
}

/** Check a definition and return it. */
export function defineSound(d: SoundDef): SoundDef {
  if (!/^[a-z0-9]+(\/[a-z0-9]+(-[a-z0-9]+)*)+$/.test(d.name)) {
    throw new Error(`Sound name "${d.name}" should look like "group/thing-detail", in lowercase`)
  }
  if (d.layers.length === 0) throw new Error(`Sound "${d.name}" has no layers`)
  return d
}
