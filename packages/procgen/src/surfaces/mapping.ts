import type { Environment, SurfaceMapStack, SurfaceMaps, SurfaceMaterial } from '@gf/render'
import { noiseAt, ORIGIN_TILE } from '@gf/render'
import {
  attribute,
  Break,
  cameraViewMatrix,
  cameraWorldMatrix,
  cross,
  dFdx,
  dFdy,
  dot,
  Fn,
  float,
  If,
  Loop,
  mix,
  modelWorldMatrix,
  type N,
  normalGeometry,
  normalize,
  normalLocal,
  normalView,
  normalWorldGeometry,
  positionGeometry,
  positionLocal,
  positionView,
  positionViewDirection,
  positionWorld,
  saturate,
  smoothstep,
  TBNViewMatrix,
  texture,
  uniformArray,
  uv,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'

export interface MapOptions {
  /**
   * How the textures wrap the shape.
   *   `uv`         the mesh's own coordinates, which procgen lays out in meters
   *   `world`      straight down onto the ground
   *   `triplanar`  from three sides at once, for shapes without good coordinates
   */
  mapping?: 'uv' | 'world' | 'triplanar'
  /** For triplanar: stay fixed to the world, or move with the object. Default `world`. */
  space?: 'world' | 'local'
  /** Larger numbers stretch the pattern. World mappings round it a little, so the pattern fits the world's grid. */
  scale?: number
  /** Multiplies the color. A hex string or a node. */
  tint?: string | N
  normalStrength?: number
  /** Hides tiling. `macro` adds broad color drift and is nearly free; `full` also reshuffles the pattern for twice the texture reads. */
  breakup?: 'none' | 'macro' | 'full'
  /** Makes flat surfaces look deep when seen at an angle. `true`, or a multiple of the surface's relief as a number or node. For `uv` mapping, without a `full` breakup. */
  parallax?: boolean | number | N
  /** Moves vertices by the height map. `true`, or a multiple of the relief as a number or node. The mesh needs enough vertices. */
  displacement?: boolean | number | N
  /** Collects snow on upward faces when it snows. A number is a fixed amount. */
  snow?: boolean | number
  /** Darkens and shines when the world is wet. */
  wet?: boolean
  /** Rubs edges bright, 0..1. Needs geometry with a `shade` attribute, as the builder makes. */
  wear?: number
  /** Use the builder's baked edge, occlusion, and variation data. */
  shade?: boolean
  /** Needed for world mapping, snow, and wetness. `surfaces.apply` fills it in. */
  env?: Environment
}

/**
 * Meters per repeat of the noises laid over the world. When the render origin
 * moves, shader positions jump by ORIGIN_TILE, so a pattern stays put only if
 * it repeats a whole number of times in that distance.
 */
export const worldNoise = { drift: 64, mottle: 16, snow: 4 }

/** Meters per repeat of a texture laid over the world: the closest size to `meters` that fits ORIGIN_TILE a whole number of times. */
export const worldRepeat = (meters: number): number => ORIGIN_TILE / Math.max(1, Math.round(ORIGIN_TILE / meters))

/** Meters per repeat of the noise that reshuffles a texture: a power of two about six times the size of the texture. */
export const shuffleRepeat = (meters: number): number => Math.min(ORIGIN_TILE, 2 ** Math.round(Math.log2(meters * 6)))

/** One material's textures, or a layer of a stack picked per vertex or pixel. */
export type MapSource = SurfaceMaps | { stack: SurfaceMapStack; layer: N }

interface Tap {
  albedo: N
  /** Slope of the height map along U and V. */
  slope: N
  orm: N
}

/**
 * Dress a `SurfaceMaterial` in a set of textures. It sets color, normal,
 * roughness, metalness, and occlusion nodes; anything you set afterward wins.
 */
export function applyMaps(material: SurfaceMaterial, source: MapSource, o: MapOptions = {}): SurfaceMaterial {
  const { mapping = 'uv', space = 'world', scale = 1, normalStrength = 1, shade = false, env } = o
  const breakup = o.breakup ?? (mapping === 'uv' ? 'none' : 'macro')
  const inWorld = mapping === 'world' || (mapping === 'triplanar' && space === 'world')
  if ((inWorld || o.snow || o.wet) && !env)
    throw new Error('applyMaps needs `env` for world mapping, snow, and wetness. Use surfaces.apply(...), or pass render.environment.')
  if (o.parallax && (mapping !== 'uv' || breakup === 'full'))
    throw new Error(
      "Parallax follows the mesh's own coordinates. Use it with mapping 'uv' and breakup 'none' or 'macro', or use displacement.",
    )

  const read = reader(source)
  /** Meters per repeat. */
  const tile = read.sized((size) => (inWorld ? worldRepeat(size * scale) : size * scale))
  const st = (p: N) => p.div(tile)
  const region = breakup === 'full' ? read.sized((size) => shuffleRepeat(size * scale)) : null
  const slopeOf = (n: N) => {
    const t = n.xy.mul(2).sub(1)
    return t.div(n.z.mul(2).sub(1).max(0.2)).mul(normalStrength)
  }

  // Coordinates that stay fixed to the ground even when the render origin moves.
  const worldPos = env ? positionWorld.add(vec3(env.u.originTile.x, 0, env.u.originTile.z)) : positionWorld
  /** Reads through the reshuffle, which slides the pattern by a different amount in each soft-edged region and fades between two of them. */
  const shuffle = (p: N, level?: number) => {
    const pick = noiseAt(p.div(region), level).x.mul(8)
    const a = pick.floor()
    const t = smoothstep(0.25, 0.75, pick.fract())
    const shift = (i: N) => vec2(i.mul(0.7548776662).fract(), i.mul(0.5698402909).fract())
    const [pa, pb] = [a, a.add(1)].map((i) => st(p).add(shift(i)))
    return (f: (at: N) => N): N => mix(f(pa), f(pb), t)
  }
  const tap = (p: N): Tap => {
    const at = st(p)
    if (!region) return { albedo: read.albedo(at), slope: slopeOf(read.normal(at)), orm: read.orm(at) }
    const [dx, dy] = [dFdx(at), dFdy(at)]
    const both = shuffle(p)
    const [albedo, normal, orm] = [read.albedo, read.normal, read.orm].map((r) => both((q) => r(q, dx, dy)))
    return { albedo, slope: slopeOf(normal), orm }
  }

  let albedo: N
  let orm: N
  /** View-space normal. */
  let normal: N
  if (mapping === 'uv') {
    let at: N = uv()
    if (o.parallax) at = parallaxUv(at, read, tile, o.parallax === true ? 1 : o.parallax)
    const s = tap(at)
    albedo = s.albedo
    orm = s.orm
    normal = normalize(TBNViewMatrix.mul(vec3(s.slope, 1)))
  } else if (mapping === 'world') {
    const s = tap(worldPos.xz)
    albedo = s.albedo
    orm = s.orm
    normal = tiltWorld(vec3(s.slope.x, 0, s.slope.y))
  } else {
    const p = space === 'world' ? worldPos : positionGeometry
    const n = space === 'world' ? normalWorldGeometry : normalGeometry
    const w = n.abs().pow(vec3(5)).toVar()
    const share = w.div(w.x.add(w.y).add(w.z))
    const [x, y, z] = [tap(p.zy), tap(p.xz), tap(p.xy)]
    const blend = (k: 'albedo' | 'orm') => x[k].mul(share.x).add(y[k].mul(share.y)).add(z[k].mul(share.z))
    albedo = blend('albedo')
    orm = blend('orm')
    const lean = vec3(0, x.slope.y, x.slope.x)
      .mul(share.x)
      .add(vec3(y.slope.x, 0, y.slope.y).mul(share.y))
      .add(vec3(z.slope.x, z.slope.y, 0).mul(share.z))
    normal = space === 'world' ? tiltWorld(lean) : tiltLocal(lean)
  }

  let color: N = albedo.rgb
  let ao: N = orm.r
  let rough: N = orm.g
  let metal: N = orm.b
  if (o.tint !== undefined) color = color.mul(typeof o.tint === 'string' ? vec3(...new THREE.Color(o.tint).toArray()) : o.tint)
  if (breakup !== 'none') {
    const p = inWorld ? worldPos.xz : uv()
    const broad = noiseAt(p.div(worldNoise.drift))
      .x.sub(0.5)
      .add(noiseAt(p.div(worldNoise.mottle)).y.sub(0.5).mul(0.6))
      .toVar()
    color = color.mul(vec3(1.0, 0.97, 0.9).mul(broad).mul(0.55).add(1))
  }
  if (shade) {
    // x: open to the sky, y: worn edge, z: random per part.
    const s = attribute('shade', 'vec4')
    ao = ao.mul(s.x)
    const dye = attribute('tint', 'vec4').rgb
    color = color
      .mul(dye.mul(dye))
      .mul(s.x.mul(0.45).add(0.55))
      .mul(mix(vec3(0.84, 0.88, 0.98), vec3(1.14, 1.08, 0.98), s.z))
    if (o.wear) {
      const scuff = noiseAt((mapping === 'uv' ? uv() : positionGeometry.xy.add(positionGeometry.z)).mul(1.7)).x
      const worn = saturate(
        smoothstep(0.75 - o.wear * 0.5, 1.15 - o.wear * 0.5, s.y.mul(0.75).add(scuff.mul(0.6)).add(orm.a.mul(0.12))),
      ).mul(s.y)
      color = mix(color, color.mul(1.5).add(0.035), worn.mul(0.75))
      rough = mix(rough, mix(rough.mul(0.75), rough.mul(0.55), metal), worn)
    }
  }
  if (o.wet && env) {
    const soaked = env.u.wetness.mul(metal.oneMinus())
    color = color.mul(mix(float(1), float(0.55), soaked))
    rough = mix(rough, rough.mul(0.35), soaked)
  }
  if (o.snow && env) {
    const amount = o.snow === true ? env.u.snow : float(o.snow)
    const up = smoothstep(0.3, 0.85, normal.transformDirection(cameraWorldMatrix).y)
    const settle = up
      .mul(0.72)
      .add(orm.a.mul(0.12))
      .add(noiseAt(worldPos.xz.div(worldNoise.snow)).x.mul(0.3))
    const line = amount.mul(1.15).oneMinus()
    const cover = smoothstep(line, line.add(0.3), settle)
      .mul(up)
      .mul(smoothstep(0, 0.06, amount))
      .toVar()
    color = mix(color, vec3(0.86, 0.91, 0.97), cover)
    rough = mix(rough, float(0.7), cover)
    metal = metal.mul(cover.oneMinus())
    normal = normalize(mix(normal, normalView, cover.mul(0.7)))
  }

  if (o.displacement) {
    const k = o.displacement === true ? 1 : o.displacement
    const at =
      mapping === 'uv'
        ? uv()
        : mapping === 'world'
          ? modelWorldMatrix.mul(vec4(positionLocal, 1)).xz.add(env ? env.u.originTile.xz : vec2(0))
          : positionLocal.xz
    const height = (q: N) => read.orm(q, undefined, undefined, 1).a
    const h = region ? shuffle(at, 0)(height) : height(st(at))
    material.positionNode = positionLocal.add(normalLocal.mul(h.sub(0.5).mul(read.relief).mul(scale).mul(k)))
  }
  material.colorNode = vec4(color, albedo.a)
  material.normalNode = normal
  material.roughnessNode = rough
  material.metalnessNode = metal
  material.aoNode = ao
  return material
}

/** Lean the world-space normal by a height-map slope, and return it in view space. */
function tiltWorld(lean: N): N {
  const n = normalWorldGeometry
  return normalize(n.add(lean.sub(n.mul(dot(n, lean))))).transformDirection(cameraViewMatrix)
}

/** The same for a slope given in the mesh's own space. Uses screen derivatives, so it also works on skinned and instanced meshes. */
function tiltLocal(lean: N): N {
  const [px, py] = [dFdx(positionGeometry), dFdy(positionGeometry)]
  const [vx, vy] = [dFdx(positionView), dFdy(positionView)]
  const [r1, r2] = [cross(vy, normalView), cross(normalView, vx)]
  const det = dot(vx, r1)
  const pull = r1
    .mul(dot(lean, px))
    .add(r2.mul(dot(lean, py)))
    .mul(det.sign())
  return normalize(normalView.mul(det.abs()).add(pull))
}

interface Reader {
  /** A number worked out from the texture's size in meters. */
  sized: (f: (size: number) => number) => N
  relief: N
  albedo: Read
  normal: Read
  orm: Read
}
type Read = (at: N, dx?: N, dy?: N, level?: number) => N

function reader(source: MapSource): Reader {
  const from =
    (tex: THREE.Texture, layer?: N): Read =>
    (at, dx, dy, level) => {
      let t = texture(tex, at)
      if (layer !== undefined) t = t.depth(layer)
      if (dx !== undefined) t = t.grad(dx, dy)
      if (level !== undefined) t = t.level(level)
      return t
    }
  if ('stack' in source) {
    const { stack, layer } = source
    return {
      sized: (f) => perLayer(stack.sizes, 1, f).element(layer),
      relief: stackUniforms(stack).reliefs.element(layer),
      albedo: from(stack.albedo, layer),
      normal: from(stack.normal, layer),
      orm: from(stack.orm, layer),
    }
  }
  return {
    sized: (f) => float(f(source.size)),
    relief: float(source.relief),
    albedo: from(source.albedo),
    normal: from(source.normal),
    orm: from(source.orm),
  }
}

/** One number per layer in a form shaders can index. Kept up to date, since a shared stack grows. */
function perLayer(values: number[], fill: number, f = (v: number) => v): N {
  const node = uniformArray(new Array(128).fill(f(fill)), 'float')
  return node.onUpdate(() => {
    for (let i = 0; i < values.length; i++) node.array[i] = f(values[i])
  }, 'render')
}

const live = new WeakMap<SurfaceMapStack, { sizes: N; reliefs: N }>()
/** Meters per repeat and relief of each layer in a stack. */
export function stackUniforms(stack: SurfaceMapStack): { sizes: N; reliefs: N } {
  let u = live.get(stack)
  if (!u) {
    u = { sizes: perLayer(stack.sizes, 1), reliefs: perLayer(stack.reliefs, 0.01) }
    live.set(stack, u)
  }
  return u
}

const PARALLAX_STEPS = 28

/**
 * Follow the view ray into the height map and return where it lands, so
 * bricks and stones hide what's behind them. `size` is meters per repeat.
 */
function parallaxUv(at: N, read: Reader, size: N, depthScale: number | N): N {
  return Fn(() => {
    const base = at.div(size).toVar()
    const dx = dFdx(base).toVar()
    const dy = dFdy(base).toVar()
    const v = normalize(positionViewDirection.mul(TBNViewMatrix)).toVar()
    // Glancing views need finer steps. Past a few meters nobody can tell, so fade it out.
    const steps = mix(float(PARALLAX_STEPS), float(10), saturate(v.z)).floor().toVar()
    const near = smoothstep(30, 16, positionView.length())
    const depth = read.relief.mul(depthScale).div(size).mul(near)
    const step = v.xy.div(v.z.max(0.2)).mul(depth).div(steps).toVar()
    const p = base.toVar()
    const level = float(1).toVar()
    const h = read.orm(p, dx, dy).a.toVar()
    const before = h.sub(1).toVar()
    Loop({ start: 0, end: PARALLAX_STEPS, type: 'int', condition: '<' }, ({ i }: any) => {
      If(h.greaterThanEqual(level).or(float(i).greaterThanEqual(steps)), () => {
        Break()
      })
      before.assign(h.sub(level))
      p.subAssign(step)
      level.subAssign(steps.reciprocal())
      h.assign(read.orm(p, dx, dy).a)
    })
    // The surface was crossed somewhere in the last step.
    const after = h.sub(level)
    const back = saturate(after.div(after.sub(before).max(0.0001)))
    return p.add(step.mul(back)).mul(size)
  })()
}
