import type { GroundKind } from '../types.ts'
import type { TownKind, WallKind } from './types.ts'

/** Something that stands in a yard or beside a wall. */
export interface YardProp {
  /** A name from `props` in `@gf/procgen`. */
  prop: string
  variant?: string
  /** Share of the yards that have it, 0..1. */
  chance: number
  /**
   *   side, back   against that wall of the house
   *   front        against the front, beside the door
   *   yard         out in the open, behind or beside the house
   *   street       at the edge of the street, by the door
   */
  where: 'side' | 'back' | 'front' | 'yard' | 'street'
  /** Degrees to turn it from facing away from the house. */
  turn?: number
  /** How many stand together. Default 1. */
  count?: readonly [number, number]
  kinds?: readonly TownKind[]
}

/** A building that isn't a home, and when a town has one. */
export interface PublicBuilding {
  role: string
  /** The town has one from this many people, and another for every `per` more. */
  from: number
  per?: number
  /**
   *   square   facing the square
   *   street   on the main street, near the middle
   *   edge     among the last houses
   *   high     where the ground is highest
   *   yard     behind or beside a home, as barns are
   *   middle   on the square itself
   */
  where: 'square' | 'street' | 'edge' | 'high' | 'yard' | 'middle'
  kinds?: readonly TownKind[]
}

/** Something that stands on the square. */
export interface CivicProp {
  prop: string
  variant?: string
  where: 'middle' | 'rim'
  from?: number
  count?: readonly [number, number]
  kinds?: readonly TownKind[]
}

/** A building style, or one with a size of its own: width and depth, wall to wall. */
export type RoleStyle = string | { style: string; size?: readonly [number, number] }

export interface TownCustoms {
  /** Towns whose homes are built like this follow these customs. */
  style: string | readonly string[]
  /** `street` lines houses up along streets. `ring` sets them around an open middle. Default `street`. */
  layout?: 'street' | 'ring'
  /** People under one roof. Default 5.2. */
  household?: number
  /** Other homes mixed in: how common next to the first style, and how far from the middle they go as a share of the radius. */
  homes?: readonly { style: string; share: number; within?: number; beyond?: number; kinds?: readonly TownKind[] }[]
  /** Which building a role means here. Story places name roles too. Anything missing looks like a home. */
  roles?: Readonly<Record<string, RoleStyle>>
  publics?: readonly PublicBuilding[]
  yard?: readonly YardProp[]
  /** What stands around a building with this role, instead of `yard`. */
  work?: Readonly<Record<string, readonly YardProp[]>>
  square?: readonly CivicProp[]
  /** Repeated along both sides of the main street, `every` so many meters. */
  street?: readonly { prop: string; variant?: string; every: number; kinds?: readonly TownKind[] }[]
  /** Where the main street leaves the town. */
  ends?: readonly { prop: string; variant?: string; kinds?: readonly TownKind[] }[]
  /** Along the nearest shore. */
  shore?: readonly { prop: string; variant?: string; count: readonly [number, number] }[]
  /** Share of homes with a garden behind them, and what goes around it. */
  gardens?: number
  fences?: readonly string[]
  /** Fields around the town: what grows, whether pastures are fenced, and what's left standing in them. */
  fields?: { grounds: readonly GroundKind[]; fence?: string; stacks?: { prop: string; variant?: string } } | null
  /** Ground of the main street and square, and of the lanes. The default is packed earth. */
  paving?: Partial<Record<TownKind | 'any', { main: GroundKind; lanes: GroundKind }>>
  /** Built around towns with at least this many people. */
  wall?: { kind: WallKind; from: number; tower?: string } | null
}

const registry = new Map<string, TownCustoms>()

/**
 * Say how people who build in a certain style lay out a town and what they
 * keep around the house. A later entry for the same style replaces the
 * earlier one. Styles without an entry get streets of homes and nothing else.
 *
 *   defineTownCustoms({
 *     style: 'reed-hut', layout: 'ring', household: 6,
 *     publics: [{ role: 'hall', from: 60, where: 'middle' }],
 *     yard: [{ prop: 'basket', chance: 0.6, where: 'front' }],
 *     shore: [{ prop: 'canoe', count: [2, 5] }],
 *   })
 */
