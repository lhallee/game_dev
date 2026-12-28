import { Combatant } from '@gf/combat'
import { Fighter } from '@gf/combat/state'
import { type ComponentInit, defineComponent, type Element, type Entity, Name, at as place } from '@gf/core'
import { Caster } from '@gf/magic/types'
import { LockTarget, Motor } from '@gf/movement'
import type { Vector3 } from 'three'
import { type AttackDef, checkAttack } from '../attacks/def.ts'
import type { Mind, Role, Temper } from '../brain/mind.ts'
import { type Behavior, mix, type Option } from '../brain/script.ts'
import type { Ability } from '../nav/grid.ts'
import type { SensesDef } from '../senses/types.ts'
import type { Ai } from '../service.ts'
import type { Squad } from '../squad/squad.ts'

/** A way of fighting: what a preset such as `presets.brute()` returns. */
export interface Style {
  behavior: Behavior
  temper: Partial<Temper>
  role: Role
}

/** How it enters the world, for effects and animation. */
export type Entrance = 'none' | 'rise' | 'drop' | 'fade' | 'burst'

/** Everything about one kind of enemy. A new enemy is one of these, in one file. */
export interface EnemyDef {
  id: string
  name: string
  /** One line for designers and the bestiary: what it does and how to beat it. */
  about: string
  /** Character or creature to draw, by its id in `@gf/anim`. */
  look: string
  scale?: number
  /** Default 'foes'. */
  team?: string
  hp: number
  /** Balance. Default 30. A blow takes at least a fifth of it to make it flinch. */
  poise?: number
  /** Body size in meters. */
  radius: number
  height: number
  weight?: number
  /**
   * Size of the capsule that does the walking, when it isn't the size of the
   * body. A giant walks on a small one between its legs. Nobody can see that
   * one, so nobody bumps into it: give the limbs `solid` shapes instead.
   */
  walks?: { radius: number; height: number }
  /** Movement profile: 'human', 'heavy', 'giant', 'beast', 'flyer', or one of the game's own. */
  moves: string
  /** Multiplies its speed. */
  speed?: number
  /** Movesets it carries, for `step.move`. */
  weapons?: string[]
  spells?: string[]
  style: Style
  /** Adjust the style: options to add or replace, and ids set to null to drop. */
  changes?: Behavior | Record<string, Partial<Option> | null>
  temper?: Partial<Temper>
  role?: Role
  senses?: Partial<SensesDef>
  ability?: Partial<Ability>
  attacks: readonly AttackDef[]
  /** Damage multiplier per element: 0 immune, 0.5 resistant, 1.5 weak. */
  affinity?: Partial<Record<Element, number>>
  roam?: number
  leash?: number
  fears?: readonly string[]
  hunts?: readonly string[]
  /** Loot table, experience, and level, for `@gf/rpg`. */
  loot?: string
  xp?: number
  level?: number
  /** How much of a handful one is, for encounter budgets. An ordinary soldier is 1. */
  threat?: number
  /** What it says or which sounds it makes, by line: `{ spotted: ['There!'] }`. */
  barks?: Readonly<Record<string, readonly string[]>>
  /** How it sounds, by the id of a voice in `@gf/audio`: 'boar', 'wolf', 'stone'. */
  voice?: string
  /** Blows never interrupt it, only losing its balance does. Bosses are always like this. */
  steady?: boolean
  /** Extra components for each one, such as an `Explosive`. Called once per enemy. */
  components?: () => ComponentInit<any>[]
  spawn?: Entrance
  death?: 'fall' | 'burst' | 'dissolve' | 'crumble'
  tags?: readonly string[]
}

export const enemies = new Map<string, EnemyDef>()

/**
 * Describe an enemy. Everything it needs is in here, and mistakes are reported
 * right away.
 *
 *   defineEnemy({
 *     id: 'raider', name: 'Raider', about: 'Quick cuts, then out of reach.',
 *     look: 'raider', hp: 60, radius: 0.35, height: 1.75, moves: 'human',
 *     style: presets.skirmisher(),
 *     attacks: [{ id: 'cut', range: [0, 1.6], steps: [step.strike({ area: area.cone(2.2, 100), windup: 0.45, answer: 'parry', hit: { damage: 9 } })] }],
 *   })
 */
export function defineEnemy(def: EnemyDef): EnemyDef {
  const problems = checkEnemy(def)
  if (problems.length) throw new Error(`Enemy "${def.id}" has problems:\n  ${problems.join('\n  ')}`)
  enemies.set(def.id, def)
  return def
}

