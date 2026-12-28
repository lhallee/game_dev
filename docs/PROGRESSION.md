# Growing stronger

Levels, stats, items, skills, loot, shops, crafting, and difficulty are data, like the rest of the story. Add them to `content`, and saving, menus, shops, tooltips, and combat pick them up.

Two examples to copy from: `games/starter/src/content/{items,growth}.ts` is small, and `packages/rpg/src/samples/village/` uses almost everything.

```bash
pnpm story my-game --balance     # how long fights last at each level, and what they cost
```

Nothing here is required. A game without levels leaves out `defineLevels`, enemy `xp`, and skill trees, and it can still have items.

## Stats and what changes them

```ts
export const stats = defineStats({
  ...coreStats,
  insight: { name: 'Insight', about: 'Reading people and places.', base: 2, perLevel: 0.5, group: 'attributes' },
})
```

`coreStats` are the ones that combat, magic, and movement understand: health, mana, their recovery, attack, spell power, critical chance and damage, attack speed, cooldowns, life steal, defense, poise, fortitude, speed, luck, experience and coin found, and carrying capacity. A stat of your own can grow `perLevel`, add up `from` others (`{ strength: 2 }`), be limited by `min`, `max`, and `soft: { above: 100, worth: 0.5 }`, and be shown `as` a number, percent, or seconds.

Everything that makes someone stronger speaks the same language, in a list called `gives`:

| Grant | |
|---|---|
| `stats.add('attack', 6)` | Points, before percentages |
| `stats.percent('maxHp', 10)` | Percentage points. They add up with each other first |
| `stats.times('attack', 1.5)` | Multiplies. Rare, because two of them get out of hand |
| `{ unlock: 'spell', id: 'fallen-ember' }` | A new spell, `move`, or `recipe`. The strongest kind of reward |
| `{ upgrade: 'spell', id: 'stillwater', with: 'vast' }` | Improves a spell they know. `split`, `vast`, `fierce`, `echo`, `lingering`, `swift`, `frugal`, and `patient` work on every spell |

The character screen explains every number by listing where it comes from, so give sources good names.

## Moves as rewards

The hero has every move from the start unless the game locks some: `hero: { locked: ['glide', 'wall-run'] }` in `game.ts`. Unlock one anywhere with `{ unlock: 'move', id: 'glide' }`. The names are `air-jump`, `wall-jump`, `wall-run`, `climb`, `mantle`, `slide`, `dash`, `grapple`, `glide`, `swim`, and `fly`. Walking, running, and jumping can't be locked.

## Levels, skill trees, and masteries

```ts
export const levels = defineLevels({ id: 'levels', max: 20, curve: 'gentle' })   // flat, gentle, steady, steep

export const wayfarer = defineSkillTree({
  id: 'wayfarer',
  name: 'Wayfarer',
  nodes: {
    stride: { name: 'Long stride', about: 'Move {moveSpeed} faster.', at: [0, 0], ranks: 3, gives: [stats.percent('moveSpeed', 3)] },
    thunder: { name: 'Borrowed Thunder', at: [-1, 1], after: 'stride', not: 'gale', gives: [{ unlock: 'spell', id: 'borrowed-thunder' }] },
    gale: { name: 'Wandering Gale', at: [1, 1], after: 'stride', not: 'thunder', gives: [{ unlock: 'spell', id: 'wandering-gale' }] },
  },
})
```

`at` is the node's place on the screen, `after` what it needs, and `not` what it closes. `level`, `cost`, and `if` add conditions. `major: true` draws it large.

`defineMastery` grows with use instead: `trains: ['fire']` or `['staff']`, `gives` for each rank, and extra gifts `at` certain ranks. Use it beside levels or instead of them. `defineBoon` is a one-time blessing, offered in threes in a run or given by a quest with `giveBoon`.

## Items

```ts
export const roadSword = defineItem({
  id: 'road-sword',
  name: 'Road sword',
  about: 'Plain, straight, and older than you.',
  kind: 'weapon',
  slot: 'main',
  moveset: 'longsword',             // how it's fought with
  value: 40,
  gives: [stats.add('attack', 6)],
})
export const tonic = defineItem({ id: 'tonic', name: 'Tonic', kind: 'consumable', value: 14, stack: 5, use: heal(60) })
```

| Field | |
|---|---|
| `kind` | `weapon`, `armor`, `trinket`, `consumable`, `material`, `gem`, `key`, `ammo`, `tool`, `book`, or your own |
| `slot` | `main`, `off`, `head`, `body`, `hands`, `legs`, `feet`, `neck`, `ring`, or your own. `alsoFills: ['off']` for two hands |
| `rarity` | `common` to `legendary`. It sets the color, the price, and how many extra affixes a find has |
| `use`, `cooldown` | What using it does: any effects from the story |
| `level`, `needs` | Who can wear it |
| `affixes: [0, 2]` | Random extras from `defineAffix`, such as "Keen" or "of the heron" |
| `set` | `defineItemSet` gives bonuses for two, three, or more pieces |
| `sockets`, `upgrades`, `durability`, `salvage` | Work for a smith |
| `perRun` | Gone when a roguelike run ends |

