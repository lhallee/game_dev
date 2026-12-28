# Characters and animation

People and creatures made from data, and motion that agrees with what gameplay is doing. There are no model or
animation files.

```ts
await game.use(/* physics, movement, combat... */ animModule())
const hero = game.world.spawn(at(0, 0, 0), Motor(), Look({ id: 'traveler' }))
game.service('anim').of(hero)?.act('wave')
```

That is all it takes. The body walks with its `Motor`, swings with `combat:attack`, answers hits, poses for spells,
acts out `ai:act`, and shows moods by itself. Without a renderer it still loads and remembers, and draws nothing.

| `game.service('anim')` | |
| --- | --- |
| `of(e)` | The `Performer` drawing an entity: `act`, `play`, `express`, `say`, `lookAt`, `reach`, `attach`, `socket`, `fade`... Undefined without a body |
| `dress(e, look, { scale, death })` | Change or give a body, by id or by definition |
| `wield(e, moveset, ...objects)` | Give someone a weapon. Without objects, a fighter gets one that fits its moves |
| `weapon({ type, style, seed })` | The object for a weapon, with its scabbard. For `wield` |
| `bear(e, 'auto' \| 'ready' \| 'rest')` | Weapon in hand or put away, whatever is going on around them. See below |
| `express(e, mood, seconds)`, `say(e, text)` | Faces. A mood nobody has drawn looks neutral |
| `prepare(ids)`, `has(id)` | Build bodies behind a loading screen, and ask whether a look exists |

`Look` holds `id`, `scale`, `squash` (0 is realistic, 1 is an anime hero, 2 is rubber), and `hidden`.
`anim:moment { entity, name, at }` tells when a clip's foot, blow, or clap lands, in step with the picture.

## Looks

| | Ids |
| --- | --- |
| People | traveler, swordsman, scholar, smith, child, elder, hunter, captain, dancer, guard, raider, raider-archer, bulwark, hedge-mage, fencer |
| Animals | wolf, hound, bear, boar, rat, deer, stag, horse, hare, sheep, crow, bat |
| Monsters | worm, serpent, beetle, hive-mother, stalker, clutcher, stone-sentinel |
| Drawn by `@gf/ai/view` | warden, orrery |

```ts
defineCharacter({
  id: 'miller',
  body: { age: 52, figure: 0.2, weight: 0.5 },
  skin: 'warm',
  hair: { color: '#8a7a6a', back: 'short', bangs: 'swept', beard: 'short' },
  outfit: [
    { wear: 'trousers', color: '#4b4338' },
    { wear: 'top', color: '#d8cdb8', length: 'hip' },
    { wear: 'skirt', apron: true, color: '#efe7d6', length: 'knee' },
    { wear: 'boots', color: '#3b2b22' },
  ],
  manner: 'old',
})
defineCreature({ id: 'ice-wolf', like: 'wolf', size: 1.3, coat: { color: '#dfe8f0', back: '#8fa6bd' }, core: { color: '#7fd8ff' } })
```

Clothes go on from the inside out: `top`, `trousers`, `skirt`, `boots`, `gloves`, `belt`, `cloak`, `scarf`, `armor`,
`hat`, `bag`, `jewelry`. Cloth hangs over what was put on before it: a scarf listed after a cloak trails down its back, and
one listed before it is tucked in. Long hair falls over cloaks, collars, and hoods by itself. Creatures have a `plan`
(`beast`, `bird`, `serpent`, `crawler`, `fiend`) or start `like` another one.
`manner` is how someone carries themselves: `plain`, `graceful`, `proud`, `heavy`, `eager`, `swift`, `old`, `sneaky`.

## Motion

People have about 220 clips and creatures about 50 motions. `act(name, seconds)` takes gameplay's words as well as clip names and picks
what suits the body: `strike`, `slam`, `howl`, `cower`, `sit`, `hammer`. If the act is a blow, it lands after exactly `seconds`.
Add `~` to a clip name to mirror it.

Attacks need no clips. The swing is made from the volumes that do the hitting, so what you see is what connects. To
draw one by hand instead, define a clip called `<moveset>/<move>`.

