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
  fract,
  max,
  min,
  mix,
  type N,
  normalFlat,
  normalize,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  uv,
  varying,
  vec2,
  vec3,
} from '@gf/render/tsl'
import { Quaternion, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three/webgpu'
import { flat, fxMaterial, still, viewNormal } from '../nodes.ts'
import { type Shape, type ShapeKind, type ShapeOptions, unpack } from '../shape.ts'
import { type Track, at as track } from '../track.ts'

const UP = new Vector3(0, 1, 0)
const p = new Vector3()
const dir = new Vector3()
const turn = new Quaternion()
const own = new Quaternion()
const world = new Vector3()

/** Turn a point in the shape's own frame into the instance's position. */
function placeAt(d: Float32Array, i: number, local: Vector3, k: number) {
  turn.set(d[i + 4], d[i + 5], d[i + 6], d[i + 7])
  local.multiplyScalar(k).applyQuaternion(turn)
  d[i] += local.x
  d[i + 1] += local.y
  d[i + 2] += local.z
}
function orient(d: Float32Array, i: number, q: Quaternion) {
  turn.set(d[i + 4], d[i + 5], d[i + 6], d[i + 7]).multiply(q)
  d[i + 4] = turn.x
  d[i + 5] = turn.y
  d[i + 6] = turn.z
  d[i + 7] = turn.w
}

export interface CrystalOptions extends ShapeOptions {
  count?: number
  /** `cluster` bristles outward from the middle, `ring` stands in a circle, and `line` runs forward. */
  form?: 'cluster' | 'ring' | 'line'
  /** Distance covered from the middle, or half the length of a line. */
  radius: number
  /** Tallest crystal, in meters. */
  height: number
  /** Width over height. */
  girth?: number
  /** How far they lean outward, in degrees. */
  lean?: number
  /** How much of each has grown, 0..1. */
  grow?: Track
  /** Spreads their starts from the middle outward, as a share of the life. */
  stagger?: number
  /** Share of the light that comes from inside. At 0 they are plain rock: dull, broken off at the top, and darker. */
  inner?: number
}

/** Follow the ground under each piece, found once. */
function footing(s: Shape<any>, d: Float32Array, i: number, n: number, k: number, count: number): number {
  const st: { y: Float32Array } = (s.state ??= { y: new Float32Array(count).fill(NaN) })
  if (Number.isNaN(st.y[n])) {
    const o = s.fx.vfx.game.origin
    const base = s.fx.position.y
    const y = s.fx.vfx.groundAt(d[i] + o.x, d[i + 2] + o.z, base)
    // Only follow gentle ground. A wall or a cliff keeps the effect's own plane.
    st.y[n] = Math.abs(y - base) < 1.5 * k + 0.5 && s.fx.normal.y > 0.7 ? y - base : 0
  }
  return st.y[n]
}

/** Ice, gems, or stone that spears up out of a surface. Solid, so it catches light and casts shadows. */
export const crystals: ShapeKind<CrystalOptions> = {
  name: 'crystals',
  capacity: 512,
  extra: 1,
  order: 0,
  castShadow: true,
  receiveShadow: true,
  defaults: {
    count: 14,
    form: 'cluster',
    girth: 0.17,
    lean: 34,
    stagger: 0.25,
    inner: 0.35,
    grow: [
      [0, 0],
      [0.12, 1.06, 'expoOut'],
      [0.2, 1],
      [0.86, 1],
      [1, 0, 'quadIn'],
    ],
    enter: 0.45,
    exit: 0.35,
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const raw = positionGeometry
    const isRock = e.x.lessThan(0.02)
    const way = f.vert.seed.mul(6.28)
    // Rock has no point: it leans, and ends in a slanted break.
    const snapped = min(
      raw.y,
      raw.x
        .mul(cos(way))
        .add(raw.z.mul(sin(way)))
        .mul(0.2)
        .add(0.7),
    )
    const slab = vec3(
      raw.x.add(
        snapped
          .mul(snapped)
          .mul(sin(way.mul(3)))
          .mul(0.5),
      ),
      snapped,
      raw.z,
    )
    const q = isRock.select(slab, raw)
    const position = f.place(q)
    const rock = flat(isRock.select(float(1), float(0)))
    const m = new SurfaceMaterial({ roughness: 0.16, metalness: 0, traits: { rim: 1.4 } })
    m.name = 'vfx:crystals'
    m.positionNode = still(position)
    const n = varying(f.turn(normalize(attribute('normal', 'vec3').div(f.scale))))
    m.normalNode = mix(viewNormal(f.turn(normalize(attribute('normal', 'vec3').div(f.scale)))), normalFlat, rock).normalize()
    const local = varying(q)
    const view = normalize(varying(cameraPosition.sub(position)))
    const facing = abs(dot(n.normalize(), view))
    const inner = flat(e.x)
    // Cracks and veils inside, shifted by view angle so they seem to sit below the surface.
    const deep = local.xz.mul(0.9).add(view.xz.mul(0.35))
    const veil = noiseAt(vec2(deep.x.add(deep.y).mul(0.6).add(f.seed.mul(7)), local.y.mul(0.5).add(f.seed))).x
    const crack = smoothstep(0.1, 0.0, abs(noiseAt(vec2(deep.x.sub(deep.y).add(f.seed.mul(3)), local.y.mul(0.85))).y.sub(0.5)))
    const edge = attribute('edge', 'float')
    const rim = smoothstep(0.75, 1, varying(edge))
    const beds = noiseAt(vec2(local.y.mul(0.9).add(f.seed.mul(5)), local.x.add(local.z).mul(0.12))).x.sub(0.5)
    const tone = float(0.4).sub(local.y.mul(0.18)).add(veil.sub(0.5).mul(0.5))
    const body = shade.tint(f.row, mix(tone, float(0.52).add(beds.mul(0.7)).sub(rim.mul(0.14)), rock))
    m.colorNode = body.mul(0.8)
    const lit = shade
      .glow(f.row, float(0.72).sub(rim.mul(0.38)).sub(crack.mul(0.2)).add(facing.mul(0.12)))
      .mul(rim.mul(0.7).add(crack.mul(0.35)).add(veil.mul(0.5)).add(facing.oneMinus().max(0).pow(2).mul(0.5)))
    m.emissiveNode = lit.mul(inner).mul(f.glow)
    m.roughnessNode = mix(crack.mul(0.35).add(0.14), float(0.92), rock)
    return { geometry: crystalGeometry(), material: m }
  },
  count: (o) => o.count ?? 14,
  write(d, i, o, k, s, n) {
    const id = Math.floor(s.seed * 1e6)
    const h = (c: number) => hash01(n, c, id)
    const count = o.count ?? 14
    const u = (n + 0.5) / count
    const lean = ((o.lean ?? 34) * Math.PI) / 180
    let size = o.height * (0.42 + 0.58 * h(1))
    let away = 0
    if (o.form === 'line') {
      p.set((h(2) - 0.5) * o.height * 0.8, 0, -(u * 2 - 1) * o.radius)
      dir.set((h(3) - 0.5) * Math.sin(lean) * 1.6, 1, -Math.sin(lean) * (0.4 + 0.6 * h(4)))
      away = u
    } else {
      const a = n * 2.39996 + h(2) * 0.9
      const r = o.form === 'ring' ? o.radius * (0.9 + 0.2 * h(3)) : o.radius * Math.sqrt(u) * (0.75 + 0.3 * h(3))
      p.set(Math.cos(a) * r, 0, Math.sin(a) * r)
      away = r / Math.max(o.radius, 1e-3)
      const out = Math.tan(lean) * (o.form === 'ring' ? 0.8 : away)
      dir.set(Math.cos(a) * out + (h(4) - 0.5) * 0.3, 1, Math.sin(a) * out + (h(5) - 0.5) * 0.3)
      // Tallest in the middle.
      if (o.form !== 'ring') size *= 1.15 - 0.6 * away
    }
    const stagger = o.stagger ?? 0
    const life = s.endless ? s.life : Math.max(0, Math.min(1, s.life * (1 + stagger) - stagger * away))
    const grown = Math.max(
      0.001,
      track(o.grow ?? 1, s.endless ? Math.max(0, life * (1 + stagger) - stagger * away * (life < 0.5 ? 1 : 0)) : life),
    )
    placeAt(d, i, p, k)
    if (o.radius > 0) d[i + 1] += footing(s, d, i, n, k, count)
    own.setFromUnitVectors(UP, dir.normalize()).multiply(turn.setFromAxisAngle(UP, h(6) * 6.28))
    orient(d, i, own)
    const w = size * (o.girth ?? 0.17) * (0.75 + 0.6 * h(7)) * k
    d[i + 8] = w * (0.4 + 0.6 * grown)
    d[i + 9] = size * grown * k
    d[i + 10] = w * (0.4 + 0.6 * grown) * (0.8 + 0.35 * h(8))
    d[i + 15] = h(9)
    d[i + 20] = o.inner ?? 0.35
  },
}

/** A six-sided spear, widest a third of the way up, with an off-center tip and flat facets. */
function crystalGeometry(): THREE.BufferGeometry {
  const rings = [
    { y: -0.12, r: 0.62 },
    { y: 0.3, r: 1 },
    { y: 0.72, r: 0.74 },
  ]
  const tip = [0.12, 1, -0.08]
  const pos: number[] = []
  const edge: number[] = []
  const at = (ring: number, j: number) => {
    const a = (j / 6) * Math.PI * 2 + 0.2
    const w = 1 + 0.16 * Math.sin(j * 2.3 + 1)
    return [Math.cos(a) * rings[ring].r * w, rings[ring].y + 0.05 * Math.sin(j * 1.9 + ring * 2), Math.sin(a) * rings[ring].r * w]
  }
  const tri = (a: number[], b: number[], c: number[], ea: number, eb: number, ec: number) => {
    pos.push(...a, ...b, ...c)
    edge.push(ea, eb, ec)
  }
  for (let j = 0; j < 6; j++) {
    for (let r = 0; r < 2; r++) {
      const [a, b, c, d] = [at(r, j), at(r, (j + 1) % 6), at(r + 1, j), at(r + 1, (j + 1) % 6)]
      // A strip down the middle of each facet, so the edges can glow.
      const m0 = a.map((x, i) => (x + b[i]) / 2)
      const m1 = c.map((x, i) => (x + d[i]) / 2)
      tri(a, c, m0, 1, 1, 0)
      tri(c, m1, m0, 1, 0, 0)
      tri(m0, m1, b, 0, 0, 1)
      tri(m1, d, b, 0, 1, 1)
    }
    const [c, d] = [at(2, j), at(2, (j + 1) % 6)]
    const m = c.map((x, i) => (x + d[i]) / 2)
    tri(c, tip, m, 1, 1, 0)
    tri(m, tip, d, 0, 1, 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1))
  g.computeVertexNormals()
  return g
}

export interface TendrilOptions extends ShapeOptions {
  count?: number
  /** Length of each, in meters. */
  length: number
  /** Thickness at the base, in meters. */
  thick?: number
  /**
   * `burst` fountains up and out, `cage` closes over the middle, `creep` runs
   * along the ground, and `reach` goes to the effect's target.
   */
  form?: 'burst' | 'cage' | 'creep' | 'reach'
  /** Distance of the roots from the middle. */
  radius?: number
  /** Bends and coils, 0..1. */
  curl?: number
  /** How much has grown, 0..1. */
  grow?: Track
  /** `wood` is barked and matte, `vine` is smooth and green, `water` is glossy, and `spirit` glows. */
  surface?: 'wood' | 'vine' | 'water' | 'spirit'
  stagger?: number
  /** Sway in meters. */
  sway?: number
}

const SURFACES = { wood: 0, vine: 1, water: 2, spirit: 3 }

/** Roots, vines, jets of water, and grasping shadow: tubes that grow along a curve. */
export const tendrils: ShapeKind<TendrilOptions> = {
  name: 'tendrils',
  capacity: 256,
  extra: 5,
  order: 0,
  castShadow: true,
  receiveShadow: true,
  defaults: {
    count: 7,
    thick: 0.16,
    form: 'burst',
    radius: 0.3,
    curl: 0.5,
    surface: 'wood',
    stagger: 0.3,
    sway: 0.05,
    grow: [
      [0, 0],
      [0.4, 1, 'cubicOut'],
      [0.8, 1],
      [1, 0, 'quadIn'],
    ],
    enter: 0.9,
    exit: 0.6,
  },
  build(shade, v) {
    const f = unpack(v)
    const [c0, c1, c2, c3, e] = [v(5), v(6), v(7), v(8), v(9)]
    const t0 = positionGeometry.y.add(0.5)
    const grown = c0.w
    const t = t0.mul(grown).toVar()
    const curve = (x: N): N => {
      const u = x.oneMinus()
      return c0.xyz
        .mul(u.mul(u).mul(u))
        .add(c1.xyz.mul(u.mul(u).mul(x).mul(3)))
        .add(c2.xyz.mul(u.mul(x).mul(x).mul(3)))
        .add(c3.xyz.mul(x.mul(x).mul(x)))
    }
    const kind = e.x
    const water = kind.greaterThan(1.5).and(kind.lessThan(2.5))
    const phase = f.vert.age.mul(2.1).add(f.vert.seed.mul(9))
    const swing = (x: N): N =>
      vec3(sin(phase.add(x.mul(4))), sin(phase.mul(0.7).add(x.mul(3)).add(2)).mul(0.5), cos(phase.mul(0.9).add(x.mul(3.6))))
        .mul(e.y)
        .mul(x)
    const here = curve(t).add(swing(t))
    const ahead = curve(t.add(0.02)).add(swing(t.add(0.02)))
    const along = normalize(ahead.sub(here).add(vec3(0, 1e-5, 0)))
    const side = normalize(cross(along, vec3(0.31, 0.12, 0.94)))
    const other = cross(along, side)
    const ring = normalize(vec2(positionGeometry.x, positionGeometry.z).add(1e-6))
    // Thick at the root, tapering toward a tip that stays round while it grows.
    const left = grown.sub(t).max(0)
    const taper = pow(t.oneMinus().max(0), 0.75).mul(0.88).add(0.06)
    const round = left.div(0.07).clamp(0, 1).sqrt()
    const knots = kind.lessThan(0.5).select(
      sin(t.mul(31).add(f.vert.seed.mul(20)))
        .mul(0.09)
        .add(sin(t.mul(13).add(ring.x.mul(2))).mul(0.12))
        .add(1),
      water.select(
        sin(t.mul(26).sub(f.vert.age.mul(18)))
          .mul(0.13)
          .add(1),
        1,
      ),
    )
    const r = c1.w.mul(taper).mul(round).mul(knots)
    const outward = side.mul(ring.x).add(other.mul(ring.y))
    const position = f.pos.add(here).add(outward.mul(r))
    const m = new SurfaceMaterial({ roughness: 0.8, traits: { rim: 0.8 } })
    m.name = 'vfx:tendrils'
    m.positionNode = still(position)
    const st = varying(vec2(uv().x, t.mul(c2.w)))
    const surface = flat(kind)
    const twist = st.x.mul(2).add(st.y.mul(0.35))
    const bark = noiseAt(vec2(twist.mul(1.6).add(f.seed.mul(5)), st.y.mul(0.11).add(f.seed)))
    const ridge = noiseAt(vec2(twist.mul(3), st.y.mul(0.05).add(f.seed.mul(3)))).y
    const flow = noiseAt(vec2(st.x.mul(2).add(f.seed), st.y.mul(0.22).sub(f.age.mul(1.4)))).x
    const isWood = surface.lessThan(0.5)
    const isVine = surface.lessThan(1.5)
    const isWater = surface.lessThan(2.5)
    const foam = smoothstep(0.55, 0.72, flow)
      .add(varying(smoothstep(0.35, 0, left)).mul(0.6))
      .clamp(0, 1)
    const tone = isWood.select(
      ridge.mul(0.7).add(bark.x.mul(0.25)).add(0.2),
      isVine.select(bark.x.mul(0.45).add(0.35), foam.oneMinus().mul(0.55)),
    )
    m.colorNode = shade.tint(f.row, tone).mul(isWood.select(1, isVine.select(1, isWater.select(0.95, 0.05))))
    m.roughnessNode = isWood.select(0.92, isVine.select(0.55, isWater.select(foam.mul(0.6).add(0.06), 0.4)))
    // A light bump from the bark, cheap and good enough at arm's length.
    m.normalNode = viewNormal(outward)
    const tipGlow = varying(smoothstep(0.16, 0, left)).mul(varying(smoothstep(0.02, 0.12, grown.oneMinus())))
    const spirit = shade.glow(f.row, flow.mul(0.85).add(0.1)).mul(0.9)
    const vein = smoothstep(0.62, 0.8, ridge).mul(0.5)
    m.emissiveNode = shade
      .glow(f.row, float(0.35))
      .mul(tipGlow.mul(1.2).add(isVine.and(isWood.not()).select(vein.mul(0.5), 0)))
      .add(
        isWater.not().select(
          spirit,
          isVine.not().select(
            shade
              .glow(f.row, flow.oneMinus().mul(0.55).add(0.25))
              .mul(smoothstep(0.5, 0.8, flow))
              .mul(0.5),
            vec3(0),
          ),
        ),
      )
      .mul(f.glow)
    return { geometry: tube(), material: m }
  },
  count: (o) => o.count ?? 7,
  write(d, i, o, k, s, n) {
    const id = Math.floor(s.seed * 1e6)
    const h = (c: number) => hash01(n, c, id)
    const count = o.count ?? 7
    const u = n / count
    const a = u * Math.PI * 2 + h(1) * 0.8
    const r = (o.radius ?? 0.3) * (0.8 + 0.4 * h(2))
    const L = o.length * (0.7 + 0.45 * h(3))
    const curl = o.curl ?? 0.5
    const [ca, sa] = [Math.cos(a), Math.sin(a)]
    const c = CTRL
    c[0].set(ca * r, -0.15 * L * (o.form === 'creep' ? 0 : 0.4), sa * r)
    const twist = (h(4) - 0.5) * 2.4 * curl
    const [ct, st] = [Math.cos(a + twist), Math.sin(a + twist)]
    switch (o.form) {
      case 'cage':
        c[1].set(ca * r * 1.5, L * 0.5, sa * r * 1.5)
        c[2].set(ct * r * 1.1, L * 0.95, st * r * 1.1)
        c[3].set(Math.cos(a + twist + 2) * r * 0.25, L * 0.82, Math.sin(a + twist + 2) * r * 0.25)
        break
      case 'creep': {
        const lift = o.thick ?? 0.16
        c[1].set(ca * (r + L * 0.35), lift * (0.4 + 2 * h(5)), sa * (r + L * 0.35))
        c[2].set(ct * (r + L * 0.65), -lift * 0.3, st * (r + L * 0.65))
        c[3].set(Math.cos(a + twist * 1.8) * (r + L), lift * 0.4, Math.sin(a + twist * 1.8) * (r + L))
        break
      }
      case 'reach': {
        world
          .copy(s.fx.target ?? s.fx.position)
          .sub(s.fx.position)
          .divideScalar(k)
        own.copy(s.fx.quaternion).invert()
        world.applyQuaternion(own)
        c[3].copy(world).addScaledVector(p.set(h(5) - 0.5, h(6) - 0.5, h(7) - 0.5), r)
        const far = world.length()
        c[1]
          .copy(world)
          .multiplyScalar(0.3)
          .add(p.set(h(8) - 0.5, h(9) * 0.9, h(10) - 0.5).multiplyScalar(far * curl))
        c[2]
          .copy(world)
          .multiplyScalar(0.7)
          .add(p.set(h(11) - 0.5, h(12) * 0.6, h(13) - 0.5).multiplyScalar(far * curl))
        break
      }
      default:
        c[1].set(ca * (r + L * 0.12), L * 0.55, sa * (r + L * 0.12))
        c[2].set(ct * (r + L * 0.42), L * (0.95 - curl * 0.2), st * (r + L * 0.42))
        c[3].set(
          Math.cos(a + twist * 1.7) * (r + L * (0.5 + 0.2 * curl)),
          L * (0.85 - curl * 0.75),
          Math.sin(a + twist * 1.7) * (r + L * (0.5 + 0.2 * curl)),
        )
    }
    turn.set(d[i + 4], d[i + 5], d[i + 6], d[i + 7])
    for (let j = 0; j < 4; j++) {
      c[j].multiplyScalar(k).applyQuaternion(turn)
      d.set([c[j].x, c[j].y, c[j].z], i + 20 + j * 4)
    }
    const stagger = o.stagger ?? 0
    const lag = stagger * h(14)
    const life = s.endless
      ? s.life < 0.5
        ? Math.min(0.5, Math.max(0, s.life * (1 + stagger) - lag * 0.5))
        : s.life
      : Math.max(0, Math.min(1, s.life * (1 + stagger) - lag))
    d[i + 23] = Math.max(0.001, track(o.grow ?? 1, life))
    d[i + 27] = (o.thick ?? 0.16) * (0.6 + 0.6 * h(15)) * k * 0.5
    d[i + 31] = (L * k) / Math.max(0.02, (o.thick ?? 0.16) * k)
    d[i + 15] = h(16)
    d[i + 36] = SURFACES[o.surface ?? 'wood']
    d[i + 37] = (o.sway ?? 0) * k
  },
}
const CTRL = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]

