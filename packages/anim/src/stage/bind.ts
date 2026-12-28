import { clamp, type Entity, type Game, Player } from '@gf/core'
import type { MoveEvent } from '@gf/movement'
import { Vector3 } from 'three'
import { holdOf, type SwingShape } from '../clip/swing.ts'
import { placeOf } from '../play/carry.ts'
import type { Entrance, Performer, ReactionKind } from '../play/performer.ts'
import { type Body, FEELINGS, nerves, type Stage } from './stage.ts'

/**
 * What the body needs to know from each event. Combat, magic, and the AI all
 * declare more than this; written out here, none of them has to be installed.
 */
interface Heard {
  move: MoveEvent
  'combat:attack': {
    entity: Entity
    move: string
    anim: string
    timing: { windup: number; active: number; recovery: number }
    target: Entity | null
    weapon: string
    volumes: readonly SwingShape[]
  }
  'combat:phase': { entity: Entity; phase: 'windup' | 'active' | 'recovery' }
  'combat:attackEnd': { entity: Entity; cancelled: boolean }
  'combat:charge': { entity: Entity; holding: boolean }
  'combat:hit': { target: Entity; attacker: Entity | null; result: string; damage: number; direction: Vector3; critical: boolean }
  'combat:reaction': { entity: Entity; kind: ReactionKind; direction: Vector3; seconds: number }
  'combat:death': { entity: Entity; killer: Entity | null }
  'combat:guard': { entity: Entity; up: boolean }
  'combat:freeze': { entity: Entity; seconds: number }
  'combat:lockOn': { entity: Entity; target: Entity | null }
  'combat:weapon': { entity: Entity; weapon: string }
  'combat:clang': { entity: Entity }
  'ai:act': { entity: Entity; act: string | null; seconds: number }
  'ai:mood': { entity: Entity; mood: string; from: string; target: Entity | null }
  'ai:attack': { entity: Entity; target: Entity | null }
  'ai:bark': { entity: Entity; line: string; to: Entity | null }
  'ai:spawn': { entity: Entity; how: string }
  'magic:cast': { entity: Entity }
  'magic:end': { entity: Entity }
}

