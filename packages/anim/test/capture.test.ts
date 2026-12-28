import { Rng } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { B, BODY_BONES, bone, type HumanBone, SIDES } from '../src/bones.ts'
import { type BvhOptions, commonName, writeBvh } from '../src/capture/bvh.ts'
import { shape } from '../src/capture/fit.ts'
import { type Landmark, Recorder } from '../src/capture/recorder.ts'
import { loadBvh, Recording } from '../src/capture/retarget.ts'
import { Clip, clip } from '../src/clip/clip.ts'
import { ANKLE, BALL, HEEL } from '../src/clip/posing.ts'
import { Body } from '../src/model/body.ts'
import '../src/index.ts'
import { HAND_R, PLANT, restPose } from '../src/rig/pose.ts'
import { Rig } from '../src/rig/skeleton.ts'

const DEG = Math.PI / 180
const RAW = { feet: false, smooth: 0 } as const
const LIMBS: [string, string][] = [
  ['UpperArm', 'LowerArm'],
  ['LowerArm', 'Hand'],
  ['UpperLeg', 'LowerLeg'],
  ['LowerLeg', 'Foot'],
]
const rigs = [new Rig(shape), new Rig(shape)]

/** Largest and average angle, in degrees, between how two clips point their limbs and turn their hands, chest, and head. */
function compare(a: Clip, b: Clip, solid = true) {
  const pose = restPose()
  let worst = 0
  let sum = 0
  let n = 0
  const see = (angle: number) => {
    worst = Math.max(worst, angle / DEG)
    sum += angle / DEG
    n++
  }
  const v = [new Vector3(), new Vector3()]
  const w = new Vector3()
  const q = [new Quaternion(), new Quaternion()]
  for (let t = 0; t < Math.min(a.length, b.length) - 0.03; t += 1 / 20) {
    ;[a, b].forEach((c, i) => {
      rigs[i].setPose(c.sample(t, pose))
      rigs[i].solve()
    })
    for (const s of SIDES)
      for (const [from, to] of LIMBS) {
        rigs.forEach((r, i) => {
          r.position(bone(s, to), v[i]).sub(r.position(bone(s, from), w))
        })
        see(v[0].angleTo(v[1]))
      }
    const whole = [B.hips, B.upperChest, B.head, ...(solid ? [B.leftHand, B.rightHand, B.leftFoot, B.rightFoot] : [])]
    for (const b of whole) see(rigs[0].rotation(b, q[0]).angleTo(rigs[1].rotation(b, q[1])))
  }
  return { worst, mean: sum / n }
}

/** A clip carried over the ground at the speed it is made for, with some tremble. */
function walking(name: string, speed: number, seconds: number, tremble = 0): Clip {
  const rng = new Rng('tremble')
  const c = clip(name)
  const q = new Quaternion()
  const e = new Vector3()
  return new Clip({
    name: `${name} along`,
    length: seconds,
    rate: 60,
    exact: true,
    pose(time, out) {
      c.sample(time, out)
      if (tremble)
        for (let b = 0; b < BODY_BONES; b++) {
          e.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).multiplyScalar(tremble * DEG)
          q.set(e.x / 2, e.y / 2, e.z / 2, 1).normalize()
          new Quaternion()
            .fromArray(out, b * 4)
            .multiply(q)
            .toArray(out, b * 4)
        }
    },
    travel(time, out) {
      out[2] = time * speed
    },
  })
}

/** How far each standing foot slides over the ground, in meters per step on average. */
function sliding(c: Clip): number {
  const pose = restPose()
  const at = new Vector3()
  const was = [new Vector3(), new Vector3()]
  const down = [false, false]
  let path = 0
  let steps = 0
  // The feet of the clean clip say when a foot stands.
  for (let t = 0.1; t < c.length - 0.1; t += 1 / 60) {
    rigs[0].setPose(c.sample(t, pose))
    rigs[0].solve()
    const [right, , forward, turn] = c.travelAt(t)
    SIDES.forEach((s, k) => {
      const f = bone(s, 'Foot')
      rigs[0].point(f, BALL, at).applyAxisAngle(new Vector3(0, 1, 0), turn)
      at.x += right
      at.z -= forward
      const low = Math.min(at.y, rigs[0].point(f, HEEL, new Vector3()).y)
      const stands = pose[PLANT + k] > 0.5 || (c.def.plant === 0 && low < 0.02)
      if (stands && down[k]) path += Math.hypot(at.x - was[k].x, at.z - was[k].z)
      else if (stands) steps++
      down[k] = stands
      was[k].copy(at)
    })
  }
  return path / steps
}

