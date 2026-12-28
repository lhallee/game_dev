import { at, type Entity, Game, hypot, MemoryStorage, Player, Rng, Transform, yawOf, yawToDir } from '@gf/core'
import { Motor, type MotorData, movementModule, requestMove } from '@gf/movement'
import { Layer, physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import type { Combat } from './combat.ts'
import { combatModule } from './module.ts'
import { type Move, type MoveInput, rangeOf } from './moves.ts'
import { Fighter, type FighterData, Reaction } from './state.ts'
import { Combatant, type CombatantData, type Threat } from './types.ts'

/** Who fights in a simulated duel. */
export interface Duelist {
  /** Moveset id. */
  weapon: string
  hp?: number
  poise?: number
  weight?: number
  tempo?: number
  /** Multiplies the damage it deals. */
  power?: number
  /** Movement profile. */
  profile?: string
  /** Protected the way players are, such as from being held helpless too long. */
  player?: boolean
}

/** What a policy sees and can do on each fixed step. */
export interface DuelView {
  readonly combat: Combat
  readonly rng: Rng
  readonly self: Entity
  readonly foe: Entity
  readonly me: CombatantData
  readonly them: CombatantData
  readonly fighter: FighterData
  readonly motor: MotorData
  /** Seconds since the duel began. */
  readonly time: number
  /** Gap between the two bodies, in meters. */
  readonly distance: number
  /** The foe's next blow, if one is on its way. */
  readonly threat: Threat | null
  /** 1 closes in, -1 backs away. `side` circles to the left. */
  walk(forward: number, side?: number): void
  dodge(forward: number, side?: number): void
  press(input: MoveInput): void
  hold(input: MoveInput, down: boolean): void
  attack(move: string): boolean
  guard(up: boolean): void
}

/** A way of fighting: called every fixed step before anything moves. */
export type Policy = (v: DuelView) => void

export interface DuelSide {
  hp: number
  hitsLanded: number
  hitsTaken: number
  damageDealt: number
  staggers: number
  blocks: number
  parries: number
  dodges: number
  /** Longest time without control, in seconds. */
  helpless: number
  /** How often each move was used. */
  moves: Record<string, number>
}

export interface DuelReport {
  winner: 'a' | 'b' | null
  /** Seconds until someone fell, or the limit. */
  seconds: number
  a: DuelSide
  b: DuelSide
}

/**
 * Fight a duel without drawing anything. The same arguments always give the
 * same fight. Vary `seed` to sample how a matchup usually goes.
 *
 *   const r = await simulateDuel({ weapon: 'longsword', player: true }, { weapon: 'hammer', hp: 300 }, policies.reader(), policies.foe())
 */
export async function simulateDuel(
  a: Duelist,
  b: Duelist,
  policyA: Policy,
  policyB: Policy,
  seconds = 60,
  o: { seed?: number; distance?: number } = {},
): Promise<DuelReport> {
  const { seed = 1, distance = 5 } = o
  const game = new Game({ id: 'duel', storage: new MemoryStorage() })
  // Hit stop only delays both sides equally, so leaving it out changes nothing but the clock.
  await game.use(physicsModule(), movementModule(), combatModule({ control: false, feel: false }))
  const combat = game.service('combat') as Combat
  const { world, events } = game
  game
    .service('physics')
    .addStatic({ kind: 'box', half: [40, 1, 40] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'stone' })

  const spawn = (d: Duelist, z: number, yaw: number, team: string) => {
    const { hp = 100, poise = 40, weight = 1, tempo = 1, profile = 'hero' } = d
    const e = world.spawn(
      at(0, 0, z, yaw),
      Motor({ yaw, profile }),
      Combatant({ team, hp, maxHp: hp, poise, maxPoise: poise, weight }),
      Fighter({ weapons: [d.weapon], tempo }),
    )
    if (d.player) world.add(e, Player())
    return e
  }
  const ids = [spawn(a, distance / 2, 0, 'a'), spawn(b, -distance / 2, Math.PI, 'b')]
  const powers = [a.power ?? 1, b.power ?? 1]
  combat.modifiers.push((h) => {
    const i = ids.indexOf(h.strike.attacker ?? -1)
    if (i >= 0) h.damage *= powers[i]
  })

  const sides = ids.map(
    (): DuelSide => ({
      hp: 0,
      hitsLanded: 0,
      hitsTaken: 0,
      damageDealt: 0,
      staggers: 0,
      blocks: 0,
      parries: 0,
      dodges: 0,
      helpless: 0,
      moves: {},
    }),
  )
  const sideOf = (e: Entity | null) => sides[ids.indexOf(e ?? -1)] as DuelSide | undefined
  events.on('combat:hit', (h) => {
    const on = sideOf(h.target)
    const by = sideOf(h.attacker)
    if (!on || !by) return
    if (h.result === 'blocked') on.blocks++
    else if (h.result === 'parried') on.parries++
    else if (h.result === 'dodged') on.dodges++
    else if (h.result !== 'immune') {
      on.hitsTaken++
      by.hitsLanded++
    }
    by.damageDealt += h.damage
  })
  events.on('combat:stagger', ({ entity }) => {
    const s = sideOf(entity)
    if (s) s.staggers++
  })
  events.on('combat:attack', ({ entity, move }) => {
    const s = sideOf(entity)
    if (s) s.moves[move] = (s.moves[move] ?? 0) + 1
  })

  const views = [view(combat, ids[0], ids[1], new Rng(seed * 2 + 1)), view(combat, ids[1], ids[0], new Rng(seed * 2 + 2))]
  const start = game.time.tick
  let winner: DuelReport['winner'] = null
  const limit = Math.round(seconds * 60)
  let took = limit
  for (let i = 0; i < limit; i++) {
    if (i > 10) {
      policyA(views[0])
      policyB(views[1])
    }
    game.tick(game.time.fixedDt, { draw: false })
    ids.forEach((e, n) => {
      sides[n].helpless = Math.max(sides[n].helpless, world.need(e, Reaction).helpless)
    })
    const deadA = world.need(ids[0], Combatant).dead
    const deadB = world.need(ids[1], Combatant).dead
    if (!deadA && !deadB) continue
    winner = deadA && deadB ? null : deadA ? 'b' : 'a'
    took = game.time.tick - start
    break
  }
  ids.forEach((e, n) => {
    sides[n].hp = world.need(e, Combatant).hp
  })
  game.dispose()
  return { winner, seconds: took / 60, a: sides[0], b: sides[1] }
}

const dir = new Vector3()

function view(combat: Combat, self: Entity, foe: Entity, rng: Rng): DuelView {
  const { world, time } = combat.game
  const me = world.need(self, Combatant)
  const them = world.need(foe, Combatant)
  const motor = world.need(self, Motor)
  const here = world.need(self, Transform).position
  const there = world.need(foe, Transform).position
  const heading = (forward: number, side: number) => {
    const yaw = yawOf(there.x - here.x, there.z - here.z)
    yawToDir(yaw, dir)
    const { x, z } = dir
    // Left of the way to the foe.
    return dir.set(x * forward + z * side, 0, z * forward - x * side).clampLength(0, 1)
  }
  return {
    combat,
    rng,
    self,
    foe,
    me,
    them,
    motor,
    fighter: world.need(self, Fighter),
    get time() {
      return time.tick / 60
    },
    get distance() {
      return Math.max(0, hypot(there.x - here.x, there.z - here.z) - me.radius - them.radius)
    },
    get threat() {
      return combat.threats(self)[0] ?? null
    },
    walk(forward, side = 0) {
      motor.intent.move.copy(heading(forward, side))
      motor.intent.face = yawOf(there.x - here.x, there.z - here.z)
    },
    dodge(forward, side = 0) {
      motor.intent.move.copy(heading(forward, side))
      requestMove(motor, 'dodge')
    },
    press: (input) => combat.press(self, input),
    hold: (input, down) => combat.hold(self, input, down),
    attack: (move) => combat.attack(self, move, foe),
    guard: (up) => combat.guard(self, up),
  }
}

/** Ways of fighting, from hopeless to capable. Use them to check that skill is what wins. */
export const policies = {
  idle: (): Policy => () => {},

  /** Walks up and mashes light attack. It should beat common enemies and nothing better. */
  basher: (): Policy => (v) => {
    v.walk(v.distance > 1 ? 1 : 0.2)
    if (v.distance < 2.2) v.press('light')
  },

  /** Hides behind a guard. */
  turtle: (): Policy => (v) => {
    v.walk(0)
    v.guard(true)
  },

  /**
   * Watches for telegraphs and answers them, then attacks in the opening.
   * `reaction` is in seconds; people manage about 0.25. `skill` is the chance
   * of parrying what can be parried instead of dodging it.
   */
  reader(o: { reaction?: number; skill?: number } = {}): Policy {
    const { reaction = 0.25, skill = 0.5 } = o
    let seen: string | null = null
    let since = 0
    let plan: 'parry' | 'dodge' = 'dodge'
    let up = 0
    let answered = false
    return (v) => {
      const t = v.threat
      const id = t ? `${t.attacker}:${t.move}:${v.combat.game.world.get(t.attacker, Fighter)?.attack?.step}` : null
      if (id !== seen) {
        seen = id
        since = 0
        answered = false
        plan = t?.parryable && v.rng.chance(skill) ? 'parry' : 'dodge'
      }
      since += 1 / 60
      up = Math.max(0, up - 1 / 60)
      if (up === 0) v.guard(false)
      if (t && since >= reaction && t.reach + 0.4 > v.distance) {
        const lead = plan === 'parry' ? 0.07 : 0.06
        if (t.seconds <= lead && !answered) {
          answered = true
          if (plan === 'parry') {
            v.guard(true)
            up = 0.22
          } else v.dodge(-0.5, v.rng.sign())
        } else if (!answered) {
          v.walk(-0.3)
          return
        }
        return
      }
      if (up > 0) return
      const opening = v.them.staggered > 0.3 || v.them.hitstun > 0 || v.combat.game.world.get(v.foe, Fighter)?.attack?.phase === 'recovery'
      v.walk(v.distance > 1.2 ? 1 : 0)
      if (v.them.staggered > 0.4 && v.distance < 1.8) v.press('heavy')
      else if (opening && v.distance < 2.4) v.press('light')
      // Poke once or twice when nothing is going on, then watch again.
      else if (!t && v.distance < 1.9 && (v.fighter.attack?.step ?? v.fighter.chain?.step ?? -1) < 1) v.press('light')
    }
  },

  /**
   * How an ordinary enemy fights: close in, wait for a moment, then commit to
   * a string of attacks it can't take back. Give it a moveset made with `retime`.
   */
  foe(o: { pause?: [number, number]; string?: number; moves?: string[] } = {}): Policy {
    const { pause = [0.7, 1.6], string = 0.45, moves } = o
    let wait = 0.6
    return (v) => {
      const near = v.distance < 2.4
      if (!v.fighter.attack) v.walk(v.distance > 1.6 ? 0.8 : v.distance < 0.8 ? -0.4 : 0, 0.25)
      if (v.fighter.attack) {
        const { attack } = v.fighter
        const next = attack.move.next.light
        if (next && attack.frame >= attack.move.link && attack.frame < attack.move.link + 1 && v.rng.chance(string)) v.attack(next)
        wait = v.rng.range(pause[0], pause[1])
        return
      }
      wait -= 1 / 60
      if (wait > 0 || !near || !v.combat.canAct(v.self)) return
      const set = v.combat.movesOf(v.self)
      const ids =
        moves ??
        [set.starts.ground?.light, set.starts.ground?.light, set.starts.ground?.heavy, set.starts.ground?.['heavy:forward']].filter(
          (m): m is string => m !== undefined,
        )
      const usable = ids.filter((m) => rangeOf(set.moves[m]).max >= v.distance)
      if (usable.length) v.attack(v.rng.pick(usable))
    }
  },
} as const

/** Damage per second of a chain with nobody interrupting it. For comparing weapons. */
export function chainDps(moves: Record<string, Move>, start: string): { hits: number; seconds: number; dps: number } {
  let id: string | undefined = start
  let damage = 0
  let frames = 0
  let hits = 0
  const seen = new Set<string>()
  while (id && !seen.has(id)) {
    seen.add(id)
    const m: Move = moves[id]
    for (const v of m.volumes) damage += (v.hit?.damage ?? m.hit.damage) * (v.kind === 'shot' ? v.count : 1)
    hits++
    id = m.next.light && !seen.has(m.next.light) ? m.next.light : undefined
    frames += id ? m.link : m.windup + m.active + m.recovery
  }
  return { hits, seconds: frames / 60, dps: damage / (frames / 60) }
}
