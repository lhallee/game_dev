import { aerialPerspective, horizonDrop, noiseAt, type PlanarReflection, type RenderService, SurfaceMaterial, skyLight } from '@gf/render'
import {
  abs,
  attribute,
  cameraProjectionMatrix,
  cameraProjectionMatrixInverse,
  cameraViewMatrix,
  cameraWorldMatrix,
  clamp,
  dFdx,
  dFdy,
  dot,
  exp,
  Fn,
  float,
  frontFacing,
  fwidth,
  getViewPosition,
  If,
  length,
  max,
  min,
  mix,
  type N,
  normalize,
  positionPrevious,
  positionView,
  positionWorld,
  pow,
  reflect,
  refract,
  saturate,
  screenUV,
  sin,
  smoothstep,
  sqrt,
  storage,
  struct,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  viewportDepthTexture,
  viewportTexture,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import type { TileAtlas } from '../terrain/atlas.ts'
import type { FarLight } from '../terrain/far-light-map.ts'
import { CELLS, VERTS } from '../terrain/grid.ts'
import { type LandUniforms, morphAt } from '../terrain/material.ts'
import { TOUCH_SIZE } from './touch.ts'
import type { WaveShader } from './waves-shader.ts'

/** Patterns that slide downwind: meters per repeat, and speed in m/s. Three layers of small waves, then two of foam. */
export const DRIFTS = [
  [4, 0.45],
  [16, 0.95],
  [128, 2.4],
  [9, 0.2],
  [21, 0.5],
] as const

/** Shader inputs that change while the game runs. */
export interface WaterUniforms {
  /** Light lost per meter, and color scattered back, at sea level and inland. */
  absorb: [sea: N, inland: N]
  scatter: [sea: N, inland: N]
  /** Direction the small waves run, as cosine and sine. */
  heading: N
  /** Where each layer of small waves has drifted to, with the render origin folded in. */
  drift: N[]
  /** 0..1.5, from the wind. */
  power: N
  frozen: N
  /** Middle of the ripple grid, relative to the render origin. */
  touch: N
  /** Height of the water that the planar mirror stands for. */
  mirrorLevel: N
  /** 1 while the camera is under water, and the height of the surface above it. */
  under: N
  level: N
  /** Look of the water that the camera is in. */
  underAbsorb: N
  underScatter: N
}

export function waterUniforms(): WaterUniforms {
  return {
    absorb: [uniform(new THREE.Vector3()), uniform(new THREE.Vector3())],
    scatter: [uniform(new THREE.Color()), uniform(new THREE.Color())],
    heading: uniform(new THREE.Vector2(1, 0)),
    drift: DRIFTS.map(() => uniform(new THREE.Vector2())),
    power: uniform(0),
    frozen: uniform(0),
    touch: uniform(new THREE.Vector2()),
    mirrorLevel: uniform(-1e5),
    under: uniform(0),
    level: uniform(0),
    underAbsorb: uniform(new THREE.Vector3(0.3, 0.1, 0.08)),
    underScatter: uniform(new THREE.Color()),
  }
}

export interface WaterParts {
  render: RenderService
  atlas: TileAtlas
  land: LandUniforms
  light: FarLight
  waves: WaveShader
  water: WaterUniforms
  /** Per vertex: height, parent height, and flow. */
  verts: THREE.StorageBufferAttribute
  pattern: THREE.Texture
  touch: THREE.Texture
  mirror: PlanarReflection
}

const Shaded = struct({ body: 'vec4', normal: 'vec4', skin: 'vec4', extra: 'vec4' })

/** Light arriving at the water from the sun and from the sky, on level ground. */
export const waterLight = (render: RenderService): N => {
  const sun = (render.sun as unknown as { colorNode: N }).colorNode
  return sun.mul(max(render.environment.u.keyDir.y, 0)).add(render.environment.u.ambient.mul(0.9)).div(Math.PI)
}

/** Seen from inside water, everything fades into its color. */
export const throughWater = (color: N, path: N, absorb: N, body: N): N => {
  const T = exp(absorb.mul(path).negate())
  return color.mul(T).add(body.mul(T.oneMinus()))
}

/** Water adds its own fog, because from below the surface most of what you see is water. */
class WaterMaterial extends SurfaceMaterial {
  finish: (lit: N) => N = (n) => n
  override setupOutput(builder: any, lit: any): any {
    return super.setupOutput(builder, this.finish(lit))
  }
}

export function waterMaterial(p: WaterParts): SurfaceMaterial {
  const { render, atlas, land, light, waves, water, mirror } = p
  const env = render.environment
  const eye = env.u.eye

  // --- shape ---
  const tile: N = attribute('aTile', 'vec4')
  const blend: N = attribute('aBlend', 'vec4')
  /** Slot in the vertex buffer or -1, and the height for level water. */
  const sheet: N = attribute('aWater', 'vec2')
  const grid: N = attribute('position', 'vec3')
  const index = grid.z.mul(VERTS).add(grid.x)
  const size = tile.z
  const rest0 = tile.xy.add(grid.xz.div(CELLS).mul(size))
  const bed2 = storage(atlas.verts, 'vec2', atlas.verts.count)
    .toReadOnly()
    .element(
      tile.w
        .mul(VERTS * VERTS)
        .add(index)
        .toInt(),
    )
  const own = storage(p.verts, 'vec4', p.verts.count)
    .toReadOnly()
    .element(
      max(sheet.x, 0)
        .mul(VERTS * VERTS)
        .add(index)
        .toInt(),
    )
  const sloped = sheet.x.greaterThanEqual(0)
  const away = length(vec3(rest0.x, bed2.y, rest0.y).sub(eye))
  // Blends exactly as the ground does, so the shoreline holds still while detail changes.
  const morph = morphAt(land, size, away, blend.w)
  const bed0 = mix(bed2.x, bed2.y, morph)
  const level0 = sloped.select(mix(own.x, own.y, morph), sheet.y)
  const exposure0 = light.exposure(rest0)
  const depth0 = level0.sub(bed0)

  const rest = varying(rest0, 'vRest')
  const bed = varying(bed0, 'vBed')
  const level = varying(level0, 'vLevel')
  const flow = varying(sloped.select(own.zw, vec2(0)), 'vFlow')
  const exposure = varying(exposure0, 'vExposure')
  const dist = varying(away, 'vAway')
  const lift = varying(float(0), 'vLift')
  /** Runs from 0 to 1 down the walls that hang from the edges of each tile, and is 0 on the surface. */
  const skirt = varying(grid.y, 'vSkirt')

  /** Thickness of the ice, 0..1. `Water.iceAt` does the same math on the CPU. */
  const iceCover = (xz: N, depth: N, speed: N, open: N, lod?: N): N => {
    const p2 = xz.add(env.u.originNoise.xz)
    const broad = noiseAt(p2.div(64), lod).x
    const fine = noiseAt(p2.div(8), lod).y
    const resist = saturate(depth.div(14))
      .mul(0.45)
      .add(saturate(speed.div(2.5)).mul(0.5))
      .add(open.mul(0.75))
      .add(broad.mul(0.5))
      .add(fine.mul(0.12))
    const cold = smoothstep(0, 0.22, water.frozen.mul(2.1).sub(0.35).sub(resist)).mul(water.frozen.greaterThan(0).select(1, 0))
    const frost = render.ground.sample(vec3(xz.x, 0, xz.y)).frost
    return max(cold, smoothstep(0.22, 0.46, frost.add(fine.sub(0.5).mul(0.2))))
  }

  const m = new WaterMaterial({ metalness: 0, traits: { rim: 0, cel: 0 } })
  m.name = 'water'
  m.side = THREE.DoubleSide
  m.transparent = true
  m.depthWrite = true
  // It hides itself through depth, so there's no need to draw the undersides first and then everything again.
  m.forceSinglePass = true
  m.fog = false
  m.ior = 1.333
  m.positionNode = Fn(() => {
    const calm = smoothstep(0, 0.4, iceCover(rest0, depth0, length(own.zw).mul(sloped.select(1, 0)), exposure0, float(0))).oneMinus()
    const spacing = size.div(CELLS).mul(morph.add(1))
    const w = waves.move(rest0, exposure0.mul(calm), depth0, spacing).toVar()
    // Water runs up the beach and slides back.
    const n = noiseAt(rest0.add(env.u.originNoise.xz).div(64), float(0))
    const swash = sin(env.u.time.mul(0.75).add(n.x.mul(14)))
      .mul(smoothstep(2.2, 0.2, depth0))
      .mul(exposure0)
      .mul(water.power.add(0.15))
      .mul(0.2)
      .mul(calm)
    const near = rest0.sub(water.touch).abs()
    const rings = texture(p.touch, rest0.add(env.u.originTile.xz).div(TOUCH_SIZE))
      .level(0)
      .z.sub(128 / 255)
      .mul(1.2)
      .mul(smoothstep(TOUCH_SIZE / 2, TOUCH_SIZE / 2 - 3, max(near.x, near.y)))
      .mul(calm)
    const y = w.y.add(swash).add(rings)
    lift.assign(y)
    const at = vec3(
      rest0.x.add(w.x),
      level0
        .add(y)
        .sub(grid.y.mul(size.mul(0.01).add(0.3)))
        .sub(horizonDrop(rest0.sub(eye.xz))),
      rest0.y.add(w.z),
    ).toVar()
    positionPrevious.assign(at)
    return at
  })()

  // --- looks ---
  const pattern = (at: N): N => texture(p.pattern, at)
  const seenColor = viewportTexture()
  // The scene's depth has 32 bits, and copies must match.
  const seenDepth = viewportDepthTexture(screenUV, null, new THREE.DepthTexture(1, 1, THREE.FloatType))
  const sun = (render.sun as unknown as { colorNode: N }).colorNode

  const shaded = Fn(() => {
    const P = positionWorld
    const V = normalize(eye.sub(P)).toVar()
    // Skirts show only through hairline cracks between tiles, so they must look like the surface beside them.
    // Such a pixel is so close to the edge that the value itself rounds to 0, but it still changes from one pixel to the next.
    const hanging = fwidth(skirt).greaterThan(1e-6)
    const above = hanging.select(eye.y.greaterThan(level), frontFacing).toVar()
    const sea = smoothstep(0.6, 0.2, abs(level)).toVar()
    const absorb = mix(water.absorb[1], water.absorb[0], sea).toVar()
    const scatter = mix(water.scatter[1], water.scatter[0], sea).toVar()
    const depth = level.add(lift).sub(bed).toVar()
    const speed = length(flow).toVar()
    const time = env.u.time

    const wide = rest.add(env.u.originNoise.xz).toVar()
    const n16 = noiseAt(wide.div(16)).toVar()
    const n256 = noiseAt(wide.div(256)).toVar()
    const ice = iceCover(rest, level.sub(bed), speed, exposure).toVar()
    const calm = smoothstep(0, 0.4, ice).oneMinus().toVar()

    // --- waves ---
    // How much water one pixel covers. On a skirt, that's the level water it stands for, not the wall itself.
    const ray = P.sub(eye)
    const landing = ray.xz.mul(level.sub(eye.y).div(abs(ray.y).lessThan(1e-3).select(float(1e-3), ray.y)))
    const dx = hanging.select(dFdx(landing), dFdx(rest)).toVar()
    const dy = hanging.select(dFdy(landing), dFdy(rest)).toVar()
    const swell = waves.light(rest, exposure.mul(calm), depth, dx, dy)
    const slope = swell.slope.toVar()
    const crest = swell.crest.toVar()
    const lost = swell.lost.toVar()

    const h = water.heading
    const turned = vec2(dot(rest, h), rest.y.mul(h.x).sub(rest.x.mul(h.y))).toVar()
    const back = (s: N) => vec2(s.x.mul(h.x).sub(s.y.mul(h.y)), s.x.mul(h.y).add(s.y.mul(h.x)))
    const pixel = max(length(dx), length(dy)).toVar()
    // Gusts darken patches of the surface with small waves and leave others smooth.
    const gust = n256.x.mul(0.6).add(n16.y.mul(0.25)).add(0.35)
    const windy = smoothstep(0, 11, env.u.wind.z).mul(0.9).add(0.06)
    const chop = windy
      .mul(exposure.mul(0.75).add(0.25))
      .mul(gust)
      .mul(smoothstep(0, 0.5, depth).mul(0.7).add(0.3))
      .toVar()
    const steepness = [0.26, 0.24, 0.17]
    const slid = (i: number) => turned.add(water.drift[i]).div(DRIFTS[i][0])
    steepness.forEach((share, i) => {
      const meters = DRIFTS[i][0]
      const s = pattern(slid(i)).xy.mul(255).sub(127.5).div(127)
      const amount = chop.mul(share)
      slope.addAssign(back(s).mul(amount).mul(calm))
      // Small copies of the texture have lost their steepest waves. Rougher shading stands in for them.
      const blur = saturate(pixel.div(meters / 40))
      lost.addAssign(amount.mul(amount).mul(0.1).mul(blur).mul(calm))
    })

    // --- currents ---
    const rapid = float(0).toVar()
    const froth = float(0).toVar()
    If(speed.greaterThan(0.04), () => {
      // Two copies slide with the current and take turns, so the pattern never stretches far.
      const beat = time.div(1.6).toVar()
      const at = wide.toVar()
      for (const k of [0, 0.5]) {
        const t = beat.add(k).fract()
        const weight = t.mul(2).sub(1).abs().oneMinus()
        const moved = at.sub(flow.mul(t.sub(0.5).mul(1.6))).add(k * 1.7)
        const s = pattern(moved.div(4))
        slope.addAssign(
          s.xy
            .mul(255)
            .sub(127.5)
            .div(127)
            .mul(weight)
            .mul(saturate(speed.div(3)).mul(0.5).add(0.05))
            .mul(calm),
        )
        froth.addAssign(pattern(moved.div(6)).z.mul(weight))
      }
      // Fast shallow water breaks white over the stones.
      rapid.assign(smoothstep(1.7, 4.6, speed.mul(smoothstep(2.5, 0.3, depth).mul(0.7).add(0.65)).add(n16.x.sub(0.5).mul(1.4))))
    })

    // --- rings and wakes ---
    const wake = float(0).toVar()
    const near = rest.sub(water.touch).abs()
    const inside = smoothstep(TOUCH_SIZE / 2, TOUCH_SIZE / 2 - 3, max(near.x, near.y)).mul(calm)
    If(inside.greaterThan(0), () => {
      const t = texture(p.touch, rest.add(env.u.originTile.xz).div(TOUCH_SIZE)).level(0)
      slope.addAssign(t.xy.mul(255).sub(128).div(127).mul(inside).mul(1.3))
      wake.assign(t.w.mul(inside))
    })

    // --- ice ---
    const solid = smoothstep(0.3, 0.6, ice).toVar()
    const n = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar()
    const skin = vec3(0).toVar()
    const cover = float(0).toVar()
    const cracks = float(0).toVar()
    If(ice.greaterThan(0.01), () => {
      // Cracks at two depths. The deeper ones shift as you move, which is what makes ice look thick.
      const down = V.xz.div(max(V.y, 0.25)).negate()
      const line = (deep: number, scale: number) => {
        const c = pattern(wide.add(down.mul(deep)).add(n16.xy.mul(1.5)).div(scale)).w
        return smoothstep(0.42, 0.85, c)
      }
      cracks.assign(line(0, 16).mul(0.55).add(line(0.14, 11).mul(0.35)).add(line(0.35, 23).mul(0.4)).mul(solid))
      const bubbles = smoothstep(0.62, 0.9, noiseAt(wide.add(down.mul(0.22)).div(8)).x).mul(0.35)
      const hoar = smoothstep(0.5, 0.78, n16.x.mul(0.5).add(noiseAt(wide.div(64)).y.mul(0.5))).mul(0.45)
      const edge = smoothstep(0.02, 0.3, ice).mul(smoothstep(0.62, 0.34, ice))
      const dusting = saturate(env.u.snow.mul(1.7).sub(0.25).add(n16.y.sub(0.5).mul(0.9)).add(n256.y.sub(0.5).mul(0.9)))
      const pressed = render.ground.sample(P).press
      cover.assign(
        max(
          saturate(cracks.mul(0.8).add(bubbles).add(hoar).add(edge.mul(0.8))).mul(solid.mul(0.75).add(0.25)),
          dusting.mul(pressed.mul(0.8).oneMinus()).mul(solid),
        ),
      )
      skin.assign(mix(vec3(0.5, 0.68, 0.76), vec3(0.83, 0.88, 0.95), max(dusting, hoar.mul(1.6)).min(1)))
      const bumps = vec2(n16.x.sub(0.5), n16.y.sub(0.5)).mul(0.05)
      n.assign(mix(n, normalize(vec3(bumps.x, 1, bumps.y)), solid).normalize())
    })

    // --- foam ---
    const surf = exposure.mul(water.power.add(0.12)).toVar()
    const foamAt = pattern(slid(3)).z
    const foamToo = pattern(slid(4)).z
    const lace = mix(mix(foamAt, foamToo, 0.42), froth, smoothstep(0.1, 0.6, speed)).toVar()
    // Rise of the bottom, meters per meter. Over a level shoal, depth says nothing about where waves break.
    const incline = max(abs(dFdx(bed)).div(max(length(dx), 1e-4)), abs(dFdy(bed)).div(max(length(dy), 1e-4)))
    const beach = smoothstep(0.004, 0.022, incline).toVar()
    // Lines of foam ride in as the bottom rises, and thin out behind. Far off they blur together.
    const line = sin(depth.mul(3.1).add(time.mul(0.75)).add(n16.x.mul(5)).add(n256.x.mul(14)))
    const rows = mix(smoothstep(0.15, 1, line), float(0.2), smoothstep(0.4, 2.5, pixel))
      .mul(smoothstep(1.7, 0.15, depth))
      .mul(saturate(surf.mul(2.2)))
      .mul(beach)
    const rim = smoothstep(0.16, 0.0, depth)
      .mul(saturate(surf.mul(1.6).add(speed.mul(0.25)).add(0.12)))
      .mul(max(beach, smoothstep(0.1, 0.5, speed)))
    // A gale tears the tops off smaller waves too, even near land.
    const gale = smoothstep(11, 22, env.u.wind.z)
    const breaking = smoothstep(mix(0.17, 0.05, gale), mix(0.42, 0.24, gale), crest.add(n16.y.sub(0.5).mul(0.16)))
      .mul(smoothstep(5.5, 13, env.u.wind.z))
      .mul(saturate(exposure.mul(gale.add(1))))
    // Too far to see single crests, whitecaps are flecks.
    const flecks = smoothstep(0.72, 0.8, noiseAt(slid(2)).y.add(n16.x.sub(0.5).mul(0.35)))
      .mul(smoothstep(8, 16, env.u.wind.z))
      .mul(exposure)
      .mul(smoothstep(300, 900, dist))
      .mul(0.4)
    const foamy = saturate(rows.mul(0.62).add(rim.mul(0.75)).add(breaking.mul(0.7)).add(rapid.mul(0.95)).add(wake.mul(0.9)).add(flecks))
      .mul(calm)
      .toVar()
    const fine = smoothstep(foamy.oneMinus(), foamy.oneMinus().add(0.22), lace)
    // Far away the lace blurs into an even veil.
    const foam = mix(fine.mul(saturate(foamy.mul(3))), foamy.mul(0.8), smoothstep(0.1, 0.6, pixel)).toVar()

    // Don't let a wave mirror what is below the horizon. A real one would reflect the next wave, which shows the sky.
    const up = n.toVar()
    const R = reflect(V.negate(), n)
    n.assign(normalize(normalize(vec3(R.x, max(R.y, 0.03), R.z)).add(V)))
    n.assign(above.select(n, up.negate()))
    const nView = cameraViewMatrix.mul(vec4(n, 0)).xyz.normalize().toVar()
    const facing = saturate(dot(n, V)).toVar()
    const flatView = cameraViewMatrix.mul(vec4(0, above.select(1, -1), 0, 0)).xyz

    const body = scatter.mul(waterLight(render)).toVar()
    const color = vec3(0).toVar()
    const thin = float(1).toVar()
    const viewZ = positionView.z.negate().toVar()

    If(above, () => {
      // --- looking down into it ---
      const behind = (at: N) => getViewPosition(at, seenDepth.sample(at).r, cameraProjectionMatrixInverse)
      const straight = behind(screenUV).toVar()
      const thick = length(straight.sub(positionView)).toVar()
      const bend = nView.xy
        .sub(flatView.xy)
        .mul(min(thick, 3).mul(0.42).div(max(viewZ, 1)))
        .mul(vec2(cameraProjectionMatrix.element(0).x, cameraProjectionMatrix.element(1).y.negate()))
        .mul(solid.mul(0.8).oneMinus())
      const at = clamp(screenUV.add(bend), 0.001, 0.999).toVar()
      const bottom = behind(at).toVar()
      // The bent ray may land on something in front of the water. Then look straight through instead.
      If(bottom.z.greaterThan(positionView.z), () => {
        at.assign(screenUV)
        bottom.assign(straight)
      })
      const path = length(bottom.sub(positionView)).toVar()
      const ground = cameraWorldMatrix.mul(vec4(bottom, 1)).xyz
      const column = max(P.y.sub(ground.y), 0).toVar()
      // Light crosses the water twice: down to the bottom, and back up to the eye.
      const T = exp(absorb.mul(path.add(column.mul(1.1))).negate()).toVar()
      const seen = seenColor.sample(at).rgb.toVar()
      const sunny = smoothstep(0.02, 0.2, column)
        .mul(exp(column.mul(-0.22)))
        .mul(smoothstep(140, 60, dist))
        .toVar()
      If(sunny.greaterThan(0.01), () => {
        const spot = ground.xz.add(env.u.originNoise.xz).add(env.u.keyDir.xz.div(max(env.u.keyDir.y, 0.2)).mul(column))
        const blur = column.mul(0.35)
        const a = pattern(spot.add(vec2(time.mul(0.23), time.mul(0.11))).div(4)).bias(blur).w
        const b = pattern(spot.add(vec2(time.mul(-0.17), time.mul(0.19))).div(5)).bias(blur).w
        const focus = min(a, b).mul(5.2)
        const share2 = sun.x
          .add(sun.y)
          .add(sun.z)
          .div(sun.x.add(sun.y).add(sun.z).add(env.u.ambient.x.add(env.u.ambient.y).add(env.u.ambient.z).mul(1.2)).max(1e-4))
        seen.mulAssign(focus.sub(0.72).mul(sunny).mul(share2).mul(0.85).add(1).max(0.25))
      })
      // Sun behind a wave shines through its thin top.
      const through = pow(saturate(dot(V.negate(), env.u.keyDir)), 3)
        .mul(saturate(crest.mul(2.4)))
        .mul(exposure)
      const glow = sun.mul(scatter.mul(0.6).add(vec3(0.004, 0.03, 0.026))).mul(through)
      color.assign(seen.mul(T).add(body.add(glow).mul(T.oneMinus())))
      // The very edge is too thin to reflect, which hides the line where water meets land.
      thin.assign(smoothstep(0, 0.07, min(path.mul(max(V.y, 0.15)), depth.add(0.02))))
      const F = pow(facing.oneMinus(), 5).mul(0.98).add(0.02).mul(thin)
      color.mulAssign(F.oneMinus())
      // Clear ice hides the bottom behind a milky blue.
      const milk = vec3(0.1, 0.25, 0.31).mul(waterLight(render))
      color.assign(mix(color, color.mul(0.45).add(milk), solid.mul(0.8)))
    }).Else(() => {
      // --- looking up from below ---
      const ray = refract(V.negate(), n, float(1.333)).toVar()
      const cosine = saturate(dot(n, V))
      // Past about 49 degrees the surface turns into a mirror of the deep.
      const window = smoothstep(0.655, 0.74, cosine).mul(solid.mul(0.75).oneMinus())
      const far = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(P.add(ray.mul(4000)), 1))).toVar()
      const at = far.xy.div(far.w).mul(vec2(0.5, -0.5)).add(0.5).toVar()
      const on = smoothstep(0.5, 0.44, max(abs(at.x.sub(0.5)), abs(at.y.sub(0.5)))).mul(far.w.greaterThan(0).select(1, 0))
      const outside = mix(skyLight(env, normalize(vec3(ray.x, max(ray.y, 0.02), ray.z))), seenColor.sample(clamp(at, 0.001, 0.999)).rgb, on)
      const deep = body.mul(0.55)
      color.assign(mix(deep, outside.mul(1.05), window))
      thin.assign(0)
    })

    const rough = clamp(sqrt(sqrt(lost.mul(2).add(0.00012))), 0.07, 0.62).toVar()
    rough.assign(mix(rough, mix(0.13, 0.42, cover), solid))
    const white = max(foam, cover).toVar()
    skin.assign(mix(skin, vec3(0.86, 0.9, 0.92), foam.div(max(white, 1e-3))))
    rough.assign(mix(rough, 0.75, white.mul(solid.mul(0.5).oneMinus())))
    return Shaded(
      vec4(color, white.oneMinus()),
      vec4(nView, rough),
      vec4(skin, white),
      vec4(thin.mul(white.mul(0.75).oneMinus()), above.select(1, 0), 0, 0),
    )
  })().toVar('waterShaded')

  const body = shaded.get('body')
  const shape = shaded.get('normal')
  const extra = shaded.get('extra')
  m.colorNode = vec4(shaded.get('skin').rgb, 1)
  m.normalNode = shape.xyz
  m.roughnessNode = shape.w
  m.specularIntensityNode = extra.x
  m.backdropNode = body.rgb
  m.backdropAlphaNode = body.w
  // One mirror can stand for one height. Other water nearby shows the sky and what's on screen.
  m.traits.mirror = {
    target: mirror.target,
    sample: (normal: N, rough: N) => {
      const s = mirror.sample(normal, rough)
      const same = smoothstep(0.7, 0.3, abs(level.sub(water.mirrorLevel)))
      return vec4(s.rgb, s.a.mul(same).mul(extra.y))
    },
  } as unknown as PlanarReflection
  m.finish = (lit) =>
    Fn(() => {
      const rgb = lit.rgb.toVar()
      If(extra.y.greaterThan(0.5), () => {
        rgb.assign(aerialPerspective(env, rgb, positionWorld, eye))
      }).Else(() => {
        rgb.assign(throughWater(rgb, length(positionWorld.sub(eye)), water.underAbsorb, water.underScatter.mul(waterLight(render))))
      })
      return vec4(rgb, 1)
    })()
  return m
}
