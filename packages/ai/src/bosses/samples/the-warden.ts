import { angleDelta, clamp, DEG, damp, hypot, saturate } from '@gf/core'
import { Vector3 } from 'three'
import { area } from '../../attacks/area.ts'
import { step } from '../../attacks/def.ts'
import type { Mind } from '../../brain/mind.ts'
import type { Option, Script } from '../../brain/script.ts'
import { presets } from '../../enemies/presets.ts'
import { defineBoss, type PartDef } from '../define.ts'
import type { Boss, BossFight, Part } from '../fight.ts'

/**
 * A walking fortress. Its back is out of reach until you break two of its
 * legs, bait it into a pillar, or climb up while a foot is stuck. All three
 * work, and so does any mix of them.
 */

// Measurements in meters, in its own space: right, up, back. It faces -Z.
const HIP = 3
const BODY = { half: [1.75, 0.85, 3] as const, y: 3.85 }
const HEAD = { half: [0.95, 0.75, 0.85] as const, y: 3.75, z: -3.75 }
/** It tips forward around its hind hips. */
const PIVOT = { y: HIP, z: 2.4 }
const TIP = 29 * DEG

const LEGS = [
  { id: 'left-foreleg', x: -1.75, z: -2.2 },
  { id: 'right-foreleg', x: 1.75, z: -2.2 },
  { id: 'left-hindleg', x: -1.75, z: 2.4 },
  { id: 'right-hindleg', x: 1.75, z: 2.4 },
] as const

/** How it's standing right now. Whatever draws it reads this from `boss.state.gait`. */
export interface Gait {
  /** 0 upright, 1 on its knees with its head on the ground, below 0 rearing up. */
  lean: number
  leanTo: number
  /** Leg cycle in turns. */
  walk: number
  /** Which way it faced a moment ago, and how fast it's turning, in radians per second. */
  yaw: number
  spin: number
  /** The foreleg being used to stomp: 0 left, 1 right. */
  leg: number
  /** 0 on the ground, 1 raised high. */
  lift: number
  liftTo: number
  /** Where the raised foot is headed, in its own space. */
  reach: Vector3
  /** Way the tail points, in radians from straight back. */
  tail: number
  tailTo: number
  /** Sideways shaking. */
  buck: number
  height: number
}
export const gaitOf = (b: Boss): Gait =>
  (b.state.gait ??= {
    lean: 0,
    leanTo: 0,
    walk: 0,
    yaw: b.mind.yaw,
    spin: 0,
    leg: 0,
    lift: 0,
    liftTo: 0,
    reach: new Vector3(),
    tail: 0,
    tailTo: 0,
    buck: 0,
    height: 0,
  } satisfies Gait) as Gait

const X = new Vector3(1, 0, 0)
const Z = new Vector3(0, 0, 1)

/** Put something fixed to its body in the right place for how far it's tipped. */
function mount(p: Part, x: number, y: number, z: number, g: Gait) {
  const a = -g.lean * TIP
  const dy = y - PIVOT.y
  const dz = z - PIVOT.z
  p.at.set(x, PIVOT.y + dy * Math.cos(a) - dz * Math.sin(a), PIVOT.z + dy * Math.sin(a) + dz * Math.cos(a))
  p.turn.setFromAxisAngle(X, a)
}

