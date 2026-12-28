import { hash01, hypot, Rng } from '@gf/core'
import { noiseAt } from '@gf/render'
import {
  attribute,
  cameraPosition,
  cos,
  dot,
  float,
  mix,
  type N,
  normalize,
  positionGeometry,
  sin,
  smoothstep,
  varying,
  vec3,
  vec4,
} from '@gf/render/tsl'
import { Quaternion, Vector3 } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three/webgpu'
import { even, flat, puffMaterial, type Shade } from '../nodes.ts'
import { type ShapeKind, type ShapeOptions, unpack } from '../shape.ts'
import { type Track, at as track } from '../track.ts'

export interface BillowOptions extends ShapeOptions {
  /** How many puffs. */
  count?: number
  /**
   * How they're arranged. `ball` and `dome` burst from the middle, `ring` hugs
   * the ground, `column` climbs to `height`, and `cap` rolls over itself like
   * the head of a mushroom cloud.
   */
  form?: 'ball' | 'dome' | 'ring' | 'column' | 'cap'
  /** Distance from the middle, in meters. */
  spread: Track
  /** Radius of each puff. */
  size: Track
  /** Climb over its life, in meters. */
  rise?: Track
  /** Height of a column. */
  height?: number
  /** 1 is white-hot and 0 is cold smoke. Creases stay hotter than the lobes. */
  heat?: Track
  /** Palette of the cold part. */
  smoke?: string
  /** Turns of roll for a `cap` over its life. */
  roll?: number
  /** Spreads the puffs' starting times, as a share of their life. */
  stagger?: number
  /** Drift with the wind, 0..1. */
  wind?: number
}

/**
 * The surface of fire and smoke. Everything it takes is per vertex: `lobe` is
 * how far a point bulges, `q` a position its texture sticks to, and `soft` the
 * meters over which it fades into what it touches. A shader can hand at most
 * 16 vectors from vertex to pixel, so they travel packed.
 */
function skin(
  shade: Shade,
  o: {
    f: ReturnType<typeof unpack>
    position: N
    normal: N
    lobe: N
    q: N
    heat: N
    cold: N
    soft: N /** Where cold smoke sits in its palette. */
    tone?: number
  },
) {
  const { f } = o
  const shape = varying(vec4(o.q, o.lobe))
  const [q, lobe] = [shape.xyz, shape.w]
  const own = flat(vec3(o.heat, o.cold, o.soft))
  const [heat, cold, soft] = [own.x, own.y, own.z]
  const n = varying(o.normal).normalize()
  const facing = dot(n, normalize(varying(cameraPosition.sub(o.position)))).clamp(0, 1)
  const grain = noiseAt(q.xy.mul(0.15).add(f.seed))
    .x.mul(0.5)
    .add(noiseAt(q.zy.mul(0.19).add(f.seed.mul(2.3))).y.mul(0.5))
  const fine = noiseAt(q.xz.mul(0.9).add(q.y.mul(0.4)).add(f.seed)).x
  // Holes open first where the surface is thin, between the lobes.
  const solid = even(grain.mul(0.82).add(fine.mul(0.18)))
    .mul(0.78)
    .add(lobe.mul(0.22))
  const cool = smoothstep(0.3, 0.05, heat)
  // Smoke frays at its outline. Without this it reads as stone.
  const torn = noiseAt(q.zx.mul(1.3).add(q.y.mul(0.9)).add(f.seed.mul(5))).y
  const fray = smoothstep(0.75, 0.1, facing)
    .mul(even(torn, 0.34, 0.66).mul(0.5))
    .mul(cool)
  const inside = solid.sub(f.erode.mul(1.03).sub(0.03)).sub(fray)
  // The lobes cool to smoke first, while the creases between them still burn.
  const bulge = smoothstep(0.35, 0.95, lobe)
  const uneven = bulge.oneMinus().sub(0.58).mul(0.72).mul(heat.mul(0.75).oneMinus())
  const t = heat
    .mul(1.32)
    .add(mix(lobe.mul(-0.5), uneven, smoothstep(0, 0.18, heat)))
    .add(fine.sub(0.5).mul(0.3))
    .sub(facing.oneMinus().max(0).pow(2).mul(0.42))
    .add(
      smoothstep(0.09, 0, inside)
        .mul(smoothstep(0.03, 0.2, heat))
        .mul(0.45),
    )
  const burning = smoothstep(0.07, 0.17, t)
  const albedo = shade.tint(
    cold,
    lobe
      .mul(-0.4)
      .add(o.tone ?? 0.58)
      .sub(fine.sub(0.5).mul(0.12)),
  )
  // Light soaks through smoke, so its shaded side stays soft and its edges glow a little.
  const smoke = shade
    .lit(albedo, n, 0.7, o.position, 0.35)
    .mul(facing.oneMinus().max(0).pow(2).mul(0.35).add(1))
    .mul(lobe.mul(0.3).add(0.8))
  const fire = shade.glow(f.row, t.oneMinus().clamp(0, 0.92)).mul(f.glow)
  // Fire has a drawn edge. Smoke starts firm and opens up as it thins, so it ends as haze instead of scraps.
  const thin = smoothstep(0, 0.65, f.erode)
  const edge = mix(float(0.035), mix(float(0.12), float(0.62), thin), cool)
  const rim = mix(float(1), smoothstep(0, mix(float(0.42), float(1), thin), facing), cool)
  const alpha = smoothstep(0, edge, inside)
    .mul(rim)
    .mul(mix(float(1), mix(float(0.97), float(0.6), thin), cool))
    .mul(shade.soft(mix(float(0.05), soft, cool)))
    .mul(f.alpha)
    .toVar()
  return { color: mix(smoke, fire, burning).mul(alpha), alpha, normal: n, shadow: inside.greaterThan(0.06) }
}

