import { at } from '@gf/core'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { GrapplePoint, type MoveMode, MovementLab, movementProfile, plunge, requestMove, Updraft, WaterVolume } from '../src/index.ts'

const hero = movementProfile('hero')

async function ready(profile = 'hero', x = 0, z = 0) {
  const lab = await MovementLab.create()
  lab.floor()
  lab.spawn(x, 0.03, z, { profile })
  lab.run(0.3)
  return lab
}
async function sprinting(profile = 'hero') {
  const lab = await ready(profile)
  lab.m.intent.sprint = true
  lab.push(0)
  lab.run(profile === 'heavy' ? 1.2 : 0.6)
  return lab
}
/** In the air above an endless drop, moving toward -Z. */
async function falling(speed: number, profile = 'hero') {
  const lab = await MovementLab.create()
  lab.spawn(0, 200, 0, { profile })
  lab.m.velocity.set(0, 0, -speed)
  lab.step()
  return lab
}
const jump = (lab: MovementLab, hold = true) => {
  requestMove(lab.m, 'jump')
  lab.m.intent.jumpHeld = hold
}
/** The highest the feet get before landing. */
function apex(lab: MovementLab) {
  let top = lab.feet.y
  lab.step()
  lab.until(() => {
    top = Math.max(top, lab.feet.y)
    return lab.m.grounded
  })
  return top
}
const mode = (lab: MovementLab, want: MoveMode, limit = 3) => lab.until(() => lab.m.mode === want, limit)

describe('jumping', () => {
  it.each(['hero', 'human', 'heavy', 'beast'])('%s reaches the height its profile names, held and tapped', async (profile) => {
    const { jump: j } = movementProfile(profile)
    const lab = await ready(profile)
    jump(lab)
    expect(apex(lab)).toBeCloseTo(j.height, 1)
    lab.run(0.3)
    jump(lab, false)
    expect(Math.abs(apex(lab) - j.tap)).toBeLessThan(0.06)
  })

  it('keeps all of its running speed through a jump and the landing', async () => {
    const lab = await sprinting()
    const before = lab.speed
    jump(lab)
    lab.step()
    let slowest = 99
    lab.until(() => {
      slowest = Math.min(slowest, lab.speed)
      return lab.m.grounded
    })
    lab.run(0.1)
    expect(slowest).toBeGreaterThan(before - 0.05)
    expect(lab.speed).toBeGreaterThan(before - 0.05)
  })

  it('still counts a jump pressed just after an edge, and no later', async () => {
    for (const [late, kind] of [
      [0.08, 'jump'],
      [0.2, 'airjump'],
    ] as const) {
      const lab = await MovementLab.create()
      lab.box([0, 9, 0], [6, 2, 6])
      lab.spawn(0, 10.03, 0)
      lab.m.intent.sprint = true
      lab.push(0)
      lab.until(() => lab.m.mode === 'air' && lab.feet.z < -3)
      lab.run(late - lab.s.airTime)
      jump(lab)
      lab.step()
      expect(lab.events.at(-1)?.kind).toBe(kind)
    }
  })

  it('remembers a jump pressed just before landing, and forgets an old one', async () => {
    for (const [early, times] of [
      [0.1, 1],
      [0.3, 0],
    ] as const) {
      const lab = await ready('human')
      lab.spawn(0, 2, 0, { profile: 'human' })
      const fall = lab.until(() => lab.m.grounded) as number
      lab.spawn(0, 2, 0, { profile: 'human' })
      lab.run(fall - early)
      jump(lab)
      lab.run(0.5)
      expect(lab.count('jump')).toBe(times)
    }
  })

  it('jumps again in the air once, turning momentum toward the stick without losing it', async () => {
    const lab = await sprinting()
    jump(lab)
    lab.run(0.3)
    const before = lab.speed
    lab.push(-90)
    jump(lab)
    lab.step()
    expect(lab.count('airjump')).toBe(1)
    expect(lab.m.velocity.x).toBeGreaterThan(5)
    expect(lab.speed).toBeGreaterThan(before - 0.1)
    lab.run(0.2)
    jump(lab)
    lab.run(0.1)
    expect(lab.count('airjump')).toBe(1)
    lab.until(() => lab.m.grounded)
    expect(lab.s.airJumps).toBe(1)
  })
})

