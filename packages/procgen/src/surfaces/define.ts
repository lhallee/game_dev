import { hashString } from '@gf/core'
import type { Look, SurfaceKit } from './kit.ts'
import { type SurfaceLayout, setSurfaceFit, surfaceFit } from './layout.ts'

/** Layers that any surface can carry without writing a new recipe. */
export interface SurfaceLayers {
  /** 0..1 */
  moss?: number
  dirt?: number
  snow?: number
  /** Multiplies the color, as sRGB hex. */
  tint?: string
}

export interface SurfaceDef extends SurfaceLayers {
  /** Kebab-case and unique. */
  name: string
  /** Meters covered by one repeat. A power of two, so it can be mapped in world space. */
  size: number
  /** Meters from the lowest to the highest point. Sets how strong the normals and parallax are. */
  relief: number
  /** Draws the surface. See `SurfaceKit` for the tools. */
  recipe: (kit: SurfaceKit) => Look
  /** How strongly to paint light onto edges and deepen creases, 0..1. Default 0.5. */
  paint?: number
  /** Changes the pattern without changing the recipe. */
  seed?: number
  /** How the geometry builder lays it on a shape. See `SurfaceLayout`. Default `free`. */
  layout?: SurfaceLayout
}

/** A surface based on another one, with a few things changed. */
export interface SurfaceVariant extends SurfaceLayers {
  name: string
  from: string
  size?: number
  relief?: number
  paint?: number
  seed?: number
  layout?: SurfaceLayout
}

const registry = new Map<string, SurfaceDef>()

/**
 * Add a surface to the library, from a recipe or by changing an existing one:
 *
 *   defineSurface({ name: 'mossy-wall', from: 'cut-stone', moss: 0.5 })
 */
export function defineSurface(def: SurfaceDef | SurfaceVariant): SurfaceDef {
  let full: SurfaceDef
  if ('from' in def) {
    const base = surfaceDef(def.from)
    const { from: _, ...changes } = def
    full = { ...base, ...changes, seed: def.seed ?? base.seed ?? hashString(base.name) % 997 }
  } else full = def
  if (!Number.isInteger(Math.log2(full.size)))
    throw new Error(`Surface "${full.name}" is ${full.size} m wide. Use a power of two (0.5, 1, 2, 4...) so it tiles across the world.`)
  registry.set(full.name, full)
  const base = 'from' in def ? surfaceFit(def.from) : surfaceFit(full.name)
  setSurfaceFit(full.name, { size: full.size, layout: full.layout ?? base.layout })
  return full
}

/** Look up a surface, or explain what exists. */
export function surfaceDef(name: string): SurfaceDef {
  const d = registry.get(name)
  if (!d) throw new Error(`No surface named "${name}". Add it with defineSurface, or use one of: ${[...registry.keys()].sort().join(', ')}`)
  return d
}
export const hasSurface = (name: string) => registry.has(name)
export const surfaceNames = (): string[] => [...registry.keys()]
/** Meters per repeat, available without a GPU so geometry can be laid out in tests. */
export const surfaceSize = (name: string): number => surfaceDef(name).size
export const surfaceSeed = (d: SurfaceDef) => d.seed ?? hashString(d.name) % 997
