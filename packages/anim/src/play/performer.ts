import type { Pin } from '@gf/render/pin'
import type { Object3D, Quaternion, Vector3 } from 'three'
import type { Side } from '../bones.ts'
import type { Clip } from '../clip/clip.ts'
import type { SwingShape } from '../clip/swing.ts'
import type { WindAt } from '../rig/cloth.ts'
import type { Footing, GroundAt } from '../rig/ik.ts'
import type { Playing, PlayOptions } from './animator.ts'
import type { Carrying } from './carry.ts'
import type { MoveState } from './locomotion.ts'

/** Where a hand should be, in world coordinates. */
export interface HandGoal {
  at: Vector3
  /** A handle's direction, with the grip running along its +Y. Without it, the open hand reaches until its fingertips touch `at`. */
  turn?: Quaternion | null
  /** 0..1 */
  weight: number
}

/** What surrounds a body this frame. */
export interface Surroundings {
  /** How it is moving. Pass its `Motor`. Without one, its own `state` is used. */
  state?: MoveState
  ground?: GroundAt | null
  wind?: WindAt
}

/** An attack, as combat describes it. */
export interface AttackCue {
  /** Clip to play, if there is one by this name. Otherwise the swing is made from `volumes`. */
  anim?: string
  /** What to file the made swing under. */
  name: string
  /** Seconds of each phase. */
  timing: { windup: number; active: number; recovery: number }
  volumes: readonly SwingShape[]
}

/** How a body answers a blow. The names are combat's. */
export type ReactionKind = 'flinch' | 'stagger' | 'airborne' | 'down' | 'rising' | 'wallsplat' | 'guardbreak' | 'parried'

/** How a body comes into view. The names are the AI's. */
export type Entrance = 'none' | 'rise' | 'drop' | 'fade' | 'burst'
/** How a body goes. `fall` leaves it lying there. */
export type Ending = 'fall' | 'burst' | 'dissolve' | 'crumble'

/** Which motion a caster should show, and how far into it. */
export interface CastCue {
  clip: string
  /** Seconds into the clip. */
  time: number
  /** Seconds to blend in from whatever was showing before. */
  blend: number
  /** Changes when a new motion begins. */
  key: string
}

/**
 * Anything with a body that acts: a person, an animal, a monster. The module
 * drives these from game events; scenes and tools can drive one by hand.
 */
export interface Performer {
  readonly object: Object3D
  /** Id of what it looks like. */
  readonly look: string
  /** Feet, in world coordinates. */
  readonly position: Vector3
  yaw: number
  /** Meters from the ground to the top of its head. */
  readonly height: number
  /** How it moves when nothing else says. */
  readonly state: MoveState
  /** Ready to fight: weapon up, or head low. */
  alert: boolean
  /** Liveliness of squash and stretch: 0 is realistic, 1 is an anime hero, 2 is rubber. */
  squash: number
  /** Feet find the ground under them. Off, they stay where the animation puts them. */
  planted: boolean
  /** Hair, cloth, ears, and tails swing. Off, they keep their resting shape. */
  swinging: boolean
  /** Lines of points through everything that swings, root to tip, in the world. For drawing how it works. */
  strands(draw: (points: Vector3[], kind: string) => void): void
  /** Where its feet rest: left and right, or one for each leg. */
  readonly footing: readonly Footing[]
  /** Hears about footfalls, `hit`, and other named moments of the clips it plays. */
  onEvent: ((name: string, playing: Playing | null) => void) | null

  /** Play a clip or an act by name. Null when there is nothing suitable. */
  play(name: string | Clip, o?: PlayOptions): Playing | null
  /**
   * Act out what gameplay calls `name`. If it strikes, the blow lands after
   * exactly `seconds`; otherwise it lasts that long. Null goes back to normal.
   */
  act(name: string | null, seconds?: number): Playing | null
  stop(fade?: number): void
  /** An act under way that goes somewhere, such as a recorded walk. `clip.travelAt(time)` says where, and the stage takes the body along. */
  readonly trip: Playing | null
  /** How far it gets with a step, next to the 1.7 m adult that clips are made for. */
  readonly stride: number

