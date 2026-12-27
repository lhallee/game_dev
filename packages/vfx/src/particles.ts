import { DEG, lerp, type Rng } from '@gf/core'
import {
  attribute,
  cameraPosition,
  cameraWorldMatrix,
  cos,
  cross,
  dot,
  float,
  floor,
  fract,
  instanceIndex,
  length,
  max,
  mix,
  type N,
  normalize,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  storage,
  texture,
  uniform,
  uniformArray,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import { type Quaternion, Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { hitTime, motionAt, motionNode, RECORD, RECORD_VEC4S } from './motion.ts'
import { flat, fxMaterial, type Shade, solidMaterial } from './nodes.ts'
import type { PaletteTable } from './palette.ts'
import type { ParticleDef, Range } from './particle-def.ts'
import { type SpriteName, spriteIndex } from './sprites.ts'
import { Swarm } from './swarm.ts'
import { at as evalTrack } from './track.ts'

const MAX_DEFS = 256
const DEF_VEC4S = 4
const CURVE_WIDTH = 48
const MAX_FRAMES = 64
const NEVER = 1e6
const GRAVITY = 9.8

const lo = (r: Range) => (typeof r === 'number' ? r : r[0])
const hi = (r: Range) => (typeof r === 'number' ? r : r[1])
const pickRange = (r: Range | undefined, rng: Rng, fallback = 0) =>
  r === undefined ? fallback : typeof r === 'number' ? r : rng.range(r[0], r[1])

/** Definitions in use, packed for the GPU: constants in a buffer and curves in a texture. */
export class DefTable {
  readonly defs: ParticleDef[] = []
  readonly attr = new THREE.StorageBufferAttribute(new Float32Array(MAX_DEFS * DEF_VEC4S * 4), 4)
  readonly curves: THREE.DataTexture
  private readonly rows = new Map<ParticleDef, number>()
  private readonly buf: N

  constructor() {
    this.curves = new THREE.DataTexture(
      new Uint16Array(CURVE_WIDTH * MAX_DEFS * 2 * 4),
      CURVE_WIDTH,
      MAX_DEFS * 2,
      THREE.RGBAFormat,
      THREE.HalfFloatType,
    )
    this.curves.magFilter = this.curves.minFilter = THREE.LinearFilter
    this.curves.colorSpace = THREE.NoColorSpace
    this.curves.needsUpdate = true
    this.buf = storage(this.attr as any, 'vec4', MAX_DEFS * DEF_VEC4S).toReadOnly()
  }

  row(def: ParticleDef): number {
    const known = this.rows.get(def)
    if (known !== undefined) return known
    // A redefined particle keeps its row, so edits show up while the game runs.
    let row = this.defs.findIndex((d) => d.id === def.id)
    if (row < 0) row = this.defs.length
    if (row >= MAX_DEFS) throw new Error(`Too many kinds of particle (limit ${MAX_DEFS})`)
    this.defs[row] = def
    this.rows.set(def, row)
    const sprites = typeof def.sprite === 'string' || !def.sprite ? [def.sprite ?? 'glow'] : [...def.sprite]
    const facing = { camera: 0, motion: 1, tumble: 2, flat: 3 }[def.facing ?? 'camera']
    const bounce = def.ground === 'bounce' ? 0.42 : 0
    const d = this.attr.array as Float32Array
    d.set(
      [
        spriteIndex(sprites[0]),
        sprites.length,
        facing,
        bounce,
        def.glow ?? 1,
        def.cover ?? 0,
        def.lit ?? 0,
        def.crisp ?? 0,
        def.falloff ?? 0.6,
        def.turbulence?.speed ?? 1,
        growth(def) < 0.5 ? 0.1 : 0,
        0,
        0,
        0,
        0,
        0,
      ],
      row * DEF_VEC4S * 4,
    )
    this.attr.needsUpdate = true
    const px = this.curves.image.data as unknown as Uint16Array
    const half = THREE.DataUtils.toHalfFloat
    for (let i = 0; i < CURVE_WIDTH; i++) {
      const l = i / (CURVE_WIDTH - 1)
      const a = (row * 2 * CURVE_WIDTH + i) * 4
      const b = a + CURVE_WIDTH * 4
      px[a] = half(evalTrack(def.sizeOver ?? 1, l))
      px[a + 1] = half(evalTrack(def.alphaOver ?? 1, l))
      px[a + 2] = half(evalTrack(def.heatOver ?? 0, l))
      px[a + 3] = half(evalTrack(def.erodeOver ?? 0, l))
      px[b] = half(evalTrack(def.glowOver ?? 1, l))
    }
    this.curves.needsUpdate = true
    return row
  }

  constant(row: N, k: number): N {
    return this.buf.element(row.toUint().mul(DEF_VEC4S).add(k))
  }
  curve(row: N, life: N, which: 0 | 1): N {
    const u = life
      .clamp(0, 1)
      .mul((CURVE_WIDTH - 1) / CURVE_WIDTH)
      .add(0.5 / CURVE_WIDTH)
    return texture(
      this.curves,
      vec2(
        u,
        row
          .mul(2)
          .add(which + 0.5)
          .div(MAX_DEFS * 2),
      ),
    ).level(0)
  }
}

/** Sprites of things that have a size of their own. */
const known: readonly SpriteName[] = [
  'leaf',
  'petal',
  'feather',
  'snowflake',
  'flake',
  'cinder',
  'droplet',
  'bubble',
  'plus',
  'rune1',
  'rune2',
  'rune3',
  'rune4',
]

/** How much a particle's size follows its effect's scale, 0..1. */
export function growth(d: ParticleDef): number {
  if (d.grows !== undefined) return d.grows
  const sprite = typeof d.sprite === 'object' ? d.sprite[0] : d.sprite
  if (sprite && known.includes(sprite)) return 0.3
  return d.kind === 'rock' || d.kind === 'shard' ? 0.7 : d.kind === 'soft' ? 1 : 0.85
}

/** What to multiply a particle's size by, at a scale. */
export const sizeAt = (d: ParticleDef, scale: number) => (scale > 1 ? scale ** growth(d) : scale)

/** How many more to launch, at a scale, so that small things still fill a big effect. */
export const moreAt = (d: ParticleDef, scale: number) => (scale > 1 ? Math.min(6, scale ** ((1 - growth(d)) * 1.3)) : 1)

/** Where a burst comes from. Positions are absolute world coordinates. */
export interface EmitFrame {
  position: Vector3
  quaternion: Quaternion
  scale: number
  /** Stretches lifetimes and slows motion, so huge effects feel heavy. */
  pace: number
  /** Ground height below the effect. */
  floor: number
  /** Slot for particles that move with the effect, or 0. */
  slot: number
}

export interface EmitOverrides {
  /** Multipliers on the definition. */
  size?: number
  speed?: number
  life?: number
  /** Multiplies brightness and opacity. */
  strength?: number
  /** Multiplies the size of the emitting shape. */
  spread?: number
  palette?: string
  shape?: ParticleDef['shape']
  aim?: ParticleDef['aim']
  /** Extra velocity in world space, m/s, not scaled. */
  push?: Vector3
}

export interface EmitContext {
  now: number
  origin: Vector3
  /** Wind velocity where the effect is. */
  wind: Vector3
  palettes: PaletteTable
  rng: Rng
}

/** Counters for one ring of particle records. Pure bookkeeping, so it runs in tests. */
export class ParticleRing {
  readonly data: Float32Array
  readonly capacity: number
  /** Total ever launched and total retired. The live ones are in between. */
  head = 0
  tail = 0
  private dirtyFrom = 0

  constructor(capacity: number) {
    this.capacity = capacity
    this.data = new Float32Array(capacity * RECORD)
  }
  get live() {
    return this.head - this.tail
  }
  get fill() {
    return this.live / this.capacity
  }

  /** Room for one more record. Drops the oldest particle when full. */
  push(): number {
    if (this.live >= this.capacity) this.tail++
    return (this.head++ % this.capacity) * RECORD
  }

  /** Retire particles from the old end that have finished. */
  expire(now: number, extra = 0) {
    while (this.tail < this.head) {
      const o = (this.tail % this.capacity) * RECORD
      if (now < this.data[o + 3] + this.data[o + 7] + extra) break
      this.tail++
    }
  }

  /** Record ranges written since the last call, as [first, count] pairs. */
  changes(): [number, number][] {
    const n = Math.min(this.head - this.dirtyFrom, this.capacity)
    const from = this.head - n
    this.dirtyFrom = this.head
    if (n <= 0) return []
    const a = from % this.capacity
    if (a + n <= this.capacity) return [[a, n]]
    return [
      [a, this.capacity - a],
      [0, a + n - this.capacity],
    ]
  }

  /** The render origin moved. Particles that follow an effect are relative to it already. */
  shift(dx: number, dy: number, dz: number) {
    const d = this.data
    for (let i = this.tail; i < this.head; i++) {
      const o = (i % this.capacity) * RECORD
      if (d[o + 23] > 0) continue
      d[o] -= dx
      d[o + 1] -= dy
      d[o + 2] -= dz
      d[o + 12] -= dx
      d[o + 13] -= dy
      d[o + 14] -= dz
    }
    this.dirtyFrom = Math.min(this.dirtyFrom, this.tail)
  }

  /** Clocks wrap to keep precision; move every birth time back with them. */
  rebase(seconds: number) {
    for (let i = this.tail; i < this.head; i++) this.data[(i % this.capacity) * RECORD + 3] -= seconds
    this.dirtyFrom = Math.min(this.dirtyFrom, this.tail)
  }

  clear() {
    this.tail = this.head
  }
}

const p = new Vector3()
const out = new Vector3()
const v = new Vector3()
const axis = new Vector3()
const side = new Vector3()
const end = new Vector3()

/** Write `count` new particles into a ring. Returns where each one will end if `ends` is given. */
export function launch(
  ring: ParticleRing,
  row: number,
  def: ParticleDef,
  count: number,
  f: EmitFrame,
  c: EmitContext,
  o: EmitOverrides = {},
  ends?: (at: Vector3, delay: number) => void,
) {
  const { rng } = c
  const shape = o.shape ?? def.shape ?? { kind: 'point' }
  const aim = o.aim ?? def.aim ?? (shape.kind === 'point' ? 'random' : 'out')
  const cone = (def.cone ?? 0) * DEG
  const S = f.scale
  const speedK = ((o.speed ?? 1) * S) / f.pace
  const shapeK = S * (o.spread ?? 1)
  const sizeK = sizeAt(def, S) * (o.size ?? 1)
  const drag = (def.drag ?? 0) / f.pace
  const gravity =
    ((def.gravity ?? 0) * -GRAVITY * (def.kind === 'rock' || def.kind === 'shard' ? 1 : Math.min(S, 1 + S * 0.25))) / (f.pace * f.pace)
  const wind = def.wind ?? 0
  const follow = def.follow === true && f.slot > 0
  const palette = c.palettes.row(o.palette ?? def.palette ?? 'arcane')
  const wander = def.turbulence
  const bounce = def.ground === 'bounce' ? 0.42 : 0
  const d = ring.data
  // Everything on the GPU is relative to the render origin, or to the effect if it follows.
  const bx = follow ? 0 : f.position.x - c.origin.x
  const by = follow ? 0 : f.position.y - c.origin.y
  const bz = follow ? 0 : f.position.z - c.origin.z

  for (let i = 0; i < count; i++) {
    place(shape, rng, p, out)
    p.multiplyScalar(shapeK)
    if (aim === 'up') v.set(0, 1, 0)
    else if (aim === 'forward') v.set(0, 0, -1)
    else if (aim === 'random') rng3(rng, v)
    else if (aim === 'tangent') v.set(out.z, 0, -out.x).normalize()
    else if (aim === 'in') v.copy(out).negate()
    else v.copy(out)
    if (cone > 0) {
      // Even spread over the cap of the cone.
      const a = rng.range(0, Math.PI * 2)
      const cosT = lerp(1, Math.cos(cone), rng.float())
      const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT))
      side
        .set(Math.abs(v.y) < 0.9 ? 0 : 1, Math.abs(v.y) < 0.9 ? 1 : 0, 0)
        .cross(v)
        .normalize()
      axis.crossVectors(v, side)
      v.multiplyScalar(cosT)
        .addScaledVector(side, Math.cos(a) * sinT)
        .addScaledVector(axis, Math.sin(a) * sinT)
    }
    p.applyQuaternion(f.quaternion)
    v.applyQuaternion(f.quaternion).multiplyScalar(pickRange(def.speed, rng) * speedK)
    if (o.push) v.add(o.push)

    const life = pickRange(def.life, rng) * (o.life ?? 1) * f.pace
    const size = pickRange(def.size, rng) * sizeK
    const k = ring.push()
    d[k] = bx + p.x
    d[k + 1] = by + p.y
    d[k + 2] = bz + p.z
    d[k + 3] = c.now
    d[k + 4] = v.x
    d[k + 5] = v.y
    d[k + 6] = v.z
    d[k + 7] = life
    const dragK = Math.max(drag, 0.02)
    d[k + 8] = c.wind.x * wind
    d[k + 9] = c.wind.y * wind + gravity / dragK
    d[k + 10] = c.wind.z * wind
    d[k + 11] = dragK
    d[k + 12] = bx
    d[k + 13] = by
    d[k + 14] = bz
    d[k + 15] = def.gather ?? 0
    d[k + 16] = size
    d[k + 17] = def.facing === 'motion' ? 0 : rng.range(-Math.PI, Math.PI)
    d[k + 18] = (pickRange(def.spin, rng) * Math.PI * 2) / f.pace
    d[k + 19] = rng.float()
    d[k + 20] = row
    d[k + 21] = palette
    d[k + 22] = o.strength ?? 1
    d[k + 23] = follow ? f.slot : 0
    const floorY = f.floor - (follow ? f.position.y : c.origin.y)
    d[k + 24] = floorY
    d[k + 25] = NEVER
    d[k + 26] = (pickRange(def.orbit, rng) * Math.PI * 2) / f.pace
    d[k + 27] = wander ? wander.amount * S : 0
    d[k + 28] = wander ? 1 / Math.max(0.01, wander.size * S) : 0
    d[k + 29] = (def.trail ?? 0) * f.pace
    d[k + 30] = (def.stretch ?? 0) * f.pace
    d[k + 31] = (def.soft ?? 0.4) * Math.max(0.25, Math.min(S, 8))
    if (def.ground && def.ground !== 'pass' && def.kind !== 'swarm') {
      const lift = def.kind === 'rock' || def.kind === 'shard' ? size * 0.3 : def.facing === 'flat' ? 0.02 : size * 0.12
      const h = hitTime(d[k + 1], d[k + 5], d[k + 9], dragK, floorY + lift, life)
      d[k + 25] = h
      if (def.ground === 'die' && h < life) d[k + 7] = Math.max(0.02, h)
    }
    if (ends && def.kind !== 'swarm') {
      motionAt(d, k, d[k + 7] * 0.999, bounce, wander?.speed ?? 1, end)
      end.x += follow ? f.position.x : c.origin.x
      end.y += follow ? f.position.y : c.origin.y
      end.z += follow ? f.position.z : c.origin.z
      ends(end, d[k + 7])
    }
  }
}

