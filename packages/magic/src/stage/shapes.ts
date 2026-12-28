import { noiseAt } from '@gf/render'
import {
  abs,
  attribute,
  cameraPosition,
  dot,
  float,
  max,
  min,
  mix,
  type N,
  normalize,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  varying,
  vec2,
  vec3,
} from '@gf/render/tsl'
import { type ShapeKind, type ShapeOptions, type Track, unpack } from '@gf/vfx'
import { even, flat, fxMaterial } from '@gf/vfx/nodes'
import { Quaternion, Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import type { Magic } from '../cast/service.ts'

/** For a spell's `prepare`: have the shaders of these shapes compile while the game loads. */
export const shapesReady =
  (...kinds: ShapeKind<any>[]) =>
  (magic: Magic) => {
    for (const k of kinds) magic.vfx.gpu?.batch(k)
  }

export interface OrbOptions extends ShapeOptions {
  /** Meters. */
  radius: Track
  /** How far tongues reach past the surface, as a share of the radius. */
  rough?: number
  /** Speed of the churning. */
  speed?: number
  /** 0 is burning all through. 1 is a dark shell with light in the cracks, like cooling lava. */
  crust?: Track
}

/**
 * A ball of something alive: a small sun, a drop of storm, a molten rock. Its
 * surface boils, with bright cells, dark seams, and tongues that lick outward.
 */
export const orb: ShapeKind<OrbOptions> = {
  name: 'orb',
  capacity: 24,
  extra: 1,
  order: 30,
  defaults: {
    rough: 0.16,
    speed: 1,
    crust: 0,
    cover: 1,
    enter: 0.25,
    exit: 0.3,
    erode: [
      [0, 0],
      [0.5, 0],
      [1, 1],
    ],
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const q = positionGeometry
    const t = f.vert.age.mul(e.y)
    // Read the noise from three sides, so there is no seam and no pole.
    const boil = (p: N, time: N, scale: number, channel: 'x' | 'y'): N => {
      const w = pow(abs(p), vec3(3))
      const k = w.div(w.x.add(w.y).add(w.z))
      const s = p.mul(scale)
      return noiseAt(s.yz.add(vec2(time.mul(0.031), f.seed.mul(3.7))))
        [channel].mul(k.x)
        .add(noiseAt(s.zx.add(vec2(f.seed.mul(1.9), time.mul(0.037))))[channel].mul(k.y))
        .add(noiseAt(s.xy.sub(vec2(time.mul(0.029), time.mul(0.041))))[channel].mul(k.z))
    }
    const lump = even(boil(q, t, 0.42, 'x'))
    const lick = pow(lump, 2).mul(e.x)
    const position = f.place(q.mul(lick.add(1)).add(vec3(0, lick.mul(0.8), 0)))
    const n = varying(f.turn(q))
    const view = normalize(varying(cameraPosition.sub(position)))
    const at = varying(q)
    const age = f.age.mul(flat(e.y))
    const wide = even(boil(at, age, 0.42, 'x'))
    const fine = even(boil(at.add(wide.mul(0.16)), age.mul(2.1), 1.15, 'y'))
    // Rounding can put it a hair above 1, and a power of what's left below 0 is not a number: a black hole on screen.
    const facing = abs(dot(normalize(n), view)).min(1)
    const cells = wide.mul(0.55).add(fine.mul(0.45))
    const crust = flat(e.z)
    // A sun is hottest in the middle of the disc. A crusted ball is hottest in its cracks.
    const sun = pow(facing, 0.8).mul(0.85).add(cells.mul(0.5)).sub(0.22)
    const seams = smoothstep(0.16, 0.0, abs(fine.sub(0.5)).add(abs(wide.sub(0.5)).mul(0.5))).mul(1.1)
    const value = mix(sun, seams.add(pow(facing.oneMinus(), 3).mul(0.25)), crust).clamp(0, 1)
    const edge = smoothstep(f.erode.mul(1.25).sub(0.14), f.erode.mul(1.25), cells.mul(0.7).add(facing.mul(0.3)))
    const m = edge.mul(f.alpha).mul(smoothstep(0.02, 0.16, facing))
    const heat = value.oneMinus().mul(0.94).clamp(0.02, 0.97)
    return {
      geometry: new THREE.IcosahedronGeometry(1, 20).deleteAttribute('uv').deleteAttribute('normal'),
      material: fxMaterial(shade, {
        name: 'orb',
        position,
        color: shade.glow(f.row, heat).mul(m).mul(f.glow),
        alpha: m.mul(f.cover),
        side: THREE.FrontSide,
      }),
    }
  },
  write(d, i, o, k, s) {
    const r = s.value(o.radius, 1) * k
    d[i + 8] = d[i + 9] = d[i + 10] = r
    d[i + 20] = o.rough ?? 0.16
    d[i + 21] = o.speed ?? 1
    d[i + 22] = s.value(o.crust, 0)
  },
}

export interface VeilOptions extends ShapeOptions {
  /** Radius at the foot, and height, in meters. */
  radius: Track
  height: Track
  /** Radius at the top, as a share of the foot. */
  flare?: number
  /** Vertical streaks around it. */
  streaks?: number
  /** Which way the light runs: positive climbs. In heights per second. */
  flow?: number
}

/**
 * A curtain of light standing around a place, brightest where it meets the
 * ground. It marks the edge of a spell without hiding what's inside.
 */
export const veil: ShapeKind<VeilOptions> = {
  name: 'veil',
  capacity: 32,
  extra: 1,
  order: 26,
  defaults: {
    flare: 1,
    streaks: 18,
    flow: 0.35,
    cover: 0.05,
    enter: 0.6,
    exit: 0.6,
    erode: [
      [0, 1],
      [0.5, 0],
      [1, 1],
    ],
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const y = positionGeometry.y
    const r = mix(float(1), e.x, y)
    const position = f.place(vec3(positionGeometry.x.mul(r), y, positionGeometry.z.mul(r)))
    const st = varying(vec2(positionGeometry.x.atan(positionGeometry.z).div(Math.PI * 2), y))
    const n = varying(f.turn(vec3(positionGeometry.x, 0, positionGeometry.z)))
    const view = normalize(varying(cameraPosition.sub(position)))
    const count = flat(e.y)
    const run = f.age.mul(flat(e.z))
    // Around the ring the noise must meet itself, so use whole turns of a circle through it.
    const a = st.x.mul(Math.PI * 2)
    const ring = vec2(a.cos(), a.sin()).mul(count.mul(0.014))
    const threads = even(noiseAt(ring.add(vec2(f.seed, st.y.sub(run).mul(0.05)))).x)
    const wisps = even(noiseAt(ring.mul(2.3).add(vec2(st.y.sub(run.mul(1.7)).mul(0.11), f.seed.mul(5)))).y)
    const fall = pow(st.y.oneMinus().max(0), 1.8)
    const graze = pow(
      abs(dot(normalize(n), view))
        .oneMinus()
        .max(0),
      1.4,
    )
      .mul(0.7)
      .add(0.3)
    const line = smoothstep(0.03, 0.0, st.y)
    const body = fall.mul(threads.mul(0.75).add(wisps.mul(0.45))).mul(graze)
    const value = max(body.sub(f.erode.mul(0.9)), 0)
      .add(line.mul(f.erode.oneMinus()).mul(0.9))
      .clamp(0, 1)
    const m = value.mul(f.alpha).mul(shade.soft(0.4))
    return {
      geometry: new THREE.CylinderGeometry(1, 1, 1, 72, 6, true).translate(0, 0.5, 0).deleteAttribute('uv').deleteAttribute('normal'),
      material: fxMaterial(shade, {
        name: 'veil',
        position,
        color: shade.glow(f.row, value.mul(0.8).oneMinus().clamp(0.08, 0.75)).mul(m).mul(f.glow),
        alpha: m.mul(f.cover),
      }),
    }
  },
  write(d, i, o, k, s) {
    const r = s.value(o.radius, 1) * k
    d[i + 8] = d[i + 10] = r
    d[i + 9] = s.value(o.height, 3) * k
    d[i + 20] = o.flare ?? 1
    d[i + 21] = o.streaks ?? 18
    d[i + 22] = o.flow ?? 0.35
  },
}

export interface CoronaOptions extends ShapeOptions {
  /** Radius of the dark disc, in meters. */
  radius: Track
  /** How far the rays reach, in radii. */
  reach?: number
}

/** An eclipse: a black disc rimmed with white fire, and long still rays. Always faces the camera. */
export const corona: ShapeKind<CoronaOptions> = {
  name: 'corona',
  capacity: 4,
  extra: 1,
  order: 6,
  defaults: { reach: 4.2, cover: 1, enter: 1.6, exit: 1.4, radius: 1 },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const to = normalize(cameraPosition.sub(f.pos))
    const right = normalize(vec3(to.z, 0, to.x.negate()))
    const up = to.cross(right)
    const p = positionGeometry.xy
    const position = f.pos.add(right.mul(p.x.mul(f.scale.x).mul(e.x))).add(up.mul(p.y.mul(f.scale.x).mul(e.x)))
    const q = varying(p.mul(e.x))
    const r = q.length()
    const a = q.y.atan(q.x)
    const ring = vec2(a.cos(), a.sin())
    // Long rays that barely move, with a few much longer than the rest.
    const rays = even(noiseAt(ring.mul(0.36).add(f.age.mul(0.004)).add(f.seed)).x)
      .mul(0.65)
      .add(even(noiseAt(ring.mul(1.1).sub(f.age.mul(0.006))).y).mul(0.35))
    const streamers = pow(max(sin(a.mul(2).add(0.6)), 0), 3).mul(0.6)
    const out = r.sub(1).max(0)
    const reach = rays.mul(0.75).add(streamers).add(0.2)
    const glow = pow(max(float(1).sub(out.div(reach.mul(flat(e.x).sub(1)))), 0), 2.6).mul(rays.mul(0.7).add(0.3))
    const rim = smoothstep(0.985, 1.0, r).mul(float(1).div(out.mul(26).add(1)))
    // One bead of sun still showing.
    const bead = float(1)
      .div(q.sub(vec2(0.69, 0.72)).length().mul(15).add(0.35))
      .pow(2)
      .mul(0.6)
    const disc = smoothstep(1.0, 0.985, r)
    const light = max(rim, glow.mul(0.72))
      .add(bead)
      .mul(smoothstep(0.98, 1.0, r).add(bead.mul(0.4)))
      .clamp(0, 1.4)
    const m = f.alpha
    return {
      geometry: new THREE.PlaneGeometry(2, 2),
      material: fxMaterial(shade, {
        name: 'corona',
        position,
        color: shade.glow(f.row, light.mul(0.9).oneMinus().clamp(0.0, 0.85)).mul(light).mul(m).mul(f.glow),
        alpha: max(disc, light.mul(0.5)).mul(m).mul(f.cover),
        air: false,
      }),
    }
  },
  write(d, i, o, k, s) {
    d[i + 8] = d[i + 9] = d[i + 10] = s.value(o.radius, 1) * k
    d[i + 20] = o.reach ?? 4.2
  },
}

