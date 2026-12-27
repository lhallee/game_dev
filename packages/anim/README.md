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
| `of(e)` | The `Performer` drawing an entity: `act`, `play`, `express`, `say`, `lookAt`, `attach`, `socket`, `fade`... Undefined without a body |
| `dress(e, look, { scale, death })` | Change or give a body, by id or by definition |
| `wield(e, moveset, ...objects)` | Take a weapon in hand. Without objects, a fighter gets one that fits its moves |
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
`hat`, `bag`, `jewelry`. Creatures have a `plan` (`beast`, `bird`, `serpent`, `crawler`, `fiend`) or start `like` another one.
`manner` is how someone carries themselves: `plain`, `graceful`, `proud`, `heavy`, `eager`, `swift`, `old`, `sneaky`.

## Motion

People have about 220 clips and creatures about 50 motions. `act(name, seconds)` takes gameplay's words as well as clip names and picks
what suits the body: `strike`, `slam`, `howl`, `cower`, `sit`, `hammer`. If the act is a blow, it lands after exactly `seconds`.
Add `~` to a clip name to mirror it.

Attacks need no clips. The swing is made from the volumes that do the hitting, so what you see is what connects. To
draw one by hand instead, define a clip called `<moveset>/<move>`.

```ts
defineClip({
  name: 'shiver',
  length: 1.2,
  loop: true,
  cycle: (t) => ({ hips: [0.004 * Math.sin(t * Math.PI * 24), -0.03, 0], spine: [14, 0, 0], head: [10, 0, 0] }),
})
```

A pose gives places in meters for a person 1.7 m tall, as [right, up, forward], and angles in degrees. `src/clips` has plenty to copy from.

Feel is in the tunables `anim.stretch`, `anim.detail`, and `anim.nerves`.

## Look at it without a GPU

These draw in software within seconds:

| `node packages/anim/tools/...` | |
| --- | --- |
| `preview.ts out.png hunter,elder [heads]` | People, with faces |
| `creatures.ts out.png wolf,stag [heads]` | Creatures |
| `strip.ts out.png walk,run hunter 10 side` | Clips over time |
| `motions.ts out.png wolf walk,bite` | Creature motions over time |
| `swings.ts out.png longsword` | Attacks against the volumes that hit |
| `film.ts out.png raider` | A headless fight |
| `crowd.ts 60` | What a crowd costs the processor |

Judge materials with `pnpm shot rigged-characters --query who=hunter,elder`.

## Not here yet

Motion capture import, glTF and VRM models, ragdolls, and a cheaper body for large crowds: distant people use a simpler
model of the same kind.
