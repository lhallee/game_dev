# Magic

`@gf/magic` casts spells, simulates fire, frost, water, growth, and lightning on the ground, and makes the two work together. Spells act on the world first: they freeze lakes, level towers, and leave marks that stay.

```ts
await game.use(renderModule({ canvas }), physicsModule(), destructionModule(), movementModule(), combatModule(), vfxModule(), magicModule())

world.spawn(at(0, 0, 0), Player(), Motor(), Combatant({ team: 'heroes' }), Fighter({ weapons: ['staff'] }), Caster({ spells: ['storm-needle', 'candle-to-sun', 'ninefold-seal'] }))
```

Only `@gf/core` is required. Without land or physics the ground is flat, without destruction buildings ignore spells, and without a renderer everything still works, which is how it's tested. Install `vfxModule()` before `magicModule()`, or spells are invisible.

See every spell on the gallery's `magic` page, and the elements meeting on `element-interplay`.

## The default book

<!-- spells:start -->
| Spell | Id | School | Tier | What it does |
| --- | --- | --- | ---: | --- |
| Ash Step | `ash-step` | Ember | 1 | Burn away here and kindle there. The line between keeps burning. |
| Candle to Sun | `candle-to-sun` | Ember | 1 | Hold a flame overhead and feed it. A spark lights a campfire. A small sun burns down a wood. |
| Borrowed Thunder | `borrowed-thunder` | Storm | 1 | Lend your weapon to the storm for five blows. Each one looks for someone else to visit. |
| Storm Needle | `storm-needle` | Storm | 1 | A thread of lightning, quicker than a word. It undoes whatever spell it touches. |
| Briar Snare | `briar-snare` | Verdant | 1 | The ground closes its hand. It lets go later, and leaves flowers to apologize. |
| Lantern Moths | `lantern-moths` | Dawn | 1 | A handful of small lights with somewhere to be. Flowers open where they rest. |
| Still Mirror | `still-mirror` | Arcane | 1 | A pane of hexagons, up for a heartbeat. Raise it at the last moment and the spell goes home. |
| Stillwater | `stillwater` | Rime | 2 | One drop falls, and everything it ripples through stops. Lakes can be walked on. Fires forget themselves. |
| Thunderhead | `thunderhead` | Storm | 2 | Invite the weather. It rains first, so that everything conducts. |
| Wandering Gale | `wandering-gale` | Gale | 2 | A storm on a leash. It wears whatever it walks through: fire, frost, sea, or lightning. |
| Tidecall | `tidecall` | Tide | 2 | The sea has a long memory and longer arms. Everything it passes is wet, moved, and quiet. |
| Root Bridge | `root-bridge` | Verdant | 2 | Ask the old roots for a road. A grove comes up where it lands. |
| Daybreak Blades | `daybreak-blades` | Dawn | 2 | Swords drawn from the first hour of the day. They hang behind you like a crown until you lower your hand. |
| Mendsong | `mendsong` | Dawn | 2 | Sing the place back to how it remembers itself. Stones go home. Ash turns green. |
| Fall Upward | `fall-upward` | Hollow | 2 | Turn a circle of the world over. Everything in it drops into the sky, and then remembers. |
| Amber Hour | `amber-hour` | Hours | 2 | A dome where a second takes six. Arrows hang. Falling towers think it over. You walk between them. |
| Horizon Cut | `horizon-cut` | Arcane | 2 | Draw one line across the world. Nothing happens. Then everything above it moves. |
| Fallen Ember | `fallen-ember` | Ember | 3 | Pull one coal out of the sky. Wherever it lands, the maps will need correcting. |
| Thousand-Year Acorn | `thousand-year-acorn` | Verdant | 3 | Plant it, and step back. All thousand years arrive at once. |
| Black Noon | `black-noon` | Dawn | 3 | Close the eye of the sun, and open it once, narrowly, on whatever you are looking at. |
| Hollow Star | `hollow-star` | Hollow | 3 | Hang a hole in the air. It takes the town apart, stone by stone, and holds it. Point, and it gives the town to someone else. |
| Ninefold Seal | `ninefold-seal` | Arcane | 3 | Nine circles, each the key to the one below. Let a single drop of light fall through all of them. |
<!-- spells:end -->

