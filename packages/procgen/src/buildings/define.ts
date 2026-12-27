import { hashString, Rng } from '@gf/core'
import type { Builder } from '../geo/builder.ts'
import { type Anchor, type Model, makeModel } from '../geo/model.ts'
import { shell } from './shell.ts'

type Range = readonly [number, number]
/** One value, or several to choose from. The same key always gets the same choice within one building. */
export type Choice = string | readonly string[]

/** How a wall is made. `kind` names something registered with `defineWall`. */
export interface WallStyle {
  /**
   *   frame    timbers with panels between them (`pattern`: post, angle, cross, arch, grid, chevron)
   *   lap      overlapping boards, laid across
   *   upright  boards standing up, with battens over the gaps
   *   logs     whole logs, notched at the corners
   *   masonry  stone or brick with dressed corners
   *   smooth   one soft skin with rounded corners: adobe, clay, render
   *   screens  light posts with sliding paper or glass panels
   *   sheet    large panels with joints: metal, concrete, glass
   */
  kind: string
  surface: string
  tint?: Choice
  /** Meters. */
  thick: number
  /** Timbers, corner boards, or corner stones. */
  trim?: string
  trimTint?: Choice
  pattern?: Choice
  /** Masonry: a stone ledge between floors. */
  bands?: boolean
}

export interface OpeningStyle {
  kind: 'door' | 'window' | 'slit' | 'none'
  /** Width and height, in meters. */
  size: readonly [number, number]
  /** Bottom edge above the floor. Default 0 for doors, 0.95 for windows. */
  sill?: number
  top?: 'flat' | 'round' | 'pointed'
  /** What surrounds it. Default `timber`. */
  frame?: 'timber' | 'stone' | 'thin' | 'none'
  /** Paint for the frame, and below for the door and shutters. White leaves the wood bare. */
  frameTint?: Choice
  /**
   * Doors: `boards`, `panels`, `double`, `screen`, `slab`, `curtain`, or `none` for a bare opening.
   * Windows: `leaded`, `glass`, `paper`, `bars`, or `none`.
   */
  fill?: string
  fillTint?: Choice
  /** Panes across and up. */
  panes?: readonly [number, number]
  /** Chance of shutters, and of a flower box, 0..1. */
  shutters?: number
  shutterTint?: Choice
  box?: number
  /** A small roof over it. */
  hood?: boolean
  /** A platform with a railing outside. Upper floors only. */
  balcony?: boolean
}

export interface RoofStyle {
  /**
   * gable, hip, gambrel, shed, cone, flat, battlement (flat with a crenellated wall), or
   * hipgable: hipped at the bottom with small gables above.
   */
  kind: 'gable' | 'hip' | 'hipgable' | 'gambrel' | 'shed' | 'cone' | 'flat' | 'battlement'
  /** shingles, slate, tiles, thatch, boards, bark, turf, or metal. Flat roofs take a surface name. */
  cover: string
  tint?: Choice
  /** Degrees. */
  pitch?: Range
  /** How far it reaches past the walls at the bottom, and at the gable ends. */
  eave?: number
  rake?: number
  /** Which way the ridge runs: across the front, front to back, or along the longer side. Default `long`. */
  ridge?: 'across' | 'deep' | 'long'
  /** How far the middle of the slopes sinks, and how far the corners lift. Meters. */
  curve?: number
  lift?: number
  trim?: string
  trimTint?: Choice
  /** Flat roofs: height of the wall around the edge. */
  parapet?: number
  /** Beam ends sticking out below a flat roof. */
  beams?: boolean
  /** Ornaments at the ends of the ridge. */
  finial?: 'spike' | 'horns' | 'ball' | 'none'
  dormers?: Range
}

export interface WingStyle {
  /** Which side it grows from. */
  side: 'front' | 'back' | 'left' | 'right'
  chance?: number
  /** Along the wall, and away from it. */
  size: readonly [Range, Range]
  floors?: number
  storey?: number
  /** Slides it along the wall: -1 to 1. Default random. */
  shift?: Range
  round?: boolean
  roof: Partial<RoofStyle>
  walls?: WallStyle | WallStyle[]
  bays?: Partial<BaysStyle>
}

/**
 * Which opening goes in each bay, from left to right as seen from outside. One
 * string per floor, ground first; the last repeats. Letters are keys of
 * `openings`, and `.` leaves the wall blank. Extra bays repeat the outer
 * letters, so `wdw` on five bays becomes `wwdww`.
 */
export interface BaysStyle {
  /** About how wide a bay is, in meters. */
  width: number
  front: readonly string[]
  back: readonly string[]
  sides: readonly string[]
  /** For small windows high in a gable. */
  gable?: string
}

export interface BuildingStyle {
  name: string
  /** What it is, for people choosing one. */
  about: string
  tags: readonly string[]
  width: Range
  depth: Range
  floors?: Range
  /** Floor to floor, in meters: one number, or one for each floor. */
  storey?: number | readonly number[]
  round?: boolean
  /** What it stands on. `posts` lifts it off the ground. */
  base?: { height: number; surface: string; tint?: Choice; spread?: number; kind?: 'solid' | 'posts' }
  walls: WallStyle | readonly WallStyle[]
  /** The triangle under the roof. Default the same as the top floor. */
  gable?: WallStyle
  bays: BaysStyle
  openings: Record<string, OpeningStyle>
  /** How far each floor hangs out over the one below, carried by rows of beams or by slim columns. */
  jetty?: number
  jettyBy?: 'beams' | 'columns'
  roof: RoofStyle
  chimney?: { where: 'end' | 'ridge' | 'back'; surface: string; tint?: Choice; chance?: number; pots?: boolean }
  /** A roofed platform along the front, or all around. */
  porch?: { depth: number; sides?: 'front' | 'around'; cover?: string; chance?: number; rail?: boolean; tint?: Choice }
  wings?: readonly WingStyle[]
  /** Slim towers on the corners. */
  turrets?: { radius: number; above: number; roof: Partial<RoofStyle> }
  buttresses?: boolean
  /** Meters its walls stray from straight. Default 0.02. */
  wobble?: number
  /** People can walk in: it gets floors, a hearth, and furniture. */
  enterable?: boolean
  /** Units side by side, each with its own colors. */
  row?: Range
}