describe('air control', () => {
  it('turns momentum without costing or adding speed', async () => {
    const lab = await falling(12)
    lab.push(-90)
    // Not a flick: the stick has been held this way since before.
    lab.run(1)
    expect(Math.atan2(lab.m.velocity.x, -lab.m.velocity.z)).toBeGreaterThan(1.2)
    expect(lab.speed).toBeGreaterThan(11.7)
    expect(lab.speed).toBeLessThan(13)
  })

  it('snaps the path around when the stick is flicked, once per airtime', async () => {
    const lab = await falling(12)
    const turned = () => Math.atan2(lab.m.velocity.x, -lab.m.velocity.z) / (Math.PI / 180)
    lab.push(0)
    lab.run(0.1)
    lab.push(-100)
    lab.run(0.15)
    const quick = turned()
    expect(quick).toBeGreaterThan(45)
    expect(lab.speed).toBeGreaterThan(11.5)
    lab.run(0.6)
    expect(lab.s.redirect).toBeLessThan(hero.air.redirect - 40)
  })

  it('rewards strafing while turning with speed, up to a limit', async () => {
    const strafe = async (start: number, seconds: number) => {
      const lab = await falling(start)
      // Hold a strafe key and sweep the view with it: the wish stays just past square to the path.
      lab.run(seconds, () => {
        const v = lab.m.velocity
        lab.push((Math.atan2(-v.x, -v.z) * 180) / Math.PI + 88)
      })
      return lab.speed
    }
    const gained = await strafe(9, 1.2)
    expect(gained).toBeGreaterThan(10)
    expect(await strafe(18, 3)).toBeLessThan(hero.air.hardCap + 0.2)
    // Holding forward earns nothing.
    const lab = await falling(9)
    lab.push(0)
    lab.run(1.2)
    expect(lab.speed).toBeCloseTo(9, 1)
  })

  it('never gives strafe speed to people who are not trained for it', async () => {
    const lab = await falling(6, 'human')
    lab.run(1.5, () => {
      const v = lab.m.velocity
      lab.push((Math.atan2(-v.x, -v.z) * 180) / Math.PI + 88)
    })
    expect(lab.speed).toBeLessThan(6.05)
  })
})

describe('sliding', () => {
  it('bursts on entry, travels, and ends as a crouch', async () => {
    const lab = await sprinting()
    const from = lab.feet.z
    lab.m.intent.slide = true
    lab.step()
    expect(lab.m.mode).toBe('slide')
    expect(lab.speed).toBeGreaterThan(8.2 + hero.slide.boost - 0.2)
    expect(lab.m.bodyHeight).toBeLessThan(1.7)
    const seconds = lab.until(() => lab.m.mode !== 'slide') as number
    expect(seconds).toBeGreaterThan(1.2)
    expect(seconds).toBeLessThan(2.2)
    expect(from - lab.feet.z).toBeGreaterThan(9)
    // What is left of the slide fades into crouched walking.
    lab.run(2)
    expect(lab.m.mode).toBe('ground')
    expect(lab.speed).toBeGreaterThanOrEqual(hero.run.crouch)
    expect(lab.speed).toBeLessThan(hero.run.crouch + 0.2)
  })

  it('does not hand out a second burst right away', async () => {
    const lab = await sprinting()
    lab.m.intent.slide = true
    lab.run(0.2)
    lab.m.intent.slide = false
    lab.run(0.2)
    const before = lab.speed
    lab.m.intent.slide = true
    lab.step()
    expect(lab.m.mode).toBe('slide')
    expect(lab.speed).toBeLessThanOrEqual(before + 0.01)
  })

  it('crouches instead when too slow', async () => {
    const lab = await ready()
    lab.push(0, 0.4)
    lab.run(0.3)
    lab.m.intent.slide = true
    lab.run(0.4)
    expect(lab.m.mode).toBe('ground')
    expect(lab.m.bodyHeight).toBeCloseTo(hero.body.crouch, 1)
    lab.m.intent.slide = false
    lab.run(0.4)
    expect(lab.m.bodyHeight).toBeCloseTo(hero.body.height, 2)
  })

  it('accelerates downhill until drag balances the slope', async () => {
    const lab = await MovementLab.create()
    lab.box([0, 0, 0], [30, 1, 390], [-25, 0, 0])
    lab.spawn(0, 71, 150)
    lab.m.intent.slide = true
    lab.until(() => lab.m.grounded)
    lab.run(1)
    const early = lab.m.velocity.length()
    lab.run(5)
    const late = lab.m.velocity.length()
    expect(early).toBeGreaterThan(3)
    expect(late).toBeGreaterThan(early + 6)
    expect(late).toBeLessThan(30)
  })

  it('turns falling speed into forward speed when landing in a slide', async () => {
    const land = async (height: number, slide: boolean) => {
      const lab = await ready()
      lab.spawn(0, height, 0)
      lab.m.velocity.set(0, 0, -8)
      lab.m.intent.sprint = true
      lab.push(0)
      lab.m.intent.slide = slide
      lab.until(() => lab.m.grounded)
      lab.step()
      return lab.speed
    }
    expect(await land(12, false)).toBeLessThan(8.3)
    expect(await land(3, true)).toBeGreaterThan(10.5)
    expect(await land(30, true)).toBeGreaterThan(await land(3, true))
  })

  it('stays under a low roof until there is room to stand', async () => {
    const lab = await sprinting()
    lab.box([0, 2.1, -14], [8, 2, 6])
    lab.m.intent.slide = true
    lab.until(() => lab.feet.z < -12)
    lab.m.intent.slide = false
    jump(lab)
    lab.run(0.05)
    expect(lab.feet.y).toBeLessThan(0.05)
    expect(lab.m.bodyHeight).toBeLessThan(1.1)
    lab.until(() => lab.feet.z < -17.6, 6)
    lab.run(0.4)
    expect(lab.m.bodyHeight).toBeCloseTo(1.75, 2)
  })
})

