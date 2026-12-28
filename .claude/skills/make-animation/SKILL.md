---
name: make-animation
description: Create or fix how something moves, including gestures, attacks, idles, creature motions, cloth, and reactions, and check it as strips of frames. Use for new clips, stiff or floaty motion, sliding feet, and swings that don't match their hits.
argument-hint: "[motion]"
---

# Make an animation

Motion shows weight and intent. Get those two right and simple poses look alive; get them wrong and no detail helps.

Formats and tools are in `packages/anim/README.md`. `packages/anim/src/clips` has about 220 clips to copy from.

## 1. Do you need a clip?

Often something already moves for you:

| Want | It comes from |
|---|---|
| Walking, running, stopping, turning, slopes | Speed and the ground. Change the `manner` or the movement profile |
| Attack swings | The moveset's damage volumes. Change those, and the swing follows |
| Looking at things, reaching, feet on stairs | Solvers, always on |
| Hair, cloth, tails | Simulation, always on |
| Working, sitting, talking | `act('hammer', seconds)` and other everyday words |

Make a clip when a person has something to *say* with their body that none of these can.

## 2. Four poses first

1. **Ready:** where they start, already leaning toward what's next.
2. **Windup:** the opposite of the action. Big. This is the pose that warns players.
3. **Contact or extreme:** the longest line of the body. One curve from foot to hand.
4. **Settle:** past the end, then back. Heavier things settle longer.

Write these with `defineClip` in `games/<slug>/src/clips.ts`, and leave out everything between. The README has one written this way, under "Motion". `game.ts` has to `import './clips.ts'`, or the game never hears of them. Look at the strip. If the four poses tell the story, add what's missing between them. If they don't, more frames won't help.

```bash
node --import ./games/<slug>/src/clips.ts packages/anim/tools/strip.ts .shots/clip.png <clip> traveler 10 side
node --import ./games/<slug>/src/clips.ts packages/anim/tools/strip.ts .shots/clip.png <clip>:0.2-0.5 traveler 8 front
```

## 3. Make it alive

- Hips lead, then chest, then head and hands, a few frames apart. If everything starts together, it's a robot.
- Hands and heads travel in arcs. A straight line is for punches.
- Fast between poses, slow near them. A blow takes 2 to 4 frames; the pose around it takes 10.
- Breathe. A still pose drifts a little, on a different clock for each part.
- Left and right differ, always.
- Tense things shake, tired things sag, proud things take their time.

## 4. Check against the game

| Problem | Look at |
|---|---|
| Feet slide | Stride length against speed. `node packages/anim/tools/strip.ts .shots/feet.png walk,run <who> 12 side` |
| Blade misses what it hits | `node packages/anim/tools/swings.ts .shots/swings.png <moveset>`: the red line is the hit |
| Blows land early or late | Mark the contact with `markers: { hit: 0.42 }`. `act(name, seconds)` then lands it after exactly `seconds` |
| Creature floats | More fall in the body, faster legs, heavier landing. `node packages/anim/tools/motions.ts .shots/motion.png <creature> walk,bite` |
| Pop between clips | Start and end near a common pose. `STAND` is the one for people |
| Crowd is slow | `node packages/anim/tools/crowd.ts 60` |

Then watch it in a fight, drawn in software, or in the game:

```bash
node packages/anim/tools/film.ts .shots/film.png raider
pnpm shot --game <slug> --at 2,2.1,2.2,2.3,2.4
```

Feel is in the tunables `anim.stretch` (squash and stretch), `anim.detail`, and `anim.nerves` (how quickly a body reacts).

## Hand over

A strip from the side and one from the player's camera, the four poses named, and what a person should watch for at full speed. Stills can't show rhythm, so ask someone to look.
