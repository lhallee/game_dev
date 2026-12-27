// These parts of combat hold only data, so using them doesn't load physics.
import { Fighter as Attacker, Reaction, rules } from '@gf/combat/state'
import { statusRules } from '@gf/combat/status'
import { Combatant, type CombatService, hitSpec } from '@gf/combat/types'
import { type Element, type Entity, type Game, type GameModule, Order, Player, Transform } from '@gf/core'
import { Actor } from '@gf/story'
import { Vector3 } from 'three'
import type { Body, Character } from './character.ts'
import { type Blow, damageRules, type Fighter, lifestealOf, workOutDamage } from './damage.ts'
import { foeAtLevel } from './foes.ts'
import { Rpg, type RpgOptions } from './rpg.ts'
import { StatSheet } from './stats.ts'
import { type ReactionDef, Statuses } from './status.ts'

export interface RpgModuleOptions extends RpgOptions {
  /** Which character an entity is. By default the player is the hero, and party members are found by their `Actor` id. */
  characterOf?: (e: Entity, game: Game) => string | null
}

/** What `game.service('rpg')` returns: the progression, plus its ties to entities in the world. */
export type RpgService = Rpg & {
  /** The character an entity is, or null for everyone else. */
  characterOf(e: Entity): Character | null
  /** The entity a character is, if it's in the world. */
  entityOf(character: string): Entity | null
  /** Stats of anyone in the world. Those without a character get plain ones, so statuses can still change them. */
  sheetOf(e: Entity): StatSheet
  statusesOf(e: Entity): Statuses
  /** Make an enemy stronger or weaker by giving it a level. Uses the numbers from `defineFoe` with the id in its `Actor`. */
  setLevel(e: Entity, level: number): void
}

/** Someone without a character: enemies, animals, breakable things. */
interface Other {
  sheet: StatSheet
  statuses: Statuses
  /** Null for its own level. */
  level: number | null
  /** Damage it deals compared to its own level. */
  dealt: number
}

/** What differs from the usual starting values for enemies and bystanders, so moves and spells do exactly what they say. */
const plain: Record<string, number> = { critChance: 0 }

/**
 * Levels, items, skills, statuses, and difficulty, working together with combat,
 * movement, and magic when those are installed.
 *
 *   await game.use(storyModule({ content }), rpgModule({ difficulty: 'hard' }))
 */