A game pays only for the spells it lists. The rest are never built or compiled:

```ts
magicModule() // the whole default book
magicModule({ spells: ['storm-needle', 'stillwater', 'ninefold-seal'] }) // exactly these three
magicModule({ spells: ['storm-needle', quietus] }) // one of ours and one of yours
magicModule({ spells: [...spellbook, quietus] }) // everything, and yours. From '@gf/magic/book/index'
```

## Giving someone magic

`Caster` holds what a character knows. For the player, that also fills the spell bar.

```ts
const hero = world.spawn(at(0, 0, 0), Player(), Motor(), Combatant({ team: 'heroes' }), Fighter({ weapons: ['staff'] }), Caster({ spells: ['storm-needle'] }))
const caster = world.need(hero, Caster)

caster.spells.push('stillwater') // learned. It takes the first gap on the bar
caster.upgrades.set('stillwater', ['vast', 'echo']) // improved
world.need(hero, SpellHand).slots = ['stillwater', '', 'storm-needle'] // arranged by the player
```

With `@gf/rpg` you don't touch the component. A skill, item, boon, or quest reward grants `{ unlock: 'spell', id: 'stillwater' }` or `{ upgrade: 'spell', id: 'stillwater', with: 'echo' }`, and the caster follows. A spell has to be in the game's book before anyone can learn it.

Enemies are the same: give them `Caster` and a team. `@gf/ai` picks spells by their `hints`.

## Connecting a game

| What | How |
| --- | --- |
| Loading screen | `await game.use(..., magicModule())` builds what the spells need. Then `await render.warm()` compiles it, once the scene is filled and before the screen lifts. Without that, the first cast stutters. |
| Flashes | `render.fx.flashes = false` turns off flashes and black-and-white frames, holds lightning still, and lets lamps and the sky brighten slowly, so nothing blinks more than three times a second. `packages/magic/test/steady.test.ts` counts it for every spell. And `render.fx.intensity` (0 to 1) scales every screen effect. Set both from the accessibility settings. |
| Camera shake | Spells emit `camera:shake`. The camera scales it by `comfort.shake` from `@gf/movement`. |
| Casting preferences | Write to `castAssist` (below) when a setting changes. |
| Land | With `@gf/world`, nothing to do. A game with land of its own describes it: `magicModule({ ground: (x, z) => ({ height, fuel, water, waterLevel }) })`. Spells then land on it, stop at its water, and can burn or freeze it. |
| Weather | Fire and ice follow the sky, the snow, and the wind. `magicModule({ climate: { dryness, warmth } })` sets them by hand. |
| Trees | With `plantsModule()` from `@gf/world`, nothing to do. A game with trees of its own sets `magic.trees`. |
| Sound | Spells emit `sound` with names from `@gf/audio`. Nothing to do. |
| Saves | Scorched, frozen, and overgrown ground saves itself. Known spells and upgrades belong to your character save. |
| Tests | Leave out the renderer and vfx. `game.advance(seconds)` plays the same rules. |

## Casting

```ts
const magic = game.service('magic')
magic.cast(entity, 'candle-to-sun', { point })   // begins. False if it can't be cast right now
magic.aim(entity, { point })                     // keep aiming until it goes off
magic.release(entity)                            // let go of a held or channeled spell
magic.interrupt(entity)                          // break it, as a stagger does
magic.why(entity, 'candle-to-sun')               // null, or 'mana', 'cooldown', 'busy', 'casting', 'airborne'
```

