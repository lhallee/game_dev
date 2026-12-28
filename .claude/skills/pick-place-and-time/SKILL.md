---
name: pick-place-and-time
description: Turn a real place and year into a game's world at 1:1 scale, with the coast, forests, settlements, climate, and sky of that time. Use when a game needs a setting from the real Earth, a new region, a journey between places, or an era pack.
argument-hint: "[place] [year]"
---

# Pick a place and a time

The heights of the land come from surveys. Everything that changed since then has to be worked back, by rules where they're good enough and by research where they aren't. Your job is to know which is which.

Read `docs/WORLD.md` first. It has the whole format and says what to trust.

If the game doesn't exist yet, `pnpm new-game <slug> --place "<place>" --year <year>` does the first pass of steps 1 and 4: it finds level ground for a village and a hill to climb, starts the story there, and saves the land with the game. Then come back here for everything it can't know.

## 1. Look before you decide

```bash
pnpm world info "Geirangerfjord" --year 950
pnpm world preview "Geirangerfjord" --year 950 --beside 2021 --size 20km
```

Open the picture. Then answer three questions:

- **Is it a good place to play?** It needs landmarks to steer by, a mix of open and closed ground, and slopes people can climb. `pnpm world profile <from> --toward north --length 10km` draws the route from the side.
- **How big is the game?** Everything is 1:1, and a runner covers a kilometer in about two minutes. A village, its valley, and the next pass are plenty for an hour. For a long journey, choose five to ten regions along the way and travel between them; nobody should walk 500 km.
- **What will people recognize?** Name three real things in this place that a visitor from that year would still find.

Then find ground for each thing the story needs. The map numbers the best spots, and the list has their positions, ready to paste:

```bash
pnpm world sites "Geirangerfjord" --year 950 --size 12km --for village,harbor,bluff
pnpm world sites --game <slug> --around <place id> --for clearing,lookout --size 3km
```

## 2. Research what the rules can't know

Give `historian` specific questions. For each region you need:

1. Who lived there, what they called themselves and the place, and what language they spoke.
2. Which towns existed, where exactly, how many people, and what the houses were made of.
3. Where the shore, the marsh, and the river ran before anyone filled, dammed, or straightened them.
4. How much land was cleared, and what grew on the rest.
5. What wasn't there yet: crops, animals, tools, roads, and buildings that people wrongly expect.

Write sources down as you go. Mark every entry `high`, `medium`, `low`, or `invented`; the first two need a source or the pack won't load.

## 3. Write the era pack

It belongs to the game: `games/<slug>/src/era.ts`. Start from an example in `packages/world/eras/`, in this order: settlements, coast edits, roads, then the rest. After each step, look again:

```bash
pnpm world preview "Geirangerfjord" --year 950 --beside 2021 --pack games/<slug>/src/era.ts
```

Hunt for the modern world: straight shores, square harbors, airports, quarries, reservoirs. Cover them with edits.

## 4. Bake it and use it

```bash
pnpm world bake "Geirangerfjord" --year 950 --width 10km --heights --game <slug>
```

The command prints the call for `world.land` in `src/world.ts`: `earthSource({ frame, era, date, packs })`. Give `world.date` the same date and set `weather: 'climate'`. Import the game's `era.ts` before that call.

Say what the sea and the rivers look like with `water` (`sea`, `coastal`, `tropical`, `glacial`, `lake`, `bog`, `muddy`). Turquoise shallows in a cold gray bay give a place away at once.

Say how people build with `towns.style`, how they dress with `towns.folk` (`defineFolk` in `@gf/anim`), and which places a road connects with `roads`. Where two peoples live side by side, each town can have its own of both.

Bake at least 2 km more on every side than players can reach. A region takes a few megabytes. If the download can't reach its server, say which host is blocked and carry on with `noiseSource` until someone allows it.

## 5. Stand in it

```bash
pnpm shot --game <slug> --at 5
pnpm shot --game <slug> --at 5 --eval "game.service('render').environment.setTimeOfDay(6)"
```

Does the light belong to that latitude and season? Do the houses, trees, and fields match the research? Is the first view one a person would stop for? Move the start until it is.

## Hand over

Tell the person where and when the game is, what's measured, what's from sources, and what you made up. List what you couldn't find out, and credit the data: the kit adds the lines from `earthSource(...).credits` by itself.
