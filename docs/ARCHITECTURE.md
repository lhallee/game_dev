# Architecture

The factory is a set of small engine packages, a gallery that proves each technique, and games built on top. This page is the contract between them. Read it before adding a package or changing how two of them talk.

## The shape of it

```
games/<slug>        One game: its design bible, content files, and any custom systems
  └─ @gf/kit        Turns a game definition into a running game
      ├─ story  rpg  ui  audio          What the player reads, earns, sees, and hears
      ├─ magic  combat  ai              What characters do to each other
      ├─ movement  anim  vfx  world     Bodies, motion, spectacle, and land
      ├─ procgen                        Generated textures, models, and buildings
      ├─ render  physics                Pixels and collisions
      └─ core                           Entities, time, input, events, saving
apps/gallery        One page per technique, used for judging and testing visuals
tools               Command-line tools: screenshots, playtests, world baking, new games
```

Dependencies only point down. A package may use anything below it, never above or beside it unless listed in its `package.json`. When two packages on the same level need to react to each other, they use events, and `@gf/kit` connects them.

Nothing here knows about any particular game. Setting, characters, and story live in `games/<slug>` only.

## Lifecycle

A `Game` owns entities (`game.world`), events, time, input, strings, and saves. Packages plug in as modules:

```ts
export function physicsModule(): GameModule {
  return {
    name: 'physics',
    async init(game) {
      game.provide('physics', new PhysicsService(game))
      game.system('fixed', Order.fixed.physics, 'physics:step', (dt) => ...)
    },
  }
}
```

Each frame runs four phases:

| Phase | Rate | For |
|---|---|---|
| `input` | per frame | Devices, UI focus |
| `fixed` | 60 per second | All gameplay: intent, abilities, movement, physics, contacts, logic |
| `update` | per frame | Anything visual: animation, IK, cloth, camera, effects, UI, audio |
| `render` | per frame, skipped in tests | Preparing and drawing |

Rules that keep this working:

- **Gameplay runs in `fixed`.** Visual systems read `Transform.viewPosition`, which is smoothed between steps.
- **Gameplay never needs a renderer.** Every rule must run in a Node test with `game.advance(seconds)`. If a system draws, put the drawing in a separate `update` system.
- **Hit stop and slow motion change `time.dt`.** Use `time.realDt` only for UI and camera feel.
- **Order numbers come from `Order`.** Offset from the nearest name.

## Coordinates

One unit is one meter. +Y is up, +X is east, -Z is north. Yaw 0 faces -Z and positive yaw turns left. `yawOf` and `yawToDir` convert.

The world is Earth-sized, and GPU numbers lose millimeters beyond a few kilometers. So:

- `Transform.position` and every gameplay API use **absolute world coordinates** in double precision.
- `render.root` is shifted by `-game.origin`. Add meshes with `render.add(mesh)` and set `mesh.position` to its absolute position. The matrices sent to the GPU come out small.
- **Never write an absolute coordinate into a vertex buffer, instance matrix, uniform, or storage buffer.** Pick a local anchor near the content, place the mesh at the anchor, and store offsets from it.
- In shaders, `positionWorld` is relative to the origin, so it jumps when the origin moves. For patterns fixed to the world, add `environment.u.originTile` (repeats every 4096 m, for textures) or `originNoise` (every 65536 m, for noise). Texture sizes in world mapping must divide 4096.
- Code that keeps its own positions on the GPU listens for `origin:shift`.
- `origin.y` is always 0, so heights are the same everywhere.
- **A character's position is at its feet.**
- **Models** have their origin where they touch the world: the base of a tree, the grip of a weapon. A weapon's blade points along +Y and its cutting edge faces -Z. Characters and creatures face -Z.

### Near and far

Land has collision only within about 50 meters of each player, because a whole country of it wouldn't fit in memory. Two rules keep the rest of the world standing:

