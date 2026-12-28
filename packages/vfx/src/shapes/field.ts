import { noiseAt } from '@gf/render'
import {
  abs,
  atan,
  attribute,
  Break,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  cameraWorldMatrix,
  clamp,
  cos,
  cross,
  dot,
  exp,
  Fn,
  float,
  fract,
  frontFacing,
  If,
  Loop,
  length,
  max,
  mix,
  type N,
  normalize,
  positionGeometry,
  pow,
  screenUV,
  sin,
  smoothstep,
  sqrt,
  varying,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import { Quaternion, Vector3 } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three/webgpu'
import { even, flat, fxMaterial } from '../nodes.ts'
import { cut, type Shape, type ShapeKind, type ShapeOptions, unpack } from '../shape.ts'
import type { Track } from '../track.ts'

const PI2 = Math.PI * 2
const HITS = 4

export interface BarrierOptions extends ShapeOptions {
  /** `sphere` surrounds, `dome` stops at the ground, and `shield` covers an arc in front. */
  form?: 'sphere' | 'dome' | 'shield'
  radius: Track
  /** Half-angle of a shield, in degrees. */
  arc?: number
  /** How much of it has assembled, cell by cell, 0..1. */
  build?: Track
  /** Tint of the panes between the lines, 0..1. */
  fill?: number
}

interface BarrierState {
  hits: { dir: Vector3; age: number; power: number }[]
  last: number
}
const barrierState = (s: Shape<any>): BarrierState => (s.state ??= { hits: [], last: 0 })
const v0 = new Vector3()
const q0 = new Quaternion()

/** Send a ripple through a barrier from where it was struck. `point` is a world position. */
export function strikeBarrier(s: Shape<BarrierOptions>, point: Vector3, power = 1) {
  const st = barrierState(s)
  s.fx.shapeTurn(s.o, q0).invert()
  const c = s.home ? v0.set(s.home.x, s.home.y, s.home.z) : s.o.at ? s.fx.point(s.o.at, v0) : v0.copy(s.fx.position)
  const dir = new Vector3().subVectors(point, c).applyQuaternion(q0).normalize()
  st.hits.push({ dir, age: 0, power })
  if (st.hits.length > HITS) st.hits.shift()
}

/** A ward of six-sided panes. Assembles cell by cell, glows where it meets the ground, and ripples when struck. */
export const barrier: ShapeKind<BarrierOptions> = {
  name: 'barrier',
  capacity: 24,
  extra: 1 + HITS,
  order: 28,
  defaults: {
    form: 'dome',
    arc: 62,
    build: [
      [0, 0],
      [0.5, 1, 'quadOut'],
      [1, 1],
    ],
    erode: [
      [0, 0],
      [0.5, 0],
      [1, 1],
    ],
    enter: 0.6,
    exit: 0.6,
    fill: 0.35,
    cover: 0.3,
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const hits = Array.from({ length: HITS }, (_, i) => v(6 + i))
    const cell = attribute('cell', 'vec3')
    const rnd = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))).mul(4375.5))
    // How strongly any ripple is passing through a direction right now.
    const ripple = (dir: N): N => {
      let sum: N = float(0)
      for (const h of hits) {
        const apart = length(dir.sub(h.xyz))
        const age = h.w.fract().mul(4)
        const power = h.w.floor().mul(0.1)
        const front = apart.sub(age.mul(1.9))
        const wave = exp(front.mul(front).mul(-55)).add(
          exp(apart.mul(apart).mul(-26))
            .mul(exp(age.mul(-5)))
            .mul(1.6),
        )
        sum = sum.add(wave.mul(power).mul(exp(age.mul(-1.7))))
      }
      return sum
    }
    const wave = ripple(cell).toVar()
    const from = e.x.greaterThan(0.5).select(vec3(0, 0, -1), vec3(0, 1, 0))
    const angle = dot(cell, from).clamp(-1, 1).acos()
    // Assembles from the crown down, with some disorder.
    const t = e.z
      .mul(1.7)
      .sub(angle.div(e.y.max(0.1)).mul(0.5))
      .sub(rnd.mul(0.2))
      .clamp(0, 1)
    const size = smoothstep(0, 1, t).mul(angle.lessThan(e.y).select(1, 0)).toVar()
    const local = cell.add(positionGeometry.sub(cell).mul(size)).mul(size.oneMinus().mul(0.35).add(1).sub(wave.mul(0.05)))
    const position = f.place(local)
    const edge = varying(attribute('edge', 'float'))
    const n = varying(f.turn(positionGeometry)).normalize()
    const view = normalize(varying(cameraPosition.sub(position)))
    const rim = pow(abs(dot(n, view)).oneMinus().max(0), 2.2)
    const w = varying(wave)
    const lit = varying(ripple(normalize(positionGeometry)))
    const id = flat(vec2(rnd, e.w))
    const arriving = varying(size)
    const line = smoothstep(0.88, 0.965, edge)
    const shimmer = noiseAt(vec2(id.x.mul(7), f.age.mul(0.08).add(id.x))).x
    const cells = smoothstep(0.55, 0.75, shimmer)
    const near = shade
      .behind()
      .sub(varying(cameraPosition.sub(position)).dot(cameraWorldMatrix.element(2).xyz))
      .max(0)
    const contact = smoothstep(0.3, 0, near.div(f.scale.x.max(0.1).sqrt()))
    const born = smoothstep(0.5, 1, arriving)
      .oneMinus()
      .mul(smoothstep(0, 0.1, arriving))
    const value = line
      .mul(rim.mul(0.55).add(0.36))
      .add(edge.max(0).pow(4).mul(0.1).add(cells.mul(0.1)).add(rim.mul(0.34)).add(0.05).mul(id.y))
      .add(lit.mul(line.mul(0.9).add(0.55)))
      .add(w.mul(0.2))
      .add(contact.mul(0.85))
      .add(born.mul(0.6))
      .clamp(0, 1.2)
    const grain = even(noiseAt(vec2(id.x.mul(3.1).add(f.seed), id.x.mul(1.7))).y)
    const keep = smoothstep(f.erode.mul(1.15).sub(0.12), f.erode.mul(1.15).add(0.001), grain)
    const m = value.min(1).mul(keep).mul(frontFacing.select(1, 0.42)).mul(f.alpha)
    const heat = value.mul(0.86).oneMinus().clamp(0.02, 0.8)
    return {
      geometry: honeycomb(6),
      material: fxMaterial(shade, { name: 'barrier', position, color: shade.glow(f.row, heat).mul(m).mul(f.glow), alpha: m.mul(f.cover) }),
    }
  },
  write(d, i, o, k, s) {
    const st = barrierState(s)
    const dt = s.age - st.last
    st.last = s.age
    for (const h of st.hits) h.age += dt
    st.hits = st.hits.filter((h) => h.age < 3.9)
    const r = s.value(o.radius, 1.5) * k
    d[i + 8] = d[i + 9] = d[i + 10] = r
    d[i + 20] = o.form === 'shield' ? 1 : 0
    d[i + 21] = o.form === 'shield' ? ((o.arc ?? 62) * Math.PI) / 180 : o.form === 'sphere' ? 3.2 : 1.66
    d[i + 22] = s.value(o.build, 1)
    d[i + 23] = o.fill ?? 0.35
    for (let n = 0; n < HITS; n++) {
      const h = st.hits[n]
      const at = i + 24 + n * 4
      // Power and age share a number: tenths of power before the point, a quarter of the age after it.
      if (h) d.set([h.dir.x, h.dir.y, h.dir.z, Math.round(Math.min(9, h.power) * 10) + Math.min(0.999, h.age / 4)], at)
      else d.set([0, 0, 0, 0], at)
    }
  },
}

