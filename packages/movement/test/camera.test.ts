import { at, Rng, Transform } from '@gf/core'
import { Body, Layer } from '@gf/physics'
import { Quaternion, Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import {
  bossIntro,
  CameraZone,
  comfort,
  FirstPersonRig,
  FixedRig,
  LockTarget,
  Motor,
  OrbitRig,
  PhotoRig,
  type Pose,
  playShots,
  RailRig,
} from '../src/index.ts'
import { stage } from './stage.ts'

const RAD = Math.PI / 180
const defaults = { ...comfort }
afterEach(() => void Object.assign(comfort, defaults))

const WALLS = { layers: Layer.static | Layer.terrain }
const AXES = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
].map(([x, y, z]) => new Vector3(x, y, z))

/** Where a point lands on a 16:9 screen, from -1 to 1 each way. Null when behind the camera. */
function screen(view: Pose, p: Vector3): { x: number; y: number } | null {
  const l = p.clone().sub(view.position).applyQuaternion(view.quaternion.clone().invert())
  if (l.z > -0.05) return null
  const k = Math.tan((view.fov * RAD) / 2)
  return { x: l.x / -l.z / k / (16 / 9), y: l.y / -l.z / k }
}
const inView = (view: Pose, p: Vector3, margin = 1) => {
  const s = screen(view, p)
  return s !== null && Math.abs(s.x) < margin && Math.abs(s.y) < margin
}
type Stage = Awaited<ReturnType<typeof stage>>
const frame = (s: Stage, n = 1) => {
  for (let i = 0; i < n; i++) s.game.tick(1 / 60, { draw: false })
}

