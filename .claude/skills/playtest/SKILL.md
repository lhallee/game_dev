---
name: playtest
description: Play a game with bots, on paper, headless, or in a real page, and turn what happens into a ranked list of problems with evidence. Use after a feature lands, before showing anyone, to check a fix, and to write a scenario that guards something important.
argument-hint: "[game] [what to look at]"
---

# Playtest a game

Bots are tireless and honest, and they have no taste. They find what's broken; the pictures and numbers they bring back let you judge the rest.

## 1. Go from cheap to expensive

Each step finds problems the one before it can't. Fix what a step finds before you go on.

| Step | Command | Takes | Finds |
|---|---|---|---|
| On paper | `pnpm story <slug>` | Seconds | Dead ends, facts nobody sets, endings nobody reaches |
| Headless | `pnpm playtest <slug>` | Minutes | Fights nobody wins, places nobody reaches, crashes, falling through the ground |
| In a page | `pnpm playtest <slug> --browser` | Longer | Errors in drawing and menus. Photographs every scene, conversation, and fight |
| By hand | `pnpm dev <slug>` | A person | Whether it's any good |

To start later in the story, add `--from <act, chapter, or beat>` to `playtest` and `shot`, or `?from=` to the address of the page. Everything before it is decided the way a player might have.

A person playing by hand can skip to what they want to try. The backquote key opens a console: `go <place>`, `spawn <enemy>`, `fight <boss>`, `hour 21`, `level 5`, `safe`, and more under `help`.

Three scenarios come with every game: `story` follows the campaign to its end, `wander` runs around, and `mash` presses everything. Name one to run only that. `--seed 7` makes other choices; try three seeds before you call something fine.

The report and the pictures are in `.shots/playtest-<slug>/`. **Open every picture.** The bot doesn't mind a camera inside a wall.

## 2. Write a scenario for what matters

Whatever the game would be ruined without deserves its own test in `games/<slug>/playtests/<name>.ts`:

```ts
import { defineScenario } from '@gf/kit/playtest'

export default defineScenario({
  name: 'first-fight',
  about: 'A newcomer who never defends can still win the first fight.',
  async run(bot) {
    await bot.goTo({ x: -2690, z: 1945 }, { within: 10 })
    if (!(await bot.fight({ skill: 'reckless', seconds: 90 }))) bot.problem('A newcomer loses the first fight')
    await bot.shot('after the first fight')
  },
})
```

| The bot can | |
|---|---|
| Move | `goTo`, `steer`, `aim`, `press(action, seconds)`, `hold`, `release` |
| Act | `fight({ skill })`, `story({ minutes })`, `mash(seconds)` |
| Look | `position`, `find(name)`, `enemies(radius)`, and everything on `bot.game` |
| Wait | `wait(seconds)`, `until(test, seconds)` |
| Report | `problem(text)`, `note(text)`, `shot(name)` |

It uses the player's own input, so what works for it works for a person. `skill` is `reckless`, `average`, or `expert`.

## 3. Play as different people

A newcomer reads nothing and never defends. An expert skips every scene. A wanderer leaves the path as soon as it's shown. A vandal attacks villagers, saves in the middle of a jump, and opens the map during a boss. Most bugs live with the last two.

## 4. Judge what you see

For each picture and each stretch of the log, ask:

- Would a stranger know what to do next, and what just hit them?
- How long since something changed? Two minutes with nothing new is dull, however pretty.
- What was the best moment? Protect it.
- Do the numbers agree? The report has fight lengths, deaths, and time spent. A first fight takes 20 to 40 seconds, a boss 90 to 180.

## 5. Report

Reproduce each problem first. Then list them, worst first: what happened, what you expected, the command and seed that show it, the picture or log line, and whether it blocks progress, hurts the experience, or needs polish.

End with what you didn't test. A bot can't tell anyone whether a jump is satisfying, a joke is funny, or a tune is good. Say which of those a person should try, and give the command.
