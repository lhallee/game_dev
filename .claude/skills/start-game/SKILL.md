---
name: start-game
description: Turn an idea into a new playable game in games/<slug>, with a design bible, a place and time, and a plan for a first ten-minute slice. Use when someone wants to start, plan, or re-plan a game.
argument-hint: "[slug or idea]"
---

# Start a game

The goal is something playable within the first session, and a plan that gets to ten excellent minutes before anything grows wide.

## 1. Find the idea

Work from what the person said: `$ARGUMENTS`. You need four answers. Infer what you can, and ask only for what would change the game, all in one message.

1. **Fantasy.** Who is the player, and what's it like to be them?
2. **Place and time.** A real region and year, or an invented land?
3. **What's different.** What does this game do that others don't?
4. **Mood.** How should it feel an hour in?

Everything else has a default: fast momentum movement, precise melee, world-shaking magic, painterly style, third person.

## 2. Create it

```bash
pnpm new-game <slug> --title "The Title" --pitch "One sentence" --style painterly
pnpm new-game <slug> --title "The Title" --pitch "One sentence" --place "Lofoten, Norway" --year 1890 --date 2-10
```

The second kind puts the starter's story into that real place at true scale. It takes a few minutes, because the land is downloaded, turned into that year's, and saved with the game. Open the map it draws: is this where the game should begin? `docs/GAMES.md` explains every file it made.

If the idea leans on existing work ("like X"), take the feeling and leave the names, characters, plot, and distinctive designs. Give everything its own identity.

## 3. Write the design bible

Fill in `games/<slug>/GAME.md`. Be specific enough that two people reading it would build the same game.

- A pillar is a promise you could break. "Every spell changes the map" is a pillar. "Fun combat" isn't.
- The color script gets one line per act, even now.
- Under Care, list every real people, belief, and history the game touches. If there are any, give `historian` the list of questions before anyone writes characters.

## 4. Plan the slice

Ten minutes that prove the pillars: one place, one new ability or spell, one kind of enemy, one person worth talking to, one surprise, and one boss or climax. Write it as beats in order, each with the feeling, what the player does, and what must exist.

Then split the work so each piece can be done alone and checked alone. The table in the `game-director` agent says who does what. A good order:

1. Place and time (`/pick-place-and-time`), and research if the setting is real.
2. Player: look, movement profile, weapon, two or three spells.
3. Blockout of the route with stand-ins, playable from start to finish.
4. Enemy, boss, person, quest.
5. Look pass, sound pass, menus.
6. Playtest, fix, repeat.

## 5. Show it

Run `pnpm check` and `pnpm playtest <slug>`, take three screenshots from real play, and open them. Tell the person what's playable now, what's next, and the one decision you most need from them.