describe('follow camera', () => {
  it('stands behind the player with the player in view', async () => {
    const s = await stage()
    s.input.setMove(0, 1)
    s.game.advance(3)
    const { steady } = s.cam
    const distance = steady.position.distanceTo(s.feet)
    expect(distance).toBeGreaterThan(3)
    expect(distance).toBeLessThan(7)
    expect(steady.position.z).toBeGreaterThan(s.feet.z + 2.5)
    expect(inView(steady, s.feet)).toBe(true)
    expect(inView(steady, s.feet.clone().setY(1.75))).toBe(true)
  })

  it('never clips into a wall while someone runs, jumps, and spins through a maze', async () => {
    const s = await stage()
    const rng = new Rng('maze')
    for (let i = 0; i < 140; i++) {
      const x = rng.range(-22, 22)
      const z = rng.range(-22, 22)
      if (Math.hypot(x, z) > 4.2) s.box([x, 2.5, z], [rng.range(0.3, 5), 5, rng.range(0.3, 5)])
    }
    s.box([0, 5.2, 0], [14, 0.4, 14])
    let turn = 0
    let clipped = 0
    let blind = 0
    const frames = 3000
    for (let i = 0; i < frames; i++) {
      if (i % 25 === 0) {
        turn = rng.range(-1, 1)
        s.input.setMove(rng.range(-1, 1), rng.range(-0.3, 1))
      }
      s.input.addLook(turn * 0.05, rng.range(-0.02, 0.02))
      for (const action of ['jump', 'dodge']) {
        if (rng.chance(0.012)) s.input.press(action)
        else s.input.release(action)
      }
      if (Math.hypot(s.feet.x, s.feet.z) > 24) s.m.velocity.set(-s.feet.x, 2, -s.feet.z).multiplyScalar(0.3)
      frame(s)
      const eye = s.cam.steady.position
      // The near plane's corners are about 0.08 m away.
      if (AXES.some((d) => s.physics.raycast(eye, d, 0.08, WALLS))) clipped++
      if (!s.physics.clear(s.feet.clone().setY(s.feet.y + 1.2), eye, WALLS)) blind++
    }
    expect(clipped).toBe(0)
    // Something as thin as a post may pass between them for a moment.
    expect(blind / frames).toBeLessThan(0.01)
  }, 120_000)

  it('stays back in a narrow corridor, even while the player looks at its walls', async () => {
    const s = await stage()
    s.box([-1.3, 1.5, -60], [1, 3, 120])
    s.box([1.3, 1.5, -60], [1, 3, 120])
    s.box([0, 3.1, -60], [4, 0.4, 120])
    let least = 9
    for (let i = 0; i < 900; i++) {
      // Sweep the view 35 degrees to each side while walking straight on.
      const yaw = Math.sin(i * 0.03) * 35 * RAD
      s.cam.face(yaw, -10 * RAD)
      s.input.setMove(Math.sin(yaw) * 0.5, Math.cos(yaw) * 0.5)
      frame(s)
      const eye = s.cam.steady.position
      const chest = s.feet.clone().setY(s.feet.y + 1.1)
      if (i < 90) continue
      least = Math.min(least, eye.distanceTo(chest))
      expect(inView(s.cam.steady, chest, 0.95)).toBe(true)
    }
    expect(least).toBeGreaterThan(1.6)
  })

  it('lets tree trunks pass by instead of jumping in front of them', async () => {
    const s = await stage()
    const rng = new Rng('woods')
    for (let i = 0; i < 260; i++) {
      const p = new Vector3(rng.range(-40, 40), 3, rng.range(-40, 40))
      const trunk = { kind: 'capsule', halfHeight: 4, radius: rng.range(0.18, 0.45) } as const
      if (Math.hypot(p.x, p.z) > 2) s.physics.addStatic(trunk, p, null, { layer: Layer.static })
    }
    let close = 0
    let jumps = 0
    let was = 4
    let turn = 0
    const frames = 2400
    for (let i = 0; i < frames; i++) {
      if (i % 60 === 0) {
        turn = rng.chance(0.5) ? 0 : rng.range(-0.02, 0.02)
        s.input.setMove(rng.range(-0.4, 0.4), rng.range(0.5, 1))
      }
      const away = Math.hypot(s.feet.x, s.feet.z)
      // Turn back at the edge of the woods.
      if (away > 34) s.cam.face(Math.atan2(s.feet.x, s.feet.z))
      else s.input.addLook(turn, 0)
      frame(s)
      const distance = s.cam.steady.position.distanceTo(s.feet.clone().setY(s.feet.y + 1.1))
      if (distance < 1.3) close++
      if (distance < was - 1.5 && away < 34) jumps++
      was = distance
    }
    expect(close / frames).toBeLessThan(0.01)
    // In 40 seconds among 260 trees.
    expect(jumps).toBeLessThan(4)
  }, 120_000)

  it('looks down a hillside and keeps its distance while sliding down it', async () => {
    const s = await stage()
    const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -30 * RAD)
    s.physics.addStatic({ kind: 'box', half: [8, 0.5, 40] }, new Vector3(0, 19.5, 34.64), tilt, { layer: Layer.static })
    s.game.service('movement').place(s.player, 0, 37, 63, 0)
    s.cam.snap()
    s.input.setMove(0, 1)
    s.game.advance(1)
    s.input.press('slide')
    let least = 9
    for (let i = 0; i < 100; i++) {
      frame(s)
      least = Math.min(least, s.cam.steady.position.distanceTo(s.feet))
    }
    expect(s.m.mode).toBe('slide')
    expect(least).toBeGreaterThan(3.8)
    expect(s.cam.tilt).toBeLessThan(-8 * RAD)
    // Aiming follows what the player sees.
    const seen = new Vector3(0, 0, -1).applyQuaternion(s.cam.steady.quaternion)
    expect(s.cam.forward().distanceTo(seen)).toBeLessThan(1e-6)
  })

  describe('among the limbs of a giant', () => {
    const limb = (s: Stage, x: number, y: number, z: number, half: [number, number, number]) =>
      s.game.world.spawn(at(x, y, z), Body({ type: 'kinematic', shape: { kind: 'box', half }, layer: Layer.giant }))
    const back = (s: Stage) => s.cam.steady.position.distanceTo(s.feet.clone().setY(s.feet.y + 1.1))

    it('keeps its distance when one stands over the character', async () => {
      const s = await stage()
      s.game.advance(1)
      const before = back(s)
      // Legs behind and beside, a belly above, and nowhere for the camera to go.
      const all = [limb(s, 0, 2, 9, [6, 2, 1]), limb(s, 0, 4.4, 9, [6, 1, 6])]
      const boxes = all.map((e) => s.game.world.need(e, Transform))
      let least = 9
      for (let i = 0; i < 240; i++) {
        const z = Math.max(1.9, 9 - i * 0.1)
        for (const t of boxes) t.position.z = z
        frame(s)
        least = Math.min(least, back(s))
      }
      expect(least).toBeGreaterThan(before * 0.85)
      expect(inView(s.cam.steady, s.feet.clone().setY(1.1))).toBe(true)
    })

    it('looks past a single leg if it can', async () => {
      const s = await stage()
      limb(s, 0, 2, 2.6, [0.5, 2, 0.5])
      s.game.advance(3)
      const eye = s.cam.steady.position
      expect(back(s)).toBeGreaterThan(3)
      expect(s.physics.clear(s.feet.clone().setY(1.4), eye, { layers: Layer.giant })).toBe(true)
    })

    it('stays above the back of the one the character stands on', async () => {
      const s = await stage()
      limb(s, 0, 2, 0, [5, 2, 5])
      s.game.service('movement').place(s.player, 0, 4.1, 0, 0)
      s.game.advance(1)
      expect(s.feet.y).toBeCloseTo(4, 1)
      // Looking up swings the camera down.
      s.cam.face(0, 40 * RAD)
      s.game.advance(1)
      expect(s.cam.steady.position.y).toBeGreaterThan(4.05)
    })
  })

  it('watches a wall run from the open side', async () => {
    const s = await stage()
    s.box([2.4, 6, -60], [1, 12, 140])
    s.game.service('movement').place(s.player, 0.6, 3, 0, 0)
    s.cam.snap()
    s.m.velocity.set(4, 3, -9)
    s.input.setMove(0, 1)
    s.game.advance(0.9)
    expect(s.m.mode).toBe('wallrun')
    expect(s.cam.steady.position.distanceTo(s.feet)).toBeGreaterThan(4)
    expect(s.cam.steady.position.x).toBeLessThan(s.feet.x - 0.3)
  })

  it('moves smoothly through stairs, jumps, dashes, and landings', async () => {
    const s = await stage()
    for (let i = 0; i < 12; i++) s.box([0, (i + 1) * 0.1, -9 - i * 0.35], [6, (i + 1) * 0.2, 5])
    s.input.setMove(0, 1)
    const last = s.cam.steady.position.clone()
    const speed = new Vector3()
    const before = new Vector3()
    let worst = 0
    const watch = (n: number) => {
      for (let i = 0; i < n; i++) {
        frame(s)
        speed.copy(s.cam.steady.position).sub(last)
        if (i > 0) worst = Math.max(worst, speed.distanceTo(before))
        before.copy(speed)
        last.copy(s.cam.steady.position)
      }
    }
    watch(140)
    s.input.press('jump')
    watch(40)
    s.input.release('jump')
    s.input.press('dodge')
    watch(80)
    // How much the camera's motion changes from one frame to the next, in meters. The dash changes the player's by 0.25.
    expect(worst).toBeLessThan(0.11)
  })

  it('widens and backs away with speed, unless motion is turned down', async () => {
    const wide = async (motion: number) => {
      comfort.motion = motion
      const s = await stage({ start: [0, 80, 0] })
      const calm = s.cam.steady.fov
      s.m.velocity.set(0, 0, -30)
      s.m.intent.glide = true
      s.game.advance(0.8)
      return s.cam.view.fov - calm
    }
    expect(await wide(1)).toBeGreaterThan(4)
    expect(Math.abs(await wide(0))).toBeLessThan(0.5)
  })

  it('swings back behind the player on a gamepad, and leaves a mouse alone', async () => {
    const turned = async (device: 'gamepad' | 'keyboard') => {
      const s = await stage()
      s.input.device = device
      s.input.setMove(1, 0.2)
      for (let i = 0; i < 180; i++) {
        s.input.device = device
        frame(s)
      }
      return Math.abs(s.cam.yaw)
    }
    expect(await turned('gamepad')).toBeGreaterThan(0.5)
    expect(await turned('keyboard')).toBe(0)
  })

  it('comes in over the shoulder to aim', async () => {
    const s = await stage()
    s.game.advance(1)
    const far = s.cam.steady.position.distanceTo(s.feet)
    const { fov } = s.cam.steady
    s.cam.aiming = true
    s.game.advance(0.6)
    expect(s.cam.steady.position.distanceTo(s.feet)).toBeLessThan(far - 1)
    expect(s.cam.steady.fov).toBeLessThan(fov * 0.9)
  })

  it('fades the character when backed into a corner', async () => {
    const s = await stage()
    s.box([0, 3, 1], [8, 6, 1])
    s.game.advance(1)
    expect(s.cam.follow.visibility).toBeLessThan(0.6)
  })
})

