---
name: write-campaign
description: Write and build a story, including acts, quests, conversations, scenes, choices, and endings, as data the engine can check. Use to plan or write a campaign, a side quest, a branching choice, or a cutscene, and to fix a story that gets stuck.
argument-hint: "[game] [what to write]"
---

# Write a campaign

A story here is data. That means it can be read, checked, and played hundreds of times on paper before anyone draws a frame. Use that: structure first, words last.

Every format is in `docs/STORY.md`. The best example to copy from is `packages/rpg/src/samples/village/`.

## 1. One page before any code

Write these in `GAME.md`:

- **What the player wants**, what's in the way, and what it costs.
- **The question** the whole story asks. Each act answers it differently.
- **Acts as beats.** For each beat: where, what the player *does*, what they learn, what changes, and how it feels.
- **Endings.** What each says about the question, and what earned it.

Read only the feelings, top to bottom. If two neighbors are the same, change one. If a beat changes nothing, cut it.

## 2. Build it in this order

| Step | File in `src/content/` | Check |
|---|---|---|
| Places on the map | `places.ts` | `pnpm world sites --game <slug>` finds good ground. `roads` in `src/world.ts` connect them, and complain if there's no way |
| People, with homes and days | `people.ts` | `/make-npc` |
| Campaign: chapters and beats | `campaign.ts` | `pnpm story <slug> --map` draws it |
| Quests: stages, objectives, outcomes | `quests.ts` | `pnpm story <slug>` |
| Fights | `fights.ts` | `/make-enemy`, `/make-boss` |
| Conversations and scenes | `talk.ts`, `scenes.ts` | Read them aloud |

Run `pnpm story <slug>` after every step. It names missing people and places, facts that are read but never set, and quests that can get stuck, then plays the story hundreds of times with three kinds of players. Every ending should be reached, and none should win nine times out of ten.

## 3. Quests worth doing

- Start from a person who wants something, not from a task.
- Objectives use what the game is good at: move, fight, cast, choose, find out.
- Each stage learns or changes something. "Go back and report" is not a stage unless something happened while you were gone.
- Give at least one stage two ways through: a fight someone can talk out of, a wall someone can climb.
- When it's over, the world shows it. A light in a window, a new line, someone missing.
- One line in the journal says what to do now, and why anyone cares.

## 4. Choices that are choices

Two good things that can't both happen, or two bad ones. Players must know enough to choose and not enough to be sure. Set a fact, and pay it off three times: at once, an hour later, and at the end. Never punish kindness as a trick.

## 5. Conversations

- Someone wants something from every conversation. Often both sides do.
- Lines run under 15 words. Three lines, then the player acts or answers.
- Answers differ in attitude, not only in topic. The player should hear themselves.
- First meeting, later meeting, and after it's done are three different conversations.
- Each person has a rhythm, a subject they return to, and something they won't say. Cover the names; you should still know who's talking.

## 6. Scenes

Use one when the camera can show something the player couldn't have seen, and keep it under 20 seconds. Establish, then the face, then the thing that matters. Shots avoid walls and trees by themselves, and `toward` keeps something in the background: `{ shot: 'wide', look: village, toward: hill, from: [0, 20, 60] }`. Always skippable, and nothing important only in a scene.

```bash
pnpm playtest <slug> story --browser               # photographs every shot and conversation
pnpm shot --game <slug> --from <beat> --at 6       # one moment, without playing up to it
```

## 7. Cut

Read everything the player will read: `pnpm story <slug> --text`. Cut a third. Take out lines that explain what's on the screen, lines anybody could say, and every second adjective.

If real peoples or beliefs are in it, `historian` reads it before anyone calls it done.

## Hand over

`pnpm story` finds nothing, the bot reaches an ending, and you've looked at the pictures. Tell the person what the story is now, the choice you're least sure of, and one scene to read first.
