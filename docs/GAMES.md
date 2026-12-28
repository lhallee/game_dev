# Make a game

A game is one folder in `games/` and mostly data. `defineGame` says where and when it happens, who the player is, and what there is to do. `@gf/kit` turns that into a running game with a title screen, saves, menus, a map, and everything in between.

```bash
pnpm new-game sky-courier --title "Sky Courier"
pnpm new-game last-boats --title "The Last Boats" --place "Lofoten, Norway" --year 1890
```

Both copy `games/starter`, a small complete story: a village, a road, a hill, and something waiting on top. The second also finds level ground for the village and a hill to climb near that real place, saves the land with the game, and starts the story there. Play it first, then replace it piece by piece. It stays playable the whole time.

## The files

| File | Holds |
|---|---|
| `GAME.md` | The design bible: what the game promises, and what it never does |
| `src/game.ts` | The definition. Read it top to bottom to know the game |
| `src/world.ts` | Land, date, weather, towns, roads, and where the story happens |
| `src/looks.ts` | Characters and creatures of its own |
| `src/content/` | Places, people, quests, talk, scenes, fights, items, and the campaign that puts them in order |
| `public/land/` | Baked land, if the place is real |
| `test/`, `playtests/` | The story played without a screen, and scripts for the bot |

## The definition

```ts
export default defineGame({
  id: 'last-boats',            // names the save files, so it can't change after release
  title: 'The Last Boats',
  world,                       // from world.ts
  look: { style: 'painterly', theme: folio, colors, opening: { distance: 46, height: 12 } },
  hero: { look: 'traveler', weapons: ['longsword'], spells: ['storm-needle'], ultimate: 'candle-to-sun' },
  content,                     // from content/index.ts
  looks: [edda],
  tuning: { 'movement.hero.run': { speed: 8 } },
})
```

A misspelled or missing name stops the game with a list of everything wrong at once and what you probably meant.

| Field | What it's for | More in |
|---|---|---|
| `world` | Land, date, weather, plants, towns, roads | below, [WORLD](WORLD.md) |
| `look` | Art style, menu theme, color script, the view behind the title | `ui` package |
| `hero` | Body, moves, weapons, spells. `locked` moves wait for the story to unlock them | [MOVEMENT](MOVEMENT.md) |
| `content` | Everything written | [STORY](STORY.md) |
| `looks`, `roles` | Bodies of the game's own, and who in the story wears which | `anim` package |
| `rpg` | Levels, skills, loot, shops, difficulty | [PROGRESSION](PROGRESSION.md) |
| `magic` | Spells of its own, and what's allowed | [MAGIC](MAGIC.md) |
| `tuning` | How it feels. The developer panel can copy a session in this form | below |
| `strings`, `settings`, `tips`, `credits` | Translations, extra options, loading hints, names | `ui` package |
| `without` | Parts the game doesn't need: `magic` `rpg` `ai` `audio` `plants` `destruction` `footprints` | |
| `modules`, `setup`, `begin` | Your own code. See the end of this page | |

## A world for the story

`WorldDef` works the same for real and invented land.

```ts
export const world: WorldDef = {
  land: noiseSource({ preset: 'fjords', seed: 1 }),   // or earthSource({ frame, era, date, packs })
  hour: 7.5,
  facing: 70,                                          // a compass bearing. 90 is east
  weather: 'fair',                                     // 'climate' for what a real place has on that date
  towns: { style: 'cottage', folk: 'plain' },
  roads: [{ id: 'old-road', name: 'The Old Road', through: ['hollowmere', 'old-road', 'bell-hill'] }],
}
```

**Find good spots.** `pnpm world sites --game <slug> --around hollowmere --for bluff,clearing` lists where things could go, best first, with positions to paste and a numbered map. In code, `surveyLand` does the same. Kinds: village, harbor, summit, bluff, lookout, meadow, clearing, waterside, pass.

**Settlements build themselves.** A place of `kind: 'settlement'` becomes a town with streets, yards, and fields for its `people`. A `building` stands where you put it, in the style of its `look`. People wait at its door, go inside to sleep, and come out in the morning.

**Winter** is `season: 'winter'` and `snow: 0.3`, the meters of snow that lie whatever the weather. A real place with `weather: 'climate'` and a date in winter has both already.

**Woods open up** around camps, buildings, and the arenas of fights. Tag a place `'wooded'` to keep its trees, or any other place `'clear'` to lose them.

