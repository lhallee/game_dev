# Game factory

Everything needed to make high-quality browser games on WebGPU: an engine split into small packages, a gallery that proves each technique, and a team of Claude Code agents and skills that know how to use it all.

Pick a place and a year, and that region of the real Earth becomes the map at 1:1 scale, as it was then. Or invent a land. Either way you start with fast, flowing movement, precise melee, magic that changes the world around it, and the menus, quests, people, bosses, and progression a full game needs.

![Fifteen scenes: mountains, a spell like a small sun, a clockwork boss, the four seasons, a sword fight, a real fjord, a tidal wave, a forest, a stone giant, a collapsing house, a village, a wall run, a beach, a rune circle, and a map](docs/images/gallery.webp)

Every picture is drawn live by the engine: pages of the gallery, and the first boss of the starter game. The ridge in the second row looks out over the real Geirangerfjord in Norway.

## Start

You need [Node](https://nodejs.org) 22.18 or newer, and a browser with WebGPU (current Chrome, Edge, or Safari 26).

```bash
corepack enable
pnpm install
pnpm gallery        # every technique, one page each
pnpm dev starter    # a small complete game to build from
```

`pnpm doctor` checks your machine and says how to fix anything that's missing.

## Make a game

With Claude Code, open this repository and describe the game:

```
/start-game a courier who glides between storm-wrecked islands, delivering letters to the last people living there
```

It creates `games/<name>`, writes a design bible with you, picks a place and time, and plans a ten-minute first slice. Then the specialist agents build it, look at what they made, playtest it, and improve it.

By hand:

```bash
pnpm new-game last-boats --title "The Last Boats" --place "Lofoten, Norway" --year 1890
pnpm dev last-boats
```

That finds level ground for a village near the real Lofoten and a hill to climb, saves the land as it was in 1890, and starts a small complete story there. Leave out `--place` for an invented land.

Then change it piece by piece. A game is mostly data: where and when, who you play, which spells and weapons, who lives there, and what happens. [docs/GAMES.md](docs/GAMES.md) is the guide.

## Give a game its own repository

GitHub doesn't let you fork a repository into the same account, so a game repository is a copy that remembers where it came from. Create an empty repository, then:

```bash
git clone <this repository's URL> my-game
cd my-game
git remote rename origin upstream
git remote set-url --push upstream no-push
git remote add origin <the new repository's URL>
git push -u origin HEAD:main
```

Your game lives in `games/<name>`, and the factory never touches that folder. When the engine improves, bring the changes in with `pnpm factory:sync`. The game keeps its own README, and the lockfile is merged for you.

## What's inside

| Package | What it does |
|---|---|
| `core` | Entities, clock with hit stop and slow motion, input with buffering and rebinding, events, saves, tunables, seeded randomness |
| `render` | WebGPU renderer: physical sky and clouds, volumetric light, soft shadows, reflections, art styles, color scripts, post-processing |
| `physics` | Collision, rigid bodies, Voronoi fracture, structures that collapse when their supports go |
| `procgen` | Generated materials, rocks, trees, props, weapons, and modular buildings |
| `world` | The real Earth in any year, or invented lands: terrain, water, vegetation, climate, sky, settlements |
| `anim` | Characters and creatures from data, animation layers, IK, cloth and hair motion, motion capture import |
| `vfx` | Particles, beams, lightning, rune circles, trails, weather, destruction |
| `movement` | Sprinting, sliding, climbing, dashing, gliding, grappling, and cameras |
| `combat` | Movesets, parries, stagger, launches, lock-on, and hit feel |
| `magic` | Spells as data, and elements that react with the world and each other |
| `ai` | Enemies, crowds, townsfolk, bosses, and a lab where bots test fights |
| `story` | Quests, dialogue, campaigns, cutscenes, schedules, and a simulator that finds dead ends |
| `rpg` | Stats, levels, skill trees, items, loot, shops, crafting |
| `ui` | Menus, HUD, maps, themes, accessibility, controller and touch support |
| `audio` | Generated sound effects, ambience, and adaptive music |
| `kit` | Puts it all together from one game definition |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how they fit together. [docs/TECHNIQUES.md](docs/TECHNIQUES.md) lists every technique and where to see it.

## The team

Sixteen agents in `.claude/agents` cover the jobs of a studio: game director, world builder, historian, narrative, combat, boss, magic, and movement designers, art director, character and technical artists, UI and sound designers, engine and performance programmers, and a playtester. Ask for one by name, or describe the work and Claude picks.

Skills in `.claude/skills` are the recipes they follow. You can run them yourself, for example `/make-boss`, `/make-spell`, `/look-and-improve`, or `/playtest`.

## Commands

| | |
|---|---|
| `pnpm dev <game>` | Play with live reload |
| `pnpm gallery` | Browse the techniques |
| `pnpm shot <page>` | Take a picture without a graphics card |
| `pnpm story <game>` | Play the story hundreds of times on paper to find dead ends |
| `pnpm playtest <game>` | Bots play the game and report what broke |
| `pnpm profile <game>` | Find what makes a frame slow or lets it stutter |
| `pnpm world find <name>` | Look up a place, then preview it, find good spots, or bake its map |
| `pnpm assets search polyhaven <words>` | Find free CC0 materials and models |
| `pnpm check` | Types, tests, and lint |
| `pnpm build <game>` | Static files ready for any web host |
