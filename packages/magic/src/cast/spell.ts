import type { Element } from '@gf/core'
import type { Cue } from '../stage/cue.ts'
import type { Cast } from './cast.ts'
import type { Delivery } from './deliver.ts'
import type { Magic } from './service.ts'

export interface SpellCost {
  mana?: number
  /** Extra mana per second while channeling. The spell ends when it runs out. */
  manaPerSecond?: number
  /** Seconds before it can be cast again. */
  cooldown?: number
  /** How many casts can be stored. Each comes back after `cooldown` seconds. */
  charges?: number
  health?: number
  /** Anything registered with `magic.resource`, by name. */
  other?: Record<string, number>
}

export type CastStyle =
  /** Press, and it happens. */
  | { kind: 'instant' }
  /** Grows smoothly while held, from `least` (a share of full power) to full over `seconds`. */
  | { kind: 'grow'; seconds: number; least?: number }
  /** Held through stages, in seconds each. Let go to cast at the stage reached. */
  | { kind: 'charge'; stages: number[] }
  /**
   * A long casting that builds stage by stage and goes off by itself at the
   * end. Letting go early casts a weaker version, once the first stage is done.
   */
  | { kind: 'ritual'; stages: number[] }
  /** Keeps going while held, up to `seconds`. */
  | { kind: 'channel'; seconds: number }

export interface AimStyle {
  /**
   * `self` happens around the caster. `direction` flies out from the hand.
   * `ground` lands on a chosen spot. `target` locks on to someone.
   * `line` runs from where the casting began to where it was released.
   */
  at: 'self' | 'direction' | 'ground' | 'target' | 'line'
  /** Meters. */
  reach?: number
  /** Size of the area it affects, for the preview and for AI. */
  radius?: number
  /** Keeps following the aim after release: beams, storms, anything steered. */
  steer?: boolean
}

export interface CastTiming {
  /** Seconds of buildup before anything can happen. */
  gather: number
  /** The held breath just before release. */
  hold?: number
  /** Seconds after release before the caster can cast again. */
  recover?: number
}

export interface CastMovement {
  /** Walking speed while casting, as a share of normal. 0 roots the caster. Default 0.75. */
  speed?: number
  /** Whether it can be started in the air. Default true. */
  air?: boolean
  /** Rise and float during the casting, in m/s. */
  hover?: number
  /** Turn to face the aim. Default true. */
  face?: boolean
  /** A dodge or dash cancels the casting. Default true. */
  dodgeCancels?: boolean
}

/** What AI needs to know to use a spell sensibly. */
export interface SpellHints {
  use: 'attack' | 'area' | 'escape' | 'guard' | 'support' | 'control' | 'flavor'
  /** Distance to the target it works best at, in meters. */
  range: [min: number, max: number]
  /** Seconds to hold before letting go, for held spells. */
  hold?: number
  /** Fewest enemies in the area that make it worth casting. */
  crowd?: number
}

export type SpellPhase = 'gather' | 'hold' | 'release' | 'channel' | 'end'

/**
 * A spell. Most of it is data, so tools, menus, AI, and upgrades can read it.
 * Functions in `on` handle whatever data can't say.
 */
export interface SpellDef {
  /** Kebab-case. */
  id: string
  name: string
  element: Element
  /** Decides the rune circle, pose, and sound. See `schools`. */
  school: string
  /** 1 is quick and cheap, 2 changes a fight, 3 changes the map. */
  tier: 1 | 2 | 3
  /** One line for menus. */
  about: string
  tags?: string[]
  cost: SpellCost
  style: CastStyle
  aim: AimStyle
  timing: CastTiming
  moving?: CastMovement
  /** What breaks the casting: any solid hit, only losing balance, or nothing. Default `stagger`. */
  interrupt?: 'hit' | 'stagger' | 'never'
  /** Animation clips by phase. Schools provide defaults. */
  pose?: Partial<Record<SpellPhase, string>>
  /** Seconds of the caster's gestures and lights, sounds, camera, and time, by phase. */
  stage?: Partial<Record<SpellPhase, Cue[]>>
  /** Show the school's rune circle while casting. `false` for quick spells. */
  circle?: false | { at?: 'feet' | 'hand' | 'aim'; size?: number }
  /** What happens on release, in order. */
  deliver?: Delivery[]
  hints?: SpellHints
  /**
   * Make what the spell will need ahead of time: build meshes, register shapes
   * (see `shapesReady`). It runs once while the game loads, only with a
   * renderer, and only in games whose book has this spell.
   */
  prepare?(magic: Magic): void | Promise<void>
  on?: {
    gather?(cast: Cast): void
    /** A stage of a charge or ritual completed. The first is 1. */
    stage?(cast: Cast, stage: number): void
    hold?(cast: Cast): void
    release?(cast: Cast): void
    /** Every fixed step while channeling. */
    channel?(cast: Cast, dt: number): void
    /** Every fixed step from start to end. */
    tick?(cast: Cast, dt: number): void
    /** The casting is over. `cast.interrupted` says how. */
    end?(cast: Cast): void
  }
}

/** Check a spell and return it. Mistakes are reported now, not in the middle of a fight. */
export function defineSpell(s: SpellDef): SpellDef {
  const fail = (why: string): never => {
    throw new Error(`Spell "${s.id}": ${why}`)
  }
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(s.id)) fail('ids are kebab-case, like "storm-needle".')
  if (s.timing.gather < 0) fail(`gather is ${s.timing.gather}. Use 0 or more seconds.`)
  if ('stages' in s.style && (s.style.stages.length === 0 || s.style.stages.some((t) => t <= 0)))
    fail(`"${s.style.kind}" needs at least one stage, each longer than 0 seconds.`)
  if ('seconds' in s.style && s.style.seconds <= 0) fail(`"${s.style.kind}" needs seconds above 0.`)
  if (s.aim.at !== 'self' && !s.aim.reach) fail(`aim "${s.aim.at}" needs a reach in meters.`)
  if ((s.cost.charges ?? 1) > 1 && !s.cost.cooldown) fail('charges need a cooldown to refill them.')
  if (s.cost.manaPerSecond && s.style.kind !== 'channel') fail('manaPerSecond only applies to channeled spells.')
  if (!s.deliver?.length && !s.on?.release && !s.on?.channel && !s.on?.gather)
    fail('it does nothing. Give it `deliver`, or a function in `on`.')
  return s
}

/** Total seconds of a full casting, from the press to being free again. */
export function castTime(s: SpellDef): number {
  const { style, timing } = s
  const held = 'stages' in style ? style.stages.reduce((a, b) => a + b, 0) : 'seconds' in style ? style.seconds : 0
  return timing.gather + held + (timing.hold ?? 0) + (timing.recover ?? 0.25)
}

/** Every spell among a module's exports, alone or in lists. For tools and tests that are handed a game's files. */
export function spellsIn(exports: Record<string, unknown>): SpellDef[] {
  const found = new Map<string, SpellDef>()
  for (const x of Object.values(exports).flat()) if (isSpell(x)) found.set(x.id, x)
  return [...found.values()]
}
const isSpell = (x: unknown): x is SpellDef =>
  typeof x === 'object' && x !== null && ['id', 'school', 'tier', 'cost', 'style', 'aim', 'timing'].every((k) => k in x)

/** Make everything these spells cost besides mana free, unless the game has said what it is. For tools and tests. */
export function waiveCosts(magic: Magic, spells: SpellDef[]) {
  for (const s of spells)
    for (const name of Object.keys(s.cost.other ?? {}))
      if (!magic.resources.has(name)) magic.resource(name, { has: () => true, spend() {} })
}
