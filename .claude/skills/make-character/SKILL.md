---
name: make-character
description: Design and build how a person or creature looks, with a body, face, hair, layered clothes, and a way of moving, all from data. Use for heroes, villagers, enemies, animals, monsters, and outfits.
argument-hint: "[character]"
---

# Make a character

Players see a hero's back for twenty hours and a villager for ten seconds. Both need to be recognizable at once.

Every option is in `packages/anim/README.md`. Definitions go in `games/<slug>/src/looks.ts`.

## 1. Design in three decisions

1. **Shape.** One idea for the outline: a bell, a wedge, a stick with a lantern. Friends lean round, threats lean sharp, and the hero is the simplest.
2. **Color.** Three colors: 60% main, 30% second, 10% accent. The accent sits near the face or on what they do with their hands. No one else in the scene wears the hero's accent.
3. **One detail with a story.** A mended sleeve, somebody else's ring, boots too good for the coat.

If the setting is real, get clothing from `historian`: what this person, of this place and work, wore in this season. If it's invented, decide what grows there and what they trade; clothes follow. Never copy a character people would recognize from somewhere else.

## 2. Build it

People start with `defineCharacter`, from the nearest member of the cast:

```ts
import { CAST, defineCharacter } from '@gf/anim'

export const ferrywoman = defineCharacter({
  ...CAST.smith,
  id: 'ferrywoman',
  body: { age: 44, figure: 0.4, weight: 0.45 },
  manner: 'heavy',
})
```

Dress from the skin outward. Three layers read as clothing, one reads as a costume. Hair is a shape first; check it from behind.

Creatures start `like` another with `defineCreature`, or from a plan: `beast`, `bird`, `serpent`, `crawler`, `fiend`. Decide how it moves before how it looks, because its weight is what makes it frightening or dear.

Look after every change. It takes seconds:

```bash
node --import ./games/<slug>/src/looks.ts packages/anim/tools/preview.ts .shots/look.png ferrywoman
node --import ./games/<slug>/src/looks.ts packages/anim/tools/preview.ts .shots/face.png ferrywoman heads
node --import ./games/<slug>/src/looks.ts packages/anim/tools/creatures.ts .shots/beast.png ice-wolf
```

## 3. Judge it

- Squint, or view it at 60 pixels tall. Who is it?
- Put it next to the hero and two others. Does anyone blend in?
- The face at conversation distance: eyes have a direction, both sides aren't identical, and nothing pokes through.
- Side and back, not only the front.
- Moving: run, jump, sit. Cloth and hair follow and don't cut into the body.

```bash
node --import ./games/<slug>/src/looks.ts packages/anim/tools/strip.ts .shots/move.png walk,run ferrywoman 8 side
pnpm shot rigged-characters --query "who=ferrywoman&with=games/<slug>/src/looks.ts"
pnpm shot rigged-characters --query "who=ferrywoman,traveler&whole&turn=150&with=games/<slug>/src/looks.ts"
```

The last two show real materials and light: the face from close up, then everyone from head to toe, turned to show their back.

## 4. Put them in

- In `game.ts`, `looks: [ferrywoman, ...]` gives them to the game.
- The hero wears `hero.look`, a story's person their `look` or `roles`, and an enemy its own `look`.
- Their manner decides how they stand, walk, and fight. Choose it on purpose; it does more than any detail.

A detailed character takes around a second to build. The game does that behind the loading screen for everyone the place needs, so keep surprise guests to one at a time.

## Hand over

A sheet of front, side, back, and face, a strip of them moving, and the three decisions in a sentence each. For real people and cultures, add what `historian` confirmed and what you made up.
