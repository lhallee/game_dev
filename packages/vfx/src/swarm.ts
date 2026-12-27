import {
  cross,
  dot,
  exp,
  Fn,
  If,
  instanceIndex,
  int,
  Loop,
  length,
  max,
  mix,
  type N,
  sin,
  smoothstep,
  storage,
  uint,
  uniform,
  uniformArray,
  vec3,
  vec4,
} from '@gf/render/tsl'
import { type Quaternion, Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { RECORD_VEC4S } from './motion.ts'
import type { ShapeOptions, StripKind } from './shape.ts'
import type { Track } from './track.ts'

/** Most forces and solids at once. The nearest to the camera win. */
const FORCES = 12
const SOLIDS = 8

export interface ForceOptions extends ShapeOptions {
  /**
   * `pull` draws particles in, and a negative strength drives them away.
   * `swirl` carries them around the up axis. `gust` pushes along the up axis.
   */
  look?: 'pull' | 'swirl' | 'gust'
  /** Speed it carries them at, in m/s. */
  strength: Track
  /** Beyond this it has no effect, in meters. */
  reach: Track
  /** How firmly it takes hold, per second. 3 drags them along and 12 sweeps them away. */
  grip?: number
  /** For a swirl: how fast it also lifts and draws in, as a share of its strength. */
  lift?: number
  inward?: number
  /** Particles closer than this vanish. For black holes and collectors. */
  core?: Track
}

export interface SolidOptions extends ShapeOptions {
  /** Meters. */
  radius: Track
  /** Keeps particles inside it instead of out. */
  inside?: boolean
}

/** Moves nearby `swarm` particles, whichever effect launched them. */
export const force: StripKind<ForceOptions> = {
  name: 'force',
  defaults: { look: 'pull', grip: 5 },
  draw(s, _strips, at) {
    const { o } = s
    at.gpu.swarm.force(
      at.position,
      at.quaternion,
      s.value(o.reach, 5) * at.scale,
      { pull: 1, swirl: 2, gust: 3 }[o.look ?? 'pull'],
      s.value(o.strength, 5) * Math.sqrt(at.scale),
      o.grip ?? 5,
      o.lift ?? 0.15,
      o.inward ?? 0.15,
      s.value(o.core, 0) * at.scale,
    )
  },
}

/** A ball that `swarm` particles bounce off, or stay inside. */
export const solid: StripKind<SolidOptions> = {
  name: 'solid',
  draw(s, _strips, at) {
    at.gpu.swarm.solid(at.position, s.value(s.o.radius, 1) * at.scale, s.o.inside ?? false)
  },
}

const axis = new Vector3()

/**
 * Particles that remember where they are, so anything can push them around: a
 * tornado picks up leaves that settled a minute ago, and embers part around a
 * ward. Stepped on the GPU, one pass a frame, only while some are alive.
 *
 * State is two vec4s each: position, then velocity with a stamp that tells a
 * new particle from the one that last used its place.
 */
export class Swarm {
  /** Position of a particle by its place in the ring, for the vertex shader. */
  readonly state: N
  private readonly renderer: THREE.WebGPURenderer
  private readonly pass: any
  private readonly uDt: N = uniform(0)
  private readonly uTail: N
  private readonly uLive: N = uniform(0, 'uint')
  private readonly uShift: N = uniform(new THREE.Vector3())
  private readonly uForces: N = uniform(0, 'int')
  private readonly uSolids: N = uniform(0, 'int')
  private readonly f0 = vectors(FORCES)
  private readonly f1 = vectors(FORCES)
  private readonly f2 = vectors(FORCES)
  private readonly s0 = vectors(SOLIDS)
  private readonly s1 = vectors(SOLIDS)
  private forces = 0
  private solids = 0
  private readonly origin = new Vector3()

  constructor(
    renderer: THREE.WebGPURenderer,
    capacity: number,
    records: THREE.StorageBufferAttribute,
    tail: N,
    now: N,
    frames: N,
    constant: (row: N, k: number) => N,
  ) {
    this.renderer = renderer
    this.uTail = tail
    const attr = new THREE.StorageBufferAttribute(new Float32Array(capacity * 8), 4)
    this.state = storage(attr as any, 'vec4', capacity * 2).toReadOnly()
    const buf = storage(attr as any, 'vec4', capacity * 2)
    const rec = storage(records as any, 'vec4', capacity * RECORD_VEC4S).toReadOnly()
    const [f0, f1, f2, s0, s1] = [this.f0, this.f1, this.f2, this.s0, this.s1].map((v) => uniformArray(v, 'vec4'))
    const dt = this.uDt

    this.pass = Fn(() => {
      If(instanceIndex.lessThan(this.uLive), () => {
        const slot = instanceIndex.add(this.uTail).mod(uint(capacity)).toVar()
        const r = (k: number): N => rec.element(slot.mul(RECORD_VEC4S).add(k))
        const [r0, r1, r2, r4, r5, r6, r7] = [0, 1, 2, 4, 5, 6, 7].map((k) => r(k).toVar())
        const a = buf.element(slot.mul(2))
        const b = buf.element(slot.mul(2).add(1))
        const p = a.xyz.toVar()
        const v = b.xyz.toVar()
        const age = now.sub(r0.w)
        // Stamps differ, so someone new has taken this place.
        If(b.w.notEqual(r4.w), () => {
          p.assign(r0.xyz.add(frames.element(r5.w.toInt()).xyz))
          v.assign(r1.xyz)
        }).Else(() => {
          p.subAssign(this.uShift)
          const d0 = constant(r5.x, 0)
          const d2 = constant(r5.x, 2)
          const bounce = d0.w
          const floor = r6.x.add(r4.x.mul(0.16))
          const resting = smoothstep(0.05, 0, p.y.sub(floor))
            .mul(smoothstep(0.6, 0.1, length(v)))
            .toVar()
          // Settle toward falling and drifting with the wind.
          v.assign(mix(r2.xyz.mul(vec3(resting.oneMinus(), 1, resting.oneMinus())), v, exp(r2.w.mul(dt).negate())))
          const f = r7.x
          const w = age.mul(d2.y)
          const s = r4.w.mul(61.7)
          const q = p.mul(f)
          const swirl = vec3(
            sin(q.y.mul(1.7).add(q.z).add(w.mul(1.1)).add(s)).add(sin(q.z.mul(3.1).sub(w.mul(2.3))).mul(0.45)),
            sin(q.z.mul(1.3).add(q.x).add(w.mul(0.9))).add(sin(q.x.mul(2.9).add(w.mul(1.9)).add(s)).mul(0.45)),
            sin(q.x.mul(1.5).add(q.y).sub(w)).add(sin(q.y.mul(3.3).add(w.mul(2.1)).add(s)).mul(0.45)),
          )
          v.addAssign(swirl.mul(r6.w).mul(2.4).mul(dt).mul(resting.oneMinus()))
          Loop({ start: int(0), end: this.uForces, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
            const at = f0.element(i).toVar()
            const c = f1.element(i).toVar()
            const g = f2.element(i).toVar()
            const to = at.xyz.sub(p).toVar()
            const d = max(length(to), 0.001).toVar()
            const near = smoothstep(at.w, at.w.mul(0.25), d).toVar()
            const inward = to.div(d)
            const kind = c.w
            // Around the axis, at a speed that falls off toward the middle.
            const out = to
              .negate()
              .sub(c.xyz.mul(dot(to.negate(), c.xyz)))
              .toVar()
            const around = cross(c.xyz, out.div(max(length(out), 0.001)))
            const speed = g.x
            const lifted = around.add(c.xyz.mul(g.z)).sub(out.div(max(length(out), 0.001)).mul(g.w.fract()))
            const want = kind.lessThan(1.5).select(inward.mul(speed), kind.lessThan(2.5).select(lifted.mul(speed), c.xyz.mul(speed)))
            v.assign(mix(want, v, exp(g.y.mul(near).mul(dt).negate())))
            const core = g.w.floor().div(100)
            If(core.greaterThan(0).and(d.lessThan(core)), () => {
              p.y.assign(-1e7)
            })
          })
          p.addAssign(v.mul(dt))
          Loop({ start: int(0), end: this.uSolids, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
            const at = s0.element(i).toVar()
            const sign = s1.element(i).x
            const from = p.sub(at.xyz).toVar()
            const d = max(length(from), 0.001).toVar()
            If(at.w.sub(d).mul(sign).greaterThan(0), () => {
              const n = from.div(d).mul(sign)
              p.assign(at.xyz.add(from.div(d).mul(at.w)))
              const into = dot(v, n).min(0)
              v.subAssign(n.mul(into).mul(bounce.add(1)))
            })
          })
          If(p.y.lessThan(floor).and(p.y.greaterThan(-1e6)), () => {
            p.y.assign(floor)
            v.y.assign(max(v.y.negate().mul(bounce), 0))
            v.x.mulAssign(exp(dt.mul(-5)))
            v.z.mulAssign(exp(dt.mul(-5)))
          })
        })
        a.assign(vec4(p, 0))
        b.assign(vec4(v, r4.w))
      })
    })().compute(capacity)
  }

  begin(origin: Vector3) {
    this.origin.copy(origin)
    this.forces = this.solids = 0
  }

  force(at: Vector3, q: Quaternion, reach: number, kind: number, speed: number, grip: number, lift: number, inward: number, core: number) {
    if (this.forces >= FORCES || reach <= 0) return
    const i = this.forces++
    const o = this.origin
    axis.set(0, 1, 0).applyQuaternion(q)
    this.f0[i].set(at.x - o.x, at.y - o.y, at.z - o.z, reach)
    this.f1[i].set(axis.x, axis.y, axis.z, kind)
    // The core radius rides in the whole part, in centimeters, and the inward share in the fraction.
    this.f2[i].set(speed, grip, lift, Math.floor(core * 100) + Math.min(0.99, Math.max(0, inward)))
  }

  solid(at: Vector3, radius: number, inside: boolean) {
    if (this.solids >= SOLIDS || radius <= 0) return
    const i = this.solids++
    const o = this.origin
    this.s0[i].set(at.x - o.x, at.y - o.y, at.z - o.z, radius)
    this.s1[i].set(inside ? -1 : 1, 0, 0, 0)
  }

  /** The render origin moved. */
  shift(dx: number, dy: number, dz: number) {
    this.uShift.value.x += dx
    this.uShift.value.y += dy
    this.uShift.value.z += dz
  }

  /** Step the simulation. Call after new particles are written and forces are set. `warm` runs it empty, to compile it. */
  step(dt: number, live: number, warm = false) {
    if (live === 0 && !warm) {
      this.uShift.value.set(0, 0, 0)
      return
    }
    // Long frames would throw particles through things.
    this.uDt.value = Math.min(dt, 1 / 20)
    this.uLive.value = live
    this.uForces.value = this.forces
    this.uSolids.value = this.solids
    this.renderer.compute(this.pass)
    this.uShift.value.set(0, 0, 0)
  }
}

const vectors = (n: number) => Array.from({ length: n }, () => new THREE.Vector4())
