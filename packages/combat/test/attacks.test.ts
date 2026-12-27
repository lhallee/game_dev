import { type Entity, Player } from '@gf/core'
import { requestMove } from '@gf/movement'
import { beforeEach, describe, expect, it } from 'vitest'
import { framesOf, longsword, rules } from '../src/index.ts'
import { sweetSpot } from '../src/targeting.ts'
import { Arena } from './arena.ts'

let a: Arena
beforeEach(async () => {
  a = await Arena.create()
})

const TOUGH = { hp: 9000, maxHp: 9000, poise: 9000, maxPoise: 9000 }
const move = (e: Entity) => a.f(e).attack?.move.id
/** Play until a given frame of the current attack is about to happen. */
const reach = (e: Entity, frame: number) => a.until(() => (a.f(e).attack?.frame ?? 99) >= frame, 200)
const used = () => a.events('combat:attack').map((x) => x.data.move)

describe('combos', () => {
  it('follow the graph from buffered presses, without a wasted frame', () => {
    const hero = a.spawn()
    a.settle()
    a.step(1)
    a.combat.press(hero, 'light')
    a.step(1)
    for (const next of ['rise', 'pierce', 'crescent']) {
      const { link } = a.f(hero).attack?.move ?? longsword.moves.fall
      // Pressed a little early.
      reach(hero, link - 10)
      a.combat.press(hero, 'light')
      a.until(() => move(hero) === next, 40)
      expect(move(hero)).toBe(next)
    }
    const starts = a.events('combat:attack')
    expect(starts.map((s) => s.data.move)).toEqual(['fall', 'rise', 'pierce', 'crescent'])
    // Each one began on exactly the first frame the last one allowed.
    for (let i = 1; i < starts.length; i++) expect(starts[i].tick - starts[i - 1].tick).toBe(longsword.moves[starts[i - 1].data.move].link)
  })

  it('branch into heavies, and start over after a pause', () => {
    const hero = a.spawn()
    a.settle()
    a.combat.press(hero, 'light')
    a.step(8)
    a.combat.press(hero, 'heavy')
    a.until(() => move(hero) !== 'fall', 60)
    expect(move(hero)).toBe('uplift')
    a.until(() => a.f(hero).attack === null, 90)
    a.step(Math.round(rules.comboMemory * 60) + 2)
    a.combat.press(hero, 'light')
    a.step()
    expect(move(hero)).toBe('fall')
  })

  it('remember their place through a short pause or a dodge', () => {
    const hero = a.spawn()
    a.settle()
    a.combat.press(hero, 'light')
    a.until(() => a.f(hero).attack !== null)
    a.until(() => a.f(hero).attack === null, 60)
    a.step(10)
    a.combat.press(hero, 'light')
    a.step()
    expect(move(hero)).toBe('rise')
  })

  it('forget a press that waited too long', () => {
    const hero = a.spawn()
    a.settle()
    a.combat.attack(hero, 'cleave')
    a.step(2)
    a.combat.press(hero, 'light')
    a.until(() => a.f(hero).attack === null, 90)
    a.step(3)
    expect(used()).toEqual(['cleave'])
  })

  it('carry on in another weapon', () => {
    const hero = a.spawn()
    a.f(hero).weapons = ['longsword', 'staff']
    a.settle()
    a.combat.press(hero, 'light')
    a.step(8)
    a.combat.switchWeapon(hero, 1)
    a.combat.press(hero, 'light')
    a.until(() => a.f(hero).weapon === 1, 40)
    // Second in the chain with the sword, so second in the chain with the staff.
    expect(move(hero)).toBe('counterturn')
    expect(a.f(hero).attack?.step).toBe(1)
    expect(a.events('combat:weapon')).toHaveLength(1)
  })
})