export function defineTownCustoms(c: TownCustoms): TownCustoms {
  for (const s of typeof c.style === 'string' ? [c.style] : c.style) registry.set(s, c)
  return c
}

export const townCustoms = {
  get styles(): string[] {
    return [...registry.keys()]
  },
  /** The customs of a style. Homes and nothing else if nobody described them. */
  of: (style: string): TownCustoms => registry.get(style) ?? { style },
}

const TOWNS: TownKind[] = ['town', 'city', 'port']
const COUNTRY: TownKind[] = ['village', 'farm']

/** Around houses that burn wood and keep animals. */
const farmyard: YardProp[] = [
  { prop: 'woodpile', chance: 0.62, where: 'side' },
  { prop: 'barrel', chance: 0.4, where: 'side' },
  { prop: 'bench', chance: 0.34, where: 'front' },
  { prop: 'bucket', chance: 0.25, where: 'front' },
  { prop: 'chopping-block', chance: 0.32, where: 'yard' },
  { prop: 'laundry', chance: 0.24, where: 'yard' },
  { prop: 'tool-rack', chance: 0.2, where: 'back' },
  { prop: 'crate', chance: 0.18, where: 'back', count: [1, 2] },
  { prop: 'basket', chance: 0.2, where: 'back' },
  { prop: 'wheelbarrow', chance: 0.14, where: 'side', turn: 90 },
  { prop: 'cart', chance: 0.14, where: 'yard', turn: 60, kinds: COUNTRY },
  { prop: 'hay', chance: 0.16, where: 'yard', kinds: COUNTRY },
]

/** What tells a smithy, an inn, or a barn apart when the building itself could be anyone's. */
const trades: Record<string, YardProp[]> = {
  inn: [
    { prop: 'bench', variant: 'back', chance: 1, where: 'front' },
    { prop: 'barrel', chance: 1, where: 'side', count: [2, 3] },
    { prop: 'trough', chance: 0.9, where: 'street' },
    { prop: 'cart', chance: 0.7, where: 'side', turn: 90 },
    { prop: 'crate', chance: 0.8, where: 'back', count: [2, 3] },
    { prop: 'lamp-post', chance: 1, where: 'street' },
  ],
  forge: [
    { prop: 'anvil', chance: 1, where: 'front' },
    { prop: 'grindstone', chance: 1, where: 'front' },
    { prop: 'bucket', chance: 0.8, where: 'front' },
    { prop: 'tool-rack', chance: 1, where: 'side' },
    { prop: 'woodpile', chance: 1, where: 'side' },
    { prop: 'wheel', chance: 0.7, where: 'side' },
    { prop: 'crate', chance: 0.8, where: 'back', count: [1, 2] },
  ],
  barn: [
    { prop: 'hay', chance: 0.9, where: 'yard' },
    { prop: 'hay', variant: 'bale', chance: 0.6, where: 'side', count: [1, 3] },
    { prop: 'trough', chance: 0.7, where: 'side' },
    { prop: 'cart', variant: 'hay', chance: 0.5, where: 'yard', turn: 30 },
    { prop: 'pitchfork', chance: 0.6, where: 'front' },
    { prop: 'wheelbarrow', chance: 0.4, where: 'side', turn: 90 },
  ],
  mill: [
    { prop: 'sack', chance: 1, where: 'front', count: [2, 4] },
    { prop: 'cart', variant: 'loaded', chance: 0.9, where: 'side', turn: 90 },
    { prop: 'barrel', chance: 0.7, where: 'side', count: [1, 2] },
  ],
  hall: [
    { prop: 'bench', chance: 1, where: 'front' },
    { prop: 'banner', chance: 1, where: 'street' },
    { prop: 'woodpile', chance: 1, where: 'side' },
  ],
  chapel: [
    { prop: 'grave', chance: 1, where: 'yard', count: [5, 9] },
    { prop: 'bench', chance: 0.5, where: 'front' },
  ],
  keep: [
    { prop: 'banner', chance: 1, where: 'street' },
    { prop: 'brazier', chance: 1, where: 'front' },
    { prop: 'training-dummy', chance: 1, where: 'yard', count: [1, 3] },
    { prop: 'barrel', chance: 0.8, where: 'side', count: [1, 3] },
  ],
}