/** A building drawn by hand instead of by the grammar. */
export interface CustomBuilding {
  name: string
  about: string
  tags: readonly string[]
  enterable?: boolean
  build: (b: Builder, c: BuildContext) => void
}

export interface BuildingOptions {
  /** One of `buildings.styles`. */
  style: string
  seed?: number | string
  /** Meters, wall to wall. Defaults come from the style. */
  width?: number
  depth?: number
  floors?: number
  /** 0 new to 1 neglected. Default 0.4. */
  wear?: number
  doors?: 'closed' | 'open' | 'none'
  /** Furniture for enterable buildings. Default true. */
  furnished?: boolean
  /** How brightly windows shine after dark, 0..1. Default 0.6. */
  lamps?: number
  /** Change parts of the style for this building only. */
  with?: Partial<BuildingStyle>
}

export interface BuildContext {
  /** Dice for choices. The builder's own dice differ between levels of detail; these don't. */
  rng: Rng
  /** Settles a `Choice`. The same key always gives the same answer. */
  pick: (key: string, choice: Choice | undefined, fallback: string) => string
  options: BuildingOptions
  wear: number
  lamps: number
  doors: 'closed' | 'open' | 'none'
  furnished: boolean
}

export interface Building extends Model {
  style: string
  /** Overall size in meters, with eaves, steps, and wings. */
  width: number
  depth: number
  height: number
  enterable: boolean
  doors: Anchor[]
  windows: Anchor[]
  chimneys: Anchor[]
}

const registry = new Map<string, BuildingStyle | CustomBuilding>()

/**
 * Add a kind of building. Give a style for the grammar, or a `build` function
 * that draws it.
 *
 *   defineBuildingStyle({
 *     name: 'boathouse', about: 'A shed over the water.', tags: ['water', 'work'],
 *     width: [4, 5], depth: [6, 8],
 *     base: { kind: 'posts', height: 0.8, surface: 'wood-weathered' },
 *     walls: { kind: 'upright', surface: 'planks', thick: 0.12 },
 *     bays: { width: 1.4, front: ['g'], back: ['.'], sides: ['.w.'] },
 *     openings: { g: { kind: 'door', size: [2.6, 2.4], fill: 'none' }, w: { kind: 'window', size: [0.7, 0.8] } },
 *     roof: { kind: 'gable', cover: 'shingles', pitch: [40, 45] },
 *   })
 */
export function defineBuildingStyle<T extends BuildingStyle | CustomBuilding>(style: T): T {
  registry.set(style.name, style)
  return style
}

function find(name: string): BuildingStyle | CustomBuilding {
  const s = registry.get(name)
  if (!s)
    throw new Error(
      `No building style "${name}". Add it with defineBuildingStyle, or use one of: ${[...registry.keys()].sort().join(', ')}`,
    )
  return s
}

export const buildings = {
  get styles(): string[] {
    return [...registry.keys()]
  },
  /** Styles with a tag, such as `home`, `defense`, or `trade`. */
  tagged: (tag: string): string[] => [...registry.values()].filter((s) => s.tags.includes(tag)).map((s) => s.name),
  describe: find,
  /**
   * Build a house. It stands on Y = 0 with its front facing -Z.
   *
   *   const house = buildings.make({ style: 'cottage', seed: 7 })
   *   scene.add(surfaces.mesh(house))
   *   for (const c of house.chimneys) effects.smoke(c.at)
   */
  make(o: BuildingOptions): Building {
    const found = find(o.style)
    const style = o.with ? ({ ...found, ...o.with } as typeof found) : found
    const seed = `${o.style}:${o.seed ?? 1}`
    const context = (): BuildContext => ({
      rng: new Rng(`${seed}:plan`),
      pick: (key, choice, fallback) =>
        choice === undefined ? fallback : typeof choice === 'string' ? choice : choice[hashString(`${seed}:${key}`) % choice.length],
      options: o,
      wear: o.wear ?? 0.4,
      lamps: o.lamps ?? 0.6,
      doors: o.doors ?? 'closed',
      furnished: o.furnished ?? true,
    })
    const model = makeModel(
      (b) => {
        const c = context()
        if ('build' in style) style.build(b, c)
        else shell(b, c, style)
      },
      { seed, small: [0.09, 0.42], finish: { surface: 'wood', bevel: 0.012, wear: 0.35 + (o.wear ?? 0.4) * 0.6 }, ao: 0.8 },
    )
    const box = model.geometry.boundingBox
    const all = (kind: Anchor['kind']) => model.anchors.filter((a) => a.kind === kind)
    return {
      ...model,
      style: o.style,
      width: box ? box.max.x - box.min.x : 0,
      depth: box ? box.max.z - box.min.z : 0,
      height: box ? box.max.y : 0,
      enterable: style.enterable ?? false,
      doors: all('door'),
      windows: all('window'),
      chimneys: all('chimney'),
    }
  },
}
