# Combat reference

Written by `node packages/combat/tools/frames.ts`. Change the movesets, not this file.

Times are in frames of 1/60 second. In each table:

- **Windup** frames come before the attack can hit. This is what the defender gets to react to.
- **Active** frames can hit. **Recovery** frames are the price of using it.
- **Next** is the first frame a follow-up attack can start.
- **Damage** and **Poise** add up every hit of the move, without charge or criticals.
- **Reach** includes the step toward the target.
- **Back** and **forward** are away from and toward the opponent. Pushing toward a different enemy turns to face them instead.
- **Hit** and **Block** say how many frames sooner (+) or later (-) than the target the attacker can act again.

## The rules in numbers

| Rule | Value |
| --- | --- |
| Critical, from behind or on a staggered target | ×1.5 damage |
| Hit reaction | 18 to 35 frames, by poise damage |
| Smallest blow that interrupts | 20% of the target's full poise |
| Stagger when poise runs out | 1.7 s |
| Poise comes back | after 3 s without being hit |
| Parry | 100 poise damage to the attacker; if that breaks it, 1.8 s stagger and 1.4 s to riposte |
| Guard raised again within 0.4 s | half the parry window |
| Guard break | 1.9 s stagger |
| Perfect dodge | a blow reaches where you stood within 10 frames of leaving; 1.3 s to counter for ×1.6 |
| Thrown instead of pushed | knockback of 9 m/s or more, or any launch |
| Juggle | up to 10 hits, each lifting 10% less |
| Down, then getting up | 0.65 s, then 0.45 s with 0.7 s of safety |
| Into a wall | 1.1 damage for each m/s lost |
| Longest a player can be kept helpless | 1.35 s |
| Everyone else powers through | after 1.5 s of unbroken hits, or a stagger; for 2.2 s nothing interrupts them |
| Press remembered | 18 frames; a combo is remembered for 30 |

Every number is a tunable under `combat.rules`, `combat.assist`, `combat.crowd`, or `combat.feel`.

## How long fights take

Played by bots. The reader watches for telegraphs and answers them. The masher only attacks.
The common enemy has 120 health. The elite has 900 health, 160 poise, and hits hard. Both telegraph their attacks.

| Weapon | Light chain | Damage per second | Reader beats common | Reader beats elite | Hits taken | Masher beats elite |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Longsword | 4 hits in 1.4 s | 49 | 2.4 s | 17.9 s | 0.0 | 0 of 3 |
| Greatsword | 3 hits in 1.8 s | 57 | 1.7 s | 15.0 s | 2.0 | 0 of 3 |
| Dual blades | 5 hits in 1.4 s | 56 | 1.7 s | 17.7 s | 1.0 | 0 of 3 |
| Spear | 4 hits in 1.5 s | 46 | 1.6 s | 17.8 s | 0.0 | 0 of 3 |
| War hammer | 3 hits in 1.6 s | 59 | 2.2 s | 16.0 s | 0.0 | 1 of 3 |
| Staff | 5 hits in 1.6 s | 44 | 4.6 s | 20.5 s | 0.0 | 0 of 3 |
| Unarmed | 4 hits in 1.1 s | 44 | 4.7 s | 21.6 s | 0.0 | 0 of 3 |
| Bow | 3 hits in 1.0 s | 49 | 4.0 s | 14.4 s | 1.3 | 0 of 3 |

## Longsword

The honest all-rounder. Four flowing cuts, an answer for every range, and a parry that pays.

Guard: covers 80° to each side, lets 10% through, breaks after 100 poise damage, and parries for its first 10 frames.

