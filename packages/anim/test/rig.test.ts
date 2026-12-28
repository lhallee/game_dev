import { Rng } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { B, CAST, Cloth, clip, fabrik, Rig, reachArm, reachLeg } from '../src/index.ts'
import { buildCharacter, type CharacterDef, type CharacterModel } from '../src/model/character.ts'
import { offSheet } from '../src/model/sheet.ts'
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
    const cloth = new Cloth(model.sheets, bodyColliders(model.body, model.worn))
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
  it('hang over the coat below them, also in a run', () => {
    const rig = body()
    const cloth = new Cloth(model.sheets, bodyColliders(model.body, model.worn))
    const at = new Vector3()
    const way = new Float64Array(6)
    let seen = 0
    let closest = 1
    for (let i = 0; i < 120; i++) {
      if (i < 70) at.z -= 7 / 60
      cloth.step(rig, at, upright, 1 / 60)
      model.sheets.forEach((s, k) => {
        for (const { sheet } of s.over ?? []) {
          // Two strips on top of each other may flap.
          if (sheet.cols === 2) continue
          const b = model.sheets.indexOf(sheet)
          const under = sheet.points.flatMap((_, n) => cloth.pointAt(b, n % sheet.cols, Math.floor(n / sheet.cols)))
          for (let n = s.cols; n < s.points.length; n++) {
            if (offSheet(sheet, under, 0, cloth.pointAt(k, n % s.cols, Math.floor(n / s.cols)), way) < 1) continue
            seen++
            closest = Math.min(closest, way[4])
          }
        }
      })
    }
    expect(seen).toBeGreaterThan(500)
    expect(closest, 'meters outside the coat').toBeGreaterThan(0.015)
  })
  it('hang over a coat as a wide cloak, whatever the arms and legs do', () => {
    const { traveler } = CAST as Record<string, CharacterDef>
    const under = (traveler.outfit ?? []).filter((g) => g.wear !== 'scarf')
    const made = buildCharacter(
      { ...traveler, outfit: [...under, { wear: 'cloak', color: '#445566', length: 'calf', wrap: 0.9, collar: 'none' }] },
      0.3,
    )
    const cloak = made.sheets.findIndex((s) => s.name === 'cloak')
    const coat = made.sheets.findIndex((s) => s.name === 'top-skirt')
    const all = (cloth: Cloth, k: number) => {
      const { cols, rows } = made.sheets[k]
      return Array.from({ length: (rows + 1) * cols }, (_, n) => cloth.pointAt(k, n % cols, Math.floor(n / cols)))
    }
    const way = new Float64Array(6)
    for (const id of ['walk', 'run', 'cast-sky', 'longsword-light-1']) {
      const motion = clip(id)
      const rig = new Rig(humanShape(made.body), made.sheets, made.boneCount)
      const cloth = new Cloth(made.sheets, bodyColliders(made.body, made.worn))
      let seen = 0
      let inside = 0
      for (let i = 0; i < 90; i++) {
        rig.setPose(motion.sample(motion.loop ? (i / 60) % motion.length : Math.min(i / 60, motion.length)))
        rig.solve()
        cloth.step(rig, still, upright, 1 / 60)
        const below = all(cloth, coat).flat()
        for (const p of all(cloth, cloak).slice(made.sheets[cloak].cols * 2)) {
          if (offSheet(made.sheets[coat], below, 0, p, way) < 1) continue
          seen++
          // Beside the opening of the coat a cloak may hang between its fronts.
          if (way[5] >= 1 && way[5] <= made.sheets[coat].cols - 2 && way[4] < -0.01) inside++
        }
      }
      expect(seen, id).toBeGreaterThan(500)
      // A corner that a stroke throws around may dip in for a frame.
      expect(inside / seen, `${id}: share of the cloak in the coat`).toBeLessThan(0.005)
    }
  })
  it('trail over a cloak as the ends of a scarf, or stay under it', () => {
    const { traveler } = CAST as Record<string, CharacterDef>
    const scarf = (traveler.outfit ?? []).filter((g) => g.wear === 'scarf')
    const others = (traveler.outfit ?? []).filter((g) => g.wear !== 'scarf')
    const cloak = { wear: 'cloak', color: '#445566', length: 'calf', wrap: 0.6 } as const
    const names = (outfit: CharacterDef['outfit']) => buildCharacter({ ...traveler, outfit }, 0.3).sheets.map((s) => s.name)
    expect(names([...others, ...scarf])).toContain('scarf-a')
    expect(names([...others, ...scarf, cloak])).not.toContain('scarf-a')

    const made = buildCharacter({ ...traveler, outfit: [...others, cloak, ...scarf] }, 0.3)
    const at = made.sheets.findIndex((s) => s.name === 'cloak')
    const { cols, rows } = made.sheets[at]
    const way = new Float64Array(6)
    // How far the nearest point of the ends is from the cloak, on its outside.
    const closest = (points: (sheet: number) => (readonly number[])[]) => {
      const below = points(at).flat()
      let least = 1
      made.sheets.forEach((s, k) => {
        if (!s.name.startsWith('scarf')) return
        for (const p of points(k).slice(s.cols))
          if (offSheet(made.sheets[at], below, 0, p, way) === 1 && way[5] >= 1 && way[5] <= cols - 2) least = Math.min(least, way[4])
      })
      return least
    }
    expect(rows).toBeGreaterThan(3)
    expect(closest((k) => made.sheets[k].points.map((p) => p.toArray()))).toBeGreaterThan(0.015)
    const rig = new Rig(humanShape(made.body), made.sheets, made.boneCount)
    const cloth = new Cloth(made.sheets, bodyColliders(made.body, made.worn))
    const walk = clip('walk')
    let least = 1
    for (let i = 0; i < 90; i++) {
      rig.setPose(walk.sample((i / 60) % walk.length))
      rig.solve()
      cloth.step(rig, still, upright, 1 / 60)
      least = Math.min(
        least,
        closest((k) => made.sheets[k].points.map((_, n) => cloth.pointAt(k, n % made.sheets[k].cols, Math.floor(n / made.sheets[k].cols)))),
      )
    }
    expect(least).toBeGreaterThan(0)
  })
  it('come to rest when a pose is held, also where a leg pushes on them', () => {
    for (const id of ['crouch', 'sprint', 'slide', 'cast-sky']) {
      const motion = clip(id)
      const rig = body()
      const cloth = new Cloth(model.sheets, bodyColliders(model.body, model.worn))
      const now = () =>
        model.sheets.flatMap((s, k) =>
          Array.from({ length: s.cols * s.rows }, (_, n) => cloth.pointAt(k, n % s.cols, 1 + Math.floor(n / s.cols))),
        )
      let before = now()
      let fastest = 0
      for (let i = 0; i < 240; i++) {
        rig.setPose(motion.sample(Math.min(i / 60, motion.length / 2)))
        rig.solve()
        cloth.step(rig, still, upright, 1 / 60)
        const at = now()
        if (i >= 200)
          for (const [n, [x, y, z]] of at.entries())
            fastest = Math.max(fastest, Math.hypot(x - before[n][0], y - before[n][1], z - before[n][2]) * 60)
        before = at
      }
      expect(fastest, `${id}: meters a second`).toBeLessThan(0.05)
    }
  })
  it('lie on a cloak and its collar where hair is long, and come to rest there', () => {
    const { traveler } = CAST as Record<string, CharacterDef>
    const hair = { color: '#333333', ...traveler.hair }
    const under = (traveler.outfit ?? []).filter((g) => g.wear !== 'scarf')
    const cases = [
      { tie: 'none', back: 'long', collar: 'fur', moves: 'runs' },
      { tie: 'twintails', back: 'none', collar: 'none', moves: 'jumps' },
      { tie: 'ponytail', back: 'none', collar: 'hood', moves: 'turns' },
    ] as const
    for (const { tie, back, collar, moves } of cases) {
      const made = buildCharacter(
        { ...traveler, hair: { ...hair, tie, back }, outfit: [...under, { wear: 'cloak', color: '#445566', length: 'calf', collar }] },
        0.3,
      )
      const cloak = made.sheets.findIndex((s) => s.name === 'cloak')
      const { cols, rows } = made.sheets[cloak]
      const long = made.sheets.filter((s) => s.over?.[0]?.sheet === made.sheets[cloak])
      expect(long.length, tie).toBeGreaterThan(0)
      const rig = new Rig(humanShape(made.body), made.sheets, made.boneCount)
      const cloth = new Cloth(made.sheets, bodyColliders(made.body, made.worn))
      const at = new Vector3()
      const turn = new Quaternion()
      const way = new Float64Array(6)
      let deepest = 0
      let fastest = 0
      let before: number[] = []
      for (let i = 0; i < 300; i++) {
        const speed = i < 90 ? Math.min(7, i * 0.35) : 0
        const yaw = moves === 'turns' ? Math.min(Math.PI, Math.max(0, i - 45) * 0.25) : 0
        const up = moves === 'jumps' ? Math.max(0, i - 40) / 60 : 0
        turn.setFromAxisAngle(new Vector3(0, 1, 0), yaw)
        at.set(at.x - (Math.sin(yaw) * speed) / 60, Math.max(0, 6.5 * up - 8.1 * up * up), at.z - (Math.cos(yaw) * speed) / 60)
        cloth.step(rig, at, turn, 1 / 60)
        const on = Array.from({ length: (rows + 1) * cols }, (_, n) => cloth.pointAt(cloak, n % cols, Math.floor(n / cols))).flat()
        const points = long.flatMap((s) =>
          Array.from({ length: s.rows * s.cols }, (_, n) => cloth.pointAt(made.sheets.indexOf(s), n % s.cols, 1 + Math.floor(n / s.cols))),
        )
        for (const p of points) {
          if (offSheet(made.sheets[cloak], on, 0, p, way) < 1) continue
          // Above the shoulders hair is still on its way there, and the cloak's free edges fold over in the wind.
          if (way[3] >= 1 && way[5] >= 1 && way[5] <= cols - 2) deepest = Math.max(deepest, -way[4])
        }
        const now = points.flat()
        if (i >= 250) for (const [n, x] of now.entries()) fastest = Math.max(fastest, Math.abs(x - before[n]) * 60)
        before = now
      }
      expect(deepest, `${tie}: meters into the cloak`).toBeLessThan(0.01)
      expect(fastest, `${tie}: meters a second, long after stopping`).toBeLessThan(0.02)
    }
  })
  it('go around the arms, also between their points', () => {
    const hunter = buildCharacter(CAST.hunter, 0.3)
    const rig = new Rig(humanShape(hunter.body), hunter.sheets, hunter.boneCount)
    const colliders = bodyColliders(hunter.body, hunter.worn)
    const cloth = new Cloth(hunter.sheets, colliders)
    const k = hunter.sheets.findIndex((s) => s.cols > 2 && s.avoid.includes('arms'))
    const { cols, rows } = hunter.sheets[k]
    const run = clip('run')
    const [a, b, p, q] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]
    let least = 1
    for (let i = 0; i < 90; i++) {
      rig.setPose(run.sample((i / 60) % run.length))
      rig.solve()
      cloth.step(rig, still, upright, 1 / 60)
      for (const arm of colliders.filter((c) => c.group === 'arms')) {
        rig.point(arm.a, a.set(...arm.ao), a)
        rig.point(arm.b, b.set(...arm.bo), b).sub(a)
        for (let r = 1; r < rows; r++)
          for (let c = 1; c < cols; c++) {
            p.set(0, 0, 0)
            for (const [dc, dr] of [
              [0, 0],
              [1, 0],
              [0, 1],
              [1, 1],
            ])
              p.add(q.set(...cloth.pointAt(k, c - dc, r + dr)).multiplyScalar(0.25))
            // A pouch is a ball, and has no length.
            const along = Math.min(1, Math.max(0, p.sub(a).dot(b) / Math.max(1e-9, b.lengthSq())))
            least = Math.min(least, p.addScaledVector(b, -along).length() - arm.ra - (arm.rb - arm.ra) * along)
          }
      }
    }
    expect(least).toBeGreaterThan(0)
  })
  it('come along when their owner is moved in an instant', () => {
    const rig = body()
    const cloth = new Cloth(model.sheets, bodyColliders(model.body, model.worn))
    for (let i = 0; i < 30; i++) cloth.step(rig, still, upright, 1 / 60)
    const before = model.sheets.map((_, k) => new Vector3(...cloth.pointAt(k, 0, 1)))
    const there = new Vector3(400, 12, -90)
    cloth.step(rig, there, upright, 1 / 60)
    model.sheets.forEach((_, k) => {
      expect(new Vector3(...cloth.pointAt(k, 0, 1)).sub(there).distanceTo(before[k])).toBeLessThan(0.02)
    })
  })
})
