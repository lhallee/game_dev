import { defineScene } from '@gf/story'
import { edda } from './people.ts'
import { bellHill, hollowmere } from './places.ts'

/** Reads top to bottom. Lines and `wait` take time, and everything else happens at once. */
export const arrival = defineScene({
  id: 'arrival',
  cast: { edda },
  at: hollowmere,
  cues: [
    { fade: 'in', seconds: 2 },
    // Over the roofs, toward the hill where the bell should be ringing.
    { shot: 'wide', look: hollowmere, toward: bellHill, from: [0, 21, 64], to: [0, 16, 52], seconds: 7 },
    { wait: 2 },
    { title: 'Hollowmere', subtitle: 'The ninety-first quiet morning', seconds: 3.5 },
    { wait: 4 },
    { shot: 'close', look: 'edda', seconds: 5 },
    ['edda', 'Any moment now.', { mood: 'tired' }],
    { wait: 1.2 },
    ['edda', 'No. Of course not.'],
  ],
})

export const rungEnding = defineScene({
  id: 'rung-ending',
  cast: { edda },
  at: hollowmere,
  cues: [
    { color: 'relief', seconds: 2 },
    // The view the story opened with. This time the hill answers.
    { shot: 'wide', look: hollowmere, toward: bellHill, from: [0, 16, 52], to: [0, 25, 72], seconds: 12 },
    { sound: 'bell/large' },
    { wait: 2.6 },
    { sound: 'bell/large' },
    ['narrator', 'You could hear it three valleys away. By the third stroke, somebody was answering.'],
    { sound: 'bell/large' },
    { wait: 2 },
    { fade: 'out', seconds: 2.5 },
  ],
})
export const keptEnding = defineScene({
  id: 'kept-ending',
  cast: { edda },
  at: hollowmere,
  cues: [
    { color: 'calm', seconds: 2 },
    { shot: 'two-shot', look: 'edda', seconds: 8 },
    ['narrator', 'Nobody in Hollowmere is ever on time anymore. Nobody has complained.'],
    { wait: 1.5 },
    { fade: 'out', seconds: 2.5 },
  ],
})
