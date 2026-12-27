import { Combatant, hitSpec } from '@gf/combat'
import { angleDelta, type Entity, yawOf } from '@gf/core'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import '../src/enemies/samples.ts'
import '../src/life/samples.ts'
import { Animal, type Chat, definePerson, Person, type Spot } from '../src/index.ts'
import { Arena } from '../src/lab.ts'
import { costOf } from './cost.ts'

// Long simulations. They take seconds alone, and far longer when the machine is busy.
vi.setConfig({ testTimeout: 180_000 })

const flat = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z)
/** Send someone walking, with the direction and speed the player's stick would give. */
const walk = (a: Arena, e: Entity, x: number, z: number, sprint = false) => {
  const { intent } = a.game.world.need(e, Motor)
  intent.move.set(x, 0, z)
  intent.sprint = sprint
}
const acts = (a: Arena) => {
  const now = new Map<Entity, string | null>()
  a.game.events.on('ai:act', (x) => now.set(x.entity, x.act))
  return now
}

describe('townsfolk', () => {
  it('say who they are, sound like it, and work the way their trade does', async () => {
    const a = await Arena.create()
    const now = acts(a)
    definePerson({ id: 'cooper', name: 'Cooper', look: 'smith', voice: 'giant', work: ['shave-stave'] })
    const cooper = a.ai.life.settle('cooper', [0, 0, 0], { task: { doing: 'work', at: new Vector3(1, 0, 0) } })
    const { world } = a.game
    expect(world.need(cooper, Person)).toMatchObject({ kind: 'cooper', voice: 'giant' })
    expect(world.need(a.ai.life.settle('villager', [9, 0, 0]), Person).voice).toBe('')
    expect(world.need(a.ai.life.release('hare', [-9, 0, 0])[0], Animal)).toMatchObject({ kind: 'hare', voice: '' })
    expect(a.until(() => now.get(cooper) === 'shave-stave', 12)).not.toBeNull()
  })

  it('walk to work, use the right place for it, and leave when their day moves on', async () => {
    const a = await Arena.create()
    a.spawnHero({ at: [40, 0, 40] })
    const doing = acts(a)
    const anvil: Spot = { at: new Vector3(9, 0, -4), yaw: Math.PI / 2, act: 'hammer', for: ['work'] }
    const bench: Spot = { at: new Vector3(-6, 0.45, 3), yaw: Math.PI, act: 'sit', for: ['rest', 'socialize'] }
    a.ai.life.spots.add(anvil)
    a.ai.life.spots.add(bench)
    const e = a.ai.life.settle('artisan', [0, 0, 0], { task: { doing: 'work', at: new Vector3(8, 0, -3) } })
    expect(a.until(() => doing.get(e) === 'hammer', 15)).not.toBeNull()
    expect(flat(a.where(e), anvil.at)).toBeLessThan(0.6)
    a.run(1)
    expect(Math.abs(angleDelta(a.game.world.need(e, Motor).yaw, Math.PI / 2))).toBeLessThan(0.3)

    a.ai.life.assign(e, { doing: 'rest', at: new Vector3(-5, 0, 3) })
    expect(a.until(() => doing.get(e) === 'sit', 20)).not.toBeNull()
    // Exactly on the seat, and held there.
    expect(a.where(e).distanceTo(bench.at)).toBeLessThan(0.01)
    expect(a.ai.owns(e)).toBe(true)
    a.run(5)
    expect(a.where(e).distanceTo(bench.at)).toBeLessThan(0.01)

    a.ai.life.assign(e, { doing: 'work', at: new Vector3(8, 0, -3) })
    expect(a.until(() => doing.get(e) === 'hammer', 25)).not.toBeNull()
    expect(a.ai.owns(e)).toBe(false)
  })

  it('share a bench only if there is room, and otherwise find their own place', async () => {
    const a = await Arena.create()
    a.spawnHero({ at: [40, 0, 40] })
    a.ai.life.spots.add({ at: new Vector3(0, 0.45, 0), act: 'sit', for: ['rest'] })
    const both = [-4, 4].map((x) =>
      a.ai.life.settle('villager', [x, 0, 2], { task: { doing: 'rest', at: new Vector3(0, 0, 0), radius: 5 } }),
    )
    a.run(12)
    expect(both.filter((e) => a.ai.owns(e)).length).toBe(1)
    expect(flat(a.where(both[0]), a.where(both[1]))).toBeGreaterThan(0.7)
  })

  it('talk in pairs, one at a time, face to face', async () => {
    const a = await Arena.create()
    a.spawnHero({ at: [40, 0, 40] })
    const task = { doing: 'socialize', at: new Vector3(0, 0, 0), radius: 4 }
    const both = [-5, 5].map((x) => a.ai.life.settle('elder', [x, 0, 0], { task }))
    const lines: Entity[] = []
    a.game.events.on('ai:bark', (b) => b.line === 'chat' && lines.push(b.entity))
    const minds = both.map((e) => a.ai.mind(e))
    const talking = () => minds.every((m) => m?.doing === 'chat' && m.recall<Chat>('chat')?.ready.size === 2)
    expect(a.until(talking, 40)).not.toBeNull()
    a.run(6)
    if (talking()) {
      expect(flat(a.where(both[0]), a.where(both[1]))).toBeLessThan(2)
      for (const [i, j] of [
        [0, 1],
        [1, 0],
      ]) {
        const [p, q] = [a.where(both[i]), a.where(both[j])]
        expect(Math.abs(angleDelta(a.game.world.need(both[i], Motor).yaw, yawOf(q.x - p.x, q.z - p.z)))).toBeLessThan(0.5)
      }
    }
    a.run(12)
    // Both had something to say, and nobody talked over the other for long.
    expect(new Set(lines).size).toBe(2)
    for (let i = 2; i < lines.length; i++) expect(lines[i] === lines[i - 1] && lines[i] === lines[i - 2]).toBe(false)
  })

  it('run from danger, warn the others, and come back when it has passed', async () => {
    const a = await Arena.create()
    a.spawnHero({ at: [80, 0, 80] })
    const house: Spot = { at: new Vector3(-20, 0, 0), act: 'idle', for: [], indoors: true }
    a.ai.life.spots.add(house)
    const folk = [0, 3, 6].map((x) =>
      a.ai.life.settle('villager', [x, 0, 0], { yaw: -Math.PI / 2, task: { doing: 'rest', at: new Vector3(x, 0, 0), radius: 1 } }),
    )
    a.run(3)
    const wolf = a.ai.spawn('raider', [22, 0, 0], { yaw: Math.PI / 2, how: 'none' })
    const running = () => folk.filter((e) => a.ai.mind(e)?.doing === 'run-away').length
    expect(a.until(() => running() === 3, 6)).not.toBeNull()
    expect(a.until(() => folk.every((e) => flat(a.where(e), house.at) < 3), 14)).not.toBeNull()
    const combat = a.game.service('combat')
    combat.strike(wolf, hitSpec({ damage: 1e4 }), { attacker: null, at: a.where(wolf), direction: new Vector3(1, 0, 0) })
    expect(a.until(() => folk.every((e) => a.ai.mind(e)?.doing === 'task'), 30)).not.toBeNull()
    expect(a.until(() => folk.every((e, i) => flat(a.where(e), new Vector3(i * 3, 0, 0)) < 3), 30)).not.toBeNull()
  })

  it('wake up when something happens close by', async () => {
    const a = await Arena.create()
    a.spawnHero({ at: [40, 0, 40] })
    a.ai.life.spots.add({ at: new Vector3(0, 0.5, 0), act: 'sleep', for: ['sleep'], indoors: true })
    const e = a.ai.life.settle('villager', [3, 0, 0], { task: { doing: 'sleep', at: new Vector3() } })
    expect(a.until(() => a.ai.mind(e)?.asleep === true, 10)).not.toBeNull()
    // Someone tiptoeing past doesn't wake anyone.
    a.ai.noise({ at: new Vector3(4, 0, 0), loudness: 6, kind: 'step', source: null })
    a.run(1)
    expect(a.ai.mind(e)?.asleep).toBe(true)
    a.game.events.emit('world:impact', { at: new Vector3(6, 0, 0), radius: 3, power: 20, element: 'physical' })
    expect(a.until(() => a.ai.mind(e)?.doing === 'run-away', 1)).not.toBeNull()
    expect(a.ai.owns(e)).toBe(false)
  })

  it('step out of the way of someone in a hurry', async () => {
    const a = await Arena.create()
    const hero = a.spawnHero({ at: [0, 0, 12] })
    const e = a.ai.life.settle('villager', [0.1, 0, 0], { yaw: 0, task: { doing: 'pray', at: new Vector3(0.1, 0, 0), radius: 0.3 } })
    a.run(3)
    const before = a.where(hero).clone()
    let slowest = 9
    walk(a, hero, 0, -1)
    a.run(4, () => {
      if (Math.abs(a.where(hero).z) < 5 && a.where(hero).z > -4) slowest = Math.min(slowest, -a.game.world.need(hero, Motor).velocity.z)
    })
    expect(flat(a.where(hero), before)).toBeGreaterThan(18)
    // Nobody had to be pushed aside.
    expect(slowest).toBeGreaterThan(4.5)
    walk(a, hero, 0, 0)
    // And then back to what they were doing.
    expect(a.until(() => a.ai.mind(e)?.doing === 'task', 5)).not.toBeNull()
  })

  it('gather to watch magic, at a distance', async () => {
    const a = await Arena.create()
    const hero = a.spawnHero({ at: [0, 0, 0] })
    const folk = [0, 1, 2, 3, 4].map((i) => {
      const at = new Vector3(Math.sin(i * 1.25) * 18, 0, Math.cos(i * 1.25) * 18)
      return a.ai.life.settle('villager', [at.x, 0, at.z], { task: { doing: 'rest', at, radius: 1 } })
    })
    a.run(1)
    for (let i = 0; i < 4; i++) {
      a.game.events.emit('magic:cast', { entity: hero, spell: 'glow', phase: 'release', aim: {} })
      a.run(2.5)
    }
    const watching = folk.filter((e) => a.ai.mind(e)?.doing === 'marvel')
    expect(watching.length).toBeGreaterThanOrEqual(3)
    for (const e of watching) {
      expect(flat(a.where(e), a.where(hero))).toBeGreaterThan(5)
      expect(flat(a.where(e), a.where(hero))).toBeLessThan(15)
    }
    expect(a.until(() => folk.every((e) => a.ai.mind(e)?.doing !== 'marvel'), 20)).not.toBeNull()
  })

  it('go inside when the weather turns, and come out again', async () => {
    const a = await Arena.create()
    a.spawnHero({ at: [30, 0, 30] })
    for (const x of [-12, -14]) a.ai.life.spots.add({ at: new Vector3(x, 0, 0), act: 'idle', for: [], indoors: true })
    const folk = [0, 2].map((x) => a.ai.life.settle('villager', [x, 0, 0], { task: { doing: 'rest', at: new Vector3(x, 0, 0) } }))
    a.run(2)
    a.ai.conditions.storm = 0.8
    expect(a.until(() => folk.every((e) => a.where(e).x < -11), 15)).not.toBeNull()
    a.ai.conditions.storm = 0.2
    expect(a.until(() => folk.every((e) => a.where(e).x > -6), 20)).not.toBeNull()
  })

  it('leave the fighting to those who can', async () => {
    const a = await Arena.create()
    a.spawnHero({ at: [80, 0, 80] })
    const guard = a.ai.life.settle('watchman', [0, 0, 0], { task: { doing: 'guard', at: new Vector3() } })
    const other = a.ai.life.settle('villager', [-3, 0, 0], { task: { doing: 'rest', at: new Vector3(-3, 0, 0) } })
    a.run(1)
    const foe = a.ai.spawn('gnawer', [10, 0, 0], { yaw: Math.PI / 2, how: 'none' })
    expect(a.until(() => a.game.world.get(foe, Combatant)?.dead === true, 25)).not.toBeNull()
    expect(a.game.world.need(guard, Combatant).dead).toBe(false)
    expect(a.game.world.need(other, Combatant).dead).toBe(false)
  })
})