describe('lock-on framing', () => {
  it.each([1.8, 6, 25])('composes the player with something %s m tall', async (height) => {
    const s = await stage()
    const boss = s.game.world.spawn(at(3, 0, -10 - height * 0.4), LockTarget({ height: height / 2, half: height / 2 }))
    s.cam.lockOn(boss)
    s.game.advance(3)
    const { steady } = s.cam
    const base = s.game.world.need(boss, Transform).position
    expect(inView(steady, s.feet, 1.02)).toBe(true)
    expect(inView(steady, s.feet.clone().setY(1.75))).toBe(true)
    // The weak point of anything, and the whole body of whatever can fit.
    expect(inView(steady, base.clone().setY(height * 0.7))).toBe(true)
    if (height < 10) expect(inView(steady, base.clone().setY(height))).toBe(true)
  })

  it('stays composed while the player circles', async () => {
    const s = await stage()
    const foe = s.game.world.spawn(at(0, 0, -5), LockTarget())
    s.cam.lockOn(foe)
    s.game.advance(1)
    s.input.setMove(1, 0)
    for (let i = 0; i < 300; i++) {
      frame(s)
      expect(inView(s.cam.steady, new Vector3(0, 1.2, -5))).toBe(true)
      expect(inView(s.cam.steady, s.feet.clone().setY(1.2))).toBe(true)
    }
  })
})

