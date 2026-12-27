import type { N } from '@gf/render/tsl'
import { smoothstep, vec4 } from '@gf/render/tsl'
import type { Quaternion, Vector3 } from 'three'
import type * as THREE from 'three/webgpu'
import type { Effect } from './effect.ts'
import { flat, rotateBy, type Shade } from './nodes.ts'
import type { Triple } from './particle-def.ts'
import type { Spot } from './playback.ts'
import type { VfxGpu } from './service.ts'
import type { Strips } from './strips.ts'
import { type Track, at as track } from './track.ts'

/** Options every shape understands. Lengths are for an effect of scale 1. */
export interface ShapeOptions {
  /** Offset from the effect: x right, y up, -z forward. Or `'target'`, to sit where the effect ends. */
  at?: Spot
  /** Which way the shape's up axis points, in the effect's frame. */
  up?: Triple
  /** Point its up axis along the effect's exact direction, or at its target, instead. */
  along?: 'dir' | 'target'
  /** Turn around its up axis, in radians. */
  turn?: number
  /** Seconds. Leave out to last as long as the effect does. */
  life?: number
  /** For shapes that last until stopped: seconds to appear and to leave. */
  enter?: number
  exit?: number
  /** Seconds to wait before appearing. */
  delay?: number
  palette?: string
  /** Brightness. */
  glow?: Track
  alpha?: Track
  /** 0 is whole and 1 is fully eaten away. */
  erode?: Track
  /** How much it hides what's behind it, 0..1. */
  cover?: number
  seed?: number
  /** Stay where it was born instead of following the effect. */
  stay?: boolean
}

/**
 * One kind of shape: how it's drawn, and how its options become numbers for
 * the shader. Tracks run over the shape's life. For a shape that lasts until
 * stopped, they run from 0 to 0.5 as it appears, hold there, and finish as it
 * leaves.
 */
export interface ShapeKind<O extends ShapeOptions = ShapeOptions> {
  name: string
  /** Most of these on screen at once. */
  capacity: number
  /** Slots of four numbers beyond the shared ones. */
  extra: number
  /** Draw order. Low is behind. Solid shapes use 0. */
  order: number
  castShadow?: boolean
  receiveShadow?: boolean
  /** Draw from far to near, for blended shapes that overlap. */
  sorted?: boolean
  build(shade: Shade, v: (k: number) => N): { geometry: THREE.BufferGeometry; material: THREE.Material }
  /** How many instances one shape needs. One by default. */
  count?(o: O, shape: Shape<O>): number
  /**
   * Fill in size (`d[i + 8..10]`) and the extra slots starting at `d[i + 20]`.
   * The shared slots are already set and may be changed. `k` is the effect's
   * scale, and `n` tells instances of one shape apart.
   */
  write(d: Float32Array, i: number, o: O, k: number, shape: Shape<O>, n: number): void
  defaults?: Partial<O>
}

/** A shape made of ribbons that are rebuilt each frame, such as lightning and trails. */
export interface StripKind<O extends ShapeOptions = ShapeOptions> {
  name: string
  draw(shape: Shape<O>, strips: Strips, at: ShapePlace): void
  defaults?: Partial<O>
}

export type AnyKind<O extends ShapeOptions = ShapeOptions> = ShapeKind<O> | StripKind<O>

/** Where a shape is this frame. Positions are absolute. */
export interface ShapePlace {
  position: Vector3
  quaternion: Quaternion
  scale: number
  camera: Vector3
  /** Meters a pixel covers one meter from the camera. */
  pixel: number
  row: number
  glow: number
  alpha: number
  gpu: VfxGpu
}

/** A shape in play. */
export class Shape<O extends ShapeOptions = ShapeOptions> {
  readonly fx: Effect
  readonly kind: AnyKind<O>
  readonly o: O
  age: number
  readonly seed: number
  /** Position along its tracks, 0..1. */
  life = 0
  done = false
  /** World placement for shapes that stay put. */
  home: { x: number; y: number; z: number; q: [number, number, number, number] } | null = null
  /** Anything the kind wants to remember between frames. */
  state: any = null
  private leaving = -1

  constructor(fx: Effect, kind: AnyKind<O>, o: O) {
    this.fx = fx
    this.kind = kind
    this.o = kind.defaults ? { ...kind.defaults, ...o } : o
    this.age = -(o.delay ?? 0)
    this.seed = o.seed ?? fx.rng.float()
  }

  get endless() {
    return (this.o.life ?? this.fx.seconds) === Number.POSITIVE_INFINITY
  }

  step(dt: number) {
    this.age += dt
    if (this.age < 0) return
    const total = this.o.life ?? this.fx.seconds
    if (total !== Number.POSITIVE_INFINITY) {
      this.life = Math.min(1, this.age / Math.max(1e-4, total))
      if (this.age >= total) this.done = true
      return
    }
    if (this.fx.stopping && this.leaving < 0) this.leaving = 0
    if (this.leaving >= 0) {
      this.leaving += dt
      const t = this.leaving / Math.max(1e-3, this.fx.stopSeconds || this.o.exit || 0.4)
      this.life = Math.max(this.life, 0.5 + 0.5 * Math.min(1, t))
      if (t >= 1) this.done = true
    } else this.life = 0.5 * Math.min(1, this.age / Math.max(1e-3, this.o.enter ?? 0.4))
  }

  /** Leave now, playing out the last half of its tracks. */
  leave() {
    if (this.leaving < 0) this.leaving = 0
  }
  value(t: Track | undefined, fallback: number): number {
    return t === undefined ? fallback : track(t, this.life)
  }
}

/** The shared slots, unpacked for a shader. Plain names are per vertex; the rest are constant across the shape. */
export function unpack(v: (k: number) => N) {
  const a = v(0)
  const q = v(1)
  const s = v(2)
  const m = v(3)
  const n = v(4)
  const f0 = flat(vec4(a.w, s.w, m.x, m.y))
  const f1 = flat(vec4(m.z, m.w, n.x, n.y))
  return {
    pos: a.xyz as N,
    quat: q as N,
    scale: s.xyz as N,
    life: f0.x as N,
    row: f0.y as N,
    glow: f0.z as N,
    alpha: f0.w as N,
    erode: f1.x as N,
    seed: f1.y as N,
    cover: f1.z as N,
    age: f1.w as N,
    /** The same values for use in the vertex shader. */
    vert: { life: a.w as N, erode: m.z as N, seed: m.w as N, age: n.y as N },
    /** Local position to shader world space. */
    place: (local: N): N => rotateBy(local.mul(s.xyz), q).add(a.xyz),
    turn: (dir: N): N => rotateBy(dir, q),
  }
}

/** Cut a value at a rising threshold with a crisp edge. Returns the mask and how far inside the edge each point is, 0..1. */
export function cut(value: N, threshold: N, soft: number): { mask: N; depth: N } {
  return {
    mask: smoothstep(threshold, threshold.add(soft), value),
    depth: value.sub(threshold).div(threshold.oneMinus().max(0.08)).clamp(0, 1),
  }
}