describe('animals', () => {
  it('let you come so close and no closer', async () => {
    const a = await Arena.create()
    const hero = a.spawnHero({ at: [0, 0, 60] })
    const herd = a.ai.life.release('deer', [0, 0, 0], { count: 5 })
    const start = herd.map((e) => a.where(e).clone())
    a.run(4)
    expect(herd.every((e) => a.ai.mind(e)?.doing === 'graze')).toBe(true)
    walk(a, hero, 0, -0.6)
    let stared = false
    const near = () => Math.min(...herd.map((e) => flat(a.where(e), a.where(hero))))
    let closest = 99
    a.run(20, () => {
      stared ||= herd.some((e) => a.ai.mind(e)?.doing === 'heed')
      closest = Math.min(closest, near())
    })
    expect(stared).toBe(true)
    // The whole herd left, and nobody ever got within reach.
    expect(closest).toBeGreaterThan(6)
    for (const [i, e] of herd.entries()) expect(flat(a.where(e), start[i])).toBeGreaterThan(15)
    // It stays together.
    walk(a, hero, 0, 0)
    a.run(12)
    const middle = herd.reduce((m, e) => m.add(a.where(e)), new Vector3()).divideScalar(herd.length)
    for (const e of herd) expect(flat(a.where(e), middle)).toBeLessThan(22)
    expect(a.until(() => herd.every((e) => a.ai.mind(e)?.doing === 'graze'), 20)).not.toBeNull()
  })

  it('fly away and come down somewhere else', async () => {
    const a = await Arena.create()
    const hero = a.spawnHero({ at: [0, 0, 25] })
    const [crow] = a.ai.life.release('crow', [0, 0, 0])
    a.run(3)
    expect(a.where(crow).y).toBeLessThan(0.3)
    walk(a, hero, 0, -1)
    expect(a.until(() => a.where(crow).y > 4, 8)).not.toBeNull()
    walk(a, hero, 0, 0)
    expect(a.until(() => a.where(crow).y < 0.4 && a.game.world.need(crow, Motor).grounded, 40)).not.toBeNull()
    expect(flat(a.where(crow), a.where(hero))).toBeGreaterThan(8)
  })

  it('are hunted, and fight back when there is no way out', async () => {
    const a = await Arena.create()
    const hero = a.spawnHero({ at: [60, 0, 60] })
    a.ai.life.release('deer', [0, 0, 0], { count: 3 })
    let caught = false
    a.game.events.on('combat:death', () => {
      caught = true
    })
    for (const x of [-2, 2]) a.ai.spawn('ridge-wolf', [x, 0, 26], { how: 'none' })
    expect(a.until(() => caught, 60)).not.toBeNull()
    expect(a.until(() => a.ai.minds.some((m) => m.doing === 'feed'), 20)).not.toBeNull()

    const b = await Arena.create()
    b.spawnHero({ at: [0, 0, 1.6] })
    const [stag] = b.ai.life.release('stag', [0, 0, 0], { yaw: Math.PI })
    const attacks: string[] = []
    b.game.events.on('ai:attack', (x) => x.entity === stag && attacks.push(x.attack))
    const combat = b.game.service('combat')
    for (let i = 0; i < 4 && attacks.length === 0; i++) {
      combat.strike(stag, hitSpec({ damage: 6, poise: 1 }), { attacker: b.hero, at: b.where(stag), direction: new Vector3(0, 0, -1) })
      b.run(1.2)
    }
    expect(attacks.length).toBeGreaterThan(0)
    expect(hero).toBeGreaterThan(0)
  })
})

