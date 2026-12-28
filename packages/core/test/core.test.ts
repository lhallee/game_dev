import { DataUtils } from 'three'
import { describe, expect, it, vi } from 'vitest'
import {
  angleDelta,
  applyTunables,
  at,
  changedTunables,
  curve,
  defineComponent,
  fbm2,
  Game,
  hash01,
  Input,
  MemoryStorage,
  Order,
  packHalf,
  Rng,
  resetTunables,
  ridged2,
  SaveManager,
  Sequence,
  Spring,
  simplex2,
  simplex3,
  Time,
  Transform,
  tunablesFromQuery,
  tune,
  World,
  worley2,
  yawOf,
  yawToDir,
} from '../src/index.ts'

const A = defineComponent('A', () => ({ n: 0 }))
const B = defineComponent('B', () => ({ s: 'x' }))

describe('ecs', () => {
  it('spawns, queries, and keeps queries current', () => {
    const w = new World()
    const q = w.query(A, B)
    const e1 = w.spawn(A({ n: 1 }), B())
    const e2 = w.spawn(A({ n: 2 }))
    expect([...q]).toEqual([e1])
    w.add(e2, B({ s: 'y' }))
    expect([...q].sort()).toEqual([e1, e2])
    w.remove(e1, A)
    expect([...q]).toEqual([e2])
  })
  it('gives each entity its own defaults', () => {
    const w = new World()
    const e1 = w.spawn(Transform())
    const e2 = w.spawn(Transform())
    w.need(e1, Transform).position.x = 5
    expect(w.need(e2, Transform).position.x).toBe(0)
  })
  it('survives destroying and spawning while iterating', () => {
    const w = new World()
    for (let i = 0; i < 10; i++) w.spawn(A({ n: i }))
    const seen: number[] = []
    w.each([A], (e, a) => {
      seen.push(a.n)
      if (a.n % 2 === 0) w.destroy(e)
      if (a.n === 3) w.spawn(A({ n: 99 }))
    })
    expect(seen.length).toBe(10)
    w.flush()
    expect(w.query(A).size).toBe(6)
  })
  it('runs hooks once with complete entities', () => {
    const w = new World()
    const log: string[] = []
    w.onAdd(A, (e) => log.push(`add ${w.has(e, B)}`))
    w.onRemove(A, () => log.push('remove'))
    const e = w.spawn(A(), B())
    w.destroy(e)
    w.flush()
    expect(log).toEqual(['add true', 'remove'])
    expect(w.exists(e)).toBe(false)
  })
})

describe('time', () => {
  it('freezes for hit stop and then resumes', () => {
    const t = new Time()
    t.hitStop(0.05, 0)
    t._begin(0.02)
    expect(t.dt).toBe(0)
    t._begin(0.04)
    t._begin(0.02)
    expect(t.dt).toBeCloseTo(0.02)
  })
  it('keeps the longest overlapping hit stop', () => {
    const t = new Time()
    t.hitStop(0.1, 0)
    t.hitStop(0.02, 0)
    t._begin(0.05)
    t._begin(0.04)
    expect(t.dt).toBe(0)
  })
  it('does not use up slow motion while paused', () => {
    const t = new Time()
    t.slowMo(0.5, 0.2, { blendIn: 0, blendOut: 0 })
    t.pause('menu')
    for (let i = 0; i < 100; i++) t._begin(0.1)
    t.resume('menu')
    t._begin(0.1)
    expect(t.dt).toBeCloseTo(0.02)
  })
})

describe('input', () => {
  it('buffers a press and consumes it once', () => {
    const i = new Input()
    i.press('jump')
    i._begin(1, 1 / 60)
    i.release('jump')
    i._begin(1.05, 1 / 60)
    expect(i.consume('jump', 0.12)).toBe(true)
    expect(i.consume('jump', 0.12)).toBe(false)
  })
  it('expires an old press', () => {
    const i = new Input()
    i.press('jump')
    i._begin(1, 1 / 60)
    i._begin(1.5, 1 / 60)
    expect(i.consume('jump', 0.12)).toBe(false)
  })
  it('counts a tap that starts and ends between frames', () => {
    const i = new Input()
    i.setCode('Space', 1)
    i.setCode('Space', 0)
    i._begin(1, 1 / 60)
    expect(i.pressed('jump')).toBe(true)
    i._begin(1.02, 1 / 60)
    expect(i.down('jump')).toBe(false)
  })
  it('normalizes diagonal movement and blocks it in menus', () => {
    const i = new Input()
    i.setCode('KeyW', 1)
    i.setCode('KeyD', 1)
    i._begin(0, 1 / 60)
    expect(Math.hypot(i.move.x, i.move.y)).toBeCloseTo(1)
    const pop = i.pushContext('ui')
    i._begin(0.1, 1 / 60)
    expect(i.move.x).toBe(0)
    pop()
    expect(i.context).toBe('gameplay')
  })
  it('rebinds without leaving duplicates', () => {
    const i = new Input()
    i.rebind('jump', 'KeyE')
    expect(i.bindings.buttons.interact).not.toContain('KeyE')
    i.setCode('KeyE', 1)
    i._begin(0, 1 / 60)
    expect(i.pressed('jump')).toBe(true)
    expect(i.pressed('interact')).toBe(false)
  })
})

