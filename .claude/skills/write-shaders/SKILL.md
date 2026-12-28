---
name: write-shaders
description: Write or fix shaders in this engine using TSL (three.js shading language) on WebGPU, including materials, post-processing stages, compute, and vertex motion. Use for any custom shader, node material, WGSL error, or black or NaN output.
user-invocable: false
---

# Shaders in this engine

Shaders are written in TSL: JavaScript functions that build a graph, which three.js turns into WGSL. Import nodes from `@gf/render/tsl` and classes from `'three/webgpu'`.

```ts
import { SurfaceMaterial, noiseAt, windAt } from '@gf/render'
import { Fn, float, mix, positionWorld, smoothstep, uniform, vec3 } from '@gf/render/tsl'

const amount = uniform(0.5)                      // change with amount.value = 1, no recompile
const material = new SurfaceMaterial({ roughness: 0.8, traits: { rim: 0.3 } })
material.colorNode = Fn(() => {
  const n = noiseAt(positionWorld.xz.add(env.u.originTile.xz).div(16)).x
  return mix(vec3(0.2, 0.3, 0.1), vec3(0.5, 0.5, 0.2), smoothstep(0.4, 0.6, n).mul(amount))
})()
```

## Rules that prevent most bugs

1. **No JavaScript math on nodes.** `-x`, `a * b`, and `a > b` don't build a graph; they give `NaN` or a constant. Use `.negate()`, `.mul()`, `.greaterThan()`.
2. **`if` runs while building, not per pixel.** Use `select(cond, a, b)`, or `If(cond, () => ...)` inside an `Fn`.
3. **`Fn` bodies run later.** Capture anything you'll reassign in a `const` first, or the body will see the new value and can end up reading itself.
4. **Use `.toVar()`** when a value is used several times or assigned. Without it the expression is repeated everywhere it's used.
5. **Reassign with `.assign()`**, never `=`.
6. **Vertex shaders need explicit texture levels:** `texture(t, uv).level(0)`.
7. **Never send absolute world positions to the GPU.** Store offsets from an anchor. `positionWorld` is relative to the moving origin; add `env.u.originTile` for textures (repeats every 4096 m) or `originNoise` for noise (every 65536 m).
8. **Depth is reversed.** Near is 1 and far is 0. In a stage, `ctx.view.linear(ctx.depthTex.sample(uv).r)` gives meters; elsewhere use `depthToViewZ`.
9. **Fullscreen passes have their own camera.** In a stage, `ctx.view` has the scene camera's matrices and `viewRay(uv)`. Elsewhere, pass them in as uniforms.
10. **A new node graph is a new program.** Reuse one material with uniforms, instance attributes, or vertex colors. If a class generates different code from options, put every such option in `customProgramCacheKey`.
11. **Assign a varying at the top level of the vertex code.** Assigned inside an `If`, it is overwritten afterward.
12. **A uniform has one value for everything drawn in a pass**, so changing it between two objects changes both. For one value per object, use `uniform(0).onObjectUpdate(({ object }) => object.userData.heat)`, or put the value in an instance attribute.

## Where things plug in

| To change | Set |
|---|---|
| Color, roughness, metalness | `colorNode`, `roughnessNode`, `metalnessNode` |
| Bumps | `normalNode = normalMap(tex, scale)` |
| Shape or motion | `positionNode`, in local space. If it moves by itself, also assign `positionPrevious` when `builder.needsPreviousData()`, or motion blur smears it. `scatter-place.ts` in render shows how |
| Leaves and grass with borrowed normals | `side: DoubleSide` and `normalNode = normalViewGeometry`, or three flips the normal on back faces |
| Glow | `emissiveNode`. Bloom starts at 1.6 and up. Multiply by `env.u.display`, or the automatic exposure makes it blinding by day and dull at night |
| Cutouts | `opacityNode` with `alphaTest`, or `maskNode` |
| How light behaves | `traits` on `SurfaceMaterial`: rim, translucency, scatter, strands, wrap, cel, mirror, ink |
| The whole picture | `render.pipeline.addStage(name, order, (hdr, ctx) => newHdr)`, before bloom. `ctx` has depth, normals (`ctx.normalAt.sample(uv)`), glow, and velocity |
| Particles, culling, simulation | `Fn(() => {...})().compute(count)`, run with `renderer.compute` before drawing |

Shared inputs that already exist: `render.environment.u` (sun, ambient, fog, wind, time, wetness, snow), `render.ground.sample()` (burning, frost, footprints), `noiseAt` (cheap noise), `windAt`.

## Debugging

- **WGSL error in the console:** the message prints the generated line. `null` or `NaN` in it means rule 1 or a uniform that was never given a value.
- **Black:** output the suspect value as `emissiveNode` with everything else off. Check it's not negative, not a vec4 where a vec3 is expected, and not zero because of a missing light.
- **Flicker that comes and goes while moving:** an absolute coordinate, or a pattern without `originTile`.
- **Fine alone, broken with another object:** two materials sharing a program. See rule 10.
- **`?view=normal`**, `depth`, `ao`, `velocity`, and `emissive` show the renderer's intermediate images.
- Read the generated code: `await renderer.debug.getShaderAsync(scene, camera, mesh)`.

## Cost

Prefer, in this order: vertex work, a texture read, simple math, `noiseAt`, `mx_` noise, loops. Anything that covers the screen several times (particles, grass, fog) should stay under about 30 instructions. Test at `low` quality too.

## Check

```bash
pnpm shot <page> --width 640 --height 360
```

No console errors, then open the image. The type checker can't find most shader mistakes; TSL nodes are loosely typed on purpose.