/** Turn what happens in the game into what bodies do. */
export function bind(game: Game, stage: Stage) {
  const { events } = game
  const on = <K extends keyof Heard>(name: K, fn: (e: Heard[K]) => void) => events.on(name as never, fn as never)
  const cast = (e: Entity | null, fn: (p: Performer, b: Body) => void) => {
    const b = e === null ? undefined : stage.bodies.get(e)
    if (b?.performer) fn(b.performer, b)
  }

  on('move', ({ entity, kind, speed }) => {
    if (kind !== 'step') cast(entity, (p) => p.moved(kind, speed))
  })

  // --- combat ---
  on('combat:attack', (a) =>
    cast(a.entity, (p, b) => {
      b.fought = 0
      if (a.target !== null) b.foe = a.target
      p.attack({ anim: a.anim, name: `${a.weapon}/${a.move}`, timing: a.timing, volumes: a.volumes })
      // Shots go up and down with the aim. Swings hit at a fixed height, so they are drawn at it.
      if (a.volumes.some((x) => x.kind === 'shot')) {
        const from = p.socket('chest', new Vector3())
        const to = new Vector3()
        if (a.target !== null && stage.head(a.target, to)) p.aimAt(to.sub(from).normalize())
      }
    }),
  )
  on('combat:phase', ({ entity, phase }) => cast(entity, (p) => p.phase(phase)))
  on('combat:attackEnd', ({ entity, cancelled }) =>
    cast(entity, (p, b) => {
      p.attackEnded(cancelled)
      if (!b.casting) p.aimAt(null)
    }),
  )
  on('combat:charge', ({ entity, holding }) => cast(entity, (p) => p.charge(holding)))
  on('combat:hit', ({ target, attacker, result, damage, direction, critical }) => {
    cast(attacker, (_, b) => {
      b.fought = 0
      b.foe = target
    })
    cast(target, (p, b) => {
      b.fought = 0
      if (attacker !== null) b.foe = attacker
      const hard = clamp(damage / 40, 0.15, 1)
      if (result === 'hit' || result === 'killed') {
        const k = nerves.flash * (0.6 + 0.4 * hard)
        if (game.world.has(target, Player)) p.flash(1, 0.36, 0.28, k * 0.7, 0.16)
        else p.flash(1, critical ? 0.8 : 0.94, critical ? 0.45 : 0.86, k, critical ? 0.16 : 0.11)
        // Only shows while the blow is held.
        p.freeze(0, 0.012 + 0.03 * hard)
      } else if (result === 'blocked') {
        p.jolt(0.5 + hard * 0.6, direction)
        p.freeze(0, 0.012)
      } else if (result === 'parried') p.play('parry', { fade: 0.02, from: 0.06, out: 0.2 })
    })
  })
  on('combat:reaction', ({ entity, kind, direction, seconds }) =>
    cast(entity, (p) => {
      // Some bodies are hurt by a blow and carry on regardless.
      const c = stage.condition(entity)
      if (kind === 'flinch' && c && c.hitstun <= 0 && c.staggered <= 0) p.jolt(0.7, direction)
      else p.react(kind, direction, seconds)
    }),
  )
  on('combat:freeze', ({ entity, seconds }) => cast(entity, (p) => p.freeze(seconds, 0)))
  on('combat:death', ({ entity, killer }) =>
    cast(entity, (p, b) => {
      b.dead = true
      const from = killer === null ? null : stage.bodies.get(killer)?.was
      p.die(from ? new Vector3().subVectors(b.was, from).setY(0).normalize() : null, b.ending ?? 'fall')
      p.glance(null)
      p.lookAt(null)
      p.aimAt(null)
    }),
  )
  on('combat:guard', ({ entity, up }) =>
    cast(entity, (p, b) => {
      if (up) b.fought = 0
      p.guard(up)
    }),
  )
  on('combat:lockOn', ({ entity, target }) => {
    const b = stage.bodies.get(entity)
    if (b) b.locked = target
  })
  on('combat:weapon', ({ entity, weapon }) =>
    cast(entity, (p, b) => {
      b.calm = 0
      p.play(placeOf(holdOf(weapon)) === 'hip' ? 'draw' : 'draw-back', { layer: 'upper', fade: 0.05, out: 0.2 })
    }),
  )
  on('combat:clang', ({ entity }) => cast(entity, (p) => p.jolt(0.45, null)))

  // --- minds ---
  on('ai:act', ({ entity, act, seconds }) => cast(entity, (p) => stage.busy(entity, p.act(act, seconds))))
  on('ai:attack', ({ entity, target }) =>
    cast(entity, (_, b) => {
      b.fought = 0
      b.foe = target
    }),
  )
  on('ai:mood', ({ entity, mood, target }) => {
    const b = stage.bodies.get(entity)
    if (!b) return
    b.mood = mood
    if (target !== null) b.foe = target
    else if (mood === 'calm') b.foe = null
    // Whoever is alarmed and has nothing to fight with is afraid.
    const armed = b.arms !== '' && b.arms !== 'unarmed'
    b.performer?.feel(mood === 'alert' && !armed ? 'afraid' : (FEELINGS[mood] ?? 'neutral'))
  })
  on('ai:bark', ({ entity, line }) => cast(entity, (p) => p.say(line, 0.7)))
  on('ai:spawn', ({ entity, how }) => cast(entity, (p) => p.enter(how as Entrance)))

  // --- magic ---
  const casting = ({ entity }: { entity: Entity }) => {
    const b = stage.bodies.get(entity)
    if (b) b.casting = true
  }
  on('magic:cast', (e) => {
    casting(e)
    const b = stage.bodies.get(e.entity)
    if (b) b.fought = Math.min(b.fought, nerves.ready - 1.5)
  })
  on('magic:end', casting)
}