| Move | How | Windup | Active | Recovery | Total | Next | Damage | Poise | Reach | Hit | Block | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| fall | light; light after riposte | 7 | 3 | 14 | 24 | 14 | 13 | 10 | 4.5 m | +14 | +1 |  |
| rise | light after 4 moves | 6 | 3 | 14 | 23 | 13 | 13 | 10 | 4.3 m | +14 | +1 |  |
| pierce | light after rise | 8 | 3 | 16 | 27 | 16 | 16 | 13 | 5.3 m | +14 | +1 |  |
| crescent | light after pierce | 12 | 5 | 24 | 41 | 24 | 27 | 30 | 4.8 m | +21 | +2 |  |
| cleave | heavy | 18 | 4 | 26 | 48 | 30 | 35 | 38 | 5.0 m | +25 | +3 | charge 14: ×1.35, 40: ×1.9 |
| uplift | back + heavy; sliding, heavy; heavy after 6 moves | 14 | 4 | 24 | 42 | 25 | 18 | 26 | 4.4 m | +19 | +1 | launches, hold to follow |
| lance | forward + heavy; sprinting, heavy; after a dash, heavy | 15 | 5 | 25 | 45 | 28 | 31 | 32 | 7.4 m | +21 | +1 |  |
| skyFall | in the air, light | 5 | 3 | 13 | 21 | 12 | 12 | 9 | 4.4 m | +13 | +1 |  |
| skyRise | light after skyFall, hawk | 5 | 3 | 13 | 21 | 12 | 12 | 9 | 4.4 m | +13 | +1 |  |
| skyBreak | light after skyRise | 9 | 4 | 20 | 33 | 19 | 24 | 26 | 4.3 m | +20 | +2 | spikes down |
| plunge | in the air, heavy; off a wall, heavy; heavy after skyFall, skyRise, hawk | 10 | 4 | 24 | 38 | 21 | 38 | 48 | 2.6 m | +19 | +2 | launches, shockwave, stronger from higher up, to ×2.2 |
| lowReap | sliding, light | 6 | 5 | 17 | 28 | 16 | 15 | 20 | 2.3 m | +17 | +2 | launches, keeps speed |
| flash | sprinting, light; after a dash, light | 6 | 5 | 19 | 30 | 17 | 21 | 20 | 5.2 m | +16 | +1 | keeps speed |
| hawk | off a wall, light | 7 | 5 | 15 | 27 | 17 | 25 | 26 | 7.3 m | +21 | +3 |  |
| execute | on a staggered enemy, heavy | 20 | 4 | 30 | 54 | 33 | 62 | 10 | 4.9 m | +8 | -4 | launches, safe 0 to 44, can't be blocked |
| riposte | after a parry, light or heavy | 10 | 3 | 22 | 35 | 20 | 44 | 10 | 5.7 m | +11 | -2 | safe 0 to 15, can't be blocked |

## Greatsword

Slow, enormous, and hard to stop. It shrugs off small hits mid-swing, and its charges end fights.

Guard: covers 85° to each side, lets 6% through, breaks after 150 poise damage, and parries for its first 8 frames.

| Move | How | Windup | Active | Recovery | Total | Next | Damage | Poise | Reach | Hit | Block | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| swath | light | 14 | 5 | 24 | 43 | 26 | 28 | 27 | 5.3 m | +19 | +1 | armor 14 |
| backswath | light after 4 moves | 13 | 5 | 25 | 43 | 26 | 30 | 28 | 5.3 m | +19 | 0 | armor 14 |
| fell | light after backswath | 19 | 4 | 34 | 57 | 33 | 46 | 48 | 5.4 m | +23 | +3 | armor 24 |
| ruin | heavy | 22 | 5 | 36 | 63 | 38 | 52 | 55 | 5.7 m | +21 | +2 | armor 30, charge 22: ×1.35, 50: ×1.85, 84: cataclysm |
| cataclysm | full charge of ruin | 12 | 7 | 44 | 63 | 32 | 186 | 190 | 10.6 m | +21 | +2 | launches, shockwave, armor 80 |
| hoist | back + heavy; sliding, heavy; heavy after 6 moves | 18 | 5 | 32 | 55 | 33 | 31 | 40 | 5.0 m | +22 | +1 | launches, armor 16, hold to follow |
| bulwark | forward + heavy; sprinting, heavy; after a dash, heavy | 16 | 6 | 30 | 52 | 31 | 30 | 52 | 6.5 m | +23 | +4 | launches, armor 60 |
| millstone | in the air, light | 9 | 5 | 18 | 32 | 19 | 26 | 22 | 4.9 m | +18 | +2 |  |
| gavel | light after millstone | 13 | 4 | 24 | 41 | 24 | 40 | 40 | 5.0 m | +26 | +4 | spikes down |
| plunge | in the air, heavy; off a wall, heavy; heavy after millstone, guillotine | 13 | 5 | 34 | 52 | 28 | 64 | 85 | 3.7 m | +24 | +4 | launches, shockwave, armor 40, stronger from higher up, to ×2.4 |
| undercut | sliding, light | 9 | 5 | 24 | 38 | 21 | 28 | 38 | 2.9 m | +25 | +4 | launches, keeps speed |
| onrush | sprinting, light; after a dash, light | 11 | 5 | 28 | 44 | 24 | 36 | 38 | 6.0 m | +24 | +3 | armor 20, keeps speed |
| guillotine | off a wall, light | 11 | 5 | 22 | 38 | 23 | 44 | 46 | 7.9 m | +25 | +5 | spikes down |
| execute | on a staggered enemy, heavy | 26 | 5 | 38 | 69 | 42 | 95 | 10 | 5.4 m | +6 | -7 | launches, safe 0 to 56, can't be blocked |
| riposte | after a parry, light or heavy | 13 | 4 | 28 | 45 | 25 | 62 | 10 | 5.8 m | +9 | -3 | safe 0 to 19, can't be blocked |