const TURNS = (() => {
  const rng = new Rng('billow')
  return Array.from({ length: 64 }, () => new Quaternion(rng.gauss(), rng.gauss(), rng.gauss(), rng.gauss()).normalize())
})()

const p = new Vector3()
const dir = new Vector3()

/**
 * Fire and smoke as lobed shapes, the way an animator draws them: hard light
 * and shade, a hot interior showing through the creases, and holes that open
 * as it burns. Smoke has soft edges and thins to haze. They hide one another
 * correctly and cast shadows.
 */
export const billow: ShapeKind<BillowOptions> = {
  name: 'billow',
  capacity: 420,
  extra: 1,
  order: 9,
  castShadow: true,
  sorted: true,
  defaults: {
    count: 14,
    form: 'ball',
    heat: 0,
    smoke: 'smoke',
    stagger: 0.12,
    erode: [
      [0, 0],
      [0.45, 0],
      [1, 1, 'sineIn'],
    ],
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    // Morphing between two lumpy shapes makes the surface churn.
    const churn = smoothstep(0, 1, f.vert.life)
    const rest = mix(positionGeometry, attribute('positionB', 'vec3'), churn)
    const normal = f.turn(mix(attribute('normal', 'vec3'), attribute('normalB', 'vec3'), churn))
    const position = f.place(rest)
    const lobe = mix(attribute('lobe', 'vec2').x, attribute('lobe', 'vec2').y, churn)
    const look = skin(shade, { f, position, normal, lobe, q: rest, heat: e.x, cold: e.y, soft: f.scale.x.mul(0.25) })
    return { geometry: lumps(), material: puffMaterial(shade, { name: 'billow', position, ...look }) }
  },
  count: (o) => o.count ?? 14,
  write(d, i, o, k, s, n) {
    const id = Math.floor(s.seed * 1e6)
    const h = (c: number) => hash01(n, c, id)
    const count = o.count ?? 14
    const lag = (o.stagger ?? 0) * (o.form === 'column' ? n / count : h(0))
    // Each puff runs the same tracks, some a little behind the others.
    const life = Math.max(0, Math.min(1, s.life * (1 + (o.stagger ?? 0)) - lag))
    const spread = track(o.spread, life)
    const y = track(o.rise ?? 0, life)
    let size = track(o.size, life) * (0.68 + 0.62 * h(1) ** 1.6)
    switch (o.form) {
      case 'ring': {
        const a = ((n + h(2) * 0.7) / count) * Math.PI * 2
        // Large ones with smaller ones between and beyond them, or it looks like a string of beads.
        const large = n % 3 === 0
        p.set(Math.cos(a), 0.1 + h(3) * 0.18, Math.sin(a)).multiplyScalar(spread * (large ? 0.84 + 0.16 * h(4) : 0.8 + 0.42 * h(4)))
        size *= large ? 1.12 : 0.42 + 0.4 * h(9)
        break
      }
      case 'column': {
        const a = h(2) * Math.PI * 2 + n * 2.4
        const up = (n + 0.5) / count
        p.set(Math.cos(a) * spread * h(3), up * (o.height ?? 4) * Math.min(1, life * 2.6 + 0.12), Math.sin(a) * spread * h(3))
        size *= 0.75 + up * 0.5
        break
      }
      case 'cap': {
        const a = (n / count) * Math.PI * 2 * 5.236 + h(2) * 0.4
        const roll = h(3) * Math.PI * 2 + (o.roll ?? 0.8) * s.life * Math.PI * 2
        const tube = size * 0.85
        const r = spread + Math.cos(roll) * tube
        p.set(Math.cos(a) * r, -Math.sin(roll) * tube * 0.8, Math.sin(a) * r)
        if (n % 4 === 0) p.multiplyScalar(0.35).setY(tube * 0.62)
        break
      }
      default: {
        // Even directions, jittered, with some left inside to fill the middle.
        const up = 1 - (2 * (n + 0.5)) / count
        const a = n * 2.39996 + h(2) * 0.8
        const r = Math.sqrt(1 - up * up)
        dir.set(Math.cos(a) * r, o.form === 'dome' ? Math.abs(up) : up, Math.sin(a) * r)
        // One large mass with smaller ones breaking out of it, never a cluster of equals.
        const inner = n % 5 === 0
        p.copy(dir).multiplyScalar(spread * (n === 0 ? 0.05 : inner ? 0.3 : 0.66 + 0.45 * h(3)))
        if (n === 0) size = track(o.size, life) * 1.5
        else if (!inner) size *= 0.62 + 0.42 * h(9)
      }
    }
    if (o.wind) {
      const w = s.fx.vfx.windAt(s.fx.position)
      p.x += (w.x * o.wind * s.age * s.fx.pace) / k
      p.z += (w.z * o.wind * s.age * s.fx.pace) / k
    }
    p.y += y
    p.multiplyScalar(k)
    turn.set(d[i + 4], d[i + 5], d[i + 6], d[i + 7])
    p.applyQuaternion(turn)
    d[i] += p.x
    d[i + 1] += p.y
    d[i + 2] += p.z
    const own = TURNS[(n * 7 + id) & 63]
    spin.setFromAxisAngle(axis.set(h(5) - 0.5, 0.6, h(6) - 0.5).normalize(), (h(7) - 0.5) * s.age * 1.4)
    turn.copy(spin).multiply(own)
    d[i + 4] = turn.x
    d[i + 5] = turn.y
    d[i + 6] = turn.z
    d[i + 7] = turn.w
    d[i + 3] = life
    const erode = track(o.erode ?? 0, life)
    // Shrinks a little as it thins, so the last scraps don't hang in the air at full size.
    size *= k * (1 - 0.3 * erode * erode)
    d[i + 8] = size
    d[i + 9] = size
    d[i + 10] = size
    d[i + 14] = erode
    d[i + 15] = h(8)
    // Some cool sooner than others.
    d[i + 20] = track(o.heat ?? 0, life) * (0.84 + 0.2 * h(10))
    d[i + 21] = s.fx.vfx.palettes.row(o.smoke ?? 'smoke')
  },
}