The same calls serve players, AI, and cutscenes. A casting goes through **gather**, **hold** (a short beat just before), **release**, then **channel** or **recover**. Breaking someone's gather costs them part of the cooldown and leaves them open for a moment. A dodge backs out for free.

`Caster` also holds mana, cooldowns, and power. Games with other costs register them: `magic.resource('souls', { has, spend })`, then `cost: { other: { souls: 2 } }`.

### Players

Any entity with `Player` and `Caster` casts from the input actions.

| Action | Keyboard | Gamepad | Does |
| --- | --- | --- | --- |
| `cast` | Q | RT | Casts the chosen spell. Hold for spells that grow or channel. |
| `spell1` to `spell8` | 1 to 8 | | Casts that slot and chooses it. |
| `spellNext`, `spellPrev` | Wheel | D-pad | Chooses without casting. |
| `ultimate` | R | LT | Casts the strongest spell. |

A spell follows the crosshair until it goes off, and a ring on the ground shows where. With an enemy locked on, spells aim at them. Presses are remembered for a third of a second, so a spell pressed during a swing comes out as soon as the swing allows. **A spell cast out of a swing that landed gathers 1.7 times faster**, which is what makes swords and spells one language. It works the other way too: hands that are casting can't swing, but an attack pressed near the end of a spell comes out as soon as the spell lets go.

The bar is the `SpellHand` component: `slots`, `selected`, `ultimate`, `aiming`, and `refused` (the last failure and why). A spellbook screen writes to `slots`. A HUD reads those, `magic.chargesLeft(entity, spell)`, and `Caster.cooldowns`.

Options for players are in `castAssist`: `numbersCast`, `aimFirst` (show the ring while held, cast on letting go), `toggleHold`, and `snap` (how far ground spells bend toward enemies on a gamepad). Offer them in the settings menu.

## Writing a spell

```ts
export const quietus = defineSpell({
  id: 'quietus',
  name: 'Quietus',
  element: 'frost',
  school: 'rime',
  tier: 2,
  about: 'A bell of cold. Fires go out, and so does courage.',
  cost: { mana: 30, cooldown: 10 },
  style: { kind: 'instant' },
  aim: { at: 'ground', reach: 40, radius: 8 },
  timing: { gather: 0.6, hold: 0.15, recover: 0.4 },
  hints: { use: 'area', range: [5, 38], crowd: 2 },
  deliver: [{ kind: 'burst', payload: { radius: 8, hit: { damage: 40, knockback: 6 }, status: 60, mark: 1, impact: 12, run: ringTheBell } }],
})

function ringTheBell(c: Cast, l: Landing) {
  c.fx({ at: l.at, seconds: 3 })
    .dome({ radius: [[0, 1], [1, 8, 'expoOut']], life: 0.6 })
    .crystals({ form: 'ring', radius: 7, height: 2.4 })
}
```

That's a complete spell: AI can use it, upgrades work on it, wards can stop it, and the simulator can measure it. Most of a spell is data. Functions in `on` (`gather`, `stage`, `hold`, `release`, `channel`, `tick`, `end`) handle what data can't say.

If a spell needs a mesh or a shape of its own, name it in `prepare`, which runs once while the game loads and only in games that have the spell: `prepare: shapesReady(orb, veil)`, or a function that builds what you need.

**Styles:** `instant`, `grow` (held, smoothly stronger), `charge` (held, in stages), `ritual` (builds by itself, stage by stage), `channel` (goes on while held).

**Aim:** `self`, `direction`, `ground`, `target`, `line`. `steer: true` keeps following the aim after release, and `cast.pin()` stops following it early, for spells that put something down before they go off.

**Deliveries**, in any number and order:

| Kind | What it is | Payloads |
| --- | --- | --- |
| `bolt` | Something thrown: speed, gravity, homing, pierce, bounce | `land`, `pass` for those it goes through, `trail` for the ground below |
| `beam` | A line that hurts along its length, for a moment or while channeled | `hit`, `land` |
| `burst` | A payload at a place, now or after a delay | `payload` |
| `chain` | Leaps between bodies | `payload` |
| `field` | An area that lasts: pushes, lifts, attracts, slows, or freezes people, stones, and shots | `payload`, `touch` |
| `wave` | A wall that travels, and can carry what it meets | `hit`, `trail` |
| `rain` | Many bolts from above | `bolt: { land }` |
| `ward` | Stops or reflects what comes at it. Raised just in time, it reflects everything | `shatter` |
| `blink`, `imbue`, `mend`, `bind` | Teleport, enchant a weapon, put things back, hold someone in place | `leave` and `arrive`, `payload`, none, `payload` |

Add your own with `defineDelivery('custom:name', (cast, options) => constructs)`.

A **payload** is what happens where it lands: `hit` (a `HitSpec`), `status`, `mark` (how strongly the element takes to the ground), `impact` (force on buildings and props), `crater`, `gust`, `heal`, `show`, `then` (more deliveries), and `run`.

**Upgrades** change any spell without knowing it: `caster.upgrades.set('stillwater', ['vast', 'echo'])`, or `'*'` for all. The defaults are split, vast, fierce, echo, lingering, swift, frugal, patient, and a heart for each element. Add more with `defineUpgrade`. In your own code, multiply sizes by `c.scale` and damage by `c.power`, or use payloads, which do it for you.

## The elements

The ground within 64 m of the action holds `heat, char, frost, wet, growth, press, fuel, water, metal, charge, steam`, one value of each per half meter, ten times a second. It's the same field the terrain draws from, so what you see is what burns.

```ts
magic.paint(x, z, 5, { heat: 1 })            // set a fire
magic.elements.get(x, z, 'frost')            // how frozen is it here?
magic.gust(at, 12, direction, 1)             // wind: carries fire, clears smoke
magic.shock(at, 1, 9)                        // current: runs through whatever is wet
```

Rules are data, and nothing is special-cased. Burning a wet, overgrown field while the wind blows works because each pair does.

```ts
defineReaction({ id: 'steam-scalds-plants', needs: { steam: 0.3, growth: 0.1 }, change: { growth: -0.3 } })
defineContact({ id: 'brambles', needs: { growth: 0.8 }, slow: 0.4 })
```

The ground acts on whoever stands on it, including whoever made it that way: fire burns, live water shocks, ice slides, and roots catch at the feet. Fire and current from your own side do 30% of their harm to you (`magic.contact.friendly`), so swords and spells can share a field.

Beyond 64 m, scorched earth, ice, and growth are remembered every two meters and saved with the game. Come back in an hour and the scar is still there, unless something grew over it or someone mended it. Fires out there go out, puddles dry, and ice melts in its own time.

## What the world hears

| Event | Meaning |
| --- | --- |
| `magic:cast` | A phase began. `gather` is the warning, `release` the event |
| `magic:end`, `magic:refuse` | It's over, or it couldn't be cast and why |
| `world:impact` | Force on the world. Buildings, trees, props, and people react |
| `magic:fire`, `magic:grow`, `magic:mend` | Something caught fire, life surged, damage is being undone |
| `magic:sky` | The sky changed. People look up, animals run |
| `magic:reflect`, `magic:imbue` | A ward turned something back, a weapon changed |

Villagers and enemies in `@gf/ai` already listen, and so do the plants from `@gf/world`: cuts fell trees, storms uproot them, fire spreads to them, and mending brings them back.

Breakable buildings (`Breakable` from `@gf/physics`) are cut, pulled apart, held, thrown, and mended.

Spells also build. `magic.bridge(...)` grows a root bridge people can walk on, and `magic.tree(by, at, { scale })` raises a tree the size of a cathedral. Both stay until they're burned or cut, and a cut tree falls away from the blade. `magic.grown` lists them.

## Staging

Every spell has four beats. If one is missing, it feels weak no matter how many particles it has.