## Dual blades

Relentless. Small hits that never commit you, and nothing keeps an enemy in the air longer.

Guard: covers 70° to each side, lets 20% through, breaks after 65 poise damage, and parries for its first 11 frames.

| Move | How | Windup | Active | Recovery | Total | Next | Damage | Poise | Reach | Hit | Block | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| nip | light; light after riposte | 5 | 2 | 11 | 18 | 10 | 8 | 8 | 3.9 m | +14 | +3 |  |
| tuck | light after 4 moves | 4 | 2 | 11 | 17 | 9 | 8 | 8 | 3.9 m | +14 | +3 |  |
| scissor | light after tuck | 6 | 5 | 12 | 23 | 15 | 14 | 16 | 4.0 m | +13 | +2 | 2 hits |
| gale | light after scissor | 6 | 7 | 13 | 26 | 17 | 21 | 24 | 4.4 m | +14 | +2 | 3 hits |
| crossing | light after gale | 9 | 3 | 20 | 32 | 18 | 26 | 30 | 4.6 m | +14 | +1 | 2 hits |
| whirl | heavy | 14 | 18 | 20 | 52 | 38 | 41 | 52 | 4.9 m | +17 | +1 | 4 hits |
| spiral | back + heavy; sliding, heavy; heavy after 8 moves | 11 | 5 | 19 | 35 | 22 | 17 | 26 | 4.0 m | +13 | 0 | launches, 2 hits, hold to follow |
| needle | forward + heavy; sprinting, heavy; after a dash, heavy | 14 | 7 | 21 | 42 | 27 | 24 | 24 | 8.0 m | +17 | 0 | safe 12 to 20 |
| flit | in the air, light; light after wheel, swoop | 4 | 2 | 10 | 16 | 9 | 7 | 7 | 4.0 m | +14 | +2 |  |
| flutter | light after flit | 4 | 2 | 10 | 16 | 9 | 7 | 7 | 4.0 m | +14 | +2 |  |
| wheel | light after flutter | 5 | 6 | 12 | 23 | 15 | 14 | 16 | 4.0 m | +13 | +1 | 2 hits |
| drill | in the air, heavy; off a wall, heavy; heavy after 4 moves | 8 | 5 | 20 | 33 | 19 | 30 | 34 | 2.1 m | +17 | +2 | launches, shockwave, stronger from higher up, to ×2 |
| skim | sliding, light | 5 | 6 | 13 | 24 | 15 | 16 | 24 | 1.9 m | +15 | +2 | launches, 2 hits, keeps speed |
| dart | sprinting, light; after a dash, light | 4 | 5 | 14 | 23 | 13 | 20 | 20 | 5.0 m | +14 | +1 | 2 hits, keeps speed |
| swoop | off a wall, light | 5 | 5 | 12 | 22 | 14 | 24 | 24 | 7.3 m | +14 | +1 | 2 hits |
| execute | on a staggered enemy, heavy | 16 | 12 | 24 | 52 | 35 | 56 | 12 | 4.6 m | +9 | -4 | launches, 3 hits, safe 0 to 40, can't be blocked |
| riposte | after a parry, light or heavy | 7 | 5 | 18 | 30 | 17 | 36 | 10 | 5.4 m | +12 | 0 | 2 hits, safe 0 to 13, can't be blocked |

