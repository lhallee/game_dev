import { hashString } from '@gf/core'
import type { Builder } from '../geo/builder.ts'
import { type Anchor, type Model, makeModel } from '../geo/model.ts'
import type { V3 } from '../geo/shapes.ts'

export interface WeaponOptions {
  /** `sword`, `axe`, `staff`... See `weapons.types`. Names such as `longsword`, `sabre`, and `halberd` work too. */
  type: string
  /** One of `weapons.styles(type)`. The seed picks one if left out. */
  style?: string
  /** Meters from end to end. */
  length?: number
  seed?: number | string
  /** 0 is a soldier's plain weapon, 1 belongs to a king. Default varies with the seed. */
  ornament?: number
  /** 0 new to 1 battered. Default 0.4. */
  wear?: number
  /** Leather and cloth. sRGB hex. */
  color?: string
  /** Gems, runes, and anything that glows. sRGB hex. */
  magic?: string
  /** Surface of the blade or head: `steel`, `iron`, `bronze`, `gold`, `bone`, `crystal`, `basalt`... */
  metal?: string
  /** Surface of guards, pommels, and bands. */
  trim?: string
  wood?: string
  /** Bows: how far the string is pulled, 0..1. */
  draw?: number
}

export interface WeaponContext {
  length: number
  ornament: number
  wear: number
  color: string
  magic: string
  metal: string
  trim: string
  wood: string
  draw: number
  /** Room on the handle for two hands. */
  long: boolean
}

export interface WeaponDef {
  type: string
  style: string
  about: string
  hands: 1 | 2
  /** Default length in meters. */
  length: number
  metal?: string
  trim?: string
  /** Mark `base` and `tip` for trails, and `grip2` when it takes two hands. */
  build: (b: Builder, c: WeaponContext) => void
  /** The scabbard, drawn around the blade where `build` puts it. Leave it out for weapons that are carried bare. */
  sheath?: (b: Builder, c: WeaponContext) => void
}

/** A model with the points that fighting and effects need. The main hand is at the origin, the blade runs up +Y, and the edge faces -Z. */
export interface Weapon extends Model {
  type: string
  style: string
  hands: 1 | 2
  length: number
  /** Both ends of the part that hurts, for trails and hit tests. */
  base: V3
  tip: V3
  /** Where the second hand goes. */
  grip2: V3 | null
}

const registry = new Map<string, Map<string, WeaponDef>>()

/** Other names for weapons, with the style and grip they imply. */
const aliases: Record<string, { type: string; style?: string; long?: boolean; length?: number }> = {
  longsword: { type: 'sword', style: 'straight', long: true, length: 1.2 },
  shortsword: { type: 'sword', style: 'broad', length: 0.72 },
  sabre: { type: 'sword', style: 'curved' },
  saber: { type: 'sword', style: 'curved' },
  katana: { type: 'sword', style: 'curved', long: true, length: 1.02 },
  scimitar: { type: 'sword', style: 'falchion' },
  rapier: { type: 'sword', style: 'rapier' },
  knife: { type: 'dagger', style: 'curved' },
  claymore: { type: 'greatsword', style: 'straight' },
  battleaxe: { type: 'greataxe', style: 'double' },
  maul: { type: 'hammer', style: 'maul' },
  warhammer: { type: 'hammer', style: 'war' },
  glaive: { type: 'polearm', style: 'glaive' },
  halberd: { type: 'polearm', style: 'halberd' },
  trident: { type: 'spear', style: 'trident' },
  lance: { type: 'spear', style: 'winged' },
}

/** Add a weapon. Give it a new `type`, or a new `style` of an existing one. */
export function defineWeapon(def: WeaponDef): WeaponDef {
  let styles = registry.get(def.type)
  if (!styles) {
    styles = new Map()
    registry.set(def.type, styles)
  }
  styles.set(def.style, def)
  return def
}

const leathers = ['#4a2b22', '#2f3b4a', '#5a3a26', '#3b2a30', '#3f4a34', '#6a4a2e', '#7a2f2a', '#26262a']
const lights = ['#6fd0ff', '#ff6a4a', '#8dff9a', '#c78bff', '#ffcf5a', '#ff8ac2']

