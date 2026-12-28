# Visual effects

Magic, impacts, fire, storms, and dust: named effects ready to play, and the pieces to build more. Everything is
drawn by code, so there are no textures to find.

```ts
await game.use(vfxModule())
const vfx = game.service('vfx')
vfx.play('explosion', { at: hit.point, palette: 'frost', scale: 2 })
```

With just the module, footsteps raise dust, landings kick up a ring, and anything that emits `world:impact` shows a
blast of the right element, unless another effect has already drawn it. Turn that off with `reactions: false`.

Browse every effect on the gallery's `effect-library` page. Add `&fx=meteor` to the address to watch one. To look at your
own there, add `&with=games/my-game/src/effects.ts`: the effects that file exports show up as a family called "This game",
and `&fx=` finds them by id. Give each a `peak`, the second it looks its best, since the page lines them all up on it.

## Play an effect

```ts
const aura = vfx.play('aura', { at: hero, attach: heroEntity }) // or any Object3D, such as a hand bone
aura.stop(0.6) // fades over 0.6 s
vfx.play('energy-beam', { at: hand, target: boss })
vfx.play('impact-fire', { at: hit.point, normal: hit.normal, dir: arrow.velocity })
```

| Option | Meaning |
| --- | --- |
| `at`, `dir`, `normal`, `target` | Where it is, where it's heading, the surface it's on, and where it ends |
| `scale` | 1 suits a person. Large effects also slow down by themselves; `pace` overrides that |
| `palette`, `strength` | Any palette works with any effect |
| `attach`, `offset` | Follow an entity or scene object |
| `quiet` | No sound, shake, or screen effects. Use it for repeats and copies |

Positions are world positions, however far from the origin. Effects freeze during hit stop, slow down in slow motion,
clean up after themselves, and run in Node without a renderer.

| Family | Effects |
| --- | --- |
| Element impacts | `impact-physical`, `impact-fire`, `impact-frost`, `impact-lightning`, `impact-wind`, `impact-water`, `impact-earth`, `impact-nature`, `impact-light`, `impact-void` |
| Material hits | `hit-stone`, `hit-wood`, `hit-flesh`, `hit-metal`, `hit-magic`, `hit-dirt`, `hit-snow`, `hit-ice`, `hit-water`, `hit-leaves` |
| Melee | `slash`, `slash-heavy`, `slash-cross`, `thrust`, `spin-slash`, `cleave`, `block`, `guard-break`, `parry`, `charge-up`, `charge-ready`, `finisher` |
| Movement | `dust-step`, `dust-jump`, `dust-land`, `ground-slam`, `dust-slide`, `air-jump`, `dash`, `dodge`, `wind-trail`, `smoke-bomb` |
| Blessings | `heal`, `buff`, `debuff`, `level-up`, `pickup`, `pickup-rare`, `blessing` |
| Conditions (until stopped) | `aura`, `burning`, `frozen`, `shocked`, `poisoned`, `stunned`, `spirit-wisps` |
| Passages | `teleport-out`, `teleport-in`, `summon`, `death-dissolve`, `soul-release`, `boss-phase` |
| Wards | `ward`, `ward-break`, `portal`, `ritual`, `light-swords`, `overgrowth` |
| Blasts | `firecracker`, `explosion`, `mushroom-cloud`, `lightning-strike`, `chain-lightning`, `meteor` |
| Elementals | `frost-nova`, `ice-spikes`, `earth-spikes`, `fire-wall`, `campfire`, `chimney-smoke`, `smoke-column`, `geyser`, `tidal-wave` |
| Wonders | `tornado`, `singularity`, `singularity-collapse`, `energy-beam`, `sky-pillar` |

## Build one

```ts
import { defineEffect } from '@gf/vfx'
import { crack, drawIn, embers, gone, rush, scar, shock } from '@gf/vfx/library/index'

export const starfall = defineEffect({
  id: 'starfall', about: 'A falling star bursts.', palette: 'gold', seconds: 1.6, reach: 3, peak: 0.4,
  build(fx) {
    drawIn(fx, 0.25, 2) // gathers, then holds for a beat
    fx.at(0.25, (f) => {
      crack(f, 3) // three frames of flash
      shock(f, 4)
      f.ring({ style: 'line', radius: rush(3), life: 0.5, erode: gone })
        .burst(embers, 60)
        .light({ bright: [[0, 1.6], [1, 0]], reach: 10, life: 0.8 })
        .shake(0.4).sound('light/impact')
      scar(f, 'scorch', 1.5, 6)
    })
  },
})
await game.use(vfxModule({ effects: [starfall] })) // or vfx.define(starfall)
```

`vfx.spawn({ at, palette, seconds })` gives the same `fx` to build on the spot. Lengths are for scale 1.

**Tracks** are values over a shape's life: `[[0, 0], [0.2, 1, 'expoOut'], [1, 0]]` is `[when, value, ease]`. A plain
number stays constant. For effects that last until stopped, 0 to 0.5 is the entrance and 0.5 to 1 is the exit.