## Spear

Own the space in front of you. The point does the work, so fight at full stretch.

Guard: covers 65° to each side, lets 14% through, breaks after 85 poise damage, and parries for its first 9 frames.

| Move | How | Windup | Active | Recovery | Total | Next | Damage | Poise | Reach | Hit | Block | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| probe | light; light after vault, riposte | 7 | 3 | 13 | 23 | 14 | 11 | 9 | 5.2 m | +13 | +1 | stronger at the tip |
| press | light after probe, hamstring, impale | 6 | 3 | 13 | 22 | 13 | 11 | 9 | 5.3 m | +13 | +1 | stronger at the tip |
| flurry | light after press | 8 | 10 | 15 | 33 | 23 | 27 | 28 | 5.7 m | +15 | +2 | 3 hits, stronger at the tip |
| broadside | light after flurry | 13 | 5 | 24 | 42 | 25 | 22 | 28 | 5.1 m | +20 | +1 | throws, stronger at the tip |
| skewer | heavy | 16 | 5 | 26 | 47 | 29 | 31 | 32 | 7.3 m | +21 | +1 | stronger at the tip, charge 14: ×1.35, 38: ×1.85 |
| uproot | back + heavy; sliding, heavy; heavy after 7 moves | 14 | 4 | 25 | 43 | 26 | 17 | 25 | 5.0 m | +18 | 0 | launches, hold to follow |
| vault | forward + heavy; sprinting, heavy; after a dash, heavy | 13 | 6 | 20 | 39 | 25 | 25 | 36 | 6.4 m | +25 | +4 | launches, safe 6 to 14 |
| skyProbe | in the air, light | 5 | 3 | 12 | 20 | 12 | 10 | 8 | 5.0 m | +13 | +1 | stronger at the tip |
| skyWheel | light after skyProbe, stoop | 6 | 6 | 14 | 26 | 16 | 15 | 14 | 4.6 m | +14 | +1 |  |
| skyPin | light after skyWheel | 9 | 3 | 18 | 30 | 17 | 22 | 24 | 4.9 m | +20 | +3 | spikes down |
| plunge | in the air, heavy; off a wall, heavy; heavy after skyProbe, skyWheel, stoop | 9 | 4 | 26 | 39 | 21 | 42 | 50 | 2.4 m | +21 | +2 | launches, shockwave, stronger from higher up, to ×2.6 |
| hamstring | sliding, light | 7 | 5 | 17 | 29 | 17 | 15 | 21 | 2.9 m | +18 | +2 | launches, keeps speed |
| impale | sprinting, light; after a dash, light | 6 | 6 | 20 | 32 | 18 | 22 | 22 | 6.5 m | +17 | +1 | stronger at the tip, keeps speed |
| stoop | off a wall, light | 7 | 5 | 16 | 28 | 17 | 26 | 26 | 8.8 m | +21 | +3 |  |
| execute | on a staggered enemy, heavy | 19 | 4 | 30 | 53 | 32 | 60 | 10 | 5.0 m | +8 | -4 | launches, safe 0 to 42, can't be blocked |
| riposte | after a parry, light or heavy | 9 | 3 | 22 | 34 | 19 | 42 | 10 | 5.6 m | +11 | -2 | safe 0 to 14, can't be blocked |

## War hammer

Breaks guards, breaks armor, breaks the ground. Fewer hits, and every one of them staggers something.

Guard: covers 75° to each side, lets 10% through, breaks after 120 poise damage, and parries for its first 8 frames.