export function rpgModule(options: RpgModuleOptions = {}): GameModule {
  return {
    name: 'rpg',
    needs: ['story'],
    init(game) {
      const { world, events } = game
      const rpg = new Rpg(game.service('story'), options) as RpgService
      const combat = game.maybe('combat')
      const bound = new Map<Entity, Character>()
      const others = new Map<Entity, Other>()
      const plainStats = Object.fromEntries(
        Object.entries(rpg.stats).map(([k, d]) => [k, { ...d, base: plain[k] ?? d.base, perLevel: undefined }]),
      )

      const characterId = (e: Entity): string | null => {
        if (options.characterOf) return options.characterOf(e, game)
        if (world.has(e, Player)) return 'you'
        const id = world.get(e, Actor)?.id
        return id !== undefined && rpg.characters.has(id) ? id : null
      }
      const bind = (e: Entity) => {
        if (!world.has(e, Combatant)) return
        const id = characterId(e)
        const c = id === null ? undefined : rpg.characters.get(id)
        if (!c) {
          const level = world.get(e, Actor)?.level ?? null
          if (level !== null && (others.get(e)?.level ?? null) === null) rpg.setLevel(e, level)
          return
        }
        if (bound.get(e) === c) return
        const share = c.body.hp / c.body.maxHp
        bound.set(e, c)
        others.delete(e)
        c._inhabit(new EntityBody(game, rpg, e, c.sheet, combat))
        const body = world.need(e, Combatant)
        fit(game, e, c)
        // Arrive as healthy as the character was, which matters after loading a save.
        body.hp = body.maxHp * share
      }
      const release = (e: Entity) => {
        const c = bound.get(e)
        bound.delete(e)
        others.delete(e)
        if (!c) return
        const { hp } = c.body
        c._inhabit(null)
        c.body.restore(hp)
      }
      const extra = (e: Entity) => {
        let o = others.get(e)
        if (!o) {
          const sheet = new StatSheet(plainStats)
          const statuses = new Statuses(rpg.statusRules, new EntityBody(game, rpg, e, sheet, combat))
          others.set(e, (o = { sheet, statuses, level: null, dealt: 1 }))
          sheet.onChange(() => fitPace(game, e, sheet))
        }
        return o
      }

      Object.assign(rpg, {
        characterOf: (e: Entity) => bound.get(e) ?? null,
        entityOf: (id: string) => {
          for (const [e, c] of bound) if (c.id === id && world.exists(e)) return e
          return null
        },
        sheetOf: (e: Entity) => bound.get(e)?.sheet ?? extra(e).sheet,
        statusesOf: (e: Entity) => bound.get(e)?.statuses ?? extra(e).statuses,
        setLevel: (e: Entity, level: number) => {
          const c = world.get(e, Combatant)
          if (!c) throw new Error(`Entity ${e} has no Combatant, so a level would change nothing. Add one first.`)
          const o = extra(e)
          const own = rpg.story.content.find('foe', world.get(e, Actor)?.id ?? '') ?? {
            id: '',
            name: '',
            level: 1,
            hp: 1,
            damage: 1,
            every: 1,
            xp: 0,
          }
          const k = foeAtLevel(own, level).hpScale / foeAtLevel(own, o.level ?? own.level).hpScale
          o.level = level
          o.dealt = foeAtLevel(own, level).damageScale
          c.maxHp *= k
          c.hp *= k
        },
      } satisfies Omit<RpgService, keyof Rpg>)
      game.provide('rpg', rpg)

      // --- bodies ---
      world.onAdd(Combatant, bind)
      world.onAdd(Player, bind)
      world.onAdd(Actor, bind)
      world.onRemove(Combatant, release)
      events.on('rpg:party', ({ character, change }) => {
        if (change === 'joined') world.each([Combatant, Actor], (e) => bind(e))
        else for (const [e, c] of [...bound]) if (c.id === character) release(e)
      })
      events.on('rpg:stats', ({ character }) => {
        const e = rpg.entityOf(character)
        if (e !== null) fit(game, e, rpg.character(character))
      })

      // --- combat ---
      if (combat) {
        for (const s of rpg.statusRules.statuses.values()) statusRules.set(s.id, { seconds: s.seconds, decay: s.decay ?? 12 })
        combat.addStatus = (e, status, amount, source = null) => {
          const c = world.get(e, Combatant)
          if (!c || c.dead || c.protected || amount <= 0) return
          rpg.statusesOf(e).add(status, amount, source)
        }
        const plainHeal = combat.heal.bind(combat)
        combat.heal = (e, amount, source) => plainHeal(e, amount * rpg.sheetOf(e).get('healing'), source)
        connectDamage(game, rpg, combat, others)
        events.on('combat:status', ({ entity, status, active }) => {
          if (!active) rpg.statusesOf(entity)._ended(status)
        })
        // Just before combat counts statuses down, so the last beat of a burn isn't lost.
        game.system('fixed', Order.fixed.logic + 80, 'rpg statuses', (dt) => {
          for (const [e, o] of others) {
            if (!world.exists(e)) others.delete(e)
            else o.statuses.tick(dt)
          }
        })
        events.on('combat:guard', ({ entity, up }) => {
          const r = up && bound.has(entity) ? world.get(entity, Reaction) : undefined
          if (r) r.parryWindow *= rpg.difficulty.now.parryWindow
        })
      }
      // The story gives out experience when it hears of a death. The last blow comes just before that.
      events.on('combat:hit', ({ target, result }) => {
        if (result === 'killed') rpg.nextLevel = others.get(target)?.level ?? null
      })
      events.on('story:respawn', ({ why }) => {
        const e = rpg.entityOf('you')
        if (why !== 'fell' || e === null) return
        rpg.hero.statuses.clear()
        combat?.restore(e)
        const caster = casterOf(game, e)
        if (caster) caster.mana = caster.maxMana
      })

      let steps = 0
      game.system('fixed', Order.fixed.logic + 10, 'rpg', (dt) => {
        if (steps === 0 && !combat && game.maybe('combat'))
          throw new Error('Install combatModule() before rpgModule(). Otherwise blows ignore stats, gear, and difficulty.')
        rpg.tick(dt)
        speedUpCooldowns(game, bound, dt)
        // Legs, weapons, and magic may be added to a body after its character moved in.
        if (steps++ % 15 === 0) for (const [e, c] of bound) if (partsOf(game, e).some((p) => !shares.has(p))) fit(game, e, c)
      })

      const tellAi = () => {
        const ai = (game as unknown as { maybe(name: string): { difficulty?: Record<string, number> } | undefined }).maybe('ai')
        const d = rpg.difficulty.now
        if (ai?.difficulty)
          Object.assign(ai.difficulty, {
            aggression: d.aggression,
            reaction: 1 / d.aggression,
            attackers: Math.max(0.5, d.aggression),
            skill: d.aggression,
          })
      }
      events.on('rpg:difficulty', tellAi)
      events.on('game:start', tellAi)
    },
  }
}

