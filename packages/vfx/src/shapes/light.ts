import { noiseAt } from '@gf/render'
import {
  abs,
  atan,
  cameraPosition,
  cameraWorldMatrix,
  cos,
  dot,
  float,
  length,
  max,
  mix,
  type N,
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
import * as THREE from 'three/webgpu'
import { even, flat, fxMaterial } from '../nodes.ts'
import { cut, type ShapeKind, type ShapeOptions, unpack } from '../shape.ts'
import type { Track } from '../track.ts'

const PI2 = Math.PI * 2

export interface FlareOptions extends ShapeOptions {
  /** Meters across. */
  size: Track
  /**
   * `glow` is a soft ball of light, `star` has long thin rays, `burst` is a
   * jagged comic-book flash, and `disc` is flat and hard-edged.
   */
  style?: 'glow' | 'star' | 'burst' | 'disc'
  /** Width over height. Above 1 stretches it into a lens streak. */
  stretch?: number
  /** Turns per second. */
  spin?: number
  /** Fade distance into surfaces, in meters. */
  soft?: number
}

/** A sprite of light that always faces the camera. */
export const flare: ShapeKind<FlareOptions> = {
  name: 'flare',
  capacity: 256,
  extra: 1,
  order: 48,
  defaults: { cover: 0 },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const corner = positionGeometry.xy
    const a = e.y
    const c = vec2(corner.x.mul(cos(a)).sub(corner.y.mul(sin(a))), corner.x.mul(sin(a)).add(corner.y.mul(cos(a))))
    const right = cameraWorldMatrix.element(0).xyz
    const up = cameraWorldMatrix.element(1).xyz
    // Pull it toward the camera, so a flash isn't buried in what it hit.
    const lift = normalize(cameraPosition.sub(f.pos)).mul(f.scale.y.mul(0.2).min(2))
    const position = f.pos
      .add(right.mul(c.x.mul(f.scale.x)))
      .add(up.mul(c.y.mul(f.scale.y)))
      .add(lift)
    const p = varying(corner.mul(2))
    const style = flat(e.x)
    const d = length(p)
    const ang = atan(p.y, p.x).div(PI2).add(0.5)
    const glow = pow(d.oneMinus().max(0), 2.2)
    const ray = (x: N, y: N, thin: number): N =>
      max(float(1).sub(abs(x).mul(thin).mul(abs(y).add(0.09))), 0).mul(max(abs(y).oneMinus(), 0).pow(1.5))
    const star = max(ray(p.x, p.y, 26), ray(p.y, p.x, 26))
      .add(pow(d.mul(2.4).oneMinus().max(0), 1.5))
      .clamp(0, 1)
    const jag = noiseAt(vec2(ang.mul(2), f.seed.mul(9.7)))
      .x.mul(0.55)
      .add(noiseAt(vec2(ang.mul(5), f.seed.mul(3.1).add(0.4))).y.mul(0.45))
    const reach = smoothstep(0.3, 0.72, jag).mul(0.72).add(0.24)
    const burst = float(1).sub(d.div(reach)).clamp(0, 1)
    const disc = smoothstep(1, 0.9, d)
    const value = style.lessThan(0.5).select(glow, style.lessThan(1.5).select(star, style.lessThan(2.5).select(burst, disc)))
    const hard = style.greaterThan(1.5)
    const { mask, depth } = cut(value, f.erode, 0.1)
    const m = hard.select(mask, value.mul(f.erode.oneMinus())).mul(shade.soft(flat(e.z)))
    const heat = hard.select(depth.mul(2.4).oneMinus().clamp(0, 1), value.max(0).pow(0.7).oneMinus())
    return {
      geometry: new THREE.PlaneGeometry(1, 1),
      material: fxMaterial(shade, {
        name: 'flare',
        position,
        color: shade.glow(f.row, heat).mul(m).mul(f.glow).mul(f.alpha),
        alpha: m.mul(f.cover).mul(f.alpha),
      }),
    }
  },
  write(d, i, o, k, s) {
    const size = s.value(o.size, 1) * k
    d[i + 8] = size * (o.stretch ?? 1)
    d[i + 9] = size
    d[i + 10] = size
    d[i + 20] = { glow: 0, star: 1, burst: 2, disc: 3 }[o.style ?? 'glow']
    d[i + 21] = (o.turn ?? s.seed * PI2 * (o.style === 'burst' ? 1 : 0)) + (o.spin ?? 0) * s.age * PI2
    d[i + 22] = o.soft ?? size * 0.25
  },
}