/** One moth: where it sets out from, where it lands, and when. */
export interface Moth {
  from: Vector3
  to: Vector3
  /** Seconds of flight. */
  lands: number
  /** 0..1. */
  seed: number
}
export interface MothOptions extends ShapeOptions {
  list: Moth[]
  /** Wingspan in meters. */
  size?: number
}

/** Where a moth is `age` seconds after setting out. The same answer every time, so rules and pictures agree. */
export function mothAt(m: Moth, age: number, out: Vector3): Vector3 {
  const t = Math.max(0, Math.min(1, age / m.lands))
  const k = t * t * (3 - 2 * t)
  out.lerpVectors(m.from, m.to, k)
  // It strays most in the middle of the way, and never in a straight line.
  const free = Math.sin(Math.PI * t) ** 0.8
  const a = m.seed * 40 + age * (1.7 + m.seed)
  out.x += (Math.sin(a) * 1.5 + Math.sin(a * 2.3 + 1) * 0.5) * free
  out.z += (Math.cos(a * 0.83 + 2) * 1.5 + Math.sin(a * 1.9) * 0.5) * free
  out.y += ((1.6 + m.seed * 1.7) * Math.min(1, free * 1.3) + Math.sin(age * 5.3 + m.seed * 9) * 0.18) * free
  return out
}

