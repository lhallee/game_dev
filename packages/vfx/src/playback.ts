import { type Entity, Rng } from '@gf/core'
import { Matrix4, type Object3D, Quaternion, Vector3 } from 'three'
import type { ParticleDef, Range, Triple } from './particle-def.ts'
import type { EmitFrame, EmitOverrides } from './particles.ts'
import type { VfxService } from './service.ts'
import type { Shape, ShapeOptions } from './shape.ts'

const UP = new Vector3(0, 1, 0)
const FORWARD = new Vector3(0, 0, -1)

export interface EffectOptions {
  /** World position. */
  at: Vector3
  /** Which way it travels or faces. Defaults to -Z. */
  dir?: Vector3
  /** The surface it happened on. Defaults to straight up. */
  normal?: Vector3
  /**
   * `surface` keeps up along the normal, for anything on the ground or a wall.
   * `flight` points forward exactly along `dir`, for projectiles and slashes.
   */
  frame?: 'surface' | 'flight'
  /** Where it ends, for beams, bolts, and anything that connects two points. */
  target?: Vector3
  /** Size multiplier. 1 suits a person-sized effect. */
  scale?: number
  /** Time multiplier. Defaults to slower for larger effects. */
  pace?: number
  palette?: string
  /** Brightness multiplier. */
  strength?: number
  /** Infinity runs until `stop`. */
  seconds?: number
  seed?: number
  /** Follow something from the start. See `attach`. */
  attach?: Entity | Object3D
  /** Offset from what it follows, in world axes. */
  offset?: Triple
  /** Skip sound, camera shake, and screen effects. For repeats and distant copies. */
  quiet?: boolean
  /** Extra numbers a definition may read with `fx.param`. */
  params?: Record<string, number>
}

/** Where something sits in an effect: x right, y up, -z forward, or at the effect's target. */
export type Spot = Triple | 'target'
export type EmitAt = EmitOverrides & { at?: Spot; up?: Triple }

interface Stream {
  def: ParticleDef
  rate: number
  left: number
  over: EmitAt
  owed: number
}
interface Cue {
  at: number
  run: (() => void) | null
}

/** Scale as the clock sees it: something ten times larger moves about twice as slowly. */
export const paceFor = (scale: number) => (scale <= 1 ? 1 : scale ** 0.32)

const tmp = new Vector3()
const moved = new Vector3()
const start = new Vector3()
const world = new Quaternion()
const tilt = new Quaternion()
const basis = new Matrix4()
const right = new Vector3()
const up = new Vector3()
const back = new Vector3()

/** Placement, timing, and particles of an effect. `Effect` adds everything you can see. */
export abstract class Playback {
  readonly vfx: VfxService
  /** World position. Change it with `move`. */
  readonly position = new Vector3()
  readonly quaternion = new Quaternion()
  readonly normal = new Vector3(0, 1, 0)
  readonly dir = new Vector3(0, 0, -1)
  readonly frameMode: 'surface' | 'flight'
  target: Vector3 | null
  scale: number
  pace: number
  palette: string
  strength: number
  /** How long it lasts, or Infinity until `stop`. */
  seconds: number
  readonly seed: number
  readonly rng: Rng
  readonly quiet: boolean
  readonly params: Record<string, number>
  /** Ground height below. */
  floor: number
  /** Seconds since it started, at the effect's own pace. */
  age = 0
  stopping = false
  stopSeconds = 0
  alive = true
  readonly shapes: Shape<any>[] = []
  /** Which repetition of an `every` is running right now, or -1. */
  protected round = -1
  /** @internal */
  slot = 0
  private readonly cues: Cue[] = []
  private readonly streams: Stream[] = []
  private readonly endings: (() => void)[] = []
  private readonly ticks: ((dt: number, fx: this) => void)[] = []
  private follow: (() => Vector3 | null) | null = null
  private readonly last = new Vector3()
  private linger = 0
  private quit = false

  constructor(vfx: VfxService, o: EffectOptions) {
    this.vfx = vfx
    this.scale = o.scale ?? 1
    this.pace = o.pace ?? paceFor(this.scale)
    this.palette = o.palette ?? 'arcane'
    this.strength = o.strength ?? 1
    this.seconds = o.seconds ?? 1
    this.seed = o.seed ?? vfx.nextSeed()
    this.rng = new Rng(this.seed)
    this.quiet = o.quiet ?? false
    this.params = o.params ?? {}
    this.target = o.target?.clone() ?? null
    this.position.copy(o.at)
    if (o.normal) this.normal.copy(o.normal).normalize()
    if (o.dir && o.dir.lengthSq() > 1e-8) this.dir.copy(o.dir).normalize()
    else if (this.target && tmp.subVectors(this.target, o.at).lengthSq() > 1e-6) this.dir.copy(tmp).normalize()
    this.frameMode = o.frame ?? 'surface'
    this.orient()
    this.last.copy(this.position)
    this.floor = vfx.groundAt(o.at.x, o.at.z, o.at.y)
    if (o.attach !== undefined) this.attach(o.attach, o.offset)
  }

