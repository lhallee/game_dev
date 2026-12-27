// Start here: `audioModule()` in your game, then `game.service('audio')`.
export * from './ambience/ambience.ts'
export {
  type AmbienceMix,
  allBeds,
  allCalls,
  type Bed,
  type Call,
  calmDay,
  defineBed,
  defineCall,
  mixAmbience,
  nightAt,
  type Scene,
  type Surroundings,
} from './ambience/surroundings.ts'
export { type BounceOptions, bounce } from './bounce.ts'
export { SoundBank, SynthQueue } from './engine/bank.ts'
export { defaultVolumes, Mixer, mix, sliderGain, type VolumeSettings } from './engine/mixer.ts'
export { type Room, type RoomName, rooms } from './engine/rooms.ts'
export { AudioEngine, type AudioOptions, type PlayOptions, SAMPLE_RATE, type SoundHandle } from './engine/service.ts'
export { type Carry, carry, type Ears, space } from './engine/space.ts'
export { defineRule, dropRule, type MapContext, type MapOptions, SoundMap, type SoundRule, soundFor, soundMap } from './map.ts'
export { type AudioModuleOptions, audioModule, GameAudio } from './module.ts'
export { type ComposeOptions, compose, type NoteEvent, type Phrase } from './music/composer.ts'
export { allCues, type Cue, defineCue, readCue } from './music/cues.ts'
export { type DirectorOptions, MusicDirector } from './music/director.ts'
export { allInstruments, findInstrument, type Instrument, registerInstruments, renderNote } from './music/instruments.ts'
export { allMotifs, defineMotif, findMotif, type Motif } from './music/motif.ts'
export { renderMusic } from './music/offline.ts'
export { type MusicOptions, MusicPlayer } from './music/player.ts'
export { review } from './music/review.ts'
export {
  allScores,
  defineScore,
  findScore,
  type Mood,
  type MoodDef,
  moodOf,
  type Part,
  registerScores,
  type ScoreDef,
} from './music/score.ts'
export * from './music/scores/index.ts'
export { allStingers, defineStinger, type Stinger } from './music/stingers.ts'
export { type Key, makeKey, type ScaleName, scales } from './music/theory.ts'
export { aliasSound, allSounds, findSound, matchSounds, registerSounds, similarSounds } from './sounds/index.ts'
export { centroid, heat, loudness, report, spectrogram } from './synth/analyze.ts'
export { levels, type Rendered, renderSound } from './synth/render.ts'
export { defineSound, type Layer, type Loudness, type SoundDef } from './synth/types.ts'
export { type SayOptions, Speaker, type Speech } from './voice/speaker.ts'
export { type Manner, manners, planSpeech } from './voice/speech.ts'
export { allVoices, defineVoice, findVoice, Voice, type VoiceDef } from './voice/voices.ts'