1. **Gather.** Something is drawn in, and a shape promises what's coming. Light comes from below.
2. **Hold.** Two to five frames where the world stops. `c.still(seconds)` drains the color, `c.hush(seconds)` drops the sound.
3. **Release.** Shape first, then debris, then light. The brightest frame lasts one or two frames.
4. **Linger.** The place is different now. Something keeps moving for seconds, and something stays for good.

Rules that separate a strong frame from a glowing blur:

- One clear silhouette. If it isn't recognizable at thumbnail size, simplify it.
- White cores, saturated edges, dark accents. If everything glows, nothing does.
- Different clocks: a flash of 0.05 s, a shape of 0.4 s, debris for 2 s, smoke for 5.
- Keep a light a meter or more from what it shines on. `bright` is what surfaces get a third of its `reach` away, and it grows with the square of nearness: a light with a reach of 9 m is 36 times too strong at half a meter.
- A rune people stand on takes `at: underfoot(radius)`, or it paints their clothes as well as the ground.
- Scale needs something small beside it. Frame the caster, a tree, or a tower with it.
- Screen effects (`flash`, `impactFrame`, `radialBlur`, `chroma`) at the release only. They respect the player's flash setting.
- Tier 3 changes the sky for everyone: `c.sky({ dark, tint, cover, stay })`. Tier 1 never does. Keep it rare.

`c.fx({...})` starts an effect in the spell's palette and size. `c.until(fx, 'release')` ends it with a phase. `c.after`, `c.during`, and `c.hum` keep time with the rules, so slow motion and tests agree. Shapes made for spells are in `stage/shapes.ts` (`orb`, `veil`, `corona`, `moths`), and `towering(fx)` raises a cloud over a cataclysm.

Each **school** has its own rune circle, gestures, and sound, so players learn to read what's coming. Add one with `defineSchool`.

**Bodies:** `castBody(magic, entity, clipInfo, 'staff')` says which clip to play and how far into it. Release clips start early, so that the hand opens on the step the spell goes off.

## Balance

Cast the whole book headlessly and see what stands out. `--with` measures your own spells instead: every one those files export, or the ones you name, next to any default ones you want to compare with.

```bash
node packages/magic/tools/balance.ts
node packages/magic/tools/balance.ts --with games/my-game/src/spells.ts
node packages/magic/tools/balance.ts quietus,stillwater --with games/my-game/src/spells.ts
```

`--write` updates this page from the default book. `measureSpell` and `outliers` in `@gf/magic/balance` do the same in a test. Damage is to one enemy who never dodges and starts 12 m away, or closer if the spell doesn't reach that far. An attack should stay within its tier: 10 to 45, 30 to 130, and 100 to 420. Spells that grow while held are judged one tier up.