function tube() {
  const g = new THREE.CylinderGeometry(1, 1, 1, 9, 44, true)
  return g
}

export interface FlowerOptions extends ShapeOptions {
  count?: number
  radius: number
  /** Height of the stems. */
  height?: number
  size?: number
  /** How far they've opened, 0..1. */
  open?: Track
  stagger?: number
}

/** Flowers that spring up and open in a wave from the middle outward. */
export const flowers: ShapeKind<FlowerOptions> = {
  name: 'flowers',
  capacity: 400,
  extra: 1,
  order: 0,
  castShadow: true,
  receiveShadow: true,
  defaults: {
    count: 24,
    height: 0.35,
    size: 0.16,
    stagger: 0.5,
    open: [
      [0, 0],
      [0.35, 1.08, 'cubicOut'],
      [0.45, 1],
      [0.85, 1],
      [1, 0, 'quadIn'],
    ],
    enter: 1.1,
    exit: 0.6,
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const part = attribute('part', 'vec3')
    const petal = part.x
    const open = e.x
    const stemH = e.y
    // Petals fold up around the middle and lie back as they open.
    const radial = part.y
    const fold = mix(float(1.35), float(0.18), open).mul(petal.lessThan(1.5).select(1, 1.25))
    const reach = radial.mul(open.mul(0.75).add(0.25)).mul(f.scale.x)
    const a = part.z
    const w = positionGeometry.x.mul(open.mul(0.6).add(0.4)).mul(f.scale.x)
    const lift = sin(fold).mul(reach).sub(radial.mul(radial).mul(open).mul(0.28).mul(f.scale.x))
    const outward = cos(fold).mul(reach)
    const bloom = vec3(cos(a).mul(outward).sub(sin(a).mul(w)), stemH.mul(open.min(1)).add(lift), sin(a).mul(outward).add(cos(a).mul(w)))
    const stem = vec3(
      positionGeometry.x.mul(0.05).mul(f.scale.x),
      positionGeometry.y.mul(stemH).mul(open.min(1)),
      positionGeometry.z.mul(0.05).mul(f.scale.x),
    )
    const sway = noiseAt(f.pos.xz.mul(0.05).add(f.vert.age.mul(0.06)))
      .x.sub(0.5)
      .mul(0.5)
      .mul(stemH)
    const isStem = petal.lessThan(0.5)
    const local = isStem.select(stem, bloom).toVar()
    const bend = local.y.div(max(stemH, 0.01)).mul(sway)
    const position = f.pos.add(f.turn(local.add(vec3(bend, 0, bend.mul(0.6)))))
    const m = new SurfaceMaterial({
      roughness: 0.6,
      side: THREE.DoubleSide,
      traits: { rim: 0.4, wrap: 0.5, translucency: vec3(0.35, 0.22, 0.2) },
    })
    m.name = 'vfx:flowers'
    m.positionNode = still(position)
    m.normalNode = viewNormal(
      f.turn(
        isStem.select(
          normalize(vec3(positionGeometry.x, 0.2, positionGeometry.z)),
          normalize(vec3(cos(a).mul(sin(fold)).negate(), cos(fold).add(0.3), sin(a).mul(sin(fold)).negate())),
        ),
      ),
    )
    const kind = flat(petal)
    const along = varying(radial)
    const petalColor = shade.tint(
      f.row,
      along
        .mul(-0.42)
        .add(0.52)
        .add(fract(f.seed.mul(13)).mul(0.14)),
    )
    const green = vec3(0.09, 0.2, 0.05)
    m.colorNode = kind.lessThan(0.5).select(green, kind.greaterThan(2.5).select(vec3(0.75, 0.48, 0.08), petalColor))
    m.emissiveNode = kind
      .lessThan(0.5)
      .select(vec3(0), shade.glow(f.row, along.mul(0.3).add(0.4)))
      .mul(f.glow)
      .mul(0.16)
    return { geometry: flowerGeometry(), material: m }
  },
  count: (o) => o.count ?? 24,
  write(d, i, o, k, s, n) {
    const id = Math.floor(s.seed * 1e6)
    const h = (c: number) => hash01(n, c, id)
    const count = o.count ?? 24
    const a = n * 2.39996 + h(1) * 0.7
    const away = Math.sqrt((n + 0.5) / count)
    p.set(Math.cos(a) * o.radius * away, 0, Math.sin(a) * o.radius * away)
    placeAt(d, i, p, k)
    d[i + 1] += footing(s, d, i, n, k, count)
    own.setFromAxisAngle(UP, h(2) * 6.28)
    orient(d, i, own)
    const stagger = o.stagger ?? 0
    const life = s.endless
      ? s.life < 0.5
        ? Math.min(0.5, Math.max(0, s.life * (1 + stagger) - stagger * away * 0.5))
        : s.life
      : Math.max(0, Math.min(1, s.life * (1 + stagger) - stagger * away))
    const small = 0.65 + 0.7 * h(3)
    d[i + 8] = d[i + 9] = d[i + 10] = (o.size ?? 0.16) * small * k
    d[i + 15] = h(4)
    d[i + 20] = Math.max(0.001, track(o.open ?? 1, life))
    d[i + 21] = (o.height ?? 0.35) * (0.6 + 0.6 * h(5)) * k
  },
}