export interface RingOptions extends ShapeOptions {
  /** Outer radius in meters. */
  radius: Track
  /** Thickness as a share of the radius. */
  width?: Track
  /** How far the outer lip stands up, in meters. */
  height?: Track
  /** `shock` has a hard front and ragged tail, `line` is thin and clean, `wave` is a soft swell. */
  style?: 'shock' | 'line' | 'wave'
}

/** An expanding ring in the plane across its up axis. */
export const ring: ShapeKind<RingOptions> = {
  name: 'ring',
  capacity: 128,
  extra: 1,
  order: 30,
  defaults: { cover: 0.35 },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const u = positionGeometry.x.add(0.5)
    const w = positionGeometry.y.add(0.5)
    const a = u.mul(PI2)
    const r = float(1).sub(w.oneMinus().mul(e.x))
    // Highest at the lip, like a wave about to break, and uneven like one.
    const tongue = even(noiseAt(vec2(u.mul(3), f.seed.mul(7))).x)
      .mul(0.9)
      .add(0.35)
    const crest = w.mul(w).mul(e.y).mul(tongue).add(0.03)
    const local = vec3(cos(a).mul(r).mul(f.scale.x), crest, sin(a).mul(r).mul(f.scale.x))
    const position = f.turn(local).add(f.pos)
    // Where the lip turns side-on to the camera its layers pile up into two bright horns, so it fades there.
    const [rise, run] = [w.mul(2).mul(e.y).mul(tongue), e.x.mul(f.scale.x).max(1e-3)]
    const steep = rise.div(rise.mul(rise).add(run.mul(run)).sqrt())
    const face = normalize(vec3(cos(a).mul(rise).negate(), run, sin(a).mul(rise).negate()))
    const seen = abs(dot(f.turn(face), normalize(cameraPosition.sub(position))))
    const side = varying(mix(float(1), smoothstep(0.02, 0.6, seen), steep))
    const st = varying(vec2(u, w))
    const style = flat(e.z)
    const t = st.y
    // Streaks thrown outward: fine around the ring, long across it.
    const streak = noiseAt(vec2(st.x.mul(5), t.mul(0.35).sub(f.life.mul(0.5)).add(f.seed)))
      .x.mul(0.6)
      .add(noiseAt(vec2(st.x.mul(14), t.mul(0.5).sub(f.life.mul(0.9)).add(f.seed.mul(3)))).y.mul(0.4))
    const front = pow(t.max(0), 2.2).mul(smoothstep(1, 0.95, t))
    const shock = front.mul(streak.mul(1.5).add(0.15))
    const line = smoothstep(0.5, 0, abs(t.sub(0.5))).pow(1.5)
    const wave = sin(t.mul(Math.PI)).max(0).pow(1.4).mul(streak.mul(0.7).add(0.5))
    const value = style.lessThan(0.5).select(shock, style.lessThan(1.5).select(line, wave)).clamp(0, 1)
    const { mask, depth } = cut(value, f.erode.mul(0.95).add(0.04), 0.09)
    const m = mask.mul(shade.soft(0.25)).mul(f.alpha).mul(side)
    const heat = depth.mul(1.12).oneMinus().clamp(0, 1)
    return {
      geometry: new THREE.PlaneGeometry(1, 1, 128, 5),
      material: fxMaterial(shade, { name: 'ring', position, color: shade.glow(f.row, heat).mul(m).mul(f.glow), alpha: m.mul(f.cover) }),
    }
  },
  write(d, i, o, k, s) {
    d[i + 8] = s.value(o.radius, 1) * k
    d[i + 20] = s.value(o.width, 0.35)
    d[i + 21] = s.value(o.height, 0) * k
    d[i + 22] = { shock: 0, line: 1, wave: 2 }[o.style ?? 'shock']
  },
}