| Move | How | Windup | Active | Recovery | Total | Next | Damage | Poise | Reach | Hit | Block | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| swat | light | 11 | 4 | 20 | 35 | 21 | 22 | 34 | 4.5 m | +25 | +4 | armor 8 |
| backswat | light after 4 moves | 11 | 4 | 21 | 36 | 21 | 22 | 34 | 4.5 m | +25 | +4 | armor 8 |
| anvil | light after backswat | 17 | 4 | 30 | 51 | 30 | 48 | 84 | 5.8 m | +25 | +6 | launches, shockwave, armor 18 |
| quake | heavy | 21 | 6 | 34 | 61 | 37 | 66 | 116 | 7.1 m | +23 | +4 | launches, shockwave, armor 32, charge 20: ×1.3, 52: ×1.8 |
| golf | back + heavy; sliding, heavy; heavy after 6 moves | 16 | 5 | 28 | 49 | 29 | 28 | 44 | 4.4 m | +24 | +4 | launches, armor 12, hold to follow |
| battering | forward + heavy; sprinting, heavy; after a dash, heavy | 15 | 6 | 26 | 47 | 29 | 26 | 64 | 6.1 m | +24 | +5 | throws, armor 36 |
| skySwat | in the air, light | 8 | 4 | 16 | 28 | 17 | 20 | 26 | 4.3 m | +21 | +3 |  |
| skyDrive | light after skySwat | 12 | 4 | 22 | 38 | 23 | 34 | 46 | 4.3 m | +26 | +6 | spikes down |
| plunge | in the air, heavy; off a wall, heavy; heavy after skySwat, meteor | 12 | 5 | 32 | 49 | 27 | 56 | 100 | 4.1 m | +24 | +5 | launches, shockwave, armor 30, stronger from higher up, to ×2.6 |
| shinbreaker | sliding, light | 8 | 5 | 21 | 34 | 19 | 22 | 44 | 2.2 m | +26 | +6 | launches, keeps speed |
| wrecker | sprinting, light; after a dash, light | 10 | 5 | 25 | 40 | 23 | 30 | 46 | 5.2 m | +24 | +4 | throws, armor 16, keeps speed |
| meteor | off a wall, light | 10 | 5 | 22 | 37 | 22 | 38 | 56 | 7.0 m | +25 | +6 | spikes down |
| execute | on a staggered enemy, heavy | 24 | 4 | 36 | 64 | 39 | 82 | 10 | 4.6 m | +6 | -6 | launches, safe 0 to 52, can't be blocked |
| riposte | after a parry, light or heavy | 12 | 4 | 26 | 42 | 24 | 52 | 10 | 5.2 m | +9 | -3 | launches, safe 0 to 18, can't be blocked |

## Staff

Made for crowds. Every spin feeds the next, both ends hit, and no other weapon parries as easily.

Guard: covers 100° to each side, lets 12% through, breaks after 95 poise damage, and parries for its first 13 frames.