/** A character's body when it's an entity. Everything that touches health goes through combat. */
class EntityBody implements Body {
  readonly driven = true
  readonly sheet: StatSheet
  private readonly game: Game
  private readonly rpg: Rpg
  private readonly entity: Entity
  private readonly combat: CombatService | undefined
  constructor(game: Game, rpg: Rpg, entity: Entity, sheet: StatSheet, combat: CombatService | undefined) {
    this.game = game
    this.rpg = rpg
    this.entity = entity
    this.sheet = sheet
    this.combat = combat
  }
  private get data() {
    return this.game.world.need(this.entity, Combatant)
  }
  get map() {
    return this.data.status
  }
  get hp() {
    return this.data.hp
  }
  get maxHp() {
    return this.data.maxHp
  }
  heal(amount: number) {
    this.combat?.heal(this.entity, amount, null)
  }
  hurt(amount: number, element: Element, status: string, poise: number, source: number | null) {
    this.strike(this.entity, hitSpec({ ...quiet, damage: amount, element, poise, tags: ['status', status] }), source)
  }
  private strike(e: Entity, spec: ReturnType<typeof hitSpec>, source: number | null) {
    const at = this.game.world.get(e, Transform)?.position
    if (!at) return
    const from = source !== null && this.game.world.exists(source) ? source : null
    this.combat?.strike(e, spec, { attacker: from, at: at.clone().setY(at.y + 1), direction: new Vector3(0, -1, 0) })
  }
  stop(seconds: number) {
    // Those who are hard to unbalance shake it off sooner.
    this.combat?.stagger(this.entity, seconds * Math.min(1, 60 / Math.max(1, this.data.maxPoise)))
  }
  react(r: ReactionDef, source: number | null) {
    const { game, entity } = this
    const at = game.world.get(entity, Transform)?.position
    if (!at) return
    const spec = hitSpec({
      ...quiet,
      damage: r.damage ?? 0,
      element: r.element ?? 'physical',
      poise: r.poise ?? 0,
      hitStop: 0.06,
      shake: 0.2,
      tags: ['status', 'reaction', r.id],
    })
    game.events.emit('rpg:reaction', {
      reaction: r.id,
      name: this.rpg.story.say(`reaction.${r.id}.name`, r.name),
      entity,
      at: at.clone(),
      radius: r.radius ?? 0,
      element: spec.element,
    })
    if (r.radius && source !== null && game.world.exists(source))
      this.combat?.strikeArea(at, r.radius, spec, { attacker: source, falloff: 0.4 })
    else if (r.damage || r.poise) this.strike(entity, spec, source)
    if (r.stops) this.stop(r.stops)
  }
  announce(status: string, active: boolean) {
    this.game.events.emit('combat:status', { entity: this.entity, status, active })
  }
  restore(hp: number) {
    this.data.hp = hp
  }
}
const quiet = { poise: 0, knockback: 0, launch: 0, hitStop: 0, shake: 0, blockable: false, parryable: false, dodgeable: false } as const