**Roads** take the easiest walk through the places you name, a main street follows them into town, bridges carry them over streams, and the map shows the part the player has seen.

**The streets fill by themselves** with people who live, work, and shop there, up to a number the machine can draw. `folk` says how they dress. Make your own with `defineFolk` in `@gf/anim`, and give different towns different ones: `folk: { default: 'farmers', harbor: 'sailors' }`. `defineBarks` gives them things to say, by role, weather, and what just happened.

**Fast travel** goes to `safe` places the player has found. `fastTravel: false` turns it off, as a journey might.

## Fights

`defineEncounter` puts enemies at a place, and a boss is an encounter with one of the `bosses`. With `arena: { radius, lock: true }` nobody leaves until it's decided. The arena closes only once the player is inside. `docs/COMBAT.md` has the numbers for every weapon, and `/make-boss` the method.

After a defeat the player wakes at the last checkpoint. `refill: { tonic: 3 }` in `hero` makes sure they can try again without shopping first.

## Look at it, from anywhere

You don't need to play an hour to see the last scene.

| | |
|---|---|
| `pnpm dev <slug>`, then `?from=the-warden` in the address | Begin at any act, chapter, or beat. The story decides everything before it by itself |
| `pnpm shot --game <slug> --from the-warden --at 8` | A picture of it, without a graphics card |
| `pnpm story <slug>` | Mistakes in the writing, then hundreds of playthroughs on paper that find dead ends. `--balance` adds how long fights last |
| `pnpm playtest <slug>` | A bot plays through the real controls and reports what broke. `playtest <slug> story --from the-warden` starts later |
| `kit.ahead(12)` in `--eval` | A spot in front of the player, to put something into a picture |

With `pnpm dev`, the backquote key opens the developer panel: tuning, time, what's in the world, and a console that knows, among others:

| Command | |
|---|---|
| `go <place>`, `where` | Travel, or print where you are, ready to paste |
| `hour 18.5`, `weather storm`, `snow 0.3` | Change the light, the sky, and the ground |
| `story`, `jump <beat>`, `quest <id> [stage]` | See how far the story is, or skip ahead |
| `spawn <enemy> [count]`, `fight <boss>`, `win`, `safe` | Start a fight, end it, or stop losing health |
| `give <item>`, `level <n>`, `learn <spell>` | Skip the work |
| `minds` | What everyone nearby senses, wants, and is doing |

## Test it

A whole game runs in Node without a screen, much faster than real time:

```ts
import { headless } from '@gf/kit'
import game from '../src/game.ts'

const kit = await headless(game, { from: 'the-warden' })
kit.game.advance(10)
expect(kit.game.service('story').encounters.active).toContain('warden-fight')
```

A playtest is the same idea with a bot that uses the player's controls. Put it in `playtests/<name>.ts`:

```ts
export default defineScenario({
  name: 'up-the-hill',
  about: 'Runs from the village to the hill without stopping',
  async run(bot) {
    const { x, z } = bot.game.service('story').places.positionOf('bell-hill')
    if (!(await bot.goTo({ x, z }, { sprint: true, timeout: 240 }))) bot.problem('The hill can’t be reached')
    await bot.shot('top')
  },
})
```

## Your own code

Most of a game needs none. When it does:

- **`setup(kit)`** runs once, before the title. Release animals, put up a landmark, add a system.
- **`begin(kit)`** runs whenever a new game starts.
- **`modules`** are installed after the engine's own, for bigger things with their own state. See `docs/ARCHITECTURE.md`.

`kit` has the running `game`, the `land`, the `player`, `spot('hollowmere')` for the position of a place, `travel(to)`, and `sky.set('storm', 20)`. Keep rules in `fixed` systems, so tests and bots can play them, and drawing in `update`.

```ts
setup(kit) {
  const { x, z } = kit.spot('hollowmere')
  kit.game.service('ai').life.release('sheep', [x + 60, kit.land.heightAt(x + 60, z), z], { count: 9 })
}
```

## Before anyone else plays it

1. `pnpm check`, `pnpm story <slug>`, and `pnpm playtest <slug> --browser` pass.
2. You've looked at the title, the first minute, one conversation, one fight, and the ending.
3. The controls make sense to someone who hasn't read this page.
4. Text fits at the largest size, and nothing important is told by color or sound alone.
5. The credits name everyone, including whoever made the maps and assets.
6. `pnpm build <slug>` works from a folder on a plain web server. `/ship-game` has the whole list.
