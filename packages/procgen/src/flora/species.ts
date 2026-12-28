import { Color } from 'three'
import type { BarkLook, LeafColors, LeafLook } from './look.ts'
import type { CrownProfile, CrownShape, TreeForm } from './skeleton.ts'

export type PlantSeason = 'spring' | 'summer' | 'autumn' | 'winter'

/** A straight trunk with boughs in tiers. Lengths are shares of height. */
export interface ConiferForm {
  shape: CrownShape | CrownProfile
  base: number
  width: number
  /** Distance between tiers. */
  spacing: number
  perTier: number
  /** Bough angle at the bottom and top, in radians. Positive points up. */
  angle: [number, number]
  /** How far boughs sag, and how much their tips turn up. */
  droop: number
  lift: number
  /** Half-width of a bough as a share of its length. */
  fan: number
  /** How roof-shaped each bough is. */
  fold: number
  /** Unevenness of bough lengths, and share of boughs missing, 0..1. */
  ragged: number
  gaps: number
  /** Viewer-facing sprays per bough, and how much they hang. */
  clumps: number
  hang: number
  /** Size of dark sprays against the trunk that close the middle of a dense tree. 0 leaves it open. */
  core?: number
  /** Paintings for the flat bough and the clumps. */
  spray: string
  tuft: string
  trunk?: TreeForm['trunk']
}

/** Fronds from one point: palms, tree ferns, ferns, and banana plants. */
export interface FrondForm {
  /** Omit for plants that sprout from the ground; then lengths are shares of height. */
  trunk?: { lean: number; swell?: number }
  /** Frond length in meters with a trunk, or as a share of height without. */
  length: number
  count: number
  width: number
  fold: number
  /** Starting angle of the oldest and youngest fronds, in radians. */
  pitch: [number, number]
  /** How far each frond bends over, in radians. */
  curl: number
}

/** Many slim stems from one root: bamboo and cane. Lengths are shares of height. */
export interface StemForm {
  count: number
  spread: number
  arch: number
  /** Share of each stem without leaves. */
  bare: number
  /** Leaf clumps per stem, and their size. */
  leaves: number
  leafSize: number
}

/** A patch of upright painted cards: flowers, reeds, grain. */
export interface PatchForm {
  cards: number
  /** Radius of the patch as a share of height. */
  spread: number
  /** Card width against its height. */
  aspect: number
  lean?: number
  /** Lie on the ground instead of standing. */
  flat?: boolean
  /** A rounded cushion: cards cover a low dome. */
  dome?: number
}

export interface CactusForm {
  ribs: number
  /** Depth of the ribs. */
  depth: number
  arms: number
  shape: 'column' | 'barrel' | 'pads'
}

export interface MushroomForm {
  count: number
  /** Cap radius against height. */
  cap: number
  /** 0 is a flat disc, 1 a tall bell. */
  bell: number
  shelf?: boolean
  spots?: string
}

/** A trunk lying on the ground. Height is its length. */
export interface LogForm {
  /** Broken branch stubs. */
  stubs: number
  moss: number
  shelves?: boolean
}

export type PlantForm =
  | ({ kind: 'tree' } & TreeForm)
  | ({ kind: 'conifer' } & ConiferForm)
  | ({ kind: 'fronds' } & FrondForm)
  | ({ kind: 'stems' } & StemForm)
  | ({ kind: 'patch' } & PatchForm)
  | ({ kind: 'cactus' } & CactusForm)
  | ({ kind: 'mushrooms' } & MushroomForm)
  | ({ kind: 'log' } & LogForm)
  | { kind: 'stump' }

/** What the game can do with a plant. */
export interface PlantUse {
  /** Hits from a decent axe to fell it. 0 can't be chopped. */
  hits: number
  /** Units of wood it gives. */
  wood: number
  /** Seconds it burns once alight, and how readily it catches, 0..1. */
  burn: number
  catches: number
}

