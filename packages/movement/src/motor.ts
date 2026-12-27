import { defineComponent, type Entity } from '@gf/core'
import { Vector3 } from 'three'

/**
 * How a character is moving right now. One mode is active at a time.
 * Animation picks a pose from it, and combat asks it what is possible.
 */
export type MoveMode =
  | 'ground'
  | 'slide'
  | 'air'
  | 'climb'
  | 'wallrun'
  | 'mantle'
  | 'dash'
  | 'glide'
  | 'grapple'
  | 'fly'
  | 'swim'
  /** Something else owns the position: a mount, a cutscene, or physics. */
  | 'locked'

export type MoveRequest = 'jump' | 'dodge' | 'grapple'

/** What a character wants to do. The player's input and AI both write this, so everyone moves by the same rules. */
export interface MoveIntent {
  /** Desired travel in world space. Length 0..1 sets the speed. Y matters only when flying or swimming. */
  move: Vector3
  /** Where the character is looking, as a unit vector. Aims grapples, climbs, and flight. */
  look: Vector3
  /** Yaw to turn toward. Null means face the direction of travel. */
  face: number | null
  sprint: boolean
  /** Held: slide when fast, crouch when slow. */
  slide: boolean
  /** Held: open the glider while airborne. */
  glide: boolean
  /** Held: jump higher, or rise when flying. */
  jumpHeld: boolean
  /** Stay in the air, for characters that can fly. */
  fly: boolean
  /** One-shot requests and how many seconds each stays valid. The motor clears a request when it acts on it. */
  requests: Record<MoveRequest, number>
}

/**
 * A character's body and momentum. `Transform.position` is at the feet.
 *
 * To make a character do something, write `intent`. To throw, pull, or lunge
 * it, use `launch` and `drive` from `@gf/movement`. Only the motor writes the rest.
 */
export interface MotorData {
  /** Name of a movement profile: which abilities it has and how each one feels. */
  profile: string
  intent: MoveIntent
  /** Body size in meters. Height is the standing height. */
  radius: number
  height: number
  /** Current height: lower while sliding or crouching. */
  bodyHeight: number
  /** Whether other characters make room for it and stop when they walk into it. Turn it off for a giant whose limbs are solid on their own. */
  bumps: boolean
  mode: MoveMode
  /** Seconds in the current mode. */
  modeTime: number
  velocity: Vector3
  /** Facing. 0 is -Z, positive turns left. */
  yaw: number
  grounded: boolean
  groundNormal: Vector3
  /** Material underfoot, for footsteps and dust: 'grass', 'snow', 'stone'... */
  groundSurface: string
  groundEntity: Entity | null
  /** Normal of the wall in use while climbing or wall running. */
  wallNormal: Vector3
  /** Where the grapple is attached, in world coordinates, while it is out. */
  anchor: Vector3 | null
  /** Meters of water above the feet. */
  waterDepth: number
  /** How much `intent` steers the character, 0..1. Attacks and stagger lower it; it recovers on its own. */
  control: number
  /** Overrides velocity for a moment: attack lunges, knockback, pulls. */
  drive: { velocity: Vector3; left: number; gravity: number } | null
  /** Extra speed multiplier from buffs, terrain, and exhaustion. */
  speedScale: number
  /** Seconds during which nothing can hit this character: dodges and respawns. */
  invulnerable: number
}

export const Motor = defineComponent<MotorData>('Motor', () => ({
  profile: 'hero',
  intent: {
    move: new Vector3(),
    look: new Vector3(0, 0, -1),
    face: null,
    sprint: false,
    slide: false,
    glide: false,
    jumpHeld: false,
    fly: false,
    requests: { jump: 0, dodge: 0, grapple: 0 },
  },
  radius: 0.32,
  height: 1.75,
  bodyHeight: 1.75,
  bumps: true,
  mode: 'air',
  modeTime: 0,
  velocity: new Vector3(),
  yaw: 0,
  grounded: false,
  groundNormal: new Vector3(0, 1, 0),
  groundSurface: 'stone',
  groundEntity: null,
  wallNormal: new Vector3(),
  anchor: null,
  waterDepth: 0,
  control: 1,
  drive: null,
  speedScale: 1,
  invulnerable: 0,
}))

/** Something notable happened to a moving character. Animation, sound, dust, and camera kicks all come from these. */
export interface MoveEvent {
  entity: Entity
  kind:
    | 'step'
    | 'jump'
    | 'airjump'
    | 'walljump'
    | 'land'
    | 'slide'
    | 'dash'
    | 'dodge'
    | 'climb'
    | 'mantle'
    | 'wallrun'
    | 'glide'
    | 'grapple'
    | 'release'
    | 'splash'
  /** Speed involved, in m/s: fall speed for `land`, travel speed for the rest. */
  speed: number
  surface: string
  at: Vector3
}

declare module '@gf/core' {
  interface GameEvents {
    move: MoveEvent
  }
}

/** Ask for a jump, dodge, or grapple. It happens as soon as it's possible, within `window` seconds. */
export function requestMove(m: MotorData, what: MoveRequest, window = 0.14) {
  m.intent.requests[what] = window
}

/** Throw a character: replaces velocity, lifts it off the ground, and dulls its control for a moment. */
export function launch(m: MotorData, velocity: Vector3, loseControl = 0.4) {
  m.drive = null
  m.velocity.copy(velocity)
  if (velocity.y > 0.5) m.grounded = false
  m.control = Math.min(m.control, 1 - loseControl)
}

/** Move a character at a set velocity for a moment: lunges, dashes, and pulls. `gravity` 0 floats. */
export function drive(m: MotorData, velocity: Vector3, seconds: number, gravity = 1) {
  m.drive = { velocity: velocity.clone(), left: seconds, gravity }
}
