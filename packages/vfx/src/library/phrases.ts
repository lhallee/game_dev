import type { Effect } from '../effect.ts'
import type { Spot } from '../playback.ts'
import type { DecalLook } from '../shapes/index.ts'
import type { Track } from '../track.ts'
import { dust, stones, streaks } from './particles.ts'

/*
 * Gestures that many effects share. Reusing them is what makes a library feel
 * like one hand drew it: every blow lands with the same rhythm.
 */

/** Holds, then burns away faster and faster. For `erode`. */
export const gone: Track = [
  [0, 0],
  [1, 1, 'quadIn'],
]
/** Grows fast and coasts to `r`. For radii. */
export const rush = (r: number, from = 0.08): Track => [
  [0, r * from],
  [1, r, 'expoOut'],
]

interface At {
  at?: Spot
  delay?: number
  palette?: string
}

/** The first instant of a blow: a jagged flash and long thin rays. Three or four frames, then gone. */
export function crack(fx: Effect, size: number, o: At = {}): Effect {
  return fx
    .flare({
      ...o,
      style: 'burst',
      size: [
        [0, size * 0.55],
        [0.4, size, 'expoOut'],
        [1, size * 1.06],
      ],
      life: 0.1,
      erode: gone,
    })
    .flare({
      ...o,
      style: 'star',
      size: [
        [0, size * 2.1],
        [1, size * 0.3, 'quadIn'],
      ],
      life: 0.17,
    })
}

/** A ring of force racing out along the surface. */
export function shock(fx: Effect, radius: number, life = 0.45, o: At & { height?: number; width?: Track; glow?: number } = {}): Effect {
  return fx.ring({
    width: [
      [0, 0.75],
      [1, 0.2],
    ],
    height: 0.25,
    ...o,
    radius: rush(radius),
    life,
    erode: gone,
  })
}

/** Dust pushed outward along the ground in a low, rolling wave, with loose wisps torn off the top. */
export function kick(
  fx: Effect,
  radius: number,
  o: At & { life?: number; smoke?: string /** Height of the wave. */; thick?: number /** Loose wisps. */; count?: number } = {},
): Effect {
  const r = radius
  const { life = 1.1, smoke = 'dust', thick = 1, count = 8 + r * 4, ...rest } = o
  return fx
    .surge({
      ...rest,
      life,
      smoke,
      // See-through from the start, or dust looks poured.
      alpha: [
        [0, 0.9],
        [0.3, 0.72],
        [1, 0.3],
      ],
      radius: [
        [0, r * 0.2],
        [0.35, r * 0.82, 'expoOut'],
        [1, r],
      ],
      tube: [
        [0, r * 0.04 * thick],
        [0.3, r * 0.13 * thick, 'quadOut'],
        [1, r * 0.2 * thick],
      ],
    })
    .burst(dust, count, { at: o.at, palette: smoke, spread: r * 2.2, size: 0.5 + r * 0.35, life })
}

/** Loose ground thrown up by a blow. */
export function debris(fx: Effect, count: number, o: { palette?: string; size?: number; speed?: number; spread?: number } = {}): Effect {
  return fx
    .burst(stones, count, { palette: o.palette ?? 'stone', size: o.size, speed: o.speed, spread: o.spread })
    .burst(dust, count * 0.4, { spread: (o.spread ?? 1) * 1.4, speed: 1.2 })
}

/** Lines thrown out in all directions, or in a fan if `up` is given. */
export function rays(fx: Effect, count: number, o: { size?: number; speed?: number; palette?: string; at?: Spot } = {}): Effect {
  return fx.burst(streaks, count, o)
}

/** A mark that stays for a while, with light in it that cools. */
export function scar(
  fx: Effect,
  look: DecalLook,
  radius: number,
  seconds: number,
  o: At & { heat?: Track; depth?: number; turn?: number } = {},
): Effect {
  return fx.decal({
    heat: [
      [0, 1],
      [0.35, 0.45],
      [0.75, 0],
      [1, 0],
    ],
    depth: Math.max(0.4, radius * 0.3),
    ...o,
    look,
    life: seconds,
    stay: true,
    radius: [
      [0, radius * 0.6],
      [0.05, radius, 'expoOut'],
      [1, radius],
    ],
    alpha: [
      [0, 0],
      [0.02, 1],
      [0.7, 1],
      [1, 0],
    ],
    erode: [
      [0, 0.6],
      [0.06, 0, 'expoOut'],
      [0.75, 0],
      [1, 0.8],
    ],
  })
}

/** Energy drawn in to a point before it goes off. Ends in a pinprick of light held for a beat. */
export function drawIn(fx: Effect, seconds: number, size: number, o: { palette?: string; at?: Spot } = {}): Effect {
  return fx
    .flare({
      ...o,
      style: 'glow',
      size: [
        [0, size * 1.6],
        [0.8, size * 0.25, 'quadIn'],
        [1, size * 0.4],
      ],
      alpha: [
        [0, 0],
        [0.8, 1],
        [1, 1],
      ],
      life: seconds,
    })
    .ring({
      ...o,
      radius: [
        [0, size * 1.3],
        [1, size * 0.08, 'cubicIn'],
      ],
      life: seconds * 0.85,
      style: 'line',
      alpha: [
        [0, 0],
        [0.4, 0.9],
        [1, 0.9],
      ],
      width: 0.3,
    })
}
