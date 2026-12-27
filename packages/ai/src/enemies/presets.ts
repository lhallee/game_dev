import type { Temper } from '../brain/mind.ts'
import type { Behavior } from '../brain/script.ts'
import type { Style } from './define.ts'
import {
  advanceGuarded,
  ambush,
  approach,
  attack,
  block,
  breakAway,
  burrow,
  circle,
  dodge,
  fallBack,
  feed,
  flank,
  flee,
  goHome,
  investigate,
  keepAway,
  leash,
  leaveDanger,
  lurk,
  notice,
  parry,
  patrol,
  press,
  punish,
  rally,
  reposition,
  runDown,
  search,
  shield,
  soar,
  standGuard,
  tend,
  wander,
} from './parts.ts'

/** What nearly every enemy does when it isn't fighting, and how a fight begins and ends for it. */
const everyday: Behavior = [wander(), patrol(), runDown(), feed(), goHome(), leash(), investigate(), search(), notice(), press()]

/** Come closer, wait for a turn, attack. The core of anyone who fights hand to hand. */
const melee: Behavior = [approach(), circle(), attack()]

type Changes = Partial<Temper>

/**
 * Ways of fighting. Each one is a complete behavior with a personality; pass
 * numbers to adjust it, or `changes` in `defineEnemy` to swap parts.
 */