export interface DomeOptions extends ShapeOptions {
  radius: Track
  /** Height over radius. */
  squash?: number
  /** `half` stops at the ground. */
  half?: boolean
  /** Rough streaks across the shell, 0..1. */
  rough?: number
}

/** A thin expanding shell: brightest at its silhouette. */
export const dome: ShapeKind<DomeOptions> = {
  name: 'dome',
  capacity: 32,
  extra: 1,
  order: 26,
  defaults: { cover: 0.2 },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const phi = uv().x.mul(PI2)
    // A half dome folds the sphere's polar angle in two, so both use one grid.
    const theta = uv()
      .y.oneMinus()
      .mul(e.x.greaterThan(0.5).select(Math.PI / 2, Math.PI))
    const sphere = vec3(cos(phi).mul(sin(theta)), cos(theta), sin(phi).mul(sin(theta)))
    const position = f.place(sphere)
    const normal = varying(f.turn(sphere))
    const view = varying(cameraPosition.sub(position))
    const q = varying(vec3(phi, cos(theta), 0))
    const ndv = abs(dot(normalize(normal), normalize(view)))
    const rim = pow(ndv.oneMinus().max(0), 2.4)
    const swirl = noiseAt(vec2(q.x.div(PI2).mul(3), q.y.mul(0.8).sub(f.life.mul(0.7)).add(f.seed))).x
    const value = rim
      .mul(mix(float(1), swirl.mul(1.8), flat(e.y)))
      .add(smoothstep(0.55, 0.75, swirl).mul(flat(e.y)).mul(0.16))
      .clamp(0, 1)
    const { mask, depth } = cut(value, f.erode.mul(0.9).add(0.05), 0.35)
    const m = mask.mul(shade.soft(0.5)).mul(f.alpha)
    return {
      geometry: new THREE.PlaneGeometry(1, 1, 56, 28),
      material: fxMaterial(shade, {
        name: 'dome',
        position,
        color: shade.glow(f.row, depth.mul(1.3).oneMinus().clamp(0.02, 1)).mul(m).mul(f.glow),
        alpha: m.mul(f.cover),
      }),
    }
  },
  write(d, i, o, k, s) {
    const r = s.value(o.radius, 1) * k
    d[i + 8] = r
    d[i + 9] = r * (o.squash ?? 1)
    d[i + 10] = r
    d[i + 20] = o.half ? 1 : 0
    d[i + 21] = o.rough ?? 0.6
  },
}

export interface SlashOptions extends ShapeOptions {
  /** Degrees swept, centered on forward. */
  arc?: number
  /** Distance from the wielder to the blade's tip. */
  radius?: Track
  /** Depth of the crescent at its thickest, in meters. */
  width?: Track
  /** How far the blade has come, 0..1, and how far the tail has faded. */
  head?: Track
  tail?: Track
  /** Rise from start to end, in meters. */
  rise?: number
  /** Tilt around forward in degrees: 0 is level, 90 is straight down. */
  roll?: number
  /** How far the inner edge rises, as a share of the width. Keeps a level slash visible from behind. */
  lift?: number
  /** Swing right to left. */
  flip?: boolean
  /** Raggedness of the inner edge, 0..1. */
  rough?: number
}

