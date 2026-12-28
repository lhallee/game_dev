import { clamp } from '@gf/core'

/**
 * The parts of `Scatter` that need no GPU: how instances are packed, where
 * they live in the shared buffer, and the rules for culling and level of
 * detail. The compute shader follows the same rules; tests check them here.
 */

/** 32-bit words per instance. */
export const WORDS = 8
export const MAX_LODS = 4
/** The camera, plus up to four shadow cascades. */
export const MAX_VIEWS = 5
/** Marks a slot that holds no instance. */
export const DEAD = 0xffffffff

export interface InstanceInput {
  /** Meters from the chunk's anchor. */
  x: number
  y: number
  z: number
  yaw?: number
  scale?: number
  /** Random number 0..1 that drives everything that varies per instance. */
  seed?: number
  /** Color multiplier, each 0..2. */
  tint?: [number, number, number]
  /** 0..1, with a meaning the model decides: dryness, age, char. */
  state?: number
  /** Lean to match a slope: the X and Z of the ground normal. */
  tiltX?: number
  tiltZ?: number
}

/** A growable list of packed instances. Fill one anywhere, including a worker, and hand it to `Scatter.addChunk`. */
export class InstanceList {
  data: Uint32Array<ArrayBuffer>
  private floats: Float32Array
  count = 0

  constructor(capacity = 256) {
    this.data = new Uint32Array(new ArrayBuffer(capacity * WORDS * 4))
    this.floats = new Float32Array(this.data.buffer)
  }

  push(model: number, i: InstanceInput): number {
    if ((this.count + 1) * WORDS > this.data.length) {
      const bigger = new Uint32Array(new ArrayBuffer(this.data.byteLength * 2))
      bigger.set(this.data)
      this.data = bigger
      this.floats = new Float32Array(bigger.buffer)
    }
    const at = this.count++
    pack(this.data, this.floats, at * WORDS, model, i)
    return at
  }
}

const unit16 = (v: number) => Math.round((v - Math.floor(v)) * 65536) & 0xffff
const snorm16 = (v: number) => Math.round(clamp(v, -1, 1) * 32767) & 0xffff
const signed16 = (v: number) => ((v & 0xffff) << 16) >> 16

function pack(u: Uint32Array, f: Float32Array, o: number, model: number, i: InstanceInput) {
  f[o] = i.x
  f[o + 1] = i.y
  f[o + 2] = i.z
  f[o + 3] = i.scale ?? 1
  u[o + 4] = (unit16((i.yaw ?? 0) / (Math.PI * 2)) | (Math.min(65535, Math.floor(clamp(i.seed ?? 0, 0, 1) * 65536)) << 16)) >>> 0
  // The chunk goes in the high half once the list is placed.
  u[o + 5] = model & 0xffff
  u[o + 6] = packTint(i.tint ?? [1, 1, 1], i.state ?? 0)
  u[o + 7] = (snorm16(i.tiltX ?? 0) | (snorm16(i.tiltZ ?? 0) << 16)) >>> 0
}

export function packTint(tint: readonly [number, number, number], state: number): number {
  const b = (v: number, k: number) => Math.round(clamp(v / k, 0, 1) * 255)
  return (b(tint[0], 2) | (b(tint[1], 2) << 8) | (b(tint[2], 2) << 16) | (b(state, 1) << 24)) >>> 0
}

export interface InstanceData {
  model: number
  chunk: number
  x: number
  y: number
  z: number
  yaw: number
  scale: number
  seed: number
  tint: [number, number, number]
  state: number
  tiltX: number
  tiltZ: number
}

export function unpack(u: Uint32Array, f: Float32Array, index: number): InstanceData {
  const o = index * WORDS
  const t = u[o + 6]
  return {
    model: u[o + 5] & 0xffff,
    chunk: u[o + 5] >>> 16,
    x: f[o],
    y: f[o + 1],
    z: f[o + 2],
    scale: f[o + 3],
    yaw: ((u[o + 4] & 0xffff) / 65536) * Math.PI * 2,
    seed: (u[o + 4] >>> 16) / 65536,
    tint: [((t & 255) / 255) * 2, (((t >>> 8) & 255) / 255) * 2, (((t >>> 16) & 255) / 255) * 2],
    state: (t >>> 24) / 255,
    tiltX: signed16(u[o + 7]) / 32767,
    tiltZ: signed16(u[o + 7] >>> 16) / 32767,
  }
}