describe('shake', () => {
  it('answers the event, fades with distance, and always settles', async () => {
    const shaken = async (away: number) => {
      const s = await stage()
      s.game.events.emit('camera:shake', { strength: 0.9, seconds: 0.5, at: s.cam.steady.position.clone().add(new Vector3(away, 0, 0)) })
      let most = 0
      for (let i = 0; i < 20; i++) {
        frame(s)
        most = Math.max(most, s.cam.view.quaternion.angleTo(s.cam.steady.quaternion))
      }
      frame(s, 90)
      expect(s.cam.view.quaternion.angleTo(s.cam.steady.quaternion)).toBeLessThan(1e-3)
      return most
    }
    const near = await shaken(1)
    expect(near).toBeGreaterThan(0.5 * RAD)
    expect(near).toBeLessThan(8 * RAD)
    expect(await shaken(60)).toBeLessThan(near / 5)
  })

  it('stays bounded under a storm of hits, and can be turned off', async () => {
    for (const amount of [1, 0]) {
      comfort.shake = amount
      const s = await stage()
      let most = 0
      for (let i = 0; i < 120; i++) {
        s.cam.shake(1, 0.6)
        s.cam.kick({ pitch: 1 })
        frame(s)
        most = Math.max(most, s.cam.view.quaternion.angleTo(s.cam.steady.quaternion))
      }
      if (amount) expect(most).toBeLessThan(30 * RAD)
      else expect(most).toBeLessThan(1e-6)
    }
  })
})