describe('dashing', () => {
  it('covers its distance in its time, in any direction, and leaves speed behind', async () => {
    for (const degrees of [0, 90, 180, -45]) {
      const lab = await ready()
      const from = lab.feet.clone()
      lab.push(degrees)
      requestMove(lab.m, 'dodge')
      lab.step()
      expect(lab.m.mode).toBe('dash')
      const seconds = lab.until(() => lab.m.mode !== 'dash') as number
      expect(seconds).toBeLessThan(0.2)
      expect(from.distanceTo(lab.feet)).toBeGreaterThan(3.3)
      expect(from.distanceTo(lab.feet)).toBeLessThan(4.3)
      expect(lab.speed).toBeGreaterThan(8.5)
    }
  })

  it('is safe at the start and not afterward', async () => {
    const lab = await ready()
    lab.push(0)
    requestMove(lab.m, 'dodge')
    lab.step()
    expect(lab.m.invulnerable).toBeGreaterThan(0.2)
    lab.run(0.26)
    expect(lab.m.invulnerable).toBe(0)
  })

  it('spends charges, waits for them, and allows one per airtime', async () => {
    const lab = await falling(5)
    const dodge = () => {
      requestMove(lab.m, 'dodge')
      lab.run(0.3)
    }
    dodge()
    dodge()
    expect(lab.count('dash')).toBe(1)
    const ground = await ready()
    for (let i = 0; i < 4; i++) {
      requestMove(ground.m, 'dodge')
      ground.run(0.22)
    }
    expect(ground.count('dodge')).toBe(2)
    ground.run(hero.dash.recharge * 2)
    expect(ground.s.dashes).toBe(2)
  })

  it('can be cut short by a jump, keeping the speed', async () => {
    const lab = await sprinting()
    requestMove(lab.m, 'dodge')
    lab.run(0.08)
    jump(lab)
    lab.step()
    expect(lab.m.mode).toBe('air')
    expect(lab.m.velocity.y).toBeGreaterThan(6)
    expect(lab.speed).toBeGreaterThan(hero.dash.exit - 0.2)
  })

  it('flows into a slide when slide is held', async () => {
    const lab = await sprinting()
    requestMove(lab.m, 'dodge')
    lab.step()
    lab.m.intent.slide = true
    lab.until(() => lab.m.mode !== 'dash')
    expect(lab.m.mode).toBe('slide')
    expect(lab.speed).toBeGreaterThan(9)
  })

  it('steps back when squared up to a target and no direction is held', async () => {
    const lab = await ready()
    lab.m.intent.face = 0
    requestMove(lab.m, 'dodge')
    lab.run(0.25)
    expect(lab.feet.z).toBeGreaterThan(2.5)
  })

  it('tumbles on the ground only, for ordinary people', async () => {
    const lab = await ready('human')
    lab.push(0)
    requestMove(lab.m, 'dodge')
    lab.step()
    expect(lab.s.rolling).toBe(true)
    lab.run(1.5)
    lab.spawn(0, 8, 0, { profile: 'human' })
    requestMove(lab.m, 'dodge')
    lab.run(0.2)
    expect(lab.count('dodge') + lab.count('dash')).toBe(0)
  })
})

