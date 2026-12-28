import { at, hypot, Transform } from '@gf/core'
import { Body, Layer, RAPIER } from '@gf/physics'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { defineMovement, drive, launch, Motor, MovementLab, movementProfile, movementProfiles, requestMove } from '../src/index.ts'
import { hills, masher, messyCourse } from './course.ts'

const RAD = Math.PI / 180

/** A ramp whose foot is at `z`, rising toward -Z. */
function ramp(lab: MovementLab, degrees: number, z: number, length: number, width = 12) {
  const a = degrees * RAD
  lab.box(
    [0, (Math.sin(a) * length) / 2 - 0.5 * Math.cos(a), z - (Math.cos(a) * length) / 2 - 0.5 * Math.sin(a)],
    [width, 1, length],
    [degrees, 0, 0],
  )
}
async function ready(z = 0, profile = 'hero') {
  const lab = await MovementLab.create()
  lab.floor()
  lab.spawn(0, 0.03, z, { profile })
  lab.run(0.3)
  return lab
}
async function sprinting(z = 0) {
  const lab = await ready(z)
  lab.m.intent.sprint = true
  lab.push(0)
  return lab
}

describe('land that is not solid yet', () => {
  const height = (x: number, z: number) => 20 + Math.sin(x * 0.05) * 4 + Math.cos(z * 0.04) * 5
  async function wild() {
    const lab = await MovementLab.create()
    lab.game.provide(
      'land' as never,
      {
        heightAt: height,
        normalAt: (x: number, z: number, out: Vector3) =>
          out.set(height(x - 0.5, z) - height(x + 0.5, z), 1, height(x, z - 0.5) - height(x, z + 0.5)).normalize(),
        waterAt: () => null,
      } as never,
    )
    /** The same land as something to stand on, the way it is around a player. */
    const harden = () => {
      const cells = 64
      const heights = new Float32Array((cells + 1) ** 2)
      for (let j = 0; j <= cells; j++) for (let i = 0; i <= cells; i++) heights[j * (cells + 1) + i] = height(i * 2 - 64, j * 2 - 64)
      return lab.game.service('physics').addStatic({ kind: 'heightfield', cells, size: 128, heights }, new Vector3(0, 0, 0), null, {
        layer: Layer.terrain,
        surface: 'grass',
      })
    }
    return { lab, harden, above: () => lab.feet.y - height(lab.feet.x, lab.feet.z) }
  }

  it('carries people who stand, walk, and jump on it, however far the player is', async () => {
    const { lab, above } = await wild()
    lab.spawn(0, height(0, 0), 0)
    lab.run(30)
    expect(above()).toBeCloseTo(0, 2)
    expect(lab.m.grounded).toBe(true)

    lab.push(40)
    let airborne = 0
    let off = 0
    for (let i = 0; i < 600; i++) {
      lab.run(1 / 60)
      off = Math.max(off, Math.abs(above()))
      if (!lab.m.grounded) airborne++
    }
    expect(hypot(lab.feet.x, lab.feet.z)).toBeGreaterThan(45)
    expect(off).toBeLessThan(0.02)
    expect(airborne).toBe(0)

    requestMove(lab.m, 'jump')
    let top = 0
    for (let i = 0; i < 120; i++) {
      lab.run(1 / 60)
      top = Math.max(top, above())
    }
    expect(top).toBeGreaterThan(0.8)
    expect(above()).toBeCloseTo(0, 2)
    expect(lab.m.grounded).toBe(true)
  })

  it('turns solid underfoot, and stops being solid, without anyone noticing', async () => {
    const { lab, harden, above } = await wild()
    lab.spawn(-30, height(-30, 10), 10)
    lab.push(0)
    lab.run(1)
    lab.events.length = 0
    let ground = harden()
    let off = 0
    for (let turn = 0; turn < 4; turn++) {
      for (let i = 0; i < 60; i++) {
        lab.run(1 / 60)
        off = Math.max(off, Math.abs(above()))
        expect(lab.m.grounded).toBe(true)
      }
      if (turn % 2) ground = harden()
      else ground.remove()
    }
    // The solid one is made of flat triangles, two meters wide.
    expect(off).toBeLessThan(0.04)
    expect(lab.events.filter((e) => e.kind === 'land')).toEqual([])
  })

  it('leaves people on whatever stands on it', async () => {
    const { lab, above } = await wild()
    lab.box([0, 40, 0], [6, 1, 6])
    lab.spawn(0, 41, 0)
    lab.run(5)
    expect(lab.feet.y).toBeCloseTo(40.5, 1)
    // Off the edge, and down to the land below.
    lab.push(0)
    lab.run(4)
    expect(above()).toBeCloseTo(0, 2)
  })
})

