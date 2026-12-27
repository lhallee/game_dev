import type { MoveMode } from '../motor.ts'
import type { Move } from '../mover.ts'
import { air } from './air.ts'
import { climb } from './climb.ts'
import { dash } from './dash.ts'
import { fly } from './fly.ts'
import { glide } from './glide.ts'
import { grapple } from './grapple.ts'
import { ground } from './ground.ts'
import { mantle } from './mantle.ts'
import { slide } from './slide.ts'
import { swim } from './swim.ts'
import { wallrun } from './wallrun.ts'

/** Held by something else: a mount, a cutscene, or ragdoll physics. */
const locked: Move = { mode: 'locked', from: [], start: () => false, step: () => {} }

/**
 * The whole movement system at a glance. Each step, the moves are offered the
 * character in this order, and the first that can begin takes over. The ones
 * that begin at a wall are offered right after moving, the rest before.
 *
 * | Move    | Begins when                                              | Ends when                               | What happens to speed                    |
 * |---------|----------------------------------------------------------|-----------------------------------------|------------------------------------------|
 * | dash    | dodge pressed, a charge left                             | 0.17 s pass, or jump or slide cuts in   | all of it points the new way             |
 * | grapple | grapple pressed with something in range                  | near the anchor, past it, or let go     | grows, and is kept on release            |
 * | fly     | flight wanted and allowed                                | no longer wanted                        | kept, fades slowly above flying speed    |
 * | swim    | water reaches the chest                                  | shallow ground, or a leap               | water drags it down to swimming speed    |
 * | mantle  | pushing into a ledge, or jumping up to one overhead      | on top, 0.1 to 0.4 s later              | comes out the far side unchanged         |
 * | climb   | pushing head-on into a wall in the air, or onto a ladder | strength runs out, top, jump, let go    | part of it becomes height                |
 * | wallrun | meeting a wall at a glancing angle in the air            | 1.7 s pass, wall ends, jump, let go     | kept, or raised to wall-running speed    |
 * | glide   | glide held while falling                                 | let go, landing                         | traded for height and back               |
 * | slide   | slide held above slide speed, or landing with it held    | too slow, let go, jump, off an edge     | burst on entry; hills and falls add more |
 * | ground  | landing                                                  | jump, or the ground drops away          | extra speed fades slowly while running   |
 * | air     | nothing underfoot                                        | landing, or any of the above            | untouched; steering only turns it        |
 *
 * Jumping isn't a mode. Ground, slide, dash, climb, wall run, swim, and grapple
 * each check for it and pass their speed along. See `jump.ts`.
 */
export const table: readonly Move[] = [dash, grapple, fly, swim, mantle, climb, wallrun, glide, slide]

export const moves: Record<MoveMode, Move> = { locked, dash, grapple, fly, swim, mantle, climb, wallrun, glide, slide, ground, air }
