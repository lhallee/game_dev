import { noiseAt } from '@gf/render'
import {
  abs,
  atan,
  cameraPosition,
  cameraWorldMatrix,
  cross,
  dFdx,
  dFdy,
  dot,
  exp,
  float,
  fract,
  length,
  max,
  mix,
  type N,
  normalize,
  positionGeometry,
  screenSize,
  smoothstep,
  varying,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { even, flat, fxMaterial, type Shade } from '../nodes.ts'
import { type ShapeKind, type ShapeOptions, unpack } from '../shape.ts'
import type { Track } from '../track.ts'
import { paintRune, type RuneOptions } from './rune.ts'

const PI2 = Math.PI * 2

/**
 * `glow` is a pool of light, `scorch` is burnt black, `cracks` are broken
 * ground lit from below, `frost` grows ferns of ice, `splat` is thrown liquid,
 * `ring` is a shock line, and `print` is a footprint or hoofprint.
 */
export type DecalLook = 'glow' | 'scorch' | 'cracks' | 'frost' | 'splat' | 'ring' | 'print'
const LOOKS: Record<DecalLook, number> = { glow: 0, scorch: 1, cracks: 2, frost: 3, splat: 4, ring: 5, print: 6 }

export interface DecalOptions extends ShapeOptions {
  look?: DecalLook
  radius: Track
  /** How far above and below it reaches, in meters. */
  depth?: number
  /** Heat still in the ground, 0..1: the light inside cracks and embers in a scorch. */
  heat?: Track
}

/** Where a pixel's surface lies in a decal's box: x and z across it, y up. All run -1..1. */
export function projected(shade: Shade, f: ReturnType<typeof unpack>, position: N) {
  const world = varying(position)
  const center = flat(f.pos)
  const quat = flat(f.quat)
  const scale = flat(f.scale)
  const ray = normalize(world.sub(cameraPosition))
  const ahead = dot(ray, cameraWorldMatrix.element(2).xyz.negate())
  const far = shade.behind().div(max(ahead, 0.01))
  const at = cameraPosition.add(ray.mul(far)).sub(center)
  const inv = vec4(quat.xyz.negate(), quat.w)
  const local = at.add(cross(inv.xyz, cross(inv.xyz, at).add(at.mul(inv.w))).mul(2))
  const up = quat
  const axis = vec3(
    up.x.mul(up.y).sub(up.w.mul(up.z)).mul(2),
    float(1).sub(up.x.mul(up.x).add(up.z.mul(up.z)).mul(2)),
    up.y.mul(up.z).add(up.w.mul(up.x)).mul(2),
  )
  // Size of a pixel on the surface. Derivatives would break at every edge in the scene.
  const pixel = far
    .mul(1.35)
    .div(screenSize.y)
    .div(abs(dot(ray, axis)).max(0.12).sqrt())
  // Which way the surface faces, from how its depth changes. Marks on the ground shouldn't climb rocks and legs.
  const face = normalize(cross(dFdx(at), dFdy(at)))
  const level = smoothstep(0.35, 0.6, abs(dot(face, axis)))
  return { local: local.div(scale), pixel: pixel.div(scale.x), far, axis, level }
}

const box = () => new THREE.BoxGeometry(2, 2, 2)

/** Marks laid over the ground, walls, and props, whatever their shape. */
export const decal: ShapeKind<DecalOptions> = {
  name: 'decal',
  capacity: 256,
  extra: 1,
  order: 4,
  defaults: { look: 'scorch', cover: 1, depth: 0.8, heat: 0 },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const position = f.place(positionGeometry)
    const { local, axis, level } = projected(shade, f, position)
    const look = flat(e.x)
    const heat = flat(e.y)
    const p = local.xz
    const r = length(p)
    const a = atan(p.y, p.x).div(PI2)
    const s = f.seed.mul(17)
    const inside = smoothstep(1, 0.7, abs(local.y)).mul(smoothstep(1, 0.92, r))
    const n1 = noiseAt(p.mul(0.3).add(s))
    const n2 = noiseAt(p.mul(0.85).add(s.mul(1.7)))
    const rays = noiseAt(vec2(a.mul(4).add(s), r.mul(0.16)))
    const grown = f.erode.oneMinus()

    const pool = exp(r.mul(r).mul(-3.4)).sub(0.033).max(0)

    const burnt = smoothstep(0, 0.32, float(1).sub(r).mul(1.15).sub(even(rays.x).mul(0.52)).sub(even(n2.y).mul(0.14)).add(grown.sub(1)))
    const ember = smoothstep(0.5, 0.9, even(n2.x)).mul(burnt).mul(heat)

    // Ridges in the noise make branching cracks. They reach outward as they grow.
    const warp = p.add(vec2(n1.x, n1.y).sub(0.5).mul(0.55))
    const c1 = abs(noiseAt(warp.mul(0.42).add(s)).x.sub(0.5))
    const c2 = abs(noiseAt(warp.mul(0.62).add(s.mul(2.1))).y.sub(0.5))
    const reach = smoothstep(grown.mul(1.12), grown.mul(0.5), r.add(even(rays.x).mul(0.28)))
    const gap = r.oneMinus().max(0).mul(0.036).add(0.012).mul(reach)
    const wide = smoothstep(gap, gap.mul(0.35), c1)
      .max(smoothstep(gap.mul(0.8), gap.mul(0.2), c2).mul(0.8))
      .mul(reach)
    const halo = smoothstep(gap.mul(3.5), 0, c1).mul(reach)

    // Six-fold ferns of ice.
    const fern = abs(fract(a.mul(6)).sub(0.5)).mul(2)
    const barb = abs(fract(r.mul(9).sub(fern.mul(2.2)).add(n1.x)).sub(0.5)).mul(2)
    const ice = smoothstep(0.2, 0.75, even(n2.x).mul(0.55).add(barb.mul(0.28)).add(fern.oneMinus().mul(0.4)))
    const front = smoothstep(grown.mul(1.1), grown.mul(0.55), r.add(even(rays.y).mul(0.42)))
    const frost = ice.mul(0.62).add(0.32).mul(front)

    const arms = noiseAt(vec2(a.mul(2).add(s), 0.37)).x
    const beads = smoothstep(0.62, 0.7, n2.w.mul(0.6).add(even(rays.x).mul(0.4))).mul(smoothstep(1, 0.6, r))
    const drops = smoothstep(0.5, 0.45, r.add(even(arms).mul(0.62)).sub(even(n1.x).mul(0.2)).div(grown.max(0.05))).max(beads)
    const line = exp(abs(r.sub(0.88)).mul(-22)).mul(even(rays.x).mul(0.6).add(0.4))
    const heel = length(p.sub(vec2(0, 0.5)).div(vec2(0.42, 0.36)))
    const toe = length(p.sub(vec2(0, -0.25)).div(vec2(0.5, 0.62)))
    const step = smoothstep(1, 0.8, heel).max(smoothstep(1, 0.8, toe))

    const pick = (...vals: N[]): N =>
      vals.slice(0, -1).reduceRight((rest: N, x: N, i: number) => look.lessThan(i + 0.5).select(x, rest), vals[vals.length - 1])
    const ink = shade.lit(shade.tint(f.row, 0.96).mul(0.35), axis)
    const pale = shade.lit(mix(shade.tint(f.row, 0.3), vec3(0.9), ice.mul(0.6)), axis, 0.6)
    const wet = shade.lit(shade.tint(f.row, 0.5), axis, 0.6)
    const color = pick(
      shade.glow(f.row, float(0.8).sub(pool.mul(0.32))).mul(pool),
      ink.mul(burnt).add(shade.glow(f.row, float(0.75).sub(ember.mul(0.4))).mul(ember)),
      ink
        .mul(wide)
        .mul(0.5)
        .add(
          shade
            .glow(f.row, float(0.62).sub(wide.mul(0.5)).add(r.mul(0.25)))
            .mul(wide.add(halo.mul(0.3)))
            .mul(heat),
        ),
      pale.mul(frost).add(shade.glow(f.row, 0.5).mul(front.mul(front.oneMinus())).mul(1.2)),
      wet.mul(drops).add(shade.glow(f.row, 0.5).mul(drops).mul(heat)),
      shade.glow(f.row, line.oneMinus().mul(0.8)).mul(line),
      ink.mul(step).mul(0.4),
    )
    // Light covers a little of what it falls on. Only adding would turn gold olive over grass.
    const hide = pick(
      pool.mul(0.4),
      burnt.mul(0.86),
      wide.mul(0.95).add(halo.mul(0.2)),
      frost.mul(0.86),
      drops.mul(0.8),
      line.mul(0.3),
      step.mul(0.5),
    )
    const fade = pick(f.erode.oneMinus(), smoothstep(1, 0.6, f.erode), float(1), float(1), float(1), f.erode.oneMinus(), f.erode.oneMinus())
    const m = inside.mul(f.alpha).mul(fade).mul(look.lessThan(0.5).select(1, level))
    return {
      geometry: box(),
      material: overlay(
        fxMaterial(shade, {
          name: 'decal',
          position,
          color: color.mul(m).mul(look.lessThan(0.5).or(look.greaterThan(4.5)).select(f.glow, 1)),
          alpha: hide.mul(m).mul(f.cover),
          air: false,
          depthTest: false,
        }),
      ),
    }
  },
  write(d, i, o, k, s) {
    const r = Math.max(1e-3, s.value(o.radius, 1) * k)
    d[i + 8] = r
    d[i + 9] = (o.depth ?? 0.8) * Math.max(0.5, k)
    d[i + 10] = r
    d[i + 20] = LOOKS[o.look ?? 'scorch']
    d[i + 21] = s.value(o.heat, 0)
  },
}