- **Characters walk on the shape of the land** where it isn't solid. Someone who lives 100 meters away goes about their day without anyone holding up the ground.
- **Loose things that lie on it wait** until it's solid again. Something that falls out there comes to rest where the land is.

Raycasts, though, only hit what is solid. Ask `land.heightAt` about places far from players. `physics.hasTerrain(x, z)` tells which kind of place it is, and `land.track(entity)` keeps the ground solid around something that has to roll or be hit out of the player's reach.

## Shared contracts

These types are the seams between packages. Change one only with everything that uses it.

| Contract | Where | Written by | Read by |
|---|---|---|---|
| `Motor` | `movement/motor.ts` | Player control and AI write `intent`; the motor writes the rest | anim, combat, ai, audio, camera |
| `Combatant`, `HitSpec`, `CombatService` | `combat/types.ts` | combat | magic, ai, rpg, ui |
| `Caster`, `MagicService` | `magic/types.ts` | magic | ai, ui, player control |
| `Land` | `world/types.ts` | world | physics users, ai, magic, story, ui |
| `GroundField` | `render/ground-field.ts` | magic, vfx, footsteps | terrain, grass, water, gameplay |
| `Canopy` | `render/canopy.ts` | The plant field, and anything else that hides the sky | every `SurfaceMaterial`, exposure, film light |
| `LandSource` | `world/source.ts` | Earth and noise sources | terrain, scatter, water |
| `SurfaceMaps` | `render/materials/maps.ts` | procgen, asset import | world, procgen models, characters |
| `StructurePlan` | `physics/structure-types.ts` | procgen buildings and props | destruction |
| `windAt` / `windAtCpu` | `render/wind.ts` | environment | everything that sways |
| `world:impact` | `core/shared.ts` | magic, combat, vfx | destruction, foliage, water, element grid, AI |
| `sound`, `camera:shake` | `core/shared.ts` | anyone | audio, camera |

### One path for damage

Swords, spells, traps, and falls all build a `HitSpec` and call the combat service. That one path applies teams, guards, parries, dodges, resistances, poise, and modifiers from `@gf/rpg`, then emits `combat:hit`. Nothing else changes `hp`.

### Gameplay announces, presentation listens

Combat doesn't play animations or sounds. It emits `combat:attack` with exact phase timings, and the animator stretches the swing to fit. Effects, sounds, hit stop, and camera shake are attached to events in one place, `@gf/kit`'s feel layer, where a game can override them. Magic is the exception: a spell's visuals are part of its definition, so `@gf/magic` uses `@gf/vfx` directly.

### Data first

Content is plain data made with a `define...` function: spells, weapons, enemies, bosses, items, quests, dialogue, characters, eras. A definition says what a thing is. Behavior that data can't express goes in an optional function on the same definition, next to the data it belongs with.

```ts
export const frostLance = defineSpell({ id: 'frost-lance', ... })
```

IDs are kebab-case and unique within their kind. Content files import only from `@gf/*` and other content.

## Feel lives in tunables

Any number a designer would want to change goes through `tune('path', { ... })` and is read at the moment of use. Tunables can be changed live, from a URL (`?tune=movement.hero.run.speed:9`), and from a game's `tuning` preset.

## Randomness

Use `Rng` or the hash functions with an explicit seed. `Math.random` is banned in anything that affects gameplay or placement, because worlds must come out the same for every player and tests must be repeatable.

## Performance budgets

Target: 60 frames per second at 1080p on a mid-range laptop GPU from 2021 (`medium`), and on a desktop RTX 3060 (`high`).

| Budget | medium | high |
|---|---|---|
| GPU frame | 14 ms | 14 ms |
| CPU frame (all systems) | 6 ms | 6 ms |
| Draw calls | 600 | 1000 |
| Visible triangles | 1.5 M | 3 M |
| Shader compiles during play | 0 | 0 |
| Buffers sent to the graphics card per frame | 200 | 200 |
| Garbage per frame | 300 KB | 300 KB |