/** A sword's arc: razor-sharp outside, torn into streaks inside. */
export const slash: ShapeKind<SlashOptions> = {
  name: 'slash',
  capacity: 96,
  extra: 2,
  order: 40,
  defaults: {
    cover: 0.75,
    head: [
      [0, 0],
      [0.32, 1.02, 'cubicOut'],
      [1, 1.02],
    ],
    tail: [
      [0, 0],
      [0.25, 0],
      [1, 0.72, 'quadIn'],
    ],
    erode: [
      [0, 0],
      [0.3, 0.02],
      [1, 1, 'quadIn'],
    ],
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const g = v(6)
    const u = positionGeometry.x.add(0.5)
    const w = positionGeometry.y.add(0.5)
    const a = u.sub(0.5).mul(e.x)
    // Thickest past the middle of the swing, and drawn to a point at both ends.
    const shape = pow(sin(pow(u.max(0), 0.8).mul(Math.PI)).max(0), 0.75)
    const r = e.y.sub(w.oneMinus().mul(e.z).mul(shape))
    const local = vec3(sin(a).mul(r), u.sub(0.5).mul(e.w).add(w.oneMinus().mul(e.z).mul(shape).mul(g.w)), cos(a).mul(r).negate())
    const position = f.turn(local).add(f.pos)
    const st = varying(vec2(u, w))
    const head = flat(g.x)
    const tail = flat(g.y)
    const rough = flat(g.z)
    const s = st.x.sub(tail).div(max(head.sub(tail), 0.02))
    const inside = smoothstep(0, 0.06, s).mul(smoothstep(1.0, 0.97, s))
    const along = st.x.mul(0.55).sub(f.age.mul(0.7))
    const streak = noiseAt(vec2(along.add(f.seed), st.y.mul(1.3).add(f.seed.mul(5))))
      .x.mul(0.55)
      .add(noiseAt(vec2(along.mul(2.6).add(f.seed.mul(2)), st.y.mul(3.1))).y.mul(0.45))
    const outer = smoothstep(1.0, 0.965, st.y)
    const body = pow(st.y.max(0), 1.7).mul(mix(float(0.92), streak.mul(1.75), rough))
    const value = body.mul(outer).mul(s.clamp(0, 1).mul(0.6).add(0.45)).mul(inside).clamp(0, 1)
    const { mask, depth } = cut(value, f.erode.mul(0.95).add(0.05), 0.07)
    // Sheer toward the inside, so it reads as light and not as something solid.
    const m = mask
      .mul(f.alpha)
      .mul(shade.soft(0.08))
      .mul(smoothstep(-0.12, 0.6, depth))
    const heat = depth.mul(1.5).oneMinus().clamp(0, 1)
    return {
      geometry: new THREE.PlaneGeometry(1, 1, 64, 5),
      material: fxMaterial(shade, { name: 'slash', position, color: shade.glow(f.row, heat).mul(m).mul(f.glow), alpha: m.mul(f.cover) }),
    }
  },
  write(d, i, o, k, s) {
    const dir = o.flip ? -1 : 1
    d[i + 20] = ((o.arc ?? 150) / 180) * Math.PI * dir
    d[i + 21] = s.value(o.radius, 2) * k
    d[i + 22] = s.value(o.width, 0.9) * k
    d[i + 23] = (o.rise ?? 0) * k
    d[i + 24] = s.value(o.head, 1)
    d[i + 25] = s.value(o.tail, 0)
    d[i + 26] = o.rough ?? 0.85
    d[i + 27] = o.lift ?? 0.45
  },
}

export interface BeamOptions extends ShapeOptions {
  /** Meters along the shape's up axis. With `along: 'target'`, a share of the distance to the target. */
  length: Track
  radius: Track
  /** `core` is solid light, `sheath` is torn streaks spiraling around it, and `halo` is a soft envelope. */
  layer?: 'core' | 'sheath' | 'halo'
  /** Turns of the streaks along its length. */
  twist?: number
  /** Meters per second that the streaks run. */
  flow?: number
  /** Radius at each end as a share of the middle. */
  startWidth?: number
  endWidth?: number
}