const X = new Vector3(1, 0, 0)
const Z = new Vector3(0, 0, 1)
const side = (b: HumanBone) => (b.startsWith('left') ? -1 : 1)
const roll = (b: HumanBone, degrees: number) => new Quaternion().setFromAxisAngle(Z, side(b) * degrees * DEG)

/** Skeletons as other programs make them. */
const KINDS: Record<string, BvhOptions & { off: number }> = {
  'the common names, centimeters': { off: 0.1 },
  'Z up, inches, a child, arms halfway down': {
    up: 'z',
    scale: 39.37,
    body: new Body({ age: 8 }),
    rest: (b) => (/Arm|Hand|Thumb|Index|Middle|Ring|Little/.test(b) ? roll(b, -48) : new Quaternion()),
    names: (b) => commonName(b).replace('UpLeg', 'Thigh').replace(/Leg$/, 'Shin').replace('ToeBase', 'Toe'),
    off: 0.8,
  },
  'words such as thigh_l behind a namespace, legs apart': {
    scale: 1,
    body: new Body({ age: 40, figure: 0, height: 1.92, muscle: 0.8 }),
    rest: (b) => (/Leg/.test(b) ? roll(b, 20) : new Quaternion()),
    names: (b) => {
      const words: Record<string, string> = {
        UpperLeg: 'thigh',
        LowerLeg: 'calf',
        Foot: 'foot',
        Toes: 'ball',
        Shoulder: 'clavicle',
        UpperArm: 'upperarm',
        LowerArm: 'lowerarm',
        Hand: 'hand',
      }
      const m = /^(left|right)(.*)$/.exec(b)
      return `rig:${m ? `${words[m[2]] ?? m[2].toLowerCase()}_${m[1][0]}` : b === 'hips' ? 'pelvis' : b}`
    },
    off: 0.6,
  },
  'shoulders, elbows, and knees, arms hanging, no fingers': {
    scale: 100,
    fingers: false,
    rest: (b) => (/Arm|Hand/.test(b) ? roll(b, -90) : new Quaternion()),
    names: (b) =>
      ({
        UpperLeg: 'Hip',
        LowerLeg: 'Knee',
        Foot: 'Ankle',
        Toes: 'Toe',
        Shoulder: 'Collar',
        UpperArm: 'Shoulder',
        LowerArm: 'Elbow',
        Hand: 'Wrist',
      })[b.replace(/^left|^right/, '')]?.replace(/^/, b.startsWith('left') ? 'Left' : 'Right') ?? commonName(b),
    off: 0.6,
  },
}

describe('BVH', () => {
  it('comes back as it was written', () => {
    for (const name of ['wave', 'longsword-light-1', 'jump']) {
      const c = clip(name)
      const back = loadBvh(writeBvh(c, { rate: 60 }), { name: 'back', ...RAW })
      expect(back.length).toBeCloseTo(c.length, 1)
      expect(compare(c, back).worst, name).toBeLessThan(0.3)
      const [a, b] = [c.sample(c.length / 2), back.sample(c.length / 2)]
      for (let f = 0; f < 5; f++) expect(b[HAND_R + f], `${name}, finger ${f}`).toBeCloseTo(a[HAND_R + f], 1)
    }
  })

  for (const [kind, o] of Object.entries(KINDS))
    it(`understands ${kind}`, () => {
      const c = clip('bow')
      const { worst, mean } = compare(c, loadBvh(writeBvh(c, { rate: 60, ...o }), RAW))
      expect(mean).toBeLessThan(o.off)
      expect(worst).toBeLessThan(Math.max(0.3, o.off * 8))
    })

  it('finds its way without names', () => {
    let n = 0
    const text = writeBvh(walking('walk', 1.4, 3), { rate: 60, names: () => `Bone_${n++}` })
    const { worst } = compare(clip('walk'), loadBvh(text, RAW))
    expect(worst).toBeLessThan(1)
    expect(() => loadBvh(text, { bones: { leftFoot: 'Bone_999' } })).toThrow('no joint "Bone_999"')
  })

  it('works out a skeleton whose bones all point one way when nothing is turned', () => {
    // Along X, as some research data has it.
    const toX = (v: Vector3) => new Quaternion().setFromUnitVectors(v.normalize(), X)
    const next: Partial<Record<string, string>> = {
      UpperLeg: 'LowerLeg',
      LowerLeg: 'Foot',
      Foot: 'Toes',
      UpperArm: 'LowerArm',
      LowerArm: 'Hand',
    }
    const rest = (b: HumanBone) => {
      const part = b.replace(/^left|^right/, '')
      const child = next[part] ? B[b.replace(part, next[part] as string) as HumanBone] : null
      if (child !== null) return toX(new Vector3().fromArray(shape.offset, child * 3))
      return toX(
        /Hand|Shoulder|Thumb|Index|Middle|Ring|Little/.test(b)
          ? new Vector3(side(b), 0, 0)
          : /Toes/.test(b)
            ? new Vector3(0, 0, -1)
            : new Vector3(0, 1, 0),
      )
    }
    const c = walking('walk', 1.4, 4)
    const { mean, worst } = compare(c, loadBvh(writeBvh(c, { rate: 60, rest, body: new Body({ age: 30, height: 1.9 }) }), RAW))
    expect(mean).toBeLessThan(4)
    expect(worst).toBeLessThan(22)
  })

  it('says what is wrong with a file', () => {
    const good = writeBvh(clip('wave'))
    expect(() => loadBvh('hello')).toThrow('not a BVH file')
    expect(() => loadBvh(good.slice(0, 900))).toThrow('no MOTION')
    expect(() => loadBvh(good.replace(/Hips/, 'A').replace(/Hand/g, 'Cup'), { bones: { leftFeet: 'A' } as never })).toThrow('leftFeet')
  })
})

