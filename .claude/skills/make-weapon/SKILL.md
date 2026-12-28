---
name: make-weapon
description: Make a melee or ranged weapon, with a moveset whose timing is checked by simulated duels, a model, swings, and sounds. Use for new weapons, new attacks on an old one, and weapons that all feel the same.
argument-hint: "[weapon]"
---

# Make a weapon

A weapon is a way of thinking about distance and time. If two weapons are used the same way, one of them is a costume.

## 1. Give it one idea

Finish the sentence: "You use this when ___, and you pay for it with ___." Then set it apart from the others in `docs/COMBAT.md`:

| Where it lives | Light windup | Heavy windup | Reach |
|---|---|---|---|
| Fast and close | 5 to 8 frames | 14 to 18 | 1.6 to 2.0 m |
| All-round | 8 to 11 | 18 to 24 | 2.1 to 2.6 m |
| Slow and far | 14 to 20 | 26 to 38 | 2.8 to 3.6 m |

A frame is 1/60 of a second. If nothing about it is a trade, it's too good or too dull.

## 2. Write the moveset

Copy the closest one from `packages/combat/src/movesets/` to `games/<slug>/src/weapons.ts` and change it. A complete weapon has:

- A light chain of three to five moves that doesn't repeat a direction, and whose last move is worth finishing for.
- A heavy that can be charged, and one way from light into heavy that skilled players look for.
- Something from a sprint, something in the air, and something after a dodge or a parry.
- One signature move nobody else has.

Damage volumes follow the blade. Later moves in a chain get slightly longer recoveries, so mashing has a price. For a weapon enemies carry, slow it down with `retime`: 18 to 30 frames for light, 35 to 55 for heavy.

## 3. Prove the numbers

```bash
node packages/combat/tools/frames.ts longsword    # print one weapon's frame data to compare with
```

Write a test with `simulateDuel` as in `packages/combat/test/`:

- `policies.reader()`, who watches and answers, beats `policies.basher()`, who mashes.
- Time to kill a normal enemy lies within 25% of the other weapons. Its strengths show elsewhere.
- No chain keeps an enemy helpless forever.

## 4. Look at the swings

The swing is made from the volumes that do the hitting, so what you see is what connects.

```bash
node --import ./games/<slug>/src/weapons.ts packages/anim/tools/swings.ts .shots/swings.png <moveset>
```

Every move needs a readable windup pose, a clear line of travel, and a finish that leads into the next. To draw one by hand, define a clip named `<moveset>/<move>`; see `/make-animation`.

## 5. Model, sound, and item

- **Model:** a style of an existing type, or `defineWeapon`. The grip is at the origin, the blade runs up +Y, and `base` and `tip` mark the part that hurts. Preview with `node packages/procgen/test/preview.ts weapons --only sword --grip`. The hilt is what players look at all game.
- **Put away:** players see it at the hip or on the back more often than in the hand. A new sword needs a scabbard that fits it (`sheath` in `defineWeapon`), and `carry` in its `Hold` says where it goes. Look at both, and at drawing it: `node packages/anim/tools/arms.ts .shots/arms.png traveler <moveset> draw`.
- **Shot or thrown:** `defineProjectile` from `@gf/combat` says how it flies and hits, and `shot('<id>')` in a move lets it loose. `defineThrown` from `@gf/kit` gives it a model. With `stick` it stays point first in whatever it strikes, and moves with it. `defineShotLook` from `@gf/ai/view` draws its trail, or a ball of light that has no model.
- **Sound:** swing, hit, and block come from the material. Change them only if this weapon has a voice of its own.
- **Item:** `defineItem({ kind: 'weapon', slot: 'main', moveset, model: 'type/style', gives: [...] })`.

## 6. Feel it

```bash
pnpm shot melee --at 0.5,0.7,0.8,1.0
pnpm playtest <slug>
```

Then ask someone with hands. Tell them the one idea, and ask whether they felt it. `/tune-feel` covers what to change.