function rng3(rng: Rng, o: Vector3) {
  const y = rng.range(-1, 1)
  const a = rng.range(0, Math.PI * 2)
  const r = Math.sqrt(1 - y * y)
  return o.set(Math.cos(a) * r, y, Math.sin(a) * r)
}

/** Pick a point in a shape, and the direction from its middle. */
function place(s: NonNullable<ParticleDef['shape']>, rng: Rng, at: Vector3, dir: Vector3) {
  switch (s.kind) {
    case 'sphere':
    case 'dome': {
      rng3(rng, dir)
      if (s.kind === 'dome') dir.y = Math.abs(dir.y)
      at.copy(dir).multiplyScalar(s.radius * (s.shell ? 1 : Math.cbrt(rng.float())))
      return
    }
    case 'disc': {
      const a = rng.range(0, Math.PI * 2)
      const inner = (s.inner ?? 0) / Math.max(1e-6, s.radius)
      const r = Math.sqrt(lerp(inner * inner, 1, rng.float())) * s.radius
      dir.set(Math.cos(a), 0, Math.sin(a))
      at.copy(dir).multiplyScalar(r)
      return
    }
    case 'cylinder': {
      const a = rng.range(0, Math.PI * 2)
      const r = s.shell ? s.radius : Math.sqrt(rng.float()) * s.radius
      dir.set(Math.cos(a), 0, Math.sin(a))
      at.copy(dir)
        .multiplyScalar(r)
        .setY(rng.float() * s.height)
      return
    }
    case 'box':
      at.set(rng.range(-s.half[0], s.half[0]), rng.range(-s.half[1], s.half[1]), rng.range(-s.half[2], s.half[2]))
      dir.copy(at).normalize()
      if (dir.lengthSq() < 0.5) dir.set(0, 1, 0)
      return
    case 'line':
      at.set(...s.to).multiplyScalar(rng.float())
      rng3(rng, dir)
      return
    case 'points': {
      const n = Math.floor(s.points.length / 3)
      const i = Math.min(n - 1, Math.floor(rng.float() * n)) * 3
      at.set(s.points[i], s.points[i + 1], s.points[i + 2])
      dir.copy(at).normalize()
      if (dir.lengthSq() < 0.5) dir.set(0, 1, 0)
      return
    }
    default:
      at.set(0, 0, 0)
      rng3(rng, dir)
  }
}