describe('game loop', () => {
  it('runs fixed steps at 60 Hz whatever the frame rate', () => {
    for (const fps of [24, 60, 144]) {
      const g = new Game({ id: 't', storage: new MemoryStorage() })
      let steps = 0
      g.system('fixed', 0, 'count', () => steps++)
      for (let i = 0; i < fps; i++) g.tick(1 / fps)
      expect(Math.abs(steps - 60)).toBeLessThanOrEqual(1)
    }
  })
  it('orders systems and removes them', () => {
    const g = new Game({ id: 't', storage: new MemoryStorage() })
    const log: string[] = []
    g.system('update', Order.update.camera, 'cam', () => log.push('cam'))
    const off = g.system('update', Order.update.anim, 'anim', () => log.push('anim'))
    g.tick(1 / 60)
    off()
    g.tick(1 / 60)
    expect(log).toEqual(['anim', 'cam', 'cam'])
  })
  it('smooths transforms between steps, including far from the origin', () => {
    const g = new Game({ id: 't', storage: new MemoryStorage() })
    const e = g.world.spawn(at(2_000_000, 0, 0))
    g.system('fixed', 0, 'move', () => (g.world.need(e, Transform).position.x += 1))
    g.tick(1 / 60)
    g.tick(1 / 120)
    const t = g.world.need(e, Transform)
    expect(t.position.x).toBe(2_000_001)
    expect(t.viewPosition.x).toBeCloseTo(2_000_000.5, 6)
  })
  it('stops the simulation while paused', () => {
    const g = new Game({ id: 't', storage: new MemoryStorage() })
    let steps = 0
    g.system('fixed', 0, 'count', () => steps++)
    g.time.pause('menu')
    g.advance(1)
    expect(steps).toBe(0)
  })
  it('explains missing modules', async () => {
    const g = new Game({ id: 't', storage: new MemoryStorage() })
    await expect(g.use({ name: 'x', needs: ['y'] })).rejects.toThrow('needs "y"')
  })
})

