---
name: profile-performance
description: Find out why a game is slow, stutters, loads slowly, or grows in memory, by measuring, and fix it without making it look worse. Use before shipping, after adding something heavy, and when someone reports low frame rates.
argument-hint: "[game or page] [symptom]"
---

# Profile and fix

Measure, change one thing, measure again. Budgets are in `docs/ARCHITECTURE.md`.

## 1. Know what you can measure here

| Without a graphics card | Needs someone's real machine |
|---|---|
| Draw calls, triangles, textures, number of shaders | Frames per second |
| CPU time per system, garbage, entity counts | GPU time |
| Load order, size of the download | Stutter from compiling shaders |

Software rendering is about a hundred times slower than a real card, so never quote its frame times. When you need the right-hand column, ask, and be exact:

> Open the game with `?perf` in the address, stand in the village square looking at the inn, wait ten seconds, and tell me the CPU, GPU, and draw numbers in the top left corner.

## 2. Count

```bash
pnpm shot --game <slug> --at 8 --query perf=1        # draws, triangles, memory, and the slowest systems, on the picture
pnpm shot --game <slug> --at 8 --query "perf=1&quality=low"
pnpm shot --game <slug> --at 8 --count               # the same, listed by what it belongs to and by pass
```

`--count` names the heaviest things first and says how much of each is the picture itself and how much is its shadow or reflection. Shadows often cost more than the picture.

Do it at the worst spot in the game, not at the start. `--eval "await kit.travel('<place>', { hours: 0 })"` goes there first.

For the processor:

```bash
pnpm profile <slug> --from <beat>                    # in Node, a few seconds: systems, functions, garbage, longest frames
pnpm profile <slug> --from <beat> --browser          # in a page, two minutes: with drawing, and what is sent to the graphics card
pnpm profile <slug> wander                           # while a bot plays
pnpm profile <slug> --browser --inside markDraws     # look into one function, libraries included
pnpm profile <slug> --browser --then "<code>"         # do something half a second into measuring: a blast, a spell
pnpm profile <slug> --browser --save .shots/profile  # keep the recordings, to open in Chrome's developer tools
```

Three things to read off it:

- **The median** says how fast it is, and **one in a hundred** whether it stutters.
- **The longest frames** name the systems that caused them. The same name again and again is a spike to spread over several frames.
- **Garbage** by function. What makes it without looking like it is listed in `docs/ARCHITECTURE.md` under "Performance budgets".

With `--browser`, software drawing competes for the same processor, and now and then the game has to wait for it. The report says when it did. Trust the order and the amounts there more than the longest frames.

Without a page, the first blow against a house makes all its pieces on the spot, which can take half a second. A page does that ahead of time, a little per frame. So before fixing a long frame full of `destruction` or `combat contact`, see whether `--browser` shows it too. The same goes for `worstStepMs` in playtest reports.

## 3. Find it

| Symptom | Usual cause | Fix |
|---|---|---|
| One long frame, once | A shader or model made on first use | Make it while loading: `render.warm()`, `anim.prepare`, `vfx.prepare`, `audio.prepare` |
| One long frame, again and again | A chunk of land or town arriving, something rebuilt at once, or garbage | Split the work over frames, use a worker, reuse arrays and vectors |
| Slow in the processor, and little of it is ours | Too many buffers sent, or too many draws | `pnpm profile --browser` lists what is sent. Share uniforms, no `DynamicDrawUsage`, instance |
| Slow everywhere | Too many draws, or full-screen effects | Instance, merge, lower the shadow distance, half resolution |
| Slow in one direction | Something expensive there | `?view=` and hiding things one by one |
| Slow up close to smoke or grass | The same pixels drawn many times | Fewer and larger particles, shorter grass near the camera |
| Slow with many people | Animation and thinking | `node packages/anim/tools/crowd.ts 60`, distance tiers, fewer looks |
| Slower the longer you play | Something never removed | Section 4 |
| Loads slowly | Textures, map packs, models built one after another | `pnpm build <slug>` lists sizes. Load what the first view needs, and the rest later |

To hide things one by one, take a picture with each off: `without: ['plants']` in the game, `?tune=towns.far:200`, or `--eval "game.service('render').root.children[3].visible = false"`.

## 4. Soak

Ten simulated minutes with a bot running around. Entities and memory must level off:

```ts
for (let m = 0; m < 10; m++) {
  kit.game.advance(60)
  globalThis.gc?.()                          // run with node --expose-gc
  console.log(m, kit.game.world.count, Math.round(process.memoryUsage().heapUsed / 1e6), 'MB')
}
```

## 5. Fix, and prove it

- Change the thing with the largest number. A 10% gain in something that costs 2% is not worth a line of code.
- Let `render.quality` decide counts and distances, so that small machines gain the most.
- Take the same picture before and after. If you can see the difference at normal playing distance, say so.
- Keep what you learned: a budget as a test, or a comment that says why.

## Hand over

A table of before and after at the same spot and settings, the pictures, what is still over budget, and exactly what a person with a real graphics card should check.