export type PoolKind = NonNullable<ParticleDef['kind']>

/** One ring of particles and the draw call that shows it. */
export class ParticlePool {
  readonly ring: ParticleRing
  readonly mesh: THREE.Mesh
  /** Steps the particles of the `swarm` pool. */
  readonly swarm: Swarm | null = null
  private readonly attr: THREE.StorageBufferAttribute
  private readonly uTail: N = uniform(0, 'uint')

  constructor(
    kind: PoolKind,
    capacity: number,
    shade: Shade,
    defs: DefTable,
    sprites: THREE.Texture,
    frames: N,
    now: N,
    order: number,
    renderer?: THREE.WebGPURenderer,
  ) {
    this.ring = new ParticleRing(capacity)
    this.attr = new THREE.StorageBufferAttribute(this.ring.data, 4)
    this.attr.setUsage(THREE.DynamicDrawUsage)
    const buf = storage(this.attr as any, 'vec4', capacity * RECORD_VEC4S).toReadOnly()
    const at = instanceIndex.add(this.uTail).mod(capacity)
    const slot = at.mul(RECORD_VEC4S)
    const r = (k: number): N => buf.element(slot.add(k))
    const look = { shade, defs, sprites, frames, now }
    let state: SwarmState | undefined
    if (kind === 'swarm' && renderer) {
      this.swarm = new Swarm(renderer, capacity, this.attr, this.uTail, now, frames, (row, k) => defs.constant(row, k))
      const s = this.swarm.state
      state = { position: s.element(at.mul(2)).xyz, velocity: s.element(at.mul(2).add(1)).xyz }
    }
    const { geometry, material } =
      kind === 'streamer' ? streamer(r, look) : kind === 'rock' || kind === 'shard' ? chunk(kind, r, look) : sprite(kind, r, look, state)
    this.mesh = new THREE.Mesh(geometry, material)
    this.mesh.name = `vfx:particles:${kind}`
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = order
    this.mesh.matrixAutoUpdate = false
    this.mesh.castShadow = kind === 'rock' || kind === 'shard'
    ;(this.mesh as any).count = 0
  }

