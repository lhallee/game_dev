import { defineDeed, defineFaction, defineNpc, defineSchedule, weatherIs } from '@gf/story'
import { dam, forge, garden, hall, inn, islaHouse, marenHouse, uplandCamp } from './places.ts'

export const villagers = defineFaction({
  id: 'reedwater-folk',
  name: 'People of Reedwater',
  // How they judge what they hear about you: positive tags raise your standing, negative ones lower it.
  values: { peace: 1, courage: 1, generosity: 1, harm: -1 },
})
export const uplanders = defineFaction({
  id: 'uplanders',
  name: 'Upland families',
  values: { peace: 2, honesty: 1, harm: -3 },
  relations: { 'reedwater-folk': -20 },
})

/** An ordinary day: hour, activity, place. 'home' and 'work' mean each person's own. */
export const villageDay = defineSchedule({
  id: 'village-day',
  day: [
    [6, 'eat', 'home'],
    [8, 'work', 'work'],
    [12, 'eat', inn],
    [13, 'work', 'work'],
    [18, 'socialize', inn],
    [21.5, 'sleep', 'home'],
  ],
  except: [
    {
      if: weatherIs('storm'),
      day: [
        [7, 'rest', 'home'],
        [21, 'sleep', 'home'],
      ],
    },
  ],
})

export const maren = defineNpc({
  id: 'maren',
  name: 'Maren',
  title: 'Elder of Reedwater',
  role: 'elder',
  faction: villagers,
  home: marenHouse,
  work: hall,
  schedule: villageDay,
  bonds: { tobin: 40, isla: 25 },
})
export const tobin = defineNpc({
  id: 'tobin',
  name: 'Tobin',
  title: 'Smith',
  role: 'smith',
  faction: villagers,
  home: forge,
  work: forge,
  schedule: villageDay,
  bonds: { maren: 40, isla: -10 },
})
export const isla = defineNpc({
  id: 'isla',
  name: 'Isla',
  title: 'Herbalist',
  role: 'herbalist',
  faction: villagers,
  home: islaHouse,
  work: garden,
  // Herbs are cut at dawn, so she keeps her own hours.
  schedule: [
    [5, 'work', 'work'],
    [11, 'rest', 'home'],
    [15, 'work', 'work'],
    [19, 'socialize', inn],
    [21, 'sleep', 'home'],
  ],
  bonds: { maren: 25, tobin: -10 },
})
export const corin = defineNpc({
  id: 'corin',
  name: 'Corin',
  title: 'Keeper of the dam',
  role: 'builder',
  faction: uplanders,
  home: uplandCamp,
  work: dam,
  schedule: [
    [6, 'work', 'work'],
    [20, 'eat', 'home'],
    [22, 'sleep', 'home'],
  ],
})

// Deeds are what people remember and repeat. `fame` is how eagerly they repeat it.
export const sharedTheRiver = defineDeed({
  id: 'shared-the-river',
  name: 'Settled the river dispute',
  tags: { peace: 2, generosity: 1 },
  fame: 0.9,
})
export const brokeTheDam = defineDeed({ id: 'broke-the-dam', name: 'Broke the upland dam', tags: { courage: 2, harm: 1 }, fame: 1 })
