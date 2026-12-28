# Plants, grass, and wind

`@gf/procgen` grows the shapes, `@gf/world` decides what stands where, and `@gf/render` draws it all by the hundred thousand. The kit sets this up from `world.plants`. By hand it is one module:

```ts
await game.use(landModule({ source, palette: 'autumn' }), plantsModule({ biome: 'temperate deciduous', season: 'autumn', seed: 1 }))
await game.service('land').settled()
await game.service('plants').settled()
```

The same place always grows the same trees. `settled()` waits only for what the camera sees, and `plants.progress` runs from 0 to 1 for a loading bar. Without a renderer the trees still stand, block, and can be cut, so rules about them can be tested in Node.

Gallery pages: `vegetation`, `forest`, `grass-and-wind`, `procedural-instancing`, `gpu-instancing`.

## Decide what grows

`biome` is a name, a biome of your own, or a function of place such as the one `biomeMap` makes for real climates. Where two meet, they mingle.

> temperate deciduous, mixed, boreal, alpine, coastal dune, salt marsh, wetland, prairie, savanna, desert, tropical, mediterranean, farmland

A biome is a table of species and where each likes to be:

```ts
defineBiome({
  name: 'old orchard',
  layers: [
    { name: 'trees', spacing: 7, density: 0.9, light: 'any', rows: true, plants: [{ species: 'cherry', share: 1, slope: 0.3 }] },
    { name: 'flowers', spacing: 1.4, density: 0.4, light: 'open', plants: [{ species: 'daisy', share: 2, patchy: 0.7, patch: 9 }] },
  ],
  grass: { amount: 1, tall: 0.6, dry: 0, flowers: 0.6 },
})
```

List big layers first, because smaller ones keep off their trunks. Every species and shape (`shapes`) is one more model to grow and hold in memory.

## Keep ground clear

| What | How |
| --- | --- |
| Villages, roads, rivers, and walls among the land source's features | Nothing. They are kept clear already |
| Ground changed with `land.flatten` or `land.road` | Nothing |
| A clearing in a wood | Wrap the land: `withClearings(land, [{ x, z, radius }])`. Grass grows there in place of the forest floor |
| Houses, camps, arenas, anything that comes and goes | `plants.keepOut(minX, minZ, maxX, maxZ, taken?)`. Trees and grass there go. It returns a function that gives the ground back |
| One rule for the whole world | `plantsModule({ keepOut: (x, z, radius) => ... })` |

```ts
const giveBack = plants.keepOut(-20, -20, 20, 20, (x, z, radius) => Math.hypot(x, z) < 18 + radius)
```

`taken` answers "is anything within `radius` of here?" Trees ask with the room they need, and grass with 0. A settlement feature with `data.planned` is not cleared as a whole, so plants grow between its houses. List its streets and buildings as features of their own.

## Cut, burn, and blast

```ts
const [tree] = plants.near(x, z, 3) // Trees and other solid plants, nearest first
if (tree) plants.fell(tree, { x: 1, z: 0 }) // Falls that way and leaves a stump
plants.burn(x, z, 12, 1)
plants.regrow(x, z, 30)
```

A `world:impact` event does this by itself: it flattens grass, knocks down the trees its power can topple, and sends a ring through the wind. What was cut is saved with the game.

Trunks are solid near every player. `plants.track(target)` keeps them solid around something else too, such as a boss.

## Add a species

Copy a similar one and change what differs. It then works in biomes and by hand:

```ts
defineSpecies({
  ...speciesOf('oak'),
  name: 'ember oak',
  seasons: { summer: { shade: '#5a1420', base: '#a02c28', light: '#ff8a50', glow: 0.9 } },
})

const flora = new Flora(render)
render.add(flora.make('ember oak', { seed: 3, age: 0.6 }).mesh()) // One tree
const id = scatter.model(flora.make('ember oak', { seed: 3 }).model()) // Thousands
```

`make` also takes `season`, `snow`, and `ivy`. `defineFoliage(name, painter)` adds a leaf painting.

Look at species side by side, at their true sizes, before putting them in a biome. A picture takes a few seconds:

```bash
pnpm shot model-sheet --query "of=plants&only=oak,birch&season=autumn&ground=grass"
pnpm shot model-sheet --query "of=plants&only=ember oak&with=games/<slug>/src/plants.ts"
```