  update(now: number, keep: boolean) {
    const ring = this.ring
    ring.expire(now, 0.6)
    this.uTail.value = ring.tail % ring.capacity
    ;(this.mesh as any).count = ring.live
    this.mesh.visible = keep || ring.live > 0
    const ranges = ring.changes()
    if (ranges.length === 0) return
    // Nothing uploads while frames aren't drawn. Rather than collect endless ranges, send it all once.
    if (this.attr.updateRanges.length > 24) {
      this.attr.clearUpdateRanges()
      this.attr.addUpdateRange(0, ring.data.length)
    } else for (const [a, n] of ranges) this.attr.addUpdateRange(a * RECORD, n * RECORD)
    this.attr.needsUpdate = true
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}

interface SwarmState {
  position: N
  velocity: N
}

interface Look {
  shade: Shade
  defs: DefTable
  sprites: THREE.Texture
  frames: N
  now: N
}

/** Values every particle shader starts from. */
function common(r: (k: number) => N, { defs, frames, now }: Look) {
  const [r0, r1, r2, r3, r4, r5, r6, r7] = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => r(k).toVar())
  const row = r5.x
  const d0 = defs.constant(row, 0).toVar()
  const d1 = defs.constant(row, 1).toVar()
  const d2 = defs.constant(row, 2).toVar()
  const age = now.sub(r0.w).toVar()
  const life = age.div(r1.w).toVar()
  const base = frames.element(r5.w.toInt()).xyz
  const where = (t: N): N => motionNode(t, { r0, r1, r2, r3, r4, r6, r7, bounce: d0.w, wander: d2.y }).add(base)
  const a = defs.curve(row, life, 0).toVar()
  const b = defs.curve(row, life, 1).toVar()
  return { r0, r1, r4, r5, r6, r7, row, d0, d1, d2, age, life, where, a, b, base }
}