describe('a broken system', () => {
  const broken = () => {
    const game = new Game({ id: 'test', storage: new MemoryStorage() })
    const ran: string[] = []
    game.system('update', 0, 'broken', () => {
      throw new Error('no such thing')
    })
    game.system('update', 1, 'after', () => {
      ran.push('after')
    })
    return { game, ran }
  }

  it('stops a test at once', () => {
    expect(() => broken().game.tick(1 / 60)).toThrow('no such thing')
  })

  it('doesn’t take the rest of the game with it while someone plays', () => {
    const { game, ran } = broken()
    let frame: ((now: number) => void) | null = null
    vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => {
      frame = fn
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const heard: string[] = []
    game.events.on('game:trouble', ({ system }) => heard.push(system))
    game.start()
    for (let i = 1; i <= 10; i++) frame!(performance.now() + i * 16)
    game.stop()
    vi.unstubAllGlobals()
    expect(ran).toHaveLength(10)
    // Said a few times, not ten.
    expect(heard).toEqual(['broken', 'broken', 'broken'])
    expect(said).toHaveBeenCalledTimes(3)
    said.mockRestore()
  })
})

describe('sequence', () => {
  it('fires cues in order and finishes exactly at 1', () => {
    const log: string[] = []
    let last = 0
    const s = new Sequence()
      .at(0, () => log.push('start'))
      .during(0, 0.5, (t) => (last = t))
      .at(0.5, () => log.push('mid'))
      .finally(() => log.push('end'))
    while (!s.update(0.033));
    expect(log).toEqual(['start', 'mid', 'end'])
    expect(last).toBe(1)
  })
  it('cleans up once when cancelled', () => {
    let n = 0
    const s = new Sequence().at(1, () => {}).finally(() => n++)
    s.update(0.1)
    s.cancel()
    s.cancel()
    s.update(5)
    expect(n).toBe(1)
  })
})

describe('save', () => {
  it('round-trips, resets missing parts, and rejects corrupt slots', () => {
    const store = new MemoryStorage()
    const m = new SaveManager('g', store)
    let gold = 5
    m.register({ key: 'gold', version: 1, save: () => gold, load: (d) => (gold = d), reset: () => (gold = 0) })
    m.save('a', { place: 'here' })
    gold = 99
    expect(m.load('a')).toBe(true)
    expect(gold).toBe(5)
    let late = 7
    m.register({ key: 'late', version: 1, save: () => late, load: (d) => (late = d), reset: () => (late = 0) })
    m.load('a')
    expect(late).toBe(0)
    store.set('gf:g:save:bad', '{oops')
    expect(m.load('bad')).toBe(false)
    expect(m.list().map((x) => x.slot)).toEqual(['a'])
  })
})

describe('math', () => {
  it('springs match a finely stepped reference', () => {
    const coarse = new Spring(0, 2, 0.4)
    const fine = new Spring(0, 2, 0.4)
    coarse.target = fine.target = 1
    for (let i = 0; i < 10; i++) coarse.update(0.05)
    for (let i = 0; i < 5000; i++) fine.update(0.0001)
    expect(coarse.value).toBeCloseTo(fine.value, 6)
    expect(coarse.velocity).toBeCloseTo(fine.velocity, 5)
    for (let i = 0; i < 200; i++) coarse.update(0.05)
    expect(coarse.value).toBeCloseTo(1, 6)
  })
  it('noise is bounded, varied, and repeatable', () => {
    for (const f of [
      (x: number, y: number) => simplex2(x, y, 3),
      (x: number, y: number) => simplex3(x, y, x - y, 3),
      (x: number, y: number) => fbm2(x, y),
    ]) {
      let lo = 9
      let hi = -9
      let sum = 0
      for (let i = 0; i < 20000; i++) {
        const v = f((i % 200) * 0.137, Math.floor(i / 200) * 0.173)
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
        sum += v
      }
      expect(lo).toBeGreaterThan(-1.05)
      expect(hi).toBeLessThan(1.05)
      expect(hi - lo).toBeGreaterThan(1)
      expect(Math.abs(sum / 20000)).toBeLessThan(0.08)
    }
    expect(ridged2(1.5, 2.5)).toBe(ridged2(1.5, 2.5))
    const c = worley2(3.3, 4.4)
    expect(c.f1).toBeLessThanOrEqual(c.f2)
  })
  it('noise is continuous', () => {
    for (let i = 0; i < 2000; i++) {
      const x = i * 0.0371
      const y = i * 0.0193
      expect(Math.abs(simplex2(x, y) - simplex2(x + 1e-4, y))).toBeLessThan(0.002)
      expect(Math.abs(simplex3(x, y, 1) - simplex3(x + 1e-4, y, 1))).toBeLessThan(0.002)
    }
  })
  it('rng is uniform, seeded, and forks independently', () => {
    const r = new Rng('seed')
    let sum = 0
    for (let i = 0; i < 20000; i++) sum += r.float()
    expect(sum / 20000).toBeCloseTo(0.5, 1)
    expect(new Rng('a').float()).toBe(new Rng('a').float())
    const base = new Rng(1)
    expect(base.fork('x').float()).not.toBe(base.fork('y').float())
    let h = 0
    for (let i = 0; i < 1000; i++) h += hash01(i, 5)
    expect(h / 1000).toBeCloseTo(0.5, 1)
  })
  it('packs numbers for textures as three does', () => {
    const some = [0, -0, 1, -1, 0.1, -0.1, 1 / 3, 1e-4, -6e-5, 6.1e-5, 6e-8, 5e-8, -3e-8, 1e-9, 1023.7, -2049, 65503.9, 65504, 1e6, -1e9]
    const rng = new Rng(5)
    for (let i = 0; i < 5000; i++) some.push((rng.float() * 2 - 1) * 10 ** rng.range(-9, 6))
    const to = new Uint16Array(some.length)
    packHalf(Float32Array.from(some), 0, some.length, to)
    // Its warnings about numbers that are too large would fill the screen.
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrong = some.filter((v, i) => to[i] !== DataUtils.toHalfFloat(v))
    quiet.mockRestore()
    expect(wrong).toEqual([])
  })

  it('packs every so many places', () => {
    const to = new Uint16Array(8).fill(7)
    packHalf(Float32Array.from([9, 1, 2, 9]), 1, 2, to, 1, 4)
    expect([...to]).toEqual([7, 0x3c00, 7, 7, 7, 0x4000, 7, 7])
  })

  it('headings agree with directions', () => {
    for (let a = -3; a <= 3; a += 0.5) {
      const d = yawToDir(a)
      expect(angleDelta(yawOf(d.x, d.z), a)).toBeCloseTo(0, 6)
    }
  })
  it('evaluates curves', () => {
    expect(
      curve(
        [
          [0, 0],
          [1, 10],
        ],
        0.5,
      ),
    ).toBe(5)
    expect(
      curve(
        [
          [0, 1],
          [1, 2],
        ],
        9,
      ),
    ).toBe(2)
  })
})

describe('tunables', () => {
  it('stays live, exports changes, and reads early URL overrides', () => {
    tunablesFromQuery('?tune=t.late.x:7')
    const early = tune('t.late', { x: 1 })
    expect(early.x).toBe(7)
    const p = tune('t.run', { speed: 5, on: true })
    applyTunables({ 't.run': { speed: 9 } })
    expect(p.speed).toBe(9)
    expect(changedTunables()['t.run']).toEqual({ speed: 9 })
    expect(() => applyTunables({ 't.run': { speed: 'fast' } })).toThrow('number')
    resetTunables()
    expect(p.speed).toBe(5)
  })
})