/** Drawn from the far side of the box, so it still shows with the camera inside. */
function overlay(m: THREE.NodeMaterial) {
  m.side = THREE.BackSide
  return m
}

/** A rune circle projected onto uneven ground. `fx.rune({ ground: true })` uses this. */
export const groundRune: ShapeKind<RuneOptions> = {
  name: 'ground-rune',
  capacity: 48,
  extra: 2,
  order: 6,
  defaults: {
    cover: 0.8,
    enter: 0.7,
    exit: 0.5,
    draw: [
      [0, 0],
      [0.5, 1, 'sineOut'],
      [1, 1],
    ],
    erode: [
      [0, 0],
      [0.5, 0],
      [1, 1],
    ],
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const h = v(6)
    const position = f.place(positionGeometry)
    const { local, pixel, level } = projected(shade, f, position)
    const p = vec2(local.x, local.z.negate()).mul(1.08)
    const foot = { x: vec2(pixel, 0), y: vec2(0, pixel), any: pixel }
    const g = { start: flat(e.x), count: flat(e.y), draw: flat(e.z), spin: flat(e.w), fill: flat(h.x) }
    const { color, alpha } = paintRune(shade, p, foot, f, g)
    const m = smoothstep(1, 0.75, abs(local.y))
      .mul(max(abs(local.x), abs(local.z)).lessThan(1).select(1, 0))
      .mul(level)
    return {
      geometry: box(),
      material: overlay(
        fxMaterial(shade, { name: 'ground-rune', position, color: color.mul(m), alpha: alpha.mul(m), air: false, depthTest: false }),
      ),
    }
  },
  write(d, i, o, k, s) {
    const table = s.fx.vfx.runes.get(o.design ?? 'seal')
    const r = Math.max(1e-3, s.value(o.radius, 1) * k * 1.08)
    d[i + 8] = r
    // Tall enough to climb slopes, but not so tall that it runs up every wall.
    d[i + 9] = Math.max(0.6, Math.min(r * 0.35, 40))
    d[i + 10] = r
    d[i + 20] = table.start
    d[i + 21] = table.count
    d[i + 22] = s.value(o.draw, 1)
    d[i + 23] = o.spin ?? 1
    d[i + 24] = s.value(o.fill, 0.25)
  },
}