describe('what a press means', () => {
  const press = (e: Entity, input: 'light' | 'heavy') => {
    a.combat.press(e, input)
    a.step()
    return move(e)
  }

  it('depends on the stick', () => {
    const hero = a.spawn()
    a.settle()
    expect(press(hero, 'heavy')).toBe('cleave')
    a.until(() => a.f(hero).attack === null, 90)
    a.step(40)
    a.push(hero, 0)
    a.step(1)
    expect(press(hero, 'heavy')).toBe('lance')
    a.push(hero, null)
    a.until(() => a.f(hero).attack === null, 90)
    a.step(40)
    const facing = a.m(hero).yaw
    a.push(hero, facing + Math.PI)
    expect(press(hero, 'heavy')).toBe('uplift')
    a.push(hero, null)
    a.step(6)
    expect(Math.cos(a.m(hero).yaw - facing), 'and still cuts forward').toBeGreaterThan(0.9)
  })

  it('is a turn, not a step back, when the stick points at someone else', () => {
    const hero = a.spawn({ player: true })
    const behind = a.spawn({ z: 2, team: 'foe', combatant: { hp: 9000, maxHp: 9000 } })
    a.settle()
    // Nobody in front: pushing back toward the one behind turns around and hits them.
    a.push(hero, Math.PI)
    expect(press(hero, 'heavy')).toBe('cleave')
    a.step(40)
    expect(a.hits.map((h) => h.target)).toEqual([behind])
    // Squared up to someone, with nobody behind, it is a launcher.
    a.step(60)
    a.push(hero, null)
    a.m(hero).yaw = Math.PI
    a.push(hero, 0)
    expect(press(hero, 'heavy')).toBe('uplift')
  })

  it('depends on what the body is doing', () => {
    const slider = a.spawn({ x: -8 })
    const jumper = a.spawn({ x: 0 })
    const dasher = a.spawn({ x: 8 })
    a.settle()
    // Run, then slide.
    a.push(slider, 0)
    a.m(slider).intent.sprint = true
    a.step(50)
    expect(press(slider, 'light')).toBe(longsword.starts.sprint?.light)
    a.until(() => a.f(slider).attack === null, 90)
    a.step(60)
    a.m(slider).intent.slide = true
    a.until(() => a.m(slider).mode === 'slide', 30)
    expect(press(slider, 'light')).toBe(longsword.starts.slide?.light)

    requestMove(a.m(jumper), 'jump')
    a.step(8)
    expect(press(jumper, 'light')).toBe(longsword.starts.air?.light)
    a.f(jumper).attack = null
    a.f(jumper).chain = null
    a.f(jumper).sinceWall = 0
    expect(press(jumper, 'light')).toBe(longsword.starts.wall?.light)

    a.push(dasher, 0)
    requestMove(a.m(dasher), 'dodge')
    a.step(4)
    expect(press(dasher, 'light')).toBe(longsword.starts.dash?.light)
  })

  it('becomes a finisher in front of someone staggered', () => {
    const hero = a.spawn()
    const foe = a.foe(1.8, { combatant: TOUGH })
    a.settle()
    a.combat.stagger(foe, 3)
    expect(press(hero, 'light'), 'a light attack still just hits').toBe('fall')
    a.until(() => a.f(hero).attack === null, 60)
    a.hits.length = 0
    expect(press(hero, 'heavy')).toBe('execute')
    a.until(() => a.hits.length > 0, 60)
    expect(a.hits[0]).toMatchObject({ target: foe, critical: true })
    // Nothing interrupts it.
    const other = a.spawn({ x: 1.5, team: 'foe' })
    expect(
      a.combat.strike(hero, a.hits[0].spec, { attacker: other, at: a.pos(hero).clone(), direction: a.hits[0].direction })?.result,
    ).toBe('immune')
  })

  it('holds on to speed from a slide', () => {
    const hero = a.spawn({ z: 20 })
    a.settle()
    a.push(hero, 0)
    a.m(hero).intent.sprint = true
    a.step(60)
    a.m(hero).intent.slide = true
    a.until(() => a.m(hero).mode === 'slide', 30)
    const before = Math.hypot(a.m(hero).velocity.x, a.m(hero).velocity.z)
    a.combat.press(hero, 'light')
    a.step(14)
    expect(Math.hypot(a.m(hero).velocity.x, a.m(hero).velocity.z)).toBeGreaterThan(before * 0.75)
  })
})

describe('cancels', () => {
  /** Ask for a dodge on a given frame and say which frame it happened on. */
  const dodgeAt = async (id: string, frame: number, foe: boolean) => {
    const b = await Arena.create()
    const hero = b.spawn()
    if (foe) b.foe(1.7, { combatant: TOUGH })
    b.settle()
    b.combat.attack(hero, id)
    let left = -1
    for (let i = 0; i < 60 && left < 0; i++) {
      if (b.f(hero).attack?.frame === frame) requestMove(b.m(hero), 'dodge')
      const at = b.f(hero).attack?.frame ?? 0
      b.step()
      if (b.f(hero).attack === null) left = at
    }
    return left
  }

  it('open early in the windup, close while committed, and open sooner after a hit', async () => {
    const { windup, active, recovery } = longsword.moves.fall
    const end = windup + active
    expect(await dodgeAt('fall', 1, false), 'second thoughts').toBe(1)
    // Asked for mid-swing: it waits, and happens on the first frame allowed.
    expect(await dodgeAt('fall', windup + 1, true), 'after a hit').toBe(end)
    expect(await dodgeAt('fall', windup + 1, false), 'after a miss').toBe(Math.round(end + recovery * 0.15))
  })

  it('make heavy attacks a commitment', async () => {
    const { windup, active, recovery } = longsword.moves.cleave
    expect(await dodgeAt('cleave', 1, false)).toBe(1)
    expect(await dodgeAt('cleave', windup + active, false)).toBe(Math.round(windup + active + recovery * 0.35))
  })

  it('let you walk away near the end, and raise a guard before that', () => {
    const hero = a.spawn()
    a.settle()
    a.combat.attack(hero, 'fall')
    a.push(hero, 1)
    a.until(() => a.f(hero).attack === null, 60)
    const { tick } = a.events('combat:attackEnd')[0]
    const { windup, active, recovery } = longsword.moves.fall
    expect(tick - a.events('combat:attack')[0].tick - 1).toBe(Math.round(windup + active + recovery * 0.65))
    a.push(hero, null)
    a.step(20)
    a.combat.attack(hero, 'fall')
    a.step(windup + 1)
    a.combat.guard(hero, true)
    expect(a.c(hero).guarding, 'not in the middle of a swing').toBe(false)
    reach(hero, windup + active + Math.round(recovery * 0.15))
    a.combat.guard(hero, true)
    expect(a.c(hero).guarding).toBe(true)
    expect(a.f(hero).attack).toBeNull()
  })
})

