import type { GroundKind } from '../types.ts'

export type TownKind = 'city' | 'town' | 'village' | 'farm' | 'castle' | 'temple' | 'port' | 'camp' | 'ruin'
export type WallKind = 'stone' | 'earth' | 'timber' | 'brick' | 'moat'

export interface Spot {
  x: number
  z: number
}

/** A place a story needs: it stands exactly here, and the town grows around it. */
export interface FixedLot extends Spot {
  id: string
  /** What it's for, such as `inn` or `forge`. The town's customs say which building that means. */
  role?: string
  /** A building style, for something the customs wouldn't choose. */
  style?: string
  /** Radians. By default it faces the nearest street. */
  yaw?: number
}

/** Everything a town follows from. The same site on the same land always gives the same town. */
export interface TownSite extends Spot {
  id: string
  name?: string
  /** Meters from the middle to the last houses. */
  radius: number
  /** Default `village`. */
  kind?: TownKind
  /** Building style of the homes, or several with the most common first. Decides what else the town has: see `defineTownCustoms`. */
  style: string | readonly string[]
  /** How many live here. By default the radius decides. */
  people?: number
  seed?: number
  fixed?: readonly FixedLot[]
  /** A wall around it. By default the customs decide. */
  wall?: { kind: WallKind; ring?: readonly Spot[] } | null
  /** Meters from the middle to the last fields. 0 for none. */
  fields?: number
  /** Roads that pass through. The main street follows them. */
  roads?: readonly { points: readonly Spot[]; width: number }[]
}

/** What planning needs to know about the land. A `Land` service will do. */
export interface TownGround {
  heightAt(x: number, z: number): number
  /** Height of the water's surface, or null where it's dry. */
  waterAt(x: number, z: number): number | null
  kindAt?(x: number, z: number): GroundKind
}

export interface Street {
  /** The middle of the street. `y` is the height of its evened-out surface. */
  points: { x: number; y: number; z: number }[]
  /** Meters from edge to edge. */
  width: number
  ground: GroundKind
  paved: boolean
  /** 0 for the main street, 1 for side streets, 2 for lanes. */
  rank: number
  /** The last point leads back to the first. */
  closed: boolean
}

/** A piece of open ground that's kept even. A round one has `round` equal to half its width. */
export interface Square extends Spot {
  /** Height of its middle. */
  y: number
  /** Meters it rises for each meter to the east and to the south, because leveling a hillside would leave a pit. */
  tilt: Spot
  yaw: number
  width: number
  depth: number
  /** Radius of its corners. */
  round: number
  ground: GroundKind
}

/** How to make a building. Lots that agree on all of this share one model. */
export interface HouseModel {
  style: string
  seed: number
  /** Wall to wall, when the style's own size won't do. */
  size?: readonly [number, number]
  doors: 'closed' | 'open' | 'none'
  wear: number
}

export interface Lot extends Spot {
  /** The story's id for a fixed lot, and otherwise the site's id with a number. */
  id: string
  /** `home`, or what the building is for. */
  role: string
  fixed: boolean
  model: HouseModel
  /** Ground level. The land is flat here. */
  y: number
  yaw: number
  /** Footprint with eaves and porches, in meters. */
  width: number
  depth: number
  /** The footprint around where the model stands, before turning: least x and z, then greatest. */
  box: readonly [number, number, number, number]
  /** Where someone stands to knock. */
  door: Spot
  /** Where the path from the door meets a street or the square. */
  way: Spot
}

export interface TownProp extends Spot {
  /** A name from `props` in `@gf/procgen`. */
  prop: string
  variant?: string
  yaw: number
  seed: number
  /** For fences and walls: meters of one section, which runs along its own X axis. */
  length?: number
  /** For bridges: meters from bank to bank, along its own Z axis. */
  span?: number
  /** The height it stands at, for things that don't stand on the ground right below them. */
  y?: number
}

/** A worked piece of land: a kitchen garden, a grain field, a pasture. */
export interface Plot extends Spot {
  yaw: number
  width: number
  depth: number
  ground: GroundKind
}

export interface TownWall {
  kind: WallKind
  /** A closed line. The last point leads back to the first. */
  ring: Spot[]
  /** Openings where streets pass. `yaw` faces out. */
  gates: { x: number; z: number; yaw: number; width: number }[]
  height: number
}

export interface TownPlan {
  site: TownSite
  /** Everything it touches, fields included: least x and z, then greatest. */
  bounds: readonly [number, number, number, number]
  /** Meters from the middle within which it's built up. */
  radius: number
  /** Share of the people who found room for a home, 0..1. Steep or wet ground leaves many without. */
  housed: number
  square: Square | null
  streets: Street[]
  lots: Lot[]
  props: TownProp[]
  gardens: Plot[]
  fields: Plot[]
  walls: TownWall[]
  /** What grows between the houses. Null leaves it to the land. */
  green: GroundKind | null
}