const oldPublics: PublicBuilding[] = [
  { role: 'chapel', from: 90, per: 1600, where: 'square', kinds: ['village', 'town', 'city', 'port', 'castle'] },
  { role: 'inn', from: 60, per: 900, where: 'square', kinds: ['village', 'town', 'city', 'port'] },
  { role: 'forge', from: 45, per: 700, where: 'street' },
  { role: 'barn', from: 5, per: 52, where: 'yard', kinds: COUNTRY },
  { role: 'keep', from: 1, per: 1e9, where: 'high', kinds: ['castle'] },
  { role: 'stall', from: 160, per: 260, where: 'middle', kinds: ['village', 'town', 'city', 'port'] },
]

const oldSquare: CivicProp[] = [
  { prop: 'well', where: 'middle' },
  { prop: 'notice-board', where: 'rim', from: 30 },
  { prop: 'bench', where: 'rim', from: 30, count: [1, 3] },
  { prop: 'statue', where: 'middle', from: 700, kinds: TOWNS },
  { prop: 'cart', variant: 'loaded', where: 'rim', from: 90 },
  { prop: 'crate', where: 'rim', from: 160, count: [2, 5] },
  { prop: 'barrel', where: 'rim', from: 160, count: [1, 4] },
]

const packed = { main: 'road', lanes: 'dirt' } as const
const cobbled = {
  any: packed,
  town: { main: 'cobble', lanes: 'road' },
  port: { main: 'cobble', lanes: 'road' },
  city: { main: 'cobble', lanes: 'cobble' },
} as const

const oldRoles = {
  inn: 'inn',
  chapel: 'chapel',
  barn: 'barn',
  mill: 'barn',
  stable: 'barn',
  keep: 'keep',
  tower: 'round-tower',
  watch: 'watchtower',
  stall: 'market-stall',
  workshop: 'workshop',
} as const

defineTownCustoms({
  style: 'cottage',
  homes: [
    { style: 'townhouses', share: 1.6, within: 0.6, kinds: ['town', 'port'] },
    { style: 'townhouses', share: 6, within: 0.9, kinds: ['city'] },
  ],
  roles: { ...oldRoles, hall: { style: 'cottage', size: [9.5, 6.4] }, forge: { style: 'cottage', size: [8.6, 5.8] } },
  publics: oldPublics,
  yard: farmyard,
  work: trades,
  square: oldSquare,
  street: [{ prop: 'lamp-post', every: 26, kinds: TOWNS }],
  ends: [{ prop: 'signpost' }],
  shore: [{ prop: 'rowboat', variant: 'beached', count: [1, 3] }],
  gardens: 0.62,
  fences: ['picket-fence', 'wattle-fence', 'rail-fence'],
  fields: { grounds: ['crops', 'crops', 'meadow', 'dirt'], fence: 'rail-fence', stacks: { prop: 'hay' } },
  paving: cobbled,
})

defineTownCustoms({
  style: 'plank-house',
  roles: { ...oldRoles, hall: { style: 'plank-house', size: [11, 6.8] }, forge: 'plank-house' },
  publics: oldPublics,
  yard: farmyard,
  work: trades,
  square: oldSquare,
  street: [{ prop: 'lamp-post', every: 28, kinds: TOWNS }],
  ends: [{ prop: 'signpost' }],
  shore: [{ prop: 'rowboat', variant: 'beached', count: [2, 4] }],
  gardens: 0.6,
  fences: ['rail-fence', 'picket-fence'],
  fields: { grounds: ['crops', 'crops', 'meadow', 'dirt'], fence: 'rail-fence', stacks: { prop: 'hay' } },
  paving: { any: packed, city: { main: 'cobble', lanes: 'road' } },
})

