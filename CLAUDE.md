# Game factory

Engine packages, agents, and tools for making high-quality browser games on WebGPU. The factory itself is neutral: **nothing about a specific game's setting, story, or characters belongs outside `games/<slug>`.**

Read `docs/ARCHITECTURE.md` before changing how packages interact, and `docs/GAMES.md` before making a game.

## Commands

| | |
|---|---|
| `pnpm dev <game>` | Play a game with live reload |
| `pnpm gallery` | Browse every technique |
| `pnpm shot <demo>` | Render a gallery page to `.shots/<demo>.png`, no GPU needed |
| `pnpm shot --game <slug> --at 5` | Screenshot a game five seconds in. `--from <beat>` starts later in the story |
| `pnpm story <game>` | Check the writing and play the story on paper |
| `pnpm playtest <game>` | A bot plays the game and reports what broke |
| `pnpm profile <game>` | What a frame costs, function by function. `--browser` includes drawing, `--from <beat>` starts later |
| `pnpm check` | Types, tests, and lint |
| `pnpm format` | Fix formatting and imports |
| `pnpm new-game <slug>` | Start a game. `--place "Lofoten, Norway" --year 1890` puts it there |
| `pnpm world ...` | Inspect or bake real-world map data, or find good spots on any land |

Run one test file with `pnpm vitest run packages/combat`. There is no build step between packages; TypeScript runs directly.

## How to work here

1. **Look at what you made.** For anything visual, run `pnpm shot` and open the image. Passing type checks says nothing about whether it looks good. Compare against the goal, name what's weakest, fix it, and look again.
2. **Prove what you can't see.** Rules, math, and timing get tests that run headless with `game.advance(seconds)`.
3. **Tune by numbers.** Feel comes from `tune(...)` values. Add tunables instead of constants, and measure (jump height, time to top speed, frames of windup) instead of guessing.
4. **Finish with `pnpm check`.**

## Conventions

- Relative imports include `.ts`. Type-only imports use `import type`. No enums, namespaces, or constructor parameter properties; Node runs these files as they are.
- Logic imports math from `'three'`. Rendering code uses `import * as THREE from 'three/webgpu'` and shader nodes from `@gf/render/tsl`.
- Modules are `somethingModule(options)`. Content is made with `defineSomething({...})`.
- Characters stand on their `Transform.position`: it is at the feet.
- Comments say why, or state a unit or a rule. Skip the ones that repeat the code.
- Errors tell the reader what to do next.
- Don't use `Math.random` for gameplay or placement. Use `Rng`.
- Code that runs every frame reuses its arrays and vectors. "Performance budgets" in the architecture page lists what makes garbage without looking like it, such as `Math.hypot`.
- Don't add a dependency without a strong reason. Versions live in the `catalog` in `pnpm-workspace.yaml`.

## Shader traps

These have all cost real time. TSL looks like JavaScript but builds a graph.

- **Operators don't work on nodes.** `-a` and `a * b` give `NaN`. Use `a.negate()` and `a.mul(b)`.
- **`Fn` bodies run later.** If a body uses a variable you reassign afterward, it sees the new value, possibly itself. Capture it in a `const` first.
- **Never put absolute world coordinates on the GPU.** See "Coordinates" in the architecture page.
- `positionWorld` is relative to the render origin. Add `env.u.originTile.xz` before using it as a texture coordinate.
- `.sample()` exists only on texture nodes. For linear depth, sample the depth texture and convert with `depthToViewZ(d, near, far, camera)`.
- Fullscreen passes have their own camera. Pass the scene camera's values in as uniforms.
- Depth is reversed: 1 is near and 0 is far.
- Changing which nodes a material has recompiles it. Change uniform values instead.
- Texture reads in vertex shaders need an explicit `.level(0)`.
- Reuse the shared noise (`noiseAt`) before reaching for `mx_noise` functions. It is many times cheaper.
- A material's `customProgramCacheKey` must differ whenever its generated shader differs, or three reuses the wrong one.
- A `uniform()` has one value for everything drawn in a pass. For one value per object, use `.onObjectUpdate(({ object }) => ...)`.
- Don't set `DynamicDrawUsage` on an attribute. Three then sends all of it in every pass.

## Rendering without a GPU

`pnpm shot` uses a software WebGPU device, so it works anywhere, including cloud sessions. It is slow (10 to 30 seconds) and queues when several run at once. Set `GF_GPU=1` to use a real GPU. Software rendering tells you nothing about frame rate; use the profiler overlay (`?perf`) on real hardware for that.

`--eval` runs code in the page before the screenshot, with `game` in scope:

    pnpm shot wind --at 4 --eval "game.service('render').environment.setTimeOfDay(18.5)"

## Git

Commit working states with a message that says what changed for a user of the factory. Generated images in `.shots` and downloads in `.cache` are ignored; don't commit them.
