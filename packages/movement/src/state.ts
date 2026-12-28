import { defineComponent, type Entity } from '@gf/core'
import { Quaternion, Vector3 } from 'three'

/** A climb onto a ledge, planned when it starts. World coordinates. */
export interface LedgePlan {
  from: Vector3
  to: Vector3
  /** Level direction over the ledge. */
  direction: Vector3
  /** Height above the feet at the start. */
  height: number
  seconds: number
  /** A low wall crossed at full speed, not a ledge pulled up onto. */
  vault: boolean
  exitSpeed: number
}

/**
 * What the motor remembers between steps. Added automatically next to
 * `Motor`. Read it for HUD elements and animation; only the motor writes it.
 */
export interface MoveStateData {
  /** Seconds since last standing on something. */
  airTime: number
  /** Fastest fall since leaving the ground, in m/s. */
  fallSpeed: number
  /** In a jump whose button may still be released early, the height it began at, and the least it must reach. */
  jumping: boolean
  jumpFrom: number
  jumpTap: number
  airJumps: number
  /** Dash charges. Fractions show recharge progress. */
  dashes: number
  airDashes: number
  dashDirection: Vector3
  dashExit: number
  /** The dash is a grounded tumble or step instead of a burst. */
  rolling: boolean
  /** Seconds until sliding gives a speed boost again. */
  slideCooldown: number
  crouching: boolean
  /** Fall speed carried into a slide by the landing that started it. */
  landing: number
  /** Seconds since touching a wall, which way it faced, and how fast the body was going just before. */
  wallTime: number
  wallNormal: Vector3
  wallVelocity: Vector3
  wallSurface: string
  /** The wall is a loose object. */
  wallLoose: boolean
  /** Seconds of climbing left before reaching the ground again. */
  climbLeft: number
  climbSpeed: number
  /** Climbing something made for it, such as a ladder. */
  ladder: boolean
  /** Normal of the last wall climbed or run along, so one wall can't be used forever. */
  lastWall: Vector3
  /** -1 with the wall on the left, 1 with it on the right. */
  wallSide: number
  ledge: LedgePlan | null
  /** The moving air that carries the glider right now. */
  air: Vector3
  ropeLength: number
  grappleCooldown: number
  /** Which way the stick pointed last step, to notice flicks. */
  lastWish: Vector3
  /** Seconds of boosted air steering left, and degrees of it left this airtime. */
  flick: number
  redirect: number
  /** Steps taken. Even numbers are the left foot; the fraction is progress to the next. */
  stride: number
  lastStep: number
  /** Seconds of steady running, for automatic sprint. */
  running: number
  /** The moving thing underfoot, and where it was when last seen. */
  platform: Entity | null
  platformPosition: Vector3
  platformRotation: Quaternion
  platformVelocity: Vector3
  /** Drive in progress and the speed before it began. */
  drive: object | null
  driveEntry: number
  /** Last place known to be clear, and seconds spent wedged since. */
  safe: Vector3
  stuck: number
  sinking: number
  /** Swimming with the head under water. */
  diving: boolean
  /** Steps spent standing still, and where. */
  still: number
  stillAt: Vector3
}

export const MoveState = defineComponent<MoveStateData>('MoveState', () => ({
  airTime: 0,
  fallSpeed: 0,
  jumping: false,
  jumpFrom: 0,
  jumpTap: 0,
  airJumps: 0,
  dashes: 9,
  airDashes: 0,
  dashDirection: new Vector3(),
  dashExit: 0,
  rolling: false,
  slideCooldown: 0,
  crouching: false,
  landing: 0,
  wallTime: 9,
  wallNormal: new Vector3(),
  wallVelocity: new Vector3(),
  wallSurface: '',
  wallLoose: false,
  climbLeft: 0,
  climbSpeed: 0,
  ladder: false,
  lastWall: new Vector3(),
  wallSide: 0,
  ledge: null,
  air: new Vector3(),
  ropeLength: 0,
  grappleCooldown: 0,
  lastWish: new Vector3(),
  flick: 0,
  redirect: 0,
  stride: 0,
  lastStep: 0,
  running: 0,
  platform: null,
  platformPosition: new Vector3(),
  platformRotation: new Quaternion(),
  platformVelocity: new Vector3(),
  drive: null,
  driveEntry: 0,
  safe: new Vector3(Number.NaN, 0, 0),
  stuck: 0,
  sinking: 0,
  diving: false,
  still: 0,
  stillAt: new Vector3(),
}))