defineTownCustoms({
  style: 'log-cabin',
  roles: {
    ...oldRoles,
    inn: { style: 'log-cabin', size: [9, 6] },
    hall: { style: 'log-cabin', size: [9.5, 6.2] },
    forge: 'log-cabin',
    chapel: { style: 'log-cabin', size: [7, 9] },
  },
  publics: [
    { role: 'hall', from: 60, per: 1e9, where: 'square' },
    { role: 'forge', from: 50, per: 700, where: 'street' },
    { role: 'barn', from: 24, per: 34, where: 'yard' },
    { role: 'watch', from: 120, per: 1e9, where: 'edge' },
  ],
  yard: [
    { prop: 'drying-rack', variant: 'hide', chance: 0.3, where: 'yard' },
    { prop: 'sled', chance: 0.16, where: 'side', turn: 90 },
    ...farmyard,
  ],
  work: trades,
  square: [
    { prop: 'well', where: 'middle' },
    { prop: 'log-seat', where: 'rim', count: [1, 3] },
    { prop: 'notice-board', where: 'rim', from: 60 },
  ],
  ends: [{ prop: 'signpost' }],
  shore: [{ prop: 'canoe', count: [1, 3] }],
  gardens: 0.5,
  fences: ['rail-fence'],
  fields: { grounds: ['crops', 'meadow', 'dirt'], fence: 'rail-fence', stacks: { prop: 'hay' } },
})

defineTownCustoms({
  style: 'longhall',
  household: 14,
  homes: [{ style: 'turf-house', share: 0.7 }],
  roles: {
    hall: { style: 'longhall', size: [8.4, 20] },
    inn: 'longhall',
    forge: 'turf-house',
    barn: 'turf-house',
    watch: 'watchtower',
    shed: 'turf-house',
  },
  publics: [
    { role: 'forge', from: 40, per: 400, where: 'street' },
    { role: 'watch', from: 220, per: 1e9, where: 'edge' },
  ],
  yard: [
    { prop: 'woodpile', chance: 0.9, where: 'side', count: [1, 2] },
    { prop: 'drying-rack', chance: 0.5, where: 'yard' },
    { prop: 'barrel', chance: 0.5, where: 'side', count: [1, 2] },
    { prop: 'bench', chance: 0.4, where: 'front' },
    { prop: 'sled', chance: 0.25, where: 'side', turn: 90 },
    { prop: 'chopping-block', chance: 0.4, where: 'yard' },
    { prop: 'hay', chance: 0.2, where: 'yard' },
    { prop: 'grindstone', chance: 0.2, where: 'front' },
  ],
  work: { forge: trades.forge, hall: trades.hall },
  square: [
    { prop: 'rune-stone', variant: 'asleep', where: 'middle' },
    { prop: 'campfire', variant: 'cold', where: 'middle' },
    { prop: 'log-seat', where: 'rim', count: [2, 4] },
  ],
  shore: [
    { prop: 'rowboat', variant: 'beached', count: [2, 5] },
    { prop: 'drying-rack', variant: 'fish', count: [2, 5] },
  ],
  gardens: 0.4,
  fences: ['wattle-fence'],
  fields: { grounds: ['crops', 'meadow', 'meadow'], fence: 'wattle-fence', stacks: { prop: 'hay' } },
  wall: { kind: 'timber', from: 400, tower: 'watchtower' },
})

