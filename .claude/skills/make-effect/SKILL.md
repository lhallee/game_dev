---
name: make-effect
description: Build a visual effect such as an impact, explosion, trail, aura, portal, rune circle, or weather, out of shapes, particles, and light. Use for new effects, effects that look like glowing fog, and matching effects to a game's style.
argument-hint: "[effect]"
---

# Make an effect

An effect explains something that just happened. If the player can't say what it told them, it's decoration.

All pieces, particles, palettes, and rune circles are in `packages/vfx/README.md`.

## 1. Check the library

```bash
pnpm shot effect-library --query "family=Blasts"
pnpm shot effect-library --query "fx=frost-nova&palette=gold&scale=2" --at 0.05,0.3,0.8,1.6
```

There are nearly 90. Another palette, scale, or `pace` often turns one into what you need, and two played together make a third.

## 2. Draw the timing before the shapes

| Beat | Length | What's in it |
|---|---|---|
| Gather | 0.1 to 0.4 s | Light and motion drawn inward |
| Break | 2 to 3 frames | The brightest moment, one clean shape |
| Body | 0.3 to 0.6 s | The shape opens, fast out and slow on |
| Linger | 1 to 5 s | Debris falls, smoke drifts, a mark stays on the ground |

Small effects squeeze all four into half a second. They still need them.

## 3. Build from large to small

1. **One shape** that would read as a black cutout: a ring, a crescent, a column, a star.
2. **Two or three middling pieces** that follow from it: shards, a dust wave, a second ring.
3. **Many small ones** for texture. Fewer and larger beats more and tinier.
4. **Contact.** Light on the ground, a mark, dust pushed away, things that sway.
5. **Screen.** Shake, flash, and blur for the biggest only, and only on the break.

Write it with `defineEffect` in `games/<slug>/src/effects.ts`. Lengths are for scale 1, which suits a person. Colors come from the palette, never from the pieces, so any element can use it.

## 4. Look at it badly lit

```bash
pnpm shot effect-library --query "fx=<id>&with=games/<slug>/src/effects.ts" --at 0.05,0.15,0.4,1,2
```

Look at noon and at night (`hour=12`, `hour=22`), over snow, and from 30 meters. Open the sheet and check each frame, not only the best one.

| Looks like | Try |
|---|---|
| Fog with a light in it | Fewer soft particles, one hard edge, `erode` instead of fading |
| A white blob | Lower the heat, keep white to the core, shorten the flash |
| A blow that hides who was hit | Keep the flash smaller than a chest. Show strength with a longer line, faster sparks, a ring, and a shake. Check every frame with `pnpm shot hit-stop` |
| Confetti | One hue, sizes in three clear groups, remove half |
| A sticker | Light on the ground, a mark, something that reacts |
| Slow and light | Faster out, a held frame, heavier debris, slight slow-down with size |
| The same every time | Vary turn, pick, and delay from `fx.rng` |

## 5. Keep it cheap and kind

- Close to the camera, soft particles cover the screen many times. Keep them few, or short.
- Nothing loops forever without a `stop`.
- Flashes respect the player's settings if you use `flash`, `impactFrame`, `shake`, `bolt`, and `light` instead of your own. If something else blinks more than three times a second, ask `fx.vfx.steady` and slow it down.
- What it means must also be visible without color: shape for danger, motion for direction.

## Hand over

The sheet of moments, what each beat tells the player, and where it's played from. If another game would want it, move it into `packages/vfx` with `/add-technique`.
