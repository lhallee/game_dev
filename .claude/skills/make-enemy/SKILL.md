---
name: make-enemy
description: Design and build an enemy with readable attacks, a way of fighting that asks something new of the player, a body, sounds, and rewards, then tune it with bots. Use for new enemies, variations, groups that fight together, and enemies that feel unfair or boring.
argument-hint: "[enemy]"
---

# Make an enemy

An enemy is a question. The player learns the answer, enjoys knowing it, and then meets it in worse company.

## 1. Choose the question

One per enemy. If an existing enemy already asks it, make a variation instead.

| Question | Example |
|---|---|
| Can you wait? | Guards well, opens after its own attack |
| Can you close the distance? | Archer, caster |
| Can you read a feint? | Duelist |
| Can you choose a target? | Healer, summoner, shield-bearer |
| Can you keep moving? | Swarm, hazards on the ground |
| Can you use the place? | Burrower, flyer, something heavy that charges into walls |

Then decide which it fears: timing, range, an element, or being separated from its friends.

## 2. Build it

In `games/<slug>/src/enemies.ts` with `defineEnemy`. The format, the 17 styles, and every step are in `packages/ai/README.md`; `packages/ai/src/enemies/samples/` has 15 to copy from.

- Two to four attacks. More is noise. At least one for each distance it can find itself at.
- Each has its own silhouette in the windup. Players read the pose before the mark on the ground.
- Windups of 0.45 to 0.8 seconds for ordinary blows, over 1 second for what really hurts.
- `rest` after every attack is the player's turn. 0.6 seconds at least, 1.2 or more after a big one.
- `answer` says how to deal with it, and picks the warning's color and sound. Be honest; those mean the same in every fight.
- Give it one weakness worth discovering, and don't write it anywhere.

## 3. Let bots fight it

```bash
node packages/ai/tools/lab.ts <id> --with games/<slug>/src/enemies.ts
node packages/ai/tools/lab.ts <id>:3 --with games/<slug>/src/enemies.ts --bots average --log
```

The factory's own enemies land here with the `average` bot, a sword, and no spells. Bots waste no time, so people take longer.

| | One ordinary enemy | A group of three | An elite |
|---|---|---|---|
| Length | 4 to 8 s | 8 to 15 s | 10 to 25 s |
| Health the player has left | Over 90% | 60 to 90% | 40 to 75% |
| Longest time without control | Under 0.5 s | Under 1.2 s | Under 1.5 s |
| Longest without an opening | Under 3 s | Under 3 s | Under 5 s |

The lab also says what looks wrong. If an attack never lands, or lands every time, change its windup or range before its damage.

## 4. Mix it

Enemies get interesting in pairs. Try it with two others from the game, and write down the pair that makes both better. Only a few attack at once, archers don't shoot through friends, and whoever is off screen waits longer; that needs no setup.

## 5. Give it a body, a voice, and a price

- `look` names a character or creature. `/make-character` for a new one. It should be recognizable at 40 meters by outline alone.
- Every strike and shot has a `look` too: `bite`, `claw`, `kick`, `stomp`, and more. For one of its own, use `defineStrikeLook`. Draw what it hits with: jaws close, claws leave three lines, a hoof cracks the ground.
- `voice` names sounds; `barks` are things it says. The warning must be audible from behind.
- `foeFor(enemy, { level, damage, every, xp, loot })` in your content decides experience and loot. `pnpm story <slug> --balance` shows how long it lasts at each level.

## 6. Watch it

```bash
node --import ./games/<slug>/src/enemies.ts packages/anim/tools/film.ts .shots/fight.png <id>    # poses and timing
pnpm shot enemies --query "foe=<id>&act=<attack>&after=0.05&with=games/<slug>/src/enemies.ts"    # one attack, just as it lands
pnpm shot --game <slug> --at 8 --eval "game.service('ai').spawn('<id>', ahead(8, 2))"
```

Add `&hit=0` to see the attack without the blow it lands. Can you tell which attack is coming from the pose alone? Is it clear when it's staggered, angry, and dead?

## Hand over

One line each: the question, the answer, the lab's numbers, the pair it works best with, and what a person should check by hand.
