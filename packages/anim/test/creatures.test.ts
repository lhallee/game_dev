import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { buildPlan } from '../src/creature/asset.ts'
import { resolve } from '../src/creature/resolve.ts'
import { type Beast, findMotion, looks, PRESETS, perform } from '../src/index.ts'

/** Every body that the ready-made enemies, animals, and bosses of @gf/ai ask for. */
const ASKED =
  'boar wolf rat bat worm beetle clutcher hound stone-sentinel stalker hive-mother warden orrery deer stag hare sheep crow'.split(' ')
const drawn = Object.values(PRESETS).filter((d) => d.plan !== 'none')

describe('creatures', () => {
  it('has a look for everything the AI sends', () => {
    for (const id of ASKED) expect(looks.has(id), id).toBe(true)
  })

  it('builds bodies that are whole and stand on the ground', () => {
    for (const def of drawn) {
      const full = resolve(def)
      if (full.plan === 'fiend') continue
      const { mesh, boneCount, frame } = buildPlan(full, 0.3)
      let low = Number.POSITIVE_INFINITY
      let worst = 0
      let far = 0
      for (let i = 0; i < mesh.count; i++) {
        low = Math.min(low, mesh.position[i * 3 + 1])
        let sum = 0
        for (let k = 0; k < 4; k++) {
          sum += mesh.skinWeight[i * 4 + k]
          far = Math.max(far, mesh.skinIndex[i * 4 + k])
        }
        worst = Math.max(worst, Math.abs(sum - 1))
      }
      expect(mesh.position.every(Number.isFinite), def.id).toBe(true)
      expect(mesh.normal.every(Number.isFinite), def.id).toBe(true)
      expect(worst, def.id).toBeLessThan(1e-5)
      expect(far, def.id).toBeLessThan(Math.max(boneCount, frame.names.length))
      // Birds are modelled in flight, and serpents stretched out.
      if (full.plan === 'beast' || full.plan === 'crawler') expect(Math.abs(low), def.id).toBeLessThan(0.03)
    }
  })

  it('has the motions gameplay relies on', () => {
    for (const { id } of drawn) for (const m of ['hit', 'stagger', 'death', 'bite']) expect(findMotion(m, id), `${id} ${m}`).toBeTruthy()
  })
})

describe('a wolf', () => {
  const wolf = (seed = 4) => perform('wolf', { seed }) as Beast
  const walk = (b: Beast, seconds: number, speed: number, fps = 60, each?: () => void) => {
    b.state.velocity.set(0, 0, -speed)
    for (let i = 0; i < seconds * fps; i++) {
      b.position.z -= speed / fps
      b.update(1 / fps)
      each?.()
    }
  }

  it('keeps its feet where it put them', () => {
    const b = wolf()
    const was = b.stepper.feet.map((f) => ({ at: f.at.clone(), air: f.air }))
    let slid = 0
    let steps = 0
    b.stepper.onStep = () => steps++
    walk(b, 4, 1.7, 60, () => {
      b.stepper.feet.forEach((f, i) => {
        if (f.air < 0 && was[i].air < 0) slid = Math.max(slid, f.at.distanceTo(was[i].at))
        was[i].at.copy(f.at)
        was[i].air = f.air
      })
    })
    expect(slid).toBeLessThan(1e-6)
    expect(steps).toBeGreaterThan(12)
  })

  it('bites on the beat, at any frame rate', () => {
    for (const fps of [20, 60, 144]) {
      const b = wolf()
      b.update(1 / fps)
      const p = b.attack({ name: 'bite', timing: { windup: 0.4, active: 0.1, recovery: 0.4 }, volumes: [] })
      if (!p) throw new Error('The wolf has no bite')
      let t = 0
      while (p.time < p.clip.markers.hit - 1e-6) {
        t += 1 / fps
        b.update(1 / fps)
        if (t > 2) break
      }
      expect(t).toBeGreaterThanOrEqual(0.4 - 1e-6)
      expect(t).toBeLessThan(0.4 + 1 / fps + 1e-6)
    }
  })

  it('moves the same way every time', () => {
    const show = () => {
      const b = wolf(9)
      walk(b, 1.5, 4)
      b.act('howl', 1)
      walk(b, 0.5, 0)
      return Array.from(b.rig.matrices)
    }
    const a = show()
    expect(a.every(Number.isFinite)).toBe(true)
    expect(show()).toEqual(a)
  })

  it('dies, stays down, and gets up when told to', () => {
    const b = wolf()
    walk(b, 0.3, 2)
    b.die(new Vector3(1, 0, 0), 'dissolve')
    walk(b, 3, 0)
    expect(b.shown).toBe(0)
    expect(b.act('howl', 1)).toBeNull()
    b.revive()
    walk(b, 1, 0)
    expect(b.shown).toBe(1)
  })
})
