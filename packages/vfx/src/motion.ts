import { cos, exp, Fn, float, If, max, mix, type N, pow, sin, smoothstep, vec3 } from '@gf/render/tsl'
import type { Vector3 } from 'three'

/**
 * A particle's whole life in 32 numbers. Its position at any moment follows
 * from these, so the GPU never has to remember anything, and the CPU can ask
 * where a particle will be (see `motionAt`).
 *
 *   0 x y z birth          4 size rotation spin seed
 *   1 vx vy vz life        5 definition palette strength frame
 *   2 drift(xyz) drag      6 floor hitTime orbit wander
 *   3 center(xyz) gather   7 wanderFrequency trail stretch softness
 *
 * `drift` is the velocity it settles at: wind plus falling speed.
 */
export const RECORD_VEC4S = 8
export const RECORD = RECORD_VEC4S * 4

const MIN_DRAG = 0.02

interface MotionInputs {
  r0: N
  r1: N
  r2: N
  r3: N
  r4: N
  r6: N
  r7: N
  /** Bounciness 0..1, and wander speed. */
  bounce: N
  wander: N
}

/** Position at `t` seconds after birth, in shader world space (or relative to its frame). */
export const motionNode = (t: N, i: MotionInputs): N => motionFn(t, i.r0, i.r1, i.r2, i.r3, i.r4.w, i.r6, i.r7, i.bounce, i.wander)

const motionFn = Fn(([t, r0, r1, r2, r3, seed, r6, r7, bounce, wander]: N[]) => {
  const k = max(r2.w, MIN_DRAG)
  const travel = (s: N) => exp(k.mul(s).negate()).oneMinus().div(k)
  const hit = r6.y
  const s = t.min(hit).toVar()
  const e = travel(s).toVar()
  const p = r0.xyz
    .add(r1.xyz.mul(e))
    .add(r2.xyz.mul(s.sub(e)))
    .toVar()
  If(t.greaterThan(hit), () => {
    const f = exp(k.mul(hit).negate())
    const v = r1.xyz.mul(f).add(r2.xyz.mul(f.oneMinus()))
    const after = t.sub(hit)
    // Slides to rest, with one hop if it bounces.
    const slide = exp(after.mul(-5)).oneMinus().div(5)
    p.x.addAssign(v.x.mul(slide))
    p.z.addAssign(v.z.mul(slide))
    const up = v.y.negate().mul(bounce)
    p.y.addAssign(max(up.mul(after).sub(after.mul(after).mul(6)), 0))
  })
  const amount = r6.w
  If(amount.greaterThan(0), () => {
    const f = r7.x
    const w = t.mul(wander)
    const a = seed.mul(61.7)
    const q = p.mul(f)
    const swirl = vec3(
      sin(q.y.mul(1.7).add(q.z).add(w.mul(1.1)).add(a)).add(sin(q.z.mul(3.1).sub(w.mul(2.3)).add(a.mul(1.7))).mul(0.45)),
      sin(q.z.mul(1.3).add(q.x).add(w.mul(0.9)).add(a.mul(1.3))).add(sin(q.x.mul(2.9).add(w.mul(1.9)).add(a.mul(2.1))).mul(0.45)),
      sin(q.x.mul(1.5).add(q.y).sub(w).add(a.mul(0.7))).add(sin(q.y.mul(3.3).add(w.mul(2.1)).add(a.mul(1.1))).mul(0.45)),
    )
    p.addAssign(
      swirl
        .mul(amount)
        .mul(smoothstep(0, 0.6, t))
        .mul(smoothstep(0, 0.25, max(hit.sub(t), float(0)))),
    )
  })
  const l = t.div(r1.w).clamp(0, 1)
  const pull = r3.w
    .greaterThan(0)
    .select(pow(l.max(0), max(r3.w, 0.01)), 0)
    .toVar()
  const spin = r6.z
  If(spin.notEqual(0), () => {
    const a = spin.mul(t).mul(pull.mul(1.6).add(1))
    const d = p.sub(r3.xyz)
    const c = cos(a)
    const n = sin(a)
    p.x.assign(r3.x.add(d.x.mul(c)).sub(d.z.mul(n)))
    p.z.assign(r3.z.add(d.x.mul(n)).add(d.z.mul(c)))
  })
  return mix(p, r3.xyz, pull)
})