describe('ground', () => {
  it('reaches running and sprinting speed quickly and stops quickly', async () => {
    const lab = await ready()
    lab.push(0)
    lab.run(0.25)
    expect(lab.speed).toBeCloseTo(5.8, 1)
    lab.m.intent.sprint = true
    lab.run(0.25)
    expect(lab.speed).toBeCloseTo(8.2, 1)
    lab.release()
    lab.run(0.3)
    expect(lab.speed).toBe(0)
  })

  it('climbs stairs without slowing, hopping, or stalling', async () => {
    const lab = await sprinting()
    for (let i = 0; i < 20; i++) lab.box([0, (i + 1) * 0.1, -13 - i * 0.3], [6, (i + 1) * 0.2, 6.3])
    let airborne = 0
    let slowest = 99
    lab.run(0.5)
    lab.until(() => {
      if (!lab.m.grounded) airborne++
      slowest = Math.min(slowest, lab.speed)
      return lab.feet.z < -15.5
    }, 4)
    expect(lab.feet.y).toBeCloseTo(4, 1)
    expect(airborne).toBe(0)
    expect(slowest).toBeGreaterThan(8.1)
  })

  it.each(['hero', 'human', 'beast'])('%s walks over steps up to its limit and is stopped by anything taller', async (profile) => {
    const { step } = movementProfile(profile).body
    for (const height of [0.1, step - 0.02, step + 0.06, step + 0.2]) {
      const lab = await ready(0, profile)
      lab.box([0, height / 2, -22], [10, height, 40])
      lab.push(0, 0.6)
      lab.run(3)
      expect(lab.feet.y).toBeCloseTo(height < step ? height : 0, 2)
    }
  })

  it('holds its speed on walkable slopes, sticks to them on the way down, and rests without drifting', async () => {
    for (const degrees of [15, 30, 45, 49]) {
      const lab = await sprinting()
      ramp(lab, degrees, -6, 60)
      lab.run(2.5)
      expect(lab.m.velocity.length()).toBeCloseTo(8.2, 1)
      lab.release()
      lab.run(1)
      const rest = lab.feet.clone()
      lab.run(1)
      expect(rest.distanceTo(lab.feet)).toBeLessThan(1e-4)
      lab.push(180)
      let airborne = 0
      lab.run(1, () => void (lab.m.grounded || airborne++))
      expect(airborne).toBe(0)
    }
  })

  it('treats slopes past its limit as walls, without flickering in and out of the air', async () => {
    for (const degrees of [52, 60, 75]) {
      const lab = await sprinting()
      ramp(lab, degrees, -6, 30)
      lab.run(1.5)
      lab.events.length = 0
      lab.run(1)
      expect(lab.feet.y).toBeLessThan(0.5)
      expect(lab.count('land')).toBe(0)
      expect(lab.m.mode).toBe('ground')
    }
  })

  it('stays still in a corner while pushing into it', async () => {
    const lab = await sprinting()
    lab.box([0, 5, -10], [20, 10, 1])
    lab.box([10, 5, -5], [1, 10, 20])
    lab.push(-50)
    lab.run(3)
    const rest = lab.feet.clone()
    let moved = 0
    lab.run(1, () => {
      moved = Math.max(moved, lab.feet.distanceTo(rest))
    })
    expect(moved).toBeLessThan(1e-3)
  })

  it('slides along a wall met at an angle and keeps most of its speed', async () => {
    const lab = await sprinting()
    lab.box([4, 5, -40], [1, 10, 100])
    lab.push(-15)
    lab.run(2.5)
    expect(lab.feet.x).toBeCloseTo(3.5 - 0.335, 1)
    expect(lab.speed).toBeGreaterThan(7.5)
  })

  it('follows a heightfield and the same ground as triangles along the same path', async () => {
    const cells = 50
    const size = 100
    const wave = (x: number, z: number) => Math.sin(x * 0.21) * 2 + Math.cos(z * 0.17) * 2.4 + Math.sin(x * 0.9 + z * 0.7) * 0.2
    const heights = new Float32Array((cells + 1) ** 2)
    for (let j = 0; j <= cells; j++) for (let i = 0; i <= cells; i++) heights[j * (cells + 1) + i] = wave(i * 2 - 50, j * 2 - 50)
    const vertices: number[] = []
    const indices: number[] = []
    for (let j = 0; j <= cells; j++) {
      for (let i = 0; i <= cells; i++) {
        const k = j * (cells + 1) + i
        vertices.push(i * 2 - 50, heights[k], j * 2 - 50)
        if (i < cells && j < cells) indices.push(k, k + cells + 1, k + 1, k + 1, k + cells + 1, k + cells + 2)
      }
    }
    const paths: Vector3[] = []
    for (const kind of ['field', 'mesh']) {
      const lab = await MovementLab.create()
      if (kind === 'field') lab.solid({ kind: 'heightfield', cells, size, heights }, 0, 0, 0, Layer.terrain)
      else lab.solid({ kind: 'mesh', vertices: new Float32Array(vertices), indices: new Uint32Array(indices) }, 0, 0, 0)
      lab.spawn(0, 6, 0)
      lab.m.intent.sprint = true
      lab.run(1.2)
      let airborne = 0
      let i = 0
      lab.run(8, () => {
        lab.push(i++ * 0.7)
        if (!lab.m.grounded) airborne++
      })
      expect(airborne).toBe(0)
      expect(lab.m.velocity.length()).toBeCloseTo(8.2, 1)
      paths.push(lab.feet.clone())
    }
    expect(paths[0].distanceTo(paths[1])).toBeLessThan(0.05)
  })

  it('works millions of meters from the origin', async () => {
    const lab = await MovementLab.create()
    lab.game.setOrigin(4_000_000, 0, -6_000_000)
    lab.box([4_000_000, -1, -6_000_000], [300, 2, 300])
    lab.spawn(4_000_000, 0.1, -6_000_000)
    lab.m.intent.sprint = true
    lab.push(-90)
    lab.run(2)
    expect(lab.feet.x - 4_000_000).toBeGreaterThan(14)
    expect(lab.feet.y).toBeCloseTo(0, 3)
    expect(lab.speed).toBeCloseTo(8.2, 1)
  })

  it('stands on ground far too large for precise shape casts', async () => {
    for (const profile of movementProfiles()) {
      const lab = await MovementLab.create()
      lab.floor(6000)
      lab.spawn(3, 0.4, -2, { profile })
      lab.run(1)
      expect(lab.m.grounded).toBe(true)
      expect(Math.abs(lab.feet.y)).toBeLessThan(0.02)
    }
  })

  it('never lets careful walkers step off a cliff', async () => {
    const lab = await MovementLab.create()
    lab.box([0, -5, 0], [10, 10, 10])
    lab.spawn(0, 0.05, 0, { profile: 'human' })
    for (const degrees of [0, 45, 130, 220, 300]) {
      lab.push(degrees)
      lab.run(3)
      expect(lab.feet.y).toBeGreaterThan(-0.1)
    }
  })
})