| Group | Species |
| --- | --- |
| Broadleaf | oak, maple, beech, chestnut, elm, linden, birch, aspen, willow, cherry |
| Conifer | white pine, spruce, fir, hemlock, cedar |
| Warm and wet | palm, kapok, fig, banana, tree fern, bamboo, cypress |
| Warm and dry | acacia, baobab, olive, stone pine, column cypress, saguaro, prickly pear, barrel cactus |
| Dead wood | dead tree, burnt tree, fallen log, birch log, driftwood, stump |
| Shrubs and ferns | bush, holly, rhododendron, juniper, sagebrush, heather, blueberry, fern |
| Flowers | daisy, poppy, bluebell, lupine, queen anne lace, aster, clover, goldenrod, tulip, buttercup |
| Low plants | tall grass, salt grass, dune grass, reeds, cattail, broad leaves, ivy, leaf litter, red mushroom, brown mushroom |
| Crops | wheat, green wheat, maize, cabbage |

## Grass without land

`plantsModule` covers the land. Anywhere else, answer two questions about the ground, and give the floor the same colors so that distant grass melts into it:

```ts
const map = new GrassMap(render, {
  height: (x, z) => 0,
  look(x, z, out) {
    out.color.set('#6f9a35')
    out.amount = 1
    out.flowers = 0.3
  },
})
new Grass(render, map)
floorMaterial.colorNode = grassFloor(render, map.sample(positionWorld.xz))
map.settle(0, 0)
```

Grass reads `render.ground`, so whatever presses, burns, freezes, or wets the ground shows in it. Pressed grass stands up again in about half a minute.

## Light through leaves

Leaves and blades lit from behind glow in their own color, warmed a little. A species' `glow` sets how much light comes through, 0 to 1. Growing a plant also works out how much light reaches each leaf past the others, so a crown against a low sun is bright at its rim and dark in its middle, at any distance.

For a leafy material of your own, pass the same light to `SurfaceMaterial`:

```ts
const glow = lightThroughLeaves(color, normalWorld.dot(environment.u.keyDir), float(0.6), 0.4) // 0.6 of the sunlight arrives
const material = new SurfaceMaterial({ roughness: 0.8, traits: { wrap: 0.4, translucency: glow } })
```

The trait `skylight` is a color too: the share of the sky's light that comes down through a leaf, an awning, or a tent to whoever looks up at it.

## Draw many of anything

`Scatter` is not only for plants:

```ts
const scatter = new Scatter(render)
const rock = scatter.model({ name: 'rock', lods: [{ parts: [{ geometry, material }], until: 300 }], center: [0, 0.5, 0], radius: 1 })
const list = new InstanceList()
list.push(rock, { x: 3, y: 0, z: 8, yaw: 1.2, scale: 0.9 })
const chunk = scatter.addChunk({ x: 512, y: 0, z: -2048 }, list)
scatter.removeChunk(chunk)
```

Positions in a list are offsets from the chunk's anchor. The GPU drops what is out of sight and picks each level of detail. A material costs far more than a model: parts that share one are drawn as one mesh, so reuse materials and put what differs in vertex attributes.

## Wind

`environment.wind` sets the direction, speed, and gusts. `windAt(environment, position)` in a shader and `windAtCpu(environment, x, z, out)` in code give the same wind, so a gust crosses grass, trees, cloth, and smoke together.

## Limits

- Grass needs compute shaders. Trees fall back to culling on the CPU.
- A `PlantField` keeps the season it was made with.
- Past about a kilometer the terrain paints a canopy in place of single trees.
- Mirrors leave out grass, and reflect only plants that the main view draws too.

## Winter

`season: 'winter'` takes the leaves off and dulls what stays green. Snow is weather. A game made with the kit gets it from `weather: 'snow'` or its climate. By hand, call `render.environment.setWeather({ snow })`:

| `snow` | What it looks like |
| --- | --- |
| 0.2 | Patches on level ground, a dusting on needles |
| 0.6 | White ground and dark trees. This is how snow that has lain for a while looks |
| 1 | It just snowed. Every twig is white, and woods melt into the ground from afar |

## Light in a forest

Crowns let the sun through in gaps that line up along its rays, so flecks of light move over the ground and shafts hang in haze. Leaves seen from below show the sky's light coming through them.

Shadow maps keep the rest of the sun out. `render.canopy` keeps the sky out: a map of the crowns within 500 m tells every `SurfaceMaterial` how much sky is left overhead and what color the leaves give the rest. Woods are dim and green, bare winter woods lighter, and a clearing opens up as its trees fall. The camera adjusts on the way in and out, as eyes do. Trees planted by `plantsModule` are on that map by themselves.

Plants of your own, or a roof of cloth or rock, join it as a source:

```ts
render.canopy.sources.add((minX, minZ, maxX, maxZ, add) => {
  // Everything whose middle is in this box: x, z, radius, lower and upper end, how much it hides (0..1), and how green.
  add(40, -12, 9, 6, 14, 1, 0)
})
render.canopy.refresh(30, -22, 50, -2) // Whenever something there comes or goes
```

`render.canopy.under(x, y, z)` answers how much of the sky is hidden from a point, 0 to 1. Use it for mushrooms, rain that doesn't fall, or a hiding place.
