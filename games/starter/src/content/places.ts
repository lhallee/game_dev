import { definePlace } from '@gf/story'

// Positions are in meters: +x is east, +z is south. With `within`, they count from the middle of that place.

export const hollowmere = definePlace({
  id: 'hollowmere',
  name: 'Hollowmere',
  kind: 'settlement',
  at: [-3072, 2048],
  radius: 90,
  // What the houses look like. Leave it out and a settlement stays an open place.
  look: 'cottage',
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
  at: [-2690, 1945],
  radius: 60,
  about: 'It used to be the short way. Now it’s the quiet way.',
})
export const bellHill = definePlace({
  id: 'bell-hill',
  name: 'Bell Hill',
  kind: 'landmark',
  at: [-2256, 1824],
  radius: 34,
  about: 'You can see the whole valley from here, which means the whole valley could hear the bell.',
})