export function checkEnemy(def: EnemyDef): string[] {
  const out: string[] = []
  if (!(def.hp > 0)) out.push(`hp is ${def.hp}; give it some`)
  if (def.attacks.length === 0 && def.style.role !== 'support') out.push('it has no attacks, so it can only stand there')
  const ids = new Set(def.attacks.map((a) => a.id))
  if (ids.size !== def.attacks.length) out.push('two attacks share an id')
  for (const a of def.attacks) out.push(...checkAttack(a, (id) => ids.has(id)))
  if (def.attacks.length > 0 && def.attacks.every((a) => a.range[0] > 3))
    out.push('every attack needs distance, so standing next to it is always safe. Give it one with a range starting at 0')
  return out
}

export function enemyById(id: string): EnemyDef {
  const d = enemies.get(id)
  if (!d)
    throw new Error(
      `No enemy named "${id}". Known: ${[...enemies.keys()].join(', ') || "none; import '@gf/ai/enemies/samples' or define one"}`,
    )
  return d
}

/**
 * Marks an entity as an enemy of some kind, so loot, quests, and the bestiary
 * know what it was. Bosses carry it too. `kind` is the id of its definition:
 * `enemies.get(kind) ?? bosses.get(kind)`. `voice` is empty if it has none.
 */
export const Enemy = defineComponent('Enemy', () => ({ kind: '', level: 1, summoned: false, voice: '' }))

export interface SpawnOptions {
  yaw?: number
  level?: number
  team?: string
  squad?: Squad | string
  role?: Role
  how?: Entrance
  /** Points to patrol. */
  route?: Vector3[]
  /** Keep it within a circle. */
  bounds?: { at: Vector3; radius: number }
  /** Attack this one right away. */
  target?: Entity
  /** Multiplies its health, for tougher versions. */
  health?: number
  /** Last changes before it starts thinking. */
  setup?: (me: Mind) => void
}

/** Lowest height in meters that every standing swing reaches. */
const HITTABLE = 1.25

/** @internal Called by `ai.spawn`. */
export function spawnEnemy(ai: Ai, def: EnemyDef, at: Vector3, o: SpawnOptions): Entity {
  const { world, events } = ai.game
  const level = o.level ?? def.level ?? 1
  const hp = def.hp * (o.health ?? 1)
  const e = world.spawn(
    place(at.x, at.y, at.z, o.yaw ?? 0),
    Name({ name: def.name }),
    Motor({
      profile: def.moves,
      radius: def.walks?.radius ?? def.radius,
      height: def.walks?.height ?? def.height,
      bodyHeight: def.walks?.height ?? def.height,
      bumps: !def.walks,
      yaw: o.yaw ?? 0,
      speedScale: def.speed ?? 1,
    }),
    Combatant({
      team: o.team ?? def.team ?? 'foes',
      hp,
      maxHp: hp,
      poise: def.poise ?? 30,
      maxPoise: def.poise ?? 30,
      radius: def.radius,
      // Weapons swing at chest height, so whatever is shorter can still be hit up here.
      height: Math.max(def.height, HITTABLE),
      weight: def.weight ?? Math.max(0.6, (def.radius / 0.35) ** 2),
      affinity: { ...def.affinity },
    }),
    Enemy({ kind: def.id, level, summoned: false, voice: def.voice ?? '' }),
    // What walks on a small round base is much bigger than that to a camera.
    ...(def.walks ? [LockTarget({ height: def.height / 2, half: def.height / 2 })] : []),
    ...(def.components?.() ?? []),
  )
  if (def.weapons?.length) world.add(e, Fighter({ weapons: [...def.weapons] }))
  if (def.spells?.length) world.add(e, Caster({ spells: [...def.spells] }))
  const { changes } = def
  const me = ai.add(e, {
    kind: def.id,
    behavior: changes ? mix(def.style.behavior, changes) : def.style.behavior,
    temper: { ...def.style.temper, ...def.temper },
    role: o.role ?? def.role ?? def.style.role,
    senses: def.senses,
    ability: { radius: def.walks?.radius ?? def.radius, ...def.ability },
    attacks: def.attacks,
    roam: def.roam,
    leash: def.leash,
    fears: def.fears,
    hunts: def.hunts,
  })
  me.steady = def.steady ?? false
  if (o.squad) (typeof o.squad === 'string' ? ai.squads.named(o.squad) : o.squad).add(me)
  if (o.route) me.note('route', o.route)
  if (o.bounds) me.bounds = o.bounds
  if (o.target !== undefined) {
    const t = ai.crowd.get(o.target)
    if (t) ai.perception.tell(me, o.target, t.t.position)
  }
  o.setup?.(me)
  events.emit('ai:spawn', { entity: e, kind: def.id, how: o.how ?? def.spawn ?? 'none' })
  return e
}