How we stay inside it: instancing for anything repeated more than a few times, GPU culling for vegetation, texture arrays instead of many materials, pooled effects, no garbage from per-frame loops, and materials warmed up during loading. Check `render.quality` for counts and distances, and make every feature degrade gracefully when it's off.

`pnpm shot --game <slug> --at 8 --count` lists what one frame draws, heaviest first and by pass, so give the things you add a `name`. Shadows are easy to overlook: the sun has three or four shadow maps, and by nature each holds everything near the camera. The renderer leaves out whatever can't cast a shadow where a map is used, judging by an object's bounding sphere. So keep `frustumCulled` on, and give anything that moves its vertices a `boundingSphere` that fits every pose.

`pnpm profile <game>` measures what a frame costs the processor: the time of every system, the functions behind it, their garbage, and the longest frames. `--browser` adds everything that drawing takes, and what goes to the graphics card. At 300 KB of garbage a frame the browser cleans up about once a second, for a millisecond or so. What people feel as stutter is several times that, or a single frame that builds something large. What makes garbage without looking like it:

- `Math.hypot`. Use `hypot` from `@gf/core`.
- An array that is emptied and filled again, because it has to grow again. Write over it, and set its `length` at the end.
- Sorting, which works on a copy. If the comparison returns a fraction, that's another piece for every pair, so return -1, 0, or 1.
- Handing fractions to a function that is called thousands of times. Leave them in a `Float64Array` that both sides know.
- A closure inside a loop, a text put together as a key, and an object returned only to be taken apart.

Physics sorts its colliders into a search tree when it steps. After one is added or removed, the next question, such as a ray cast or a character's step, makes it sort again, and that costs nearly as much as a whole step. Once in a while is fine. Something that changes colliders tick after tick does so right before the solver, at `Order.fixed.physics - 10`, as falling debris does. A question that can live with an answer from a moment ago, such as whether a wall muffles a sound, asks with `{ stale: true }` and never makes it sort.

A buffer costs about as much to send as a draw call, however small it is. Uniforms made with `uniform()` from `@gf/render/tsl` are shared by everything that is drawn, and sent once. Those with `onObjectUpdate` belong to each object. Never set `DynamicDrawUsage` on an attribute: three.js then sends all of it in every pass, changed or not. `needsUpdate` and `addUpdateRange` are enough. A texture has no ranges: `needsUpdate` sends all of it, so a map that changes a little at a time sends squares with `sendPatch` from `@gf/render/patch`.

## What the kit adds

`@gf/kit` is the only package that knows all the others. `docs/GAMES.md` is the guide for making a game with it. Inside, each file connects one thing:

| File | Connects |
|---|---|
| `define.ts`, `check.ts` | The game definition, and the check that names everything misspelled or missing |
| `modules.ts` | Which modules run, in which order. Services that need each other are created here |
| `kit.ts`, `boot.ts`, `headless.ts` | Title, new game, loading, travel, and the same game without a screen |
| `houses.ts`, `ways.ts`, `clearings.ts` | The story's places to towns, roads, and open ground |
| `cast.ts`, `townsfolk.ts`, `residents.ts` | The story's people and everyone else to bodies near the player |
| `senses.ts`, `sky.ts` | Light, cover, noise, and weather to what people notice and do |
| `stage.ts`, `framing.ts`, `film-light.ts` | Conversations and scenes to cameras and lights |
| `foes.ts` | Encounters to enemies, bosses, and arenas |
| `bind/` | Services to menus, HUD, map, settings, and saves |
| `feel/` | Combat events to hit stop, shake, light, sound, and effects |

If a feature needs two packages that don't know each other, it belongs here, driven by their events.

## Adding a package

1. `packages/<name>` with a `package.json` like its neighbors, `src/index.ts`, and `test/`.
2. Run `pnpm install`.
3. Export a `<name>Module()`, declare its service in `ServiceMap`, and add it to `@gf/kit`.
4. Add a gallery page if it draws anything, and tests for everything that doesn't.