| Move | How | Windup | Active | Recovery | Total | Next | Damage | Poise | Reach | Hit | Block | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| turn | light; light after riposte | 6 | 4 | 12 | 22 | 14 | 9 | 11 | 4.4 m | +14 | +1 |  |
| counterturn | light after 4 moves | 5 | 4 | 12 | 21 | 13 | 9 | 11 | 4.3 m | +14 | +1 |  |
| halo | light after counterturn | 7 | 6 | 12 | 25 | 17 | 11 | 13 | 4.4 m | +14 | +1 |  |
| tide | light after halo | 5 | 6 | 13 | 24 | 15 | 11 | 13 | 4.4 m | +14 | +1 |  |
| comet | light after tide | 11 | 4 | 24 | 39 | 22 | 32 | 46 | 5.8 m | +23 | +4 | shockwave |
| monsoon | heavy | 14 | 24 | 20 | 58 | 44 | 38 | 60 | 4.8 m | +18 | +1 | 4 hits, armor 14 |
| scoop | back + heavy; sliding, heavy; heavy after 8 moves | 12 | 4 | 22 | 38 | 23 | 14 | 24 | 4.4 m | +18 | +1 | launches, hold to follow |
| drumbeat | forward + heavy; sprinting, heavy; after a dash, heavy | 13 | 5 | 20 | 38 | 24 | 21 | 34 | 6.8 m | +24 | +4 | throws |
| skyTurn | in the air, light | 4 | 4 | 11 | 19 | 11 | 9 | 9 | 4.3 m | +14 | +2 |  |
| skyHalo | light after skyTurn, pinwheel | 5 | 7 | 12 | 24 | 16 | 11 | 11 | 4.3 m | +12 | 0 |  |
| skyComet | light after skyHalo | 8 | 4 | 18 | 30 | 17 | 20 | 24 | 4.3 m | +20 | +3 | spikes down |
| plunge | in the air, heavy; off a wall, heavy; heavy after skyTurn, skyHalo, pinwheel | 9 | 4 | 22 | 35 | 20 | 33 | 46 | 3.2 m | +21 | +3 | launches, shockwave, stronger from higher up, to ×2 |
| ankle | sliding, light | 6 | 6 | 15 | 27 | 17 | 12 | 20 | 2.4 m | +17 | +1 | launches, keeps speed |
| slipstream | sprinting, light; after a dash, light | 5 | 6 | 16 | 27 | 16 | 16 | 18 | 5.0 m | +16 | +1 | keeps speed |
| pinwheel | off a wall, light | 6 | 6 | 14 | 26 | 16 | 20 | 24 | 7.4 m | +20 | +3 |  |
| execute | on a staggered enemy, heavy | 18 | 5 | 28 | 51 | 31 | 52 | 10 | 4.8 m | +9 | -4 | launches, safe 0 to 42, can't be blocked |
| riposte | after a parry, light or heavy | 8 | 4 | 20 | 32 | 18 | 38 | 10 | 5.4 m | +11 | -1 | throws, safe 0 to 14, can't be blocked |

## Unarmed

The fastest hands and the shortest reach. Weave in, land three, and kick someone into a wall.

Guard: covers 65° to each side, lets 30% through, breaks after 50 poise damage, and parries for its first 12 frames.

| Move | How | Windup | Active | Recovery | Total | Next | Damage | Poise | Reach | Hit | Block | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| jab | light; light after riposte | 4 | 2 | 9 | 15 | 9 | 7 | 8 | 3.1 m | +14 | +3 |  |
| cross | light after 4 moves | 4 | 2 | 10 | 16 | 9 | 8 | 9 | 3.3 m | +15 | +3 |  |
| hook | light after cross | 6 | 3 | 11 | 20 | 12 | 11 | 13 | 3.0 m | +16 | +3 |  |
| roundhouse | light after hook | 9 | 4 | 20 | 33 | 19 | 20 | 28 | 3.5 m | +21 | +3 |  |
| palm | heavy | 14 | 3 | 22 | 39 | 24 | 24 | 36 | 4.2 m | +25 | +4 | throws, charge 12: ×1.35, 32: ×1.9 |
| uppercut | back + heavy; sliding, heavy; heavy after 7 moves | 9 | 4 | 21 | 34 | 19 | 14 | 24 | 3.3 m | +19 | +2 | launches, hold to follow |
| sidekick | forward + heavy; sprinting, heavy; after a dash, heavy | 11 | 4 | 20 | 35 | 21 | 20 | 32 | 6.0 m | +23 | +4 | throws |
| airJab | in the air, light | 3 | 3 | 9 | 15 | 9 | 6 | 7 | 3.4 m | +14 | +2 |  |
| airKnee | light after airJab, wallKick | 4 | 3 | 10 | 17 | 10 | 8 | 9 | 3.3 m | +14 | +2 |  |
| axeKick | light after airKnee | 8 | 4 | 16 | 28 | 17 | 17 | 24 | 3.3 m | +20 | +3 | spikes down |
| diveKick | in the air, heavy; off a wall, heavy; heavy after airJab, airKnee, wallKick | 7 | 4 | 16 | 27 | 16 | 26 | 40 | 4.5 m | +20 | +4 | launches, shockwave, stronger from higher up, to ×1.8 |
| sweepKick | sliding, light | 5 | 5 | 14 | 24 | 14 | 9 | 18 | 1.5 m | +17 | +2 | launches, keeps speed |
| flyingKnee | sprinting, light; after a dash, light | 5 | 5 | 16 | 26 | 15 | 16 | 24 | 4.7 m | +19 | +2 | keeps speed |
| wallKick | off a wall, light | 5 | 6 | 13 | 24 | 15 | 20 | 28 | 7.5 m | +22 | +4 | throws |
| execute | on a staggered enemy, heavy | 17 | 4 | 26 | 47 | 29 | 42 | 10 | 4.0 m | +9 | -3 | launches, safe 0 to 38, can't be blocked |
| riposte | after a parry, light or heavy | 6 | 3 | 18 | 27 | 14 | 30 | 10 | 4.6 m | +13 | 0 | throws, safe 0 to 11, can't be blocked |