/** Stats, equipment, statuses, and difficulty change every blow on its way in. */
function connectDamage(game: Game, rpg: RpgService, combat: CombatService, others: Map<Entity, Other>) {
  const levelOf = (e: Entity) => others.get(e)?.level ?? rpg.story.content.find('foe', game.world.get(e, Actor)?.id ?? '')?.level ?? 1
  const fighter = (e: Entity): Fighter => {
    const c = rpg.characterOf(e)
    return { sheet: rpg.sheetOf(e), statuses: rpg.statusesOf(e), level: c ? c.level : levelOf(e) }
  }
  combat.modifiers.push((hit) => {
    // What a spell costs its caster is exactly what it says.
    if (hit.spec.tags.includes('cost')) return
    const { attacker } = hit.strike
    const { element, tags } = hit.spec
    // A blow to one part of a boss, passed on to the rest of it. Whoever swung has been counted already.
    const passed = tags.includes('through')
    const by = attacker === null ? {} : passed ? { level: fighter(attacker).level } : fighter(attacker)
    const on = fighter(hit.target)
    const powered = passed || (attacker !== null && tags.includes('spell') && casterOf(game, attacker) !== undefined)
    const blow: Blow = { damage: hit.damage, element, tags, critical: hit.critical, powered }
    const r = workOutDamage(blow, by, on, passed ? 1 : rpg.story.dice.float())
    let { damage } = r
    const d = rpg.difficulty.now
    if (passed) {
      // Difficulty has been counted too.
    } else if (attacker !== null && rpg.characterOf(attacker)) damage *= d.damageDealt
    else {
      if (attacker !== null) damage *= others.get(attacker)?.dealt ?? 1
      if (rpg.characterOf(hit.target)) damage *= d.damageTaken
    }
    // A raised guard does its own work, so shields are for what gets past it.
    if (!hit.guarded) damage = on.statuses?.absorb(damage) ?? damage
    hit.critical = r.critical
    // Combat multiplies critical hits by its own rule afterward, and the sheet has already done that.
    hit.damage = r.critical ? damage / rules.critical : damage
  })
  game.events.on('combat:hit', ({ target, attacker, damage, spec, result }) => {
    if ((result !== 'hit' && result !== 'killed') || spec.tags.includes('cost')) return
    if (!spec.tags.includes('status')) rpg.statusesOf(target).struck(damage)
    const c = attacker === null || attacker === target ? null : rpg.characterOf(attacker)
    if (!c || spec.tags.includes('status') || spec.tags.includes('through')) return
    const back = lifestealOf(c.sheet, damage)
    if (back > 0) c.body.heal(back)
    c.masteries.practice([...spec.tags, spec.element, ...c.equipment.tagsOf('main')], Math.min(damage, 60) * 0.5)
    if (spec.tags.includes('melee')) c.equipment.use('main')
  })
  // Armor wears down with the blows it takes.
  game.events.on('combat:hit', ({ target, damage, spec, result }) => {
    const c = damage > 0 && (result === 'hit' || result === 'blocked') ? rpg.characterOf(target) : null
    if (!c || spec.tags.includes('cost') || spec.tags.includes('status')) return
    for (const { slot } of c.equipment.all()) if (slot !== 'main') c.equipment.use(slot)
  })
}

/** Give an entity what its character's stats say. */
function fit(game: Game, e: Entity, c: Character) {
  const body = game.world.get(e, Combatant)
  if (!body) return
  const max = c.sheet.get('maxHp')
  if (max !== body.maxHp) {
    // Keep the same share of health, so putting on armor neither heals nor hurts.
    body.hp = Math.max(body.dead ? 0 : 1, (body.hp / body.maxHp) * max)
    body.maxHp = max
  }
  body.maxPoise = c.sheet.get('poise')
  body.poise = Math.min(body.poise, body.maxPoise)
  fitPace(game, e, c.sheet)
  arm(game, e, c)
  const caster = casterOf(game, e)
  if (!caster) return
  const mana = c.sheet.get('maxMana')
  caster.mana = Math.min(mana, caster.mana + Math.max(0, mana - caster.maxMana))
  caster.maxMana = mana
  caster.regen = c.sheet.get('manaRegen')
  scale(caster, 'power', c.sheet.get('spellPower') / damageRules.power)
  teachSpells(caster, c)
}