const turn = new Quaternion()
const spin = new Quaternion()
const axis = new Vector3()

/** Two cauliflower-shaped spheres in one geometry. `lobe` is how far out each point bulges, 0..1. */
function lumps(): THREE.BufferGeometry {
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 9).deleteAttribute('uv').deleteAttribute('normal'))
  const count = g.attributes.position.count
  const shape = (seed: number) => {
    const rng = new Rng(seed)
    const bumps: { c: Vector3; w: number; h: number }[] = []
    for (let i = 0; i < 26; i++) {
      const y = 1 - (2 * (i + 0.5)) / 26
      const a = i * 2.39996 + rng.range(-0.4, 0.4)
      const r = Math.sqrt(1 - y * y)
      bumps.push({
        c: new Vector3(Math.cos(a) * r, y + rng.range(-0.15, 0.15), Math.sin(a) * r).normalize(),
        w: rng.range(0.42, 0.72),
        h: rng.range(0.7, 1),
      })
    }
    const small = Array.from({ length: 70 }, () => ({
      c: new Vector3(rng.gauss(), rng.gauss(), rng.gauss()).normalize(),
      w: rng.range(0.16, 0.3),
    }))
    const pos = new Float32Array(count * 3)
    const lobe = new Float32Array(count)
    const v = new Vector3()
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(g.attributes.position, i).normalize()
      let h = 0
      for (const b of bumps) {
        const t = v.distanceTo(b.c) / b.w
        if (t < 1) h = Math.max(h, b.h * Math.sqrt(1 - t * t))
      }
      let m = 0
      for (const b of small) {
        const t = v.distanceTo(b.c) / b.w
        if (t < 1) m = Math.max(m, Math.sqrt(1 - t * t))
      }
      lobe[i] = Math.min(1, h * 0.8 + m * 0.2)
      const r = 0.6 + 0.36 * h + 0.09 * m
      pos.set([v.x * r, v.y * r, v.z * r], i * 3)
    }
    const t = new THREE.BufferGeometry()
    t.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    t.setIndex(g.index)
    t.computeVertexNormals()
    return { pos, normal: t.attributes.normal.array as Float32Array, lobe }
  }
  const a = shape(11)
  const b = shape(29)
  const lobe = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) {
    lobe[i * 2] = a.lobe[i]
    lobe[i * 2 + 1] = b.lobe[i]
  }
  g.setAttribute('position', new THREE.BufferAttribute(a.pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(a.normal, 3))
  g.setAttribute('positionB', new THREE.BufferAttribute(b.pos, 3))
  g.setAttribute('normalB', new THREE.BufferAttribute(b.normal, 3))
  g.setAttribute('lobe', new THREE.BufferAttribute(lobe, 2))
  return g
}

