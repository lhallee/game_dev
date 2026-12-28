import { Combatant, type CombatantData, type CombatService, type HitEvent, type HitSpec, type PendingHit, type Strike } from '@gf/combat'
import { at, type Entity, Game, hypot, MemoryStorage, Order, Player, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  Caster,
  type CasterData,
  castTime,
  combineUpgrades,
  defineSpell,
  GreatTree,
  type Magic,
  type MagicOptions,
  magicModule,
  type SpellDef,
  upgrades,
  waiveCosts,
} from './index.ts'

/**
 * For tests of a game's own spells. This checks a whole book:
 *
 *     import { spellRules } from '@gf/magic/testing'
 *     import { spells } from '../src/spells.ts'
 *
 *     spellRules(spells)
 *
 * `testWorld` is the headless world it uses, for tests of one spell's own promises.
 */

/** The rules of combat, reduced to what spells need, so these tests don't depend on how fights are tuned. */
export class PlainCombat
  implements
    Pick<CombatService, 'hostile' | 'strike' | 'strikeArea' | 'near' | 'attack' | 'canAct' | 'guard' | 'heal' | 'addStatus' | 'modifiers'>
{
  readonly modifiers: ((hit: PendingHit) => void)[] = []
  readonly hits: HitEvent[] = []
  private readonly game: Game
  constructor(game: Game) {
    this.game = game
  }
  hostile(a: Entity, b: Entity) {
    const x = this.game.world.get(a, Combatant)
    const y = this.game.world.get(b, Combatant)
    return !!x && !!y && a !== b && x.team !== y.team
  }
  strike(target: Entity, spec: HitSpec, from: Strike): HitEvent | null {
    const c = this.game.world.get(target, Combatant)
    if (!c || c.dead) return null
    const hit: PendingHit = { target, strike: from, spec, damage: spec.damage, poise: spec.poise, critical: false }
    for (const m of this.modifiers) m(hit)
    c.hp -= hit.damage
    c.poise -= hit.poise
    for (const s of spec.status) this.addStatus(target, s.name, s.amount)
    const h: HitEvent = {
      target,
      attacker: from.attacker,
      spec,
      result: c.hp <= 0 ? 'killed' : 'hit',
      damage: hit.damage,
      at: from.at,
      direction: from.direction,
      critical: false,
    }
    this.hits.push(h)
    this.game.events.emit('combat:hit', h)
    if (c.hp <= 0) {
      c.dead = true
      this.game.events.emit('combat:death', { entity: target, killer: from.attacker, spec })
    } else if (c.poise <= 0) {
      c.poise = c.maxPoise
      this.game.events.emit('combat:stagger', { entity: target, attacker: from.attacker })
    }
    return h
  }
  strikeArea(center: Vector3, radius: number, spec: HitSpec, o: { attacker: Entity | null }) {
    return this.near(center, radius, (e) => o.attacker === null || this.hostile(o.attacker, e))
      .map((e) => this.strike(e, spec, { attacker: o.attacker, at: center, direction: new Vector3(0, 0, -1) }))
      .filter((h) => h !== null)
  }
  near(p: Vector3, radius: number, accept: (e: Entity) => boolean = () => true) {
    const out: [number, Entity][] = []
    this.game.world.each([Combatant, Transform], (e, c, t) => {
      const d = hypot(t.position.x - p.x, t.position.z - p.z) - c.radius
      if (!c.dead && d < radius && Math.abs(t.position.y + c.height / 2 - p.y) < radius + c.height && accept(e)) out.push([d, e])
    })
    return out.sort((a, b) => a[0] - b[0]).map((x) => x[1])
  }
  attack() {
    return false
  }
  canAct(e: Entity) {
    return !this.game.world.get(e, Combatant)?.dead
  }
  guard() {}
  heal(e: Entity, amount: number) {
    const c = this.game.world.get(e, Combatant)
    if (c) c.hp = Math.min(c.maxHp, c.hp + amount)
  }
  addStatus(e: Entity, status: string, amount: number) {
    const c = this.game.world.get(e, Combatant)
    const s = c?.status.get(status) ?? { amount: 0, active: 0 }
    s.amount += amount
    c?.status.set(status, s)
  }
}

