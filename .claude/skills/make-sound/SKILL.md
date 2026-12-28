---
name: make-sound
description: Create sound effects, ambience, voices, and music that adapts, connect them to what happens in the game, and check them by measurement. Use for new or missing sounds, a score or melody for a person or place, and mixes that feel thin, muddy, or repetitive.
argument-hint: "[sound or music]"
---

# Make a sound

You can't hear. You can measure level, brightness, attack, length, key, and rhythm, and describe what a person should listen for. Always say which of the two you did.

The whole system is in `packages/audio/README.md`, and every existing name is in `packages/audio/SOUNDS.md`.

## 1. Does it exist?

Search `SOUNDS.md` first. There are sounds for every material, element, creature size, and menu action, and most are already connected to events. If something is silent, the rule or the entity's `Voice` is usually missing, not the sound.

## 2. Describe it before you build it

"A small brass bell, struck once, far off, in cold air." From that sentence:

| Part | Its job | Usually |
|---|---|---|
| Attack | Tells the ear when | 2 to 20 ms, bright, `strike` or short `noise` |
| Body | Tells the ear what | The material's pitch, 100 ms to 1 s |
| Sweetener | Makes it special | A high shimmer, a voice, a creak. Quiet |
| Tail | Tells the ear where | Room, echo, debris |

Give each its own part of the spectrum. A heavy sound needs something above 2 kHz too, or it vanishes on a laptop.

## 3. Build and measure

Put sounds in `games/<slug>/src/sounds.ts` with `registerSounds`, and choose the loudness class; the level follows by itself.

```bash
node tools/lib/audio-report.ts "lantern/*" --load games/<slug>/src/sounds.ts --sheet --wav
```

Open the sheet in `.shots/audio`. You want a clear edge at the start, energy where you planned it, no clicks, no silence at the front, and five variations that differ. Compare with a neighbor from the library that does a similar job.

## 4. Connect it

- An event already happens: `defineRule({ id, on, when, sound })`.
- A person or creature makes it: `Voice({ name, body })`.
- A story moment: `sound` in a scene, or a signal and a rule.
- Something important also needs to be seen. Never sound alone.

## 5. Music

Start with who or what the melody belongs to. A motif is five to eight notes someone could hum after hearing it twice. Then:

- **Key and scale** from the setting, with respect: learn how the tradition uses them, and don't mix three into "exotic".
- **Moods** come from the same material. The battle version of home is home in danger.
- **Intensity** adds players, not volume.
- **Rest.** A road needs minutes with almost nothing.

```bash
node tools/lib/audio-music.ts <score> --load games/<slug>/src/music.ts --draw --levels --wav
```

It checks the key, clashes, endings, and level for every mood. `audio.director` picks the mood from the fight, the story, and the hour. Name cues in the story with `music: 'boss'`.

## 6. Listen to everything at once, by numbers

```bash
node tools/lib/audio-live.ts battle dialogue --wav
```

Speech stays above music, warnings stay above fights, and nothing peaks over -1 dB.

## Hand over

What you built and measured, and the `.wav` files with two or three things to listen for: "Does the bell feel far away? Is the third variation too bright?" Someone has to listen before it's done. Say so.
