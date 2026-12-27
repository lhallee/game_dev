import { defineEncounter, defineWorldEvent, during, giveItem } from '@gf/story'
import { bread } from './items.ts'
import { dam, riverRoad } from './places.ts'

export const roadBoars = defineEncounter({
  id: 'road-boars',
  name: 'Bristlebacks on the road',
  at: riverRoad,
  // Worth fighting whenever the player gets here.
  level: 'player',
  waves: [
    { spawn: { bristleback: 2 } },
    // The next wave arrives when one is left standing, so there's never a lull.
    { spawn: { bristleback: 2 }, when: { left: 1 }, from: 'behind' },
  ],
})

export const wardenFight = defineEncounter({
  id: 'warden-fight',
  name: 'The Warden of the deep pool',
  at: dam,
  trigger: 'manual',
  waves: [{ spawn: { 'the-warden': 1 } }],
  arena: { radius: 26, lock: true },
  music: 'boss',
})

// Small things that can happen anywhere they make sense.
export const strayBoar = defineWorldEvent({
  id: 'stray-bristleback',
  where: { kinds: ['wild'], away: 200 },
  weight: 3,
  cooldown: 12,
  fight: { bristleback: 1 },
})
export const travelingBaker = defineWorldEvent({
  id: 'traveling-baker',
  where: { kinds: ['wild'] },
  if: during(8, 17),
  weight: 1,
  cooldown: 48,
  do: giveItem(bread, 2),
})
