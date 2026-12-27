---
name: add-technique
description: Add a new engine feature or rendering technique to the factory, with a gallery page and tests, so every game can use it. Use when something should live in packages/ instead of one game.
argument-hint: "[technique]"
---

# Add a technique

A technique belongs in the factory when a second, completely different game would want it. Otherwise it goes in the game.

1. **Check it doesn't exist.** Look in `docs/TECHNIQUES.md` and search `packages/*/src/index.ts`. It may be one option away.
2. **Choose the lowest package it fits in** (see the diagram in `docs/ARCHITECTURE.md`). Rendering goes in `render`, generated assets in `procgen`, effects in `vfx`, and so on.
3. **Write the call you wish existed.** Start from how a designer would use it, in three lines or fewer. Then implement it.
4. **Make it data and tunables.** Colors, sizes, timings, and counts come from options with good defaults. Seeds make it repeatable. `render.quality` decides how much of it runs, and it must look acceptable when off.
5. **Add a gallery page** in `apps/gallery/src/demos/<name>.ts`:

   ```ts
   export default demo({
     title: 'Sea glass',
     about: 'What it does, and what to look for, in a sentence or two.',
     techniques: ['subsurface-scattering'],
     shotAt: 1.5,
     setup({ game, render, look }) { ... look([4, 2, 6], [0, 1, 0], 45) },
   })
   ```

   Compose it as a small scene with a focal point and good light, not a row of spheres. If the technique is new, add its id to `apps/gallery/src/techniques.ts`.
6. **Test what can be tested without a GPU**: math, counts, determinism, cleanup.
7. **Look at it** with `/look-and-improve`, in all three styles and at `low` quality.
8. **Refresh the records:**

   ```bash
   pnpm shot <name> --thumbs
   node tools/techniques.ts
   pnpm check
   ```

Then ask whether a skill or agent should know about it. If using it well takes judgment, add a paragraph to the skill that covers that area.