## Bow

Shoot on the move, leap away from trouble, and stop a charge with one full draw. Weak once they reach you.

Guard: covers 55° to each side, lets 35% through, breaks after 40 poise damage, and parries for its first 8 frames.

| Move | How | Windup | Active | Recovery | Total | Next | Damage | Poise | Reach | Hit | Block | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| snap | light; sprinting, light; light after 4 moves | 8 | 1 | 13 | 22 | 13 | 10 | 10 | ranged | +15 | +2 | arrow |
| snapAgain | light after snap | 7 | 1 | 13 | 21 | 12 | 10 | 10 | ranged | +15 | +2 | arrow |
| fan | light after snapAgain | 12 | 1 | 20 | 33 | 19 | 27 | 36 | ranged | +14 | +1 | 3 × arrow |
| draw | heavy; heavy after disengage, bash, riposte | 18 | 1 | 22 | 41 | 26 | 24 | 26 | ranged | +21 | +3 | heavy-arrow, charge 16: ×1.4, 42: ×2.3 |
| disengage | back + heavy; sliding, heavy; heavy after snap, snapAgain, slideShot | 10 | 2 | 18 | 30 | 17 | 21 | 38 | ranged | +21 | +4 | 2 hits, arrow, safe 6 to 15, leaps back 4 m |
| bash | forward + heavy; sprinting, heavy; after a dash, heavy | 9 | 3 | 18 | 30 | 17 | 11 | 26 | 4.6 m | +22 | +4 | throws |
| skyShot | in the air, light; light after skyShot, wallShot | 6 | 1 | 12 | 19 | 11 | 11 | 10 | ranged | +15 | +2 | arrow |
| rain | in the air, heavy; off a wall, heavy; heavy after skyShot, wallShot | 13 | 3 | 20 | 36 | 22 | 45 | 60 | ranged | +13 | 0 | 5 × arrow |
| slideShot | sliding, light; after a dash, light | 6 | 1 | 12 | 19 | 11 | 14 | 14 | ranged | +17 | +3 | arrow, keeps speed |
| wallShot | off a wall, light | 6 | 2 | 13 | 21 | 12 | 22 | 24 | ranged | +15 | +2 | 2 × arrow |
| execute | on a staggered enemy, heavy | 16 | 2 | 26 | 44 | 26 | 40 | 10 | 4.2 m | +10 | -2 | launches, safe 0 to 36, can't be blocked |
| riposte | after a parry, light or heavy | 8 | 2 | 18 | 28 | 15 | 32 | 20 | 4.5 m | +14 | +1 | throws, shockwave, safe 0 to 12, can't be blocked |

## Projectiles

| Projectile | Speed | Drop | Damage | Poise | Passes through | Stays stuck |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| arrow | 52 m/s | 7 m/s² | 10 | 8 | 0 | 12 s |
| heavy-arrow | 78 m/s | 4 m/s² | 10 | 10 | 2 | 12 s |
| knife | 34 m/s | 9 m/s² | 9 | 8 | 0 | 10 s |
| javelin | 38 m/s | 8 m/s² | 24 | 26 | 0 | 14 s |

A bow's moves scale these: a shot with 20 damage doubles the arrow's own 10.

## Enemies

Give enemies a player's moveset with longer windups, so their attacks can be read and answered:

```ts
retime(longsword, 'guard-sword', { windup: 3.2, recovery: 1.7, damage: 0.8 })
```

Aim for windups of 18 to 30 frames for light attacks, 35 to 55 for heavy ones, and 40 to 90 for bosses.
Then run `simulateDuel` with `policies.reader()` and `policies.basher()`. A good enemy loses to the first and beats the second.