describe('walls', () => {
  /** A tall wall ahead at z -8. */
  async function wall(height: number, turn = 0) {
    const lab = await sprinting()
    lab.box([0, height / 2, lab.feet.z - 6], [60, height, 1], [0, turn, 0])
    return lab
  }

  it('runs straight up a wall when jumped at head-on, then lets go', async () => {
    const lab = await wall(20)
    lab.run(0.25)
    jump(lab)
    expect(mode(lab, 'climb')).not.toBeNull()
    const from = lab.feet.y
    let top = 0
    const seconds = lab.until(() => {
      top = Math.max(top, lab.feet.y)
      return lab.m.mode !== 'climb'
    }) as number
    expect(seconds).toBeCloseTo(hero.climb.seconds, 1)
    expect(top - from).toBeGreaterThan(3)
    expect(top - from).toBeLessThan(6)
    // The same wall doesn't work twice without touching something else.
    lab.run(0.3)
    expect(lab.m.mode).toBe('air')
  })

  it('bounces off a wall with all of the speed it arrived with', async () => {
    const lab = await wall(20)
    lab.run(0.2)
    jump(lab)
    lab.until(() => lab.s.wallTime < 0.05)
    const arriving = Math.hypot(lab.s.wallVelocity.x, lab.s.wallVelocity.z)
    lab.push(180)
    jump(lab)
    lab.step()
    expect(lab.count('walljump')).toBe(1)
    expect(lab.m.velocity.z).toBeGreaterThan(arriving - 0.3)
    expect(lab.m.velocity.y).toBeGreaterThan(6.5)
  })

  it('climbs between two walls by bouncing', async () => {
    const lab = await ready()
    lab.box([-2, 20, 0], [1, 40, 30])
    lab.box([2, 20, 0], [1, 40, 30])
    lab.push(-90)
    jump(lab)
    let side = -90
    for (let i = 0; i < 6; i++) {
      lab.until(() => lab.s.wallTime < 0.02 && lab.s.wallNormal.dot(lab.s.lastWall) < 0.5, 2)
      side = -side
      lab.push(side)
      jump(lab)
      lab.step()
    }
    expect(lab.count('walljump')).toBeGreaterThanOrEqual(5)
    expect(lab.feet.y).toBeGreaterThan(6)
  })

  it('runs along a wall met at an angle, keeps its speed, and jumps off it', async () => {
    const lab = await ready()
    lab.box([3, 6, -30], [1, 12, 80])
    lab.m.intent.sprint = true
    lab.push(-25)
    lab.run(0.5)
    jump(lab)
    expect(mode(lab, 'wallrun')).not.toBeNull()
    lab.push(0)
    lab.run(0.7)
    expect(lab.m.mode).toBe('wallrun')
    expect(lab.speed).toBeGreaterThan(8.2)
    jump(lab)
    lab.step()
    expect(lab.m.mode).toBe('air')
    expect(lab.m.velocity.x).toBeLessThan(-2.5)
    expect(lab.speed).toBeGreaterThan(8.2)
  })

  it('keeps most of the speed it reached the wall with', async () => {
    const lab = await ready()
    lab.box([2.4, 5, -40], [1, 14, 120])
    lab.movement.place(lab.entity, 0, 4, 0)
    lab.m.velocity.set(4.5, 5, -14)
    lab.m.grounded = false
    lab.m.mode = 'air'
    lab.push(-10)
    lab.m.intent.jumpHeld = true
    expect(mode(lab, 'wallrun')).not.toBeNull()
    expect(lab.speed).toBeGreaterThan(13.5)
    lab.run(1)
    expect(lab.m.mode).toBe('wallrun')
    expect(lab.speed).toBeGreaterThan(12)
  })

  it('knows which side the wall is on', async () => {
    for (const side of [-1, 1]) {
      const lab = await ready()
      lab.box([side * 2.4, 5, -40], [1, 14, 120])
      lab.movement.place(lab.entity, 0, 4, 0)
      lab.m.velocity.set(side * 4.5, 4, -9)
      lab.m.grounded = false
      lab.m.mode = 'air'
      lab.push(-10 * side)
      expect(mode(lab, 'wallrun')).not.toBeNull()
      expect(lab.s.wallSide).toBe(side)
    }
  })

  it('ends a wall run when its time is up', async () => {
    const lab = await ready()
    lab.box([3, 20, -60], [1, 40, 140])
    lab.m.intent.sprint = true
    lab.push(-25)
    lab.run(0.5)
    jump(lab)
    mode(lab, 'wallrun')
    lab.push(-10)
    const seconds = lab.until(() => lab.m.mode !== 'wallrun') as number
    expect(seconds).toBeGreaterThan(1.2)
    expect(seconds).toBeLessThan(1.8)
  })

  it('climbs ladders for as long as they last, up and down', async () => {
    const lab = await ready('human')
    lab.box([0, 10, -2], [2, 20, 0.2], [0, 0, 0], 'ladder')
    lab.push(0)
    expect(mode(lab, 'climb', 2)).not.toBeNull()
    lab.run(5)
    expect(lab.m.mode).toBe('climb')
    expect(lab.feet.y).toBeGreaterThan(8)
    const high = lab.feet.y
    lab.look(0, -50)
    lab.run(2)
    expect(lab.feet.y).toBeLessThan(high - 3)
    lab.look(0)
    lab.release()
    lab.run(1)
    expect(lab.m.mode).toBe('climb')
    lab.push(180)
    lab.run(0.1)
    expect(lab.m.mode).toBe('air')
  })
})

