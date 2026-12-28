import {
  type Environment,
  type InstanceContext,
  instanceInfo,
  instanceTint,
  lightThroughLeaves,
  noiseAt,
  type PlaceVertex,
  pastWind,
  SurfaceMaterial,
  windAt,
} from '@gf/render'
import {
  attribute,
  cameraPosition,
  cameraWorldMatrix,
  cross,
  float,
  max,
  mix,
  type N,
  normalGeometry,
  normalViewGeometry,
  positionGeometry,
  positionWorld,
  smoothstep,
  storage,
  texture,
  transformNormalToView,
  uint,
  uniformTexture,
  unpackSnorm4x8,
  unpackUnorm4x8,
  uv,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { foliagePage } from './atlas.ts'
import { barkTexture } from './bark.ts'
import { PER_METER } from './depth.ts'
import { LOOK_ROWS, LookTable } from './look-table.ts'
import { foliageTexture, LEAF_CUTOFF } from './paint.ts'

const SNOW = vec3(0.74, 0.79, 0.86)
const TAU = Math.PI * 2

/**
 * How far a point on a plant has moved, in world axes and meters. The trunk
 * leans and rocks slowly, branches ride on that at their own pace, and a gust
 * passing over the land reaches each plant when it gets there.
 */
export function plantWind(env: Environment, i: InstanceContext, flex: N, motion: N): N {
  const past = pastWind(env)
  const t = i.before ? past.time : env.u.time
  const w = windAt(env, i.root, i.before).toVar()
  const speed = w.xy.length().toVar()
  const dir = w.xy.div(max(speed, 1e-3))
  const k = speed.mul(0.1).mul(motion.w)
  // Small plants move faster than big ones, and no two keep time.
  const quick = i.seed.mul(0.4).add(0.8)
  const own = i.seed.mul(TAU)
  const rock = t.mul(motion.x).mul(quick).add(own).sin()
  const cross1 = t.mul(motion.x).mul(quick).mul(0.73).add(own.mul(1.7)).sin()
  const lean = flex.x.mul(k)
  const trunk = dir.mul(lean.mul(rock.mul(0.32).add(0.68))).add(vec2(dir.y.negate(), dir.x).mul(lean).mul(cross1).mul(0.24))
  const p = flex.z.mul(TAU).add(own)
  const b = t.mul(motion.y).mul(quick)
  const s1 = b.add(p).sin()
  const s2 = b.mul(1.37).add(p.mul(2.3)).sin()
  const amp = flex.y.mul(k).mul(w.z.mul(0.9).add(0.35))
  const drop = lean.mul(lean).div(max(i.scale.mul(24), 1))
  return vec3(
    trunk.x.add(dir.x.mul(s1).add(dir.y.mul(s2).mul(0.6)).mul(amp)),
    s2.mul(amp).mul(0.6).sub(drop),
    trunk.y.add(dir.y.mul(s1).sub(dir.x.mul(s2).mul(0.6)).mul(amp)),
  )
}

/** The number of the look a triangle wears. */
const wears: N = varyingProperty('uint', 'gfWears')
/** The first of a look's rows for each part of it. */
const LEAF_A = 0
const LEAF_B = 4
const WOOD = 8
const MOTION = 12

/** Returns a function that reads one row of a look, in either stage. */
function lookReader(env: Environment) {
  const table = looksOf(env)
  const rows: N = (storage(table.buffer, 'vec4').toReadOnly() as N).setPBO(true).onFrameUpdate(() => {
    table.sync()
  })
  return (look: N, row: number): N => rows.element(look.mul(LOOK_ROWS).add(row)).toVar()
}

const leafShade: N = varyingProperty('vec4', 'gfLeafShade')
const plantUp: N = varyingProperty('vec3', 'gfPlantUp')
/** Share of the sunlight that reaches a leaf, how squarely it faces the sun, and how much of the sky's light comes down to it. */
const leafSun: N = varyingProperty('vec3', 'gfLeafSun')

const placeWood =
  (env: Environment, read: ReturnType<typeof lookReader>): PlaceVertex =>
  (i) => {
    const flex = attribute('gfFlex', 'vec4')
    const look = attribute('gfLook', 'uint')
    wears.assign(look)
    const n = i.turn(normalGeometry).toVar()
    plantUp.assign(vec3(n.y, positionGeometry.y, flex.w))
    return {
      position: i
        .turn(positionGeometry)
        .mul(i.scale)
        .add(plantWind(env, i, flex, read(look, MOTION)).mul(i.scale)),
      normal: n,
    }
  }

/** One of the five numbers `bakeDepth` packed, 0..1. Squared, it's a share of light. */
const way = (depth: N, k: number): N =>
  depth
    .shiftRight(uint(k * 6))
    .bitAnd(uint(63))
    .toFloat()
    .div(63)

/** Share of the sunlight that reaches the corner of a card through the foliage in front of it. `bakeDepth` measured it from five sides. */
function sunThrough(env: Environment, i: InstanceContext, depth: N, corner: N): N {
  const sun = env.u.keyDir
  const from = vec3(sun.dot(i.turn(vec3(1, 0, 0))), sun.dot(i.turn(vec3(0, 1, 0))), sun.dot(i.turn(vec3(0, 0, 1))))
    .normalize()
    .toVar()
  const to = (k: number) => way(depth, k)
  const root = vec3(from.x.greaterThan(0).select(to(0), to(1)), to(4), from.z.greaterThan(0).select(to(2), to(3))).toVar()
  // A corner that sticks out toward the sun has less in front of it than the middle of its card.
  const nearer = sun.dot(corner).div(i.scale).mul(PER_METER).exp()
  return from.mul(from).dot(root.mul(root)).mul(nearer).min(1)
}

/** Where the sunray through a leaf crosses a height that neighboring trees share, and how wide the gaps are there. Only shadows know. */
const ray: N = varyingProperty('vec3', 'gfRay')

/**
 * True in the gaps of a roof of leaves. They line up along the sun's rays
 * through every layer and from tree to tree, so flecks of sun reach the ground
 * and shafts of light hang in the haze. Chance alone would close them all.
 */
function sunGap(env: Environment): N {
  const { time } = env.u
  const at = ray.xy
  const sway = vec2(time.mul(0.9).add(at.y.mul(0.07)).sin(), time.mul(0.7).add(at.x.mul(0.07)).cos()).mul(0.1)
  const p = at.add(sway)
  // Spots up to 70 cm across, and small ones between them.
  return noiseAt(p.div(16))
    .z.lessThan(ray.z)
    .or(noiseAt(p.div(6.4)).z.lessThan(ray.z))
}

const placeLeaves =
  (env: Environment, read: ReturnType<typeof lookReader>): PlaceVertex =>
  (i) => {
    const flex = attribute('gfFlex', 'vec4')
    const card = attribute('gfCard', 'vec4')
    const bits = attribute('gfBits', 'uvec4')
    wears.assign(bits.z)
    const motion = read(bits.z, MOTION)
    const n = i.turn(normalGeometry).toVar()
    const center = i.turn(positionGeometry).mul(i.scale).toVar()
    const lock = unpackSnorm4x8(bits.x).toVar()
    const t = i.before ? pastWind(env).time : env.u.time
    const gust = windAt(env, i.root, i.before).toVar()
    const lively = gust.xy.length().mul(0.1).mul(gust.z.mul(0.8).add(0.4)).mul(card.w)
    const p = flex.z
      .mul(TAU * 3)
      .add(i.seed.mul(17))
      .add(positionGeometry.dot(vec3(1.7, 2.3, 1.1)))
    const flutter = t.mul(motion.z).add(p).sin().mul(lively).toVar()

    const toEye = cameraPosition.sub(i.root.add(center)).normalize()
    const face = mix(n, toEye, card.z)
      .add(vec3(0, 1e-3, 0))
      .normalize()
      .toVar()
    const screenUp = cameraWorldMatrix.element(1).xyz
    const up0 = mix(screenUp, i.turn(lock.xyz), lock.w)
    // Push the up direction about as leaves shake, which rolls the card.
    const right0 = cross(up0, face).normalize()
    const up1 = up0.add(right0.mul(flutter.mul(0.6)))
    const right = cross(up1, face).normalize().toVar()
    const up = mix(cross(face, right), i.turn(lock.xyz), lock.w).normalize()
    const corner = right.mul(card.x).add(up.mul(card.y)).mul(i.scale)

    leafShade.assign(unpackUnorm4x8(bits.y))
    if (!i.before) leafSun.assign(vec3(sunThrough(env, i, bits.w, corner), n.dot(env.u.keyDir), way(bits.w, 4)))
    // How far above the middle of its card a point sits, so snow rests on top.
    plantUp.assign(vec3(n.y, positionGeometry.y, corner.y.div(max(i.scale.mul(card.xy.length()), 1e-3))))
    if (i.shadow) {
      const sun = env.u.keyDir
      const at = i.root.add(center).add(corner)
      // Trees up and down a slope share a height as far as they can. A single one for the whole world would let the flecks race along as the sun moves.
      const height = i.root.y.div(32).floor().mul(32).add(25)
      const p = at.xz.sub(sun.xz.div(max(sun.y, 0.25)).mul(at.y.sub(height))).add(env.u.originTile.xz)
      // Some places are sunnier than others: from none of the sun to half, and a fifth on average.
      // The noise has to be smooth, or each layer of leaves would open a little differently and close the gaps of the last.
      ray.assign(vec3(p, smoothstep(0.36, 0.68, noiseAt(p.div(64), 4).x).mul(0.35)))
    }
    const still = n.mul(flutter.mul(0.09)).mul(i.scale)
    return {
      position: center
        .add(corner)
        .add(still)
        .add(plantWind(env, i, flex, motion).mul(i.scale)),
      normal: n,
    }
  }

const shared = new WeakMap<Environment, { wood?: SurfaceMaterial; leaves?: SurfaceMaterial; looks?: LookTable }>()
const sharedFor = (env: Environment) => {
  let s = shared.get(env)
  if (!s) shared.set(env, (s = {}))
  return s
}

/** The colors of every plant drawn in an environment. */
export function looksOf(env: Environment): LookTable {
  const s = sharedFor(env)
  s.looks ??= new LookTable()
  return s.looks
}

/** Bark for every trunk, log, and stump. The vertex attribute `gfLook` says which row of `looksOf` colors it. */
export function woodMaterial(env: Environment): SurfaceMaterial {
  const s = sharedFor(env)
  s.wood ??= makeWood(env)
  return s.wood
}

/** Foliage for every plant. The third number of the vertex attribute `gfBits` says which row of `looksOf` colors it, and `mesh.userData.foliage` which page it's painted on. */
export function leafMaterial(env: Environment): SurfaceMaterial {
  const s = sharedFor(env)
  s.leaves ??= makeLeaves(env)
  return s.leaves
}

/** Fire: a plant's `state` from 0 to 1 burns it away from the leaves in, leaving charcoal. Returns how charred a spot is and its ember glow. */
function burning(state: N, spread: N): { char: N; glow: N } {
  const front = state.mul(1.25).sub(spread.mul(0.8)).toVar()
  const char = smoothstep(0, 0.2, front)
  const glow = smoothstep(0, 0.06, front)
    .mul(smoothstep(0.3, 0.1, front))
    .mul(smoothstep(1, 0.9, state))
  return { char, glow }
}

function makeWood(env: Environment): SurfaceMaterial {
  const m = new SurfaceMaterial({ roughness: 0.92, traits: { rim: 0.2, wrap: 0.12 } }) as any
  m.name = 'flora wood'
  const read = lookReader(env)
  const [dark, light, moss, cut] = [0, 1, 2, 3].map((k) => read(wears, WOOD + k))
  const at = uv()
  const isCut = at.x.greaterThan(50).select(1, 0).toVar()
  const bark = texture(barkTexture(), at).depth(dark.w).toVar()
  const seed = instanceInfo.z

  // Sawn wood: rings around the middle, with a darker rim where the bark was.
  const ring = at.sub(100).length()
  const rings = ring
    .mul(46)
    .add(noiseAt(at.div(1.7)).x.mul(5))
    .sin()
    .mul(0.5)
    .add(0.5)
  const sawn = cut.rgb.mul(rings.mul(0.28).add(0.74)).mul(mix(1, 0.45, smoothstep(0.42, 0.5, ring)))

  const broad = noiseAt(vec2(at.x.mul(0.21), at.y.mul(0.17)).add(seed)).x
  const tone = bark.x.mul(0.78).add(broad.sub(0.5).mul(0.5)).add(0.11)
  let c = mix(dark.rgb, light.rgb, tone.clamp(0, 1))
  // Lichen gives gray bark its color variety.
  const lichen = smoothstep(0.6, 0.78, noiseAt(vec2(at.x.mul(0.5), at.y.mul(0.43)).add(seed.mul(3))).y)
  c = mix(c, c.mul(0.55).add(vec3(0.16, 0.2, 0.14)), lichen.mul(light.w).mul(0.5))
  const height = plantUp.y
  const low = smoothstep(1.5, 0, height)
    .mul(0.4)
    .add(smoothstep(0.1, 0.85, plantUp.x).mul(0.8))
  const growth = smoothstep(0.92, 1.26, low.add(broad).add(bark.w.mul(0.3)).add(light.w.mul(0.7)).sub(0.45)).mul(
    light.w.greaterThan(0.01).select(1, 0),
  )
  c = mix(c, moss.rgb.mul(bark.w.mul(0.6).add(0.6)), growth.mul(0.9))
  c = mix(c, sawn, isCut)
  c = c.mul(plantUp.z.mul(0.65).add(0.35))

  const s = burning(instanceTint.w, height.mul(0.06).oneMinus().clamp(0, 1).mul(0.5).add(broad.mul(0.5)))
  c = mix(c, vec3(0.018, 0.016, 0.017).mul(bark.x.add(0.5)), s.char)
  const wet = env.u.wetness
  c = c.mul(mix(1, 0.62, wet))
  const cover = env.u.snow.add(moss.w).clamp(0, 1)
  const snow = smoothstep(1.1, 1.32, plantUp.x.add(cover.mul(0.75)).add(bark.w.mul(0.12)).add(broad.mul(0.12)))
    .mul(smoothstep(0, 0.12, cover))
    .toVar()
  c = mix(c, SNOW, snow)
  m.colorNode = c.mul(instanceTint.rgb)
  m.roughnessNode = mix(0.95, 0.55, wet.mul(0.8)).sub(snow.mul(0.2))
  m.emissiveNode = vec3(1, 0.22, 0.03)
    .mul(s.glow.mul(bark.x.oneMinus().add(0.2)).mul(5))
    .mul(env.u.display)

  // Relief from the bark, in the plane of the surface.
  const nxy = vec2(bark.y, bark.z).mul(2).sub(1).mul(cut.w).mul(isCut.oneMinus()).mul(snow.oneMinus())
  const n = normalViewGeometry
  const q0 = positionWorld.dFdx()
  const q1 = positionWorld.dFdy()
  const st0 = at.dFdx()
  const st1 = at.dFdy()
  const g = q0.mul(st1.y).sub(q1.mul(st0.y))
  const b = q1.mul(st0.x).sub(q0.mul(st1.x))
  const scale = max(g.dot(g), b.dot(b)).add(1e-12).inverseSqrt()
  const world = g.mul(nxy.x).add(b.mul(nxy.y)).mul(scale)
  m.normalNode = n.add(transformNormalToView(world.add(vec3(0, 1e-6, 0))).mul(world.length())).normalize()
  m.userData.place = placeWood(env, read)
  m.userData.window = true
  return m
}

/** Stands in for a page while the shader is built. Only its format matters. */
const blank = foliageTexture([{ data: new Uint8Array(4), width: 1, height: 1 }])

function makeLeaves(env: Environment): SurfaceMaterial {
  const read = lookReader(env)
  const A = [0, 1, 2, 3].map((k) => read(wears, LEAF_A + k))
  const B = [0, 1, 2, 3].map((k) => read(wears, LEAF_B + k))
  const page: N = uniformTexture(blank).onObjectUpdate(({ object }: any) => foliagePage(object.userData.foliage ?? 0).texture)
  const tex = page.sample(uv()).toVar()
  const seed = instanceInfo.z
  const light = leafShade.x
  const hue = leafShade.y
  const extra = B[3]

  // Where between the plant's two palettes this clump falls.
  const v = seed.mul(1.15).add(hue.sub(0.5).mul(0.5)).sub(0.08).clamp(0, 1).toVar()
  const [shade, base, bright] = [0, 1, 2].map((k): N => mix(A[k].rgb, B[k].rgb, v))
  const value = light.mul(0.72).add(tex.x.sub(0.5).mul(0.62)).add(0.14).toVar()
  let c = mix(mix(shade, base, smoothstep(0, 0.52, value)), bright, smoothstep(0.46, 1, value))
  // On plants with petals, an instance's tint colors those and leaves the green alone.
  const petals = A[3]
  const onPetal = smoothstep(0.3, 0.7, tex.z.mul(extra.z.oneMinus())).toVar()
  const petal = petals.rgb.mul(mix(vec3(1), instanceTint.rgb, petals.w)).toVar()
  const tint = mix(instanceTint.rgb, vec3(1), petals.w)
  c = mix(c, petal.mul(tex.x.mul(0.7).add(0.5)), onPetal)
  // Leaves deep in a clump sit in the shade of the ones in front.
  c = c.mul(tex.y.mul(0.5).add(0.5)).mul(leafShade.w.mul(0.5).add(0.5))

  const burn = burning(instanceTint.w, hue.mul(0.6).add(tex.x.mul(0.4)))
  c = mix(c, vec3(0.02, 0.017, 0.015), burn.char)

  const cover = env.u.snow.add(extra.x).clamp(0, 1)
  const heap = plantUp.z.mul(0.6).add(tex.x.sub(0.5).mul(0.55)).add(leafShade.z.sub(0.5).mul(0.9)).add(plantUp.x.mul(0.35))
  const level = mix(1.15, 0.06, cover)
  // Twigs hold little until it has snowed for long. Before that, dark trees stand on white ground.
  const onTwigs = tex.z.mul(smoothstep(0.3, 1, cover))
  const snow = mix(smoothstep(level, level.add(0.16), heap), onTwigs, extra.z)
    .mul(smoothstep(0, 0.1, cover))
    .toVar()
  c = mix(c, SNOW.mul(tex.y.mul(0.25).add(0.75)), snow)

  c = c.mul(tint)

  const wrap = 0.42
  const thin = extra.y.sqrt().mul(1.1).mul(snow.oneMinus()).mul(burn.char.oneMinus())
  // From below, a leaf shows the light that fell on it from above. That makes the roof of a wood its brightest part, with trunks dark against it.
  const below = smoothstep(0.1, -0.55, cameraPosition.sub(positionWorld).normalize().y)
  const lit = mix(mix(base, bright, tex.x.mul(0.8)), petal, onPetal)
    .mul(tex.y.mul(0.4).add(0.6))
    .mul(tint)
  const skylight = lit
    .mul(vec3(3.4, 2.9, 1.7))
    .mul(leafSun.z.mul(0.8).add(0.2))
    .mul(below)
    .mul(thin)
  const m = new SurfaceMaterial({
    roughness: 0.8,
    side: THREE.DoubleSide,
    alphaTest: LEAF_CUTOFF,
    traits: { rim: 0.12, wrap, translucency: lightThroughLeaves(c, leafSun.y, leafSun.x.mul(thin), wrap), skylight },
  }) as any
  m.name = 'flora leaves'
  // Burning strips a tree clump by clump.
  const left = instanceTint.w.mul(1.35).sub(0.25)
  const gone = hue.mul(0.55).add(tex.x.mul(0.45)).lessThan(left)
  const alpha = gone.select(0, tex.w)
  m.colorNode = vec4(c, alpha)
  m.userData.alpha = (shadow: boolean) => (shadow ? sunGap(env).select(0, alpha) : alpha)
  m.emissiveNode = vec3(1, 0.3, 0.05).mul(burn.glow.mul(3)).mul(env.u.display)
  m.specularIntensityNode = float(0.35)
  m.normalNode = normalViewGeometry
  // Judge shadows from slightly nearer the sun, so a leaf isn't speckled by its own neighbors and only big masses cast.
  m.receivedShadowPositionNode = positionWorld.add(env.u.keyDir.mul(0.55))
  m.userData.place = placeLeaves(env, read)
  m.userData.window = true
  return m
}