const here = new Vector3()
const next = new Vector3()
const heading = new Quaternion()
const tilt = new Quaternion()
const AXIS_X = new Vector3(1, 0, 0)
const AXIS_Y = new Vector3(0, 1, 0)

/** Moths with lit wings, each flying to a place of its own. */
export const moths: ShapeKind<MothOptions> = {
  name: 'moths',
  capacity: 96,
  extra: 1,
  order: 34,
  defaults: { list: [], size: 0.5, cover: 0.75, enter: 0.3, exit: 1.4 },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const side = attribute('side', 'float')
    const x = positionGeometry.x
    const z = positionGeometry.z
    // Wings hinge along the body and bend a little toward their tips.
    const angle = e.x.add(x.mul(x).mul(0.35).mul(e.x))
    const position = f.pos.add(f.turn(vec3(x.mul(angle.cos()).mul(side), x.mul(angle.sin()), z).mul(f.scale)))
    const p = varying(vec2(x, z))
    // Forewing and hindwing, joined at the root, with a scalloped rim.
    const oval = (at: N, center: N, r: N, turn: number): N => {
      const q = at.sub(center)
      const c = Math.cos(turn)
      const s = Math.sin(turn)
      return vec2(q.x.mul(c).add(q.y.mul(s)), q.y.mul(c).sub(q.x.mul(s)))
        .div(r)
        .length()
    }
    const scallop = sin(p.y.atan(p.x).mul(17)).mul(0.035)
    const fore = oval(p, vec2(0.27, -0.13), vec2(0.27, 0.15), -0.62)
    const hind = oval(p, vec2(0.19, 0.17), vec2(0.17, 0.16), 0.7)
    const body = min(fore, hind).add(scallop)
    const mask = smoothstep(1.02, 0.93, body)
    const rim = smoothstep(0.7, 0.95, body)
    const veins = smoothstep(0.8, 1, abs(sin(p.y.atan(p.x).mul(8.5).add(p.length().mul(2)))))
    const eye = oval(p, vec2(0.33, -0.17), vec2(0.055, 0.055), 0)
    const eye2 = oval(p, vec2(0.2, 0.2), vec2(0.045, 0.045), 0)
    const spot = min(eye, eye2)
    const lit = smoothstep(1, 0.55, spot).add(smoothstep(0.35, 0, abs(spot.sub(1.45))).mul(0.6))
    const value = rim
      .mul(0.55)
      .add(veins.mul(0.25))
      .add(lit.mul(0.8))
      .add(smoothstep(0.24, 0, p.length()).mul(0.5))
      .add(0.28)
      .clamp(0, 1)
    const m = mask.mul(f.alpha)
    return {
      geometry: wingGeometry(),
      material: fxMaterial(shade, {
        name: 'moths',
        position,
        color: shade.glow(f.row, value.oneMinus().clamp(0.03, 0.8)).mul(m).mul(f.glow),
        alpha: m.mul(f.cover),
      }),
    }
  },
  count: (o) => o.list.length,
  write(d, i, o, k, s, n) {
    const m = o.list[n]
    const { origin } = s.fx.vfx.game
    const age = Math.max(0, s.age)
    mothAt(m, age, here)
    const landed = age >= m.lands
    if (landed) heading.setFromAxisAngle(AXIS_Y, m.seed * 6.28)
    else {
      mothAt(m, age + 0.06, next).sub(here)
      heading.setFromAxisAngle(AXIS_Y, Math.atan2(-next.x, -next.z)).multiply(tilt.setFromAxisAngle(AXIS_X, 0.5))
    }
    // Leaving, they rise and are gone.
    if (s.life > 0.5) here.y += (s.life - 0.5) * 3
    d[i] = here.x - origin.x
    d[i + 1] = here.y - origin.y
    d[i + 2] = here.z - origin.z
    d[i + 4] = heading.x
    d[i + 5] = heading.y
    d[i + 6] = heading.z
    d[i + 7] = heading.w
    const grown = s.life < 0.5 ? Math.min(1, s.life * 2) : 1
    d[i + 8] = d[i + 9] = d[i + 10] = (o.size ?? 0.5) * (0.7 + 0.6 * m.seed) * grown * Math.max(0.6, k)
    if (s.life > 0.5) d[i + 13] *= 2 - s.life * 2
    // Quick beats in the air, slow ones at rest.
    d[i + 20] = landed ? 0.85 + 0.55 * Math.sin(age * 1.9 + m.seed * 20) : 0.35 + 0.95 * Math.sin(age * (19 + m.seed * 7) + m.seed * 30)
  },
}

/** Two wings lying flat, hinged at x = 0. `side` mirrors one of them. */
function wingGeometry(): THREE.BufferGeometry {
  const pos: number[] = []
  const side: number[] = []
  const cols = 4
  for (const s of [1, -1])
    for (let c = 0; c < cols; c++) {
      const [a, b] = [(c / cols) * 0.58, ((c + 1) / cols) * 0.58]
      for (const [x, z] of [
        [a, -0.4],
        [b, -0.4],
        [b, 0.4],
        [a, -0.4],
        [b, 0.4],
        [a, 0.4],
      ]) {
        pos.push(x, 0, z)
        side.push(s)
      }
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('side', new THREE.Float32BufferAttribute(side, 1))
  return g
}

/**
 * Where to put a ground rune that people stand on: `at: underfoot(radius)`.
 * Its light falls on whatever is inside a box, so the box is sunk until it
 * reaches their ankles, and paints the ground instead of their clothes.
 */
export const underfoot = (radius: number): [number, number, number] => [0, 0.35 - Math.max(0.6, radius * 0.38), 0]