  attack(a: AttackCue): Playing | null
  /** Combat has reached this phase of the attack. Keeps the motion exactly in step. */
  phase(name: 'windup' | 'active' | 'recovery'): void
  attackEnded(cancelled: boolean): void
  /** Hold the attack at the top of its windup, or let it go. */
  charge(holding: boolean): void
  /** `direction` is the way the blow travels, in the world. */
  react(kind: ReactionKind, direction: Vector3 | null, seconds: number): void
  /** A blow that was blocked or shrugged off still shows. `strength` is about 0..1. */
  jolt(strength: number, direction: Vector3 | null): void
  guard(up: boolean): void
  enter(how: Entrance): void
  die(direction: Vector3 | null, how?: Ending): void
  revive(): void
  /** A jump, landing, dodge, or other event from movement. `speed` is in m/s. */
  moved(kind: string, speed: number): void
  cast(cue: CastCue | null): void

  /** Show a mood: 'happy', 'wary', 'determined'. Unknown moods look neutral. */
  express(mood: string, seconds?: number): void
  /** The mood underneath, worn whenever nothing else is being expressed. */
  feel(mood: string): void
  /** Move the mouth along with a line. */
  say(text: string, seconds?: number): void
  /** Look at a point in the world. Null looks ahead. */
  lookAt(at: Vector3 | null, weight?: number): void
  /** What catches its eye when nobody has said where to look. */
  glance(at: Vector3 | null, weight?: number): void
  /** Turn the chest or head so an attack or spell points this way. A world direction, or null. */
  aimAt(direction: Vector3 | null): void

  /** Keep a hand on something in the world: a lever, a railing, a moving light. Null lets go. Bodies without hands ignore it. */
  reach(side: Side, goal: HandGoal | null): void
  /** Take a weapon in hand. `kind` is a key of `holds`. Bodies without hands ignore it. */
  wield(kind: string, ...objects: (Object3D | null)[]): void
  /** Where the weapon is: in the hand and `ready`, put away at `rest`, or `stowed` because both hands are needed. */
  readonly carrying: Carrying
  /**
   * Take the weapon out or put it away. `quick` skips the gesture, and without it nobody puts anything away in the
   * middle of something else. Attacks and guards take the weapon out by themselves.
   */
  carry(to: Carrying, quick?: boolean): void
  /** Fix something to the body. Sockets are `handR`, `handL`, `back`, `hip`, `head`, and whatever else it has. Gives a function that takes it off. */
  attach(object: Object3D, socket: string): () => void
  /** World position of a socket, and which way it is turned. */
  socket(name: string, out: Vector3, turn?: Quaternion): Vector3

  /** The spot where something flying along `direction` through `from` enters the body as it stands now. It moves with the body from then on. World coordinates. */
  pin(from: Vector3, direction: Vector3): Pin

  /** Hold still and tremble, for the moment a blow lands. */
  freeze(seconds: number, strength?: number): void
  /** Tint the whole body for a moment. */
  flash(r: number, g: number, b: number, strength: number, seconds?: number): void
  /** Dissolve to `to` (0 gone, 1 solid) over `seconds`. The edge burns in `color`. */
  fade(to: number, seconds?: number, color?: readonly [number, number, number]): void
  /** 0 when it has faded away completely. */
  readonly shown: number
  /** The camera is pressed right up against it. Its body opens up for the lens on its own, and what it holds goes out of sight. */
  crowded: boolean

  /**
   * It was put somewhere else at once, so where it was no longer matters:
   * feet, cloth, and leaning start over. When that's only a step or two away
   * (`near`), feet find their place by themselves and cloth keeps its shape.
   */
  teleported(near?: boolean): void
  /** 0 is close up. Higher levels are simpler and cheaper. */
  setLevel(level: number): void
  update(dt: number, around?: Surroundings): void
  /** Move the body to `position` and `yaw` without changing its pose. For distant bodies, between updates. */
  place(): void
  dispose(): void
}