function pose(b: Boss, dt: number) {
  const g = gaitOf(b)
  const { mind } = b
  const speed = hypot(mind.motor.velocity.x, mind.motor.velocity.z)
  const down = b.broken || b.down
  g.lean = damp(g.lean, down ? 1 : g.leanTo, down ? 5 : 3.2, dt)
  g.lift = damp(g.lift, down ? 0 : g.liftTo, g.liftTo > g.lift ? 4 : 26, dt)
  g.tail = damp(g.tail, g.tailTo, 14, dt)
  if (dt > 0) g.spin = damp(g.spin, Math.abs(angleDelta(g.yaw, mind.yaw)) / dt, 9, dt)
  g.yaw = mind.yaw
  // Turning on the spot takes steps too. They go up and down instead of forward.
  const pace = speed + g.spin * 1.6
  g.walk = (g.walk + (pace * dt) / 4.2) % 1
  const stride = saturate(speed / 2.5)
  const tread = saturate(pace / 2.5)
  // Its weight rises and falls with every step.
  g.height = Math.sin(g.walk * Math.PI * 4) * 0.07 * tread
  LEGS.forEach((l, i) => {
    const p = b.part(l.id)
    // Opposite corners move together.
    const t = (g.walk + (i === 0 || i === 3 ? 0 : 0.5)) % 1
    const swing = t < 0.4 ? t / 0.4 : 1 - (t - 0.4) / 0.6
    let y = HIP / 2 + (t < 0.4 ? Math.sin((t / 0.4) * Math.PI) * 0.55 : 0) * tread
    let x: number = l.x
    let z = l.z - (swing - 0.5) * 1.3 * stride
    if (i === g.leg && g.lift > 0.01) {
      y += g.lift * 1.5
      x += g.reach.x * g.lift
      z += g.reach.z * g.lift
    } else if (i === g.leg && g.leanTo > 0.2) {
      x += g.reach.x
      z += g.reach.z
    }
    // On its knees, the forelegs fold out to the sides.
    if (i < 2 && g.lean > 0) {
      y -= g.lean * 0.75
      x += Math.sign(l.x) * g.lean * 0.7
      z += g.lean * 0.3
    }
    p.at.set(x, y, z)
    p.turn.identity()
  })
  mount(b.part('body'), 0, BODY.y + g.height, 0, g)
  mount(b.part('head'), 0, HEAD.y + g.height, HEAD.z, g)
  mount(b.part('seal'), 0, BODY.y + BODY.half[1] + 0.75 + g.height, 1.1, g)
  mount(b.part('brow'), 0, HEAD.y + g.height - 0.1, HEAD.z - 0.55, g)
  if (g.buck > 0)
    b.part('body').turn.multiply(
      b
        .part('head')
        .turn.clone()
        .setFromAxisAngle(Z, Math.sin(mind.now * 21) * 0.09 * g.buck),
    )
}

const near = (me: Mind) => me.target?.at ?? me.at
const boss = (me: Mind) => me.ai.fightOf(me.entity)?.bossOf(me.entity) as Boss

/** Raises the foreleg closest to its target and drives it into the ground. Then it has to pull it out again. */
function* stomp(me: Mind): Script {
  const b = boss(me)
  const g = gaitOf(b)
  me.legs.stand()
  const local = near(me)
    .clone()
    .sub(me.at)
    .applyAxisAngle(new Vector3(0, 1, 0), -me.yaw)
  g.leg = local.x < 0 ? 0 : 1
  const l = LEGS[g.leg]
  g.reach.set(clamp(local.x - l.x, -1.2, 1.2), 0, clamp(local.z - l.z, -1.9, 0.8))
  const foot = b.toWorld({ x: l.x + g.reach.x, y: 0, z: l.z + g.reach.z })
  const windup = 1.05
  me.pose('stomp', windup / me.haste)
  g.liftTo = 1
  const s = me.ai.strikes.warn(
    me.entity,
    { area: area.circle(2.5), windup, look: 'stomp', quake: 13, hit: { damage: 17, element: 'earth', poise: 34, knockback: 4, launch: 4 } },
    { attack: 'stomp', at: foot, haste: me.haste },
  )
  me.ai._ownStrike(me, s)
  try {
    while (s.telegraph.phase === 'warning') {
      if (s.telegraph.seconds - s.telegraph.time < 0.09) g.liftTo = 0
      yield
    }
    g.liftTo = 0
    me.ai.strikes.warn(
      me.entity,
      {
        area: area.ring(0.3, 1.4),
        windup: 0.6,
        active: 1.25,
        grow: 9.5,
        answer: 'jump',
        look: 'shockwave',
        detached: true,
        // Gentle, or it would throw people into the legs they're standing between.
        hit: { damage: 9, element: 'earth', poise: 22, knockback: 1.5, launch: 3.5 },
      },
      { attack: 'stomp', at: foot },
    )
    if (b.phase >= 2)
      me.ai.strikes.warn(
        me.entity,
        {
          area: area.star(13, 1.5, 5),
          windup: 1,
          look: 'fissure',
          quake: 6,
          detached: true,
          hit: { damage: 14, element: 'fire', poise: 24, knockback: 5, launch: 4 },
        },
        { attack: 'stomp', at: foot, yaw: me.rng.range(0, Math.PI) },
      )
    // The foot is stuck, and its shoulder with it: low enough to climb.
    g.leanTo = 0.62
    me.note('stuck', true, 2.5)
    yield 2.3 / me.haste
  } finally {
    g.liftTo = 0
    g.leanTo = 0
  }
  return s.hits > 0
}