  // --- control ---

  /** Move it. Trails and streams fill in the path since the last frame. */
  move(p: Vector3): this {
    this.position.copy(p)
    return this
  }
  /** Face along a direction. */
  aim(dir: Vector3): this {
    if (dir.lengthSq() > 1e-8) this.dir.copy(dir).normalize()
    this.orient()
    return this
  }
  /** Point at a place, for beams and bolts that follow a moving target. */
  aimAt(p: Vector3): this {
    ;(this.target ??= new Vector3()).copy(p)
    return this.aim(tmp.subVectors(p, this.position))
  }
  /** Follow an entity or any object in the scene, such as a bone. */
  attach(to: Entity | Object3D, offset: Triple = [0, 0, 0]): this {
    const get = this.vfx.follower(to)
    const at = new Vector3()
    this.follow = () => {
      const p = get()
      return p ? at.copy(p).add(tmp.set(offset[0], offset[1], offset[2])) : null
    }
    const p = this.follow()
    if (p) {
      this.position.copy(p)
      this.last.copy(p)
    }
    return this
  }
  detach(): this {
    this.follow = null
    return this
  }
  /** Finish gracefully: streams end now, and everything still visible dissolves over `fade` seconds. */
  stop(fade = 0): this {
    if (this.stopping || !this.alive) return this
    this.stopping = true
    this.stopSeconds = fade
    this.streams.length = 0
    this.cues.length = 0
    return this
  }
  /** Remove at once. */
  kill() {
    this.quit = true
    this.finish()
  }
  /** Runs once when it ends for any reason. */
  onEnd(fn: () => void): this {
    if (this.alive) this.endings.push(fn)
    else fn()
    return this
  }
  /** A number the caller may pass in `params`. */
  param(name: string, fallback: number): number {
    return this.params[name] ?? fallback
  }

  // --- time ---

  /** Do something `seconds` from now. Stretched by the effect's pace, and dropped if it stops first. */
  at(seconds: number, fn: (fx: this) => void): this {
    const at = this.age + seconds
    // Kept in order, with the soonest last.
    let i = this.cues.length
    while (i > 0 && this.cues[i - 1].at <= at) i--
    this.cues.splice(i, 0, { at, run: () => fn(this) })
    return this
  }
  /** Repeat every `interval` seconds, for `times` or until it ends. */
  every(interval: number, fn: (i: number) => void, times = Number.POSITIVE_INFINITY): this {
    let next = this.age
    let i = 0
    this.ticks.push(() => {
      while (!this.stopping && i < times && this.age >= next && next < this.seconds) {
        this.round = i
        fn(i++)
        this.round = -1
        next += interval
      }
    })
    return this
  }
  /** Run code every frame. */
  tick(fn: (dt: number, fx: this) => void): this {
    this.ticks.push(fn)
    return this
  }

  // --- particles ---

  /** Launch particles all at once. */
  burst(def: ParticleDef, count: Range, over: EmitAt = {}): this {
    const n = typeof count === 'number' ? count : this.rng.int(count[0], count[1])
    this.linger = Math.max(this.linger, this.vfx.emit(this, def, n, this.frame(over.at, over.up), this.tinted(def, over)))
    return this
  }
  /** Launch particles steadily: `rate` per second for `seconds`, or for as long as the effect lasts. */
  stream(def: ParticleDef, rate: number, seconds = Number.POSITIVE_INFINITY, over: EmitAt = {}): this {
    this.streams.push({ def, rate, left: Math.min(seconds, this.seconds - this.age), over: this.tinted(def, over), owed: this.rng.float() })
    return this
  }

  // --- frames ---

