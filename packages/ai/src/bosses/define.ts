import type { Shape } from '@gf/physics'
import type { Mind, Temper } from '../brain/mind.ts'
import type { Behavior, Option, Script } from '../brain/script.ts'
import { checkEnemy, type EnemyDef, enemies } from '../enemies/define.ts'
import type { Boss, BossFight } from './fight.ts'

/** What brings a phase on. With several, whichever happens first. */
export interface PhaseWhen {
  /** Health at or below this share, 0..1. Health stops here until the phase has begun, so no blow is big enough to skip one. */
  hp?: number
  /** Seconds since the previous phase began. */
  time?: number
  /** This part has been broken, or all of these. */
  broken?: string | readonly string[]
  /** A story fact is true. */
  fact?: string
  /** Every other boss in the fight is down. */
  alone?: boolean
  test?: (f: BossFight, b: Boss) => boolean
}

/** A staged moment. Camera, music, and story are told how long it lasts, so they can play along. */
export interface Staging {
  seconds: number
  run?: (me: Mind, f: BossFight, b: Boss) => Script
}

export interface PhaseDef {
  id: string
  /** Shown to the player, if the game shows such things. */
  name?: string
  /** The first phase begins with the fight. Every other one needs this. */
  when?: PhaseWhen
  /** How often each attack is used. Attacks left out aren't used in this phase. Without this, all of them are. */
  attacks?: Readonly<Record<string, number>>
  /** Speeds up warnings, pauses, and recovery. 1.2 is a fifth faster. */
  haste?: number
  temper?: Partial<Temper>
  /** Changes to its behavior while the phase lasts. */
  changes?: Behavior | Record<string, Partial<Option> | null>
  /** The set piece that opens it. Nothing can hurt the boss until it's over. */
  enter?: Staging
  /** Name of the music cue. */
  music?: string
  /** Helpers that keep coming. */
  adds?: { kinds: readonly string[]; every: number; most: number; first?: number }
}

/** A piece of a boss that can be hit, and perhaps broken, on its own. */
export interface PartDef {
  id: string
  name?: string
  /** Middle of the part from the boss's feet: right, up, and back, in meters. Turns with the boss. */
  at: readonly [right: number, up: number, back: number]
  radius: number
  /** Default: twice the radius. */
  height?: number
  /** Health before it breaks. Infinity can't be broken. */
  hp: number
  /** How much of the damage also reaches the boss. 1.5 makes a weak point, 0 a shield. Default 0.6. */
  share?: number
  /** Same for balance. Default 1. */
  poise?: number
  /** When it can be hit. Default 'always'. */
  open?: 'always' | 'broken' | ((b: Boss) => boolean)
  /** Solid collision that moves with it, so it can be stood on and hidden behind. */
  solid?: Shape
  /** Breaking it throws the boss off balance for this many seconds. */
  topples?: number
  /** Seconds until it's whole again. */
  heals?: number
  onBreak?: (me: Mind, f: BossFight, b: Boss) => void
}

/** A boss: an enemy with phases, parts, an arena, and a sense of occasion. */
export interface BossDef extends EnemyDef {
  /** Shown under its name: 'Keeper of the drowned gate'. */
  title?: string
  arena: {
    radius: number
    /** Keep players inside until it's over. Default true. */
    lock?: boolean
    /** Called every time the fight begins, to raise pillars or light fires. */
    setup?: (f: BossFight) => void
  }
  phases: readonly PhaseDef[]
  parts?: readonly PartDef[]
  /** Only its parts can be hurt, not the rest of it. For giants whose middle is out of reach. */
  shell?: boolean
  /** What happens when its balance breaks. */
  break?: {
    /** Seconds it lies open. Default 4.5. */
    seconds?: number
    /** Each break makes the next one harder by this factor. Default 1.15. */
    grow?: number
    /** Attack it gets up with, to make room. */
    next?: string
  }
  /** One last all-out attack when it's nearly beaten. Used once. */
  desperation?: { hp: number; attack: string }
  /** Runs out of patience after this many seconds. */
  enrage?: { after: number; haste: number; damage: number }
  /** Played the first time only. Retries begin at once. */
  intro?: Staging
  defeat?: Staging
  /** Runs every fixed step while it lives, to pose parts and drive anything special. */
  rig?: (b: Boss, dt: number) => void
  /** Offset from the middle of the arena where it waits. */
  stand?: readonly [x: number, z: number]
}

export const bosses = new Map<string, BossDef>()

/**
 * Describe a boss. It's an enemy like any other, plus the structure of its
 * fight. Problems are reported right away, in words.
 */
export function defineBoss(def: BossDef): BossDef {
  const problems = checkBoss(def)
  if (problems.length) throw new Error(`Boss "${def.id}" has problems:\n  ${problems.join('\n  ')}`)
  bosses.set(def.id, def)
  // Also an ordinary enemy, so it can be looked up, placed, and listed like one.
  enemies.set(def.id, def)
  return def
}

export function checkBoss(def: BossDef): string[] {
  const out = checkEnemy(def)
  const known = new Set(def.attacks.map((a) => a.id))
  const parts = new Set((def.parts ?? []).map((p) => p.id))
  if (def.phases.length === 0) out.push('it needs at least one phase')
  let hp = 1
  const used = new Set<string>()
  def.phases.forEach((p, i) => {
    if (i > 0 && !p.when) out.push(`phase "${p.id}" has no \`when\`, so it never begins`)
    if (p.when?.hp !== undefined) {
      if (p.when.hp >= hp) out.push(`phase "${p.id}" begins at ${p.when.hp} health, which isn't below the phase before it (${hp})`)
      hp = p.when.hp
    }
    for (const id of [p.when?.broken ?? []].flat())
      if (!parts.has(id)) out.push(`phase "${p.id}" waits for part "${id}", which it doesn't have`)
    for (const [id, w] of Object.entries(p.attacks ?? {})) {
      if (!known.has(id)) out.push(`phase "${p.id}" uses attack "${id}", which it doesn't have`)
      if (w > 0) used.add(id)
    }
    if (p.attacks) {
      const list = def.attacks.filter((a) => (p.attacks?.[a.id] ?? 0) > 0)
      if (list.length > 0 && list.every((a) => a.range[0] > 3)) out.push(`in phase "${p.id}" nothing reaches someone standing next to it`)
      if (list.length === 1) out.push(`phase "${p.id}" has only one attack. Give it at least two, so it isn't the same thing over and over`)
    } else for (const id of known) used.add(id)
  })
  for (const a of def.attacks) {
    const chained = def.attacks.some((b) => b.next?.some((t) => t.attack === a.id))
    if (!used.has(a.id) && !a.hidden && !chained)
      out.push(`attack "${a.id}" isn't used in any phase. Add it to one, or mark it hidden if a script uses it`)
  }
  for (const [what, id] of [
    ['desperation', def.desperation?.attack],
    ['break.next', def.break?.next],
  ] as const)
    if (id !== undefined && !known.has(id)) out.push(`${what} uses attack "${id}", which it doesn't have`)
  return out
}

export function bossById(id: string): BossDef {
  const d = bosses.get(id)
  if (!d)
    throw new Error(
      `No boss named "${id}". Known: ${[...bosses.keys()].join(', ') || "none; import '@gf/ai/bosses/samples' or define one"}`,
    )
  return d
}
