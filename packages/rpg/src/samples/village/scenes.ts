import { defineScene } from '@gf/story'
import { corin, maren } from './people.ts'
import { dam, hall, mill, reedwater } from './places.ts'

/** Reads top to bottom. Lines and `wait` take time; everything else happens at once unless it says `hold`. */
export const arrival = defineScene({
  id: 'arrival',
  cast: { maren },
  at: reedwater,
  cues: [
    { fade: 'in', seconds: 2 },
    { shot: 'wide', look: mill, from: [30, 14, 40], to: [10, 9, 30], seconds: 7 },
    { sound: 'river-thin' },
    { wait: 2.5 },
    { title: 'Reedwater', subtitle: 'The first dry morning', seconds: 3 },
    { move: 'maren', to: hall, pace: 'walk' },
    { shot: 'close', look: 'maren', seconds: 4 },
    ['maren', 'Sixty years.', { mood: 'tired' }],
    { play: 'look-up', who: 'maren' },
    ['maren', 'Well. Somebody’s here, at least.'],
  ],
})

export const sharedEnding = defineScene({
  id: 'shared-ending',
  cast: { maren, corin },
  at: dam,
  cues: [
    { color: 'clear-morning', seconds: 3 },
    { shot: 'two-shot', look: 'maren', seconds: 6 },
    ['corin', 'Your turn. It sticks a little.'],
    { play: 'turn-key', who: 'maren', hold: 1.5 },
    { sound: 'river-full' },
    ['maren', 'So do I.', { mood: 'warm' }],
    { fade: 'out', seconds: 3 },
  ],
})

export const freedEnding = defineScene({
  id: 'freed-ending',
  cast: { maren },
  at: mill,
  cues: [
    { shot: 'wide', look: mill, from: [24, 10, 30], seconds: 6 },
    { sound: 'mill-wheel' },
    { wait: 2 },
    ['narrator', 'By noon the wheel was turning. By evening nobody was asking who had paid for it.'],
    { fade: 'out', seconds: 3 },
  ],
})

export const leftEnding = defineScene({
  id: 'left-ending',
  cast: {},
  at: reedwater,
  cues: [
    { shot: 'wide', look: reedwater, from: [0, 30, 120], seconds: 6 },
    ['narrator', 'Rivers find a way. Villages, not always.'],
    { fade: 'out', seconds: 3 },
  ],
})