describe('charging', () => {
  it('holds the pose, gains strength in steps, and lets go when told', () => {
    const hero = a.spawn()
    const foe = a.foe(1.8, { combatant: TOUGH })
    a.settle()
    a.combat.hold(hero, 'heavy', true)
    a.combat.press(hero, 'heavy')
    const { charge, hit } = longsword.moves.cleave
    if (!charge) throw new Error('cleave should charge')
    a.step(charge.at + 1 + charge.levels[0].after + 3)
    expect(a.f(hero).attack).toMatchObject({ frame: charge.at, level: 0, charging: true })
    a.combat.hold(hero, 'heavy', false)
    a.until(() => a.hits.length > 0, 60)
    expect(a.hits[0].damage).toBeCloseTo(hit.damage * charge.levels[0].damage, 5)
    expect(a.hits[0].target).toBe(foe)
    expect(a.events('combat:charge').map((c) => [c.data.level, c.data.holding])).toEqual([
      [-1, true],
      [0, true],
      [0, false],
    ])
  })

  it('goes off by itself at the limit, and into another move if the last level says so', () => {
    const hero = a.spawn({ weapon: 'greatsword' })
    a.settle()
    a.combat.hold(hero, 'heavy', true)
    a.combat.press(hero, 'heavy')
    a.until(() => move(hero) === 'cataclysm', 200)
    expect(move(hero)).toBe('cataclysm')
    a.until(() => a.f(hero).attack === null, 100)
    expect(used()).toEqual(['ruin', 'cataclysm'])
  })

  it('is skipped by a tap', () => {
    const hero = a.spawn()
    a.settle()
    a.combat.press(hero, 'heavy')
    a.until(() => a.f(hero).attack !== null)
    a.until(() => a.f(hero).attack === null, 100)
    const took = a.events('combat:attackEnd')[0].tick - a.events('combat:attack')[0].tick
    expect(took).toBe(framesOf(longsword.moves.cleave).total)
  })
})