describe('ledges', () => {
  it('vaults low walls at a run without slowing', async () => {
    for (const height of [0.44, 0.5, 0.6, 0.8, 1.0, 1.2]) {
      const lab = await sprinting()
      lab.box([0, height / 2, lab.feet.z - 5], [10, height, 0.6])
      let slowest = 99
      const end = lab.feet.z - 9
      expect(
        lab.until(() => {
          slowest = Math.min(slowest, lab.speed)
          return lab.feet.z < end
        }, 2),
      ).not.toBeNull()
      expect(slowest).toBeGreaterThan(7.8)
    }
  })

  it('pulls itself onto ledges up to its reach and no higher', async () => {
    const { reach } = hero.mantle
    for (const [height, up] of [
      [reach - 0.05, true],
      [reach + 0.35, false],
    ] as const) {
      const lab = await ready('human')
      lab.box([0, height / 2, -4], [10, height, 6])
      // A standing hop straight at it, with no wall running to help.
      lab.push(0)
      lab.run(0.6)
      const grabbed = lab.until(() => lab.feet.y > height - 0.05, 1.5)
      expect(grabbed !== null).toBe(up && height <= movementProfile('human').mantle.reach)
    }
  })

  it('fits under a beam when the slide starts just before it', async () => {
    const lab = await sprinting()
    const face = lab.feet.z - 6
    lab.box([0, 2.15, face - 0.5], [8, 2, 1])
    lab.until(() => lab.feet.z < face + lab.m.radius + 0.3)
    lab.m.intent.slide = true
    lab.run(0.5)
    expect(lab.feet.z).toBeLessThan(face - 2)
    expect(lab.speed).toBeGreaterThan(8)
  })

  it('catches the edge of a floor above its head while jump is held', async () => {
    for (const [height, away, twice] of [
      [3.9, 4.5, false],
      [5.4, 7, true],
    ] as const) {
      const lab = await ready()
      // A thin slab in midair: nothing below it to run up.
      lab.box([0, height - 0.15, -1 - away - 2.5], [5, 0.3, 5])
      lab.m.intent.sprint = true
      lab.push(0)
      lab.until(() => lab.feet.z < -1)
      jump(lab)
      const up = lab.until(() => {
        if (twice && lab.m.velocity.y < 0.4 && lab.s.airJumps > 0) requestMove(lab.m, 'jump')
        return lab.m.grounded && lab.feet.y > height - 0.05
      }, 3)
      expect(up).not.toBeNull()
    }
    // Running along under an awning is not a wish to be on top of it.
    const lab = await sprinting()
    lab.box([0, 2.3, lab.feet.z - 5], [5, 0.2, 3])
    lab.run(1)
    expect(lab.count('mantle')).toBe(0)
  })

  it('comes off a mantle at the speed it went in with', async () => {
    const lab = await sprinting()
    lab.box([0, 1, lab.feet.z - 8], [10, 2, 8])
    lab.run(0.25)
    jump(lab)
    expect(mode(lab, 'mantle')).not.toBeNull()
    expect(lab.until(() => lab.m.mode !== 'mantle', 1)).not.toBeNull()
    expect(lab.speed).toBeGreaterThan(8)
    lab.run(0.2)
    expect(lab.feet.y).toBeCloseTo(2, 1)
  })

  it('will not climb into a space too small to fit', async () => {
    const lab = await sprinting()
    const z = lab.feet.z - 8
    lab.box([0, 1, z], [10, 2, 8])
    lab.box([0, 12.6, z], [10, 20, 8])
    lab.run(0.25)
    jump(lab)
    lab.run(1.5)
    expect(lab.feet.z).toBeGreaterThan(z + 4)
  })
})