export interface TestWorld {
  game: Game
  combat: PlainCombat
  hero: Entity
  foe(x: number, z: number, o?: Partial<CombatantData>): Entity
  mage(x: number, z: number, team?: string): Entity
  at(e: Entity): Vector3
  data(e: Entity): CombatantData
  /** Damage dealt by spells themselves, without what burning ground adds afterward. */
  dealt(e: Entity): number
}

/** A flat plane with a hero at the origin facing -Z. */
export async function testWorld(spells: SpellDef[] = [], o: MagicOptions & { caster?: Partial<CasterData> } = {}): Promise<TestWorld> {
  const game = new Game({ id: 'magic-test', storage: new MemoryStorage() })
  const combat = new PlainCombat(game)
  game.provide('combat', combat as unknown as CombatService)
  await game.use(magicModule({ bare: true, spells, climate: { windX: 0, windZ: 0, dryness: 0.4 }, ...o }))
  const magic = game.service('magic')
  const mage = (x: number, z: number, team = 'foes') =>
    game.world.spawn(
      at(x, 0, z),
      Combatant({ team, hp: 200, maxHp: 200 }),
      Caster({ spells: [...magic.book.keys()], mana: 1000, maxMana: 1000, ...o.caster }),
    )
  const hero = mage(0, 0, 'heroes')
  game.world.add(hero, Player())
  // Nobody moves by themselves here; this only gives knockback something to act on.
  game.system('fixed', Order.fixed.movement, 'test:move', (dt) => {
    game.world.each([Motor, Transform], (_e, m, t) => {
      if (m.drive) {
        m.velocity.copy(m.drive.velocity)
        m.drive.left -= dt
        if (m.drive.left <= 0) m.drive = null
      }
      t.position.addScaledVector(m.velocity, dt)
    })
  })
  return {
    game,
    combat,
    hero,
    mage,
    foe: (x, z, c = {}) => game.world.spawn(at(x, 0, z), Combatant({ team: 'foes', hp: 200, maxHp: 200, ...c })),
    at: (e) => (game.world.need(e, Transform).position as Vector3).clone(),
    data: (e) => game.world.need(e, Combatant),
    dealt: (e) =>
      combat.hits
        .filter((h) => h.target === e && h.spec.tags.includes('spell') && !h.spec.tags.includes('linger'))
        .reduce((sum, h) => sum + h.damage, 0),
  }
}

/** Advance until something holds, or time runs out. Says whether it held. */
export function until(game: Game, seconds: number, holds: () => boolean): boolean {
  for (let t = 0; t < seconds && !holds(); t += 0.25) game.advance(0.25)
  return holds()
}

/** Raised in time, forever: whatever is thrown at it goes back. */
const mirror = defineSpell({
  id: 'test-mirror',
  name: 'Mirror',
  element: 'physical',
  school: 'arcane',
  tier: 1,
  about: 'Always raised just in time.',
  cost: {},
  style: { kind: 'instant' },
  aim: { at: 'self' },
  timing: { gather: 0, recover: 0 },
  circle: false,
  deliver: [{ kind: 'ward', radius: 1.7, seconds: 60, perfect: 60, strength: 1e6 }],
})

const PLENTY = 1e9
/** Seconds from pressing until it has gone off, holding for as long as it asks. */
const wait = (s: SpellDef) => castTime(s) + 0.2
/** Nobody is casting, nothing is about to happen, and nothing cast is still around. */
const quiet = (m: Magic) => m.casts.size + m.timeline.size + m.constructs.length === 0

/**
 * Registers the tests every spell should pass, whoever wrote it. Pass the
 * whole book, because spells may refer to each other.
 *
 * - Anything thrown comes back from a ward that was raised in time.
 * - It works with every upgrade at once, and with a heart of another element.
 * - It can be broken at any moment, and tidies up: nothing goes on, and the sky clears.
 * - It plays out the same way twice. `Math.random` fails this.
 * - A thousand casts leave nothing behind.
 * - It runs without combat, physics, movement, or a renderer.
 *
 * `setup` runs once magic is installed, before anything is cast. Provide the
 * services and resources your spells need there. Resources nobody registers
 * are free.
 */
