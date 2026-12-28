---
name: make-progression
description: Design and build how players grow, including levels, skill trees, gear, crafting, loot, shops, and difficulty, and check the pace with simulations. Use for RPG systems, rewards that nobody wants, an economy that breaks, and fights that get too easy or too hard.
argument-hint: "[game] [system]"
---

# Make a progression

Growth is a promise: what you do now will let you do something new later. More damage is the weakest version of that promise. New verbs are the strongest.

Formats for everything here are in `docs/PROGRESSION.md`. The best example is `packages/rpg/src/samples/village/`.

## 1. Decide what grows

Write one line for each, in `GAME.md`:

- **What the player can do at the end that they can't at the start.** Three to six verbs: glide, part water, speak to birds.
- **What they give up.** A choice that closes another door makes two players' stories differ.
- **What never grows.** Reading an attack and answering it should matter at every level.
- **How long the game is.** Everything below follows from hours of play.

Leave out what the game doesn't need. A two-hour story may need no levels, no shop, and one tree with six nodes.

## 2. Build in this order

| Step | Keep in mind |
|---|---|
| Unlocks | One new verb every 30 to 60 minutes, taught by the place where it's found |
| Skill tree | 60% changes how you play, 40% numbers. Every node is tempting to someone. One big choice per branch |
| Levels | The next one is always in sight, and never needs grinding |
| Gear | A reason to switch, not just a larger number. Three good weapons beat thirty |
| Loot | Bosses and secrets always give something made for them |
| Crafting | Few materials with clear origins. Nothing that needs a list |
| Shops | The player can always almost afford one thing |
| Difficulty | Presets plus separate dials. Never shame anyone for using them |

In the story, rewards belong to outcomes, so that choices pay differently. Refill what a hard fight uses up with `hero.refill`, so that nobody has to shop to try again.

## 3. Simulate it

```bash
pnpm story <slug> --balance
```

prints how long each enemy lasts at each level, and what it costs the player. In a test, use `xpPacing`, `timeToKill`, `lootDistribution`, and `economyFlow` from `@gf/rpg`. Look for:

- The same enemy takes about a third less time three levels later. Less than that, growth can't be felt; much more, and the fight disappears.
- No build is over 1.5 times as strong as the median, and none under 0.7.
- The rarest reward arrives before most players would give up. `pity` guarantees it.
- Money left at each hour. If it piles up, there's nothing to want.

## 4. Play it as three people

One takes every number, one takes every toy, and one ignores all of it. All three must finish. `pnpm playtest <slug>` plays with starting gear and learns nothing, so if it can still win the last fight, growth didn't matter; if it can't win the second, there's a wall.

## 5. Rewards people feel

- Say what it lets them do, in one line, on the screen where they get it.
- Give them somewhere to use it within two minutes.
- Show it: on the body, in the hand, in how others talk to them.
- A reward for exploring beats one for repeating.

## Hand over

The curve of level against hours, the table of fight lengths, the choice you're least sure of, and a build that surprised you.
