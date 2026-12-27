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

export const wardenFight = defineEncounter({
  id: 'warden-fight',
  name: 'The Warden of the bell',
  at: bellHill,
  waves: [{ spawn: { 'the-warden': 1 } }],
  arena: { radius: 26, lock: true },
  music: 'boss',
})
