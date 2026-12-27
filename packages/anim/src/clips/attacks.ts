import type { EaseName } from '@gf/core'
import { defineSwing, type SwingLimb, type SwingShape } from '../clip/swing.ts'

/**
 * A ready-made set of attacks for each kind of weapon. Combat makes its own
 * from the shapes of its moves, so use these for cutscenes, training dummies,
 * and characters that don't have a moveset.
 */
interface Base {
  height?: number
  forward?: number
  hand?: SwingLimb
  frames?: [number, number]
}
const cut = (tilt: number, from: number, to: number, o: Base & { reach?: number } = {}): SwingShape => ({
  kind: 'arc',
  tilt,
  from,
  to,
  height: 1.15,
  forward: 0,
  hand: 'right',
  reach: 2.2,
  ease: 'sineInOut' as EaseName,
  ...o,
})
const stab = (o: Base & { reach?: number; side?: number; pitch?: number } = {}): SwingShape => ({
  kind: 'thrust',
  side: 0,
  pitch: 0,
  height: 1.15,
  forward: 0,
  hand: 'right',
  reach: 2.4,
  ease: 'quadOut' as EaseName,
  ...o,
})
const ring = (radius = 2.5, o: Base = {}): SwingShape => ({ kind: 'burst', radius, height: 0.1, forward: 0, hand: 'both', ...o })

const downLeft = (o?: Base) => cut(-38, -120, 80, o)
const downRight = (o?: Base) => cut(38, 120, -80, o)
const upRight = (o?: Base) => cut(-38, 80, -110, o)
const acrossLeft = (o?: Base) => cut(0, -100, 90, o)
const acrossRight = (o?: Base) => cut(0, 100, -90, o)
const overhead = (o?: Base) => cut(90, 130, -30, o)
const rising = (o?: Base) => cut(90, -28, 110, o)
const around = (o?: Base) => cut(0, -170, 190, o)

/** Frames at 60 per second: before it hits, while it hits, and after. */
type Beat = [windup: number, active: number, recovery: number]
const set = (weapon: string, attacks: Record<string, [Beat, SwingShape[], air?: boolean]>) => {
  for (const [name, [[w, a, r], volumes, air]] of Object.entries(attacks))
    defineSwing({ name: `${weapon}-${name}`, weapon, volumes, timing: { windup: w / 60, active: a / 60, recovery: r / 60 }, air })
}

for (const weapon of ['sword', 'longsword'])
  set(weapon, {
    'light-1': [[8, 4, 16], [downLeft()]],
    'light-2': [[7, 4, 16], [upRight()]],
    'light-3': [[8, 4, 18], [acrossLeft()]],
    'light-4': [[12, 5, 24], [cut(8, -175, 130)]],
    heavy: [[20, 4, 28], [overhead()]],
    thrust: [[12, 4, 22], [stab()]],
    launch: [[15, 4, 24], [rising()]],
    spin: [[14, 8, 22], [around()]],
    plunge: [[14, 5, 26], [stab({ pitch: -78, height: 1.3 }), ring(2.5, { frames: [4, 5] })], true],
    'air-1': [[6, 4, 14], [downLeft()], true],
    'air-2': [[6, 4, 14], [acrossRight()], true],
  })
set('greatsword', {
  'light-1': [[15, 5, 26], [cut(-14, -130, 100)]],
  'light-2': [[14, 5, 26], [cut(14, 125, -100)]],
  'light-3': [[20, 5, 34], [overhead()]],
  heavy: [[28, 5, 38], [overhead()]],
  sweep: [[18, 6, 32], [acrossLeft({ height: 0.6 })]],
  shove: [[16, 6, 28], [stab({ hand: 'both', reach: 1.9 })]],
  launch: [[20, 5, 32], [rising()]],
  spin: [[20, 9, 30], [around()]],
  plunge: [[16, 5, 34], [cut(90, 60, -70, { frames: [0, 4] }), ring(3.5, { frames: [4, 5] })], true],
})
set('dual', {
  'light-1': [[6, 3, 13], [downLeft()]],
  'light-2': [[5, 3, 13], [downRight({ hand: 'left' })]],
  'light-3': [
    [7, 6, 14],
    [acrossLeft({ frames: [0, 3] }), acrossRight({ hand: 'left', frames: [3, 6] })],
  ],
  heavy: [
    [12, 4, 22],
    [downLeft(), downRight({ hand: 'left' })],
  ],
  thrust: [[12, 4, 20], [stab({ hand: 'both' })]],
  spin: [
    [13, 18, 22],
    [around({ frames: [0, 6] }), around({ frames: [6, 12] }), around({ frames: [12, 18] })],
  ],
  launch: [
    [12, 5, 20],
    [rising({ frames: [0, 3] }), rising({ hand: 'left', frames: [2, 5] })],
  ],
})
set('spear', {
  'light-1': [[9, 4, 15], [stab({ reach: 3.2 })]],
  'light-2': [
    [9, 11, 18],
    [stab({ reach: 3, pitch: -6, frames: [0, 3] }), stab({ reach: 3, pitch: 6, frames: [4, 7] }), stab({ reach: 3.3, frames: [8, 11] })],
  ],
  heavy: [[18, 5, 28], [stab({ reach: 3.5 })]],
  sweep: [[15, 6, 26], [cut(0, -130, 120)]],
  launch: [[15, 5, 26], [rising()]],
  plunge: [[13, 5, 28], [stab({ pitch: -84, height: 1.4, frames: [0, 4] }), ring(2, { frames: [4, 5] })], true],
})
set('staff', {
  'light-1': [[8, 4, 14], [downLeft()]],
  'light-2': [[7, 4, 14], [upRight()]],
  'light-3': [[9, 7, 16], [around()]],
  heavy: [[16, 5, 28], [overhead()]],
  thrust: [[13, 5, 22], [stab({ hand: 'both', reach: 2.8 })]],
  whirl: [
    [14, 24, 22],
    [around({ frames: [0, 6] }), around({ frames: [6, 12] }), around({ frames: [12, 18] }), around({ frames: [18, 24] })],
  ],
})
set('unarmed', {
  jab: [[6, 3, 11], [stab({ reach: 1.15, height: 1.4, hand: 'left' })]],
  cross: [[7, 3, 13], [stab({ reach: 1.25, height: 1.4 })]],
  hook: [[8, 4, 14], [cut(0, 95, -50, { reach: 1.15, height: 1.4, hand: 'left' })]],
  uppercut: [[11, 4, 22], [cut(90, -65, 80, { reach: 1.25, height: 1.1 })]],
  palm: [[15, 4, 24], [stab({ reach: 1.4, hand: 'both', height: 1.25 })]],
  roundhouse: [[12, 5, 22], [cut(0, -120, 90, { reach: 1.45, height: 1.25, hand: 'right-foot' })]],
  sidekick: [[13, 5, 22], [stab({ reach: 1.6, height: 1, hand: 'right-foot' })]],
  knee: [[9, 4, 16], [stab({ reach: 1.2, height: 1.1, hand: 'right-foot' })]],
  'axe-kick': [[14, 5, 22], [cut(90, 110, -50, { reach: 1.45, height: 0.95, hand: 'right-foot' })]],
  'sweep-kick': [[10, 6, 20], [cut(0, -95, 85, { reach: 1.5, height: 0.3, hand: 'right-foot' })]],
  stomp: [[13, 3, 24], [ring(2, { hand: 'right-foot' })]],
  slam: [[20, 3, 30], [ring()]],
})