export function spellRules(spells: SpellDef[], setup?: (game: Game) => void | Promise<void>) {
  const each = spells.map((s) => [s.id, s] as const)
  /** Seconds the longest-lived of them goes on for. */
  const longest = Math.max(0, ...spells.flatMap((s) => (s.deliver ?? []).map((d) => ('seconds' in d ? Number(d.seconds) || 0 : 0))))

  const ready = async (game: Game) => {
    await setup?.(game)
    const magic = game.service('magic')
    waiveCosts(magic, spells)
    return magic
  }
  const open = async (extra: SpellDef[] = [], caster: Partial<CasterData> = {}) => {
    const w = await testWorld([...spells, ...extra], { caster: { mana: PLENTY, maxMana: PLENTY, ...caster } })
    // Some spells cost health, and some don't care who called them down.
    w.data(w.hero).hp = w.data(w.hero).maxHp = PLENTY
    return { ...w, magic: await ready(w.game), caster: w.game.world.need(w.hero, Caster) }
  }
  const cast = ({ game, at, hero }: TestWorld, s: SpellDef, point: Vector3, target?: Entity) => {
    const direction = point.clone().setY(1.1).sub(at(hero).setY(1.1)).normalize()
    return game.service('magic').cast(hero, s.id, { point, direction, target })
  }

  // These play hours of game time. A busy machine can take a while.
  describe('every spell', { timeout: 60_000 }, () => {
    // Rain that falls at random may miss the ward altogether.
    const thrown = each.filter(([, s]) =>
      s.deliver?.some((d) => d.kind === 'bolt' || d.kind === 'beam' || (d.kind === 'rain' && (d.seek ?? 0) > 0)),
    )
    if (thrown.length)
      it.each(thrown)('%s can be sent back by a ward raised in time', async (_id, s) => {
        const w = await open([mirror])
        const foe = w.mage(0, -Math.min(16, (s.aim.reach ?? s.aim.radius ?? 20) * 0.8))
        w.data(foe).hp = w.data(foe).maxHp = PLENTY
        w.magic.cast(foe, mirror.id, { direction: new Vector3(0, 0, 1) })
        w.game.advance(0.1)
        expect(cast(w, s, w.at(foe), foe), s.id).toBe(true)
        let turned = 0
        w.game.events.on('magic:reflect', (r) => void (turned += r.entity === foe ? 1 : 0))
        w.game.advance(wait(s))
        w.magic.release(w.hero)
        w.game.advance(6)
        expect(turned, `${s.id} never met the ward`).toBeGreaterThan(0)
        const back = w.combat.hits.filter((h) => h.target === w.hero && h.attacker === foe && h.spec.tags.includes(s.id))
        expect(back.length, `${s.id} should come back and hit whoever cast it`).toBeGreaterThan(0)
      })

    it.each(each)('%s works with every upgrade at once', async (_id, s) => {
      const w = await open()
      for (let i = 0; i < 4; i++) w.data(w.foe(i * 2 - 3, -13)).hp = PLENTY
      const suited = [...upgrades.values()].filter((u) => !u.suits || u.suits(s)).map((u) => u.id)
      // Hearts replace each other, so take one of them and everything else.
      const hearts = suited.filter((id) => id.startsWith('heart-of-'))
      for (const heart of [null, ...hearts.slice(0, 1)]) {
        w.caster.upgrades.set(s.id, [...suited.filter((id) => !hearts.includes(id)), ...(heart ? [heart] : [])])
        w.caster.cooldowns.clear()
        expect(cast(w, s, new Vector3(0, 0, -13)), s.id).toBe(true)
        const running = w.magic.casts.get(w.hero)
        if (heart) expect(running?.element).toBe(heart.slice('heart-of-'.length))
        w.game.advance(wait(s) + 1)
        w.magic.release(w.hero)
        until(w.game, 26 + longest * 3, () => quiet(w.magic))
        expect(
          w.magic.constructs.map((x) => x.kind),
          `${s.id} never ends`,
        ).toEqual([])
      }
      expect(combineUpgrades(suited, s).cost).toBeGreaterThan(0)
    })

    it.each(each)('%s can be broken at any moment', async (_id, s) => {
      const w = await open()
      w.data(w.foe(0, -13)).hp = PLENTY
      const before = w.caster.mana
      for (const share of [0.02, 0.3, 0.6, 0.95, 1.05]) {
        w.caster.cooldowns.clear()
        expect(cast(w, s, new Vector3(0, 0, -13)), `${s.id} at ${share}`).toBe(true)
        w.game.advance(castTime(s) * share)
        w.magic.interrupt(w.hero)
        // Once it has gone off there is nothing left to break, only a moment to recover.
        expect(['recover', undefined], `${s.id} at ${share}`).toContain(w.magic.casts.get(w.hero)?.phase)
        w.game.advance(1.6 + (s.timing.recover ?? 0))
      }
      until(w.game, 18 + longest, () => quiet(w.magic) && w.magic.stage.sky.active === 0)
      expect(
        w.magic.constructs.map((x) => x.kind),
        `${s.id} goes on after it was broken`,
      ).toEqual([])
      expect(w.caster.mana).toBeLessThanOrEqual(before)
      // The light comes back even when nobody finishes.
      expect(w.magic.stage.sky.active, `${s.id} left the sky changed`).toBe(0)
    })

    it('plays out the same way every time', async () => {
      const play = async () => {
        const w = await open()
        const foes = [-6, -2, 2, 6].map((x) => w.foe(x, -14, { hp: PLENTY, maxHp: PLENTY }))
        for (const s of spells) {
          w.caster.cooldowns.clear()
          cast(w, s, new Vector3(0, 0, -14))
          w.game.advance(wait(s))
          w.magic.release(w.hero)
          w.game.advance(1.4)
          w.game.world.need(w.hero, Transform).position.set(0, 0, 0)
        }
        return foes.map((f) => [w.data(f).hp, w.at(f).x, w.at(f).z])
      }
      expect(await play(), 'the same casts ended differently. Use `cast.rng`, never Math.random').toEqual(await play())
    })

    it('leaves nothing behind after a thousand of them', async () => {
      const w = await open([], { regen: 0 })
      const { game, hero, magic, caster } = w
      const foes = [-5, 0, 5].map((x) => w.foe(x, -14, { hp: PLENTY, maxHp: PLENTY }))
      let casts = 0
      for (let i = 0; i < 1000; i++) {
        const s = spells[i % spells.length]
        caster.cooldowns.clear()
        magic.interrupt(hero)
        for (let k = 0; k < 100 && magic.why(hero, s.id); k++) game.advance(0.1)
        if (cast(w, s, new Vector3((i % 7) - 3, 0, -14))) casts++
        // Some go off, some are let go early, and most are broken by the next one. Every spell takes each turn.
        const turn = (i + Math.floor(i / spells.length)) % 6
        game.advance(turn === 0 ? wait(s) : turn === 3 ? castTime(s) * 0.5 : 0.1)
        magic.release(hero)
        if (i % 40 !== 0) continue
        for (const [n, f] of foes.entries()) game.world.need(f, Transform).position.set(n * 5 - 5, 0, -14)
        game.world.need(hero, Transform).position.set(0, 0, 0)
      }
      expect(casts, 'some of a thousand casts were refused').toBe(1000)
      magic.interrupt(hero)
      game.advance(75 + longest)
      expect(magic.constructs.length).toBe(0)
      expect(magic.casts.size + magic.imbued.size + magic.timeline.size).toBe(0)
      expect(magic.stage.sky.active).toBe(0)
      expect(magic.forces.size).toBe(0)
      // Bridges stay until they're burned or outnumbered, and so does what they show.
      expect(magic.grown.filter((g) => !(g instanceof GreatTree)).length).toBeLessThanOrEqual(3)
      expect(magic.grown.length).toBeLessThanOrEqual(3 + 2 + 18)
      expect(
        magic.vfx.active.length,
        'effects are still playing. Give them `seconds`, or end them with a phase: cast.until(fx, "release")',
      ).toBeLessThanOrEqual(6)
      magic.clear()
      expect(magic.grown.length).toBe(0)
    }, 240_000)

    it('leaves the world alone when nothing but the core is installed', async () => {
      const game = new Game({ id: 'magic-alone', storage: new MemoryStorage() })
      await game.use(magicModule({ spells }))
      const magic = await ready(game)
      const hero = game.world.spawn(at(0, 0, 0), Caster({ spells: spells.map((s) => s.id), mana: PLENTY, maxMana: PLENTY }))
      for (const s of spells) {
        expect(magic.cast(hero, s.id, { point: new Vector3(0, 0, -12), direction: new Vector3(0, 0, -1) }), s.id).toBe(true)
        game.advance(wait(s))
        magic.release(hero)
        game.advance(1.5 + (s.timing.recover ?? 0))
        magic.interrupt(hero)
      }
      game.advance(20 + longest)
      expect(magic.constructs.length).toBe(0)
    })
  })
}
