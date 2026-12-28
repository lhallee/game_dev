# Enemies, bosses, and townsfolk

Everyone who isn't the player: what they see and hear, where they walk, what they decide, and how they fight. All of it
is data plus small behaviors, so a new enemy, villager, or boss is one file. Everything runs in Node, so fights can be
tested and tuned without a screen.

```ts
import '@gf/ai/enemies/samples' // or define your own
await game.use(aiModule())
const ai = game.service('ai')
ai.spawn('raider', [4, 0, -12], { squad: 'camp' })
ai.fight('the-orrery', [0, 0, -40], { start: true })
```

See it on the gallery's `crowd-ai` and `boss-fight` pages. F2 there, or `minds` in a game's console, shows what everyone sees, wants,
and is doing.

## Make an enemy

```ts
export const bandit = defineEnemy({
  id: 'bandit', name: 'Bandit', about: 'Quick cuts, then out of reach. Catch them on the way in.',
  look: 'raider', voice: 'fencer', // ids in @gf/anim and @gf/audio
  hp: 80, poise: 30, radius: 0.35, height: 1.75, moves: 'human',
  style: presets.skirmisher(),
  attacks: [
    { id: 'cut', range: [0, 2], steps: [step.strike({ area: area.cone(2.4, 100), windup: 0.45, answer: 'parry', hit: { damage: 9 } })], rest: 0.6 },
    { id: 'dash', range: [3, 9], cooldown: [4, 7], steps: [step.rush({ windup: 0.7, speed: 13, distance: 10, hit: { damage: 14 } })], rest: 1 },
  ],
})
```

- **`style`** is how it fights: `brute` `skirmisher` `duelist` `archer` `caster` `swarm` `shieldBearer` `ambusher` `packHunter` `flyer`
  `burrower` `summoner` `exploder` `grappler` `guardian` `boss` `leader`. Each takes changes, and `changes` adds, replaces, or drops
  single behaviors. `parts` has them all.
- **`steps`** run in order: `strike` `move` (from its weapon) `cast` `barrage` `shoot` `leap` `rush` `hop` `blink` `summon` `grab` `wait` `face` `pose`
  `say`, or a generator of your own.
- **`area`** is where it lands: `circle` `ring` `cone` `line` `star` `except`. A strike can also `grow`, `spin`, `travel`, and stay `active`.
- **`answer`** is what to do about it: `move` `dodge` `parry` `jump` `interrupt` `cover`. It picks the color and sound of the warning, and those
  mean the same thing in every fight.
- **`rest`** is the player's turn. Every attack should leave one.

Only a few in a crowd attack at once, whoever is off screen waits longer, and archers don't shoot through friends. That needs
no setup. `squad` makes a group share what it knows and spread out around its target.

## Make a boss

`defineBoss` takes everything an enemy does, plus `arena`, `phases`, and optionally `parts` (break a leg, climb the back), `break`, `desperation`,
`enrage`, `intro`, and `defeat`. Health stops at each phase until it has begun, so no blow is big enough to skip one.

```ts
phases: [
  { id: 'dusk', attacks: { sweep: 1, stars: 1 } },
  { id: 'eclipse', when: { hp: 0.6 }, haste: 1.1, attacks: { sweep: 1, stars: 1.5, eclipse: 0.6 }, enter: { seconds: 4, run: darken }, music: 'eclipse' },
]
```

A giant moves with the `giant` profile, which turns slowly enough to get behind, and walks on a small capsule between its legs, `walks`. Nobody can see that one, so nobody bumps into it: give its limbs `solid`
shapes instead. A part passes on `share` of the damage it takes, and anything over 1 is a weak point.

The three samples show three kinds: `pale-fencer` (a duel), `the-orrery` (magic that fills the arena), and `the-warden` (a giant with
parts to break). For events, see `boss:moment`, `boss:part`, `boss:arena`, and `boss:fixture`.

## Tune it with bots

    node packages/ai/tools/lab.ts the-orrery
    node packages/ai/tools/lab.ts bandit:3 --with games/my-game/src/enemies.ts --bots average --log

