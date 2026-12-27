import { Player, Transform } from '@gf/core'
import { Vector3 } from 'three'
import type { BounceOptions } from '../bounce.ts'
import type { GameAudio } from '../module.ts'
import { findScore, type Mood, registerScores } from '../music/score.ts'

/**
 * Scenes for checking the whole mix, recorded by `tools/lib/audio-live.ts`. Each covers
 * something that only shows up when everything plays together.
 */
export interface AudioScene extends BounceOptions {
  about: string
}

const at = (x: number, y = 1, z = 0) => new Vector3(x, y, z)
const still = { director: false, ambience: false } as const
const feel = (a: GameAudio, mood: Mood, intensity: number) => {
  a.music.setMood(mood)
  a.music.intensity = intensity
}

/** A WAV file made on the spot, standing in for a recording. */
function file(seconds: number, sample: (t: number) => number): string {
  const rate = 24000
  const n = Math.round(seconds * rate)
  const b = new DataView(new ArrayBuffer(44 + n * 2))
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) b.setUint8(at + i, s.charCodeAt(i))
  }
  text(0, 'RIFF')
  b.setUint32(4, 36 + n * 2, true)
  text(8, 'WAVEfmt ')
  b.setUint32(16, 16, true)
  b.setUint16(20, 1, true)
  b.setUint16(22, 1, true)
  b.setUint32(24, rate, true)
  b.setUint32(28, rate * 2, true)
  b.setUint16(32, 2, true)
  b.setUint16(34, 16, true)
  text(36, 'data')
  b.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, 32700 * sample(i / rate), true)
  return URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' }))
}
/** Notes of one pitch, struck `every` so many seconds. */
const pulses = (hz: number, every: number) => (t: number) => 0.9 * Math.sin(2 * Math.PI * hz * t) * Math.exp(-5 * (t % every))
const late = (t: number) => (t < 0.4 ? 0 : pulses(440, 9)(t - 0.4))

