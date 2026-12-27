import type { Mind } from './mind.ts'

/**
 * A script is a generator that plays out over time. `yield` waits for the next
 * step and `yield 0.5` waits half a second. `yield*` runs another script and
 * gives back whether it worked.
 *
 *   function* punish(me: Mind): Script {
 *     if (!(yield* me.closeTo(2))) return false
 *     yield* me.attack('thrust')
 *     yield* me.backOff(4)
 *   }
 *
 * A script can be stopped at any `yield`. Put cleanup in `finally`.
 */
export type Script = Generator<number | undefined, boolean | void, void>

/**
 * One thing a character might do. At every thought the brain picks the best
 * option that is possible, then plays its script.
 */
export interface Option {
  id: string
  /** Is this possible right now? */
  when?: (me: Mind) => boolean
  /** How good an idea it is. The highest wins. As a rule: 1 idle, 10 maneuver, 30 attack, 60 seize a chance, 90 save yourself. */
  score: number | ((me: Mind) => number)
  /** May cut short any option with lower urgency. 0 for choices, 1 for reactions, 2 for being knocked about, 3 for scripted moments. */
  urgency?: number
  /** Filler such as circling or wandering: any better idea may replace it at once. Other options play to the end. */
  loose?: boolean
  /** Seconds before it can be chosen again. A pair picks a random time between the two. */
  cooldown?: number | [min: number, max: number]
  run: (me: Mind) => Script
}

/** A list of options. Combine and adjust lists with `mix`. */
export type Behavior = readonly Option[]

/**
 * Combine behaviors. Later options replace earlier ones with the same id, and
 * `null` removes one.
 *
 *   mix(duelist(), [taunt], { 'back-off': null })
 */
export function mix(...parts: (Behavior | Record<string, Partial<Option> | null>)[]): Behavior {
  const out = new Map<string, Option>()
  for (const part of parts) {
    if (Array.isArray(part)) for (const o of part as Behavior) out.set(o.id, o)
    else
      for (const [id, change] of Object.entries(part as Record<string, Partial<Option> | null>)) {
        if (change === null) out.delete(id)
        else {
          const base = out.get(id)
          if (!base && !change.run) throw new Error(`mix() changes option "${id}", which isn't in the behaviors before it`)
          out.set(id, { ...(base as Option), ...change, id })
        }
      }
  }
  return [...out.values()]
}
