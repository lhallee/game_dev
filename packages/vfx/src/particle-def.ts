import type { SpriteName } from './sprites.ts'
import type { Track } from './track.ts'

export type Range = number | readonly [min: number, max: number]
export type Triple = readonly [x: number, y: number, z: number]

/** Where particles appear, relative to the effect. Lengths are meters before the effect's scale. */
export type EmitShape =
  | { kind: 'point' }
  | { kind: 'sphere'; radius: number; shell?: boolean }
  | { kind: 'dome'; radius: number; shell?: boolean }
  /** Flat, facing up. `inner` leaves a hole. */
  | { kind: 'disc'; radius: number; inner?: number }
  | { kind: 'box'; half: Triple }
  | { kind: 'cylinder'; radius: number; height: number; shell?: boolean }
  /** From the effect's position to `to`. */
  | { kind: 'line'; to: Triple }
  /** Picked from a list of x, y, z: a sampled mesh, a path, a slash. */
  | { kind: 'points'; points: ArrayLike<number> }

/** Which way particles start moving. */
export type Aim =
  /** Away from the middle of the shape. */
  | 'out'
  | 'in'
  | 'up'
  /** Along the effect's direction. */
  | 'forward'
  /** Around the effect's up axis. */
  | 'tangent'
  | 'random'

/**
 * A kind of particle. Paths are worked out from birth data on the GPU, so
 * thousands cost almost nothing once launched.
 *
 * Lengths and speeds are for an effect of scale 1 and grow with it.
 */
export interface ParticleDef {
  id: string
  /**
   * `glow` adds light. `soft` can hide what's behind it, for smoke and dust.
   * `streamer` is a curved ribbon that trails its own path.
   * `rock` and `shard` are solid, lit chunks.
   * `swarm` looks like `soft`, but is simulated step by step: it piles up,
   * and `fx.force` and `fx.solid` push it around. Costs more, so keep it for
   * hero effects. `orbit`, `gather`, and `trail` don't apply.
   */
  kind?: 'glow' | 'soft' | 'streamer' | 'rock' | 'shard' | 'swarm'
  /** One sprite, or up to four to pick from at random. */
  sprite?: SpriteName | readonly SpriteName[]
  /** `motion` points along the path and stretches with speed. `tumble` turns freely in space. `flat` lies on the ground. */
  facing?: 'camera' | 'motion' | 'tumble' | 'flat'
  life: Range
  size: Range
  /**
   * How much its size follows the scale of its effect. Smoke follows all the
   * way, at 1. Things whose size people know, such as leaves and snowflakes,
   * follow a little, at 0.3: a big effect launches more of them instead, and
   * one that drifts past the camera never fills the view.
   */
  grows?: number
  sizeOver?: Track
  alphaOver?: Track
  /** Where the center sits in the palette: 0 is white-hot, 1 is dark. */
  heatOver?: Track
  /** How far color cools from the center of the sprite to its rim. */
  falloff?: number
  /** Eats the sprite from its thin parts inward, 0..1. */
  erodeOver?: Track
  /** Light given off. 0 for plain dust. */
  glow?: number
  glowOver?: Track
  /** How much it hides the background, 0..1. */
  cover?: number
  /** How much sunlight and sky it catches, 0..1. */
  lit?: number
  /** 0 is a soft gradient. 1 is a crisp cut-out. */
  crisp?: number
  shape?: EmitShape
  aim?: Aim
  /** Random spread around the aim, in degrees. */
  cone?: number
  speed?: Range
  /** Air resistance per second. 1 is light, 6 stops quickly. */
  drag?: number
  /** Multiples of Earth gravity. Negative rises. */
  gravity?: number
  /** How strongly the wind carries it, 0..1. Needs some drag to matter. */
  wind?: number
  /** Wandering: how far, over what distance, and how often per second. */
  turbulence?: { amount: number; size: number; speed: number }
  /** Turns per second around the effect's axis. */
  orbit?: Range
  /** Pulled into the center by the end of its life. Higher waits longer, then rushes in. */
  gather?: number
  ground?: 'pass' | 'stop' | 'bounce' | 'die'
  /** Length added per meter per second of speed. Around 0.04 looks like motion blur. */
  stretch?: number
  /** Seconds of path that a streamer draws behind it. */
  trail?: number
  /** Turns per second. */
  spin?: Range
  palette?: string
  /** Distance over which it fades into solid surfaces, in meters. */
  soft?: number
  /** Moves with the effect after birth. For auras and gathering light. */
  follow?: boolean
  /** 0 is ambience and is dropped first. 2 is never dropped. */
  priority?: 0 | 1 | 2
  /** Emitted where each particle ends. */
  death?: { emit: ParticleDef; count: Range }
}

export const defineParticles = (d: ParticleDef): ParticleDef => d