It reports wins, length, what each attack did, the longest time without control, and the longest without an opening, then says what looks
wrong. For a boss, `reckless` should lose in about a minute, `average` should win some, and `expert` nearly all. Every bot prefers weak
points, walks around what blocks it, and climbs down when its target is below its reach.

| Sample, `--bots average --runs 10 --seed 21` | Wins | Length |
| --- | --- | --- |
| `pale-fencer` | 2 of 10 | 112 s |
| `the-orrery` | 1 of 10 | 149 s |
| `the-warden` | 4 of 10 | 168 s |

`runLab()` in `@gf/ai/lab` does the same in a test. `ai.explain(entity)` says what someone is considering right now, and why.

## Fill a town

```ts
import '@gf/ai/life/samples'
const smith = ai.life.settle('artisan', [3, 0, 8], { name: 'Ada', home: door, task: { doing: 'work', at: forge } })
ai.life.spots.add({ at: bench, yaw: 1.2, act: 'sit', for: ['rest', 'eat', 'socialize'] })
ai.life.assign(smith, { doing: 'sleep', at: bed })
ai.life.release('deer', [40, 0, 10], { count: 6 }) // a herd
ai.life.recruit(ai.spawn('wayfarer', [1, 0, 1]), player) // a companion
```

People walk to what they're doing, find a spot for it, chat, make way, watch magic, run from a fight, and go indoors in a storm.
`definePerson`, `defineAnimal`, and `defineActivity` make more.

## Draw it

```ts
import '@gf/ai/view/samples' // models of the Orrery and the Warden
await game.use(vfxModule(), aiViewModule()) // from '@gf/ai/view'
```

This draws the marks on the ground and what falls on them, arrows and other shots, the edge of a locked arena, raised pillars, and bosses that
have a model. It needs a renderer, `vfxModule`, and for models `procgenModule`. Everyone else is drawn by `@gf/anim` from their `look`.

What an attack looks like comes from the `look` of its strike or shot: `bite`, `claw`, `tusks`, `pounce`, `kick`, `bash`, `stomp`, `gust`, `acid`,
`thorns`, `shockwave`, and more in `packages/ai/src/view/looks.ts`. A strike without one gets a plain blow in the shape of its area. A name nobody
defined gets the same and says so in the console. `defineStrikeLook`, `defineShotLook`, `defineBossBody`, and `defineFixtureLook` add your own.

See any attack by itself, stopped a moment after it lands. `hit=0` keeps the blow from touching anyone, so only the attack is drawn:

```bash
pnpm shot enemies --query "foe=ridge-wolf&act=pounce&after=0.05&hit=0"
```

A body with `solid` parts can come between the player and the camera, which then looks through it. `RigidBody` takes care of that. For a body
of your own, call `seeThrough(material)` from `@gf/render` on its materials.

## Connect it to the rest of a game

`@gf/kit` does most of this. Without it:

| What | How |
| --- | --- |
| Bodies, voices, and loot | `Enemy`, `Person`, and `Animal` hold the definition's id in `kind` and its `voice`. `enemies.get(kind)` finds bosses too |
| Light, weather, and what the player can see | Set `ai.conditions`: `light` `cover` `clarity` `din` `wind` `storm` `seen` `fact` |
| A story's fights | `ai.deploy(request)` with what `story:spawn` carries |
| Schedules and furniture | `ai.life.assign` and `ai.life.spots.add` |
| Difficulty | `ai.difficulty`: `reaction` `aggression` `accuracy` `attackers` `senses` `skill`. All of them multiply, and 1 is normal. For `attackers`, 1 lets two attack up close and one from range |
| Health bars, music, and camera | `fight.bars()` fits `ui.hud.boss`. `boss:moment` says what is happening and for how long |
| Poses and speech | `ai:act` names a clip. `ai:bark` names a line in the definition's `barks` |
| Loud noises, new walls | `ai.noise(...)`, `ai.worldChanged(...)`, `ai.addDoor(...)`, `ai.addHazard(...)` |