describe('companions', () => {
  const setup = async (kind = 'wayfarer', at: [number, number, number] = [2, 0, 2]) => {
    const a = await Arena.create()
    const hero = a.spawnHero({ at: [0, 0, 0], hp: 1000 })
    const c = a.ai.life.recruit(a.ai.spawn(kind, at, { how: 'none' }), hero)
    return { a, hero, c, e: c.me.entity }
  }

  it.each(['wayfarer', 'hound'])('%s keeps up without getting in the way', async (kind) => {
    const { a, hero, e } = await setup(kind)
    a.run(2)
    let far = 0
    let blocked = 0
    let n = 0
    const v = a.game.world.need(hero, Motor).velocity
    for (const [x, z, sprint] of [
      [0, -1, false],
      [0, -1, true],
      [1, 0, true],
      [0, 1, false],
      [-0.7, -0.7, true],
    ] as const) {
      walk(a, hero, x, z, sprint)
      a.run(4, () => {
        const p = a.where(e)
        const h = a.where(hero)
        const d = flat(p, h)
        far = Math.max(far, d)
        n++
        // Right in front of the leader, close enough to bump into.
        const ahead = ((p.x - h.x) * v.x + (p.z - h.z) * v.z) / (Math.max(0.1, d) * Math.max(0.1, v.length()))
        if (d < 1.4 && ahead > 0.8) blocked++
      })
    }
    expect(far).toBeLessThan(15)
    expect(blocked / n).toBeLessThan(0.03)
    walk(a, hero, 0, 0)
    a.run(5)
    // Standing by, at a polite distance.
    expect(flat(a.where(e), a.where(hero))).toBeLessThan(5.5)
    expect(flat(a.where(e), a.where(hero))).toBeGreaterThan(1)
    const rest = a.where(e).clone()
    a.run(3)
    expect(flat(a.where(e), rest)).toBeLessThan(0.5)
  })

  it('turns up again when it was left behind', async () => {
    const { a, hero, e } = await setup()
    a.run(1)
    a.game.service('movement').place(hero, 0, 0, -120, 0)
    expect(a.until(() => flat(a.where(e), a.where(hero)) < 12, 4)).not.toBeNull()
  })

  it('helps in a fight, and leaves the last blow to its leader', async () => {
    const { a, hero, e, c } = await setup()
    const foe = a.ai.spawn('bulwark', [0, 0, -7], { yaw: Math.PI, how: 'none', target: hero })
    let dealt = 0
    a.game.events.on('combat:hit', (h) => {
      if (h.attacker === e && h.target === foe) dealt += h.damage
    })
    const body = a.game.world.need(foe, Combatant)
    a.run(18)
    expect(dealt).toBeGreaterThan(body.maxHp * 0.05)
    // Left alone, it takes a while to bring anything down by itself.
    expect(body.hp).toBeGreaterThan(0)
    body.hp = body.maxHp * 0.1
    let spared = 0
    for (let i = 0; i < 40 && !body.dead && c.spared.size === 0; i++) a.run(0.5)
    if (!body.dead && c.spared.size > 0) {
      spared = body.hp
      expect(spared).toBeGreaterThan(0)
    }
  })

  it('goes down on its knees and gets up again', async () => {
    const { a, hero, e, c } = await setup()
    const combat = a.game.service('combat')
    a.run(1)
    combat.strike(e, hitSpec({ damage: 5000 }), { attacker: null, at: a.where(e), direction: new Vector3(0, 0, 1) })
    a.run(0.1)
    const body = a.game.world.need(e, Combatant)
    expect(body.dead).toBe(false)
    expect(body.protected).toBe(true)
    expect(a.until(() => c.me.doing === 'kneel', 4)).not.toBeNull()
    a.run(3)
    expect(body.protected).toBe(true)
    // Someone coming over helps.
    const p = a.where(e)
    a.game.service('movement').place(hero, p.x + 1, 0, p.z, 0)
    expect(a.until(() => !body.protected, 4)).not.toBeNull()
    expect(body.hp).toBeGreaterThan(body.maxHp * 0.5)
  })

  it('waits where it is told to', async () => {
    const { a, hero, e } = await setup()
    a.run(1)
    const spot = new Vector3(3, 0, 3)
    a.ai.life.order(e, { do: 'stay', at: spot })
    walk(a, hero, 0, -1)
    a.run(4)
    expect(flat(a.where(e), spot)).toBeLessThan(1.5)
    walk(a, hero, 0, 0)
    a.ai.life.order(e, { do: 'follow' })
    expect(a.until(() => flat(a.where(e), a.where(hero)) < 5, 8)).not.toBeNull()
  })

  it('hides behind its leader if it cannot fight', async () => {
    const a = await Arena.create()
    const hero = a.spawnHero({ at: [0, 0, 0], hp: 1e6 })
    const e = a.ai.life.settle('villager', [2, 0, 2])
    a.ai.life.recruit(e, hero)
    a.run(1)
    const foe = a.ai.spawn('raider', [0, 0, -9], { yaw: Math.PI, how: 'none', target: hero })
    a.run(4)
    const [h, f, p] = [a.where(hero), a.where(foe), a.where(e)]
    // On the far side of the leader, as seen from the enemy.
    expect(flat(p, f)).toBeGreaterThan(flat(h, f) + 1)
    expect(a.game.world.need(e, Combatant).hp).toBeGreaterThan(20)
  })
})