/** Rears up as high as it can and comes down with everything. */
function* rear(me: Mind): Script {
  const g = gaitOf(boss(me))
  me.legs.stand()
  if (me.prey !== null) me.legs.lookAt(me.prey)
  me.pose('rear', 1.5 / me.haste)
  g.leanTo = -0.75
  try {
    const s = me.ai.strikes.warn(
      me.entity,
      {
        area: area.circle(5.6),
        ahead: 2.4,
        windup: 1.6,
        lock: 0.45,
        look: 'crash',
        quake: 20,
        hit: { damage: 29, element: 'earth', poise: 70, knockback: 12, launch: 6 },
      },
      { attack: 'rear', target: me.prey, haste: me.haste },
    )
    me.ai._ownStrike(me, s)
    while (s.telegraph.phase === 'warning') {
      if (s.telegraph.locked) me.legs.lookAt(null)
      if (s.telegraph.seconds - s.telegraph.time < 0.16) g.leanTo = 0.85
      yield
    }
    me.ai.strikes.warn(
      me.entity,
      {
        area: area.ring(1, 2.2),
        windup: 0.65,
        active: 1.6,
        grow: 10,
        answer: 'jump',
        look: 'shockwave',
        detached: true,
        hit: { damage: 12, element: 'earth', poise: 28, knockback: 6, launch: 5 },
      },
      { attack: 'rear', at: s.telegraph.at.clone() },
    )
    me.note('stuck', true, 3)
    yield 2.9 / me.haste
    return s.hits > 0
  } finally {
    g.leanTo = 0
  }
}

/** Its tail comes around low and fast. */
function* sweep(me: Mind): Script {
  const g = gaitOf(boss(me))
  me.legs.stand()
  const way = me.rng.sign()
  me.pose('sweep', 2.2)
  g.tailTo = -way * 0.9
  try {
    const s = me.ai.strikes.warn(
      me.entity,
      {
        area: area.line(8.5, 1.5),
        windup: 0.95,
        active: 1.35,
        spin: 265 * way,
        answer: 'jump',
        look: 'tail',
        hit: { damage: 14, poise: 40, knockback: 10, launch: 4 },
      },
      { attack: 'sweep', at: me.at.clone(), yaw: me.yaw + Math.PI - way * 0.9, haste: me.haste },
    )
    me.ai._ownStrike(me, s)
    const from = s.telegraph.yaw
    while (s.telegraph.phase !== 'over') {
      if (s.telegraph.phase === 'live') g.tailTo = g.tail = -way * 0.9 + (s.telegraph.yaw - from)
      yield
    }
    return s.hits > 0
  } finally {
    g.tail %= Math.PI * 2
    if (Math.abs(g.tail) > Math.PI) g.tail -= Math.sign(g.tail) * Math.PI * 2
    g.tailTo = 0
  }
}

/** Shake whoever is up there off. Jump when it bucks and you'll stay on. */
function* shakeOff(me: Mind): Script {
  const b = boss(me)
  const g = gaitOf(b)
  me.legs.stand()
  me.pose('buck', 1.5)
  const top = b.toWorld({ x: 0, y: BODY.y + BODY.half[1], z: 0 })
  const s = me.ai.strikes.warn(
    me.entity,
    {
      area: area.circle(3.8),
      windup: 1.15,
      answer: 'jump',
      height: 0.7,
      look: 'buck',
      hit: { damage: 7, poise: 40, knockback: 12, launch: 7 },
    },
    { attack: 'shake-off', at: top, haste: me.haste },
  )
  me.ai._ownStrike(me, s)
  try {
    while (s.telegraph.phase === 'warning') {
      g.buck = s.telegraph.time / s.telegraph.seconds
      yield
    }
    g.buck = 1
    yield 0.4
  } finally {
    g.buck = 0
  }
  return s.hits > 0
}
const buck: Option = {
  id: 'buck',
  score: 58,
  cooldown: [6, 9],
  when: (me) => {
    if (!me.free || me.mood !== 'alert') return false
    if (boss(me).riders().length === 0) {
      me.forget('ridden')
      return false
    }
    if (me.recall('ridden') === undefined) me.note('ridden')
    // They get a few good hits in first.
    return me.since('ridden') > 3
  },
  run: (me) => me.attack('shake-off'),
}