defineTownCustoms({
  style: 'turf-house',
  household: 6,
  roles: {
    hall: { style: 'turf-house', size: [9.5, 6] },
    barn: 'turf-house',
    forge: 'turf-house',
    inn: { style: 'turf-house', size: [9.5, 6] },
    chapel: { style: 'turf-house', size: [6, 9] },
  },
  publics: [{ role: 'hall', from: 70, per: 1e9, where: 'square' }],
  yard: [
    { prop: 'drying-rack', chance: 0.55, where: 'yard' },
    { prop: 'woodpile', chance: 0.4, where: 'side' },
    { prop: 'barrel', chance: 0.4, where: 'side' },
    { prop: 'sled', chance: 0.3, where: 'side', turn: 90 },
    { prop: 'bucket', chance: 0.3, where: 'front' },
    { prop: 'hay', chance: 0.25, where: 'yard' },
  ],
  square: [
    { prop: 'well', where: 'middle' },
    { prop: 'cairn', where: 'rim' },
  ],
  shore: [
    { prop: 'rowboat', variant: 'beached', count: [2, 4] },
    { prop: 'drying-rack', variant: 'fish', count: [2, 4] },
  ],
  gardens: 0.4,
  fences: ['stone-wall'],
  fields: { grounds: ['meadow', 'meadow', 'crops'], fence: 'stone-wall', stacks: { prop: 'hay' } },
})

defineTownCustoms({
  style: ['townhouses', 'painted-houses'],
  // Each model is a row of three or four homes.
  household: 18,
  homes: [{ style: 'cottage', share: 0.5, beyond: 0.6, kinds: ['village', 'town', 'port'] }],
  roles: { ...oldRoles, forge: 'cottage' },
  publics: oldPublics,
  yard: [
    { prop: 'barrel', chance: 0.4, where: 'side', count: [1, 2] },
    { prop: 'crate', chance: 0.4, where: 'back', count: [1, 3] },
    { prop: 'laundry', chance: 0.3, where: 'yard' },
    { prop: 'bench', chance: 0.3, where: 'front' },
    { prop: 'cart', chance: 0.12, where: 'street', turn: 90 },
  ],
  work: trades,
  square: [{ prop: 'fountain', where: 'middle', from: 900 }, ...oldSquare],
  street: [{ prop: 'lamp-post', variant: 'iron', every: 24 }],
  ends: [{ prop: 'signpost' }],
  shore: [{ prop: 'rowboat', variant: 'beached', count: [2, 5] }],
  gardens: 0.15,
  fences: ['picket-fence'],
  fields: { grounds: ['crops', 'crops', 'meadow'], fence: 'rail-fence', stacks: { prop: 'hay' } },
  paving: { ...cobbled, any: { main: 'cobble', lanes: 'road' } },
})

defineTownCustoms({
  style: 'adobe-house',
  household: 6.5,
  roles: {
    stall: 'market-stall',
    hall: { style: 'adobe-house', size: [12, 8] },
    inn: { style: 'adobe-house', size: [11, 7] },
    temple: { style: 'adobe-house', size: [14, 11] },
    tower: 'round-tower',
  },
  publics: [
    { role: 'temple', from: 500, per: 9000, where: 'square' },
    { role: 'hall', from: 150, per: 3000, where: 'square' },
    { role: 'stall', from: 80, per: 160, where: 'middle' },
  ],
  yard: [
    { prop: 'urn', chance: 0.7, where: 'front', count: [1, 2] },
    { prop: 'basket', chance: 0.55, where: 'front' },
    { prop: 'urn', variant: 'jar', chance: 0.4, where: 'side', count: [1, 3] },
    { prop: 'sack', chance: 0.25, where: 'side', count: [1, 2] },
    { prop: 'laundry', chance: 0.25, where: 'yard' },
    { prop: 'bench', chance: 0.2, where: 'front' },
  ],
  square: [
    { prop: 'well', where: 'middle' },
    { prop: 'obelisk', where: 'middle', from: 900 },
    { prop: 'statue', variant: 'bowl', where: 'middle', from: 2000 },
    { prop: 'basket', variant: 'full', where: 'rim', count: [2, 6] },
    { prop: 'urn', where: 'rim', count: [2, 6] },
  ],
  shore: [{ prop: 'rowboat', variant: 'beached', count: [2, 6] }],
  gardens: 0.2,
  fences: ['stone-wall'],
  fields: { grounds: ['crops', 'crops', 'dirt'] },
  paving: { any: { main: 'dirt', lanes: 'dirt' } },
})

