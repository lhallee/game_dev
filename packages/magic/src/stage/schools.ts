import type { Element } from '@gf/core'
import { defineRune, type RuneDef } from '@gf/vfx'
import type { SpellPhase } from '../cast/spell.ts'

/**
 * A family of spells. Each has its own rune circle, gestures, and sound, so a
 * player can tell what's coming from the first line drawn on the ground.
 */
export interface School {
  id: string
  name: string
  element: Element
  about: string
  /** Rune circle for the ground and the sky, and a small one for the hand. */
  rune: string
  small: string
  /** Animation clips by phase. */
  pose: Partial<Record<SpellPhase, string>>
}

export const schools = new Map<string, School>()
export function defineSchool(s: School): School {
  schools.set(s.id, s)
  return s
}
export function schoolOf(id: string): School {
  const s = schools.get(id)
  if (!s) throw new Error(`No school of magic named "${id}". Add it with defineSchool. Known: ${[...schools.keys()].join(', ')}`)
  return s
}

const pose = { gather: 'cast-gather', hold: 'cast-hold', release: 'cast-point', channel: 'cast-channel' }

defineSchool({
  id: 'ember',
  name: 'Ember',
  element: 'fire',
  rune: 'sun',
  small: 'spark',
  pose,
  about: 'Fire that grows, spreads, and remembers where it has been.',
})
defineSchool({
  id: 'rime',
  name: 'Rime',
  element: 'frost',
  rune: 'snow',
  small: 'snow',
  pose,
  about: 'Stillness. Water stops, sound stops, fire stops.',
})
defineSchool({
  id: 'storm',
  name: 'Storm',
  element: 'lightning',
  rune: 'storm',
  small: 'storm',
  pose,
  about: 'The shortest way between two points, and everything wet in between.',
})
defineSchool({ id: 'gale', name: 'Gale', element: 'wind', rune: 'gale', small: 'gale', pose, about: 'Air with somewhere to be.' })
defineSchool({ id: 'tide', name: 'Tide', element: 'water', rune: 'tide', small: 'tide', pose, about: 'The weight of the sea, borrowed.' })
defineSchool({
  id: 'verdant',
  name: 'Verdant',
  element: 'nature',
  rune: 'bloom',
  small: 'bloom',
  pose,
  about: 'A hundred years of growth in a breath.',
})
defineSchool({
  id: 'dawn',
  name: 'Dawn',
  element: 'light',
  rune: 'dawn',
  small: 'dawn',
  pose,
  about: 'Light with an edge, and light that puts things right.',
})
defineSchool({
  id: 'hollow',
  name: 'Hollow',
  element: 'void',
  rune: 'abyss',
  small: 'abyss',
  pose,
  about: 'Where weight goes when it leaves.',
})
defineSchool({
  id: 'hours',
  name: 'Hours',
  element: 'light',
  rune: 'dial',
  small: 'dial',
  pose,
  about: 'Moments, stretched, folded, and handed back.',
})
defineSchool({
  id: 'arcane',
  name: 'Arcane',
  element: 'physical',
  rune: 'seal',
  small: 'spark',
  pose,
  about: 'Magic with nothing added: force, line, and number.',
})

/** Circles for schools the effects package has no design for. */
export const schoolRunes: RuneDef[] = [
  defineRune({
    // Wind: broken arcs chasing each other, nothing closed.
    id: 'gale',
    elements: [
      { kind: 'dashes', r: 0.98, width: 0.012, count: 3, duty: 0.8, spin: 0.16, level: 1 },
      { kind: 'dashes', r: 0.93, width: 0.005, count: 3, duty: 0.62, spin: 0.16, phase: 0.04, level: 0.7 },
      { kind: 'glyphs', r: 0.83, size: 0.11, count: 27, set: 'runic', spin: -0.05, level: 0.75 },
      { kind: 'dashes', r: 0.73, width: 0.009, count: 5, duty: 0.72, spin: -0.2, level: 0.95 },
      { kind: 'spikes', r: 0.73, length: -0.2, count: 5, duty: 0.12, spin: -0.2, level: 0.85 },
      { kind: 'dashes', r: 0.52, width: 0.008, count: 4, duty: 0.7, spin: 0.28, level: 0.95 },
      { kind: 'dashes', r: 0.34, width: 0.01, count: 3, duty: 0.66, spin: -0.4, level: 1 },
      { kind: 'dashes', r: 0.18, width: 0.014, count: 2, duty: 0.6, spin: 0.6, level: 1 },
    ],
  }),
  defineRune({
    // Water: ripples crossing ripples.
    id: 'tide',
    elements: [
      { kind: 'wave', r: 0.94, amount: 0.04, count: 12, width: 0.01, spin: 0.05, level: 1 },
      { kind: 'wave', r: 0.94, amount: 0.04, count: 12, width: 0.0045, spin: -0.05, level: 0.65 },
      { kind: 'glyphs', r: 0.8, size: 0.115, count: 30, set: 'seal', spin: 0.02, level: 0.75 },
      { kind: 'ring', r: 0.71, width: 0.005, level: 0.75 },
      { kind: 'circles', r: 0.355, radius: 0.355, count: 3, width: 0.007, spin: -0.04, level: 0.95 },
      { kind: 'wave', r: 0.55, amount: 0.03, count: 18, width: 0.005, spin: 0.07, level: 0.6 },
      { kind: 'circles', r: 0.71, radius: 0.06, count: 6, width: 0.006, spin: -0.04, level: 0.9 },
      { kind: 'wave', r: 0.25, amount: 0.035, count: 7, width: 0.008, spin: -0.12, level: 0.95 },
      { kind: 'dots', r: 0, radius: 0.045, count: 1, level: 1 },
    ],
  }),
  defineRune({
    // Light: long thin rays through fine rings, like a monstrance.
    id: 'dawn',
    elements: [
      { kind: 'ring', r: 0.7, width: 0.012, level: 1 },
      { kind: 'spikes', r: 0.71, length: 0.29, count: 4, duty: 0.1, spin: 0.012, level: 1 },
      { kind: 'spikes', r: 0.71, length: 0.2, count: 8, duty: 0.1, phase: 1 / 16, spin: 0.012, level: 0.85 },
      { kind: 'spikes', r: 0.71, length: 0.1, count: 48, duty: 0.35, spin: 0.012, level: 0.55 },
      { kind: 'ring', r: 0.665, width: 0.0035, level: 0.6 },
      { kind: 'glyphs', r: 0.59, size: 0.095, count: 32, set: 'arcane', spin: -0.025, level: 0.8 },
      { kind: 'ring', r: 0.52, width: 0.005, level: 0.8 },
      { kind: 'star', r: 0.52, points: 4, width: 0.006, spin: 0.012, level: 0.95 },
      { kind: 'star', r: 0.52, points: 4, width: 0.004, spin: 0.012, phase: 1 / 8, level: 0.7 },
      { kind: 'spikes', r: 0.13, length: 0.2, count: 4, duty: 0.4, spin: -0.05, level: 1 },
      { kind: 'ring', r: 0.12, width: 0.01, level: 1 },
    ],
  }),
]