export interface SurgeOptions extends ShapeOptions {
  /** Distance from the middle, in meters. */
  radius: Track
  /** Thickness of the roll, in meters. */
  tube: Track
  /** Height over thickness. */
  tall?: number
  /** Turns it makes over its life. */
  roll?: number
  heat?: Track
  smoke?: string
}

/** A rolling ring of dust racing outward along the ground: the wave pushed ahead of a shock or a landing. It thins to haze as it erodes. */
export const surge: ShapeKind<SurgeOptions> = {
  name: 'surge',
  capacity: 32,
  extra: 2,
  order: 8,
  castShadow: true,
  sorted: true,
  defaults: {
    tall: 0.8,
    roll: 0.35,
    heat: 0,
    smoke: 'dust',
    erode: [
      [0, 0],
      [0.2, 0.16],
      [1, 1, 'sineInOut'],
    ],
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const g = v(6)
    const ring = attribute('ring', 'vec4')
    const n0 = attribute('frame', 'vec3')
    const [cu, su] = [ring.x, ring.y]
    // The outline wanders, so it never reads as a perfect circle.
    const s = f.vert.seed.mul(6.28)
    const wave = sin(cu.mul(2.3).add(su.mul(1.7)).add(s))
      .mul(0.6)
      .add(sin(su.mul(4.1).sub(cu.mul(3.3)).add(s.mul(2.7))).mul(0.4))
    const wave2 = sin(cu.mul(3.7).sub(su.mul(2.9)).add(s.mul(1.9)))
      .mul(0.6)
      .add(sin(cu.mul(6.1).add(su.mul(5.3)).add(s.mul(3.1))).mul(0.4))
    const tube = e.w.mul(wave2.mul(0.34).add(1))
    const [c, k] = [cos(e.z), sin(e.z)]
    const roll = (x: N, y: N): [N, N] => [x.mul(c).sub(y.mul(k)), x.mul(k).add(y.mul(c))]
    const [a, b] = roll(ring.z, ring.w)
    const [na, nb] = roll(n0.x, n0.y)
    const out = vec3(cu, 0, su)
    const side = vec3(su.negate(), 0, cu)
    const local = out.mul(f.scale.x.mul(wave.mul(0.09).add(1)).add(a.mul(tube))).add(vec3(0, b.mul(tube).mul(g.x), 0))
    const position = f.turn(local).add(f.pos)
    const normal = f.turn(
      normalize(
        out
          .mul(na)
          .add(vec3(0, nb.div(g.x), 0))
          .add(side.mul(n0.z)),
      ),
    )
    const look = skin(shade, {
      f,
      position,
      normal,
      lobe: attribute('lobe', 'float'),
      q: positionGeometry,
      heat: e.x,
      cold: e.y,
      soft: float(0.25),
      tone: 0.8,
    })
    return { geometry: rollGeometry(), material: puffMaterial(shade, { name: 'surge', position, ...look }) }
  },
  write(d, i, o, k, s) {
    d[i + 8] = s.value(o.radius, 1) * k
    d[i + 20] = s.value(o.heat, 0)
    d[i + 21] = s.fx.vfx.palettes.row(o.smoke ?? 'dust')
    d[i + 22] = (1 - (1 - s.life) ** 2) * (o.roll ?? 0.35) * Math.PI * 2
    d[i + 23] = s.value(o.tube, 0.3) * k
    d[i + 24] = o.tall ?? 0.85
    const a = s.seed * 6.28
    // Turned about its own axis, so two rings never match.
    spin.set(0, Math.sin(a / 2), 0, Math.cos(a / 2))
    turn.set(d[i + 4], d[i + 5], d[i + 6], d[i + 7]).multiply(spin)
    d[i + 4] = turn.x
    d[i + 5] = turn.y
    d[i + 6] = turn.z
    d[i + 7] = turn.w
  },
}