describe('reaching a target', () => {
  it('stretches the lunge to arrive at the right distance, within limits', () => {
    for (const [gap, lands] of [
      [1.2, true],
      [2.4, true],
      [3.6, true],
      [4.4, true],
      [6.5, false],
    ] as const) {
      a.hits.length = 0
      const hero = a.spawn()
      const foe = a.foe(gap, { combatant: { ...TOUGH, weight: Number.POSITIVE_INFINITY } })
      a.step(12)
      a.combat.press(hero, 'light')
      a.step(30)
      expect(a.hits.length > 0, `from ${gap} m`).toBe(lands)
      const between = a.pos(hero).distanceTo(a.pos(foe))
      expect(between, 'never through them').toBeGreaterThan(0.75)
      a.game.world.destroy(hero)
      a.game.world.destroy(foe)
      a.step()
    }
  })

  it('stops at arm’s length when it starts from a dash, instead of running into them', () => {
    for (const weapon of ['longsword', 'greatsword', 'spear', 'unarmed']) {
      const hero = a.spawn({ player: true, weapon })
      const foe = a.spawn({ z: -4, team: 'foe', combatant: TOUGH })
      a.settle()
      a.push(hero, 0)
      a.m(hero).velocity.set(0, 0, -22)
      a.f(hero).sinceDash = 0
      a.combat.press(hero, 'light')
      a.step(1)
      a.push(hero, null)
      const best = sweetSpot(a.f(hero).attack!.move)
      let near = 99
      a.until(() => {
        near = Math.min(near, a.pos(hero).distanceTo(a.pos(foe)) - 0.45)
        return a.f(hero).attack === null
      }, 90)
      expect(a.hits.length, `${weapon} still lands`).toBeGreaterThan(0)
      expect(near / best, weapon).toBeGreaterThan(0.6)
      a.hits.length = 0
      for (const e of [hero, foe]) a.game.world.destroy(e)
      a.step(2)
    }
  })

  it('goes where the stick points, not to whoever is nearest', () => {
    const hero = a.spawn()
    const near = a.foe(1.6, { combatant: TOUGH })
    const chosen = a.spawn({ x: 2.6, team: 'foe', combatant: TOUGH })
    a.settle()
    a.push(hero, -Math.PI / 2)
    a.combat.press(hero, 'light')
    a.step(12)
    expect(a.f(hero).attack?.target).toBe(chosen)
    a.until(() => a.hits.length > 0, 40)
    expect(a.hits[0].target).toBe(chosen)
    expect(a.c(near).hp).toBe(TOUGH.hp)
  })

  it('never picks someone behind a wall or behind the player', () => {
    a.wall(0, 1.5, -1.2, 2, 1.5, 0.1)
    const hero = a.spawn()
    a.foe(2.2)
    a.spawn({ z: 1.5, team: 'foe' })
    a.settle()
    a.combat.press(hero, 'light')
    a.step(2)
    expect(a.f(hero).attack?.target).toBeNull()
    a.step(30)
    expect(a.hits, 'and the wall stops the blade').toHaveLength(0)
    expect(a.events('combat:clang')).toHaveLength(1)
  })

  it('stops at an edge', () => {
    // A ledge 6 m up that ends at z = -2.
    a.wall(0, 3, 2, 3, 3, 4)
    const hero = a.spawn({ y: 6, z: -1.2 })
    a.foe(4.4, { y: 6 })
    a.settle()
    a.combat.attack(hero, 'lance')
    a.step(50)
    expect(a.pos(hero).y).toBeGreaterThan(5.9)
  })

  it('leaves aiming to the player when assistance is off', async () => {
    const { assist } = await import('../src/index.ts')
    const before = assist.strength
    assist.strength = 0
    try {
      const hero = a.spawn({ yaw: 0.6 })
      a.foe(1.8)
      a.settle()
      a.combat.press(hero, 'light')
      a.step(3)
      expect(a.f(hero).attack?.target).toBeNull()
      expect(a.m(hero).yaw).toBeCloseTo(0.6, 3)
    } finally {
      assist.strength = before
    }
  })
})

describe('in the air', () => {
  it('follows a launched enemy up and keeps the combo going', () => {
    const hero = a.spawn()
    a.game.world.add(hero, Player())
    const foe = a.foe(1.6, { combatant: { ...TOUGH, poise: 60, maxPoise: 60 } })
    a.settle()
    a.combat.hold(hero, 'heavy', true)
    a.combat.attack(hero, 'uplift')
    const run = a.f(hero).attack
    if (run) run.input = 'heavy'
    a.until(() => a.r(foe).kind === 'airborne', 40)
    a.step(6)
    expect(a.m(hero).grounded, 'held the button, so up they go together').toBe(false)
    let hits = 0
    a.step(110, () => {
      if (a.r(foe).kind === 'airborne') a.combat.press(hero, 'light')
    })
    hits = a.hits.filter((h) => h.target === foe).length
    expect(hits, 'launcher and at least three in the air').toBeGreaterThanOrEqual(4)
    expect(used().slice(1, 4)).toEqual([longsword.starts.air?.light, ...used().slice(2, 4)])
  })

  it('hangs less with each attack, so nobody floats forever', () => {
    const drop = (swinging: boolean) => {
      const e = a.spawn({ y: 14 })
      a.step(2)
      const steps = a.until(() => {
        if (swinging) a.combat.press(e, 'light')
        return a.m(e).grounded
      }, 600)
      return (steps ?? 600) / 60
    }
    // Mashing buys some time in the air, but not all day.
    const fall = drop(false)
    expect(drop(true)).toBeGreaterThan(fall + 0.8)
    expect(drop(true)).toBeLessThan(fall + 2.5)
  })
})

it('knows which attacks are coming', () => {
  const hero = a.spawn()
  const foe = a.foe(2, { yaw: Math.PI })
  a.settle()
  expect(a.combat.threats(hero)).toEqual([])
  a.combat.attack(foe, 'cleave', hero)
  a.step(3)
  const [t] = a.combat.threats(hero)
  expect(t).toMatchObject({ attacker: foe, move: 'cleave', blockable: true })
  const lands = a.until(() => a.hits.length > 0, 60) ?? 0
  expect(lands / 60).toBeGreaterThanOrEqual(t.seconds)
  expect(lands / 60).toBeLessThanOrEqual(t.seconds + t.lasts)
  expect(a.combat.threats(foe), 'friends and self are no threat').toEqual([])
})
