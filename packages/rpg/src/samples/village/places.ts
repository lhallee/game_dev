import { definePlace } from '@gf/story'

// Positions are meters from the world's center, or from the place named in `within`.
// Real-world games can write `at: { lat: 62.1, lon: 7.09 }` instead.

export const reedwater = definePlace({
  id: 'reedwater',
  name: 'Reedwater',
  kind: 'settlement',
  at: [0, 0],
  radius: 140,
  safe: true,
  known: true,
  about: 'A milling village on a slow bend of the river.',
})
export const inn = definePlace({ id: 'heron-inn', name: 'The Heron', kind: 'building', within: reedwater, at: [22, -8], radius: 9 })
export const hall = definePlace({ id: 'hall', name: 'Meeting hall', kind: 'building', within: reedwater, at: [-6, -14], radius: 10 })
export const forge = definePlace({ id: 'forge', name: 'The forge', kind: 'building', within: reedwater, at: [48, 20], radius: 8 })
export const garden = definePlace({
  id: 'herb-garden',
  name: 'Herb garden',
  kind: 'landmark',
  within: reedwater,
  at: [-52, 30],
  radius: 14,
})
export const mill = definePlace({ id: 'mill', name: 'The mill', kind: 'building', within: reedwater, at: [70, -46], radius: 12 })
export const marenHouse = definePlace({
  id: 'maren-house',
  name: "Maren's house",
  kind: 'building',
  within: reedwater,
  at: [-20, 18],
  radius: 6,
})
export const islaHouse = definePlace({
  id: 'isla-house',
  name: "Isla's cottage",
  kind: 'building',
  within: reedwater,
  at: [-66, 44],
  radius: 6,
})

export const riverRoad = definePlace({
  id: 'river-road',
  name: 'The river road',
  kind: 'wild',
  at: [30, -420],
  radius: 70,
  about: 'A cart track beside the water, or beside where the water should be.',
})
export const gorge = definePlace({
  id: 'alder-gorge',
  name: 'Alder Gorge',
  kind: 'wild',
  at: [60, -900],
  radius: 110,
  about: 'The river leaves the hills here, between walls of dark stone.',
})
export const dam = definePlace({
  id: 'dam',
  name: 'The dam',
  kind: 'landmark',
  within: gorge,
  at: [10, -60],
  radius: 24,
  about: 'New timber and old skill. Somebody meant this to last.',
})
export const uplandCamp = definePlace({
  id: 'upland-camp',
  name: 'Upland camp',
  kind: 'camp',
  within: gorge,
  at: [-40, -70],
  radius: 18,
  safe: true,
})