describe('rigs', () => {
  /** The largest jump of the view between two frames. */
  function steps(s: Stage, n: number) {
    const last = s.cam.steady.position.clone()
    const turn = s.cam.steady.quaternion.clone()
    let move = 0
    let angle = 0
    for (let i = 0; i < n; i++) {
      frame(s)
      move = Math.max(move, last.distanceTo(s.cam.steady.position))
      angle = Math.max(angle, turn.angleTo(s.cam.steady.quaternion))
      last.copy(s.cam.steady.position)
      turn.copy(s.cam.steady.quaternion)
    }
    return { move, angle }
  }

  it('blends to any rig and back without a jump', async () => {
    const s = await stage()
    s.game.advance(0.5)
    const rail = new RailRig([new Vector3(-10, 4, -10), new Vector3(0, 5, 6), new Vector3(10, 4, -10)])
    for (const rig of [
      new FirstPersonRig(),
      new OrbitRig({ center: new Vector3(0, 1, 0), distance: 6 }),
      new PhotoRig(),
      new FixedRig(new Vector3(6, 4, 6)),
      rail,
    ]) {
      const release = s.cam.push(rig, { seconds: 1 })
      const going = steps(s, 80)
      expect(s.cam.rig).toBe(rig)
      expect(s.cam.blending).toBe(false)
      release()
      const back = steps(s, 80)
      expect(s.cam.rig).toBe(s.cam.follow)
      for (const { move, angle } of [going, back]) {
        expect(move).toBeLessThan(0.55)
        expect(angle).toBeLessThan(0.14)
      }
    }
  })

  it('can change its mind in the middle of a blend', async () => {
    const s = await stage()
    const a = s.cam.push(new FixedRig(new Vector3(8, 5, 0)), { seconds: 0.6 })
    steps(s, 15)
    const b = s.cam.push(new FixedRig(new Vector3(-8, 5, 0)), { seconds: 0.6 })
    const first = steps(s, 10)
    a()
    b()
    const second = steps(s, 90)
    expect(Math.max(first.move, second.move)).toBeLessThan(1)
    expect(s.cam.rig).toBe(s.cam.follow)
  })

  it('sees through the eyes in first person, and keeps walking relative to the view', async () => {
    const s = await stage()
    s.cam.use(new FirstPersonRig(), { seconds: 0 })
    s.input.addLook(-1, 0)
    s.input.setMove(0, 1)
    s.game.advance(1)
    const eye = s.cam.steady.position
    expect(Math.hypot(eye.x - s.feet.x, eye.z - s.feet.z)).toBeLessThan(0.3)
    expect(eye.y - s.feet.y).toBeGreaterThan(1.4)
    expect(s.m.velocity.clone().normalize().dot(s.cam.forward().setY(0).normalize())).toBeGreaterThan(0.99)
  })

  it('flies a photo camera within its leash and stops at walls', async () => {
    const s = await stage()
    s.box([0, 5, -12], [60, 10, 1])
    const release = s.cam.push(new PhotoRig({ range: 40 }), { seconds: 0 })
    s.input.setMove(0, 1)
    s.game.advance(8)
    expect(s.cam.steady.position.z).toBeGreaterThan(-11.4)
    release()
  })

  it('plays shots in order and hands the view back', async () => {
    const s = await stage()
    const order: string[] = []
    const play = playShots(s.cam, [
      { from: new Vector3(5, 2, 5), look: s.player, seconds: 0.5, begin: () => order.push('one') },
      {
        from: new Vector3(-5, 2, 5),
        to: new Vector3(-5, 4, 5),
        look: s.player,
        seconds: 0.5,
        dutch: 8,
        handheld: 1,
        blend: 0.2,
        begin: () => order.push('two'),
      },
    ])
    let done = false
    play.done.then(() => {
      done = true
    })
    s.game.advance(0.25)
    expect(s.cam.steady.position.distanceTo(new Vector3(5, 2, 5))).toBeLessThan(0.3)
    s.game.advance(0.6)
    expect(order).toEqual(['one', 'two'])
    s.game.advance(1.6)
    await Promise.resolve()
    expect(done).toBe(true)
    expect(s.cam.rig).toBe(s.cam.follow)
  })

  it('introduces a boss with its head in view the whole time, and ends facing it', async () => {
    for (const half of [1, 4, 12]) {
      const s = await stage()
      const boss = s.game.world.spawn(at(4, 0, -12 - half * 2, 180), LockTarget({ height: half, half }))
      const play = bossIntro(s.cam, boss, { seconds: 4 })
      const head = s.game.world
        .need(boss, Transform)
        .position.clone()
        .setY(half * 1.7)
      let seen = 0
      let frames = 0
      for (let i = 0; i < 235; i++) {
        frame(s)
        frames++
        if (inView(s.cam.steady, head)) seen++
      }
      expect(seen / frames).toBeGreaterThan(0.75)
      s.game.advance(1.5)
      play.stop()
      s.game.advance(1.2)
      expect(s.cam.rig).toBe(s.cam.follow)
      expect(s.cam.forward().setY(0).normalize().dot(head.clone().sub(s.feet).setY(0).normalize())).toBeGreaterThan(0.99)
    }
  })

  it('ends an introduction with all of the boss and the player between the film bars', async () => {
    for (const [half, top, away] of [
      [2.3, 6.2, 15],
      [2.3, 4.6, 24],
      [6, 14, 22],
    ]) {
      const s = await stage()
      const boss = s.game.world.spawn(at(0, 0, -away), LockTarget({ height: half, half }))
      bossIntro(s.cam, boss, { seconds: 5, top, bars: 0.115 })
      for (let i = 0; i < 60 * 4; i++) frame(s)
      const height = (p: Vector3) => screen(s.cam.steady, p)?.y ?? Number.NaN
      expect(height(new Vector3(0, top, -away)), `top of ${top} m`).toBeLessThan(1 - 0.23)
      expect(height(new Vector3(0, top, -away)), `top of ${top} m`).toBeGreaterThan(0.35)
      expect(height(s.feet), 'feet').toBeGreaterThan(-1 + 0.23)
    }
  })

  it("ends an introduction without the player in front of the boss's face, whichever way it turns", async () => {
    for (const turned of [-90, -30, 0, 30, 90, 180]) {
      const s = await stage()
      const away = 15
      const boss = s.game.world.spawn(at(0, 0, -away), LockTarget({ height: 2.3, half: 2.3 }))
      const face = new Vector3(0, 3.75, -away - 3.75)
      let side: string | undefined
      const reveal = (player?: string) => {
        side = player
      }
      bossIntro(s.cam, boss, { seconds: 5, top: 6.2, bars: 0.115, reach: 5, head: () => face, reveal })
      for (let i = 0; i < 60 * 3; i++) frame(s)
      // It turns while the first shots play.
      face.set(Math.sin(turned * RAD) * 3.75, 3.75, -away + Math.cos(turned * RAD) * 3.75)
      for (let i = 0; i < 60 * 1.5; i++) frame(s)
      const it = screen(s.cam.steady, face)
      const me = screen(s.cam.steady, s.feet.clone().setY(1.5))
      expect(it && me && Math.abs(it.x - me.x), `turned ${turned}`).toBeGreaterThan(0.16)
      // The name took the other half of the picture when it appeared.
      expect(me && me.x * (side === 'right' ? 1 : -1), `turned ${turned}`).toBeGreaterThan(0.15)
      expect(inView(s.cam.steady, face, 0.9), `turned ${turned}`).toBe(true)
      expect(inView(s.cam.steady, s.feet.clone().setY(1.5), 0.9), `turned ${turned}`).toBe(true)
    }
  })

  it('keeps up with a boss that walks during its introduction', async () => {
    const s = await stage()
    const boss = s.game.world.spawn(at(0, 0, -14), LockTarget({ height: 5, half: 5 }))
    s.game.advance(0.2)
    bossIntro(s.cam, boss, { seconds: 4 })
    const { position } = s.game.world.need(boss, Transform)
    let seen = 0
    for (let i = 0; i < 235; i++) {
      position.x += 0.05
      frame(s)
      if (inView(s.cam.steady, position.clone().setY(8.5))) seen++
    }
    expect(seen / 235).toBeGreaterThan(0.75)
  })

  it('changes in zones and changes back', async () => {
    const s = await stage()
    s.game.advance(1)
    const usual = s.cam.steady.position.distanceTo(s.feet)
    const { world } = s.game
    const zone = world.spawn(at(0, 0, 0), CameraZone({ distance: 2, seconds: 0.5 }))
    s.game.advance(3)
    expect(s.cam.steady.position.distanceTo(s.feet)).toBeGreaterThan(usual * 1.5)
    world.destroy(zone)
    const from = new Vector3(4, 3.5, 4)
    const room = world.spawn(at(0, 0, 0), CameraZone({ from, seconds: 0.3 }))
    s.game.advance(1)
    expect(s.cam.steady.position.distanceTo(from)).toBeLessThan(0.05)
    world.destroy(room)
    s.game.advance(3)
    expect(s.cam.steady.position.distanceTo(s.feet)).toBeCloseTo(usual, 0)
  })
})

