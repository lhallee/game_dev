import type { Builder } from '../geo/builder.ts'
import { type MakeOptions, type Model, makeModel } from '../geo/model.ts'

export interface PropOptions extends Omit<MakeOptions, 'finish' | 'level'> {
  /** How old and battered it is, 0 new to 1 falling apart. Default 0.35. */
  wear?: number
  /** Main dye for painted or cloth parts. sRGB hex. */
  color?: string
  /** One of the prop's named versions. */
  variant?: string
  /** Scales the whole thing. */
  scale?: number
  /** Meters, for things that come in lengths: fences, bridges, rugs. */
  length?: number
}

export interface PropContext {
  wear: number
  color?: string
  variant: string
  length?: number
}

export interface PropDef {
  /** Kebab-case and unique. */
  name: string
  about: string
  tags: string[]
  /** The first is the default. */
  variants?: string[]
  /** Collision shape around the whole prop. Default `box`. */
  collide?: MakeOptions['collide']
  /** Build it standing on the origin with its front toward +Z. `make` turns it to face -Z, the engine's forward. */
  build: (b: Builder, p: PropContext) => void
}

const registry = new Map<string, PropDef>()

/** Add a prop to the library. */
export function defineProp(def: PropDef): PropDef {
  registry.set(def.name, def)
  return def
}

export const props = {
  /** Names of every prop, or only those with a tag. */
  names: (tag?: string): string[] => [...registry.values()].filter((d) => !tag || d.tags.includes(tag)).map((d) => d.name),
  get tags(): string[] {
    return [...new Set([...registry.values()].flatMap((d) => d.tags))].sort()
  },
  describe(name: string): PropDef {
    const d = registry.get(name)
    if (!d) throw new Error(`No prop named "${name}". Add it with defineProp, or use one of: ${[...registry.keys()].sort().join(', ')}`)
    return d
  },
  /**
   * Build a prop. It stands on its origin and its front faces -Z.
   *
   *   const model = props.make('barrel', { seed: 3, wear: 0.6 })
   *   scene.add(surfaces.mesh(model))
   */
  make(name: string, o: PropOptions = {}): Model {
    const def = props.describe(name)
    const variant = o.variant ?? def.variants?.[0] ?? ''
    if (o.variant && !def.variants?.includes(o.variant))
      throw new Error(
        `Prop "${name}" has no variant "${o.variant}". ${def.variants ? `Use one of: ${def.variants.join(', ')}` : 'It comes in one version.'}`,
      )
    const wear = o.wear ?? 0.35
    return makeModel(
      (b) => {
        b.group({ turn: Math.PI, scale: o.scale ?? 1 }, () => def.build(b, { wear, color: o.color, variant, length: o.length }))
      },
      {
        collide: def.collide ?? 'box',
        ...o,
        seed: `${name}:${o.seed ?? 1}`,
        finish: { wear: 0.35 + wear * 0.65, loose: wear * 0.006, bevel: 0.007 },
      },
    )
  },
}
