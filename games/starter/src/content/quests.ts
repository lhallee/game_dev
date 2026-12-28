import { giveXp } from '@gf/rpg'
import { decide, defeat, defineFacts, defineQuest, giveItem, oneOf, reach, talk } from '@gf/story'
import { coin } from './items.ts'
import { edda } from './people.ts'
import { bellHill, oldRoad } from './places.ts'

/** What the story remembers. Each fact starts at the value here, and `oneOf` at its first. */
export const facts = defineFacts({ bell: oneOf(['silent', 'rung', 'kept']) })

export const quietBell = defineQuest({
  id: 'quiet-bell',
  name: 'The Quiet Bell',
  kind: 'main',
  giver: edda,
  summary: 'The bell above the valley has stopped, and nobody who went to look has said why.',
  start: 'ask',
  stages: {
    ask: {
      journal: 'Edda stands outside every morning at the same hour, looking up at the hill.',
      objectives: { edda: talk(edda, 'See what Edda is waiting for') },
      next: 'climb',
    },
    climb: {
      journal: 'Edda has kept the bell for thirty years. It stopped in autumn. She’d go herself, but her knees have opinions.',
      objectives: {
        hill: reach(bellHill, 'Climb Bell Hill', { before: true }),
        road: reach(oldRoad, 'Take the old road', { optional: true }),
        wolves: defeat('ridge-wolf', 5, 'Drive off the wolves', { at: oldRoad, optional: true }),
      },
      next: 'warden',
    },
    warden: {
      journal: 'Something is standing where the bell should be.',
      objectives: { warden: defeat('bell-warden', 1, 'Defeat the Warden') },
      next: 'return',
    },
    return: {
      journal: 'It was holding the clapper, wrapped in cloth. It wasn’t guarding the bell from people. It was guarding the quiet.',
      objectives: { edda: talk(edda, 'Bring the clapper to Edda') },
      next: 'choose',
    },
    choose: {
      journal: 'Edda says it’s your hand that carried it down, so it’s your say.',
      objectives: { choice: decide('bell', 'Decide what happens to the bell') },
      next: [{ if: facts.is('bell', 'rung'), go: 'rung' }, 'kept'],
    },
  },
  outcomes: {
    rung: { journal: 'You could hear it three valleys away.', rewards: [giveXp(300), giveItem(coin, 60)] },
    kept: { journal: 'Some mornings are better without a bell.', rewards: [giveXp(300), giveItem(coin, 60)] },
  },
})