Give the player things with `giveItem(roadSword)`. In code, `game.service('rpg').hero` has `give`, `count`, `inventory`, `equipment`, `wallet`, `level`, and `sheet.get('attack')`.

`hero: { refill: { tonic: 3 } }` in `game.ts` fills these up again after a rest or a defeat, so nobody has to go shopping to retry a boss.

## Loot, shops, and making things

```ts
export const wolfLoot = defineLoot({
  id: 'wolf-loot',
  table: [{ item: pelt, weight: 3 }, { item: fang, weight: 0.2, pity: 20 }, { nothing: true, weight: 2 }],
})
export const forgeShop = defineShop({
  id: 'forge-shop', name: 'Bram’s forge', keeper: bram, at: forge,
  stock: [{ item: tonic, count: 6, restock: 24 }, { item: coat, count: 1 }],
  buys: ['material', 'weapon'],
})
export const coatRecipe = defineRecipe({ id: 'coat', makes: coat, from: { [pelt.id]: 3 }, station: 'forge', known: true })
export const mintPatch = defineGather({ id: 'mint-patch', item: mint, count: [1, 3], regrow: 30 })
```

- `always` drops every time, and one entry of `table` is picked for each roll. `pity` guarantees it after that many tries.
- A shop is open while its keeper works there, and their opinion of the player changes the prices: a fifth off for a friend, a third more for someone they dislike. Open it from a conversation with `openShop(forgeShop)`.
- Things sold by mistake can be bought back for the same money.
- `gatherFrom(mintPatch, 'north-bank')` picks from a spot. The second name tells spots of one kind apart.

## What enemies are worth

How an enemy fights is written with `defineEnemy` in `@gf/ai`. What it's worth goes here:

```ts
export const wolf = foeFor(ridgeWolf, { level: 1, damage: 9, every: 2, xp: 24, loot: wolfLoot })
```

`damage` and `every` describe a typical blow and the seconds between two; the balance tables use them. For each level above its own, an enemy gains 16% health, 9% damage, and 15% experience. A hero more than two levels ahead learns 15% less for each further level.

## Statuses and reactions

Burning, frozen, shocked, soaked, poisoned, and the rest build up from spells and weapons and take hold at 100. Two that meet can react, such as lightning on someone soaked. Change one by defining it again under the same id, or add your own with `defineStatus` and `defineReaction`. Give one directly with `applyStatus('refreshed')`.

## Difficulty

Presets are `story`, `easy`, `normal`, `hard`, and `brutal`, and each is a set of dials: damage taken and dealt, number of enemies, aggression, parry window, luck, experience, and world events. Players can turn single dials in the settings. `rpg: { adaptive: true }` eases off quietly after several defeats in a row and returns to normal with success. It never makes the game harder than chosen.

## Checking the balance

```ts
import { economyFlow, formatTable, lootDistribution, timeToKill, xpPacing } from '@gf/rpg'

console.log(formatTable(timeToKill(content, { levels: [1, 5, 10], gear: (level) => (level < 5 ? [roadSword] : [quietBlade]) })))
console.log(formatTable(xpPacing(content, { foesPerHour: { 'ridge-wolf': 20 }, questsPerHour: 300 })))
console.log(formatTable(lootDistribution(content, wolfLoot, { luck: 0.2 })))
console.log(formatTable(economyFlow(content, { foesPerHour: { 'ridge-wolf': 20 }, questsPerHour: 40, usesPerHour: { tonic: 2 } })))
```

`pnpm story my-game --balance` prints the first of these for the levels 1, 3, 5, and 10. Its hero has bare stats, hits every 0.6 seconds for 60% of the time, lets 35% of the blows land, casts nothing, and drinks nothing. Read it for comparisons, not as the real length of a fight. A boss that costs that hero 200% to 400% of their health is normal for a first try, because a real one also dodges, heals, and casts. For true lengths, let bots fight it:

```bash
node packages/ai/tools/lab.ts bell-warden --with games/my-game/src/content/fights.ts --bots average --runs 8
```

Good places to end up:

| | |
|---|---|
| Ordinary enemy | 4 to 10 seconds alone, up to 20 in a group of three |
| Elite | 15 to 40 seconds |
| Boss | 2 to 4 minutes for someone who wins on the third try |
| One level | 10 to 25 minutes, and the first one within 10 |
| New ability | Every 30 to 60 minutes |
| Money | The next thing worth wanting is always 20 to 40 minutes away |
