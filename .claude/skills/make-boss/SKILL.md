---
name: make-boss
description: Design and build a boss fight with phases, an arena, an entrance, music, and an ending, then tune it with bots until it's hard and fair. Use for bosses, minibosses, and any fight players should remember.
argument-hint: "[boss]"
---

# Make a boss

People remember three things about a boss: how it arrived, the moment they understood it, and how it ended. Design those first.

## 1. Write the fight as a story

- **Who it is,** and why it's here. A boss with a reason is scarier than one with spikes.
- **The lesson.** What has the game taught so far that this fight tests? Don't test what nobody was taught.
- **The turn.** What changes halfway that makes the player see it differently?
- **The signature.** One attack people will describe to friends. It takes over the arena, it can be answered, and answering it feels great.
- **The end.** What's left behind, and what the player feels: triumph, relief, or doubt.

## 2. Draw the arena

It's half of the fight. Give it 16 to 30 meters across, one thing to hide behind or climb, one thing that changes with the phases, and light that makes the boss the brightest or darkest shape. Try it with nothing but stand-ins. Is it fun to move in?

## 3. Build the phases

`defineBoss` takes everything an enemy does, plus `arena`, `phases`, `parts`, `break`, `desperation`, `intro`, and `defeat`. See `packages/ai/README.md`. Three samples show three kinds: a duel (`pale-fencer`), magic that fills the arena (`the-orrery`), and a giant with parts to break (`the-warden`).

| Phase | Health | Teaches or tests |
|---|---|---|
| 1 | 100 to 60% | Three or four attacks, one at a time, with generous rests |
| 2 | 60 to 25% | The turn. The same attacks combined or changed, plus the signature |
| 3 | 25 to 0% | Short and intense. Two or three attacks, faster, and the arena has changed |

- Six to nine attacks altogether. Every answer is used at least once: dodge, parry, jump, move, interrupt.
- After the signature comes the longest opening in the fight.
- Nothing kills from full health, and nothing big comes from off screen without a sound.
- Trying again takes under 10 seconds. The entrance is short the second time.

## 4. Let bots fight it

```bash
node packages/ai/tools/lab.ts <id> --with games/<slug>/src/bosses.ts --runs 10
```

`reckless` should lose in about a minute, `average` should win two to five of ten, and `expert` nearly all. A win should take 90 to 180 seconds. For a miniboss, halve the length and double the wins. Then read the rest of what it prints:

- An attack that never lands is slow, late, or out of range. One that always lands has no answer.
- More than 1.5 seconds without control, or 6 without an opening, feels unfair however good the numbers look.
- If one attack does over 40% of the damage, the others are decoration.

Change one number, use the same `--seed`, and run it again.

## 5. Stage it

- **Entrance:** 4 to 7 seconds. Hide the size, then show it. `bossIntro` from `@gf/movement` moves the camera and brings up the name. It films the face, so have the boss look at whoever came before the end: `me.legs.lookAt(me.ai.crowd.players[0].entity)`.
- **Phase change:** the world goes quiet, something breaks, the light changes, and the music changes on the beat.
- **The last hit:** slow motion, silence, then the sound of what's left.
- **Music:** a cue such as `boss`, with phases as intensity. `sound-designer` can give it a melody of its own.

- **What's left:** a big body goes to pieces if the model has `crumble(k, gone)`. Otherwise it lies where it fell, and it's in the way.

Put it in the story with an encounter: `arena: { radius, lock: true }`, `music`, and a `checkpoint` just outside. The arena closes once the player is inside, and opens when it's decided.

## 6. Look at every phase

```bash
pnpm shot --game <slug> --at 6 --eval "game.service('ai').fight('<id>', ahead(20), { start: true })"
pnpm playtest <slug> story --browser
```

Is it the first thing you see? Can you read the attack from a still picture? Does the arena look different at the end?

## Hand over

The lab's table, a picture of the entrance, the signature, and the end, and an honest line about what bots can't tell: whether it's frightening, and whether winning feels like theirs.
