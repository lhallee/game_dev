import { defineGame } from '@gf/kit'
import { defineColorScript } from '@gf/render'
import { folio } from '@gf/ui'
import { noiseSource } from '@gf/world'
import { content } from './content/index.ts'
import { edda } from './looks.ts'

/** Light and color for each part of the story. Quests, scenes, and chapters pick one by name with `color`. */
const colors = defineColorScript({
  calm: {},
  morning: { sky: '#fff4e2', fog: { density: 0.0011, color: '#f3dcc0', tint: 0.5 }, grade: { temperature: 0.12, saturation: 1.05 } },
  road: { sky: '#ffffff', grade: { contrast: 1.04 } },
  dread: {
    sky: '#c9c2e0',
    exposure: -0.35,
    fog: { density: 0.004, color: '#6c6786', tint: 0.7 },
    grade: { saturation: 0.82, temperature: -0.18 },
  },
  relief: { sky: '#fff0d8', exposure: 0.15, grade: { temperature: 0.2, saturation: 1.12 } },
})

export default defineGame({
  id: 'starter',
  title: 'The Quiet Bell',
  tagline: 'Somebody has to go up and see.',
  version: '0.1',

  // For a real place, swap in earthSource({ frame: placeFrame({ lat: 62.1, lon: 7.09 }), era: ..., date: ... }).
  world: {
    land: noiseSource({ preset: 'fjords', seed: 1 }),
    hour: 7.5,
    facing: 70,
    plants: 'temperate deciduous',
    weather: 'fair',
    roads: [{ id: 'old-road', name: 'The Old Road', through: ['hollowmere', 'old-road', 'bell-hill'] }],
  },

  look: { style: 'painterly', theme: folio, colors, opening: { distance: 46, height: 12, facing: 80, hour: 6.8 } },

  hero: {
    look: 'traveler',
    weapons: ['longsword'],
    spells: ['storm-needle', 'briar-snare', 'still-mirror'],
    ultimate: 'candle-to-sun',
    refill: { 'seed-bread': 3 },
  },

  content,
  looks: [edda],
  tips: [
    'Slide downhill, then jump. Speed you earn is speed you keep.',
    'Raise your guard as a blow lands and it costs the other side instead.',
    'Still Mirror sends a spell home if you raise it at the last moment.',
    'A dash gets you out of almost anything, including your own bad ideas.',
  ],
  credits: [{ heading: 'Made with', names: [{ name: 'Game factory' }] }],
})