const HIDDEN = vec3(0, -1e7, 0)

function sprite(kind: PoolKind, r: (k: number) => N, look: Look, state?: SwarmState) {
  const { shade } = look
  const c = common(r, look)
  const { r4, r5, r6, r7, d0, d1, d2, age, life, a, b } = c
  const right = cameraWorldMatrix.element(0).xyz
  const up = cameraWorldMatrix.element(1).xyz
  const step = float(0.02)
  const center = (state ? state.position : c.where(age)).toVar()
  const motion = (state ? state.velocity : center.sub(c.where(max(age.sub(step), 0))).div(max(age.min(step), 0.001))).toVar()
  // The most of the view a small thing may cover, however close it drifts.
  const most = d2.z.greaterThan(0).select(length(cameraPosition.sub(center)).mul(d2.z), 1e6)
  const size = r4.x.mul(a.x).min(most).toVar()
  const angle = r4.y.add(r4.z.mul(age.min(r6.y.add(0.05)))).toVar()
  const corner = positionGeometry.xy
  const cs = cos(angle)
  const sn = sin(angle)
  const facing = d0.z

  const turned = vec2(corner.x.mul(cs).sub(corner.y.mul(sn)), corner.x.mul(sn).add(corner.y.mul(cs)))
  const toCamera = normalize(cameraPosition.sub(center))
  const flatOn = right.mul(turned.x).add(up.mul(turned.y)).mul(size)
  // Along the path, stretched by speed.
  const speed = length(motion)
  const along = motion.div(max(speed, 1e-4))
  const across = normalize(cross(along, toCamera).add(vec3(1e-5, 0, 0)))
  const inMotion = across.mul(corner.x.mul(size)).add(along.mul(corner.y.mul(size.add(speed.mul(r7.z)))))
  // Turning freely about a random axis.
  const s = r4.w
  const ax = normalize(vec3(sin(s.mul(91.7)), cos(s.mul(47.3)), sin(s.mul(23.1).add(1))).add(1e-3))
  const flatCorner = vec3(corner.x, 0, corner.y)
  const spun = flatCorner
    .mul(cs)
    .add(cross(ax, flatCorner).mul(sn))
    .add(ax.mul(dot(ax, flatCorner)).mul(cs.oneMinus()))
  const tumbling = spun.mul(size)
  const lying = vec3(turned.x, 0, turned.y).mul(size)
  const offset = facing.lessThan(0.5).select(flatOn, facing.lessThan(1.5).select(inMotion, facing.lessThan(2.5).select(tumbling, lying)))
  const alive = life.greaterThanEqual(0).and(life.lessThan(1))
  const position = alive.select(center.add(offset), HIDDEN)

  const vLook = flat(vec4(r5.y, a.z, a.w, a.y.mul(r5.z)))
  const layer = d0.x.add(floor(fract(s.mul(7.77)).mul(d0.y)))
  const vMix = flat(vec4(d1.x.mul(b.x), d1.y, d1.z, d1.w))
  const vTurn = flat(vec4(facing.lessThan(0.5).select(cs, 1), facing.lessThan(0.5).select(sn, 0), layer, r7.w))
  // Large puffs fade as they reach the camera instead of filling the view.
  const near = smoothstep(size.mul(0.35).min(1), size.mul(1.2).min(3), length(cameraPosition.sub(center)))
  const vExtra = flat(vec4(d2.x, near, 0, 0))
  const vUv = varying(uv())

  const tex = texture(look.sprites, vUv).depth(vTurn.z.add(0.5).floor().toInt())
  const height = tex.x
  const eaten = vLook.z
  const crisp = vMix.w
  const v = height.mul(mix(float(1), tex.y.mul(1.7), eaten.mul(0.85))).toVar()
  const edge = eaten.mul(0.98).add(crisp.mul(0.06)).toVar()
  const mask = smoothstep(edge, edge.add(mix(float(1), float(0.07), crisp)), v)
    .mul(shade.soft(vTurn.w))
    .toVar()
  const body = v.sub(edge).div(max(edge.oneMinus(), 0.05)).clamp(0, 1).toVar()
  const heat = vLook.y.add(body.oneMinus().mul(vExtra.x))
  const strength = mask.mul(vLook.w).mul(vExtra.y)
  let color: N = shade.glow(vLook.x, heat).mul(vMix.x)
  if (kind === 'soft' || kind === 'swarm') {
    const n = tex.zw.mul(2).sub(1)
    // Light passes through dust, so only crisp things get their full relief. Otherwise a puff shows as a bright sliver.
    const nr = vec2(n.x.mul(vTurn.x).sub(n.y.mul(vTurn.y)), n.x.mul(vTurn.y).add(n.y.mul(vTurn.x))).mul(crisp.mul(0.6).add(0.4))
    const nz = max(dot(nr, nr).oneMinus(), 0.02).sqrt()
    const normal = right.mul(nr.x).add(up.mul(nr.y)).add(cameraWorldMatrix.element(2).xyz.mul(nz))
    color = color.add(shade.lit(shade.tint(vLook.x, heat), normal, 0.6, center).mul(vMix.z))
  }
  const geometry = new THREE.PlaneGeometry(1, 1)
  const material = fxMaterial(shade, { name: `particles:${kind}`, position, color: color.mul(strength), alpha: strength.mul(vMix.y) })
  return { geometry, material }
}