```ts
defineClip({
  name: 'pound',
  length: 1.3,
  markers: { hit: 0.42 },
  keys: [
    [0, STAND],
    [0.26, { hips: [0, 0.01, -0.03], spine: [-12, -16, 0], armR: { reach: [0.3, 1.74, 0.04], hand: 'fist' } }, 'quadIn'],
    [0.42, { hips: [0, -0.08, 0.05], spine: [28, 10, 0], armR: { reach: [0.12, 0.96, 0.5], hand: 'fist' } }, 'expoOut'],
    [0.75, {}],
    [1.3, STAND],
  ],
})
```

A key is a time, what has changed since the key before, and how to leave it. A pose gives places in meters for a person
1.7 m tall, as [right, up, forward], and angles in degrees. The hips lead and the hands follow by themselves, and feet
stay where they are. End with `STAND`, or the last pose stays. The marker `hit` (or `release`, for something let go) is
the moment that `act('pound', 0.6)` puts at exactly 0.6 seconds. A clip without one takes 0.6 seconds in all.

For something that repeats, give the pose at each point of a cycle, from 0 to 1:

```ts
defineClip({
  name: 'shiver',
  length: 1.2,
  loop: true,
  cycle: (t) => ({ hips: [0.004 * Math.sin(t * Math.PI * 24), -0.03, 0], spine: [14, 0, 0], head: [10, 0, 0] }),
})
```

`src/clips` has plenty to copy from. A clip exists once its file has been imported.

What happens on top of the clips can be watched and switched off, body by body:

| `Performer` | |
| --- | --- |
| `planted`, `footing` | Feet find steps, slopes, and rubble, and stay put. Where each one rests and how the ground slopes there |
| `reach(side, { at, turn, weight })` | Keep a hand on something in the world, moving or not. Null lets go |
| `squash` | How far jumps, landings, dashes, and blows bend the body: 0 not at all, 1 as drawn, 2 like rubber |
| `swinging`, `strands(draw)` | Hair, cloth, ears, and tails. Gives the lines of points they are made of |

## Weapons and tools

A weapon is put away until something that wants to hurt its owner notices them, and again a few seconds after the last
enemy has lost interest (`anim.nerves.danger` in meters and `anim.nerves.calm` in seconds). Blades go into a scabbard at
the hip, heavy weapons and bows on the back, and hammers and axes on the back with the head up. A staff or spear stays
in the hand as a walking stick. Climbing, swimming, and gliding put anything on the back. Whoever attacks, guards, or
casts has it in hand at once.

`bear(e, 'rest')` keeps it away through a conversation or a scene, `'ready'` keeps it out, and `'auto'` goes back to the
above. The kit does that for everybody who talks. In a scene, the acts `draw` and `sheathe` do what they say. Where a
new kind of weapon goes is the `carry` of its `Hold` in `src/clip/swing.ts`.

People at work hold what they need. `tools` maps a clip to a thing, so whoever sweeps has a broom and whoever digs has a
spade, as long as they do it. A game adds its own, for its own clips too:

```ts
tools.set('spear-fish', { thing: 'spear/leaf', length: 2.2 })
tools.set('water-flowers', { thing: 'bucket', in: 'hangR', grip: [0, 0.3, 0] })
```

`pin(from, direction)` of a `Performer` finds where something flying that way enters the body as it is drawn, and
follows that spot from then on. The kit keeps arrows in people with it. It works for harpoons, thorns, and claws, too.

Feel is in the tunables `anim.stretch`, `anim.detail`, and `anim.nerves`.

Bodies that come nearer to the camera than `anim.clearLens(meters)` dissolve, so nobody ever stands in front of the picture.
The kit does this while playing (`kit.stage.lens`) and turns it off for conversations and scenes.

## Motion capture

A game can use recordings of real people as clips. Copy the BVH file into the game, along with whose it is and what
allows you to use it:

```bash
pnpm assets add ~/Downloads/stroll.bvh --game my-game --license CC-BY-4.0 --author "Name" --source https://...
```

Then load it once, before the title screen:

```ts
import { loadBvh } from '@gf/anim'

export default defineGame({
  async setup({ game }) {
    // Tests run without a picture, and without a server to load from.
    if (!game.maybe('render')) return
    const text = await (await fetch('assets/stroll/stroll.bvh')).text()
    loadBvh(text, { name: 'stroll', from: 1.2, to: 4.8, loop: true })
  },
})
```

