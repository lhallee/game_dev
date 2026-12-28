import type { Delivery } from '../cast/deliver.ts'
import { castTime, type SpellDef } from '../cast/spell.ts'

/**
 * How to film each spell in the default book, for the gallery's spell theater,
 * the contact sheets of `packages/magic/tools/reel.ts`, and previews in a
 * spellbook menu. The caster stands at (0, 9) facing -Z unless told otherwise.
 * Spells of your own get a plain view from `sceneOf`, or one you add here with
 * `spellScenes['my-spell'] = { ... }`.
 */

type V3 = [number, number, number]

export interface SpellScene {
  /** Where it's aimed: x and z. */
  aim: [x: number, z: number]
  /** Where it's aimed from halfway through, for spells that can be steered. */
  then?: [x: number, z: number]
  /** Seconds after the release at which the aim moves. */
  thenAt?: number
  /** Seconds to hold before letting go. */
  hold?: number
  caster?: [x: number, z: number, yaw: number]
  from: V3
  at: V3
  fov?: number
  hour?: number
  bias?: number
  /** Seconds after the release at which it looks its best, and when only what it left behind remains. */
  peak: number
  linger: number
  /** Break the tower as the scene opens, for a spell that mends. Give it some `lead` to come down. */
  ruin?: boolean
  /** Someone standing where it's aimed throws this at the caster, timed to arrive just after the release. */
  incoming?: string
  /** Seconds before the cast begins. Left out, half a second to take in the place. */
  lead?: number
}

/** Seconds between the scene opening and the cast. */
export const leadOf = (scene: SpellScene) => scene.lead ?? 0.5

export const spellScenes: Record<string, SpellScene> = {
  'candle-to-sun': { aim: [1, -14], hold: 2.7, from: [-5.2, 2.4, 16.5], at: [0.8, 4.6, -6], fov: 58, peak: 1.25, linger: 3 },
  'ash-step': { aim: [0, -4], from: [8.5, 2.1, 9.5], at: [-0.6, 1.2, 2.6], fov: 52, peak: 0.16, linger: 1.2 },
  'fallen-ember': { aim: [-6, -35], from: [6, 2.6, 19], at: [-3, 13, -26], fov: 62, peak: 1.5, linger: 6 },
  stillwater: { aim: [30, -14], caster: [11, -4.2, -1.09], from: [8.5, 2.9, 1.5], at: [31, 2.6, -15.4], fov: 56, peak: 1.0, linger: 5 },
  'storm-needle': { aim: [0.5, -14.5], from: [-2.7, 2, 12.6], at: [1.4, 1.5, -8], fov: 55, peak: 0.13, linger: 0.7 },
  'borrowed-thunder': { aim: [0.5, -14.5], from: [2.6, 1.5, 4.6], at: [-0.1, 1.75, 9], fov: 52, peak: 0.08, linger: 2.5 },
  thunderhead: { aim: [1, -17], from: [-9, 2.6, 23], at: [1, 13, -20], fov: 66, peak: 2.4, linger: 9 },
  'wandering-gale': { aim: [1, -15], from: [-8, 2.4, 17], at: [1.5, 8.5, -14], fov: 62, peak: 2.6, linger: 9.5 },
  tidecall: { aim: [0, -40], from: [15, 3, -20], at: [-1.5, 3.6, -3], fov: 58, peak: 0.95, linger: 4.5 },
  'briar-snare': { aim: [0.5, -14.5], from: [-3.4, 1.9, -7], at: [0.7, 1.1, -14.6], fov: 52, peak: 0.5, linger: 3.6 },
  'root-bridge': { aim: [31, -40], caster: [9.5, -9, -0.6], from: [16, 5.6, 4], at: [19.5, 1.4, -24], fov: 56, peak: 2, linger: 4 },
  'thousand-year-acorn': { aim: [2, -34], from: [-7, 2.3, 21], at: [2.5, 15, -32], fov: 64, peak: 1.5, linger: 5.5 },
  'lantern-moths': { aim: [0.4, 1.5], from: [-3.4, 1.7, 11.6], at: [0.7, 2.1, 2], fov: 54, hour: 20.2, peak: 2.4, linger: 9 },
  'daybreak-blades': { aim: [0.6, -14.5], from: [-5.4, 2.3, 16], at: [1.2, 3.4, -7], fov: 58, peak: 0.8, linger: 3 },
  mendsong: {
    aim: [-7, -36],
    caster: [-3, -12, 0.12],
    from: [3.5, 3, -6],
    at: [-7, 6.8, -36],
    fov: 58,
    ruin: true,
    lead: 2.5,
    peak: 2.2,
    linger: 7,
  },
  'black-noon': { aim: [-7, -16], then: [9, -21], thenAt: 1, from: [5, 2.3, 21], at: [-3, 16, -36], fov: 70, peak: 1.7, linger: 6.5 },
  'fall-upward': { aim: [1, -15], from: [-9, 2.2, 4], at: [1.5, 7.6, -15], fov: 62, peak: 1.6, linger: 4.4 },
  'hollow-star': {
    aim: [-3.5, -33],
    then: [6, -10],
    thenAt: 4.4,
    hold: 5.6,
    caster: [2, -4, 0.2],
    from: [9, 3, 2.5],
    at: [-4, 8.6, -33],
    fov: 58,
    peak: 3.4,
    linger: 7.4,
  },
  'amber-hour': { aim: [1, -14.5], from: [-9, 3.2, -3], at: [1.2, 3.1, -14.6], fov: 56, peak: 1.6, linger: 6.6 },
  'still-mirror': {
    aim: [0, -9],
    from: [3.6, 1.8, 4.4],
    at: [-0.3, 1.3, 8],
    fov: 50,
    incoming: 'storm-needle',
    lead: 0.6,
    peak: 0.16,
    linger: 0.8,
  },
  'horizon-cut': { aim: [-5, -36], from: [5.4, 2.3, 17], at: [-3, 5.4, -20], fov: 62, peak: 0.12, linger: 2.2 },
  'ninefold-seal': { aim: [12, -62], from: [-6, 2.4, 22], at: [6, 25, -58], fov: 64, peak: 1.15, linger: 6 },
}