defineTownCustoms({
  style: 'paper-house',
  roles: {
    inn: { style: 'paper-house', size: [12, 8.4] },
    hall: { style: 'paper-house', size: [12.5, 9] },
    stall: 'market-stall',
    watch: 'watchtower',
  },
  publics: [
    { role: 'inn', from: 120, per: 260, where: 'street' },
    { role: 'hall', from: 300, per: 1e9, where: 'square' },
    { role: 'stall', from: 120, per: 320, where: 'middle' },
    { role: 'watch', from: 400, per: 2500, where: 'street' },
  ],
  yard: [
    { prop: 'stone-lantern', chance: 0.32, where: 'yard' },
    { prop: 'urn', variant: 'pot', chance: 0.3, where: 'front' },
    { prop: 'barrel', chance: 0.4, where: 'side', count: [1, 3] },
    { prop: 'woodpile', chance: 0.35, where: 'back' },
    { prop: 'basket', variant: 'tall', chance: 0.25, where: 'side' },
    { prop: 'broom', chance: 0.2, where: 'front' },
    { prop: 'laundry', chance: 0.2, where: 'yard' },
  ],
  square: [
    { prop: 'well', where: 'middle' },
    { prop: 'notice-board', where: 'rim' },
    { prop: 'shrine', variant: 'niche', where: 'rim' },
    { prop: 'stone-lantern', where: 'rim', count: [2, 4] },
  ],
  street: [{ prop: 'stone-lantern', every: 34 }],
  ends: [{ prop: 'shrine', variant: 'gate' }],
  shore: [{ prop: 'rowboat', variant: 'beached', count: [2, 5] }],
  gardens: 0.45,
  fences: ['picket-fence', 'wattle-fence'],
  // Rice, tea, and vegetables.
  fields: { grounds: ['crops', 'crops', 'crops', 'reed'] },
  paving: { any: packed },
})

defineTownCustoms({
  style: 'stilt-house',
  household: 6,
  roles: { hall: { style: 'stilt-house', size: [9.5, 7] }, inn: { style: 'stilt-house', size: [9, 6.6] }, stall: 'market-stall' },
  publics: [
    { role: 'hall', from: 90, per: 1e9, where: 'square' },
    { role: 'stall', from: 120, per: 300, where: 'middle' },
  ],
  yard: [
    { prop: 'drying-rack', variant: 'fish', chance: 0.45, where: 'yard' },
    { prop: 'urn', chance: 0.4, where: 'side', count: [1, 2] },
    { prop: 'basket', chance: 0.5, where: 'side', count: [1, 2] },
    { prop: 'canoe', chance: 0.16, where: 'side', turn: 90 },
    { prop: 'laundry', chance: 0.3, where: 'yard' },
  ],
  square: [
    { prop: 'campfire', variant: 'cold', where: 'middle' },
    { prop: 'log-seat', where: 'rim', count: [2, 4] },
  ],
  shore: [
    { prop: 'canoe', count: [3, 7] },
    { prop: 'drying-rack', variant: 'fish', count: [2, 4] },
  ],
  gardens: 0.3,
  fences: ['wattle-fence'],
  fields: { grounds: ['crops', 'reed'] },
  paving: { any: { main: 'dirt', lanes: 'dirt' } },
})