describe('with a renderer', () => {
  const drawn = async () => {
    const s = await stage()
    const render = {
      view: { position: new Vector3(), quaternion: new Quaternion(), fov: 0 },
      focus: new Vector3(),
      window: { at: new Vector3(), size: 0, floor: 0, near: 0 },
    }
    ;(s.game as unknown as { provide(n: string, v: unknown): void }).provide('render', render)
    return { s, render }
  }

  it('keeps the view of the player clear, except in films', async () => {
    const { s, render } = await drawn()
    const { window } = render
    s.game.advance(0.5)
    expect(window.size).toBeGreaterThan(1.2)
    expect(window.near).toBeGreaterThan(0.5)
    expect(window.at.distanceTo(s.feet)).toBeLessThan(1.2)
    // The grass around their feet stays.
    expect(window.floor).toBeGreaterThan(s.feet.y + 0.2)
    const { stop } = playShots(s.cam, [{ from: new Vector3(4, 2, 4), look: s.player, seconds: 5 }])
    frame(s, 2)
    expect(window).toMatchObject({ size: 0, near: 0 })
    stop()
    s.game.advance(2)
    expect(window.size).toBeGreaterThan(1.2)
  })

  it('writes the view and the focus', async () => {
    const { s, render } = await drawn()
    s.input.setMove(0, 1)
    s.game.advance(1)
    expect(render.view.position.distanceTo(s.cam.view.position)).toBe(0)
    expect(render.view.fov).toBe(s.cam.view.fov)
    expect(render.focus.distanceTo(s.game.world.need(s.player, Transform).viewPosition)).toBe(0)
  })

  it('jumps along with a teleport instead of sweeping across the world', async () => {
    const s = await stage()
    s.game.advance(0.5)
    s.game.world.need(s.player, Transform).position.set(120, 0.05, -90)
    s.game.world.need(s.player, Motor).velocity.set(0, 0, 0)
    frame(s, 3)
    expect(s.cam.steady.position.distanceTo(new Vector3(120, 1, -90))).toBeLessThan(7)
  })
})