/** The last thing it knows how to do: bring the whole place down. */
function* earthquake(me: Mind): Script {
  const g = gaitOf(boss(me))
  me.legs.stand()
  me.say('earthquake')
  try {
    for (let i = 0; i < 4; i++) {
      g.leanTo = -0.5
      yield 0.45
      const at = me.at.clone()
      const s = me.ai.strikes.warn(
        me.entity,
        {
          area: area.ring(2, 3.2),
          windup: 0.75,
          active: 2,
          grow: 11.5,
          answer: 'jump',
          look: 'shockwave',
          quake: 16,
          detached: true,
          hit: { damage: 14, element: 'earth', poise: 30, knockback: 6, launch: 5 },
        },
        { attack: 'earthquake', at, haste: me.haste },
      )
      while (s.telegraph.phase === 'warning') {
        if (s.telegraph.seconds - s.telegraph.time < 0.12) g.leanTo = 0.35
        yield
      }
      yield* me.do(
        step.barrage({
          anim: 'quake',
          pattern: 'scatter',
          count: 4,
          every: 0.1,
          radius: 6,
          recover: 0,
          strike: {
            area: area.circle(1.8),
            windup: 1.05,
            look: 'boulder',
            quake: 8,
            hit: { damage: 14, element: 'earth', poise: 28, knockback: 6 },
          },
        }),
      )
    }
    g.leanTo = 0.8
    me.note('stuck', true, 4)
    yield 4
  } finally {
    g.leanTo = 0
  }
  return true
}

/** Two broken legs bring it to its knees. */
const legs = (b: Boss) => LEGS.map((l) => b.part(l.id))
function buckle(me: Mind, f: BossFight, b: Boss) {
  if (legs(b).filter((p) => p.broken).length < 2) return
  me.ai.combat?.stagger(b.entity, 7)
  if (me.body) me.body.staggered = 7
  // By the time it stands up again, the stone has closed.
  f.timeline.after(7.2, () => {
    for (const l of LEGS) f.mendPart(b, l.id)
  })
}

const leg = (l: (typeof LEGS)[number]): PartDef => ({
  id: l.id,
  name: 'Stone leg',
  at: [l.x, HIP / 2, l.z],
  radius: 0.72,
  height: HIP,
  hp: 260,
  share: 0.5,
  poise: 0.5,
  solid: { kind: 'box', half: [0.55, HIP / 2, 0.55] },
  onBreak: buckle,
})
const never = () => false

/** Standing stones around the arena. It runs into them if you let it. */
function monoliths(f: BossFight) {
  for (let i = 0; i < 5; i++) {
    const at = f.spot(36 + i * 72, 0.78)
    f.raise({ shape: { kind: 'cylinder', halfHeight: 2.6, radius: 0.95 }, x: at.x, z: at.z, height: 5.2, seconds: 1.1, look: 'monolith' })
  }
}