describe('cleanup', () => {
  const tall = new Body({ age: 30, height: 1.9 })
  const raw = writeBvh(walking('walk', 1.4, 4, 1.2), { rate: 60, body: tall })

  it('keeps standing feet where they are', () => {
    const before = sliding(loadBvh(raw, RAW))
    const after = sliding(loadBvh(raw))
    expect(before).toBeGreaterThan(0.02)
    expect(after).toBeLessThan(0.004)
  })

  it('takes out tremble and keeps quick moves', () => {
    const wild = (c: Clip) => {
      // How much the elbow's speed changes from frame to frame.
      let sum = 0
      const p = [0, 1, 2].map(() => new Vector3())
      for (let i = 0; i + 2 < c.length * 60; i++) {
        for (let k = 0; k < 3; k++) {
          rigs[0].setPose(c.sample((i + k) / 60))
          rigs[0].solve()
          rigs[0].position(B.rightHand, p[k])
        }
        sum += p[0].add(p[2]).addScaledVector(p[1], -2).length()
      }
      return sum
    }
    expect(wild(loadBvh(raw))).toBeLessThan(0.45 * wild(loadBvh(raw, RAW)))
    const cut = clip('longsword-heavy')
    const far = (c: Clip) => {
      let most = 0
      const a = new Vector3()
      const b = new Vector3()
      for (let t = 0; t + 1 / 60 < c.length; t += 1 / 60) {
        for (const [time, v] of [
          [t, a],
          [t + 1 / 60, b],
        ] as const) {
          rigs[0].setPose(c.sample(time))
          rigs[0].solve()
          rigs[0].position(B.rightHand, v)
        }
        most = Math.max(most, a.distanceTo(b) * 60)
      }
      return most
    }
    expect(far(loadBvh(writeBvh(cut, { rate: 60 })))).toBeGreaterThan(0.85 * far(cut))
  })

  it('hands the way over the ground to the game, or leaves it out', () => {
    const c = loadBvh(raw)
    const k = new Recording(raw).scale / 0.01
    expect(k).toBeLessThan(0.95)
    // Stride for stride: a tall walker covers less ground with shorter legs.
    expect(c.travelAt(c.length)[2]).toBeCloseTo(1.4 * c.length * k, 1)
    expect(Math.abs(c.travelAt(c.length)[0])).toBeLessThan(0.05)
    const spot = loadBvh(raw, { travel: false })
    expect(spot.travelAt(2)[2]).toBe(0)
    rigs[0].setPose(spot.sample(3.5))
    rigs[0].solve()
    expect(Math.abs(rigs[0].p[2])).toBeLessThan(0.1)
    // Someone who only waves isn't moved at all.
    expect(loadBvh(writeBvh(clip('wave'))).def.travel).toBeUndefined()
  })

  it('closes a loop where the motion repeats', () => {
    const c = loadBvh(raw, { loop: true })
    const round = clip('walk').length
    expect(c.loop).toBe(true)
    expect(Math.abs(c.length / round - Math.round(c.length / round))).toBeLessThan(0.06)
    const [end, start] = [c.sample(c.length - 1e-4), c.sample(0)]
    const [q, r] = [new Quaternion(), new Quaternion()]
    for (let b = 0; b < BODY_BONES; b++) expect(q.fromArray(end, b * 4).angleTo(r.fromArray(start, b * 4)) / DEG).toBeLessThan(1)
    // Round after round goes on.
    expect(c.travelAt(c.length * 3)[2]).toBeCloseTo(c.travelAt(c.length * 0.9999)[2] * 3, 1)
    expect(sliding(c)).toBeLessThan(0.005)
  })
})

