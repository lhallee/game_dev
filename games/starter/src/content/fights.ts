import { defineBoss } from '@gf/ai'
import { theWarden } from '@gf/ai/bosses/samples/the-warden'
import { defineEncounter } from '@gf/story'
import { bellHill, oldRoad } from './places.ts'

export const roadWolves = defineEncounter({
  id: 'road-wolves',
  name: 'Wolves on the old road',
  at: oldRoad,
  level: 'player',
  waves: [
    { spawn: { 'ridge-wolf': 2 } },
    // More arrive while one is still standing, so the fight never goes quiet.
    { spawn: { 'ridge-wolf': 3 }, when: { left: 1 }, from: 'behind' },
  ],
})

/** A ready-made boss with a few things changed: a gentler one, for a first chapter. */
export const bellWarden = defineBoss({ ...theWarden, id: 'bell-warden', name: 'The Warden', title: 'Keeper of the quiet', hp: 2300 })

export const wardenFight = defineEncounter({
  id: 'warden-fight',
  name: 'The Warden of the bell',
  at: bellHill,
  level: 'player',
  waves: [{ spawn: { [bellWarden.id]: 1 } }],
  arena: { radius: 26, lock: true },
  music: 'boss',
})