const STREAMER_STEPS = 10

function streamer(r: (k: number) => N, look: Look) {
  const { shade } = look
  const c = common(r, look)
  const { r1, r4, r5, r6, r7, d1, d2, age, a, b } = c
  // x is -1..1 across, y is 0 at the head and 1 at the tail.
  const g = new THREE.PlaneGeometry(2, 1, 1, STREAMER_STEPS)
  const along = positionGeometry.y.add(0.5)
  const head = age.min(r1.w)
  const t = max(age.sub(along.mul(r7.y)).min(head), 0).toVar()
  const here = c.where(t).toVar()
  const ahead = c.where(t.add(0.02))
  const dir = ahead.sub(here).add(vec3(0, 1e-5, 0))
  const across = normalize(cross(dir, cameraPosition.sub(here)))
  const taper = pow(along.oneMinus(), 0.8)
  const gone = smoothstep(0, r7.y.max(0.01), age.sub(r1.w))
  const width = r4.x.mul(a.x).mul(taper).mul(gone.oneMinus())
  const alive = age.greaterThanEqual(0).and(age.lessThan(r1.w.add(r7.y)))
  const position = alive.select(here.add(across.mul(positionGeometry.x).mul(width.mul(0.5))), HIDDEN)
  const vAcross = varying(positionGeometry.x)
  // A ribbon right in front of the camera is a gray smear, so it fades there.
  const vAlong = varying(vec2(along, smoothstep(0.4, 1.8, length(cameraPosition.sub(here)))))
  const vLook = flat(vec4(r5.y, a.z, d2.x, a.y.mul(r5.z).mul(d1.x).mul(b.x)))
  const cover = flat(d1.y)
  // Round at the head, so wide ribbons don't end in a square.
  const bow = vAlong.x.div(0.12).oneMinus().max(0)
  const shape = pow(length(vec2(vAcross, bow)).oneMinus().clamp(0, 1), 0.8)
  const mask = shape.mul(vAlong.x.oneMinus()).mul(vAlong.y).mul(shade.soft(0.2))
  const heat = vLook.y.add(shape.oneMinus().mul(vLook.z)).add(vAlong.x.mul(0.45))
  void r6
  const material = fxMaterial(shade, {
    name: 'particles:streamer',
    position,
    color: shade.glow(vLook.x, heat).mul(mask).mul(vLook.w),
    alpha: mask.mul(cover).mul(vLook.w.min(1)),
  })
  return { geometry: g, material }
}

