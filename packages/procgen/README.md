# Generated textures and models

Surfaces, props, weapons, buildings, rocks, and fine surface detail, each made from a name and a seed. The same call
gives the same result every time, so nothing needs to be saved. The library favors no setting: use what fits your game
and define the rest.

```ts
await game.use(procgenModule()) // after renderModule
const surfaces = game.service('surfaces')
render.add(surfaces.mesh(props.make('barrel', { seed: 3, wear: 0.6 })))
```

Sizes are in meters. Models stand on their origin and face -Z. `wear` runs from 0, new, to 1, falling apart.

Browse everything on the gallery pages `surface-library`, `model-sheet`, `props`, `weapons`, `modular-facades`, and
`greebling`.

## Models

| | Choose from | Extras on the result |
| --- | --- | --- |
| `props.make(name, { seed, wear, variant, color, scale, length })` | `props.names(tag?)`, `props.tags`, `props.describe(name)` | |
| `weapons.make({ type, style, seed, length, ornament, metal, trim, magic })` | `weapons.types`, `weapons.styles(type)`, or names such as `katana` | `base`, `tip`, `grip2`, `hands` |
| `buildings.make({ style, seed, width, depth, floors, doors, lamps, with })` | `buildings.styles`, `buildings.tagged(tag)` | `doors`, `windows`, `chimneys`, `enterable`, overall size |
| `rocks.make({ kind, seed })` | `rocks.kinds` | |

A weapon's main hand is at the origin. Its blade runs up +Y and its edge faces -Z. `base` and `tip` are the ends of the
part that hurts, for trails and hit tests. `weapons.sheath(...)` with the same options gives the scabbard, placed as if
the weapon were in it, or null for what nobody puts in one. `with` changes parts of a building style for one building only.

Every model also has:

| | |
| --- | --- |
| `geometry`, `surfaces` | One mesh. `surfaces.mesh(model)` draws it in one call, however many surfaces it uses |
| `lods` | Two simpler versions, which `surfaces.mesh` switches to with distance |
| `colliders` | Shapes for physics |
| `plan` | The pieces it breaks into and what holds them together. Null if it can't break |
| `anchors` | Marked points: `light`, `flame`, `smoke`, `door`, `sit`, `sleep`, `interact`, `text`... |

```ts
// Solid, heavy, and breakable. Both need the physics and destruction modules.
liveProp(game, props.make('crate'), { at: [2, 0, -4] }) // from @gf/vfx
const house = buildings.make({ style: 'cottage', seed: 7 })
game.world.spawn(at(0, 0, -20), View({ object: surfaces.mesh(house) }), Breakable({ plan: house.plan }))

for (const a of house.anchors) if (a.kind === 'light') addLamp(a.at, a.color, a.power) // in the house's own space
```

Windows and lanterns light up by themselves at sunset, and look equally bright on screen at any hour. `lightUniforms`
sets how bright. To light their surroundings too, give a three.js light an `intensity` of
`a.power * Math.PI / render.environment.exposure`. Hang it a little below a paper lantern, not inside, or it burns out
the panes.

`surfaces.copies([{ model, matrices }])` draws many copies with instancing.

## Surfaces

```ts
surfaces.apply(new SurfaceMaterial(), 'cobble', { mapping: 'world', breakup: 'full' }) // ground without visible tiling
surfaces.material('brick') // shared: the same name and options give the same material
surfaces.get('bark-oak') // the textures themselves: albedo, normal, orm
surfaces.stack(['grass', 'dirt', 'rock']) // texture arrays, for terrain
await surfaces.load(['cobble', 'brick']) // compile behind a loading screen
```

| Option | |
| --- | --- |
| `mapping` | `uv` follows the mesh, `world` lies on the ground, and `triplanar` suits shapes without good coordinates |
| `scale`, `tint`, `normalStrength` | Larger `scale` stretches the pattern |
| `breakup` | Hides tiling. `macro` drifts the color, and `full` also reshuffles the pattern |
| `parallax`, `displacement` | Depth seen at an angle, and depth that moves real vertices |
| `snow`, `wet`, `wear` | Snow on upward faces, rain, and rubbed edges |

## Make your own

A surface can change another one or paint its own. Frequencies are whole numbers so that it repeats.

