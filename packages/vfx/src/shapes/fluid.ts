import { hash01 } from '@gf/core'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import {
  abs,
  attribute,
  cameraPosition,
  cos,
  cross,
  dot,
  float,
  max,
  mix,
  normalize,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  varying,
  vec2,
  vec3,
} from '@gf/render/tsl'
import { Quaternion, Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { even, flat, fxMaterial, still, viewNormal } from '../nodes.ts'
import { cut, type ShapeKind, type ShapeOptions, unpack } from '../shape.ts'
import { type Track, at as track } from '../track.ts'

const PI2 = Math.PI * 2
const p = new Vector3()
const turn = new Quaternion()

export interface FlameOptions extends ShapeOptions {
  count?: number
  /** Radius of the burning patch, in meters. */
  radius?: Track
  height?: Track
  /** Width over height of each tongue. */
  girth?: number
  /** Stand in a ring instead of filling the patch. */
  ring?: boolean
  /** Speed of the flicker. */
  speed?: number
  stagger?: number
  /** Keep on the ground on uneven land. */
  ground?: boolean
}

/** Drawn fire: pointed tongues that tear loose at the top, white at the root and dark at the tips. */
export const flames: ShapeKind<FlameOptions> = {
  name: 'flames',
  capacity: 700,
  extra: 1,
  order: 32,
  defaults: {
    count: 12,
    radius: 0.6,
    height: [
      [0, 0],
      [0.25, 1.25, 'backOut'],
      [0.5, 1.1],
      [1, 0, 'quadIn'],
    ],
    girth: 0.62,
    speed: 1,
    stagger: 0.25,
    cover: 0.55,
    ground: true,
    enter: 0.35,
    exit: 0.7,
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const x = positionGeometry.x
    const y = positionGeometry.y.add(0.5)
    const up = f.turn(vec3(0, 1, 0))
    const across = normalize(cross(up, cameraPosition.sub(f.pos)))
    const wind = vec3(e.y, 0, e.z).mul(y.mul(y)).mul(f.scale.y)
    const wave = sin(y.mul(4.2).sub(f.vert.age.mul(7).mul(e.x)).add(f.vert.seed.mul(20)))
      .mul(y)
      .mul(0.12)
    // Low tongues lean toward the camera's plane but keep standing up straight.
    const position = f.pos
      .add(across.mul(x.add(wave).mul(f.scale.x)))
      .add(up.mul(y.sub(0.04).mul(f.scale.y)))
      .add(wind)
    const st = varying(vec2(x.mul(2), y))
    const speed = flat(e.x)
    const rise = f.age.mul(speed)
    const big = noiseAt(vec2(st.x.mul(0.2).add(f.seed.mul(3.7)), st.y.mul(0.24).sub(rise.mul(0.52)))).x
    const small = noiseAt(vec2(st.x.mul(0.42).add(f.seed.mul(1.9)).add(big.mul(0.12)), st.y.mul(0.5).sub(rise.mul(0.95)))).y
    const torn = even(big.mul(0.6).add(small.mul(0.4)))
    // A teardrop: full near the root, drawn out to a point.
    const width = pow(st.y.oneMinus().max(0), 0.72).mul(smoothstep(-0.1, 0.24, st.y))
    const side = abs(st.x.add(torn.sub(0.5).mul(st.y).mul(0.7))).div(max(width, 0.02))
    const body = side.oneMinus().clamp(0, 1)
    const value = body
      .mul(float(1.25).sub(st.y.mul(0.35)))
      .sub(torn.mul(st.y.mul(1.35).add(0.12)).mul(0.92))
      .clamp(0, 1)
    const { mask, depth } = cut(value, f.erode.mul(0.7).add(0.07), 0.05)
    const m = mask.mul(f.alpha).mul(shade.soft(0.12))
    const heat = depth.mul(1.02).oneMinus().add(st.y.mul(0.3)).sub(0.02).clamp(0, 0.95)
    return {
      geometry: new THREE.PlaneGeometry(1, 1, 1, 8),
      material: fxMaterial(shade, { name: 'flames', position, color: shade.glow(f.row, heat).mul(m).mul(f.glow), alpha: m.mul(f.cover) }),
    }
  },
  count: (o) => o.count ?? 12,
  write(d, i, o, k, s, n) {
    const id = Math.floor(s.seed * 1e6)
    const h = (c: number) => hash01(n, c, id)
    const count = o.count ?? 12
    const stagger = o.stagger ?? 0
    const u = Math.sqrt((n + 0.5) / count)
    const life = s.endless ? s.life : Math.max(0, Math.min(1, s.life * (1 + stagger) - stagger * u))
    const a = n * 2.39996 + h(1)
    const r = track(o.radius ?? 0.6, life) * (o.ring ? 0.92 + 0.16 * h(2) : u)
    p.set(Math.cos(a) * r, 0, Math.sin(a) * r).multiplyScalar(k)
    turn.set(d[i + 4], d[i + 5], d[i + 6], d[i + 7])
    p.applyQuaternion(turn)
    d[i] += p.x
    d[i + 1] += p.y
    d[i + 2] += p.z
    if (o.ground !== false && s.fx.normal.y > 0.9) {
      const st: { y: Float32Array; r: number } = (s.state ??= { y: new Float32Array(count), r: -1 })
      // Look up the ground again only once the patch has spread.
      if (Math.abs(st.r - r) > 0.4 || st.r < 0) {
        const origin = s.fx.vfx.game.origin
        const g = s.fx.vfx.groundAt(d[i] + origin.x, d[i + 2] + origin.z, s.fx.position.y)
        st.y[n] = Math.abs(g - s.fx.position.y) < 2 * k ? g - s.fx.position.y : 0
        if (n === count - 1) st.r = r
      }
      d[i + 1] += st.y[n]
    }
    // Taller in the middle, and never all the same.
    const tall = track(o.height ?? 1.1, life) * (0.45 + 0.75 * h(3)) * (o.ring ? 1 : 1.2 - 0.5 * u) * k
    d[i + 9] = tall
    d[i + 8] = tall * (o.girth ?? 0.62) * (0.8 + 0.5 * h(4))
    d[i + 15] = h(5)
    const w = s.fx.vfx.windAt(s.fx.position)
    d[i + 20] = (o.speed ?? 1) * (0.85 + 0.35 * h(6))
    d[i + 21] = Math.max(-0.7, Math.min(0.7, w.x * 0.06))
    d[i + 22] = Math.max(-0.7, Math.min(0.7, w.z * 0.06))
  },
}

export interface SplashOptions extends ShapeOptions {
  /** Radius the crown reaches. */
  radius: number
  height: number
  /** How far the wall leans outward: 0 is upright. */
  flare?: number
  /** `water` is clear with white edges, and `glow` is made of light. */
  look?: 'water' | 'glow'
}

/** A crown thrown up by something hitting water, mud, or magic. Rises fast, hangs, and falls in ragged fingers. */
export const splash: ShapeKind<SplashOptions> = {
  name: 'splash',
  capacity: 40,
  extra: 1,
  order: 31,
  defaults: {
    flare: 0.5,
    look: 'water',
    cover: 0.85,
    erode: [
      [0, 0],
      [0.35, 0.05],
      [1, 1, 'sineIn'],
    ],
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const u = positionGeometry.x.add(0.5)
    const w = positionGeometry.y.add(0.5)
    const a = u.mul(PI2)
    // Fingers: some parts of the rim are thrown higher than others.
    const finger = noiseAt(vec2(u.mul(7), f.vert.seed.mul(5)))
      .x.mul(0.6)
      .add(noiseAt(vec2(u.mul(2), f.vert.seed.mul(9))).y.mul(0.4))
    const tall = even(finger).mul(0.7).add(0.42)
    const lean = w.mul(w).mul(e.y)
    const r = f.scale.x.mul(lean.add(0.55))
    const y = w.mul(tall).mul(f.scale.y).sub(w.mul(w).mul(e.z))
    const position = f.turn(vec3(cos(a).mul(r), y.max(-0.2), sin(a).mul(r))).add(f.pos)
    const n = normalize(varying(f.turn(vec3(cos(a), 0.35, sin(a)))))
    const view = normalize(varying(cameraPosition.sub(position)))
    const st = varying(vec2(u, w))
    // Sheets near the base, thinning to strings and then beads toward the rim.
    const strings = noiseAt(vec2(st.x.mul(11).add(f.seed), st.y.mul(0.22).sub(f.life.mul(0.2)))).x
    const beads = noiseAt(vec2(st.x.mul(13), st.y.mul(1.7).sub(f.life.mul(1.1)))).x
    const solid = even(mix(strings, beads, smoothstep(0.35, 0.95, st.y).mul(0.75)), 0.32, 0.66)
    const { mask, depth } = cut(
      solid
        .mul(float(1.2).sub(st.y.mul(0.55)))
        .add(smoothstep(0.35, 0, st.y).mul(0.45))
        .clamp(0, 1),
      f.erode.mul(0.86).add(st.y.mul(0.34)).add(0.06),
      0.07,
    )
    const glowing = flat(e.x)
    const foam = smoothstep(0.4, 0.05, depth)
      .add(smoothstep(0.55, 1, st.y))
      .clamp(0, 1)
    const facing = abs(dot(n, view))
    const water = shade
      .lit(mix(shade.tint(f.row, float(0.5)), vec3(0.85), foam), n, 0.7, position)
      .add(shade.glow(f.row, 0.5).mul(facing.oneMinus().max(0).pow(3)).mul(0.35))
    const light = shade.glow(f.row, depth.mul(1.2).oneMinus().clamp(0, 0.9))
    const m = mask.mul(f.alpha).mul(shade.soft(0.1))
    const thick = foam.mul(0.4).add(0.55)
    return {
      geometry: new THREE.PlaneGeometry(1, 1, 144, 10),
      material: fxMaterial(shade, {
        name: 'splash',
        position,
        color: glowing.greaterThan(0.5).select(light, water.mul(thick)).mul(m).mul(f.glow),
        alpha: m.mul(f.cover).mul(glowing.greaterThan(0.5).select(0.4, thick)),
      }),
    }
  },
  write(d, i, o, k, s) {
    const t = s.life
    // Thrown up, then pulled back down.
    const up = 4 * t * (1 - t * 0.98)
    d[i + 8] = o.radius * (0.35 + 0.65 * (1 - (1 - t) ** 3)) * k
    d[i + 9] = o.height * Math.min(1, up * 1.15) * k
    d[i + 20] = o.look === 'glow' ? 1 : 0
    d[i + 21] = (o.flare ?? 0.5) * (0.4 + t)
    d[i + 22] = o.height * t * t * 1.1 * k
  },
}

export interface WaveOptions extends ShapeOptions {
  /** Length of the crest, in meters. */
  width: number
  height: Track
  /** Bends the crest into an arc around the effect, in degrees. */
  bend?: number
  /** `water`, or `earth` for a wave of soil. */
  look?: 'water' | 'earth'
}

/** A breaking wave rolling along the effect's forward direction. Move the effect to drive it. */
export const wave: ShapeKind<WaveOptions> = {
  name: 'wave',
  capacity: 24,
  extra: 1,
  order: 0,
  castShadow: true,
  receiveShadow: true,
  defaults: {
    height: [
      [0, 0],
      [0.4, 1.05, 'quadOut'],
      [0.5, 1],
      [1, 0, 'quadIn'],
    ],
    bend: 0,
    look: 'water',
    enter: 0.7,
    exit: 0.6,
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const u = positionGeometry.x
    const curl = attribute('curl', 'vec4')
    const age = f.vert.age
    // Lower toward the ends, and never level along its length.
    const ends = smoothstep(0.5, 0.06, abs(u))
    const swell = noiseAt(vec2(u.mul(f.scale.x).mul(0.05).add(f.vert.seed), age.mul(0.12)))
      .x.mul(0.8)
      .add(0.6)
    const h = f.scale.y.mul(ends).mul(swell)
    const rough = noiseAt(vec2(u.mul(f.scale.x).mul(0.14), curl.z.mul(0.7).sub(age.mul(0.5)))).x.sub(0.5)
    const y = curl.y.mul(h).add(rough.mul(h).mul(0.12))
    const z = curl.x.mul(h).add(rough.mul(h).mul(0.1))
    const bend = u.mul(e.x)
    const around = f.scale.x.div(max(abs(e.x), 0.01))
    const straight = vec3(u.mul(f.scale.x), y, z)
    const bent = vec3(sin(bend).mul(around.sub(z)), y, cos(bend).mul(around.sub(z)).negate().add(around))
    const position = f.turn(abs(e.x).greaterThan(0.02).select(bent, straight)).add(f.pos)
    const m = new SurfaceMaterial({ roughness: 0.12, side: THREE.DoubleSide, traits: { rim: 0.8, wrap: 0.2 } })
    m.name = 'vfx:wave'
    m.positionNode = still(position)
    const slope = attribute('normal', 'vec3')
    m.normalNode = viewNormal(f.turn(normalize(vec3(rough.mul(0.5), slope.y, slope.z))))
    const st = varying(vec3(u.mul(f.scale.x), curl.z, curl.w))
    const earth = flat(e.y)
    const lines = noiseAt(vec2(st.x.mul(0.35), st.y.mul(0.5).sub(f.age.mul(0.7)))).x
    const lace = noiseAt(vec2(st.x.mul(0.2).add(f.seed), st.y.mul(0.9).sub(f.age.mul(0.45)))).z
    // White at the breaking edge, with streaks of foam pulled up the face.
    const foam = smoothstep(0.62, 0.95, st.z.add(even(lace).mul(0.45)).sub(0.12))
      .add(smoothstep(0.62, 0.74, lines).mul(0.35))
      .clamp(0, 1)
    const water = shade.tint(f.row, float(0.78).sub(st.z.mul(0.36)))
    const soil = shade.tint(f.row, even(lines).mul(-0.35).add(0.7))
    m.colorNode = earth.greaterThan(0.5).select(soil, mix(water.mul(0.75), vec3(0.88, 0.93, 0.96), foam))
    m.roughnessNode = earth.greaterThan(0.5).select(0.95, foam.mul(0.6).add(0.08))
    // Light coming through the thin crest.
    m.emissiveNode = shade
      .glow(f.row, 0.42)
      .mul(smoothstep(0.5, 0.95, st.z))
      .mul(foam.oneMinus())
      .mul(0.4)
      .mul(f.glow)
      .mul(earth.oneMinus())
    m.maskNode = earth.greaterThan(0.5).or(even(lace).greaterThan(st.z.sub(0.84).mul(5)))
    return { geometry: waveGeometry(), material: m }
  },
  write(d, i, o, k, s) {
    d[i + 8] = o.width * k
    d[i + 9] = s.value(o.height, 3) * k
    d[i + 20] = ((o.bend ?? 0) * Math.PI) / 180
    d[i + 21] = o.look === 'earth' ? 1 : 0
  },
}

/** Cross-section of a breaking wave, from the back, over the crest, and down the hollow face. `curl` is z, y, distance, height. */
function waveGeometry(): THREE.BufferGeometry {
  const line = new THREE.CatmullRomCurve3(
    [
      [2.6, 0],
      [1.7, 0.1],
      [1.0, 0.42],
      [0.45, 0.8],
      [-0.05, 0.99],
      [-0.45, 0.98],
      [-0.78, 0.78],
      [-0.86, 0.6],
      [-0.7, 0.66],
      [-0.42, 0.72],
      [-0.12, 0.58],
      [0.02, 0.32],
      [-0.08, 0.1],
      [-0.4, 0],
    ].map(([z, y]) => new Vector3(0, y, z)),
  )
  const rows = 40
  const pts = line.getSpacedPoints(rows)
  const g = new THREE.PlaneGeometry(1, 1, 72, rows)
  const n = g.attributes.position.count
  const curl = new Float32Array(n * 4)
  const normal = new Float32Array(n * 3)
  const t = new Vector3()
  let far = 0
  const along = pts.map((q, i) => {
    if (i > 0) far += q.distanceTo(pts[i - 1])
    return far
  })
  for (let i = 0; i < n; i++) {
    const row = Math.min(rows, Math.floor(i / 73))
    const q = pts[row]
    t.subVectors(pts[Math.min(rows, row + 1)], pts[Math.max(0, row - 1)]).normalize()
    curl.set([q.z, q.y, along[row], q.y], i * 4)
    normal.set([0, -t.z, t.y], i * 3)
  }
  g.setAttribute('curl', new THREE.BufferAttribute(curl, 4))
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  return g
}