/** Hands out ranges of a fixed-size buffer and takes them back. First fit, merging neighbors on release. */
export class RangeAllocator {
  readonly capacity: number
  /** One past the last slot in use. Work over the buffer can stop here. */
  end = 0
  private free: { start: number; count: number }[]

  constructor(capacity: number) {
    this.capacity = capacity
    this.free = [{ start: 0, count: capacity }]
  }

  /** Returns the first slot, or -1 when nothing fits. */
  take(count: number): number {
    for (let i = 0; i < this.free.length; i++) {
      const r = this.free[i]
      if (r.count < count) continue
      const start = r.start
      r.start += count
      r.count -= count
      if (r.count === 0) this.free.splice(i, 1)
      this.end = Math.max(this.end, start + count)
      return start
    }
    return -1
  }

  give(start: number, count: number) {
    let i = this.free.findIndex((r) => r.start > start)
    if (i < 0) i = this.free.length
    this.free.splice(i, 0, { start, count })
    const join = (a: number) => {
      const x = this.free[a]
      const y = this.free[a + 1]
      if (x && y && x.start + x.count === y.start) {
        x.count += y.count
        this.free.splice(a + 1, 1)
      }
    }
    join(i)
    join(i - 1)
    const last = this.free[this.free.length - 1]
    if (last && last.start + last.count === this.capacity) this.end = last.start
  }
}

/** Distances at which a model changes detail, and how. */
export interface LodRule {
  /** Far edge of each level in meters, for scale 1 and a 60 degree lens. */
  ends: number[]
  /** Share of each level's range spent fading into the next one, 0..1. */
  fade: number
  /** Share of instances still drawn at the far edge. 1 keeps them all. */
  keep: number
}

/**
 * How far away an instance seems to be, for choosing detail. Big things and
 * long lenses count as closer. `lens` is `tan(fov / 2) / tan(30°)`, divided by
 * the quality setting's view distance.
 */
export const apparentDistance = (distance: number, scale: number, lens: number) => (distance * lens) / Math.max(scale, 0.05)

/** How far a level has dissolved into the next one, 0..1. */
export function lodBlend(rule: LodRule, level: number, d: number): number {
  const end = rule.ends[level]
  const start = end * (1 - rule.fade)
  return clamp((d - start) / Math.max(1e-6, end - start), 0, 1)
}

/** The levels to draw at an apparent distance: none, one, or two while they cross-fade. */
export function chooseLods(rule: LodRule, d: number): number[] {
  const last = rule.ends.length - 1
  if (d >= rule.ends[last]) return []
  let k = 0
  while (d >= rule.ends[k]) k++
  return k < last && lodBlend(rule, k, d) > 0 ? [k, k + 1] : [k]
}

/** Share of instances that survive thinning at an apparent distance. An instance survives while its seed is below this. */
export function survivors(rule: LodRule, d: number): number {
  const far = rule.ends[rule.ends.length - 1]
  const t = clamp((d / far - 0.3) / 0.7, 0, 1)
  return 1 - (1 - rule.keep) * t
}

/** Is a sphere at least partly on the inner side of every plane? Planes are `[nx, ny, nz, constant]`. */
export function inFrustum(planes: ArrayLike<number>, count: number, x: number, y: number, z: number, r: number): boolean {
  for (let i = 0; i < count * 4; i += 4) {
    if (planes[i] * x + planes[i + 1] * y + planes[i + 2] * z + planes[i + 3] < -r) return false
  }
  return true
}

/**
 * Could a sphere cast a shadow into a slice of the view? The slice is a sphere
 * too. A shadow travels along the light, so only the distance from the line
 * through the slice matters, and which end of it the caster is on. A slice's `w` is its radius.
 */
export function castsInto(
  slice: { x: number; y: number; z: number; w: number },
  light: { x: number; y: number; z: number },
  x: number,
  y: number,
  z: number,
  r: number,
): boolean {
  const dx = x - slice.x
  const dy = y - slice.y
  const dz = z - slice.z
  const along = dx * light.x + dy * light.y + dz * light.z
  const reach = slice.w + r
  if (along < -reach) return false
  return dx * dx + dy * dy + dz * dz - along * along < reach * reach
}

/** Smallest sphere around the part of a view between two distances, as a distance along the view axis and a radius. */
export function sliceSphere(near: number, far: number, tanX: number, tanY: number): { at: number; radius: number } {
  const k = tanX * tanX + tanY * tanY
  const at = Math.min(far, ((near + far) * (1 + k)) / 2)
  return { at, radius: Math.sqrt((far - at) ** 2 + far * far * k) }
}