describe('gliding', () => {
  async function gliding() {
    const lab = await MovementLab.create()
    lab.spawn(0, 900, 0)
    lab.m.velocity.set(0, -2, -14)
    lab.m.intent.glide = true
    lab.look(0)
    expect(mode(lab, 'glide')).not.toBeNull()
    return lab
  }

  it('trades height for distance when level', async () => {
    const lab = await gliding()
    lab.run(5)
    const from = lab.feet.clone()
    lab.run(5)
    const ratio = (from.z - lab.feet.z) / (from.y - lab.feet.y)
    expect(ratio).toBeGreaterThan(6)
    expect(ratio).toBeLessThan(11)
  })

  it('gains speed in a dive and buys height back with it, but never all of it', async () => {
    const lab = await gliding()
    lab.run(2)
    const top = lab.feet.y
    lab.look(0, -50)
    lab.until(() => lab.feet.y < top - 60)
    const bottom = lab.m.velocity.length()
    expect(bottom).toBeGreaterThan(28)
    lab.look(0, 40)
    let best = lab.feet.y
    let low = lab.feet.y
    lab.run(5, () => {
      low = Math.min(low, lab.feet.y)
      best = Math.max(best, lab.feet.y)
    })
    expect(best - low).toBeGreaterThan(20)
    expect(best).toBeLessThan(top)
  })

  it('cannot climb forever by looking up', async () => {
    const lab = await gliding()
    lab.look(0, 60)
    const from = lab.feet.y
    lab.run(12)
    expect(lab.feet.y).toBeLessThan(from)
    expect(lab.m.velocity.length()).toBeLessThan(20)
  })

  it('rises in an updraft', async () => {
    const lab = await gliding()
    lab.game.world.spawn(at(0, 800, 0), Updraft({ radius: 400, height: 900, speed: 13 }))
    const from = lab.feet.y
    lab.run(8)
    expect(lab.feet.y).toBeGreaterThan(from + 15)
  })

  it('turns back hard without diving, even while sinking', async () => {
    for (const speed of [12, 18, 26]) {
      const lab = await gliding()
      lab.m.velocity.set(0, -speed * 0.35, -speed)
      const from = lab.feet.y
      lab.look(170, 5)
      lab.push(170)
      lab.run(3)
      // It ends up flying the other way, having lost less than an ordinary glide would over a longer stretch.
      expect(lab.m.velocity.z).toBeGreaterThan(5)
      expect(from - lab.feet.y).toBeLessThan(9)
    }
  })

  it('climbs while circling inside an updraft of ordinary size', async () => {
    const lab = await gliding()
    const base = lab.feet.y
    lab.game.world.spawn(at(0, base - 10, 0), Updraft({ height: 300 }))
    lab.spawn(7, base, 0)
    lab.m.velocity.set(0, 0, -11)
    lab.m.intent.glide = true
    lab.run(10, () => {
      const r = Math.hypot(lab.feet.x, lab.feet.z)
      const pull = Math.max(-1, Math.min(1.2, (r - 7) / 5))
      const x = (lab.feet.z - lab.feet.x * pull) / r
      const z = (-lab.feet.x - lab.feet.z * pull) / r
      lab.look((Math.atan2(-x, -z) * 180) / Math.PI, 6)
    })
    expect(lab.m.mode).toBe('glide')
    expect(lab.feet.y - base).toBeGreaterThan(25)
  })

  it('is carried by the wind', async () => {
    const lab = await gliding()
    lab.movement.windAt = (_x, _z, out) => out.set(6, 0, 0)
    lab.run(4)
    expect(lab.feet.x).toBeGreaterThan(10)
  })

  it('folds when let go, and on landing', async () => {
    const lab = await gliding()
    lab.m.intent.glide = false
    lab.run(0.1)
    expect(lab.m.mode).toBe('air')
    const low = await ready()
    low.spawn(0, 6, 0)
    low.m.intent.glide = true
    low.push(0)
    expect(low.until(() => low.m.grounded, 6)).not.toBeNull()
    expect(low.m.mode).toBe('ground')
  })
})