export const theWarden = defineBoss({
  id: 'the-warden',
  name: 'The Warden',
  title: 'The Gate That Walks',
  about: 'A colossus of stone. Break two legs, lure it into a pillar, or climb up while its foot is stuck, and strike where it glows.',
  look: 'warden',
  hp: 3700,
  poise: 420,
  radius: 2.9,
  height: 4.6,
  weight: Number.POSITIVE_INFINITY,
  walks: { radius: 0.6, height: 1.5 },
  moves: 'giant',
  speed: 1.05,
  shell: true,
  style: presets.boss({ spacing: 5, pause: [0.5, 1.2], reflex: 0.35, punish: 0.2 }),
  changes: [buck],
  senses: { sight: 60, fov: 360 },
  parts: [
    ...LEGS.map(leg),
    { id: 'body', at: [0, BODY.y, 0], radius: 1.6, hp: Number.POSITIVE_INFINITY, open: never, solid: { kind: 'box', half: BODY.half } },
    { id: 'head', at: [0, HEAD.y, HEAD.z], radius: 1, hp: Number.POSITIVE_INFINITY, open: never, solid: { kind: 'box', half: HEAD.half } },
    // Glows in the middle of its back.
    { id: 'seal', name: 'Seal', at: [0, 5.4, 1.1], radius: 0.6, height: 1.5, hp: 420, share: 1.15, poise: 0.6, topples: 6, heals: 25 },
    // Only within reach when its head is on the ground.
    {
      id: 'brow',
      name: 'Brow',
      at: [0, HEAD.y, -4.3],
      radius: 1.1,
      height: 1.9,
      hp: Number.POSITIVE_INFINITY,
      share: 1.35,
      poise: 0,
      open: 'broken',
    },
  ],
  attacks: [
    { id: 'stomp', range: [0, 3.6], arc: 180, weight: 1.4, cooldown: [2, 4], steps: [stomp], rest: 0.5 },
    { id: 'sweep', range: [0, 5], arc: 180, cooldown: [6, 9], steps: [sweep], rest: 1.1 },
    { id: 'rear', range: [0, 5], arc: 60, weight: 0.9, cooldown: [9, 13], steps: [rear], rest: 0.6 },
    {
      id: 'charge',
      range: [4, 24],
      arc: 35,
      weight: 1.3,
      cooldown: [8, 12],
      steps: [
        step.rush({
          windup: 1.25,
          speed: 12,
          distance: 30,
          width: 0.4,
          turn: 16,
          crash: 3.6,
          recover: 1.2,
          hit: { damage: 26, poise: 70, knockback: 13, launch: 6 },
        }),
      ],
      rest: 0.6,
    },
    {
      id: 'boulders',
      range: [4, 26],
      arc: 120,
      cooldown: [7, 11],
      steps: [
        step.barrage({
          anim: 'heave',
          pattern: 'scatter',
          count: 6,
          every: 0.16,
          radius: 6.5,
          recover: 0.4,
          strike: {
            area: area.circle(1.9),
            windup: 1.35,
            look: 'boulder',
            quake: 9,
            hit: { damage: 16, element: 'earth', poise: 34, knockback: 7 },
          },
        }),
      ],
      rest: 1,
    },
    { id: 'shake-off', range: [0, 6], hidden: true, steps: [shakeOff], rest: 0.6 },
    { id: 'earthquake', range: [0, 40], hidden: true, steps: [earthquake], rest: 0.5 },
  ],
  arena: { radius: 24, setup: monoliths },
  phases: [
    { id: 'gate', name: 'The Gate', attacks: { stomp: 1.4, sweep: 0.8, charge: 1.2, boulders: 0.8 }, music: 'boss' },
    {
      id: 'breach',
      name: 'The Breach',
      when: { hp: 0.64 },
      attacks: { stomp: 1.2, sweep: 1, rear: 1.2, charge: 1.2, boulders: 1 },
      haste: 1.08,
      enter: {
        seconds: 2.6,
        *run(me, f, b) {
          me.say('breach')
          me.pose('roar', 2.2)
          gaitOf(b).leanTo = -0.5
          f.pull(me.at, -7, 0.8, 12)
          yield 1.5
          gaitOf(b).leanTo = 0
          for (const e of [...f.fixtures]) f.fell(e)
          monoliths(f)
        },
      },
    },
    {
      id: 'fire-within',
      name: 'The Fire Within',
      when: { hp: 0.3 },
      attacks: { stomp: 1.5, sweep: 1, rear: 1.2, charge: 1, boulders: 1 },
      haste: 1.15,
      enter: {
        seconds: 2.4,
        *run(me, f, b) {
          me.say('fire-within')
          me.pose('crack', 2.4)
          gaitOf(b).leanTo = 0.4
          f.pull(me.at, -7, 0.8, 12)
          yield 1.8
          gaitOf(b).leanTo = 0
        },
      },
      music: 'boss-high',
    },
  ],
  break: { seconds: 6.5, grow: 1.15, next: 'sweep' },
  desperation: { hp: 0.12, attack: 'earthquake' },
  enrage: { after: 540, haste: 1.2, damage: 1.5 },
  rig: pose,
  intro: {
    seconds: 5,
    *run(me, _f, b) {
      const g = gaitOf(b)
      g.lean = g.leanTo = 0.9
      me.pose('sleep', 1.4)
      yield 1.4
      me.pose('awaken', 3)
      g.leanTo = -0.35
      yield 1.9
      me.say('awake')
      g.leanTo = 0
      // Then it turns to see who woke it.
      const [who] = me.ai.crowd.players
      if (who) me.legs.lookAt(who.entity)
    },
  },
  defeat: {
    seconds: 5,
    *run(me) {
      me.pose('collapse', 5)
      yield 5
    },
  },
  roam: 0,
  affinity: { physical: 0.9, fire: 0.4, water: 1.2, frost: 1.1 },
  loot: 'boss',
  xp: 800,
  level: 7,
  threat: 14,
  voice: 'warden',
  death: 'crumble',
  barks: {
    awake: ['*Stone grinds on stone.*'],
    breach: ['*It remembers what it was built for.*'],
    'fire-within': ['*Light spills from every crack.*'],
    earthquake: ['*The ground answers.*'],
  },
  tags: ['boss', 'construct', 'giant'],
})
