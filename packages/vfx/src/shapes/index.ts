import type { ShapeKind } from '../shape.ts'
import { billow, surge } from './billow.ts'
import { decal, groundRune } from './decal.ts'
import { barrier, blackHole, blackHoleDepth, funnel, portal } from './field.ts'
import { flames, splash, wave } from './fluid.ts'
import { blades, crystals, flowers, tendrils } from './grow.ts'
import { beam, dome, flare, ring, slash } from './light.ts'
import { rune } from './rune.ts'

export { type BillowOptions, billow, type SurgeOptions, surge } from './billow.ts'
export { type DecalLook, type DecalOptions, decal, groundRune } from './decal.ts'
export * from './field.ts'
export * from './fluid.ts'
export * from './grow.ts'
export * from './light.ts'
export { type RuneOptions, rune } from './rune.ts'
export * from './strip.ts'

/** Every built-in shape, compiled at load. Games can add their own with `vfx.gpu.register`. */
export const shapeKinds: ShapeKind<any>[] = [
  flare,
  ring,
  dome,
  slash,
  beam,
  rune,
  billow,
  surge,
  crystals,
  tendrils,
  flowers,
  blades,
  barrier,
  portal,
  blackHole,
  blackHoleDepth,
  funnel,
  flames,
  splash,
  wave,
  decal,
  groundRune,
]