```ts
defineSurface({ name: 'mossy-wall', from: 'cut-stone', moss: 0.5 })
defineSurface({
  name: 'red-clay',
  size: 4, // meters per repeat, a power of two
  relief: 0.02, // meters from the lowest to the highest point
  recipe: (k) => {
    const lumps = k.noise(6, { octaves: 5 })
    return { height: lumps, color: k.ramp(lumps, ['#6e3222', '#a4553a', '#c98260']), roughness: lumps.mul(0.2).add(0.7) }
  },
})
```

The kit also has `cells`, `stones`, `facets`, `rows` (bricks and planks), `scatter`, `patches`, `warp`, `wear`, `moss`,
and `dirt`. `src/surfaces/recipes` has plenty to copy from.

Props are built facing +Z, and `make` turns them around. Each `piece` is a part that can break off.

```ts
defineProp({
  name: 'plant-stand',
  about: 'A post with a tray.',
  tags: ['furniture'],
  build(b, { wear, color }) {
    b.use({ surface: 'wood', tint: color ?? '#ffffff' })
    const post = b.piece('wood', () => b.beam([0, 0, 0], [0, 0.9, 0], 0.08, 0.08), { anchored: true })
    b.onto(post, () => b.stud([0, 0.5, 0.04], [0, 0, 1])) // detail that belongs to the post
    b.piece('wood', () => b.box([0.4, 0.03, 0.4], { at: [0, 0.915, 0] }))
    b.anchor('item', [0, 0.93, 0])
  },
})
defineWeapon({
  type: 'club',
  style: 'plain',
  about: 'A heavy branch.',
  hands: 1,
  length: 0.8,
  build(b, { length: l }) {
    b.log([[0, -0.12, 0], [0, l - 0.12, 0]], (t) => 0.018 + t * 0.03)
    b.anchor('base', [0, l * 0.35, 0])
    b.anchor('tip', [0, l - 0.12, 0])
  },
})
```

| The builder `b` | |
| --- | --- |
| Solids | `box`, `beam`, `poly`, `stone`, `cylinder`, `ball`, `lathe`, `extrude`, `loft` |
| Along a path | `tube`, `sweep`, `log`, `rope`, `chain`, `ring` |
| Skins | `grid`, `sheet` (seen from both sides) |
| Space | `group` moves, turns, scales, or mirrors what's inside. `bend` reshapes it |
| Look | `use` sets the surface, tint, bevel, wear, `glow` (always), `lamp` (after dark), and `sway` (wind) |
| Meaning | `piece`, `onto`, `anchor`, `collide`, `solid` |

Use `b.rng` for chance. For a model that needs no name, call `makeModel((b) => ..., { seed })`.

A building style is data. Letters in `bays` name the openings from left to right, one string per floor.

```ts
defineBuildingStyle({
  name: 'boathouse',
  about: 'A shed over the water.',
  tags: ['water', 'work'],
  width: [4, 5],
  depth: [6, 8],
  base: { kind: 'posts', height: 0.8, surface: 'wood-weathered' },
  walls: { kind: 'upright', surface: 'planks', thick: 0.12 },
  bays: { width: 1.4, front: ['g'], back: ['.'], sides: ['.w.'] },
  openings: { g: { kind: 'door', size: [2.6, 2.4], fill: 'none' }, w: { kind: 'window', size: [0.7, 0.8] } },
  roof: { kind: 'gable', cover: 'shingles', pitch: [40, 45] },
})
```

`src/buildings/styles.ts` holds most of the 22 styles. When the grammar can't say it, give a `build` function instead.

## Fine detail

```ts
const details = greeble(wall, { style: 'pipes', density: 0.7, seed: 4 }) // masonry, pipes, runes, or panels
render.add(surfaces.copies(details.parts))
```

It covers the flat faces of any mesh. Add your own set of parts with `defineGreebleStyle`.

## Cost

Making a typical prop or weapon takes about 10 ms of processor time, and a building 200 ms, up to 500 ms for a whole row
of houses. Make them behind a loading screen, or in a worker as `@gf/world` does for towns. A building has 20,000 to
180,000 triangles up close and about a sixth of that from 50 to 130 m away, depending on its size.

## Look at it without a GPU

This draws shapes in software within seconds. Judge textures and light with `pnpm shot`.

```bash
node packages/procgen/test/preview.ts props --only barrel,cart --seed 3 --out .shots/props.png
node packages/procgen/test/preview.ts buildings --only cottage --real --cut 1.9 --pitch 0.85 --out .shots/inside.png
```