/** Six-sided cells (and twelve five-sided ones) covering a sphere. `edge` is 0 in the middle of a cell and 1 at its border. */
function honeycomb(detail: number): THREE.BufferGeometry {
  const ico = mergeVertices(new THREE.IcosahedronGeometry(1, detail - 1).deleteAttribute('uv').deleteAttribute('normal'))
  const p = ico.attributes.position
  const idx = ico.index as THREE.BufferAttribute
  const at = (i: number) => new Vector3().fromBufferAttribute(p, i).normalize()
  const around: Vector3[][] = Array.from({ length: p.count }, () => [])
  for (let i = 0; i < idx.count; i += 3) {
    const tri = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)]
    const mid = at(tri[0]).add(at(tri[1])).add(at(tri[2])).normalize()
    for (const t of tri) around[t].push(mid)
  }
  const pos: number[] = []
  const cell: number[] = []
  const edge: number[] = []
  const x = new Vector3()
  const y = new Vector3()
  around.forEach((corners, i) => {
    const c = at(i)
    x.set(Math.abs(c.y) < 0.9 ? 0 : 1, Math.abs(c.y) < 0.9 ? 1 : 0, 0)
      .cross(c)
      .normalize()
    y.crossVectors(c, x)
    const angle = (q: Vector3) => Math.atan2(q.dot(y), q.dot(x))
    corners.sort((a, b) => angle(a) - angle(b))
    const mid = corners.reduce((s, q) => s.add(q), new Vector3()).normalize()
    for (let j = 0; j < corners.length; j++) {
      const [a, b] = [corners[j], corners[(j + 1) % corners.length]]
      pos.push(...mid, ...a, ...b)
      for (let k = 0; k < 3; k++) cell.push(...mid)
      edge.push(0, 1, 1)
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('cell', new THREE.Float32BufferAttribute(cell, 3))
  g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1))
  return g
}

