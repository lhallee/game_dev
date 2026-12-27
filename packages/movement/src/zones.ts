import { defineComponent } from '@gf/core'

/** Rising air. Stand its Transform at the base. Gliders ride it up; everyone else feels a little lift. */
export const Updraft = defineComponent('Updraft', () => ({
  /** A wing needs about 8 m to circle. Narrower drafts give a boost in passing. */
  radius: 12,
  height: 40,
  /** Meters per second at the center. */
  speed: 13,
}))

/** A spot that grapples reach for. The motor bends the line toward it when aiming nearby. */
export const GrapplePoint = defineComponent('GrapplePoint', () => ({
  /** Lower this to make it work only from close by. A grapple reaches marked points from a fifth beyond its usual range. */
  range: 60,
}))

/** A box of water standing on its Transform. Its top face is the surface. For pools and tanks; land has its own water. */
export const WaterVolume = defineComponent('WaterVolume', () => ({
  halfX: 5,
  halfZ: 5,
  depth: 3,
}))

/**
 * Marks something the player can lock on to, and what part of it to look at.
 * Characters work without one. Give it to a boss whose weak spot isn't its
 * middle, or to a target that isn't a character.
 */
export const LockTarget = defineComponent('LockTarget', () => ({
  /** Height of the point looked at, above the feet. */
  height: 1.2,
  /** Half its height. Bigger makes the camera back away. */
  half: 0.9,
}))
