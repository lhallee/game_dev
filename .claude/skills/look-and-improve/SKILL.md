---
name: look-and-improve
description: Render a scene, effect, character, or menu, judge it with a rubric, and improve the weakest thing until it's genuinely good. Use after making anything visual, when something looks flat or off, or when asked to polish.
argument-hint: "[demo or game] [what to focus on]"
---

# Look and improve

Visual work isn't finished when it renders. It's finished when you've looked at it honestly and stopped finding easy wins.

## The loop

1. **Say what it should feel like** in one sentence, before looking. "A lonely lantern in a huge cold forest."
2. **Render it.** While iterating, small and cheap:
   ```bash
   pnpm shot <demo> --width 640 --height 360 --query quality=medium --out .shots/try.png
   pnpm shot --game <slug> --at 6 --eval "game.service('render').environment.setTimeOfDay(18.6)"
   pnpm shot rune-circles --at 0.2,0.6,1.0,1.6      # anything that moves needs several moments
   ```
3. **Open the image.** Describe what you see before you judge it. Look at the whole, then at the corners.
4. **Score it** with the rubric. Be stingy; a 3 means "fine", and fine isn't the goal.
5. **Fix the lowest score.** One change at a time, the largest shape first.
6. **Render the same framing again** and compare. Keep the change only if it's better.
7. Stop when every score is 4 or higher, or two rounds in a row change nothing that matters. Then do one final check at full size, `high` quality, and the other style profiles.

## Rubric

| | 1 | 3 | 5 |
|---|---|---|---|
| **Focal point** | Eye wanders | You find it | You can't look anywhere else first |
| **Silhouette** | Blob | Readable | Recognizable in black at thumbnail size |
| **Values** | All mid-gray, or blown out | Light and dark exist | Clear dark, middle, and light groups that lead the eye |
| **Color** | Random or muddy | Pleasant | A small palette that means something |
| **Depth** | Flat backdrop | Some layers | You want to walk into it |
| **Light** | Even everywhere | Has a direction | Makes the mood by itself |
| **Material** | Plastic | Recognizable | You know how it would feel to touch |
| **Finish** | Clipping, noise, seams | Small flaws | Nothing to forgive |

## Usual problems and first things to try

- **Flat:** lower the sun, turn the camera toward it, add haze, darken the foreground.
- **Plastic:** raise roughness, vary it, add a second larger noise, round the edges.
- **Busy:** remove a third of the objects, group what's left, quiet the background's contrast.
- **Muddy:** separate values before colors, move shadows toward blue, reduce fog tint.
- **Washed out:** lower exposure bias, raise the bloom threshold, add one true dark.
- **Lifeless:** add one moving thing and one warm light, and give the ground some history.
- **Fuzzy magic:** give it a hard-edged shape, a near-white core, and a dark accent. Use fewer, larger particles.
- **Scale unclear:** put a person, door, or bird near it.
- **Repetition:** vary hue, rotation, and spacing. Cluster and leave gaps.

If the scene has motion, look at a strip of frames as well. Timing problems never show in one image.

## Finish

Say what you changed, what the final scores are, what's still weakest, and where the image is. If it will represent the game, send the person the picture.