export interface PortalOptions extends ShapeOptions {
  radius: Track
  /** Width over height. */
  aspect?: number
  /** Palette seen inside. */
  inside?: string
  /** Turns per second. */
  spin?: number
}

/** A torn hole in the air with a storm turning inside it. Faces along its up axis. */
export const portal: ShapeKind<PortalOptions> = {
  name: 'portal',
  capacity: 16,
  extra: 1,
  order: 22,
  defaults: {
    radius: [
      [0, 0],
      [0.3, 1.15, 'expoOut'],
      [0.5, 1],
      [0.6, 1.08],
      [1, 0, 'expoIn'],
    ],
    enter: 0.7,
    exit: 0.4,
    spin: 0.12,
    aspect: 0.72,
    inside: 'void',
    cover: 1,
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const flatP = positionGeometry.xy.mul(2.7)
    const position = f.turn(vec3(flatP.x.mul(f.scale.x), 0, flatP.y.negate().mul(f.scale.y))).add(f.pos)
    const p = varying(flatP)
    const inside = flat(e.x)
    const spin = flat(e.y)
    // Which way we look into it, in its own plane, to fake depth.
    const inv = vec4(f.quat.xyz.negate(), f.quat.w)
    const toEye = cameraPosition.sub(position)
    const local = toEye.add(cross(inv.xyz, cross(inv.xyz, toEye).add(toEye.mul(inv.w))).mul(2))
    const eye = varying(local)
    const slope = vec2(eye.x, eye.z.negate()).div(max(abs(eye.y), length(eye).mul(0.25)))
    const r = length(p)
    const a = atan(p.y, p.x).div(PI2)
    const torn = noiseAt(vec2(a.mul(2).add(f.age.mul(0.05)), f.age.mul(0.22).add(f.seed)))
      .x.mul(0.65)
      .add(noiseAt(vec2(a.mul(5).sub(f.age.mul(0.08)), f.age.mul(0.35))).y.mul(0.35))
    const edge = even(torn).mul(0.2).add(0.86)
    const layer = (depth: number, wind: number, scale: number): N => {
      const q = p.sub(slope.mul(depth))
      const qr = length(q).add(0.02)
      const swirl = atan(q.y, q.x)
        .div(PI2)
        .add(wind / 6)
        .sub(qr.log().mul(wind * 0.16))
        .add(f.age.mul(spin))
      return even(
        noiseAt(
          vec2(
            swirl.mul(2),
            qr
              .log()
              .mul(0.28 * scale)
              .add(f.age.mul(0.12))
              .add(depth),
          ),
        ).x,
      )
    }
    const near = layer(0.12, 2.6, 1)
    const far = layer(0.45, 3.4, 1.5)
    const core = smoothstep(0.75, 0.0, length(p.sub(slope.mul(0.6))))
    const storm = near
      .mul(0.55)
      .add(far.mul(0.5))
      .mul(smoothstep(0.05, 0.9, r).mul(0.75).add(0.25))
    const stars = smoothstep(0.86, 0.97, noiseAt(p.sub(slope.mul(0.8)).mul(1.7)).a)
    const hole = smoothstep(edge.add(0.015), edge.sub(0.015), r)
    const back = shade
      .glow(inside, float(0.98).sub(storm.mul(storm).mul(0.62)).sub(core.mul(0.34)))
      .add(shade.glow(inside, 0.15).mul(stars).mul(0.35))
    // The rim: a white-hot line, then tongues of light licking outward.
    const line = exp(abs(r.sub(edge)).mul(-26))
    const lick = noiseAt(vec2(a.mul(4).add(f.age.mul(0.16)), r.mul(0.35).sub(f.age.mul(0.5)))).x
    const flare = smoothstep(edge.add(0.42), edge, r)
      .mul(smoothstep(edge.sub(0.12), edge, r))
      .mul(even(lick))
    const rim = max(line, flare.mul(0.85)).clamp(0, 1)
    const outside = smoothstep(1.35, 1.15, r)
    const m = shade.soft(0.2).mul(f.alpha).mul(outside)
    const color = back.mul(hole).add(shade.glow(f.row, rim.mul(1.05).oneMinus().clamp(0, 0.8)).mul(rim).mul(f.glow))
    return {
      geometry: new THREE.PlaneGeometry(1, 1),
      material: fxMaterial(shade, { name: 'portal', position, color: color.mul(m), alpha: max(hole, rim.mul(0.35)).mul(m).mul(f.cover) }),
    }
  },
  write(d, i, o, k, s) {
    const r = s.value(o.radius, 1) * k
    d[i + 8] = r * (o.aspect ?? 0.72)
    d[i + 9] = r
    d[i + 20] = s.fx.vfx.palettes.row(o.inside ?? 'void')
    d[i + 21] = o.spin ?? 0.12
  },
}