From then on it is a clip like any other, for everybody with a human body: `game.service('anim').of(e)?.act('stroll')`.

| Option | |
| --- | --- |
| `from`, `to` | The part to keep, in seconds |
| `loop` | Repeats without a seam. Finds the best place for it between `from` and `to` |
| `feet` | Standing feet stay still and level. Default true |
| `smooth` | How much tremble to take out, 0 to 1. Quick moves stay quick. Default 0.3 |
| `travel` | False keeps the motion on the spot. Otherwise whoever acts it out is taken along, as far as walls allow |
| `face` | Expression to wear |
| `bones`, `up` | For files that are read wrong: `{ leftHand: 'Bone_12' }`, and the axis that points up |

What it puts right:

- Any names for the bones, any unit, and any axis up. Where names don't help, the shape of the skeleton does.
- Other proportions. A child takes shorter steps than the person in the recording, and its feet don't slide.
- Feet that slide, float, or tilt while they stand, the tracker's tremble, and a first frame in a T-pose.
- The seam of a loop, and which way it faces: every clip starts at the origin and goes toward -Z.

What it can't do:

- Hands that touch something, another person, or the body itself. Other arms end up somewhere else, so give them a goal
  with `reach` and `look`.
- Stairs and slopes. The ground of a recording is level, so whoever climbs stairs in it walks up into the air.
- Faces. Choose one with `face`. Fingers that nobody recorded are relaxed.
- A forearm that is twisted by more than 85 degrees.
- Animals, and other formats. Blender turns FBX files into BVH.

Look at a new recording on the gallery's page `motion-capture`, which takes files that you drop on it. `new
Recording(text)` cuts several clips from one file and gives its bare skeleton for drawing. `writeBvh(clip)` goes the
other way, for changing one of our clips in Blender.

A webcam works too. Bring a pose model that gives 33 landmarks in MediaPipe's order, in meters from the hips
(MediaPipe calls them world landmarks). Nothing is loaded for you:

```ts
const recorder = new Recorder({ mirror: true })
const body = game.service('anim').of(hero)
body?.play(recorder.live, { loop: true }) // follows you while you move

// For every picture that your pose model has looked at:
recorder.add(result.worldLandmarks[0], video.currentTime)

const clip = recorder.clip({ name: 'my-dance', loop: true }) // and now anyone can do it
```

Only load recordings that you have the right to use, and keep them in the game that uses them.

## Look at it without a GPU

These draw in software within seconds:

| `node packages/anim/tools/...` | |
| --- | --- |
| `preview.ts out.png hunter,elder [heads]` | People, with faces |
| `creatures.ts out.png wolf,stag [heads]` | Creatures |
| `strip.ts out.png walk,run hunter 10 side` | Clips over time |
| `motions.ts out.png wolf walk,bite` | Creature motions over time |
| `swings.ts out.png longsword` | Attacks against the volumes that hit |
| `arms.ts out.png hunter bow,dagger` | Weapons put away and in hand, from three sides. Add `draw` to see them taken out |
| `arms.ts out.png elder sweep,dig work` | People at work with their tools |
| `film.ts out.png raider` | A headless fight |
| `crowd.ts 60` | What a crowd costs the processor |

Looks and motion that a game defines work as well, under their own names. Load the file that defines them first:

```bash
node --import ./games/my-game/src/looks.ts packages/anim/tools/preview.ts out.png miller
```

Judge materials in a real picture. The gallery loads a game's file with `with`:

```bash
pnpm shot rigged-characters --query "who=miller&with=games/my-game/src/looks.ts"
pnpm shot rigged-characters --query "who=miller,ice-wolf&whole&turn=150&with=games/my-game/src/looks.ts"
```

People alone are shown from close up, and `whole` shows them from head to toe. `turn` shows another side, in degrees,
`face=happy,angry` gives them expressions, and `motion-capture?who=miller` puts a recording on them.

## Not here yet

glTF and VRM models, ragdolls, and a cheaper body for large crowds: distant people use a simpler model of the same kind.