/** Stem, two rings of petals, and a center. `part` is [kind, distance from the middle, angle]. */
function flowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const tag = (g: THREE.BufferGeometry, fn: (i: number) => [number, number, number]) => {
    const n = g.attributes.position.count
    const a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) a.set(fn(i), i * 3)
    g.setAttribute('part', new THREE.BufferAttribute(a, 3))
    g.deleteAttribute('uv')
    return g.index ? g.toNonIndexed() : g
  }
  parts.push(tag(new THREE.CylinderGeometry(1, 1, 1, 4, 3, true).translate(0, 0.5, 0), () => [0, 0, 0]))
  for (const [ring, count, length, width] of [
    [1, 6, 1, 0.42],
    [2, 5, 0.66, 0.34],
  ]) {
    for (let j = 0; j < count; j++) {
      const g = new THREE.PlaneGeometry(1, 1, 2, 4)
      const pos = g.attributes.position
      const angle = (j / count) * Math.PI * 2 + ring * 0.4
      const along = new Float32Array(pos.count)
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i) + 0.5
        along[i] = y * length
        pos.setX(i, pos.getX(i) * width * Math.sin(Math.PI * Math.min(1, y * 0.78 + 0.14)) ** 0.7 * 1.5)
      }
      parts.push(tag(g, (i) => [ring, along[i], angle]))
    }
  }
  parts.push(tag(new THREE.CircleGeometry(0.17, 7), (i) => [3, 0.12, i]))
  return mergeGeometries(parts)
}