| Pieces | |
| --- | --- |
| Light | `flare`, `ring`, `dome`, `slash`, `beam`, `bolt`, `trail`, `light` |
| Magic | `rune`, `runes`, `barrier` (and `strike`), `portal`, `blackHole`, `blades` |
| Matter | `billow` (fire and smoke), `surge` (dust wave), `flames`, `funnel`, `splash`, `wave`, `crystals`, `tendrils`, `flowers`, `decal` |
| Meshes | `ghost` leaves an afterimage, and `dissolve` burns a model away or brings it back. Call `vfx.prepare(model)` while loading |
| Particles | `burst`, `stream`, and for the simulated `swarm` kind, `force` and `solid` |
| World and screen | `ground`, `distort`, `mood`, `sound`, `shake`, `flash`, `impactFrame`, `radialBlur`, `chroma` |
| Timing | `at(seconds, fn)`, `every(seconds, fn)`, `tick(fn)`, `onEnd(fn)`, `move(position)`, `stop(fade)` |

### Particles

```ts
export const fireMotes = defineParticles({
  id: 'fire-motes', sprite: 'ember', facing: 'motion', life: [0.8, 2], size: [0.02, 0.08], aim: 'up', cone: 60,
  speed: [1, 5], drag: 1.5, stretch: 0.03, turbulence: { amount: 0.5, size: 1.5, speed: 1 }, heatOver: [[0, 0], [1, 0.7]],
})
```

`kind` picks how it's drawn: `glow` adds light, `soft` is dust and smoke, `streamer` is a ribbon along its own path,
`rock` and `shard` are solid, and `swarm` is simulated, so it piles up and can be pushed. Everything but `swarm` costs
almost nothing after launch. `priority: 0` thins out first when there are too many, and 2 never does.

`sprite` takes one name or up to four to pick from. `/?demo=particle-systems&t=sprites` in the gallery shows them all. `erodeOver` eats
a sprite away, which suits magic; let dust and smoke fade with `alphaOver` instead, or they end as crumbs.

An effect's `scale` multiplies distances and speeds, and slows it down a little so it feels heavy. Smoke grows with it, but
leaves, snowflakes, and stones have a size people know, so they grow little and a big effect launches more of them.
`grows` sets how much, from 0 to 1.

### Color

A shape is drawn as heat, and the palette turns heat into color: 0 is the near-white core and 1 is the dark edge. One
definition can then burn, freeze, or crackle. Each element has a palette of its own name, and there are others such as
`gold`, `arcane`, `crimson`, `smoke`, and `snow`. Add yours with `vfx.palettes.define('moss', { core, hot, main, deep, edge })`.

Broken stone is dark inside. Give `cracks` heat only when fire or magic made them, or for the first fifth of a second. Pale light that stays in
the ground looks like spilled milk.

### Rune circles

```ts
vfx.runes.define(defineRune({
  id: 'moon',
  elements: [
    { kind: 'ring', r: 1, width: 0.012, level: 1 },
    { kind: 'glyphs', r: 0.88, size: 0.13, count: 36, spin: 0.02 },
    { kind: 'star', r: 0.78, points: 7, skip: 3, spin: -0.03 },
  ],
}))
fx.rune({ design: 'moon', radius: 3, ground: true }).runes({ design: 'moon', count: 4, gap: 1.4, radius: 2 })
```

They stay sharp at any size, from a palm to a kilometer of sky. Built in: `spark`, `seal`, `sun`, `snow`, `storm`,
`abyss`, `bloom`, `gate`, and `dial`.

## Weather

```ts
vfx.weather.set({ snow: 0.6, mist: 0.2 }, 8) // over 8 seconds; anything left out clears

const state = climate.at(date) // a Weather from @gf/world
applyWeather(render.environment, state) // clouds, fog, wind, wet and white ground
vfx.weather.follow(state) // rain, snow, mist, and storm; leaves and the rest stay as `set` left them
```

Parts are `rain`, `snow`, `mist`, `leaves`, `petals`, `dust`, `embers`, `ash`, `fireflies`, and `storm`, each 0 to 1.
Snow and dust above 0.5 blow in sheets. It moves with `render.environment.wind`, and roofs with colliders keep it out.

It draws only what falls and drifts, and never touches `render.environment`. The kit's sky makes both calls above. Without
the kit, set the clouds, fog, and wind yourself to match: `mist` is banks near the ground, and `environment.fog` is the haze
behind them.

## Loading

Shaders compile the first time something is drawn, and every built-in effect shows itself to the compiler until two frames
have been drawn. Behind a loading screen, install `vfxModule`, call `vfx.prepare(model)` for each kind of character that will
leave afterimages or dissolve, and then `await render.warm()`.

## Make it look right

- **Three beats.** Something gathers, it breaks in two or three frames, and it lingers. Skipping the first makes it weak,
  and skipping the last makes it cheap.
- **One big shape, a few middling ones, many small ones.** Even sizes read as noise.
- **Keep white rare.** Heat 0 only at the core and only for a moment. If all of it glows, none of it does.
- **Strength isn't size of flash.** Hit stop holds a blow still so that people can read the pose, and a flash that
  covers the bodies wastes it. Make a stronger blow with a longer line, faster sparks, a ring, and a shake. The
  `hit-stop` page shows every frame of one.
- **One hue per effect,** with a neighbor in the shadows. Bright yellow turns green over blue ground, so gold leans orange.
- **Erode, don't fade.** `erode` eats a shape from its thin parts with a crisp edge. `alpha` turns it to fog.
- **Fast out, slow on.** Use `expoOut` for anything thrown, and `quadIn` for anything leaving.
- **Check it at dusk and at noon,** and at 0.05, 0.3, and 1 second, not only at its best.
- **Blink only if you may.** `vfx.steady` is true while the player has flashes turned off. Anything of your own that flickers
  or strobes then holds still. Lights and the built-in effects already do.