/** One layer of a beam or pillar. `fx.beam` stacks all three. */
export const beam: ShapeKind<BeamOptions> = {
  name: 'beam',
  capacity: 96,
  extra: 2,
  order: 34,
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const g = v(6)
    const y = positionGeometry.y.add(0.5)
    const ring2 = positionGeometry.xz
    const mode = e.z
    const swell = smoothstep(0, 0.06, y).mul(e.w.oneMinus()).add(e.w)
    const close = smoothstep(1, 0.94, y).mul(g.x.oneMinus()).add(g.x)
    // Waves shorter than a few rings of the mesh would kink it.
    const waves = float(1.3)
      .div(f.scale.x.max(0.05))
      .min(float(50).div(e.y.max(0.1)))
    const wobble = sin(y.mul(e.y).mul(waves).sub(f.vert.age.mul(26)).add(f.vert.seed.mul(9)))
      .mul(0.06)
      .add(1)
    const r = f.scale.x.mul(swell).mul(close).mul(wobble)
    const local = vec3(ring2.x.mul(r), y.mul(e.y), ring2.y.mul(r))
    const position = f.turn(local).add(f.pos)
    const axis = f.turn(vec3(0, 1, 0))
    const view = cameraPosition.sub(position)
    const across = varying(view.sub(axis.mul(dot(view, axis))))
    const normal = varying(f.turn(vec3(ring2.x, 0, ring2.y)))
    const nv = abs(dot(normalize(normal), normalize(across))).clamp(0, 1)
    const st = varying(vec2(atan(ring2.y, ring2.x).div(PI2), y.mul(e.y)))
    const size = flat(f.scale.x.max(0.05))
    const m0 = flat(mode)
    const flow = flat(g.y)
    const twist = flat(g.z)
    const run = st.y.div(size.mul(22)).sub(f.age.mul(flow).div(size.mul(22)))
    const turnU = st.x.add(st.y.div(size.mul(44)).mul(twist))
    const streak = noiseAt(vec2(turnU.mul(2).add(f.seed), run))
      .x.mul(0.6)
      .add(noiseAt(vec2(turnU.mul(5), run.mul(2.3).add(f.seed))).y.mul(0.4))
    // Tongues of the streaks lick at the core's outline.
    const core = nv
      .mul(nv)
      .sub(
        even(streak)
          .mul(0.4)
          .mul(smoothstep(0.9, 0.2, nv)),
      )
      .clamp(0, 1)
    const sheath = streak
      .mul(1.5)
      .mul(smoothstep(0, 0.35, nv))
      .mul(0.95)
    const halo = nv.mul(nv).mul(0.8)
    const value = m0.lessThan(0.5).select(core, m0.lessThan(1.5).select(sheath, halo)).clamp(0, 1)
    const cutAt = m0.lessThan(0.5).select(f.erode.mul(0.9), m0.lessThan(1.5).select(f.erode.mul(0.6).add(0.52), f.erode))
    const { mask, depth } = cut(value, cutAt, 0.1)
    const m = m0
      .lessThan(1.5)
      .select(mask, value.mul(f.erode.oneMinus()))
      .mul(f.alpha)
      .mul(shade.soft(size.mul(0.3)))
    const heat = m0
      .lessThan(0.5)
      .select(
        depth.mul(1.3).oneMinus().clamp(0, 0.5),
        m0.lessThan(1.5).select(depth.mul(1.4).oneMinus().clamp(0, 1).mul(0.6).add(0.24), value.mul(0.5).oneMinus()),
      )
    return {
      geometry: new THREE.CylinderGeometry(1, 1, 1, 28, 48, true),
      material: fxMaterial(shade, {
        name: 'beam',
        position,
        side: THREE.FrontSide,
        color: shade.glow(f.row, heat).mul(m).mul(f.glow),
        alpha: m.mul(f.cover),
      }),
    }
  },
  write(d, i, o, k, s) {
    d[i + 8] = s.value(o.radius, 0.2) * k
    d[i + 21] =
      o.along === 'target' && s.fx.target ? s.fx.target.distanceTo(s.fx.position) * s.value(o.length, 1) : s.value(o.length, 10) * k
    d[i + 22] = { core: 0, sheath: 1, halo: 2 }[o.layer ?? 'core']
    d[i + 23] = o.startWidth ?? 1
    d[i + 24] = o.endWidth ?? 1
    d[i + 25] = (o.flow ?? 40) * k
    d[i + 26] = o.twist ?? 1
  },
}