export interface BladeOptions extends ShapeOptions {
  count?: number
  /**
   * `rain` falls onto a disc and sticks, `halo` hovers in a ring behind the
   * effect, and `volley` flies forward.
   */
  form?: 'rain' | 'halo' | 'volley'
  /** Radius covered. */
  radius: number
  /** Length of each sword. */
  size?: number
  /** Height they fall from, or distance they fly. */
  distance?: number
  /** Seconds each takes to arrive. */
  flight?: number
  /** Seconds between the first and last. */
  spread?: number
}

/** Swords of light. */
export const blades: ShapeKind<BladeOptions> = {
  name: 'blades',
  capacity: 300,
  extra: 1,
  order: 36,
  defaults: { count: 12, form: 'rain', size: 1.8, distance: 16, flight: 0.28, spread: 0.7, cover: 0.9 },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const part = attribute('part', 'vec2')
    // The streak behind it stretches with speed and always faces the camera.
    const axis = f.turn(vec3(0, 1, 0))
    const across = normalize(cross(axis, cameraPosition.sub(f.pos)))
    const isStreak = part.x.greaterThan(0.5)
    const streak = f.pos
      .add(axis.mul(part.y.mul(e.x).add(f.scale.y.mul(0.1))))
      .add(across.mul(positionGeometry.x).mul(f.scale.x).mul(part.y.oneMinus().mul(0.09).add(0.012)))
    const position = isStreak.select(streak, f.place(positionGeometry))
    const n = varying(f.turn(attribute('normal', 'vec3'))).normalize()
    const view = normalize(varying(cameraPosition.sub(position)))
    const kind = flat(part.x)
    const along = varying(isStreak.select(part.y, positionGeometry.y))
    const edge = varying(positionGeometry.x)
    const facing = abs(dot(n, view))
    const glint = smoothstep(0.35, 0.65, noiseAt(vec2(along.mul(0.35).add(f.seed), f.age.mul(0.35))).x)
    const body = shade.glow(f.row, facing.mul(0.42).sub(glint.mul(0.2)).add(0.1))
    const tail = shade.glow(f.row, along.mul(0.6).add(abs(edge).mul(0.3)).add(0.1))
    const gone = f.erode
    const grain = noiseAt(vec2(along.mul(0.5).add(f.seed), edge.add(f.seed))).y
    const keep = smoothstep(gone.mul(1.2).sub(0.15), gone.mul(1.2), grain)
    // Fades in behind the guard, so it doesn't end in a square.
    const streakMask = along
      .oneMinus()
      .max(0)
      .pow(1.6)
      .mul(smoothstep(0, 0.12, along))
      .mul(smoothstep(1, 0.1, abs(edge).mul(2)))
    const mask = kind.greaterThan(0.5).select(streakMask.mul(0.8), keep).mul(f.alpha)
    return {
      geometry: swordGeometry(),
      material: fxMaterial(shade, {
        name: 'blades',
        position,
        color: kind.greaterThan(0.5).select(tail, body).mul(mask).mul(f.glow),
        alpha: mask.mul(kind.greaterThan(0.5).select(0.1, f.cover)),
      }),
    }
  },
  count: (o) => o.count ?? 12,
  write(d, i, o, k, s, n) {
    const id = Math.floor(s.seed * 1e6)
    const h = (c: number) => hash01(n, c, id)
    const count = o.count ?? 12
    const size = (o.size ?? 1.8) * (0.8 + 0.4 * h(1))
    const start = ((o.spread ?? 0.7) * (o.form === 'halo' ? n : n + h(2) * 0.9)) / count
    const t = (s.age - start) / (o.flight ?? 0.28)
    const flight = Math.max(0, Math.min(1, t))
    let streak = 0
    if (o.form === 'halo') {
      const a = ((n + 0.5) / count - 0.5) * Math.PI * 1.35
      const pop = t <= 0 ? 0 : 1 - 2 ** (-9 * Math.min(1, t))
      p.set(Math.sin(a) * o.radius * pop, Math.cos(a) * o.radius * pop, 0.35 + 0.05 * Math.sin(s.age * 2 + n))
      own.setFromUnitVectors(UP, dir.set(-Math.sin(a), -Math.cos(a), 0))
      own.multiply(turn.setFromAxisAngle(UP, 0))
      d[i + 13] *= pop
    } else if (o.form === 'volley') {
      const a = n * 2.39996
      const r = o.radius * Math.sqrt((n + 0.5) / count)
      p.set(Math.cos(a) * r, Math.sin(a) * r * 0.7, -(o.distance ?? 16) * Math.max(0, t))
      own.setFromUnitVectors(UP, dir.set(0, 0, 1))
      streak = t > 0 ? 3.5 : 0
      d[i + 13] *= t <= 0 ? 0 : t > 1 ? 0 : 1
    } else {
      const a = n * 2.39996 + h(3)
      const r = o.radius * Math.sqrt((n + 0.4) / count) * (0.85 + 0.25 * h(4))
      dir.set((h(5) - 0.5) * 0.3 + 0.18, 1, (h(6) - 0.5) * 0.3).normalize()
      const far = (o.distance ?? 16) * (1 - flight)
      p.set(Math.cos(a) * r, 0, Math.sin(a) * r).addScaledVector(dir, far)
      // Sinks in to a third of its length.
      p.addScaledVector(dir, size * 0.36)
      own.setFromUnitVectors(UP, dir)
      own.multiply(turn.setFromAxisAngle(UP, h(7) * 6.28))
      streak = t > 0 && t < 1 ? 5 : Math.max(0, 5 * (1 - (t - 1) * 3))
      if (t <= 0) d[i + 13] = 0
    }
    placeAt(d, i, p, k)
    orient(d, i, own)
    d[i + 8] = size * k
    d[i + 9] = size * k
    d[i + 10] = size * k
    d[i + 15] = h(8)
    d[i + 20] = streak * k
  },
}