/** How to film any spell: the scene made for it, or one worked out from where it's aimed and how much ground it covers. */
export function sceneOf(spell: SpellDef): SpellScene {
  const known = spellScenes[spell.id]
  if (known) return known
  const { aim, style, tier, timing, deliver } = spell
  const r = aim.radius ?? (aim.at === 'self' ? 1 : [0, 2, 5, 12][tier])
  // At whoever stands 23.5 m away, or just far enough off to see all of it.
  const far = aim.at === 'ground' || aim.at === 'line' ? Math.max(10, 4 + r * 1.7) : 23.5
  const away = Math.min(aim.reach ?? far, far)
  const held = 'stages' in style ? style.stages.reduce((a, b) => a + b, 0) : 'seconds' in style ? style.seconds : 0
  const channel = style.kind === 'channel' ? Math.min(held, 4) : 0
  const peak = (channel ? channel * 0.45 : 0.2) + arrival(deliver?.[0], away)
  return {
    aim: [0.5, 9 - away],
    hold: channel || (style.kind === 'grow' || style.kind === 'charge' ? timing.gather + held + 0.05 : undefined),
    ...viewOf(aim.at, r, away),
    fov: Math.min(64, 54 + r * 0.6),
    peak,
    linger: peak + channel + [0, 2, 3.5, 5.5][tier],
  }
}

/** Where to watch from: face to face, beside whoever it happens to, or past the caster's shoulder. */
function viewOf(at: SpellDef['aim']['at'], r: number, away: number): { from: V3; at: V3 } {
  if (at === 'self') return { from: [2.6 + r * 0.6, 1.9, 4.6 - r * 1.4], at: [-0.1, 1.5 + r * 0.25, 9] }
  if (at === 'target') return { from: [-2.4 - r * 0.8, 2, 13.5 - away + r * 1.5], at: [0.7, 1.2 + r * 0.25, 9 - away] }
  return { from: [-2.6 - r * 0.3, 2.3, 14 + r * 0.25], at: [0.7, 1.4 + r * 0.35, 9 - away * 0.7] }
}

/** Seconds after the release until what it sends out gets there. */
function arrival(d: Delivery | undefined, away: number): number {
  switch (d?.kind) {
    case 'bolt':
      return away / d.speed
    case 'wave':
      return (Math.min(away, d.length) / d.speed) * 0.6
    case 'burst':
      return d.delay ?? 0
    case 'rain':
      return d.seconds * 0.5
    case 'field':
      return Math.min(1.2, (d.seconds ?? 4) * 0.3)
    default:
      return 0
  }
}

export type SpellMoment = 'gather' | 'hold' | 'release' | 'peak' | 'linger'
export const MOMENTS: SpellMoment[] = ['gather', 'hold', 'release', 'peak', 'linger']

/** When each telling moment comes, in seconds after the scene begins. */
export function momentsOf(spell: SpellDef, scene: SpellScene): Record<SpellMoment, number> {
  const { style, timing } = spell
  const hold = timing.hold ?? 0
  const build =
    'stages' in style
      ? style.stages.reduce((a, b) => a + b, 0)
      : style.kind === 'grow'
        ? Math.max(0, (scene.hold ?? style.seconds) - timing.gather)
        : 0
  const lead = leadOf(scene)
  const go = lead + timing.gather + build + hold
  return {
    gather: lead + (timing.gather + build) * (build ? 0.7 : 0.8),
    hold: Math.max(0, go - Math.max(0.04, hold * 0.35)),
    // Each phase can start a step late, so look a few steps after the one it should go off on.
    release: go + 0.067,
    peak: go + scene.peak,
    linger: go + scene.linger,
  }
}

/** Seconds the whole scene takes. */
export const sceneLength = (spell: SpellDef, scene: SpellScene) => Math.max(castTime(spell), momentsOf(spell, scene).linger) + 1
