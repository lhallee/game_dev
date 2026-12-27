import {
  type Combat,
  Combatant,
  type CombatantData,
  type CombatService,
  combatModule,
  Fighter,
  type HitEvent,
  type HitSpec,
  type PendingHit,
  type Strike,
} from '@gf/combat'
import { at, type Entity, Game, MemoryStorage, Order, Player, Transform } from '@gf/core'
import { Motor, movementModule } from '@gf/movement'
import { destructionModule, Layer, physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import { spellbook } from '../src/book/index.ts'
import { Caster, type CasterData, type MagicOptions, magicModule, type SpellDef } from '../src/index.ts'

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
      const d = Math.hypot(t.position.x - p.x, t.position.z - p.z) - c.radius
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

/** Open ground with everything real except the picture: physics, buildings that break, movement, and combat. */
export async function realWorld() {
  const game = new Game({ id: 'magic-real', storage: new MemoryStorage() })
  await game.use(
    physicsModule(),
    destructionModule(),
    movementModule(),
    combatModule({ control: false, feel: false }),
    magicModule({ climate: { windX: 0, windZ: 0, dryness: 0.4 } }),
  )
  game
    .service('physics')
    .addStatic({ kind: 'box', half: [150, 1, 150] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'grass' })
  const magic = game.service('magic')
  const spawn = (x: number, z: number, team: string, hp = 5000): Entity =>
    game.world.spawn(
      at(x, 0, z),
      Motor(),
      Combatant({ team, hp, maxHp: hp }),
      Fighter({ weapons: ['longsword'] }),
      Caster({ spells: spellbook.map((s) => s.id), mana: 1e4, maxMana: 1e4 }),
    )
  const hero = spawn(0, 0, 'hero')
  game.advance(0.3)
  return {
    game,
    magic,
    hero,
    spawn,
    combat: game.service('combat') as Combat,
    c: (e: Entity) => game.world.need(e, Combatant),
    pos: (e: Entity) => game.world.need(e, Transform).position as Vector3,
  }
}
export type RealWorld = Awaited<ReturnType<typeof realWorld>>