/** A sword pointing down its own -Y, one unit long, plus the streak it leaves. */
function swordGeometry(): THREE.BufferGeometry {
  const tag = (g: THREE.BufferGeometry, fn: (i: number) => [number, number]) => {
    const f = g.index ? g.toNonIndexed() : g
    const n = f.attributes.position.count
    const a = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) a.set(fn(i), i * 2)
    f.setAttribute('part', new THREE.BufferAttribute(a, 2))
    f.deleteAttribute('uv')
    f.computeVertexNormals()
    return f
  }
  const blade = new THREE.CylinderGeometry(0.052, 0.034, 0.62, 4, 1).scale(1, 1, 0.32).translate(0, -0.05, 0)
  const point = new THREE.ConeGeometry(0.034, 0.14, 4, 1).rotateX(Math.PI).scale(1, 1, 0.32).translate(0, -0.43, 0)
  const guard = new THREE.CylinderGeometry(0.026, 0.026, 0.3, 4, 1).rotateZ(Math.PI / 2).translate(0, 0.27, 0)
  const grip = new THREE.CylinderGeometry(0.017, 0.02, 0.17, 5, 1).translate(0, 0.37, 0)
  const pommel = new THREE.OctahedronGeometry(0.036).translate(0, 0.47, 0)
  const streak = new THREE.PlaneGeometry(1, 1, 1, 6)
  const y = streak.attributes.position.clone()
  const idx = streak.index as THREE.BufferAttribute
  const parts = [blade, point, guard, grip, pommel].map((g) => tag(g, () => [0, 0]))
  parts.push(tag(streak, (i) => [1, y.getY(idx.getX(i)) + 0.5]))
  return mergeGeometries(parts)
}