export interface BlackHoleOptions extends ShapeOptions {
  /** Radius of the dark sphere, in meters. */
  radius: Track
  /** Brightness of the disk. */
  disk?: Track
  /** How far the disk reaches, in radii. */
  reach?: number
}

/** Rays bend this far out, in radii of the hole. */
const LENS = 10

/**
 * A black hole. Follows light rays as they bend around it, so the disk wraps
 * over the top, stars smear into a ring, and the scene behind it warps.
 */
export const blackHole: ShapeKind<BlackHoleOptions> = {
  name: 'black-hole',
  capacity: 4,
  extra: 1,
  order: 70,
  defaults: {
    radius: [
      [0, 0],
      [0.35, 1.2, 'expoOut'],
      [0.5, 1],
      [0.8, 1.25, 'sineIn'],
      [1, 0, 'expoIn'],
    ],
    enter: 1.1,
    exit: 0.7,
    reach: 6.2,
    disk: [
      [0, 0],
      [0.3, 0.2],
      [0.5, 1],
      [0.8, 1.6],
      [1, 0],
    ],
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const right = cameraWorldMatrix.element(0).xyz
    const up = cameraWorldMatrix.element(1).xyz
    const size = f.scale.x.mul(LENS * 2.1)
    const position = f.pos.add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size)))
    const center = flat(f.pos)
    const quat = flat(f.quat)
    const radius = flat(f.scale.x)
    const disk = flat(e.x)
    const reach = flat(e.y)
    const world = varying(position)
    const inv = vec4(quat.xyz.negate(), quat.w)
    const intoDisk = (d: N): N => d.add(cross(inv.xyz, cross(inv.xyz, d).add(d.mul(inv.w))).mul(2))
    const outOfDisk = (d: N): N => d.add(cross(quat.xyz, cross(quat.xyz, d).add(d.mul(quat.w))).mul(2))
    const screen = shade.screenCopy
    const out = Fn(() => {
      const dir = intoDisk(normalize(world.sub(cameraPosition))).toVar()
      const eye = intoDisk(cameraPosition.sub(center)).div(radius).toVar()
      // Skip straight to where bending starts to matter.
      const b = dot(eye, dir)
      const c = dot(eye, eye).sub(LENS * LENS)
      const disc = b.mul(b).sub(c)
      const start = max(b.negate().sub(sqrt(max(disc, 0))), 0)
      const pos = eye.add(dir.mul(start)).toVar()
      const closest = length(eye.sub(dir.mul(b)))
      const vel = dir.toVar()
      const h = cross(pos, vel)
      const h2 = dot(h, h).toVar()
      const light = vec3(0).toVar()
      const through = float(1).toVar()
      const swallowed = float(0).toVar()
      const last = pos.y.toVar()
      Loop({ start: 0, end: 46, type: 'int', condition: '<' }, () => {
        const r2 = dot(pos, pos).toVar()
        const r = sqrt(r2)
        // Longer strides far out, short ones near the hole.
        const step = clamp(r.mul(0.13), 0.07, 1.4)
        vel.addAssign(pos.mul(h2.mul(-1.5).div(r2.mul(r2).mul(r))).mul(step))
        const before = pos.toVar()
        pos.addAssign(vel.mul(step))
        If(pos.y.mul(last).lessThan(0), () => {
          const k = abs(last).div(max(abs(last).add(abs(pos.y)), 1e-4))
          const hit = mix(before, pos, k)
          const d = length(hit.xz)
          If(d.greaterThan(2.1).and(d.lessThan(reach)), () => {
            const t = d.sub(2.1).div(reach.sub(2.1))
            // Inner parts orbit faster. Two copies, crossfaded, keep the streaks from winding up.
            const speed = pow(d.max(2), -1.5).mul(2.6)
            const around = atan(hit.z, hit.x).div(PI2)
            const streaks = (o: number): N => {
              const life = fract(f.age.mul(0.2).add(o))
              const turn = around.add(speed.mul(life.sub(0.5)).mul(5).div(PI2))
              const fine = noiseAt(vec2(turn.mul(2).add(o * 3.7), d.mul(0.42)))
                .x.mul(0.5)
                .add(noiseAt(vec2(turn.mul(3), d.mul(1.1).add(o))).y.mul(0.5))
              return even(fine).mul(abs(life.sub(0.5)).mul(2).oneMinus())
            }
            const gas = streaks(0).add(streaks(0.5))
            const band = smoothstep(0, 0.05, t).mul(pow(t.oneMinus().max(0), 1.3))
            const dense = band.mul(gas.mul(1.25).add(0.12)).clamp(0, 1)
            // Brighter where the gas comes toward us.
            const beam = dot(normalize(vec3(hit.z.negate(), 0, hit.x)), vel)
              .mul(0.75)
              .add(1)
            const heat = t.mul(0.72).add(dense.oneMinus().mul(0.3)).clamp(0.02, 0.92)
            light.addAssign(shade.glow(f.row, heat).mul(dense).mul(through).mul(beam.mul(beam)).mul(disk))
            through.mulAssign(dense.mul(0.85).mul(disk.min(1)).oneMinus())
          })
        })
        last.assign(pos.y)
        If(dot(pos, pos).lessThan(1.02), () => {
          swallowed.assign(1)
        })
        If(
          swallowed.greaterThan(0).or(
            dot(pos, pos)
              .greaterThan((LENS + 1) ** 2)
              .and(dot(pos, vel).greaterThan(0)),
          ),
          () => {
            Break()
          },
        )
      })
      // Light that escapes comes from wherever the bent ray ends up pointing.
      const far = cameraPosition.add(outOfDisk(normalize(vel)).mul(400))
      const clip = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(far, 1))
      const bent = clip.xy.div(max(clip.w, 0.01)).mul(vec2(0.5, -0.5)).add(0.5)
      const window = smoothstep(LENS * 0.94, LENS * 0.3, closest)
      // Mirror at the screen's edge: there is nothing drawn beyond it to show.
      const aim = mix(screenUV, bent, window)
      const seen = abs(fract(aim.mul(0.5)).mul(2).sub(1)).oneMinus()
      const lens = screen.sample(clamp(seen, vec2(0.002), vec2(0.998))).rgb
      const ring = exp(abs(closest.sub(2.62)).mul(-9)).mul(swallowed.oneMinus())
      light.addAssign(shade.glow(f.row, 0.12).mul(ring).mul(0.5).mul(disk).mul(through))
      const behind = lens.mul(swallowed.oneMinus()).mul(through)
      const a = smoothstep(LENS * 0.98, LENS * 0.8, closest)
      return vec4(behind.add(light.mul(f.glow)).mul(a), a)
    })()
    return {
      geometry: new THREE.PlaneGeometry(1, 1),
      material: fxMaterial(shade, { name: 'black-hole', position, color: out.rgb.mul(f.alpha), alpha: out.a.mul(f.alpha), air: false }),
    }
  },
  write(d, i, o, k, s) {
    d[i + 8] = Math.max(1e-3, s.value(o.radius, 1) * k)
    d[i + 20] = s.value(o.disk, 1)
    d[i + 21] = o.reach ?? 6.2
  },
}