describe('grappling', () => {
  it('reels in quickly, lets go near the anchor, and keeps the speed', async () => {
    const lab = await ready()
    lab.box([0, 14, -30], [6, 6, 2])
    lab.m.intent.look.set(0, 12.7, -29).normalize()
    requestMove(lab.m, 'grapple')
    lab.step()
    expect(lab.m.mode).toBe('grapple')
    expect(lab.m.anchor?.z).toBeCloseTo(-29, 0)
    let fastest = 0
    const seconds = lab.until(() => {
      fastest = Math.max(fastest, lab.m.velocity.length())
      return lab.m.mode !== 'grapple'
    }) as number
    expect(seconds).toBeLessThan(2.5)
    expect(fastest).toBeLessThan(hero.grapple.maxSpeed + 0.5)
    expect(fastest).toBeGreaterThan(18)
    expect(lab.m.anchor).toBeNull()
    expect(lab.feet.y).toBeGreaterThan(5)
  })

  it('does nothing when nothing is in range', async () => {
    const lab = await ready()
    lab.look(0, 60)
    requestMove(lab.m, 'grapple')
    lab.run(0.2)
    expect(lab.m.mode).toBe('ground')
  })

  it('helps toward a marked point that is nearly in view', async () => {
    const lab = await ready()
    const point = new Vector3(3, 12, -20)
    lab.game.world.spawn(at(point.x, point.y, point.z), GrapplePoint())
    lab.m.intent.look.set(0, 11, -20).normalize()
    requestMove(lab.m, 'grapple')
    lab.step()
    expect(lab.m.anchor?.distanceTo(point)).toBeLessThan(0.1)
  })

  it('jumps off the line with a lift', async () => {
    const lab = await ready()
    lab.box([0, 16, -34], [6, 6, 2])
    lab.m.intent.look.set(0, 14, -33).normalize()
    requestMove(lab.m, 'grapple')
    lab.run(0.5)
    const before = lab.m.velocity.clone()
    jump(lab)
    lab.step()
    expect(lab.m.mode).toBe('air')
    expect(lab.m.velocity.y).toBeGreaterThan(5)
    expect(lab.speed).toBeGreaterThan(Math.hypot(before.x, before.z) - 0.5)
  })
})

describe('flying and swimming', () => {
  it('flies in any direction at flying speed, hovers, and lands when asked', async () => {
    const lab = await ready('flyer')
    lab.m.intent.fly = true
    lab.m.intent.jumpHeld = true
    lab.run(1)
    lab.m.intent.jumpHeld = false
    expect(lab.m.mode).toBe('fly')
    lab.m.intent.move.set(0, 0.5, -0.85)
    lab.run(1.5)
    expect(lab.m.velocity.length()).toBeCloseTo(movementProfile('flyer').fly.speed, 0)
    lab.release()
    lab.run(3)
    const hover = lab.feet.y
    lab.run(1)
    expect(Math.abs(lab.feet.y - hover)).toBeLessThan(0.2)
    lab.m.intent.fly = false
    expect(lab.until(() => lab.m.grounded, 6)).not.toBeNull()
  })

  it('floats, swims, dives, leaps, and climbs out', async () => {
    const lab = await MovementLab.create()
    lab.box([0, -7, 0], [80, 2, 80])
    lab.box([0, -2.8, -14], [20, 6.4, 8])
    lab.game.world.spawn(at(0, -6, 0), WaterVolume({ halfX: 30, halfZ: 30, depth: 6 }))
    lab.spawn(0, 3, 0)
    expect(mode(lab, 'swim')).not.toBeNull()
    expect(lab.count('splash')).toBe(1)
    lab.run(3)
    const float = lab.m.waterDepth
    expect(float).toBeCloseTo(hero.swim.depth * hero.body.height, 1)
    lab.push(0)
    lab.run(1)
    expect(lab.speed).toBeCloseTo(hero.swim.speed, 0)
    lab.release()
    lab.m.intent.slide = true
    lab.run(1)
    expect(lab.m.waterDepth).toBeGreaterThan(3)
    lab.m.intent.slide = false
    expect(lab.until(() => lab.m.waterDepth < float + 0.1, 5)).not.toBeNull()
    lab.run(0.5)
    jump(lab)
    lab.step()
    expect(lab.m.velocity.y).toBeGreaterThan(5)
    // Swim to the bank, which stands 0.4 m out of the water.
    lab.push(0)
    const swam = lab.until(() => lab.m.grounded && lab.feet.y > 0.3, 8)
    expect(swam).not.toBeNull()
  })
})

