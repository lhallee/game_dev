# Audio

Sound effects, adaptive music, ambience, and voices, all made by code. A game sounds finished before it has
a single audio file, and recordings can replace any part.

```ts
await game.use(audioModule({ music: 'long-road' }))
const audio = game.service('audio')
```

That is enough for a game built from the other packages. Movement, combat, creatures, stories, bosses, and menus
already send events, and `soundMap` turns those into sound. The ambience reads the sky and the land. The music
follows the danger. Browsers stay silent until the first click or key press; nothing needs to be done about that.

See and hear it all on the gallery's `audio` page.

## Play a sound

```ts
audio.play('fire/impact', { at: position })
const torch = audio.play('fire/loop', { follow: entity })
torch.stop(0.5)
audio.prepare('fire/*', 'step/snow-*') // while the game loads
game.events.emit('sound', { name: 'door/open', at }) // from a package that shouldn't depend on this one
```

Names are `group/thing-detail`: `step/snow-run`, `hit/metal-heavy`, `fire/impact-big`. [SOUNDS.md](SOUNDS.md) lists
them. A detail that doesn't exist falls back to the plain sound, and an unknown name warns once with suggestions.
Every element has `cast`, `loop`, `release`, `impact`, and `impact-big`.

Each sound belongs to a class, which sets its level and how far it carries. Choose the class and the mix takes care
of itself.

| Class | Loudest moment | Carries | For |
| --- | ---: | ---: | --- |
| `whisper` | -38 LUFS | 18 m | cloth, a page |
| `soft` | -31 | 40 m | footsteps, small creatures |
| `normal` | -24 | 95 m | weapons, voices, most magic |
| `loud` | -18 | 320 m | heavy blows, roars, big spells |
| `huge` | -13 | 5 km | explosions, thunder, collapse |
| `ui` | -27 | everywhere | menus and pickups |

## Make a sound

```ts
registerSounds({
  name: 'lantern/light',
  loudness: 'soft',
  layers: [
    { kind: 'strike', material: 'glass', freq: 900, hardness: 0.7 },
    { kind: 'noise', color: 'pink', env: [0.01, 0.05, 0.4], filters: [{ type: 'band', freq: 700, q: 1 }], gain: -6 },
  ],
})
```

Layers are `noise`, `tone`, `strike` (something solid being hit), `pluck`, `grains` (gravel, sparks, rain), and
`voice` (throats of any size). The level is set for you. Registering a name again replaces the sound.
Sounds with `tuned: true` are written in D and move to the key of the music.

Nobody has to guess what a sound is like:

```bash
node tools/lib/audio-report.ts "lantern/*" --load path/to/your/sounds.ts --sheet --wav
```

prints level, brightness, attack, and problems such as clicks, and draws waveforms and spectrograms to `.shots/audio`.

## Change what plays when

```ts
defineRule({ id: 'lantern', on: 'story:signal', when: { name: 'lantern' }, sound: 'lantern/light' })
defineRule({ id: 'footsteps', on: 'move', when: { kind: 'step' }, sound: 'robot/step', volume: 0.7 }) // replaces the built-in rule
dropRule('blast')
```

Give an entity the `Voice` component to say what it sounds like and what its body is made of:
`Voice({ name: 'stone', body: 'stone' })`. Without one, both are guessed.

## Music

```ts
audio.music.play('sand-and-stars', { mood: 'explore', intensity: 0.4 })
audio.music.setMood('combat') // on the next beat
audio.music.intensity = 0.8 // more players join
audio.music.sting('found') // a short figure in the current key
audio.music.setTheme('mara') // her tune takes the lead
```

| Score | Mood of the piece |
| --- | --- |
| `hearthlight` | A gentle waltz for home |
| `long-road` | Travel and melancholy, in Dorian |
| `iron-tide` | War, with three boss phases in three meters |
| `sand-and-stars` | Hijaz melodies over maqsum, saidi, and malfuf rhythms |
| `moon-garden` | A quiet five-note Japanese scale, and a boss in 5/4 |
| `twelve-bells` | West African 12/8 bell patterns and call and response |

A score is data: a key, motifs, parts, and moods. `defineScore` makes a new one, and `defineMotif('mara', '5,:2 1:3 2:1 3:2')`
a tune. `node tools/lib/audio-music.ts <score> --load <file>` checks that it stays in key, avoids clashes, and comes to
rest. Add `--draw` to see it, and `--levels` to compare its loudness with what each mood should have.

`audio.director` chooses the mood from enemies, hits, health, bosses, and stories. Turn it off with
`audioModule({ director: false })`. `defineCue` gives a name to a moment, for stories and boss phases to ask for.

## Ambience

```ts
audio.ambience.set({ forest: 0.8, hour: 22, temperature: 18 }) // stays until changed
audio.ambience.source = () => ({ rain: weather.rain, people: village.crowd }) // asked four times a second
audio.ambience.onLightning = (at) => sky.flash(at)
```

Hour, wind, trees, and water are read from the sky and the land when those packages run. Rain, falling snow, people,
and rooms have to come from the game. `defineBed` and `defineCall` add to what can be heard.

## Voices

People speak in invented syllables, in time with the text, each in a voice worked out from their name.

```ts
defineVoice('mara', { pitch: 205, breath: 0.2, lilt: 1.1 })
audio.voices.say('Not tonight. The ice is thin.', { who: 'mara', mood: 'wary' })
audio.voices.mouth('mara') // 0..1, for lip movement
```

## Recordings

Recordings can replace any part, one at a time.

```ts
// Effects. Several files become variations.
audio.bank.useFiles('door/open', ['/audio/door-1.ogg', '/audio/door-2.ogg'])
audio.bank.useFiles('ship/horn', ['/audio/horn.ogg'], { loudness: 'huge' })

// Music, in layers that come in with intensity. Other moods keep their written parts.
registerScores({
  ...findScore('long-road'),
  stems: {
    explore: [
      { url: '/audio/road-strings.ogg', from: 0, full: 0 },
      { url: '/audio/road-fiddle.ogg', from: 0.4, full: 0.7 },
    ],
  },
})

// Lines. Return null for the ones nobody has recorded.
audio.voices.recording = (text, { who }) => lines[who]?.[text] ?? null
```

It doesn't matter how loud files were saved: each is brought to the level of what it replaces. Silence before an effect
or a line is cut. Lips and the typewriter follow the recorded line. When a file is missing there is one warning, and the
synthesized version plays.

Record stems in the mood's key and tempo, all the same length, a whole number of bars. A minute of one stem takes 23 MB
of memory, so keep loops short.

## Check the whole mix

```bash
node tools/lib/audio-live.ts battle dialogue --wav
```

runs scenes from `src/lab/scenes.ts` through the real engine in Chromium, faster than real time, and measures and draws
the result. `bounce` does the same from code.