/** Writes the hole's distance and nothing else, so fog and focus treat it as solid instead of seeing through it. */
export const blackHoleDepth: ShapeKind<BlackHoleOptions> = {
  ...blackHole,
  name: 'black-hole-depth',
  order: 71,
  build(_shade, v) {
    const f = unpack(v)
    const right = cameraWorldMatrix.element(0).xyz
    const up = cameraWorldMatrix.element(1).xyz
    const m = new THREE.NodeMaterial()
    m.name = 'vfx:black-hole-depth'
    m.transparent = true
    m.colorWrite = false
    m.lights = m.fog = false
    // The shadow is about 2.6 times as wide as the hole that casts it.
    m.positionNode = f.pos.add(right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(f.scale.x.mul(2.5)))
    m.outputNode = vec4(0, 0, 0, 1)
    return { geometry: new THREE.CircleGeometry(1, 48), material: m }
  },
}

export interface FunnelOptions extends ShapeOptions {
  height: Track
  /** Radius at the top. */
  radius: Track
  /** Radius at the ground, as a share of the top. */
  foot?: number
  /** Flare: 1 is a cone, and higher stays narrow until near the top. */
  flare?: number
  /** Turns per second. */
  spin?: number
  /** How far it leans and snakes, as a share of its height. */
  sway?: number
  /** Nested walls. */
  layers?: number
  /** How much sunlight it catches. Dust and cloud want 1, and pure energy wants 0. */
  lit?: number
}