/** The same path on the CPU. `d` holds records; `o` is where this one starts. */
export function motionAt(d: Float32Array, o: number, t: number, bounce: number, wander: number, out: Vector3): Vector3 {
  const k = Math.max(d[o + 11], MIN_DRAG)
  const travel = (s: number) => (1 - Math.exp(-k * s)) / k
  const hit = d[o + 25]
  const s = Math.min(t, hit)
  const e = travel(s)
  let x = d[o] + d[o + 4] * e + d[o + 8] * (s - e)
  let y = d[o + 1] + d[o + 5] * e + d[o + 9] * (s - e)
  let z = d[o + 2] + d[o + 6] * e + d[o + 10] * (s - e)
  if (t > hit) {
    const f = Math.exp(-k * hit)
    const after = t - hit
    const slide = (1 - Math.exp(-5 * after)) / 5
    x += (d[o + 4] * f + d[o + 8] * (1 - f)) * slide
    z += (d[o + 6] * f + d[o + 10] * (1 - f)) * slide
    const up = -(d[o + 5] * f + d[o + 9] * (1 - f)) * bounce
    y += Math.max(0, up * after - after * after * 6)
  }
  const amount = d[o + 27]
  if (amount > 0) {
    const f = d[o + 28]
    const w = t * wander
    const a = d[o + 19] * 61.7
    const qx = x * f
    const qy = y * f
    const qz = z * f
    const ramp = (v: number, hi: number) => {
      const c = Math.max(0, Math.min(1, v / hi))
      return c * c * (3 - 2 * c)
    }
    const g = amount * ramp(t, 0.6) * ramp(Math.max(0, hit - t), 0.25)
    x += (Math.sin(qy * 1.7 + qz + w * 1.1 + a) + Math.sin(qz * 3.1 - w * 2.3 + a * 1.7) * 0.45) * g
    y += (Math.sin(qz * 1.3 + qx + w * 0.9 + a * 1.3) + Math.sin(qx * 2.9 + w * 1.9 + a * 2.1) * 0.45) * g
    z += (Math.sin(qx * 1.5 + qy - w + a * 0.7) + Math.sin(qy * 3.3 + w * 2.1 + a * 1.1) * 0.45) * g
  }
  const l = Math.max(0, Math.min(1, t / d[o + 7]))
  const pull = d[o + 15] > 0 ? l ** Math.max(d[o + 15], 0.01) : 0
  const spin = d[o + 26]
  if (spin !== 0) {
    const a = spin * t * (1 + pull * 1.6)
    const dx = x - d[o + 12]
    const dz = z - d[o + 14]
    x = d[o + 12] + dx * Math.cos(a) - dz * Math.sin(a)
    z = d[o + 14] + dx * Math.sin(a) + dz * Math.cos(a)
  }
  return out.set(x + (d[o + 12] - x) * pull, y + (d[o + 13] - y) * pull, z + (d[o + 14] - z) * pull)
}

/** When a falling particle first reaches the floor, or a huge number if it never does within `life`. */
export function hitTime(y: number, vy: number, drift: number, drag: number, floor: number, life: number): number {
  const k = Math.max(drag, MIN_DRAG)
  const h = (t: number) => {
    const e = (1 - Math.exp(-k * t)) / k
    return y + vy * e + drift * (t - e) - floor
  }
  if (h(0) <= 0 && vy <= 0) return 0
  let a = 0
  for (let i = 1; i <= 20; i++) {
    const b = (life * i) / 20
    if (h(b) <= 0 && (i > 1 || vy <= 0 || h(b * 0.5) > 0)) {
      let lo = a
      let hi = b
      for (let n = 0; n < 9; n++) {
        const m = (lo + hi) / 2
        if (h(m) > 0) lo = m
        else hi = m
      }
      return hi
    }
    a = b
  }
  return 1e6
}