/**
 * A lumpy ring, stored so its cross-section can roll: `ring` is the direction
 * outward (cos, sin) and the offset from the middle of the tube (out, up).
 */
function rollGeometry(): THREE.BufferGeometry {
  const [U, V, R] = [180, 26, 3.6]
  const rng = new Rng('surge')
  const bumps: { u: number; v: number; w: number; h: number }[] = []
  for (let i = 0; i < 150; i++)
    bumps.push({ u: rng.range(0, Math.PI * 2 * R), v: rng.range(0, Math.PI * 2), w: rng.range(0.5, 1.05), h: rng.range(0.45, 1) })
  const small = Array.from({ length: 520 }, () => ({
    u: rng.range(0, Math.PI * 2 * R),
    v: rng.range(0, Math.PI * 2),
    w: rng.range(0.2, 0.44),
    h: rng.range(0.5, 1),
  }))
  const wrap = (d: number, span: number) => {
    const a = Math.abs(d) % span
    return Math.min(a, span - a)
  }
  const height = (list: typeof bumps, u: number, v: number) => {
    let h = 0
    for (const b of list) {
      const t = hypot(wrap(u - b.u, Math.PI * 2 * R), wrap(v - b.v, Math.PI * 2)) / b.w
      if (t < 1) h = Math.max(h, b.h * Math.sqrt(1 - t * t))
    }
    return h
  }
  const count = U * V
  const pos = new Float32Array(count * 3)
  const ring = new Float32Array(count * 4)
  const lobe = new Float32Array(count)
  const index: number[] = []
  for (let i = 0; i < U; i++) {
    for (let j = 0; j < V; j++) {
      const a = (i / U) * Math.PI * 2
      const b = (j / V) * Math.PI * 2
      const h = height(bumps, a * R, b)
      const m = height(small, a * R, b)
      const r = 0.42 + 0.42 * h + 0.22 * m
      const n = i * V + j
      lobe[n] = Math.min(1, h * 0.6 + m * 0.4)
      ring.set([Math.cos(a), Math.sin(a), Math.cos(b) * r, Math.sin(b) * r], n * 4)
      pos.set([Math.cos(a) * (R + Math.cos(b) * r), Math.sin(b) * r, Math.sin(a) * (R + Math.cos(b) * r)], n * 3)
      const [i2, j2] = [(i + 1) % U, (j + 1) % V]
      index.push(n, i * V + j2, i2 * V + j, i2 * V + j, i * V + j2, i2 * V + j2)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  // Normals in the tube's own directions: out, up, and around.
  const nr = g.attributes.normal
  const frame = new Float32Array(count * 3)
  for (let n = 0; n < count; n++) {
    const [c, s] = [ring[n * 4], ring[n * 4 + 1]]
    frame.set([nr.getX(n) * c + nr.getZ(n) * s, nr.getY(n), nr.getZ(n) * c - nr.getX(n) * s], n * 3)
  }
  g.setAttribute('ring', new THREE.BufferAttribute(ring, 4))
  g.setAttribute('frame', new THREE.BufferAttribute(frame, 3))
  g.setAttribute('lobe', new THREE.BufferAttribute(lobe, 1))
  return g
}