/** A tornado, whirlwind, or rising column: nested walls of torn cloud, winding upward. */
export const funnel: ShapeKind<FunnelOptions> = {
  name: 'funnel',
  capacity: 60,
  extra: 2,
  order: 24,
  defaults: {
    foot: 0.18,
    flare: 1.9,
    spin: 0.9,
    sway: 0.09,
    layers: 4,
    lit: 1,
    glow: 0.04,
    cover: 0.9,
    enter: 0.9,
    exit: 0.8,
    erode: [
      [0, 1],
      [0.5, 0.22, 'quadOut'],
      [1, 1],
    ],
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const g = v(6)
    const y = positionGeometry.y.add(0.5)
    const ring = positionGeometry.xz
    const profile = pow(y.max(0), e.y).mul(e.x.oneMinus()).add(e.x)
    const s = f.vert.seed.mul(9)
    const t = f.vert.age
    const snake = vec2(
      sin(y.mul(3.1).sub(t.mul(1.1)).add(s)).add(sin(y.mul(6.7).sub(t.mul(1.9))).mul(0.35)),
      cos(y.mul(2.7).sub(t.mul(0.9)).add(s.mul(1.7))).add(cos(y.mul(5.9).add(t.mul(1.6))).mul(0.35)),
    )
      .mul(y.mul(y.oneMinus().mul(0.8).add(0.6)))
      .mul(e.w)
      .mul(f.scale.y)
    const breathe = sin(y.mul(17).sub(t.mul(9)).add(s))
      .mul(0.045)
      .add(1)
    const r = f.scale.x.mul(profile).mul(breathe).mul(g.x)
    const local = vec3(ring.x.mul(r).add(snake.x), y.mul(f.scale.y), ring.y.mul(r).add(snake.y))
    const position = f.turn(local).add(f.pos)
    const n = varying(f.turn(normalize(vec3(ring.x, -0.25, ring.y))))
    const view = normalize(varying(cameraPosition.sub(position)))
    // Distance along the wall in radii, so streaks keep their proportions where it narrows.
    let wound: N = float(0)
    for (let j = 0; j < 8; j++)
      wound = wound.add(
        y.div(8).div(
          pow(y.mul((j + 0.5) / 8).max(0), e.y)
            .mul(e.x.oneMinus())
            .add(e.x),
        ),
      )
    const st = varying(vec3(atan(ring.y, ring.x).div(PI2), y, wound.mul(f.scale.y.div(f.scale.x.max(0.01)))))
    const nn = normalize(n)
    const facing = abs(dot(nn, view))
    const spin = flat(e.z)
    const layer = flat(g.x)
    const around = st.x.add(f.age.mul(spin).mul(layer.reciprocal())).sub(st.z.mul(0.07))
    const wide = noiseAt(vec2(around, st.z.mul(0.42).sub(f.age.mul(0.16)).add(f.seed).add(layer))).x
    const fine = noiseAt(vec2(around.mul(2), st.z.mul(1.5).sub(f.age.mul(0.4)).add(layer.mul(3)))).y
    const cloud = even(wide.mul(0.5).add(fine.mul(0.5)))
    const ends = smoothstep(0, 0.05, st.y).mul(smoothstep(1, 0.86, st.y))
    const { mask, depth } = cut(cloud.mul(ends.mul(0.7).add(0.3)), f.erode.add(ends.oneMinus().mul(0.5)), 0.16)
    const m = mask
      .mul(smoothstep(0.02, 0.42, facing))
      .mul(shade.soft(f.scale.x.mul(0.2).clamp(0.1, 6)))
      .mul(f.alpha)
    const heat = depth.mul(0.62).oneMinus().sub(0.12)
    const lit = shade
      .lit(shade.tint(f.row, heat.sub(0.05)), nn.mul(frontFacing.select(1, -1)), 0.4, position)
      .mul(depth.mul(0.5).add(0.6))
      .mul(flat(g.y))
    return {
      geometry: new THREE.CylinderGeometry(1, 1, 1, 44, 40, true),
      material: fxMaterial(shade, {
        name: 'funnel',
        position,
        color: shade.glow(f.row, heat).mul(f.glow).add(lit).mul(m),
        alpha: m.mul(f.cover),
      }),
    }
  },
  count: (o) => o.layers ?? 4,
  write(d, i, o, k, s, n) {
    const layers = o.layers ?? 4
    d[i + 8] = s.value(o.radius, 3) * k
    d[i + 9] = s.value(o.height, 12) * k
    d[i + 20] = o.foot ?? 0.18
    d[i + 21] = o.flare ?? 1.9
    d[i + 22] = o.spin ?? 0.9
    d[i + 23] = o.sway ?? 0.09
    // Drawn from the inside out.
    d[i + 24] = 0.42 + (0.58 * (n + 1)) / layers
    d[i + 25] = o.lit ?? 0.8
    d[i + 14] = Math.min(1, d[i + 14] + n * 0.05)
  },
}