function stylesOf(type: string): Map<string, WeaponDef> {
  const s = registry.get(type)
  if (!s)
    throw new Error(
      `No weapon called "${type}". Add it with defineWeapon, or use one of: ${[...registry.keys(), ...Object.keys(aliases)].sort().join(', ')}`,
    )
  return s
}

/** Everything the options leave open is settled by the seed, so a weapon and its scabbard agree. */
function settle(o: WeaponOptions) {
  const a = aliases[o.type]
  const styles = stylesOf(a?.type ?? o.type)
  const seed = `${o.type}:${o.seed ?? 1}`
  const roll = (salt: string, n: number) => hashString(`${seed}:${salt}`) % n
  const names = [...styles.keys()]
  const def = weapons.describe(o.type, o.style ?? a?.style ?? names[roll('style', names.length)])
  const context: WeaponContext = {
    length: o.length ?? a?.length ?? def.length,
    ornament: o.ornament ?? roll('ornament', 100) / 100,
    wear: o.wear ?? 0.4,
    color: o.color ?? leathers[roll('color', leathers.length)],
    magic: o.magic ?? lights[roll('magic', lights.length)],
    metal: o.metal ?? def.metal ?? 'steel',
    trim: o.trim ?? def.trim ?? ['steel', 'bronze', 'gold', 'iron'][roll('trim', 4)],
    wood: o.wood ?? ['wood', 'wood-dark', 'wood-dark'][roll('wood', 3)],
    draw: o.draw ?? 0,
    long: a?.long ?? def.hands === 2,
  }
  return { def, context, seed: `${seed}:${def.style}` }
}

export const weapons = {
  get types(): string[] {
    return [...registry.keys()]
  },
  styles: (type: string): string[] => [...stylesOf(aliases[type]?.type ?? type).keys()],
  describe(type: string, style?: string): WeaponDef {
    const a = aliases[type]
    const styles = stylesOf(a?.type ?? type)
    const name = style ?? a?.style ?? [...styles.keys()][0]
    const def = styles.get(name)
    if (!def) throw new Error(`Weapon "${type}" has no style "${name}". Use one of: ${[...styles.keys()].join(', ')}`)
    return def
  },
  /**
   * Build a weapon with its grip at the origin.
   *
   *   const w = weapons.make({ type: 'sword', style: 'curved', ornament: 0.7, seed: 4 })
   *   hand.add(surfaces.mesh(w))
   *   trail.follow(w.base, w.tip)
   */
  make(o: WeaponOptions): Weapon {
    const { def, context, seed } = settle(o)
    const model = makeModel((b) => def.build(b, context), {
      seed,
      ground: false,
      collide: 'hull',
      small: [0.007, 0.022],
      finish: { bevel: 0.0025, wear: 0.4 + context.wear * 0.6, surface: context.trim },
    })
    const find = (kind: Anchor['kind']) => model.anchors.find((q) => q.kind === kind)?.at ?? null
    const box = model.geometry.boundingBox
    return {
      ...model,
      type: def.type,
      style: def.style,
      hands: context.long ? 2 : def.hands,
      length: box ? box.max.y - box.min.y : context.length,
      base: find('base') ?? [0, 0.1, 0],
      tip: find('tip') ?? [0, box?.max.y ?? context.length, 0],
      grip2: find('grip2'),
    }
  },
  /**
   * The scabbard for a weapon made with the same options, or null if that kind is carried bare. It is placed
   * as if the weapon were inside, with the grip at the origin, so both fit when they hang from the same spot.
   */
  sheath(o: WeaponOptions): Model | null {
    const { def, context, seed } = settle(o)
    const { sheath } = def
    if (!sheath) return null
    return makeModel((b) => sheath(b, context), {
      seed: `${seed}:sheath`,
      ground: false,
      collide: 'none',
      small: [0.007, 0.022],
      finish: { bevel: 0.0015, wear: 0.4 + context.wear * 0.6, surface: 'leather' },
    })
  },
}

/** Mark the ends of the part that hurts, and the second hand. */
export function mark(b: Builder, base: V3, tip: V3, grip2?: V3) {
  b.anchor('grip', [0, 0, 0], { dir: [0, 1, 0] })
  b.anchor('base', base)
  b.anchor('tip', tip)
  if (grip2) b.anchor('grip2', grip2, { dir: [0, 1, 0] })
}
