import { defineFaction, defineNpc, defineSchedule } from '@gf/story'
import { eddaHouse, forge, inn } from './places.ts'

export const villagers = defineFaction({
  id: 'hollowmere-folk',
  name: 'People of Hollowmere',
  values: { courage: 1, kindness: 1, harm: -2 },
})

/** Hour, activity, place. 'home' and 'work' are each person's own. */
export const day = defineSchedule({
  id: 'village-day',
  day: [
    [6, 'eat', 'home'],
    [7, 'work', 'work'],
    [18, 'socialize', inn],
    [22, 'sleep', 'home'],
  ],
})

export const edda = defineNpc({
  id: 'edda',
  name: 'Edda',
  title: 'Bell-keeper',
  role: 'elder',
  faction: villagers,
  home: eddaHouse,
  work: eddaHouse,
  schedule: day,
})
export const bram = defineNpc({
  id: 'bram',
  name: 'Bram',
  title: 'Smith',
  role: 'smith',
  faction: villagers,
  home: forge,
  work: forge,
  schedule: day,
})
