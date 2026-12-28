import type { V3 } from '../clip/posing.ts'
import type { SocketName } from '../rig/skeleton.ts'

/** What someone holds while they do something, and how. */
export interface ToolDef {
  /** A prop by name, or several to choose from: 'broom', ['crate', 'sack']. With a slash it's a weapon, by type and style: 'hammer/square'. */
  thing: string | readonly string[]
  /** The version of it, for props that come in several. */
  variant?: string
  /**
   * Where on the body it goes, as a socket. Default `handR`. In `hands` it's carried in front with both arms, and from
   * `hangL` and `hangR` it hangs straight down by its handle.
   */
  in?: SocketName
  /** The point of the thing that sits in the hand, or between both. In meters from its origin, after `turn` and `scale`. */
  grip?: V3
  /** Degrees to turn it first. In a hand, +Y runs out between thumb and finger the way a blade does. */
  turn?: V3
  /** Its size next to how it's usually made. */
  scale?: number
  /** Meters from end to end of the head and shaft, for weapons. */
  length?: number
}

/**
 * Tools by the clip they're for, so that nobody sweeps with empty hands. Add
 * one for a clip of your own, or give a job another tool:
 *
 *   tools.set('dig', { thing: 'hoe', grip: [0, 1.1, 0] })
 */
// Long tools lean back as props, as if against a wall. Turning them by nine degrees stands them up straight.
export const tools = new Map<string, ToolDef>([
  ['sweep', { thing: 'broom', grip: [0, 1.22, 0], turn: [-9, 0, 2] }],
  ['dig', { thing: 'shovel', grip: [0, 1.16, 0], turn: [-9, 0, 2] }],
  ['chop', { thing: 'axe/hatchet', length: 0.86, grip: [0, 0.2, 0] }],
  ['hammer', { thing: 'hammer/square', length: 0.56, scale: 0.55 }],
  ['stir', { thing: 'ladle', grip: [0, 0.62, 0] }],
  ['carry', { thing: ['crate', 'sack', 'basket', 'bundle'], in: 'hands', scale: 0.5, grip: [0, 0.12, 0.1] }],
  ['gather', { thing: 'basket', in: 'hangL', scale: 0.62, grip: [0, 0.29, 0] }],
  ['drink', { thing: 'mug', grip: [0, 0.065, -0.05] }],
  ['eat', { thing: 'bread', scale: 0.55, grip: [0, 0.03, 0] }],
  ['read', { thing: 'book', variant: 'open', in: 'hands', turn: [22, 0, 0] }],
])
