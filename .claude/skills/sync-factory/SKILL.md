---
name: sync-factory
description: Bring engine updates from the factory into a game repository, or send engine improvements made in a game back to the factory. Use in a repository that was forked or copied from the factory.
argument-hint: "[factory URL, first time only]"
---

# Sync with the factory

Games live in `games/<slug>`. The factory owns everything else. Keep it that way and merges stay clean.

## Bring updates in

```bash
pnpm factory:sync <factory repository URL>   # first time in this repository
pnpm factory:sync --status                   # what would change
pnpm factory:sync                            # merge it
pnpm install && pnpm check
```

Then make sure the game still looks and plays the same: `pnpm playtest <slug>`, plus screenshots of two or three key scenes to compare with before.

The game's own `README.md` stays, and pnpm merges the lockfile. If other files conflict, the factory's version usually wins for engine files. Before accepting it, look at why this repository changed that file. If the change is still needed, it probably belongs upstream.

## Send improvements back

`pnpm factory:sync --status` lists engine files this repository changed. For each one ask: would a completely different game want this?

- **Yes:** make the change in the factory's repository, with a gallery page or test, and then sync here. Remove anything specific to this game first: names, places, story, colors.
- **No:** move it into `games/<slug>` using a hook, an option, or a custom module. If there's no hook, add one to the factory.

Don't leave engine changes sitting in a game repository. Each one makes the next sync harder.