describe('Recorder', () => {
  /** What a tracker would see of a clip: 33 points from the hips, x right, y down, z away. */
  function track(c: Clip, time: number, rng: Rng): Landmark[] {
    const rig = rigs[0]
    rig.setPose(c.sample(time))
    rig.solve()
    const p = Array.from({ length: 33 }, () => new Vector3())
    const put = (i: number, b: number, x = 0, y = 0, z = 0) => rig.point(b, new Vector3(x, y, z), p[i])
    put(0, B.head, 0, 0.07 - 0.1 * Math.tan(10 * DEG), -0.1)
    SIDES.forEach((s, k) => {
      put(7 + k, B.head, (k ? 1 : -1) * 0.07, 0.07)
      const parts: [number, string][] = [
        [11, 'UpperArm'],
        [13, 'LowerArm'],
        [15, 'Hand'],
        [17, 'LittleProximal'],
        [19, 'IndexProximal'],
        [23, 'UpperLeg'],
        [25, 'LowerLeg'],
        [27, 'Foot'],
      ]
      for (const [i, part] of parts) put(i + k, bone(s, part))
      put(29 + k, bone(s, 'Foot'), 0, 0.01 - ANKLE.y, 0.045)
      put(31 + k, bone(s, 'Foot'), 0, 0.01 - ANKLE.y, -0.16)
    })
    const mid = p[23].clone().add(p[24]).multiplyScalar(0.5)
    return p.map((v) => {
      v.sub(mid)
      const n = () => rng.range(-0.004, 0.004)
      return { x: -v.x + n(), y: -v.y + n(), z: v.z + n(), visibility: 0.9 }
    })
  }

  it('turns landmarks into the motion they came from', () => {
    const rng = new Rng('camera')
    const c = clip('wave')
    const r = new Recorder({ smooth: 0.2 })
    // Cameras don't keep perfect time.
    for (let t = 0; t < c.length; t += rng.range(0.028, 0.038)) r.add(track(c, t, rng), 100 + t)
    const back = r.clip({ name: 'tracked' })
    expect(clip('tracked')).toBe(back)
    expect(back.length).toBeCloseTo(c.length, 1)
    const { mean, worst } = compare(c, back)
    expect(mean).toBeLessThan(6)
    expect(worst).toBeLessThan(40)
    // Live, it shows the last frame.
    expect(r.live.sample(0)).toEqual(r.pose)
  })

  it('walks, although trackers only see it from the hips', () => {
    const rng = new Rng('steps')
    const c = walking('walk', 1.4, 3)
    const r = new Recorder({ smooth: 0.1 })
    for (let t = 0; t < 3; t += 1 / 30) r.add(track(c, t, rng), t)
    const back = r.clip({ name: 'tracked-walk' })
    expect(back.travelAt(back.length)[2]).toBeGreaterThan(3.4)
    expect(back.travelAt(back.length)[2]).toBeLessThan(4.8)
    // At 30 frames per second, the half frame before a foot lands counts as well.
    expect(sliding(back)).toBeLessThan(0.01)
  })

  it('mirrors, and asks for what it needs', () => {
    const rng = new Rng('mirror')
    const c = clip('wave')
    const [a, b] = [new Recorder({ smooth: 0 }), new Recorder({ smooth: 0, mirror: true })]
    const seen = track(c, 0.9, rng)
    a.add(seen, 0)
    b.add(seen, 0)
    rigs[0].setPose(a.pose)
    rigs[1].setPose(b.pose)
    for (const r of rigs) r.solve()
    const [l, r] = [rigs[0].position(B.rightHand, new Vector3()), rigs[1].position(B.leftHand, new Vector3())]
    expect(l.x).toBeCloseTo(-r.x, 2)
    expect(l.y).toBeCloseTo(r.y, 2)
    expect(() => a.add(seen.slice(0, 17), 1)).toThrow('33')
    expect(() => new Recorder().clip()).toThrow('nothing')
  })
})