export const presets = {
  /** Slow, heavy, and hard to stop. Walks straight at you and hits like a falling tree. */
  brute: (t: Changes = {}): Style => ({
    role: 'front',
    temper: { reflex: 0.4, pause: [1.4, 2.6], courage: 1, spacing: 3.5, punish: 0.35, ...t },
    behavior: [...everyday, approach({ pace: 'run' }), circle({ pace: 'stroll', feint: 0 }), attack(), punish({ within: 5 })],
  }),

  /** In, one quick strike, and out again. Dangerous in twos and threes. */
  skirmisher: (t: Changes = {}): Style => ({
    role: 'flanker',
    temper: { reflex: 0.26, pause: [1, 2.2], courage: 0.55, spacing: 4.5, dodge: 0.35, punish: 0.45, patience: 3, ...t },
    behavior: [...everyday, breakAway(), ...melee, flank(), dodge(), punish(), fallBack(), flee()],
  }),

  /** Reads you: blocks, parries, waits for you to miss, and never lets you drink in peace. */
  duelist: (t: Changes = {}): Style => ({
    role: 'front',
    temper: {
      reflex: 0.2,
      pause: [0.7, 1.8],
      courage: 1,
      spacing: 3.2,
      block: 0.4,
      parry: 0.18,
      dodge: 0.22,
      punish: 0.8,
      patience: 2,
      ...t,
    },
    behavior: [
      ...everyday,
      breakAway({ how: 'guard' }),
      approach(),
      circle({ feint: 0.5 }),
      attack(),
      block({ counter: 0.55 }),
      parry(),
      dodge(),
      punish({ within: 8 }),
      leaveDanger(),
    ],
  }),

  /** Keeps its distance, needs a clear shot, and moves after every one. */
  archer: (t: Changes = {}): Style => ({
    role: 'ranged',
    temper: { reflex: 0.3, pause: [1.4, 2.8], courage: 0.45, spacing: 14, dodge: 0.25, punish: 0.3, patience: 2, ...t },
    behavior: [
      ...everyday,
      breakAway(),
      keepAway({ closer: 6 }),
      reposition(),
      attack(),
      dodge(),
      flee(),
      punish({ within: 25, accept: (a) => a.range[1] > 8 }),
    ],
  }),

  /** Slow, showy, dangerous magic. Interrupt it, or get out of the way. */
  caster: (t: Changes = {}): Style => ({
    role: 'ranged',
    temper: { reflex: 0.32, pause: [1.8, 3.2], courage: 0.5, spacing: 12, dodge: 0.15, punish: 0.2, patience: 2, ...t },
    behavior: [...everyday, breakAway(), keepAway({ closer: 5 }), reposition(), attack(), dodge(), flee()],
  }),

  /** Weak, fast, and never alone. They pour in from every side and scatter when enough of them fall. */
  swarm: (t: Changes = {}): Style => ({
    role: 'flanker',
    temper: { reflex: 0.3, pause: [0.6, 1.6], courage: 0.6, spacing: 2.6, ...t },
    behavior: [...everyday, approach({ pace: 'sprint' }), circle({ pace: 'run', feint: 0.4 }), attack(), flee({ nerve: 0.24, seconds: 4 })],
  }),

  /** Walks in behind a shield and gives friends time. Go around it, break its guard, or make it swing. */
  shieldBearer: (t: Changes = {}): Style => ({
    role: 'front',
    temper: { reflex: 0.3, pause: [1.6, 3], courage: 0.85, spacing: 2.4, block: 0.75, punish: 0.4, patience: 3, ...t },
    behavior: [
      ...everyday,
      breakAway({ how: 'guard' }),
      advanceGuarded(),
      circle({ pace: 'stroll', feint: 0 }),
      approach({ pace: 'walk' }),
      attack(),
      block({ counter: 0.5 }),
      punish({ within: 3.5 }),
    ],
  }),

  /** Hides until you're close or your back is turned, strikes hard, and fades away if that didn't finish it. */
  ambusher: (t: Changes = {}): Style => ({
    role: 'flanker',
    temper: { reflex: 0.22, pause: [1, 2], courage: 0.5, spacing: 5, dodge: 0.3, punish: 0.6, patience: 3, ...t },
    behavior: [
      ...everyday.filter((o) => o.id !== 'wander' && o.id !== 'notice'),
      breakAway(),
      lurk(),
      ambush(),
      ...melee,
      flank(),
      dodge(),
      punish(),
      flee(),
    ],
  }),

  /** Hunts together: some hold your eye while others go for your back. Kill the leader and they waver. */
  packHunter: (t: Changes = {}): Style => ({
    role: 'flanker',
    temper: { reflex: 0.24, pause: [0.9, 2.2], courage: 0.6, spacing: 5, dodge: 0.2, punish: 0.6, patience: 3, ...t },
    behavior: [
      ...everyday,
      breakAway(),
      approach({ pace: 'sprint' }),
      circle({ pace: 'run', feint: 0.45 }),
      attack(),
      flank(),
      rally({ line: 'howl' }),
      punish({ within: 9 }),
      flee(),
    ],
  }),

  /** Circles overhead, dives, and climbs away. */
  flyer: (t: Changes = {}): Style => ({
    role: 'flanker',
    temper: { reflex: 0.26, pause: [1.4, 2.8], courage: 0.6, spacing: 7, dodge: 0.25, patience: 2, ...t },
    behavior: [...everyday, breakAway(), soar(), attack(), dodge(), flee()],
  }),

  /** Swims through the ground and comes up under your feet. Watch the earth, and keep moving. */
  burrower: (t: Changes = {}): Style => ({
    role: 'front',
    temper: { reflex: 0.35, pause: [1, 2], courage: 1, spacing: 5, ...t },
    behavior: [...everyday, burrow({ attack: 'emerge' }), ...melee],
  }),

  /** Stays back and keeps the reinforcements coming. Deal with it first. */
  summoner: (t: Changes = {}): Style => ({
    role: 'support',
    temper: { reflex: 0.35, pause: [2, 3.5], courage: 0.4, spacing: 13, patience: 3, ...t },
    behavior: [...everyday, breakAway(), keepAway({ closer: 7 }), reposition(), attack(), tend(), flee()],
  }),

  /** Runs at you and blows up. Kill it far away, or let it follow you to its friends. */
  exploder: (t: Changes = {}): Style => ({
    role: 'flanker',
    temper: { reflex: 0.3, pause: [0, 0.2], courage: 1, spacing: 2, ...t },
    behavior: [...everyday, approach({ pace: 'sprint' }), attack()],
  }),

  /** Wants its hands on you. Don't stand still, and don't hide behind a guard. */
  grappler: (t: Changes = {}): Style => ({
    role: 'front',
    temper: { reflex: 0.32, pause: [1.2, 2.4], courage: 0.9, spacing: 3, block: 0.2, punish: 0.5, patience: 4, ...t },
    behavior: [...everyday, breakAway(), ...melee, block({ counter: 0.8 }), punish()],
  }),

  /** Protects someone or something, and won't be drawn away from it. */
  guardian: (t: Changes = {}): Style => ({
    role: 'front',
    temper: { reflex: 0.28, pause: [1.3, 2.4], courage: 1, spacing: 3, block: 0.5, parry: 0.08, punish: 0.45, patience: 4, ...t },
    behavior: [
      ...everyday.filter((o) => o.id !== 'wander'),
      breakAway({ how: 'guard' }),
      standGuard(),
      shield(),
      ...melee,
      block({ counter: 0.5 }),
      parry(),
      punish({ within: 4 }),
    ],
  }),

  /** The starting point for bosses: never runs, never loses interest, and always has something in mind. */
  boss: (t: Changes = {}): Style => ({
    role: 'front',
    temper: { reflex: 0.22, pause: [0.45, 1.1], courage: 1, spacing: 5, punish: 0.5, ...t },
    behavior: [standGuard(), search(), press(), approach(), circle({ feint: 0.15 }), attack(), punish({ within: 9 })],
  }),

  /** Calls the shots: fights from the second row, rallies the others, and steps in when it has to. */
  leader: (t: Changes = {}): Style => ({
    role: 'leader',
    temper: {
      reflex: 0.24,
      pause: [1.2, 2.4],
      courage: 0.9,
      spacing: 5.5,
      block: 0.35,
      parry: 0.1,
      dodge: 0.1,
      punish: 0.6,
      patience: 3,
      ...t,
    },
    behavior: [
      ...everyday,
      breakAway({ how: 'guard' }),
      ...melee,
      rally(),
      block({ counter: 0.5 }),
      parry(),
      dodge(),
      punish(),
      fallBack(),
    ],
  }),
}
