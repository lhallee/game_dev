---
name: make-spell
description: Design and build a spell that changes the world, from its promise to its aftermath, with staging, element reactions, balance, and pictures. Use for new spells, schools of magic, ultimates, and spells that look or feel weak.
argument-hint: "[spell idea]"
---

# Make a spell

Magic here is rare, enormous, and leaves marks. A good spell is one a player tells someone about: "I cut the river in half."

Read `docs/MAGIC.md` first: styles, deliveries, elements, staging, and balance are all there.

## 1. Write one sentence

"When I cast this, ___ happens to the *place*." If the sentence works with only an enemy in it, the spell is a gun. Then answer:

- **What does it promise?** The shape in the gather should give away the size of what's coming.
- **What does it cost?** Mana, time spent helpless, position, or something the player will miss.
- **What does it leave?** Glass, frost, a crater, a tree, silence.
- **What does it do with other elements?** Name one reaction players will find by accident.
- **When is it the wrong choice?** If never, it's too good.

Check the book in `docs/MAGIC.md`. If one of the 22 does this, change how it's cast rather than how it's colored.

## 2. Build the bones

In `games/<slug>/src/spells.ts` with `defineSpell`. Pick the style by how it should feel in the hand:

| Style | Feels like | Good for |
|---|---|---|
| `instant` | A snap of the fingers | Tools used every few seconds |
| `grow` | Holding your breath | Anything where bigger is a gamble |
| `charge` | Climbing stairs | Three clearly different results |
| `ritual` | Building a machine while someone shoots at you | The largest effects in the game |
| `channel` | Holding a fire hose | Control over time |

Combine deliveries before you write code: a `field` that pulls, then a `burst` in its middle, is already a black hole. Give it `hints`, so enemies and companions can cast it well.

Add it to the hero in `game.ts` with `hero.spells`, or let something in the story teach it with `{ unlock: 'spell', id }`. The engine needs `magic: { spells: [...] }` with every spell the game uses, by name for the built-in ones and by value for yours.

## 3. Stage it

Four beats, and all four need work: **gather**, **hold**, **release**, **linger**. The hold is what most spells forget. Two to five frames where the world stops and the sound drops make everything after it twice as big.

- One silhouette. Someone should recognize the spell from its outline alone.
- White core, saturated edge, dark accent. Light the ground and the caster's face.
- Something small beside something huge. Show a tree next to it.
- Change the sky only for tier 3.

Effects come from `@gf/vfx`; `/make-effect` covers building one. Its school brings a rune circle, gestures, and a sound.

## 4. Look at five moments

```bash
node packages/magic/tools/reel.ts <id> --with games/<slug>/src/spells.ts
```

You get gather, hold, release, peak, and linger on one sheet. Run `/look-and-improve` on the weakest. Most spells need three rounds. Look once from the side, as the enemy sees it, and once at noon, when nothing glows by itself.

## 5. Weigh it

```bash
node packages/magic/tools/balance.ts <id> --with games/<slug>/src/spells.ts
```

An attack's damage stays inside its tier: 10 to 45 for tier 1, 30 to 130 for tier 2, 100 to 420 for tier 3. Big area costs damage. Control costs both. If it stands out, fix the cost before the number.

Then see it used:

```bash
pnpm shot --game <slug> --at 3,3.6,4.2 --eval "game.service('magic').cast(kit.player, '<id>', { point: ahead(18) })"
pnpm playtest <slug>
```

## 6. Try to break it

Cast it point-blank, out of range, off a cliff, twice at once, while being hit, with a wall in the way, and in the rain. Let a ward catch it. Interrupt it at every beat; nothing may be left behind.

## Hand over

The sentence, the sheet, its row from the balance table, and the reaction you're proudest of. Say what a person should judge by hand: the rhythm of the hold, and whether letting go feels good.
