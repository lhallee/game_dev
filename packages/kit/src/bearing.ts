import { DEG, yawOf } from '@gf/core'

/** Compass bearing in degrees to the yaw that faces it: 0 is north, 90 is east. */
export const bearingToYaw = (degrees: number) => yawOf(Math.sin(degrees * DEG), -Math.cos(degrees * DEG))