/** Fight with whatever is in hand. Without a weapon, they use what they came with. */
function arm(game: Game, e: Entity, c: Character) {
  const f = game.world.get(e, Attacker)
  if (!f) return
  const { content } = game.service('story')
  const held = c.equipment.all().flatMap(({ stack }) => content.get('item', stack.item).moveset ?? [])
  const own = bare.get(f)
  if (held.length && !own) bare.set(f, f.weapons)
  if (!held.length) bare.delete(f)
  const next = held.length ? held : own
  if (!next || next.join() === f.weapons.join()) return
  f.weapons = next
  f.weapon = Math.min(f.weapon, next.length - 1)
}
const bare = new WeakMap<object, string[]>()

/** Add what the character has learned to its spell list, and take back only what this added before. */
function teachSpells(caster: CasterLike, c: Character) {
  const mine = lessons.get(caster) ?? { spells: new Set<string>(), upgrades: new Map<string, string[]>() }
  lessons.set(caster, mine)
  const known = new Set(c.unlocked('spell'))
  for (const s of mine.spells) {
    if (known.has(s)) continue
    mine.spells.delete(s)
    caster.spells.splice(caster.spells.indexOf(s), 1)
  }
  for (const s of known) {
    if (caster.spells.includes(s)) continue
    mine.spells.add(s)
    caster.spells.push(s)
  }
  for (const [spell, list] of mine.upgrades) {
    const left = [...(caster.upgrades.get(spell) ?? [])]
    for (const u of list) if (left.includes(u)) left.splice(left.indexOf(u), 1)
    if (left.length) caster.upgrades.set(spell, left)
    else caster.upgrades.delete(spell)
  }
  mine.upgrades = c.upgrades('spell')
  for (const [spell, list] of mine.upgrades) caster.upgrades.set(spell, [...(caster.upgrades.get(spell) ?? []), ...list])
}
const lessons = new WeakMap<object, { spells: Set<string>; upgrades: Map<string, string[]> }>()

/** What each component's numbers have been multiplied by so far. */
const shares = new WeakMap<object, Record<string, number>>()
/** Multiply a number on a component. Terrain, exhaustion, and AI change these too, so this only undoes and redoes its own part. */
function scale<K extends string>(on: Record<K, number> | undefined, key: K, by: number) {
  if (!on) return
  const mine = shares.get(on) ?? {}
  shares.set(on, mine)
  on[key] *= by / (mine[key] ?? 1)
  mine[key] = by
}
function fitPace(game: Game, e: Entity, sheet: StatSheet) {
  if (!game.world.exists(e)) return
  const { Motor, Fighter } = game.world.inspect(e) as { Motor?: { speedScale: number }; Fighter?: { tempo: number } }
  scale(Motor, 'speedScale', sheet.get('moveSpeed'))
  scale(Fighter, 'tempo', sheet.get('attackSpeed'))
}
/** The components that stats change. */
function partsOf(game: Game, e: Entity): object[] {
  const { Motor, Fighter, Caster } = game.world.inspect(e) as Record<string, object | undefined>
  return [Motor, Fighter, Caster].filter((p) => p !== undefined)
}

/** Read by name, so this works with any component that has these fields and doesn't depend on the magic package. */
interface CasterLike {
  spells: string[]
  power: number
  mana: number
  maxMana: number
  regen: number
  cooldowns: Map<string, number>
  upgrades: Map<string, string[]>
}
const casterOf = (game: Game, e: Entity) => game.world.inspect(e).Caster as CasterLike | undefined

function speedUpCooldowns(game: Game, bound: Map<Entity, Character>, dt: number) {
  for (const [e, c] of bound) {
    const k = c.sheet.get('cooldown')
    if (k === 1 || !game.world.exists(e)) continue
    const waits = casterOf(game, e)?.cooldowns
    if (!waits) continue
    // Magic takes off dt by itself. This adds what's missing, or gives some back.
    for (const [spell, left] of waits) waits.set(spell, Math.max(0, left - dt * (1 / k - 1)))
  }
}

declare module '@gf/core' {
  interface ServiceMap {
    rpg: RpgService
  }
  interface GameEvents {
    /** Two statuses met: lightning on someone soaked, fire on someone frozen. */
    'rpg:reaction': { reaction: string; name: string; entity: Entity; at: Vector3; radius: number; element: Element }
  }
}
