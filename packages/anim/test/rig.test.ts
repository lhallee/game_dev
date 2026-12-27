import { Rng } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { B, CAST, Cloth, fabrik, Rig, reachArm, reachLeg } from '../src/index.ts'
import { buildCharacter, type CharacterModel } from '../src/model/character.ts'
import { bodyColliders } from '../src/rig/cloth.ts'
import { humanShape } from '../src/rig/skeleton.ts'

// The roughest model has every sheet and bone of the finest, at a fraction of the work.
const model: CharacterModel = buildCharacter(CAST.traveler, 0.3)
const body = () => new Rig(humanShape(model.body), model.sheets, model.boneCount)
const upright = new Quaternion()
const still = new Vector3()

describe('skin', () => {
  it('gives every vertex weights that add up to 1, on bones that exist', () => {
    for (const { skinIndex, skinWeight, count } of [model.head, model.rest]) {
      let worst = 0
      let far = 0
      for (let i = 0; i < count; i++) {
        let sum = 0
        for (let k = 0; k < 4; k++) {
          sum += skinWeight[i * 4 + k]
          far = Math.max(far, skinIndex[i * 4 + k])
        }
        worst = Math.max(worst, Math.abs(sum - 1))
      }
      expect(worst).toBeLessThan(1e-5)
      expect(far).toBeLessThan(model.boneCount)
    }
  })
})

describe('limbs', () => {
  const rng = new Rng('reach')
  it('put a hand exactly where it is wanted, without stretching the arm', () => {
    const rig = body()
    const at = (b: number) => rig.position(b, new Vector3())
    const upper = at(B.rightUpperArm).distanceTo(at(B.rightLowerArm))
    const lower = at(B.rightLowerArm).distanceTo(at(B.rightHand))
    for (let i = 0; i < 40; i++) {
      const way = new Vector3(rng.range(-0.4, 1), rng.range(-1, 1), rng.range(-1, 0.3)).normalize()
      const target = at(B.rightUpperArm).addScaledVector(way, rng.range(0.35, 0.97) * (upper + lower))
      expect(reachArm(rig, 'right', target)).toBeLessThan(1e-3)
      expect(at(B.rightHand).distanceTo(target)).toBeLessThan(1e-3)
      expect(at(B.rightUpperArm).distanceTo(at(B.rightLowerArm))).toBeCloseTo(upper, 4)
      expect(at(B.rightLowerArm).distanceTo(at(B.rightHand))).toBeCloseTo(lower, 4)
    }
  })
  it('straighten toward what is out of reach, and say by how much they miss', () => {
    const rig = body()
    const hip = rig.position(B.leftUpperLeg, new Vector3())
    const foot = rig.position(B.leftFoot, new Vector3())
    const target = hip.clone().add(new Vector3(-0.3, -3, -0.4))
    const miss = reachLeg(rig, 'left', target)
    expect(miss).toBeGreaterThan(1.5)
    const now = rig.position(B.leftFoot, new Vector3())
    expect(now.distanceTo(target)).toBeCloseTo(miss, 2)
    expect(now.sub(hip).angleTo(target.clone().sub(hip))).toBeLessThan(0.02)
    expect(foot.y).toBeGreaterThan(0)
  })
  it('bend a chain to its target and keep its lengths', () => {
    const lengths = [0.3, 0.28, 0.26, 0.2, 0.16]
    for (let i = 0; i < 20; i++) {
      const points: number[] = []
      for (let k = 0, y = 0; k <= lengths.length; y += lengths[k++] ?? 0) points.push(0.01 * k, y, 0)
      const target = { x: rng.range(-0.7, 0.7), y: rng.range(-0.5, 0.7), z: rng.range(-0.6, 0.6) }
      expect(fabrik(points, lengths, target, 60)).toBeLessThan(2e-3)
      lengths.forEach((l, k) => {
        const d = Math.hypot(
          points[k * 3 + 3] - points[k * 3],
          points[k * 3 + 4] - points[k * 3 + 1],
          points[k * 3 + 5] - points[k * 3 + 2],
        )
        expect(d).toBeCloseTo(l, 4)
      })
    }
  })
})

describe('hair and cloth', () => {
  /** Run, stop dead, and turn around in a gusty wind. Gives where everything ends up. */
  const run = (fps: number, from = 0) => {
    const rig = body()
    const cloth = new Cloth(model.sheets, bodyColliders(model.body, 0.004))
    const at = new Vector3(from, 0, 0)
    const turn = new Quaternion()
    let longest = 0
    let t = 0
    const wind = (x: number, _z: number, out: { x: number; z: number }) => {
      out.x = 4 + 3 * Math.sin((x - from) * 0.2 + t * 2)
      out.z = 2
    }
    for (let i = 0; i < fps * 3; i++) {
      t = i / fps
      if (t < 1.5) at.z -= 7 / fps
      turn.setFromAxisAngle(new Vector3(0, 1, 0), t < 1.5 ? 0 : Math.min(Math.PI, (t - 1.5) * 9))
      cloth.step(rig, at, turn, 1 / fps, wind, 0)
      model.sheets.forEach((s, k) => {
        for (let r = 1; r < s.rows; r++)
          for (let c = 0; c < s.cols; c += 3) {
            const a = cloth.pointAt(k, c, r - 1)
            const b = cloth.pointAt(k, c, r)
            const p = s.points[(r - 1) * s.cols + c]
            const q = s.points[r * s.cols + c]
            longest = Math.max(longest, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / Math.max(0.01, p.distanceTo(q)))
          }
      })
    }
    const ends = model.sheets.map((s, k) => cloth.pointAt(k, Math.floor(s.cols / 2), s.rows - 1))
    return { ends: ends.map(([x, y, z]) => new Vector3(x - at.x, y, z - at.z)), longest }
  }
  const smooth = run(144)
  const near = run(60)

  it('hold together at 20 and at 144 frames a second, and settle in the same place', () => {
    const rough = run(20)
    for (const { ends, longest } of [smooth, rough]) {
      for (const e of ends) expect(Number.isFinite(e.x + e.y + e.z)).toBe(true)
      expect(longest).toBeLessThan(1.25)
    }
    rough.ends.forEach((e, i) => {
      expect(e.distanceTo(smooth.ends[i])).toBeLessThan(0.12)
    })
  })
  it('hang no differently a thousand kilometers from the middle of the world', () => {
    run(60, 1e6).ends.forEach((e, i) => {
      expect(e.distanceTo(near.ends[i])).toBeLessThan(1e-3)
    })
  })
  it('come along when their owner is moved in an instant', () => {
    const rig = body()
    const cloth = new Cloth(model.sheets, bodyColliders(model.body, 0.004))
    for (let i = 0; i < 30; i++) cloth.step(rig, still, upright, 1 / 60)
    const before = model.sheets.map((_, k) => new Vector3(...cloth.pointAt(k, 0, 1)))
    const there = new Vector3(400, 12, -90)
    cloth.step(rig, there, upright, 1 / 60)
    model.sheets.forEach((_, k) => {
      expect(new Vector3(...cloth.pointAt(k, 0, 1)).sub(there).distanceTo(before[k])).toBeLessThan(0.02)
    })
  })
})