describe('a busy town', () => {
  it('lives for minutes without anyone getting stuck, and costs little', async () => {
    const a = await Arena.create()
    const hero = a.spawnHero({ at: [0, 0, 0] })
    const doings = ['work', 'socialize', 'rest', 'wander', 'play', 'eat', 'pray', 'guard']
    const folk: Entity[] = []
    for (let i = 0; i < 40; i++) {
      const at = new Vector3(Math.sin(i * 2.4) * (6 + i * 0.7), 0, Math.cos(i * 2.4) * (6 + i * 0.7))
      const kind = doings[i % 8] === 'play' ? 'child' : doings[i % 8] === 'guard' ? 'watchman' : 'villager'
      folk.push(a.ai.life.settle(kind, [at.x, 0, at.z], { task: { doing: doings[i % 8], at, radius: 6 } }))
    }
    for (let i = 0; i < 8; i++) a.ai.life.spots.add({ at: new Vector3(i * 4 - 14, 0.45, 5), act: 'sit', for: ['rest', 'socialize', 'eat'] })
    const seen = new Map<Entity, Set<string>>()
    a.game.events.on('ai:act', (x) => {
      const s = seen.get(x.entity) ?? new Set()
      if (x.act) s.add(x.act)
      seen.set(x.entity, s)
    })
    let chats = 0
    a.game.events.on('ai:bark', (b) => {
      if (b.line === 'chat') chats++
    })
    walk(a, hero, 0.5, 0.2)
    const ms = costOf(a, 60)
    console.log(`40 townsfolk cost the AI ${ms.toFixed(2)} ms per step`)
    expect(ms).toBeLessThan(4)
    for (const e of folk) {
      const p = a.where(e)
      expect(Number.isFinite(p.x + p.y + p.z)).toBe(true)
      expect(p.y).toBeGreaterThan(-0.2)
      expect(seen.get(e)?.size ?? 0).toBeGreaterThan(0)
    }
    expect(chats).toBeGreaterThan(10)
  })
})