<!-- numbers:start -->
| Spell | Tier | Cast (s) | Cooldown (s) | Mana | Damage | From the ground | Per second | Per mana | Area (m²) | Control (s) | Heals |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Ash Step | 1 | – | 3.5 | 12 | 65 | 51 | 18.7 | 5.5 | 64 | 0.4 | – |
| Candle to Sun | 1 | 2.71 | 1.2 | 14 | 64 | – | 19.9 | 4.6 | 112 | 1.7 | – |
| Borrowed Thunder | 1 | 0.18 | 8.0 | 18 | – | – | – | – | – | – | – |
| Storm Needle | 1 | 0.08 | 0.9 | 8 | 25 | 5 | 27.4 | 3.1 | 16 | 0.5 | – |
| Briar Snare | 1 | 0.33 | 7.0 | 16 | 12 | – | 1.7 | 0.8 | 16 | 2.8 | – |
| Lantern Moths | 1 | 0.35 | 5.0 | 10 | – | – | – | – | – | – | – |
| Still Mirror | 1 | – | 1.3 | 6 | – | – | – | – | – | – | – |
| Stillwater | 2 | 0.92 | 9.0 | 38 | 38 | – | 4.2 | 1.0 | 592 | 5.3 | – |
| Thunderhead | 2 | 1.10 | 18.0 | 46 | 218 | 96 | 12.1 | 4.7 | 1440 | 3.8 | – |
| Wandering Gale | 2 | 0.72 | 16.0 | 42 | 63 | – | 3.9 | 1.5 | 208 | 4.8 | – |
| Tidecall | 2 | 1.00 | 15.0 | 44 | 46 | – | 3.1 | 1.0 | 1120 | 2.0 | – |
| Root Bridge | 2 | 0.70 | 9.0 | 32 | – | – | – | – | – | – | – |
| Daybreak Blades | 2 | 1.17 | 14.0 | 44 | 117 | – | 8.4 | 2.7 | 288 | 1.9 | – |
| Mendsong | 2 | 0.80 | 24.0 | 40 | – | – | – | – | – | – | 60 |
| Fall Upward | 2 | 0.90 | 17.0 | 46 | 87 | – | 5.1 | 1.9 | 336 | 5.1 | – |
| Amber Hour | 2 | 0.75 | 22.0 | 40 | – | – | – | – | 144 | 6.0 | – |
| Horizon Cut | 2 | 0.84 | 11.0 | 36 | 78 | – | 7.1 | 2.2 | 2080 | 1.7 | – |
| Fallen Ember | 3 | 2.10 | 45.0 | 85 | 210 | – | 4.7 | 2.5 | 880 | 2.6 | – |
| Thousand-Year Acorn | 3 | 2.31 | 60.0 | 90 | 169 | – | 2.8 | 1.9 | 336 | 2.9 | 18 |
| Black Noon | 3 | 2.75 | 60.0 | 90 | 274 | 15 | 4.6 | 3.0 | 176 | 1.8 | – |
| Hollow Star | 3 | 1.35 | 40.0 | 132 | 187 | – | 4.7 | 1.4 | 1552 | 6.0 | – |
| Ninefold Seal | 3 | 4.78 | 60.0 | 95 | 326 | 21 | 5.4 | 3.4 | 2064 | 3.0 | – |
<!-- numbers:end -->

## Checking your work

The tools and the tests take your own spells as they are. `--with` names the files that export them, separated by commas, from the root of the repo. An export can be a spell or a list of them.

**Numbers:** see [Balance](#balance).

**Pictures.** Photograph spells at gather, hold, release, peak, and linger, in one sheet:

```bash
node packages/magic/tools/reel.ts storm-needle,stillwater
node packages/magic/tools/reel.ts quietus --with games/my-game/src/spells.ts
```

Add `--land --quality high` for finals. Scenes are in `book/scenes.ts`: where to stand, where to look, and when it peaks. Your own spells get a view worked out from how they aim and how large they are. To choose a better one, set it in a file you pass to `--with`:

```ts
import { spellScenes } from '@gf/magic/book/scenes'

spellScenes.quietus = { aim: [0.5, -9], from: [-5, 2.3, 16], at: [0.7, 4.2, -3], fov: 58, peak: 0.4, linger: 3 }
```

To cast them by hand, open `?demo=magic&with=games/my-game/src/spells.ts` in the gallery. `&spell=` films one, and `&reel=a,b,c` several.

**Rules.** What must be true of every default spell is checked by a function that takes any book, so this is a whole test file:

```ts
import { spellRules } from '@gf/magic/testing'
import { spells } from '../src/spells.ts'

spellRules(spells)
```

Each spell has to come back from a ward raised in time, work with every upgrade at once, and tidy up when it's broken at any moment. Together they have to end the same way twice, leave nothing behind after a thousand casts, and run with only `@gf/core` installed. If yours need services of your own, add them with `spellRules(spells, (game) => { ... })`. `testWorld` from the same place is a small headless world for testing what one spell promises.
