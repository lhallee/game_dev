import { definePlace } from '@gf/story'
import { spots } from '../world.ts'

// With `within`, positions count from the middle of that place, in meters: +x is east, +z is south.

export const hollowmere = definePlace({
  id: 'hollowmere',
  name: 'Hollowmere',
  kind: 'settlement',
  at: spots.village,
  radius: 90,
  people: 60,
  safe: true,
  known: true,
  about: 'Sixty people, ninety goats, and a bell nobody has heard since autumn.',
})
export const inn = definePlace({
  id: 'inn',
  name: 'The Low Lantern',
  kind: 'building',
  within: hollowmere,
  at: [24, -14],
  radius: 9,
  look: 'inn',
})
export const forge = definePlace({
  id: 'forge',
  name: 'The forge',
  kind: 'building',
  within: hollowmere,
  at: [-26, 12],
  radius: 8,
  look: 'forge',
})
export const eddaHouse = definePlace({
  id: 'edda-house',
  name: 'Edda’s house',
  kind: 'building',
  within: hollowmere,
  at: [4, 26],
  radius: 7,
})

export const oldRoad = definePlace({
  id: 'old-road',
  name: 'The old road',
  kind: 'wild',
  at: spots.road,
  radius: 60,
  about: 'It used to be the short way. Now it’s the quiet way.',
})
export const bellHill = definePlace({
  id: 'bell-hill',
  name: 'Bell Hill',
  kind: 'landmark',
  at: spots.hill,
  radius: 34,
  about: 'You can see the whole valley from here, which means the whole valley could hear the bell.',
})
export const belfry = definePlace({
  id: 'belfry',
  name: 'The bell',
  kind: 'landmark',
  within: bellHill,
  // Behind the Warden, for whoever comes up the road.
  at: [31, -9],
  radius: 6,
  look: 'bell-tower',
  known: true,
})
