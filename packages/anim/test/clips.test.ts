import { Matrix4, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  CAST,
  clip,
  clips,
  findAct,
  Playing,
  Rig,
  restPose,
  Stretch,
  type SwingShape,
  stretchTuning,
  swingClip,
  Warp,
} from '../src/index.ts'
import '../src/clips/index.ts'
import { bladeAt, movesets } from '../../combat/src/index.ts'
import { HUMAN_BONES, MIRROR } from '../src/bones.ts'
import { holdOf } from '../src/clip/swing.ts'
import { Body } from '../src/model/body.ts'
import { humanShape } from '../src/rig/skeleton.ts'

const people = [...clips.values()].filter((c) => !c.name.endsWith('~'))
const attack = () => clip('longsword-light-1')

describe('the library', () => {
  it('has poses that are whole at every moment of every clip', () => {
    const pose = restPose()
    for (const c of people)
      for (let i = 0; i <= 12; i++) {
        c.sample((c.length * i) / 12, pose)
        for (let b = 0; b < HUMAN_BONES.length && b * 4 < 22 * 4; b++) {
          const l = Math.hypot(pose[b * 4], pose[b * 4 + 1], pose[b * 4 + 2], pose[b * 4 + 3])
          expect(Math.abs(l - 1), `${c.name} at ${i}/12, ${HUMAN_BONES[b]}`).toBeLessThan(1e-3)
        }
      }
  })
  it('marks its moments in order', () => {
    for (const c of people) {
      const marks = Object.values(c.markers)
      expect(
        [...marks].sort((a, b) => a - b),
        c.name,
      ).toEqual(marks)
      for (const m of marks) expect(m, c.name).toBeLessThanOrEqual(c.length)
    }
  })
  it('swaps left and right on request', () => {
    const c = clip('wave')
    const a = c.sample(0.4, restPose())
    const b = c.mirror.sample(0.4, restPose())
    // Mirrored across x: a turn about x stays, turns about y and z change sign.
    for (let i = 0; i < 22; i++) {
      const j = MIRROR[i]
      for (const [k, s] of [1, -1, -1, 1].entries()) expect(b[j * 4 + k]).toBeCloseTo(a[i * 4 + k] * s, 3)
    }
    expect(c.mirror.mirror).toBe(c)
  })
  it('knows what gameplay means by everyday words', () => {
    for (const act of ['sit', 'wave', 'sleep', 'talk', 'chop', 'roar', 'drink']) expect(findAct(act), act).toBeTruthy()
  })
})

describe('timing', () => {
  it('lands each part exactly when gameplay says', () => {
    const c = attack()
    const { hit, end } = c.markers
    const w = new Warp(c, [0.31, 0.07, 0.5])
    expect(w.length).toBeCloseTo(0.88, 6)
    expect(w.at(0.31)).toBeCloseTo(hit, 6)
    expect(w.at(0.38)).toBeCloseTo(end, 6)
    expect(w.at(0.88)).toBeCloseTo(c.length, 6)
    for (let t = 0; t <= 0.88; t += 0.04) expect(w.when(w.at(t))).toBeCloseTo(t, 6)
    expect(() => new Warp(c, [0.3, 0.2])).toThrow(/3 parts/)
  })
  it('does so at any frame rate', () => {
    for (const fps of [20, 60, 144]) {
      const p = new Playing(attack(), { phases: [0.3, 0.1, 0.4] })
      let hitAt = -1
      let t = 0
      while (!p.ended && t < 2) {
        t += 1 / fps
        p.advance(1 / fps, () => {})
        if (hitAt < 0 && p.time >= p.clip.markers.hit - 1e-6) hitAt = t
      }
      expect(hitAt).toBeGreaterThanOrEqual(0.3 - 1e-6)
      expect(hitAt).toBeLessThan(0.3 + 1 / fps + 1e-6)
      expect(t).toBeLessThan(0.8 + 1 / fps + 1e-6)
    }
  })
})

describe('made swings', () => {
  it('carry the tip of the blade through the arc that does the hitting', () => {
    const rig = new Rig(humanShape(new Body(CAST.swordsman.body ?? {})))
    const pose = restPose()
    const grip = new Vector3()
    const turn = new Quaternion()
    const moves = Object.entries(movesets.get('longsword')?.moves ?? {})
    let checked = 0
    for (const [name, move] of moves) {
      const v = move.volumes[0]
      if (v?.kind !== 'arc' || move.volumes.length > 1 || v.hand === 'left') continue
      checked++
      const [windup, active, recovery] = [move.windup / 60, move.active / 60, move.recovery / 60]
      const [from, to] = v.frames ?? [0, move.active]
      const c = swingClip({
        name,
        volumes: move.volumes as unknown as SwingShape[],
        timing: { windup, active, recovery },
        weapon: 'longsword',
      })
      const pivot = new Vector3(0, v.height, -v.forward)
      for (const u of [0.1, 0.5, 0.9]) {
        rig.setPose(c.sample(windup + (from + (to - from) * u) / 60, pose))
        rig.solve()
        rig.socketAt('handR', grip, turn)
        const tip = new Vector3(0, holdOf('longsword').length, 0).applyQuaternion(turn).add(grip).sub(pivot)
        const want = bladeAt(v, u, new Vector3(), 0, { base: new Vector3(), tip: new Vector3() }).tip.sub(pivot)
        expect((tip.angleTo(want) * 180) / Math.PI, `${name} at ${u}`).toBeLessThan(24)
      }
    }
    expect(checked).toBeGreaterThan(3)
  })
})

describe('squash and stretch', () => {
  it('keeps the volume, and comes to rest', () => {
    const s = new Stretch(1)
    const m = new Matrix4()
    const v = new Vector3(1, -11, -3)
    s.impact(9)
    let most = 0
    for (let i = 0; i < 240; i++) {
      s.update(1 / 240, v, i < 80 ? 1 : 0, 1, m)
      expect(m.determinant()).toBeCloseTo(1, 4)
      most = Math.max(most, -s.value)
    }
    // A hard landing takes an eighth off its height, and a second later it stands as before.
    expect(most).toBeCloseTo(9 * stretchTuning.impact, 2)
    expect(Math.abs(s.value)).toBeLessThan(0.01)
  })
})