defineTownCustoms({
  style: 'villa',
  household: 3.4,
  roles: { inn: 'villa', hall: { style: 'villa', size: [13, 8.4] }, workshop: 'workshop' },
  publics: [{ role: 'hall', from: 200, per: 2500, where: 'square' }],
  yard: [
    { prop: 'bench', variant: 'back', chance: 0.4, where: 'yard' },
    { prop: 'urn', variant: 'pot', chance: 0.4, where: 'front', count: [1, 2] },
  ],
  square: [
    { prop: 'fountain', where: 'middle' },
    { prop: 'bench', variant: 'back', where: 'rim', count: [3, 6] },
  ],
  street: [{ prop: 'lamp-post', variant: 'iron', every: 30 }],
  gardens: 0.7,
  fences: ['picket-fence'],
  fields: { grounds: ['crops', 'meadow'], fence: 'rail-fence', stacks: { prop: 'hay', variant: 'bale' } },
  paving: { any: { main: 'cobble', lanes: 'cobble' } },
})

defineTownCustoms({
  style: 'workshop',
  household: 12,
  homes: [{ style: 'townhouses', share: 1.4 }],
  roles: { tower: 'watchtower' },
  yard: [
    { prop: 'steel-drum', chance: 0.7, where: 'side', count: [1, 4] },
    { prop: 'cargo-crate', chance: 0.6, where: 'side', count: [1, 2] },
    { prop: 'pipe-stack', chance: 0.4, where: 'back' },
    { prop: 'gears', chance: 0.25, where: 'back' },
    { prop: 'crate', chance: 0.5, where: 'back', count: [1, 3] },
    { prop: 'generator', chance: 0.2, where: 'side' },
  ],
  square: [
    { prop: 'floodlight', where: 'rim', count: [2, 3] },
    { prop: 'cargo-crate', where: 'rim', count: [2, 5] },
  ],
  street: [{ prop: 'lamp-post', variant: 'iron', every: 26 }],
  gardens: 0,
  fields: null,
  paving: { any: { main: 'cobble', lanes: 'cobble' } },
})

const barkYard: YardProp[] = [
  { prop: 'drying-rack', variant: 'hide', chance: 0.55, where: 'yard' },
  { prop: 'drying-rack', variant: 'herbs', chance: 0.35, where: 'yard' },
  { prop: 'woodpile', chance: 0.6, where: 'side' },
  { prop: 'basket', chance: 0.6, where: 'front' },
  { prop: 'basket', variant: 'full', chance: 0.4, where: 'side' },
  { prop: 'urn', variant: 'pot', chance: 0.35, where: 'front' },
  { prop: 'log-seat', chance: 0.3, where: 'yard' },
]

defineTownCustoms({
  style: 'bark-longhouse',
  layout: 'ring',
  household: 26,
  homes: [{ style: 'bark-lodge', share: 0.25 }],
  roles: { hall: { style: 'bark-longhouse', size: [6.4, 20] } },
  yard: barkYard,
  square: [
    { prop: 'cook-pot', where: 'middle' },
    { prop: 'log-seat', where: 'middle', count: [2, 4] },
    { prop: 'drying-rack', variant: 'fish', where: 'rim', count: [1, 3] },
    { prop: 'drying-rack', variant: 'hide', where: 'rim', count: [1, 2] },
  ],
  shore: [
    { prop: 'canoe', count: [3, 7] },
    { prop: 'drying-rack', variant: 'fish', count: [1, 3] },
  ],
  gardens: 0,
  fields: { grounds: ['crops', 'crops', 'dirt'] },
  paving: { any: { main: 'dirt', lanes: 'dirt' } },
  wall: { kind: 'timber', from: 90 },
})

defineTownCustoms({
  style: 'bark-lodge',
  layout: 'ring',
  household: 7,
  yard: barkYard,
  square: [
    { prop: 'cook-pot', where: 'middle' },
    { prop: 'log-seat', where: 'middle', count: [2, 4] },
    { prop: 'drying-rack', variant: 'hide', where: 'rim', count: [1, 3] },
  ],
  shore: [
    { prop: 'canoe', count: [2, 5] },
    { prop: 'drying-rack', variant: 'fish', count: [1, 2] },
  ],
  gardens: 0,
  fields: { grounds: ['crops', 'dirt'] },
  paving: { any: { main: 'dirt', lanes: 'dirt' } },
})
