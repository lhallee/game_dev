---
name: tune-feel
description: Improve how something feels to play by measuring it and changing one number at a time. Use for movement, attacks, spells, cameras, or controls that feel floaty, sluggish, weak, unfair, or stiff.
argument-hint: "[what feels wrong]"
---

# Tune the feel

Feel is made of numbers. Your job is to find which number causes which feeling.

You can't hold the controller. You can measure what happens between a press and a response, compare it with what good games do, and give the person two or three clear options to try with their own hands.

## 1. Turn the feeling into a measurement

| Someone says | Measure | Usually helps |
|---|---|---|
| Floaty | Time in the air, gravity while falling | Stronger gravity on the way down, shorter hang at the top |
| Sluggish | Time from press to visible change, time to top speed | Higher acceleration, start-up burst, earlier cancel |
| Slippery | Stop distance, turn time at speed | More friction with no input, more turn acceleration |
| Hits feel weak | Hit stop, reaction size, sound and spark delay | Longer hit stop, reaction on the same frame, camera kick along the blow |
| Unfair | Windup length, warning before off-screen attacks, time without control | Longer windup, louder tell, shorter stun |
| Button mashy | Reward for timing | Slower light chain, better payoff for variety |
| Stiff | Cancel windows, buffer length, blend times | Earlier cancels, 120 to 160 ms buffer, shorter blends |
| Camera fights me | Rotation it does by itself, collision pops | Less auto-turn, smoother pull-in, fewer position changes |

## 2. Reproduce it exactly

Script the input so before and after are identical:

```ts
game.input.setMove(0, 1)
game.advance(0.8)
game.input.press('slide'); game.advance(0.05); game.input.release('slide')
```

Record what matters each step (speed, height, mode, distance to target) and print it as a table or a small chart.

## 3. Change one tunable

Every feel number is registered with `tune('path', {...})`.

```bash
pnpm shot --game <slug> --query "tune=movement.air.gravity:26"    # try without editing
```

- Find names by searching for `tune('` in the package. A person can press the backquote key in the game for sliders, and copy what they changed.
- Move by at least 20%. Smaller changes are hard to feel, and overshooting tells you the direction is right.
- If two numbers seem tied together, look for the ratio that matters, such as jump height to body height.

## 4. Keep it

- For one game, put the values in its `tuning` preset with a comment that says what feeling they're for.
- If every game would want it, change the default in the package, and update the tests and the tables in `docs/MOVEMENT.md` or `docs/COMBAT.md`.
- Run the package's tests. Tuning must not break chains, coyote time, or parry windows.

## 5. Hand it over

Give the person a short list: what changed, what they should notice, and a link or command to try each option. Ask which one felt right. Their hands decide.