describe('body', () => {
  it('cannot be driven through thin walls and floors at 60 m/s', async () => {
    const lab = await MovementLab.create()
    lab.floor()
    lab.box([0, 10, -10], [40, 20, 0.05])
    lab.box([0, 3, 20], [40, 0.05, 40])
    lab.spawn(0, 0.1, 0)
    lab.m.velocity.set(0, 0, -60)
    lab.run(0.6)
    expect(lab.feet.z).toBeGreaterThan(-9.7)
    lab.spawn(0, 25, 20)
    lab.m.velocity.set(0, -60, 0)
    lab.run(0.6)
    expect(lab.feet.y).toBeCloseTo(3.025, 1)
  })

  it('stays crouched under a low ceiling and stands up after it', async () => {
    const lab = await sprinting()
    lab.box([0, 1.1 + 1, -14], [6, 2, 8])
    lab.until(() => lab.feet.z < -7.5)
    lab.m.intent.slide = true
    lab.until(() => lab.feet.z < -12)
    lab.m.intent.slide = false
    lab.m.intent.sprint = false
    lab.run(0.5)
    expect(lab.m.bodyHeight).toBeLessThan(1.1)
    expect(lab.feet.z).toBeGreaterThan(-18)
    lab.until(() => lab.feet.z < -19, 6)
    lab.run(0.4)
    expect(lab.m.bodyHeight).toBeCloseTo(1.75, 2)
  })

  it('rides a moving, turning platform without slipping and takes its speed along when jumping off', async () => {
    const lab = await ready()
    const { world } = lab.game
    const platform = world.spawn(at(0, 2, 0), Body({ type: 'kinematic', shape: { kind: 'box', half: [3, 0.25, 3] } }))
    const t = world.need(platform, Transform)
    let time = 0
    lab.game.system('fixed', 50, 'platform', (dt) => {
      time += dt
      t.position.set(Math.sin(time) * 6, 2 + Math.sin(time * 1.7) * 1.2, 0)
      t.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), time * 0.5)
    })
    lab.spawn(1, 2.6, 1)
    lab.run(0.5)
    const offset = () => lab.feet.clone().sub(t.position).applyQuaternion(t.quaternion.clone().invert())
    const start = offset()
    let slip = 0
    lab.run(8, () => {
      expect(lab.m.grounded).toBe(true)
      slip = Math.max(slip, offset().distanceTo(start))
    })
    expect(slip).toBeLessThan(0.01)
    lab.until(() => Math.abs(Math.cos(time)) > 0.98)
    requestMove(lab.m, 'jump')
    lab.step()
    expect(Math.abs(lab.m.velocity.x)).toBeGreaterThan(5)
  })

  it('is carried out of the way by a closing door instead of ending up inside it', async () => {
    const lab = await ready()
    const door = lab.box([3, 1.5, 0], [1, 3, 3])
    const { physics } = lab.movement.collide
    let x = 3
    lab.run(1, () => {
      x -= 0.03
      door.collider.setTranslation(physics.local(new Vector3(x, 1.5, 0)))
    })
    expect(lab.feet.x).toBeLessThan(x - 0.5 - 0.3)
  })

  it('pushes light crates at running speed and heavy ones hardly at all', async () => {
    const reach: number[] = []
    for (const density of [25, 1500]) {
      const lab = await ready()
      const crate = lab.game.world.spawn(at(0, 0.5, -3), Body({ shape: { kind: 'box', half: [0.5, 0.5, 0.5] }, density }))
      lab.push(0)
      lab.run(2)
      reach.push(-lab.game.world.need(crate, Transform).position.z)
    }
    expect(reach[0]).toBeGreaterThan(9)
    expect(reach[1]).toBeLessThan(3.6)
  })

  it('makes room in a crowd without anyone being squeezed through a wall', async () => {
    const lab = await MovementLab.create()
    lab.floor()
    lab.box([0, 2, -3], [14, 4, 0.4])
    const { world } = lab.game
    const crowd = Array.from({ length: 24 }, (_, i) =>
      world.spawn(at(Math.cos(i) * 2.5, 0.03, Math.sin(i) * 2.5 + 2), Motor({ profile: 'human' })),
    )
    lab.spawn(0, 0.03, -2.3)
    lab.run(5, () => {
      for (const e of crowd) {
        const p = world.need(e, Transform).position
        world
          .need(e, Motor)
          .intent.move.set(-p.x, 0, -2.6 - p.z)
          .normalize()
      }
    })
    const all = [...crowd, lab.entity].map((e) => world.need(e, Transform).position)
    const nearest = all.map((a) => Math.min(...all.filter((b) => b !== a).map((b) => a.distanceTo(b)))).sort((a, b) => a - b)
    for (const p of all) expect(p.z).toBeGreaterThan(-2.7)
    expect(nearest[0]).toBeGreaterThan(0.35)
    expect(nearest[nearest.length >> 1]).toBeGreaterThan(0.5)
  })

  it('walks into someone, but straight through the middle of a giant with legs of its own', async () => {
    const reach: number[] = []
    for (const bumps of [true, false]) {
      const lab = await ready()
      lab.game.world.spawn(at(0, 0.03, -3), Motor({ profile: 'heavy', radius: 0.6, height: 1.5, bumps }))
      lab.push(0)
      lab.run(1.5)
      reach.push(-lab.feet.z)
    }
    expect(reach[0]).toBeLessThan(6)
    expect(reach[1]).toBeGreaterThan(8)
  })

  it('goes exactly as far as a lunge says, and stops', async () => {
    const lab = await ready()
    const { z } = lab.feet
    drive(lab.m, new Vector3(0, 0, -18), 0.15)
    lab.until(() => lab.m.drive === null)
    expect(z - lab.feet.z).toBeCloseTo(2.7, 2)
    lab.run(0.3)
    expect(z - lab.feet.z).toBeLessThan(2.9)
  })

  it('flies along the arc of a launch', async () => {
    const lab = await ready()
    launch(lab.m, new Vector3(6, 9, 0))
    lab.step()
    expect(lab.m.grounded).toBe(false)
    lab.until(() => lab.m.grounded)
    expect(lab.feet.x).toBeGreaterThan(4)
  })
})