describe('falling', () => {
  it('has no damage or stumble by default, only a landing that says how fast it was', async () => {
    const lab = await ready()
    lab.spawn(0, 40, 0)
    lab.until(() => lab.m.grounded)
    const land = lab.events.find((e) => e.kind === 'land')
    expect(land?.speed).toBeGreaterThan(35)
    expect(land?.speed).toBeLessThanOrEqual(hero.jump.maxFall + 0.5)
    expect(lab.m.control).toBeGreaterThan(0.5)
  })

  it('plunges straight down on request', async () => {
    const lab = await ready()
    lab.spawn(0, 30, 0)
    lab.m.velocity.set(0, 4, -9)
    plunge(lab.m)
    lab.run(0.1)
    expect(lab.m.velocity.y).toBeLessThan(-28)
    expect(lab.until(() => lab.m.grounded, 1.2)).not.toBeNull()
  })
})

describe('chains', () => {
  it('slide, jump, dash, mantle, slide: never slower than a sprint', async () => {
    const lab = await sprinting()
    const seen: MoveMode[] = []
    const note = () => {
      if (seen.at(-1) !== lab.m.mode) seen.push(lab.m.mode)
      if (lab.m.mode !== 'mantle') slowest = Math.min(slowest, lab.speed)
    }
    let slowest = 99
    const z = lab.feet.z
    lab.box([0, 1.2, z - 23.5], [12, 2.4, 20])
    lab.m.intent.slide = true
    lab.run(0.35, note)
    jump(lab)
    lab.run(0.3, note)
    lab.m.intent.slide = false
    requestMove(lab.m, 'dodge')
    lab.until(() => {
      note()
      return lab.m.mode === 'mantle'
    }, 2)
    lab.m.intent.slide = true
    lab.run(0.8, note)
    expect(seen).toEqual(['ground', 'slide', 'air', 'dash', 'air', 'mantle', 'slide'])
    expect(slowest).toBeGreaterThan(8)
    expect(lab.feet.y).toBeCloseTo(2.4, 1)
  })

  it('slide-hopping stays faster than sprinting for as long as it goes on', async () => {
    const lab = await sprinting()
    lab.m.intent.slide = true
    let slowest = 99
    for (let i = 0; i < 12; i++) {
      lab.until(() => lab.m.mode === 'slide', 2)
      lab.run(0.12)
      jump(lab, false)
      lab.run(0.1)
      slowest = Math.min(slowest, lab.speed)
    }
    expect(slowest).toBeGreaterThan(10)
    expect(lab.speed).toBeLessThan(hero.slide.hopMax + 0.6)
  })

  it('grapple into a glide into a slide', async () => {
    const lab = await ready()
    lab.box([0, 22, -34], [6, 6, 2])
    lab.m.intent.look.set(0, 20, -33).normalize()
    lab.m.intent.sprint = true
    requestMove(lab.m, 'grapple')
    lab.run(0.9)
    jump(lab)
    lab.run(0.5)
    lab.m.intent.glide = true
    lab.look(0, -20)
    lab.push(0)
    expect(mode(lab, 'glide', 3)).not.toBeNull()
    lab.m.intent.slide = false
    lab.until(() => lab.feet.y < 4, 8)
    lab.m.intent.glide = false
    lab.m.intent.slide = true
    expect(mode(lab, 'slide', 3)).not.toBeNull()
    expect(lab.speed).toBeGreaterThan(10)
  })
})

describe('stamina', () => {
  it('is free by default, and a game can charge for or refuse any move', async () => {
    const lab = await ready()
    const asked: string[] = []
    lab.movement.spend = (_e, _cost, move) => {
      asked.push(move)
      return move !== 'dash'
    }
    const { dash, jump: j } = hero
    const [dashCost, jumpCost] = [dash.cost, j.cost]
    dash.cost = 20
    j.cost = 5
    try {
      requestMove(lab.m, 'dodge')
      lab.run(0.2)
      expect(lab.m.mode).toBe('ground')
      jump(lab)
      lab.step()
      expect(lab.m.mode).toBe('air')
      expect(asked).toContain('dash')
      expect(asked).toContain('jump')
    } finally {
      dash.cost = dashCost
      j.cost = jumpCost
    }
  })
})