function chunk(kind: 'rock' | 'shard', r: (k: number) => N, look: Look) {
  const { shade } = look
  const c = common(r, look)
  const { r4, r5, r6, d1, d2, age, life, a, b } = c
  const geometry = kind === 'rock' ? rockGeometry() : shardGeometry()
  const angle = r4.y.add(r4.z.mul(age.min(r6.y)))
  const s = r4.w
  const ax = normalize(vec3(sin(s.mul(91.7)), cos(s.mul(47.3)), sin(s.mul(23.1).add(1))).add(1e-3))
  const spin = (q: N): N =>
    q
      .mul(cos(angle))
      .add(cross(ax, q).mul(sin(angle)))
      .add(ax.mul(dot(ax, q)).mul(cos(angle).oneMinus()))
  const alive = life.greaterThanEqual(0).and(life.lessThan(1))
  const stretch = vec3(fract(s.mul(13.1)).mul(0.6).add(0.7), fract(s.mul(29.3)).mul(0.6).add(0.7), fract(s.mul(41.9)).mul(0.6).add(0.7))
  const position = alive.select(c.where(age).add(spin(positionGeometry.mul(stretch)).mul(r4.x.mul(a.x))), HIDDEN)
  const vLook = flat(vec4(r5.y, a.z, d1.x.mul(b.x).mul(r5.z), d2.x))
  const turned = spin(attribute('normal', 'vec3'))
  const normal = varying(turned).normalize()
  const facet = normal
    .dot(vec3(0.4, 0.8, 0.3))
    .mul(0.5)
    .add(0.5)
  const glow = shade.glow(vLook.x, vLook.y.add(facet.mul(vLook.w))).mul(vLook.z)
  const m = solidMaterial({
    name: `particles:${kind}`,
    position,
    normal: turned,
    color: shade.lit(shade.tint(vLook.x, float(0.62).sub(facet.mul(0.25))), normal, 0.2, position).add(glow),
  })
  return { geometry, material: m }
}