describe('profiles', () => {
  it('rejects values that no move reads', async () => {
    const { defineMovement } = await import('../src/index.ts')
    expect(() => defineMovement({ name: 'typo', run: { sprnt: 9 } as never })).toThrow(/run\.sprnt/)
    const wolf = defineMovement({ name: 'test-wolf', extends: 'beast', run: { sprint: 12 } })
    expect(wolf.run.sprint).toBe(12)
    expect(wolf.run.heading).toBe(movementProfile('beast').run.heading)
  })

  it('lets nothing the size of a house spin around at once', async () => {
    const turned = async (profile: string) => {
      const lab = await ready(0, profile)
      lab.m.yaw = 0
      lab.m.intent.face = Math.PI * 0.9
      lab.run(0.5)
      return lab.m.yaw / Math.PI
    }
    expect(await turned('human')).toBeGreaterThan(0.85)
    expect(await turned('giant')).toBeCloseTo(50 / 180, 1)
  })

  it('gives beasts a turning circle', async () => {
    const lab = await ready(0, 'beast')
    lab.m.intent.sprint = true
    lab.push(0)
    lab.run(1.5)
    lab.push(180)
    let widest = 0
    lab.run(1, () => {
      widest = Math.max(widest, Math.abs(lab.feet.x))
    })
    expect(widest).toBeGreaterThan(1.5)
  })
})

