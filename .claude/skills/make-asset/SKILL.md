---
name: make-asset
description: Make a prop, building, rock, texture, or surface detail for a game, generated from code or brought in from a free library with its license recorded. Use when a scene needs an object or material that doesn't exist yet.
argument-hint: "[what to make]"
---

# Make an asset

Generated assets cost no download, never repeat, break apart properly, and fit the style. Bring one in from outside only when the real thing matters or nobody could tell the difference.

## 1. Look for it first

```bash
pnpm shot model-sheet --query "of=props&only=barrel,cart"
pnpm shot surface-library
```

`of=` also takes `buildings`, `weapons`, `rocks`, and `plants` (for a plant of your own, see "Add a species" in `docs/PLANTS.md`). There are props, weapons, 22 building styles, rocks, and 74 surfaces. Often the answer is an existing one with another `wear`, `color`, `variant`, or `seed`. The full list and every option are in `packages/procgen/README.md`.

## 2. Decide what it's for

Say it in one sentence: "A roadside shrine that people have repaired many times." Then settle:

- **Who sees it, and from where?** A thing beside the path needs detail at hand height. A thing on a hill needs a silhouette.
- **What does it do?** Give off light, get sat on, break, open, block a path. Each has an anchor, a piece, or a collider.
- **What happened to it?** Use, repair, and weather are what make an object belong somewhere.

## 3. Build from big to small

Put definitions in `games/<slug>/src/props.ts` (or `surfaces.ts`, `buildings.ts`) and import the file from `game.ts`.

1. **Silhouette.** Three to five solids, real sizes in meters. A chair's seat is at 0.45, a table is 0.75, a door 2.0.
2. **Structure.** How would someone have made this? Add the pegs, straps, and joints that would hold it up. Give every part that could come off its own `piece`.
3. **Surface.** One main material and one accent. Edges get a bevel, or light has nothing to catch.
4. **History.** Lean something, chip a corner, replace one board. Use `b.rng`, so copies differ.
5. **Anchors.** `light`, `flame`, `smoke`, `sit`, `interact`, `text`.

Look after each step. This takes about a second and needs no GPU:

```bash
node --import ./games/<slug>/src/props.ts packages/procgen/test/preview.ts props --only shrine --out .shots/shrine.png
```

Then in real light and with real materials:

```bash
pnpm shot model-sheet --query "of=props&only=shrine&with=games/<slug>/src/props.ts"
```

## 4. Check it like a player would

- Recognizable in black at thumbnail size.
- Next to a person, the size is right. Put it in a scene before you decide.
- Three seeds look like siblings, not clones.
- It breaks along its joints, and nothing floats afterward.
- No z-fighting, no gaps, no perfectly sharp edges or perfectly clean surfaces.
- Under about 8,000 triangles for something you see often. It has simpler versions for a distance automatically.

## 5. Bring one in instead

```bash
pnpm assets search polyhaven "mossy rock"
pnpm assets get polyhaven mossy_rock --game <slug>
pnpm assets add ~/Downloads/thing.glb --game <slug> --license CC-BY-4.0 --author "Name" --source https://...
pnpm assets list --game <slug>
```

Poly Haven and ambientCG are free for any use. For anything else you need the license, the author, and the address, or it doesn't go in. Never bring in something that copies a protected design. An outside asset has to pass the same checks, and its style has to match its neighbors: a scanned rock beside painted ones looks wrong even when both are good.

## Finish

Run `/look-and-improve` on it in place, not on a sheet. If another game would want it too, move it to `packages/procgen` with `/add-technique`.