export interface Species {
  name: string
  /** For lists and menus: 'broadleaf', 'conifer', 'flower'... */
  group: string
  /** Meters when grown. */
  height: [number, number]
  /** Trunk radius at chest height, as a share of height. */
  girth: number
  form: PlantForm
  bark: BarkLook & {
    /** Meters per repeat of the bark pattern. */
    scale?: number
  }
  leaf: {
    foliage: string
    /** Cluster size against the mass it covers. */
    size?: number
    /** Clusters on an average mass. */
    density?: number
    /** Share of clusters that stray outside their mass, for airy crowns. */
    loose?: number
  }
  /** Long strands under the crown. Lengths are shares of height; `clear` is meters above ground. Without a `look` they match the leaves. */
  hanging?: { foliage: string; count: number; length: number; width?: number; clear: number; look?: LeafLook }
  /** Set to false for plants without fine bare twigs. */
  twigs?: boolean
  /** Share of branches that have snapped off. */
  broken?: number
  /** Only summer is required. Missing seasons are worked out from it. */
  seasons: { summer: LeafLook } & Partial<Record<PlantSeason, LeafLook>>
  evergreen: boolean
  /** Meters of lean per 100 m of height, branch swing, and leaf shake at 10 m/s, around 1. */
  wind: { lean: number; sway: number; flutter: number }
  use: PlantUse
  /** Clear ground it needs around it, in meters. */
  room: number
  /** Blocks movement. */
  solid: boolean
  /** Distances for each level of detail, as multiples of size. */
  reach?: number
}

type Loose = Omit<Species, 'evergreen' | 'wind' | 'use' | 'room' | 'solid' | 'bark' | 'girth'> &
  Partial<Pick<Species, 'evergreen' | 'use' | 'room' | 'solid' | 'bark' | 'girth'>> & { wind?: Partial<Species['wind']> }

const registry = new Map<string, Species>()

const treeKinds = new Set(['tree', 'conifer', 'fronds', 'stems', 'cactus'])

/**
 * Add a plant. It's plain data, so games add their own the same way the
 * built-in ones are made: copy a similar species and change what differs.
 *
 *   defineSpecies({ ...speciesOf('oak'), name: 'ember oak', seasons: { summer: { shade: '#5a1420', ... } } })
 */
export function defineSpecies(s: Loose): Species {
  const tall = s.height[1] > 3 && treeKinds.has(s.form.kind)
  const full: Species = {
    evergreen: s.form.kind === 'conifer',
    girth: 0.02,
    bark: { style: 'smooth', dark: '#4c4a44', light: '#8c887c' },
    room: tall ? s.height[1] * 0.16 : s.height[1] * 0.4,
    solid: tall,
    use: tall
      ? { hits: Math.round(3 + s.height[1] * 0.35), wood: Math.round(s.height[1] * 0.9), burn: 90, catches: 0.35 }
      : { hits: 1, wood: 0, burn: 6, catches: 0.8 },
    ...s,
    wind: { lean: 1, sway: 1, flutter: 1, ...s.wind },
  }
  registry.set(s.name, full)
  return full
}

export function speciesOf(name: string): Species {
  const s = registry.get(name)
  if (!s) throw new Error(`No species named "${name}". Known: ${[...registry.keys()].join(', ')}`)
  return s
}
export const speciesNames = (): string[] => [...registry.keys()]

/** Cold takes the freshness out of leaves that stay on. */
function wintry(l: LeafLook): LeafLook {
  const dull = (c: LeafColors['base']) => new Color(c).lerp(HARDY, 0.4)
  const all = (c: LeafColors): LeafColors => ({ shade: dull(c.shade), base: dull(c.base), light: dull(c.light) })
  return { ...l, ...all(l), ...(l.vary ? { vary: all(l.vary) } : {}), glow: (l.glow ?? 0.5) * 0.7 }
}
const HARDY = new Color('#3a4334')

/** Work out how leaves look in a season. Null means bare. */
export function seasonLook(s: Species, season: PlantSeason): LeafLook | null {
  const given = s.seasons[season]
  if (given) return given
  const summer = s.seasons.summer
  if (season === 'summer') return summer
  if (season === 'winter') return s.evergreen ? wintry(summer) : null
  return summer
}