describe('any input at all', () => {
  const cases = [
    ['hero', 'a', 5000],
    ['hero', 'b', 5000],
    ['human', 'c', 2500],
    ['beast', 'd', 2500],
    ['heavy', 'e', 2500],
    ['flyer', 'f', 2500],
  ] as const
  it.each(cases)(
    '%s (%s) never falls through, sticks, or runs away',
    async (profile, seed, steps) => {
      const lab = await MovementLab.create()
      messyCourse(lab, `mess${seed}`)
      lab.spawn(0, hills(0, 0) + 1, 0, { profile })
      if (profile === 'flyer') lab.m.intent.fly = true
      const mash = masher(lab, seed)
      const anchor = lab.feet.clone()
      const last = lab.feet.clone()
      let still = 0
      for (let i = 0; i < steps; i++) {
        mash()
        last.copy(lab.feet)
        lab.step()
        const p = lab.feet
        expect(Number.isFinite(p.x + p.y + p.z)).toBe(true)
        expect(p.y).toBeGreaterThan(hills(p.x, p.z) - 0.6)
        expect(lab.m.velocity.length()).toBeLessThan(45)
        expect(last.distanceTo(p)).toBeLessThan(1.4)
        if (p.distanceTo(anchor) > 0.4) {
          anchor.copy(p)
          still = 0
        } else expect(++still).toBeLessThan(420)
      }
    },
    120_000,
  )

  it('leaves out every move that is switched off, until it is switched on', async () => {
    const groups = ['slide', 'dash', 'climb', 'bounce', 'wallrun', 'mantle', 'glide', 'grapple'] as const
    const off = { on: false }
    const p = defineMovement({
      name: 'locked',
      jump: { airJumps: 0 },
      slide: off,
      dash: off,
      climb: off,
      bounce: off,
      wallrun: off,
      mantle: off,
      glide: off,
      grapple: off,
    })
    const lab = await MovementLab.create()
    messyCourse(lab, 'unlocks')
    lab.spawn(0, hills(0, 0) + 1, 0, { profile: 'locked' })
    const mash = masher(lab, 'unlocks')
    const extras = ['airjump', 'slide', 'dash', 'dodge', 'climb', 'walljump', 'wallrun', 'glide', 'grapple'] as const
    const missing = () => extras.filter((kind) => lab.count(kind) === 0)
    lab.run(40, mash)
    expect(lab.count('jump')).toBeGreaterThan(5)
    expect(missing()).toEqual([...extras])

    // Random input rarely finds a ledge, so run at a low wall on purpose.
    const vaults = async () => {
      const wall = await MovementLab.create()
      wall.floor()
      wall.box([0, 0.5, -6], [6, 1, 1])
      wall.spawn(0, 0.05, 0, { profile: 'locked' })
      wall.push(0)
      wall.run(2)
      return wall.count('mantle')
    }
    expect(await vaults()).toBe(0)

    for (const k of groups) p[k].on = true
    p.jump.airJumps = 1
    expect(await vaults()).toBe(1)
    for (let i = 0; i < 7200 && missing().length; i++) {
      mash()
      lab.step()
    }
    expect(missing()).toEqual([])
  }, 120_000)

  it('takes the same path for the same input', async () => {
    const ends: string[] = []
    for (let run = 0; run < 2; run++) {
      const lab = await MovementLab.create()
      messyCourse(lab, 'twice')
      lab.spawn(0, hills(0, 0) + 1, 0)
      const mash = masher(lab, 'same')
      for (let i = 0; i < 1500; i++) {
        mash()
        lab.step()
      }
      ends.push(`${lab.feet.toArray()} ${lab.m.velocity.toArray()} ${lab.m.mode}`)
    }
    expect(ends[0]).toBe(ends[1])
  })
})

it('keeps a gap that shape casts can rely on', () => {
  // The whole motor rests on this: a cast from just clear of a surface sees past it.
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 })
  world.createCollider(RAPIER.ColliderDesc.cuboid(20, 1, 20).setTranslation(0, -1, 0))
  world.step()
  const identity = { x: 0, y: 0, z: 0, w: 1 }
  const shape = new RAPIER.Capsule(0.5, 0.3)
  expect(world.castShape({ x: 0, y: 0.8 + 0.015, z: 0 }, identity, { x: 1, y: 0, z: 0 }, shape, 0, 5, true)).toBeNull()
  expect(world.castShape({ x: 0, y: 0.8 - 0.005, z: 0 }, identity, { x: 1, y: 0, z: 0 }, shape, 0, 5, true)?.time_of_impact).toBe(0)
})
