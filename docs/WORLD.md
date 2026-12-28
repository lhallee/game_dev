# The real Earth, in any year

Pick a place and a year, and that piece of the planet becomes the ground at 1:1 scale: surveyed heights, plants and coasts worked back to that year, and the right sun, stars, and climate overhead. The gallery's `historical-eras` page shows two places then and now. For invented land, use `noiseSource` instead.

One command starts a game there, with a village on level ground, a hill to climb, a road between them, and the land saved with the game:

```bash
pnpm new-game last-boats --title "The Last Boats" --place "Lofoten, Norway" --year 1890
```

This is what it writes, and what to use by hand:

```ts
import '@gf/world/eras/geiranger-950'
import { defineGame } from '@gf/kit'
import { earthSource, type GameDate, placeFrame } from '@gf/world'

const frame = placeFrame({ lat: 62.105, lon: 7.094 })
const date: GameDate = { year: 950, month: 6, day: 12, hour: 9, calendar: 'julian' }

export default defineGame({
  id: 'fjord',
  title: 'Fjord',
  world: {
    land: earthSource({ frame, era: 950, date, packs: 'land/geirangerfjord' }),
    start: { lat: 62.1003, lon: 7.2068 },
    date,
    weather: 'climate',
  },
})
```

- **`frame`** is `placeFrame({ lat, lon })` for a region, or `routeFrame([a, b, c])` for a journey, whose axis follows the route. One unit is one meter, +X is east, and -Z is north. Scale is right to 0.1% within 280 km of the region's middle or the journey's line. To go farther, make a new frame and move the player with `reframe`. `frame.toWorld(lat, lon)` and `frame.toGeo(x, z)` convert.
- **`era`** is a year, or an era from `eraFor`. 1250 BC is -1249. Import era packs before this call. Where no pack describes the place, general rules decide.
- **`date`** decides where snow lies. Give `world.date` the same one for the sun, moon, stars, and weather.
- **`world.water`** says what the sea looks like: `{ sea: 'coastal' }` for gray-green bays off low land, `'tropical'`, `'glacial'`, or the default `'sea'`, cold and clear. `inland` does the same for lakes and rivers. No survey knows this, so look at photographs of the place.
- **`packs`** are folders in `public/` made by `pnpm world bake`. Any place works without one, but loads slowly and guesses more.

Without the kit, use `landModule({ source })`, `applySky(environment, frame, date, position)`, and `applyWeather(environment, weather.at(date), frame.northAt(x, z))`.

## Look first, then bake

| Command | What you get |
| --- | --- |
| `pnpm world find Geirangerfjord` | Where it is |
| `pnpm world info Geirangerfjord --year 950` | Climate, daylight, heights, ground cover, settlements, neighbors |
| `pnpm world preview Geirangerfjord --year 950 --beside 2021 --size 20km` | Maps of both years in `.cache/maps`. **Open the picture** |
| `pnpm world sites Geirangerfjord --year 950 --size 12km --for village,bluff` | Where things could go, best first, with positions to paste and a numbered map. `--game my-game --around old-mill` looks at a game's own land, real or invented |
| `pnpm world profile Geirangerfjord --toward southeast --length 12km --year 950` | Heights along a line, to see whether anyone could walk it. Also takes two places |
| `pnpm world bake Geirangerfjord --year 950 --width 10km --heights --game my-game` | The pack your game ships, and the call that uses it |
| `pnpm world verify games/my-game/public/land/geirangerfjord` | Whether a pack is sound. Without a folder, checks the whole pipeline against surveyed places |

![A map of nine kilometers around Geirangerfjord in Norway, with ten numbered bluffs and lookouts](images/sites.webp)

*What `pnpm world sites` draws. Each number is a place to stand, with its position ready to paste.*

A place can also be `"62.105, 7.094"`, `"12 km north of Kyoto"`, or `"between Oslo and Bergen"`. Several places make a journey. `--pack games/my-game/src/era.ts` uses your game's own eras instead of the factory's samples.

`--zoom` sets a pack's detail. 13 has about 12 m per pixel in Europe, and each step down doubles that and quarters the size. The default is 13 for a region and 12 for a journey. Finer detail is added while playing.

## What is measured, and what is invented

| | Comes from | Trust it? |
| --- | --- | --- |
| Heights | Surveys, 1 to 30 m apart | Within a few meters, but sharp summits read low: Everest by 106 m, Mont-Saint-Michel by about 30 |
| Finer detail, depth of water | Invented to suit slope, rock, and shore | No |
| Ground cover today | Satellites, 2021. Only in baked packs | Yes |
| Ground cover in other years | Rules. Towns and fields go back to what the climate grows, less a share of farmland that fits the time | The shares, not the spots |
| Coasts in other years | Today's, without later landfill, polders, reservoirs, and canals. Sea level follows a curve | A guess until a pack draws the old shore |
| Climate | 30 years of measurements, shifted for the era | Mostly within 2 °C and 20% of the rain. Less in high mountains |
| Hourly weather | Invented to add up to that climate | Only on average |
| Sun, moon, stars | Calculated | Yes |
| Settlements, roads, people | Era packs only | As much as each entry says |

## Put things on it

`surveyLand` is what `pnpm world sites` uses, for code that places things by itself. It works on any land:

```ts
const survey = await surveyLand(land, { x: 0, z: 0, reach: 3000 })
const [village] = await survey.find('village', { near: { x: 0, z: 0 } })
const [hill] = await survey.find('summit', { near: village, beyond: 400, within: 1500, walkable: true })
const way = await survey.way(village, hill)   // points, length, climb, the steepest stretch, and how much of it is wet
```

It looks for a village, harbor, summit, bluff, lookout, meadow, clearing, waterside, or pass, and each answer says in a sentence what's there.

`withRoads(land, roads)` lays roads that take the easiest walk through a few points, and `withTowns(withRoads(land, roads), { sites })` builds towns whose main street follows them. A game made with the kit writes `roads` and `towns` in its world instead. Where a road meets a stream of up to about 20 m, a bridge carries it over and the banks rise to meet the deck: `bridges: 'stone'` picks another kind, and `false` leaves a ford. `townsModule` builds them, and `roads.bridges(...)` says where they are. `withClearings(land, sites)` goes underneath both and opens up the woods.

## Write an era

Keep a game's era in the game, such as `games/my-game/src/era.ts`, and import it where you call `earthSource`. Complete examples are in `packages/world/eras/`.

```ts
export const fjord950 = defineEra({
  id: 'my-fjord-950',
  name: 'The fjord in the Viking Age',
  years: [900, 1000],
  year: 950,
  area: [{ at: [62.2, 7], km: 55 }],
  summary: 'A few farms wherever the ground is flat enough, tied together by boats.',
  calendar: { reckoning: 'julian', confidence: 'low' },
  farmland: { share: 0.2, confidence: 'low', note: 'Hay and barley near the farms, and little else.' },
  cultures: [{ id: 'norse', name: 'Norse farmers', languages: ['Old Norse'], clothing: '…', architecture: '…', livelihood: '…', confidence: 'medium', sources: ['saga'] }],
  settlements: [
    { name: 'Farms at the head of the fjord', today: 'Geiranger', at: [62.1003, 7.2068], kind: 'farm', population: 25, culture: 'norse', style: 'longhall', fields: 330, confidence: 'invented' },
  ],
  sources: [{ id: 'saga', title: 'Heimskringla', author: 'Snorri Sturluson', year: 'about 1230' }],
})
```

- **Settlements** need a position, kind, population, and building `style` from `packages/procgen/src/buildings/styles.ts`. Houses, streets, and fields follow from those. `radius`, `fields` (both in meters), and `walls` override the guess.
- **Fields**: `farmland.share` is how much of the farmable ground was kept open. Without it, a table by region and year decides.
- **Forests** come back by themselves. Where you know better, add an edit: `{ change: 'cover', ring, ground: 'meadow', trees: 0.05 }`.
- **Coasts and rivers** are edits too: `water`, `land`, `channel`, `close-channel`, and `smooth`, which removes a crater, quarry, or dam. Once you've drawn the old shore, set `landfill: 'keep'` so the automatic rule leaves it alone.
- **Roads** take a few known points and find the easiest ground between them.
- **Every entry carries a `confidence`**: `high`, `medium`, `low`, or `invented`. The first two need `sources`, or `defineEra` refuses to load. Never show players a guess as history.

`cultures`, `life`, `technology`, and `notes` are for whoever writes, draws, and places things. List what was *not* there yet, too.

## Network, sizes, and credits

Climate, place names, rivers, lakes, stars, and eras ship with the package. Baking downloads the rest and keeps it in `.cache`.

A game with a pack baked with `--heights` needs no network: the area is sharp, and the land around it gets coarser out to the horizon. Without `--heights`, heights stream from a public server and are kept for the next visit. `--near` leaves out the horizon. That suits maps, but a game would stream it.

For scale, 10 km of the fjord at zoom 13 with heights is 1.4 MB, and its horizon adds 9.4 MB. The gallery's map of Fuji, 56 km wide at zoom 11 without a horizon, is 1.8 MB. A journey down 1,500 km of coast, 12 km wide at zoom 12 with heights, is 34 MB and takes about 20 minutes to bake. Files load as they're needed.

Every game must credit its data. `earthSource(...).credits` has the exact lines, and the kit adds them to the credits screen.

| Data | Source | License |
| --- | --- | --- |
| Heights | Terrain Tiles on AWS (USGS, Copernicus, Kartverket, and others) | Free with credit |
| Land cover | ESA WorldCover 2021 | CC BY 4.0 |
| Climate | ERA5, Copernicus Climate Change Service | Free with credit |
| Places, rivers, lakes | Natural Earth | Public domain |
| Stars | Hipparcos, by way of d3-celestial | BSD 3-Clause, text in `packages/world/data/README.md` |

## Checking a new place

1. `info`: do the temperatures and the yearly rain match what you can look up?
2. `preview --beside 2021`: is the coast plausible? Straight shores, square harbors, and ruler-straight canals are modern. Compare with an old map if there is one.
3. Hunt for leftovers: airports, quarries, fish ponds, dams, embankments. Cover them with edits.
4. Check the heights of the landmarks players will recognize.
5. `profile` the route. The table in `docs/MOVEMENT.md` says what is too steep.
6. Every settlement stands on dry land and near water.
7. Bake at least 2 km more on every side than players can reach, and `verify` the pack.
8. Play it once with the network off.
9. The era's `notes` list what you couldn't find out.
