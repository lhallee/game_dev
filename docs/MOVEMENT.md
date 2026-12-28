# Movement and cameras

Hold forward and you run, break into a sprint, hop low walls, and climb onto ledges. Everything past that is there for whoever wants to go faster. Every move hands its speed to the next, and nothing takes speed away unless you ask it to.

- [What characters can do](#what-characters-can-do): measured numbers for level design
- [Building levels](#building-levels): which gaps and heights to use
- [How moves chain](#how-moves-chain) and [controls](#controls)
- [Why these numbers](#why-these-numbers)
- [Profiles](#profiles), [cameras](#cameras), and [adding to it](#adding-to-it)

## What characters can do

The motor played each profile to get this table. After changing a value, update it with `node packages/movement/tools/measure.ts --write`.

<!-- measured -->
| | hero | human | heavy | beast | flyer | |
|---|--:|--:|--:|--:|--:|---|
| Run | 5.8 | 3.6 | 3.0 | 4.5 | 3.6 | m/s |
| Sprint | 8.2 | 6.0 | 6.8 | 11.0 | 6.0 | m/s |
| Standing to sprint | 0.13 | 0.22 | 0.60 | 0.42 | 0.22 | s |
| Sprint to a stop | 0.18 | 0.23 | 0.53 | 0.47 | 0.23 | s |
| Jump height | 1.8 | 0.90 | 1.3 | 1.7 | 0.90 | m |
| Shortest jump | 0.75 | 0.50 | 1.1 | 1.2 | 0.50 | m |
| Double jump height | 3.4 | – | – | – | – | m |
| Time in the air | 0.85 | 0.58 | 0.60 | 0.77 | 0.58 | s |
| Gap: sprint and jump | 7.1 | 3.6 | 4.2 | 8.6 | 3.6 | m |
| Gap: double jump | 13.1 | – | – | – | – | m |
| Gap: double jump and dash | 18.5 | – | – | – | 10.7 | m |
| Vaulted while running | 1.2 | 1.2 | 1.2 | 1.2 | – | m |
| Ledge it can grab, above its feet | 2.3 | 2.0 | 2.4 | 1.6 | – | m |
| Highest ledge from the ground, with a wall to run up | 7.6 | 2.9 | 3.7 | 3.3 | 1.1 | m |
| Wall run | 15.3 | – | – | – | – | m |
| Slide, at the start | 11.3 | – | – | – | – | m/s |
| Slide on flat ground | 11.6 | – | – | – | – | m |
| Slide lasts | 1.6 | – | – | – | – | s |
| Slide-jump chain, average | 12.5 | – | – | – | – | m/s |
| 30 m slide down 25° | 17.5 | – | – | – | – | m/s |
| Dash | 3.9 | 3.7 | 4.3 | 4.4 | 4.9 | m |
| Dash lasts | 0.18 | 0.52 | 0.33 | 0.27 | 0.22 | s |
| Glide, level | 17.4 | – | – | – | – | m/s |
| Glide, meters forward per meter down | 8.1 | – | – | – | – |  |
| After a 60 m dive | 35.3 | – | – | – | – | m/s |
| Height won back from it | 36.3 | – | – | – | – | m |
| Climb in a 13 m/s updraft | 3.4 | – | – | – | – | m/s |
| Swim | 6.6 | 2.8 | – | 3.6 | 2.8 | m/s |
| Fly | – | – | – | – | 19.0 | m/s |
<!-- /measured -->

"Highest ledge" includes running up the wall below it. For a free-standing platform, use jump height plus the ledge it can grab.

## Building levels

For the `hero` profile. "Easy" works on a first try without thinking. "Hard" needs good timing and is best kept for shortcuts and secrets.

| Obstacle | Easy | Usual | Hard |
| --- | --- | --- | --- |
| Gap, sprint and jump | up to 5.5 m | 6 m | 7 m |
| Gap with a double jump | up to 9 m | 11 m | 13 m |
| Gap with a double jump and dash | up to 14 m | 16 m | 18 m |
| Step walked over | up to 0.4 m | | |
| Low wall, vaulted at full speed | 0.5 to 1.1 m | 1.2 m | |
| Platform with no wall to climb | up to 1.6 m | 3.5 m | 5.5 m with a double jump |
| Ledge on top of a wall | up to 3.5 m | 5 m | 7.5 m |
| Two walls to bounce between | 3 to 4 m apart | 5 m | 6 m |
| Wall to run along | 8 m | 12 m | 15 m |
| Slope to walk | up to 40° | 50° is the limit | |
| Hill to slide | 15° to 30° | up to 50° | steeper is a fall |
| Grapple | 10 to 25 m | 30 m | 38 m, or 45 m to a `GrapplePoint` |
| Glide from a height | 6 m along per meter down | 8 m | more with a dive, a flare, or an updraft |

- Put something soft in the way of speed: a ramp, a low wall, a bank to slide. A bare wall across a fast line is the only thing here that stops a player.
- Leave ceilings at least 3.6 m high where people jump, and 1 m where they should slide.
- The camera stays comfortable in corridors 1.6 m wide or more. Give arenas rounded or open corners, where it would otherwise have to come close.
- An updraft needs a radius of 10 m or more for circling. A narrower one still gives a good boost when crossed.
- Falling never hurts by default. A long fall into a slide is a reward, so give landings some room ahead.
- Check a jump in your own level with `MovementLab`: build the shapes, `spawn` a character, and see whether it arrives.

## How moves chain

The full table of when each move begins and ends is at the top of [`moves/index.ts`](../packages/movement/src/moves/index.ts). These are the links worth learning, from first to last:

| Do this | To get this |
| --- | --- |
| Sprint, then slide | A burst to 11 m/s. It comes back after 1.4 s |
| Jump out of a slide, and hold slide to land | The fall turns into speed, up to 13 m/s on flat ground, for as long as you keep hopping |
| Slide down anything | Speed grows with the slope. Jump at the bottom to keep it |
| Dash, then jump or slide before it ends | The dash's speed carries on |
| Jump at a wall head-on | Run up it. Near the top, pull up at the speed you arrived with |
| Jump at a wall at an angle | Run along it. Jump again to leave with all of your speed |
| Jump within 0.18 s of touching a wall | Bounce off it with all of your speed |
| Flick the stick sideways in the air | Turn a quarter circle at full speed |
| Strafe across your path while turning the view with it | Gain a little speed in the air. Hopping alone gets to 13 m/s |
| Grapple, then jump off the line | Up to 25 m/s, and a lift |
| Glide, dive, then pull up | Height becomes speed and most of it comes back |
| Press slide while gliding | The wing folds and you land in a slide |

## Controls

| | Keyboard and mouse | Gamepad |
| --- | --- | --- |
| Move, look | WASD, mouse | Sticks |
| Jump, and again to open or fold the glider. Just above the ground it counts for the landing | Space | A |
| Sprint (automatic after a moment) | Shift | Left stick |
| Slide or crouch | Ctrl or C | B |
| Dash or roll | Alt or X | RB |
| Glide | V | |
| Grapple | G | Up |
| Lock on. Flick the view to switch | Middle mouse or Tab | Right stick |

Touch has a stick under the left thumb, looking on the right half, and four buttons: `touchControls(game, element)`.

Options in `movement.assist`: automatic sprint and climbing, pressing once instead of holding for sprint, slide, and glide, and `leniency`, extra seconds of forgiveness on every timed press.

## Why these numbers

Third-person cameras sit farther back than first-person ones, so the same speed looks slower. Speeds here are a little above those of fast shooters to feel the same.

| Choice | Value | Reasoning |
| --- | --- | --- |
| Sprint | 8.2 m/s | Apex Legends players measure about 7.4 m/s with the weapon away |
| Slide-jump chain | 12.5 m/s on average | Players measure about 8.1 m/s for the same chain there. Ours is worth more, because land here is measured in kilometers |
| Start and stop | 0.13 and 0.18 s | Under a quarter of a second reads as instant. Longer feels heavy, which is what `heavy` uses |
| Gravity | 20 m/s² rising, 27 falling | Twice real gravity keeps a 1.8 m jump under a second. Falling faster than rising makes landings crisp |
| Jump | 1.8 m, 0.75 m when tapped | Clears a person. Tapping makes low hops, which chain faster |
| Late and early jumps | 0.12 s after an edge, 0.14 s before landing | About 0.1 s is common in platform games. Players never notice it, only its absence |
| Dash | 3.9 m in 0.18 s, safe for 0.24 s | Longer than a sword's reach, and over before it has to be steered. Safety outlasts the dash so its end isn't a trap |
| Air steering | turns momentum, never adds to it | Newcomers can correct a jump. Going faster takes strafing, which has the 0.85 m/s limit that Source engine games have near 0.76 |
| Fading extra speed | 0.9 per second while running | Half of any bonus is still there after 0.8 s, enough to reach the next move |
| Vault | up to 1.2 m at no cost | Fences, carts, and walls are rhythm instead of obstacles |
| Glide | 8 m along per meter down | From a 50 m tower to the edge of town, but not across the map |

Player measurements are from [Dexerto](https://dexerto.com/apex-legends/apex-legends-how-do-different-legends-abilities-weapons-affect-movement-speed-353298) and [Millenium](https://www.millenium.org/news/324267.html). Treat them as approximate.

## Profiles

`hero`, `human`, `heavy`, `giant`, `beast`, and `flyer` come with the package. AI and players use the same motor, so a profile fits either. Give only what differs:

```ts
defineMovement({ name: 'wolf', extends: 'beast', run: { sprint: 12 }, jump: { height: 2 } })
world.spawn(at(x, y, z), Motor({ profile: 'wolf' }))
```

Every value is described in [`profile.ts`](../packages/movement/src/profile.ts) and can be changed while playing: `?tune=movement.hero.run.sprint:9`. `on: false` removes a move.

- `run.spin` caps how fast the body can turn, so players can get behind something big.
- `run.heading` gives a turning circle, for animals and vehicles.
- `run.edge` keeps townsfolk from walking off drops deeper than that.
- `body.mass` decides who gives way in a crowd, and `body.push` which crates move.

Moves are free by default. For stamina, set `cost` values and `movement.spend = (entity, cost, move) => boolean`.

### Unlocking moves

Give the player a profile of their own, with the moves they have yet to earn switched off. Switch them on while playing, and they work from the next press:

```ts
const moves = defineMovement({ name: 'traveler', jump: { airJumps: 0 }, wallrun: { on: false }, glide: { on: false }, grapple: { on: false } })
// Later, when the glider is found:
moves.glide.on = true
```

| Move | Switch | How the player does it |
| --- | --- | --- |
| Air jump | `jump.airJumps`, how many. A new one counts from the next landing | Jump in the air |
| Slide | `slide.on`. Off also removes crouching | Slide while running |
| Dash | `dash.on`. `dash.air: 0` keeps it on the ground, `dash.style: 'roll'` makes it a roll, `dash.charges` is how many in a row | Dodge |
| Running up walls | `climb.on`. `climb.speed: 0` leaves only ladders and vines | Jump at a wall and hold toward it |
| Wall jump | `bounce.on` | Jump just after touching a wall |
| Wall run | `wallrun.on` | Jump along a wall |
| Vaulting and pulling up | `mantle.on` | By itself, or jump |
| Glider | `glide.on` | Glide, or jump again with no air jumps left |
| Grapple | `grapple.on` | Grapple |
| Flight | `fly.on`, and `PlayerControl.fly = true` for as long as it lasts | |
| Swimming | `swim.on` | |

A profile isn't part of a saved game and outlives it. After loading, set every switch from what was saved, off as well as on. Everyone with the same profile shares its switches, which is why the player needs their own.

## Cameras

`cameraModule()` follows the player by itself. The `camera` service does the rest:

| | |
| --- | --- |
| Aim over the shoulder | `cam.aiming = true` |
| Keep a target in view, from a wolf to a giant | `cam.lockOn(entity)`, with a `LockTarget` for its size and weak point |
| Change the main view | `cam.use(new FirstPersonRig())` |
| Lay a view on top, then give it back | `const back = cam.push(new OrbitRig({ center }))`, then `back()` |
| Photo mode | `cam.push(new PhotoRig())` |
| Cutscene | `await playShots(cam, [{ from, to, look, seconds }]).done` |
| Introduce a boss of any size | `bossIntro(cam, boss)` |
| Pull back on a bridge, drop low in a tomb, fix the view in a room | Spawn a `CameraZone` |
| Shake, recoil, and widening | The `camera:shake`, `camera:kick`, and `camera:punch` events |

Bosses and the parts of them that can break get a `LockTarget` by themselves. Give one to anything else that is much larger or smaller than a person: `LockTarget({ height, half })` is where to look, in meters above its position, and half of how tall it is, so the camera steps back far enough to show it.

The follow camera looks after itself. On a hillside the view tilts with the slope, along a wall it moves to the open side, and with something right behind the character it steps aside or higher instead of pressing in. The direction the player chose never changes. Whatever still gets between them, such as a trunk, a low branch, or the leg of a giant, opens around the character like a window. Plants and `RigidBody` do that by themselves, and any other material does after `seeThrough(material)`.

All of them blend. `camera.comfort` holds what players may adjust: field of view, distance, shake, motion, shoulder, and how strongly the view swings behind the character on a gamepad. `motion: 0` removes everything that isn't needed to play.

## Adding to it

- **A move** is one file in `packages/movement/src/moves` with `start`, `step`, and `stop`, and a line in the table there. Its numbers get a group in `profile.ts`.
- **Wind and water** come from `movement.windAt` and `movement.waterAt`, which a world replaces with its own. `Updraft` and `WaterVolume` are for placing by hand.
- **Attacks and spells** move characters with `drive` (lunges), `launch` (knockback), and `plunge`. They stay inside the level like any other motion.
- **Ladders, vines, nets, and ropes** are colliders with that surface name.
- **Footsteps, dust, and sounds** listen for the `move` event, which names the surface and speed. `footprintsModule()` presses down grass and snow.
- **Tests**: `MovementLab` drives a character without a screen. See `packages/movement/test`.
