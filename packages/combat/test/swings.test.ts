import { DEG, Rng } from '@gf/core'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  type ArcVolume,
  arc,
  type Blade,
  bladeAt,
  burstGap,
  cuts,
  defaultMovesets,
  type HitBody,
  type Stance,
  sweep,
  type ThrustVolume,
  thrust,
} from '../src/index.ts'

const blade: Blade = { base: new Vector3(), tip: new Vector3() }

/** Distance from a weapon to the upright line inside a body, by brute force. */
function gap(b: Blade, body: HitBody): number {
  const rad = Math.min(body.radius, body.height / 2)
  const p = new Vector3()
  let best = Number.POSITIVE_INFINITY
  for (let i = 0; i <= 60; i++) {
    p.lerpVectors(b.base, b.tip, i / 60)
    const y = Math.max(body.at.y + rad, Math.min(body.at.y + body.height - rad, p.y))
    best = Math.min(best, Math.hypot(p.x - body.at.x, p.y - y, p.z - body.at.z))
  }
  return best
}

const lerpStance = (a: Stance, b: Stance, k: number): Stance => ({
  at: new Vector3().lerpVectors(a.at, b.at, k),
  yaw: a.yaw + (b.yaw - a.yaw) * k,
})

/** How deep the weapon ever gets into a body over the whole swing. Positive is inside. */
function depth(v: ArcVolume | ThrustVolume, from: Stance, to: Stance, body: HitBody): number {
  let best = Number.NEGATIVE_INFINITY
  for (let i = 0; i <= 700; i++) {
    const s = lerpStance(from, to, i / 700)
    best = Math.max(best, v.thickness + body.radius - gap(bladeAt(v, i / 700, s.at, s.yaw, blade), body))
  }
  return best
}

/** Run a whole swing in `n` equal steps, as hit detection does. */
function hits(v: ArcVolume | ThrustVolume, from: Stance, to: Stance, body: HitBody, n: number): boolean {
  for (let i = 0; i < n; i++)
    if (sweep(v, i / n, (i + 1) / n, lerpStance(from, to, i / n), lerpStance(from, to, (i + 1) / n), body)) return true
  return false
}

describe('swept attacks', () => {
  it('never miss a target inside or hit one outside, at any step size', () => {
    const rng = new Rng(7)
    const names = Object.keys(cuts) as (keyof typeof cuts)[]
    let inside = 0
    let outside = 0
    for (let i = 0; i < 260; i++) {
      const v = rng.chance(0.7)
        ? arc({ ...cuts[rng.pick(names)], reach: rng.range(1.1, 3.4) })
        : thrust({ reach: rng.range(1.2, 3.6), pitch: rng.range(-40, 30), side: rng.range(-20, 20) })
      const from: Stance = { at: new Vector3(rng.range(-1, 1), 0, rng.range(-1, 1)), yaw: rng.range(-3, 3) }
      // As much as a dash and a sharp turn during the swing.
      const to: Stance = {
        at: from.at.clone().add(new Vector3(rng.range(-1.5, 1.5), rng.range(-0.3, 0.3), rng.range(-1.5, 1.5))),
        yaw: from.yaw + rng.range(-0.5, 0.5),
      }
      const body: HitBody = {
        at: new Vector3(rng.range(-3.6, 3.6), rng.range(-0.6, 0.8), rng.range(-3.6, 3.6)),
        radius: rng.range(0.3, 0.7),
        height: rng.range(0.7, 2.6),
      }
      const d = depth(v, from, to, body)
      if (Math.abs(d) < 0.02) continue
      if (d > 0) inside++
      else outside++
      // A five-frame swing seen at 10, 15, 30, 60, 90, and 144 steps per second.
      for (const n of [1, 2, 3, 5, 8, 12]) expect(hits(v, from, to, body, n), `case ${i}, ${n} steps, depth ${d.toFixed(3)}`).toBe(d > 0)
    }
    expect(inside).toBeGreaterThan(40)
    expect(outside).toBeGreaterThan(40)
  })

  it('touch at the same point of the swing whatever the step size', () => {
    const v = arc({ ...cuts.acrossLeft, reach: 2.4 })
    const still: Stance = { at: new Vector3(), yaw: 0 }
    const body: HitBody = { at: new Vector3(0, 0, -1.8), radius: 0.45, height: 1.75 }
    const at = (n: number) => {
      for (let i = 0; i < n; i++) {
        const c = sweep(v, i / n, (i + 1) / n, still, still, body)
        if (c) return c
      }
      throw new Error('missed')
    }
    for (const n of [1, 2, 5, 12]) {
      const c = at(n)
      expect(c.u).toBeCloseTo(at(60).u, 1)
      // On the skin, on the side the blade came from, moving to the attacker's left.
      expect(Math.hypot(c.at.x - body.at.x, c.at.z - body.at.z)).toBeLessThanOrEqual(0.451)
      expect(c.at.x).toBeGreaterThan(0)
      expect(c.travel.x).toBeLessThan(-0.5)
    }
  })

  it('follow the angles they are drawn with', () => {
    const at = (v: ArcVolume | ThrustVolume, u: number) =>
      bladeAt(v, u, new Vector3(), 0, { base: new Vector3(), tip: new Vector3() }).tip.clone()
    // Right to left as the attacker sees it. Facing -Z, right is +X.
    expect(at(arc(cuts.acrossLeft), 0).x).toBeGreaterThan(1)
    expect(at(arc(cuts.acrossLeft), 1).x).toBeLessThan(-1)
    // From over the right shoulder to the lower left.
    const down = arc(cuts.downLeft)
    expect(at(down, 0).y).toBeGreaterThan(1.8)
    expect(at(down, 1).y).toBeLessThan(0.4)
    expect(at(down, 1).x).toBeLessThan(-0.5)
    expect(at(arc(cuts.rising), 1).y).toBeGreaterThan(2.8)
    // Turned a quarter left, "ahead" is -X.
    const turned = bladeAt(thrust({ reach: 2 }), 1, new Vector3(5, 1, 5), Math.PI / 2, blade)
    expect(turned.tip.x).toBeCloseTo(3, 5)
    expect(turned.tip.y).toBeCloseTo(2.15, 5)
  })

  it('stay above the floor', () => {
    for (const set of defaultMovesets)
      for (const m of Object.values(set.moves))
        for (const v of m.volumes) {
          if (v.kind !== 'arc') continue
          for (let i = 0; i <= 20; i++)
            expect(bladeAt(v, i / 20, new Vector3(), 0, blade).tip.y, `${set.id}/${m.id} at ${i / 20}`).toBeGreaterThan(0)
        }
    // Chops end right at it.
    expect(Math.sin(arc({ ...cuts.overhead, reach: 3 }).to * DEG) * 3 + 1.15).toBeCloseTo(0.04, 5)
  })

  it('measure bursts from the ground up', () => {
    const at = new Vector3()
    const body = (x: number, y = 0): HitBody => ({ at: new Vector3(x, y, 0), radius: 0.4, height: 1.8 })
    expect(burstGap(at, 2, 1.6, body(2.3))).toBeCloseTo(1.9, 6)
    expect(burstGap(at, 2, 1.6, body(2.5))).toBeNull()
    expect(burstGap(at, 2, 1.6, body(1, 1.8)), 'jumped over').toBeNull()
  })
})