  /** World placement of a spot in the effect. */
  point(at: Spot, out = new Vector3()): Vector3 {
    if (at === 'target') return out.copy(this.target ?? this.position)
    return out.set(at[0], at[1], at[2]).multiplyScalar(this.scale).applyQuaternion(this.quaternion).add(this.position)
  }
  /** The other way around: where a world position is in the effect's own frame. */
  local(p: Vector3): Triple {
    tmp.subVectors(p, this.position).divideScalar(this.scale).applyQuaternion(world.copy(this.quaternion).invert())
    return [tmp.x, tmp.y, tmp.z]
  }
  private readonly frameOut: EmitFrame = { position: new Vector3(), quaternion: new Quaternion(), scale: 1, pace: 1, floor: 0, slot: 0 }
  /** @internal */
  frame(at?: Spot, axis?: Triple): EmitFrame {
    const f = this.frameOut
    f.position.copy(this.position)
    if (at) this.point(at, f.position)
    f.quaternion.copy(this.quaternion)
    if (axis) f.quaternion.multiply(tilt.setFromUnitVectors(UP, tmp.set(axis[0], axis[1], axis[2]).normalize()))
    f.scale = this.scale
    f.pace = this.pace
    f.floor = at === 'target' ? this.vfx.groundAt(f.position.x, f.position.z, f.position.y) : this.floor
    f.slot = this.slot
    return f
  }
  /** @internal Rotation of a shape in the world. */
  shapeTurn(o: ShapeOptions, out: Quaternion): Quaternion {
    if (o.along) {
      // Straight toward the target or along the direction of travel, whatever the surface.
      tmp.copy(this.dir)
      if (o.along === 'target' && this.target) {
        this.point(o.at ?? [0, 0, 0], tmp)
        tmp.subVectors(this.target, tmp)
        if (tmp.lengthSq() < 1e-8) tmp.copy(this.dir)
        tmp.normalize()
      }
      out.setFromUnitVectors(UP, tmp)
      if (o.turn) out.multiply(world.setFromAxisAngle(UP, o.turn))
      return out
    }
    out.copy(this.quaternion)
    if (o.up) out.multiply(world.setFromUnitVectors(UP, tmp.set(o.up[0], o.up[1], o.up[2]).normalize()))
    const roll = (o as { roll?: number }).roll
    if (roll) out.multiply(world.setFromAxisAngle(FORWARD, (-roll * Math.PI) / 180))
    if (o.turn) out.multiply(world.setFromAxisAngle(UP, o.turn))
    return out
  }

  // --- internals ---

  /** @internal Returns false once finished. */
  update(dt: number): boolean {
    if (!this.alive) return false
    if (this.follow) {
      const p = this.follow()
      if (p) this.position.copy(p)
      else {
        // What it was attached to is gone.
        this.follow = null
        this.stop(0.25)
      }
    }
    const step = dt / this.pace
    this.age += step
    // A cue may add more cues, or end the effect.
    while (this.cues.length > 0 && this.cues[this.cues.length - 1].at <= this.age) this.cues.pop()?.run?.()
    for (const t of this.ticks) t(step, this)
    if (!this.alive) return false
    for (let i = this.streams.length - 1; i >= 0; i--) if (this.pour(this.streams[i], step)) this.streams.splice(i, 1)
    this.last.copy(this.position)
    let n = 0
    for (const s of this.shapes) {
      s.step(step)
      if (!s.done) this.shapes[n++] = s
    }
    this.shapes.length = n
    if (n === 0 && this.cues.length === 0 && this.streams.length === 0 && (this.stopping || this.age >= this.seconds)) this.finish()
    return this.alive
  }

  /** Returns true when the stream has run dry. */
  private pour(s: Stream, dt: number): boolean {
    s.owed += s.rate * Math.min(dt, Math.max(0, s.left))
    s.left -= dt
    const n = Math.floor(s.owed)
    if (n > 0) {
      s.owed -= n
      const f = this.frame(s.over.at, s.over.up)
      moved.subVectors(this.position, this.last)
      // A fast emitter lays particles along its path instead of in clumps.
      const groups = moved.length() > 0.05 * this.scale ? Math.min(n, 12) : 1
      start.copy(f.position)
      for (let g = 0; g < groups; g++) {
        f.position.copy(start).addScaledVector(moved, -g / groups)
        const share = Math.floor(((g + 1) * n) / groups) - Math.floor((g * n) / groups)
        if (share > 0) this.linger = Math.max(this.linger - dt, this.vfx.emit(this, s.def, share, f, s.over))
      }
    }
    return s.left <= 0
  }

  private tinted(def: ParticleDef, o: EmitAt): EmitAt {
    return { ...o, palette: o.palette ?? def.palette ?? this.palette, strength: (o.strength ?? 1) * this.strength }
  }

  private orient() {
    if (this.frameMode === 'flight') {
      back.copy(this.dir).negate()
      right.crossVectors(this.normal, back)
      if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
      right.normalize()
      up.crossVectors(back, right)
    } else {
      up.copy(this.normal)
      back.copy(this.dir).negate().addScaledVector(up, this.dir.dot(up))
      if (back.lengthSq() < 1e-6)
        back.set(0, Math.abs(up.y) < 0.9 ? 1 : 0, Math.abs(up.y) < 0.9 ? 0 : 1).addScaledVector(up, Math.abs(up.y) < 0.9 ? -up.y : -up.z)
      back.normalize()
      right.crossVectors(up, back).normalize()
    }
    this.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, back))
  }

  private finish() {
    if (!this.alive) return
    this.alive = false
    this.shapes.length = this.streams.length = this.ticks.length = this.cues.length = 0
    this.vfx.release(this, this.quit ? 0 : this.linger)
    for (const fn of this.endings.splice(0)) fn()
  }
}