export const audioScenes: Record<string, AudioScene> = {
  single: {
    ...still,
    about: 'Sounds one at a time: menu, step, parry, spell, explosion near and far. Levels should match the library.',
    seconds: 16,
    at: [
      [0.5, (a) => a.play('ui/confirm')],
      [1.5, (a) => a.play('step/snow-walk', { at: at(0.5, 0, -1) })],
      [2.5, (a) => a.play('parry/ring', { at: at(1, 1.2, -2) })],
      [4.5, (a) => a.play('fire/impact-big', { at: at(-6, 1, -8) })],
      [7.5, (a) => a.play('explosion/huge', { at: at(20, 0, -20) })],
      [12, (a) => a.play('explosion/large', { at: at(300, 0, -100) })],
    ],
  },
  sides: {
    ...still,
    about: 'The same sound left, right, ahead, and behind a wall. Checks direction and occlusion.',
    seconds: 6,
    occlusion: (_from, to) => (to.y > 50 ? 1 : 0),
    at: [
      [0.2, (a) => a.play('hit/wood', { at: at(-6) })],
      [1.4, (a) => a.play('hit/wood', { at: at(6) })],
      [2.6, (a) => a.play('hit/wood', { at: at(0, 1, -6) })],
      [3.8, (a) => a.play('hit/wood', { at: at(0, 60, -1) })],
    ],
  },
  recordings: {
    ...still,
    about:
      'A recording saved at full volume after 0.4 s of silence, played as two different sounds. Should start at once, at -24 and -13 LUFS.',
    seconds: 4,
    at: [
      [
        0,
        (a) => {
          a.bank.useFiles('hit/wood', [file(1, late)])
          a.bank.useFiles('ship/horn', [file(1, late)], { loudness: 'huge' })
          a.prepare('hit/wood')
        },
      ],
      [1, (a) => a.play('hit/wood', { patient: true })],
      [2.5, (a) => a.play('ship/horn', { patient: true })],
    ],
  },
  stems: {
    ...still,
    about:
      'Recorded music at full volume: low notes at -24, high ones joining from 6 s, written battle music from 12 s, and a missing file at 20 s.',
    seconds: 28,
    at: [
      [
        0,
        (a) => {
          const road = findScore('long-road')
          const bar = (60 / road.tempo) * 4
          registerScores({
            ...road,
            name: 'lab-tape',
            stems: {
              explore: [
                { url: file(bar * 2, pulses(146.8, bar / 4)), from: 0, full: 0 },
                { url: file(bar * 2, pulses(1174.7, bar / 2)), from: 0.6, full: 0.9 },
              ],
              sorrow: [{ url: 'missing.ogg', from: 0, full: 0 }],
            },
          })
          a.music.play('lab-tape', { mood: 'explore', intensity: 0.3 })
        },
      ],
      [6, (a) => feel(a, 'explore', 1)],
      [12, (a) => feel(a, 'combat', 0.7)],
      [20, (a) => feel(a, 'sorrow', 0.6)],
    ],
  },
  lines: {
    ...still,
    about: 'A recorded line over music at 3 s, then one whose file is missing at 7 s, which should be spoken in syllables.',
    seconds: 11,
    music: 'long-road',
    at: [
      [3, (a) => a.voices.say('A line someone recorded.', { who: 'mara', clip: file(2.5, (t) => late(t) + pulses(220, 0.25)(t) * 0.5) })],
      [7, (a) => a.voices.say('A line that nobody recorded, after all.', { who: 'mara', clip: 'missing.ogg' })],
    ],
  },
  comfort: {
    ...still,
    about: 'A quiet step and a loud blast to the left: as mixed, then in night mode, then in mono. Night mode brings them closer together.',
    seconds: 9,
    at: [0, 3, 6].flatMap(
      (t): NonNullable<AudioScene['at']> => [
        [t, (a) => void Object.assign(a.mixer as object, { gentle: t === 3, mono: t === 6 })],
        [t + 0.5, (a) => a.play('step/dirt-walk', { at: at(-2, 0) })],
        [t + 1.2, (a) => a.play('explosion/medium', { at: at(-9) })],
      ],
    ),
  },
  loops: {
    ...still,
    about: 'A loop that starts, moves past, and stops, and one asked for by an event, which must end by itself.',
    seconds: 18,
    at: [
      [0.2, (a, g) => void ((g as any).hum = a.play('fire/loop', { at: at(-30, 1, -3) }))],
      ...Array.from(
        { length: 120 },
        (_, i) =>
          [0.2 + i / 20, (_a: unknown, g: unknown) => (g as any).hum.move(at(-30 + i / 2, 1, -3))] as [number, (a: any, g: any) => void],
      ),
      [6.4, (_a, g) => (g as any).hum.stop(0.3)],
      [7.5, (_a, g) => g.events.emit('sound', { name: 'amb/stream' })],
    ],
  },
  flat: {
    ...still,
    about: 'Music alone, to compare with the offline render of the same score.',
    seconds: 24,
    music: { score: 'long-road', mood: 'explore', intensity: 0.6, fade: 0 },
  },
  unity: {
    ...still,
    about: 'One sound without position. Its loudest 100 ms should be what the library says: -18 LUFS.',
    seconds: 2,
    at: [[0.5, (a) => a.play('hit/metal-heavy')]],
  },
  music: {
    ambience: false,
    director: false,
    about: 'Travel, then a fight on the beat, a victory figure, and calm again.',
    seconds: 40,
    music: { score: 'long-road', mood: 'explore', intensity: 0.5 },
    at: [
      [12, (a) => feel(a, 'combat', 0.9)],
      [25, (a) => a.music.sting('victory')],
      [25, (a) => feel(a, 'explore', 0.4)],
    ],
  },
  forest: {
    director: false,
    about: 'A forest at dawn in spring, with a stream.',
    seconds: 30,
    ambience: { hour: 6.2, forest: 0.9, stream: 0.5, temperature: 12, wind: 4 },
  },
  blizzard: {
    director: false,
    about: 'A blizzard, then inside a cabin with a fire.',
    seconds: 24,
    ambience: { snow: 1, wind: 18, temperature: -14, forest: 0.5 },
    at: [[12, (a) => a.ambience.set({ indoors: 1, hearth: 1 })]],
  },
  dialogue: {
    director: false,
    about: 'Someone speaks over music and wind, which should step back.',
    seconds: 16,
    music: { score: 'hearthlight', mood: 'home', intensity: 0.5 },
    ambience: { wind: 6 },
    at: [
      [
        5,
        (a) =>
          a.voices.say('Not tonight. The ice is thin, and the river has a long memory. Do you hear it?', {
            who: 'mara',
            mood: 'wary',
            perSecond: 20,
          }),
      ],
      [11, (a) => a.voices.say('I have crossed worse.', { who: 'elder', mood: 'grim', perSecond: 20 })],
    ],
  },
  battle: {
    director: false,
    about: 'Far more sounds than voices, with battle music. The limiter and voice stealing have to hold.',
    seconds: 16,
    music: { score: 'iron-tide', mood: 'combat', intensity: 1 },
    ambience: { wind: 8, battle: 0.5 },
    at: Array.from({ length: 300 }, (_, i) => {
      const names = [
        'hit/flesh-heavy',
        'swing/heavy',
        'fire/impact',
        'parry/ring',
        'block/metal',
        'lightning/impact',
        'step/dirt-run',
        'voice/hurt-low',
        'explosion/medium',
        'frost/impact',
        'hit/metal',
        'break/wood-big',
      ]
      const a = i * 2.4
      return [
        3 + i / 30,
        (s) => s.play(names[(i * 7) % names.length], { at: at(Math.cos(a) * (3 + (i % 9)), 1, Math.sin(a) * (3 + (i % 9))) }),
      ] as [number, (a: any) => void]
    }),
  },
  time: {
    ...still,
    about: 'Slow motion from 2 s, hit stop at 6 s, pause from 8 to 10 s. Pitch and brightness should follow.',
    seconds: 13,
    music: { score: 'long-road', mood: 'explore', intensity: 0.5 },
    at: [
      [0.5, (a) => a.play('fire/loop')],
      [2, (_a, g) => g.time.slowMo(2.5, 0.2)],
      [6, (a) => a.play('hit/flesh-heavy')],
      [6, (_a, g) => g.time.hitStop(0.12)],
      [8, (_a, g) => g.time.pause('menu')],
      [10, (_a, g) => g.time.resume('menu')],
    ],
  },
  events: {
    about: 'Everything by events: a player runs, jumps, fights, breaks a wall. Checks the sound map end to end.',
    seconds: 12,
    ambience: { grass: 0.5 },
    music: { score: 'long-road', intensity: 0.3 },
    at: [
      [0, (_a, g) => void ((g as any).me = g.world.spawn(Player(), Transform({ position: at(0, 0, 0) })))],
      ...Array.from(
        { length: 12 },
        (_, i) =>
          [
            0.5 + i * 0.3,
            (_a: unknown, g: any) => g.events.emit('move', { entity: g.me, kind: 'step', speed: 6, surface: 'grass', at: at(i, 0, 0) }),
          ] as [number, (a: any, g: any) => void],
      ),
      [4.3, (_a, g: any) => g.events.emit('move', { entity: g.me, kind: 'jump', speed: 6, surface: 'grass', at: at(0, 0, 0) })],
      [5, (_a, g: any) => g.events.emit('move', { entity: g.me, kind: 'land', speed: 11, surface: 'wood', at: at(0, 0, 0) })],
      [
        6,
        (_a, g: any) =>
          g.events.emit('combat:hit', {
            target: g.me,
            attacker: null,
            result: 'parried',
            damage: 0,
            critical: false,
            at: at(0, 1, -1),
            direction: at(0),
            spec: { element: 'physical', poise: 30, tags: ['melee'] },
          }),
      ],
      [8, (_a, g: any) => g.events.emit('structure:break', { at: at(6, 1, -6), count: 40, mass: 9000, energy: 1e5, material: 'stone' })],
    ],
  },
}