/** A small angular stone, flat-shaded. */
function rockGeometry() {
  const g = new THREE.IcosahedronGeometry(0.5, 0)
  const pos = g.attributes.position
  const w = new Vector3()
  for (let i = 0; i < pos.count; i++) {
    w.fromBufferAttribute(pos, i)
    const k = 0.72 + 0.5 * Math.abs(Math.sin(w.x * 12.7 + w.y * 7.9 + w.z * 5.3))
    pos.setXYZ(i, w.x * k, w.y * k * 0.85, w.z * k)
  }
  g.computeVertexNormals()
  return g
}

/** A long splinter. */
function shardGeometry() {
  const g = new THREE.ConeGeometry(0.16, 1, 4, 1).toNonIndexed()
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++)
    if (pos.getY(i) < 0) pos.setXYZ(i, pos.getX(i) * 0.6, pos.getY(i) * 0.8 + pos.getX(i) * 0.8, pos.getZ(i))
  g.computeVertexNormals()
  return g
}

/** Everything particles need that all pools share. */
export class ParticleSystem {
  readonly defs = new DefTable()
  readonly pools: Record<PoolKind, ParticlePool>
  readonly swarm: Swarm
  readonly sprites: THREE.Texture
  readonly now: N = uniform(0)
  private readonly frameValues: THREE.Vector4[] = Array.from({ length: MAX_FRAMES }, () => new THREE.Vector4())
  private readonly frameUse = new Array<number>(MAX_FRAMES).fill(0)

  constructor(renderer: THREE.WebGPURenderer, shade: Shade, sprites: THREE.Texture, budget: number) {
    this.sprites = sprites
    const frames = uniformArray(this.frameValues, 'vec4')
    const make = (k: PoolKind, share: number, order: number) =>
      new ParticlePool(k, Math.max(256, Math.floor(budget * share)), shade, this.defs, sprites, frames, this.now, order, renderer)
    this.pools = {
      soft: make('soft', 0.3, 10),
      streamer: make('streamer', 0.08, 45),
      glow: make('glow', 0.55, 50),
      rock: make('rock', 0.035, 0),
      shard: make('shard', 0.035, 0),
      swarm: make('swarm', 0.25, 12),
    }
    this.swarm = this.pools.swarm.swarm as Swarm
  }

  /** A slot whose particles move with an effect. Returns 0, which stays put, when none are free. */
  takeFrame(): number {
    for (let i = 1; i < MAX_FRAMES; i++) {
      if (this.frameUse[i] <= this.now.value) {
        this.frameUse[i] = Number.POSITIVE_INFINITY
        return i
      }
    }
    return 0
  }
  /** Keep the slot until particles already launched have finished. */
  freeFrame(slot: number, linger = 4) {
    if (slot > 0) this.frameUse[slot] = this.now.value + linger
  }
  moveFrame(slot: number, x: number, y: number, z: number) {
    if (slot > 0) this.frameValues[slot].set(x, y, z, 0)
  }
  /** The render origin moved by this much. */
  shift(dx: number, dy: number, dz: number) {
    for (const pool of Object.values(this.pools)) pool.ring.shift(dx, dy, dz)
    for (const f of this.frameValues.slice(1)) f.set(f.x - dx, f.y - dy, f.z - dz, 0)
    this.swarm.shift(dx, dy, dz)
  }
  rebase(seconds: number) {
    for (const pool of Object.values(this.pools)) pool.ring.rebase(seconds)
    for (let i = 0; i < MAX_FRAMES; i++) this.frameUse[i] -= seconds
  }
  dispose() {
    for (const pool of Object.values(this.pools)) pool.dispose()
  }
}

/** Longest a particle of this kind can live, for deciding when an effect is over. */
export const maxLife = (d: ParticleDef) => hi(d.life) + (d.trail ?? 0)
export const minLife = (d: ParticleDef) => lo(d.life)
