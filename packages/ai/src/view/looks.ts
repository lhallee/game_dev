import { angleDelta, DEG, TAU, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import type { Effect, SlashOptions, Triple } from '@gf/vfx'
import {
  ash,
  cinders,
  crackle,
  droplets,
  dust,
  embers,
  gather,
  glints,
  gusts,
  inflow,
  motes,
  rising,
  sparks,
  spray,
  stones,
  streaks,
} from '@gf/vfx/library/particles'
import { crack, debris, gone, kick, rush, scar, shock } from '@gf/vfx/library/phrases'
import { reachOf } from '../attacks/area.ts'
import type { Telegraph } from '../types.ts'
import { curtain } from './curtain.ts'

/**
 * What an attack looks like, found by the `look` in its definition. The
 * warning on the ground is drawn for you. This adds what gathers while it
 * runs, and the blow itself.
 */
export interface StrikeLook {
  /** Colors. Defaults to those of its element. */
  palette?: string
  /** Builds up while the warning runs. `fx` sits where the strike will land and turns with it. */
  warn?(fx: Effect, t: Telegraph): void
  /** The blow. For a strike that stays dangerous, `fx` follows it and stops when it ends. */
  land?(fx: Effect, t: Telegraph): void
}

export interface ShotLook {
  palette?: string
  /** `fx` flies with the shot and points the way it goes. */
  fly(fx: Effect): void
  /** Where it ends. */
  hit?(fx: Effect): void
  /** While the shooter takes aim: `fx` is at their hands, and `seconds` is how long they take. */
  aim?(fx: Effect, seconds: number): void
}

export const strikeLooks = new Map<string, StrikeLook>()
export const shotLooks = new Map<string, ShotLook>()
export function defineStrikeLook(id: string, look: StrikeLook): StrikeLook {
  strikeLooks.set(id, look)
  return look
}
export function defineShotLook(id: string, look: ShotLook): ShotLook {
  shotLooks.set(id, look)
  return look
}

/** Broken stone is dark inside. Only magic leaves light in what it breaks, and light on the ground for no reason reads as spilled milk. */
const heatOf = (t: Telegraph) => (t.element === 'physical' ? 0 : 0.6)
const lengthOf = (t: Telegraph) => ('length' in t.area ? t.area.length : reachOf(t.area))
const widthOf = (t: Telegraph) => ('width' in t.area ? t.area.width : reachOf(t.area) * 0.4)
/** Direction of each arm of a star, or straight ahead for a line. */
function arms(t: Telegraph): Triple[] {
  const n = t.area.kind === 'star' ? t.area.arms : 1
  return Array.from({ length: n }, (_, i) => [-Math.sin((i / n) * TAU), 0, -Math.cos((i / n) * TAU)] as const)
}
const out = (dir: Triple, meters: number, y: number): Triple => [dir[0] * meters, y, dir[2] * meters]

// --- gestures that many attacks share ---

/** Something heavy meets the ground. `heat` is how much light it leaves in the cracks. */
export function slam(fx: Effect, r: number, o: { weight?: number; smoke?: string; rock?: string; heat?: number } = {}): Effect {
  const { weight = 1, heat = 0 } = o
  crack(fx, 1 + r * 0.9, { at: [0, 0.3, 0] })
  shock(fx, r * 1.3, 0.36 + r * 0.03, { height: 0.25 + r * 0.07 })
  kick(fx, r * 1.15, { smoke: o.smoke, thick: 0.8 + weight * 0.3 })
  debris(fx, Math.round(5 + r * 6 * weight), { speed: 0.8 + r * 0.12, size: 0.8 + r * 0.14, spread: r * 0.8, palette: o.rock })
  scar(fx, 'cracks', r * 0.9, 8, {
    heat: [
      [0, heat],
      [0.3, heat * 0.4],
      [0.6, 0],
      [1, 0],
    ],
  })
  return fx
    .light({
      at: [0, 1, 0],
      bright: [
        [0, 0.7 + weight * 0.5],
        [0.3, 0.4],
        [1, 0],
      ],
      reach: 4 + r * 2.4,
      life: 0.4,
    })
    .shake(Math.min(1.2, 0.12 * r * weight), 0.3 + r * 0.05)
}

/** Something sharp goes through the air in a wide arc. */
export function sweep(fx: Effect, r: number, arc: number, o: { y?: number; heavy?: number; flip?: boolean; roll?: number } = {}): Effect {
  const { y = 1, heavy = 0.5, flip = false, roll = 0 } = o
  const life = 0.26 + heavy * 0.16
  const cut = 0.09 / life
  fx.slash({
    at: [0, y, 0],
    arc,
    radius: r,
    width: r * (0.24 + heavy * 0.14),
    flip,
    roll,
    lift: 0.12,
    rough: 0.7,
    life,
    glow: 0.9 + heavy * 0.5,
    head: [
      [0, 0.05],
      [cut, 1.02],
      [1, 1.02],
    ],
    tail: [
      [0, 0],
      [cut, 0.05],
      [1, 0.9, 'quadIn'],
    ],
    erode: gone,
  }).slash({
    at: [0, y, 0],
    arc,
    radius: r * 1.01,
    width: 0.12 + r * 0.03,
    flip,
    roll,
    lift: 0.12,
    rough: 0.1,
    life: life * 0.8,
    glow: 1.8 + heavy,
    head: [
      [0, 0.05],
      [cut, 1.02],
      [1, 1.02],
    ],
    tail: [
      [0, 0],
      [cut, 0.05],
      [1, 0.9, 'quadIn'],
    ],
    erode: gone,
  })
  if (heavy > 0.4) fx.burst(streaks, Math.round(6 + heavy * 12), { at: [0, y, -r * 0.55], spread: r * 3, speed: 0.5 })
  return fx
}

/** A straight blow along the ground. */
function lance(fx: Effect, length: number, width: number, heat: number) {
  fx.beam({
    at: [0, 0.9, 0],
    up: [0, 0, -1],
    length: [
      [0, length * 0.3],
      [0.2, length, 'expoOut'],
      [1, length],
    ],
    radius: [
      [0, width * 0.34],
      [0.3, width * 0.2],
      [1, 0],
    ],
    life: 0.3,
    flow: 60,
    startWidth: 0.4,
    endWidth: 0.1,
    flares: false,
  })
  const n = Math.max(2, Math.round(length / Math.max(1, width)))
  for (let i = 0; i < n; i++)
    scar(fx, 'cracks', width * 0.55, 5, {
      at: [0, 0, -((i + 0.5) / n) * length],
      heat: [
        [0, heat],
        [0.3, heat * 0.15],
        [0.5, 0],
        [1, 0],
      ],
      delay: i * 0.012,
    })
  fx.burst(dust, Math.round(4 + length * 1.4), {
    at: [0, 0.1, -length / 2],
    shape: { kind: 'box', half: [width / 2, 0.05, length / 2] },
    size: 1.2,
  })
    .burst(sparks, Math.round(length * 1.6), { at: [0, 0.2, -length / 2], shape: { kind: 'box', half: [width / 3, 0.05, length / 2] } })
    .light({
      at: [0, 1, -length * 0.4],
      bright: [
        [0, 1],
        [1, 0],
      ],
      reach: 4 + length * 0.5,
      life: 0.25,
    })
    .shake(0.2, 0.25)
}

/** A front that races outward and has to be jumped. Follows a growing ring for as long as it lives. */
function front(fx: Effect, t: Telegraph, o: { height?: number; solid?: boolean; smoke?: string } = {}) {
  const { height = 0.95, solid = false } = o
  const radius = () => ('outer' in t.area ? (t.area.inner + t.area.outer) / 2 : reachOf(t.area))
  const rim = { form: 'ring', body: solid ? 0.75 : 0.4, torn: 0.75, rise: 2.4, drift: 1.2, enter: 0.08, exit: 0.3 } as const
  const a = fx.add(curtain, { ...rim, size: radius(), height, lean: 0.35, glow: 1.15 })
  const b = fx.add(curtain, { ...rim, size: radius(), height: height * 0.55, lean: 0.7, glow: 1.5, drift: -2 })
  fx.tick(() => {
    const r = radius()
    a.o.size = r + 0.35
    b.o.size = r
  })
    .every(0.05, () => {
      const r = radius()
      const n = Math.min(14, Math.round(2 + r))
      fx.burst(solid ? stones : sparks, n, {
        shape: { kind: 'disc', radius: r + 0.3, inner: r - 0.2 },
        speed: solid ? 0.45 : 0.4,
        size: solid ? 0.7 : 0.9,
      })
      fx.burst(dust, Math.round(n * 0.4), {
        shape: { kind: 'disc', radius: r + 0.3, inner: r - 0.4 },
        size: solid ? 1.4 : 0.9,
        palette: o.smoke,
      })
    })
    .light({
      at: [0, 0.8, 0],
      bright: [
        [0, 1],
        [0.5, 0.55],
        [1, 0],
      ],
      reach: 13,
    })
}

/** Used for any strike without a look of its own: what its shape suggests, in the colors of its element. */
export const plainStrike: Required<Pick<StrikeLook, 'land'>> = {
  land(fx, t) {
    const r = reachOf(t.area)
    switch (t.area.kind) {
      case 'circle':
        slam(fx, r, { heat: heatOf(t) })
        break
      case 'ring':
        if (t.active > 0) front(fx, t)
        else shock(fx, r, 0.5, { height: 0.6 })
        break
      case 'cone':
        sweep(fx, r, Math.min(300, t.area.angle), { heavy: Math.min(1, r / 6) })
        fx.burst(dust, Math.round(r * 2), { at: [0, 0.1, -r * 0.6], spread: r * 1.4 }).shake(0.1 + r * 0.03, 0.2)
        break
      case 'line':
        lance(fx, t.area.length, t.area.width, heatOf(t))
        break
      case 'star':
        for (const dir of arms(t)) {
          fx.beam({
            at: [0, 0.5, 0],
            up: dir,
            length: [
              [0, 1],
              [0.2, r, 'expoOut'],
              [1, r],
            ],
            radius: [
              [0, t.area.width * 0.4],
              [0.4, t.area.width * 0.25],
              [1, 0],
            ],
            life: 0.4,
            flow: 50,
            flares: false,
          })
          fx.burst(sparks, Math.round(r), { at: out(dir, r / 2, 0.1), up: dir, shape: { kind: 'box', half: [0.2, r / 2, 0.2] } })
        }
        fx.shake(0.35, 0.4)
        break
      case 'except':
        crack(fx, r * 0.6, { at: [0, 1, 0] })
        shock(fx, r, 0.6, { height: 1 })
        fx.flash(0.35, 0.3).shake(0.6, 0.5)
    }
  },
}

// --- teeth, claws, and bodies ---

/** How tall the attacker stands, in meters. Jaws close at the height of its head, whoever it is. */
const tallOf = (fx: Effect, t: Telegraph) => fx.vfx.game.world.get(t.source, Motor)?.bodyHeight ?? 1.7
const FORWARD: Triple = [0, 0, -1]
/** Fast across, then gone from the back. For anything that rips through in three or four frames. */
const RIP = {
  head: [
    [0, 0.05],
    [0.36, 1.02],
    [1, 1.02],
  ],
  tail: [
    [0, 0],
    [0.36, 0.08],
    [1, 0.92, 'quadIn'],
  ],
  erode: gone,
} satisfies Partial<SlashOptions>

/** Two crescents that snap shut over one spot: jaws, or with `sideways` a pair of arms. They reach back to whoever they belong to, so they read from any side. */
function snap(fx: Effect, at: Triple, size: number, sideways = false) {
  for (const half of [0, 1])
    fx.slash({
      at,
      up: [0, 0, 1],
      turn: Math.PI * half + (sideways ? Math.PI / 2 : 0),
      arc: 160,
      radius: [
        [0, size],
        [0.4, size * 0.34, 'quadIn'],
        [1, size * 0.26],
      ],
      width: [
        [0, size * 0.5],
        [0.4, size * 0.26],
        [1, size * 0.08],
      ],
      head: 1.02,
      tail: 0,
      rough: 0.9,
      lift: 1.1,
      glow: 1.5,
      life: 0.28,
      erode: [
        [0, 0],
        [0.4, 0.05],
        [1, 1, 'quadIn'],
      ],
    })
  fx.at(0.09, (f) =>
    f
      .flare({
        at,
        style: 'star',
        size: [
          [0, size * 1.9],
          [1, size * 0.2, 'quadIn'],
        ],
        life: 0.13,
      })
      .burst(streaks, 5, { at, speed: 0.35, size: 0.7 }),
  )
}

/** Teeth close in front of it, or on the marked spot. */
defineStrikeLook('bite', {
  land(fx, t) {
    const r = reachOf(t.area)
    snap(fx, [0, tallOf(fx, t) * 0.75, t.area.kind === 'cone' ? -r * 0.78 : 0], 0.2 + r * 0.22)
  },
})
/** Both arms at once. */
defineStrikeLook('grab', { land: (fx, t) => snap(fx, [0, tallOf(fx, t) * 0.55, -reachOf(t.area) * 0.6], reachOf(t.area) * 0.42, true) })

/** Three claws side by side. They come from the side the attack turns from. */
defineStrikeLook('claw', {
  land(fx, t) {
    const r = reachOf(t.area)
    const left = angleDelta(fx.vfx.game.world.get(t.source, Motor)?.yaw ?? t.yaw, t.yaw) < 0
    for (let i = 0; i < 3; i++)
      fx.slash({
        ...RIP,
        at: [0, tallOf(fx, t) * 0.6 + (1 - i) * 0.07 * (1 + r), 0],
        arc: 'angle' in t.area ? Math.min(170, t.area.angle * 1.1) : 150,
        radius: r * (0.96 - Math.abs(i - 1) * 0.07),
        width: 0.1 + r * 0.08,
        flip: !left,
        roll: left ? 26 : -26,
        lift: 0.1,
        rough: 0.55,
        glow: 1.2,
        delay: i * 0.014,
        life: 0.26,
      })
  },
})

/** A toss of the head: two hooks that rip up out of the ground. */
defineStrikeLook('tusks', {
  land(fx, t) {
    const r = reachOf(t.area)
    const tall = tallOf(fx, t)
    for (const side of [-1, 1])
      fx.slash({
        ...RIP,
        at: [side * 0.18 * tall, tall * 0.45, 0],
        arc: 115,
        radius: r * 0.86,
        width: r * 0.17,
        roll: 90 + side * 9,
        flip: true,
        lift: 0.15,
        rough: 0.6,
        life: 0.28,
      })
    const at: Triple = [0, 0.05, -r * 0.6]
    fx.burst(stones, 10, { at, size: 0.55, palette: 'mud' }).burst(dust, 7, { at, size: 0.8 }).ground(0.6, { press: 0.6, push: 'out' }, at)
  },
})

/** A body comes down with its claws out. */
defineStrikeLook('pounce', {
  land(fx, t) {
    const r = reachOf(t.area)
    for (const side of [-1, 1])
      fx.slash({
        ...RIP,
        at: [side * r * 0.2, tallOf(fx, t) * 0.7, r * 0.4],
        arc: 100,
        radius: r,
        width: r * 0.17,
        roll: 90 - side * 13,
        lift: 0.15,
        rough: 0.6,
        life: 0.25,
        delay: side * 0.01 + 0.01,
      })
    kick(fx, r * 0.95, { thick: 0.7, life: 0.9 })
    fx.burst(stones, Math.round(3 + r * 5), { size: 0.5, speed: 0.6, spread: r * 0.8, palette: 'mud' })
      .ground(r * 0.8, { press: 0.7, push: 'out' })
      .shake(0.1 * r, 0.25)
  },
})

/** Out of the sky and up again. What it leaves is the wind of its wings. */
defineStrikeLook('dive', {
  land(fx, t) {
    const r = reachOf(t.area)
    shock(fx, r * 1.15, 0.36, { height: 0.35 })
    kick(fx, r * 0.95, { thick: 0.6, life: 0.8 })
    fx.burst(gusts, 14, { at: [0, 0.5, 0], spread: r * 1.2 })
      .burst(streaks, 8, { at: [0, 0.4, 0], speed: 0.4 })
      .ground(r, { press: 0.4, push: 'out' })
      .shake(0.12, 0.25)
  },
})

/** Runs with the body and not with the marked lane: dust from under it, and clods thrown up behind. */
defineStrikeLook('charge', {
  land(fx, t) {
    const { world } = fx.vfx.game
    const tall = tallOf(fx, t)
    fx.every(0.05, () => {
      const body = world.get(t.source, Transform)
      if (!body) return
      const at = fx.local(body.viewPosition)
      fx.burst(dust, 3, { at, size: 0.4 + tall * 0.5, spread: 1 + tall }).burst(stones, 1, { at, size: 0.5, speed: 0.55, palette: 'mud' })
    })
  },
})

/** A boot, or anything else that only shoves. */
defineStrikeLook('kick', {
  land(fx, t) {
    const r = reachOf(t.area)
    const at: Triple = [0, tallOf(fx, t) * 0.5, -r * 0.6]
    fx.ring({ at, up: FORWARD, radius: rush(0.45 + r * 0.12, 0.3), life: 0.22, erode: gone, glow: 0.9 })
      .burst(streaks, 5, { at, up: FORWARD, aim: 'up', spread: 2, speed: 0.4 })
      .burst(dust, 5, { at: [0, 0.05, -r * 0.35], size: 0.7 })
  },
})
/** The flat of a shield: a hard ring of air in front of it. */
defineStrikeLook('bash', {
  land(fx, t) {
    const r = reachOf(t.area)
    const at: Triple = [0, tallOf(fx, t) * 0.58, -r * 0.5]
    crack(fx, 0.7 + r * 0.2, { at })
    fx.ring({ at, up: FORWARD, radius: rush(r * 0.48, 0.35), height: 0.2, life: 0.26, erode: gone })
      .burst(streaks, 12, { at, up: FORWARD, aim: 'up', spread: 3.5, speed: 0.6 })
      .burst(dust, 8, { at: [0, 0.05, -r * 0.4], size: 0.9 })
      .shake(0.18, 0.25)
  },
})

/** Air thrown out in every direction. */
defineStrikeLook('gust', {
  palette: 'wind',
  land(fx, t) {
    const r = reachOf(t.area)
    shock(fx, r * 1.15, 0.42, { at: [0, 0.2, 0], height: 0.9 })
    kick(fx, r, { thick: 0.7 })
    fx.burst(gusts, Math.round(10 + r * 7), { at: [0, 0.8, 0], spread: r * 1.3, speed: 1.5, size: 1.2 })
      .distort({
        look: 'shock',
        size: [
          [0, 0.8],
          [1, r * 2.2, 'expoOut'],
        ],
        life: 0.35,
      })
      .ground(r * 1.1, { push: 'out' })
      .shake(0.2, 0.3)
  },
})

/** Thrown in handfuls, so it opens like a fan and lands from near to far. */
defineStrikeLook('acid', {
  palette: 'poison',
  land(fx, t) {
    const r = reachOf(t.area)
    const y = tallOf(fx, t) * 0.5
    const half = (('angle' in t.area ? t.area.angle : 360) / 2) * DEG
    for (let i = 0; i < 6; i++) {
      const a = fx.rng.range(-half, half) * 0.8
      const [x, z] = [Math.sin(a), -Math.cos(a)]
      fx.burst(droplets, Math.round(6 + r), {
        at: [x * 0.6, y, z * 0.6],
        up: [x, 0.25, z],
        speed: 0.4 + r * 0.16,
        size: 1.4,
        palette: 'poison',
      })
    }
    for (let i = 0; i < 3 + r; i++) {
      const a = fx.rng.range(-half, half)
      const far = Math.sqrt(fx.rng.range(0.06, 0.95)) * r
      const at: Triple = [Math.sin(a) * far, 0, -Math.cos(a) * far]
      const size = fx.rng.range(0.35, 0.85)
      fx.at(0.06 + far * 0.035, (f) => {
        scar(f, 'splat', size, 6, {
          at,
          heat: [
            [0, 0.6],
            [0.3, 0.2],
            [1, 0],
          ],
        })
        f.splash({ at, radius: size * 0.7, height: size * 0.9, look: 'glow', life: 0.45, glow: 0.6 }).burst(spray, 3, {
          at,
          palette: 'poison',
          size: 0.9,
        })
      })
    }
  },
})

// --- stone and steel ---

defineStrikeLook('stomp', {
  palette: 'dust',
  land(fx) {
    slam(fx, 2.7, { weight: 2 })
    fx.distort({
      look: 'shock',
      size: [
        [0, 1],
        [1, 9, 'expoOut'],
      ],
      life: 0.4,
    }).ground(3, { push: [0, 0] })
  },
})
defineStrikeLook('crash', {
  palette: 'dust',
  land(fx, t) {
    slam(fx, reachOf(t.area) * 0.9, { weight: 2 })
    fx.burst(stones, 30, { speed: 1.5, size: 1.8, spread: 3 }).distort({
      look: 'shock',
      size: [
        [0, 1],
        [1, 12, 'expoOut'],
      ],
      life: 0.45,
    })
  },
})
defineStrikeLook('shockwave', { palette: 'dust', land: (fx, t) => front(fx, t, { solid: true, height: 1.05 }) })
defineStrikeLook('sound-ring', { palette: 'wind', land: (fx, t) => front(fx, t, { height: 1.2 }) })
defineStrikeLook('buck', {
  palette: 'dust',
  land(fx, t) {
    kick(fx, reachOf(t.area) * 1.2)
    fx.burst(stones, 14, { spread: 3 }).shake(0.5, 0.5)
  },
})
defineStrikeLook('tail', {
  palette: 'dust',
  land(fx, t) {
    const r = reachOf(t.area)
    sweep(fx, r, t.area.kind === 'cone' ? t.area.angle : 180, { y: 1.1, heavy: 1 })
    kick(fx, r * 0.9, { at: [0, 0, -r * 0.4] })
    fx.burst(stones, 20, { at: [0, 0.2, -r * 0.6], spread: r }).shake(0.5, 0.4)
  },
})
defineStrikeLook('fissure', {
  palette: 'fire',
  warn(fx, t) {
    const L = lengthOf(t)
    for (const dir of arms(t))
      fx.stream(embers, L * 1.5, undefined, {
        at: out(dir, L / 2, 0),
        up: dir,
        shape: { kind: 'box', half: [0.3, L / 2, 0.05] },
        speed: 0.5,
      })
  },
  land(fx, t) {
    const L = lengthOf(t)
    const n = Math.round(L / 1.7)
    for (const dir of arms(t))
      for (let i = 0; i < n; i++) {
        const at = out(dir, ((i + 0.7) / n) * L, 0)
        fx.flames({
          at,
          delay: i * 0.025,
          count: 7,
          radius: 0.6,
          height: [
            [0, 0],
            [0.15, 2.6 - i * 0.08, 'backOut'],
            [0.6, 1.3],
            [1, 0, 'quadIn'],
          ],
          life: 0.8,
        })
        scar(fx, 'cracks', 1.1, 7, {
          at,
          delay: i * 0.025,
          heat: [
            [0, 1],
            [0.5, 0.6],
            [1, 0],
          ],
        })
      }
    fx.burst(cinders, 26, { spread: 4 })
      .light({
        at: [0, 1.5, 0],
        bright: [
          [0, 2],
          [0.4, 1],
          [1, 0],
        ],
        reach: 17,
        life: 0.9,
      })
      .shake(0.6, 0.5)
  },
})
defineStrikeLook('eruption', {
  palette: 'fire',
  land(fx, t) {
    const r = reachOf(t.area)
    slam(fx, r, { heat: 1 })
    fx.flames({
      count: 16,
      radius: r * 0.7,
      height: [
        [0, 0],
        [0.2, r * 1.6, 'backOut'],
        [1, 0, 'quadIn'],
      ],
      life: 0.8,
    }).burst(cinders, 16, { spread: r })
  },
})
defineStrikeLook('blast', {
  palette: 'fire',
  land: (fx, t) => void fx.vfx.play('explosion', { at: fx.position, scale: reachOf(t.area) * 0.42, palette: fx.palette }),
})
/** A rock out of the sky. */
defineStrikeLook('boulder', {
  palette: 'dust',
  warn: (fx, t) => fall(fx, t, { height: 24, slant: 0.25, size: 1.5, trail: 'dust' }),
  land(fx, t) {
    slam(fx, reachOf(t.area), { weight: 2 })
    fx.burst(stones, 26, { speed: 1.4, size: 2, spread: 2 })
  },
})
defineStrikeLook('thorns', {
  palette: 'nature',
  land(fx, t) {
    const r = reachOf(t.area)
    fx.tendrils({
      surface: 'wood',
      palette: 'wood',
      count: 14,
      form: 'burst',
      length: r * 1.1,
      thick: 0.2,
      radius: r * 0.5,
      curl: 0.5,
      grow: [
        [0, 0],
        [0.12, 1, 'expoOut'],
        [0.7, 1],
        [1, 0, 'quadIn'],
      ],
      life: 1.3,
    })
    kick(fx, r)
    fx.shake(0.25)
  },
})
defineStrikeLook('frost', {
  palette: 'frost',
  land(fx, t) {
    const r = reachOf(t.area)
    crack(fx, r * 1.3, { at: [0, 0.4, 0] })
    fx.crystals({
      form: 'cluster',
      count: 14,
      radius: r * 0.8,
      height: r * 0.9,
      lean: 30,
      life: 1.4,
      grow: [
        [0, 0],
        [0.06, 1.1, 'expoOut'],
        [0.1, 1],
        [1, 1],
      ],
      erode: [
        [0, 0],
        [0.8, 0],
        [1, 1],
      ],
    })
    scar(fx, 'frost', r, 7)
    fx.ground(r, { frost: 1 }).shake(0.25)
  },
})

// --- glass and light ---

for (const [id, y] of [
  ['glass', 0.95],
  ['glass-arc', 1.05],
] as const)
  defineStrikeLook(id, {
    palette: 'blade',
    land(fx, t) {
      if (t.area.kind === 'line') {
        const { length: L, width } = t.area
        fx.beam({
          at: [0, y, 0],
          up: [0, 0, -1],
          length: [
            [0, L * 0.4],
            [0.15, L, 'expoOut'],
            [1, L * 1.02],
          ],
          radius: [
            [0, width * 0.14],
            [0.4, width * 0.07],
            [1, 0],
          ],
          life: 0.32,
          flow: 90,
          startWidth: 0.2,
          endWidth: 0,
          flares: false,
        })
        for (let i = 0; i < 3; i++)
          fx.ring({
            at: [0, y, -L * (0.3 + i * 0.25)],
            up: [0, 0, -1],
            delay: 0.02 + i * 0.02,
            radius: rush(width * 0.5, 0.2),
            width: [
              [0, 0.4],
              [1, 0.1],
            ],
            life: 0.22,
            erode: gone,
            glow: 0.8,
          })
        fx.burst(streaks, 14, { at: [0, y, -L * 0.6], up: [0, 0, -1] }).burst(glints, 6, { at: [0, y, -L * 0.7], spread: 2 })
      } else
        sweep(fx, reachOf(t.area), t.area.kind === 'cone' ? t.area.angle : 200, {
          y,
          heavy: 0.8,
          roll: fx.rng.range(-14, 14),
          flip: fx.rng.chance(0.5),
        })
      fx.light({
        at: [0, y, -1.5],
        bright: [
          [0, 1.1],
          [1, 0],
        ],
        reach: 7,
        life: 0.2,
      }).shake(0.15, 0.2)
    },
  })
defineStrikeLook('plunge', {
  palette: 'blade',
  land(fx, t) {
    const r = reachOf(t.area)
    slam(fx, r, { heat: 0.8 })
    fx.beam({
      radius: [
        [0, 0.5],
        [0.2, 0.26],
        [1, 0],
      ],
      length: 14,
      life: 0.35,
      flow: 80,
      flares: false,
    }).blades({ form: 'rain', count: 8, radius: r * 0.9, size: 1.1, distance: 5, flight: 0.12, spread: 0.08, life: 1 })
  },
})

// --- the sky machine ---

/** Something comes down from high above and arrives exactly when the warning runs out. */
function fall(fx: Effect, t: Telegraph, o: { height: number; slant: number; size: number; trail?: string }) {
  const a = fx.rng.range(0, TAU)
  const { height: h, slant, size } = o
  const from: Triple = [Math.cos(a) * h * slant, h, Math.sin(a) * h * slant]
  const body = fx.vfx.spawn({ at: fx.point(from), palette: fx.palette, frame: 'flight', seconds: Number.POSITIVE_INFINITY, quiet: true })
  body.aim(fx.position.clone().sub(body.position))
  const p = body.position.clone()
  const start = p.clone()
  const spin = o.trail ? null : ({ style: 'star', size: size * 3.4, spin: 0.9, glow: 0.8, enter: 0.1, exit: 0.02 } as const)
  body.flare({ size: size * 2.2, style: 'glow', glow: 1.3, enter: 0.1, exit: 0.02 })
  if (spin) body.flare(spin)
  body
    .beam({
      up: [0, 0, 1],
      length: [
        [0, 1],
        [0.5, size * 6],
        [1, size * 6],
      ],
      radius: size * 0.42,
      startWidth: 1,
      endWidth: 0,
      flow: -60,
      enter: 0.15,
      exit: 0.03,
      flares: false,
    })
    .trail({
      width: [
        [0, size * 0.7],
        [1, 0],
      ],
      linger: 0.3,
      glow: 0.7,
      palette: o.trail,
    })
    .stream(o.trail ? stones : embers, 60, undefined, { size: size * 0.8, spread: size })
    .light({ bright: 1, reach: 10 })
  if (o.trail)
    body.billow({ count: 5, spread: size * 0.3, size: size * 0.6, heat: 0.15, smoke: 'stone', erode: 0, enter: 0.05, exit: 0.02 })
  const seconds = Math.min(0.62, t.seconds * 0.7)
  fx.tick(() => {
    const k = 1 - (t.seconds - t.time) / seconds
    if (t.phase !== 'warning') {
      body.stop(0.15)
      return
    }
    // Waits out of sight until there's just enough time left to fall.
    if (body.alive && !body.stopping) body.move(k <= 0 ? p.copy(start).setY(start.y + 400) : p.lerpVectors(start, fx.position, k ** 1.15))
  }).onEnd(() => body.stop(0.12))
}

defineStrikeLook('star', {
  palette: 'arcane',
  warn: (fx, t) => fall(fx, t, { height: 27, slant: 0.34, size: 1 }),
  land(fx, t) {
    const r = reachOf(t.area)
    crack(fx, r * 1.7, { at: [0, 0.4, 0] })
    shock(fx, r * 1.5, 0.5, { height: 0.45 })
    kick(fx, r * 0.9, { count: 6 })
    scar(fx, 'cracks', r * 0.8, 6)
    fx.beam({
      radius: [
        [0, 0.55],
        [0.25, 0.22],
        [1, 0],
      ],
      length: [
        [0, 9],
        [1, 5],
      ],
      life: 0.4,
      flow: 90,
      flares: false,
    })
      .burst(sparks, 34, { speed: 1.1 })
      .burst(crackle, 12, { at: [0, 0.4, 0], size: 1.4 })
      .burst(glints, 7, { at: [0, 0.8, 0], spread: 3 })
      .light({
        at: [0, 1.2, 0],
        bright: [
          [0, 2.2],
          [0.25, 0.9],
          [1, 0],
        ],
        reach: 10,
        life: 0.5,
        priority: 2,
      })
      .shake(0.22, 0.3)
  },
})

/** The hands of a clock: low blades of light that sweep the floor. */
defineStrikeLook('beam', {
  palette: 'gold',
  warn(fx, t) {
    const L = lengthOf(t)
    for (const dir of arms(t))
      fx.beam({
        at: out(dir, 0.8, 0.34),
        up: dir,
        length: [
          [0, 0.2],
          [0.5, L, 'cubicIn'],
          [1, L],
        ],
        radius: [
          [0, 0.02],
          [0.5, 0.05],
          [1, 0],
        ],
        enter: t.seconds,
        exit: 0.05,
        flow: 20,
        glow: 0.7,
        flares: false,
      })
    fx.stream(gather, 40, undefined, { at: [0, 0.5, 0], spread: 1.6 })
  },
  land(fx, t) {
    const L = lengthOf(t)
    for (const dir of arms(t)) {
      fx.beam({
        at: out(dir, 0.8, 0.36),
        up: dir,
        length: [
          [0, 1],
          [0.5, L, 'expoOut'],
          [1, L],
        ],
        radius: [
          [0, 0.05],
          [0.2, 0.42, 'backOut'],
          [0.5, 0.27],
          [1, 0],
        ],
        enter: 0.25,
        exit: 0.2,
        flow: 80,
        twist: 0.5,
        startWidth: 1.1,
        endWidth: 0.55,
        flares: false,
      })
      // Where the light grazes the floor.
      fx.stream(sparks, L * 4, undefined, {
        at: out(dir, L / 2, 0.08),
        up: dir,
        shape: { kind: 'box', half: [0.18, L / 2, 0.05] },
        speed: 0.55,
        size: 0.9,
      })
      fx.stream(motes, L * 1.2, undefined, { at: out(dir, L / 2, 0.2), up: dir, shape: { kind: 'box', half: [0.4, L / 2, 0.2] } })
      // Well away from whoever holds the beam, or it would drown out their own colors.
      for (const share of [0.38, 0.72])
        fx.light({
          at: out(dir, L * share, 0.9),
          bright: [
            [0, 0],
            [0.5, 0.75],
            [1, 0],
          ],
          reach: 9,
          priority: 2,
        })
    }
    fx.flare({ at: [0, 0.4, 0], size: 2.4, style: 'glow', glow: 0.3 }).shake(0.25, 0.4)
  },
})

/** The tall hand, which can't be jumped: a wall of night. */
defineStrikeLook('wall', {
  palette: 'void',
  warn(fx, t) {
    fx.add(curtain, {
      form: 'line',
      size: lengthOf(t),
      height: [
        [0, 0.2],
        [0.5, 1.4, 'quadIn'],
        [1, 0],
      ],
      enter: t.seconds,
      exit: 0.1,
      glow: 0.6,
      torn: 0.9,
    })
  },
  land(fx, t) {
    const L = lengthOf(t)
    const w = widthOf(t)
    const h = t.height
    const sheet = { form: 'line', torn: 0.7, rise: 4, drift: 7, enter: 0.25, exit: 0.25 } as const
    fx.add(curtain, { ...sheet, at: [-w * 0.32, -0.1, 0], size: L, height: h * 1.15, lean: -0.5, body: 0.5, glow: 1.1 })
    fx.add(curtain, { ...sheet, at: [w * 0.32, -0.1, 0], size: L, height: h * 1.15, lean: 0.5, body: 0.5, glow: 1.1 })
    fx.add(curtain, { ...sheet, at: [0, -0.1, 0], size: L, height: h * 1.4, body: 0.95, palette: 'shadow', cover: 1, glow: 0.7, torn: 0.5 })
    fx.beam({
      at: [0, 0.35, 0],
      up: [0, 0, -1],
      length: L,
      radius: w * 0.16,
      enter: 0.2,
      exit: 0.2,
      flow: 40,
      startWidth: 1,
      endWidth: 0.7,
      flares: false,
    })
      .stream(ash, L * 2.4, undefined, { at: [0, 1.2, -L / 2], shape: { kind: 'box', half: [w * 0.4, 1, L / 2] }, palette: 'shadow' })
      .stream(motes, L * 2, undefined, { at: [0, 1, -L / 2], shape: { kind: 'box', half: [w * 0.5, 1, L / 2] } })
    for (const share of [0.4, 0.75])
      fx.light({
        at: [0, 1.4, -L * share],
        bright: [
          [0, 0],
          [0.5, 0.75],
          [1, 0],
        ],
        reach: 10,
        priority: 2,
      })
  },
})

/** Height of the machine's heart, where its power gathers. */
const HEART = 2.75
/** Where to put lights that come from the heart. Any closer, and they burn out the body around it. */
const CLEAR = HEART + 3.2

defineStrikeLook('gravity', {
  palette: 'void',
  warn(fx, t) {
    const r = reachOf(t.area)
    fx.blackHole({
      at: [0, HEART, 0],
      radius: [
        [0, 0.05],
        [0.5, 0.95, 'cubicIn'],
        [1, 0],
      ],
      disk: [
        [0, 0.4],
        [0.5, 1.6],
        [1, 0],
      ],
      up: [0.3, 1, 0.2],
      enter: t.seconds,
      exit: 0.06,
    })
      .stream(inflow, 90, undefined, { at: [0, HEART, 0], spread: 4, size: 1.6 })
      .stream(rising, 40, undefined, { spread: 5 })
      .every(0.24, () =>
        fx.ring({
          radius: [
            [0, r],
            [1, 0.5, 'cubicIn'],
          ],
          style: 'line',
          width: 0.05,
          life: 0.5,
          alpha: [
            [0, 0],
            [0.4, 0.8],
            [1, 1],
          ],
        }),
      )
      .light({
        at: [0, CLEAR, 0],
        bright: [
          [0, 0],
          [0.5, 0.9],
          [1, 0],
        ],
        reach: 14,
        enter: t.seconds,
      })
      .every(0.3, () => fx.shake(0.12, 0.4))
  },
  land(fx, t) {
    const r = reachOf(t.area)
    crack(fx, r * 1.5, { at: [0, 1.4, 0] })
    fx.dome({ at: [0, 0, 0], half: true, radius: rush(r * 1.05, 0.05), life: 0.5, erode: gone, glow: 1.2 })
      .ring({
        radius: rush(r * 1.35, 0.05),
        height: 0.9,
        width: [
          [0, 0.6],
          [1, 0.12],
        ],
        life: 0.6,
        erode: gone,
      })
      .flare({
        at: [0, 1.6, 0],
        style: 'star',
        stretch: 3,
        size: [
          [0, r * 2.4],
          [1, 1, 'quadIn'],
        ],
        life: 0.4,
      })
      .burst(streaks, 46, { at: [0, 1.4, 0], size: 2, speed: 1.4 })
      .burst(stones, 30, { size: 1.6, speed: 1.6, spread: 5 })
      .light({
        at: [0, 1.6, 0],
        bright: [
          [0, 3.4],
          [0.2, 1.4],
          [1, 0],
        ],
        reach: 22,
        life: 0.8,
        priority: 2,
      })
      .distort({
        look: 'shock',
        at: [0, 1.4, 0],
        size: [
          [0, 1],
          [1, r * 3.2, 'expoOut'],
        ],
        life: 0.5,
      })
      .shake(0.9, 0.7)
      .flash(0.3, 0.25)
      .radialBlur(0.45, 0.4)
    kick(fx, r * 1.1, { life: 1.6 })
    scar(fx, 'cracks', r * 0.75, 10)
  },
})

defineStrikeLook('eclipse', {
  palette: 'light',
  warn(fx, t) {
    const y = 8.5
    fx.mood({
      tint: '#5b4b9a',
      stops: -1.7,
      amount: [
        [0, 0],
        [0.4, 1, 'sineInOut'],
        [0.5, 1],
        [1, 0],
      ],
      enter: t.seconds,
      exit: 0.25,
    })
      .blackHole({
        at: [0, y, 0],
        radius: [
          [0, 0.1],
          [0.3, 2.1, 'backOut'],
          [0.5, 2.3],
          [1, 2.8],
        ],
        disk: 0.9,
        reach: 1.7,
        up: [0, 0.35, 1],
        enter: t.seconds,
        exit: 0.08,
        palette: 'light',
      })
      .flare({
        at: [0, y, 0],
        style: 'glow',
        size: [
          [0, 0],
          [0.5, 15],
          [1, 30],
        ],
        glow: 0.55,
        enter: t.seconds,
        exit: 0.08,
      })
      .flare({
        at: [0, y, 0],
        style: 'star',
        stretch: 2.6,
        size: [
          [0, 0],
          [0.35, 7],
          [0.5, 19, 'cubicIn'],
          [1, 34],
        ],
        glow: 0.7,
        enter: t.seconds,
        exit: 0.08,
      })
      .stream(inflow, 70, undefined, { at: [0, y, 0], spread: 7, size: 2 })
      .light({
        at: [0, y, 0],
        bright: [
          [0, 0],
          [0.5, 1.6],
          [1, 0],
        ],
        reach: 30,
        enter: t.seconds,
        priority: 2,
      })
  },
  land(fx, t) {
    const r = reachOf(t.area)
    crack(fx, 9, { at: [0, 8.5, 0] })
    fx.dome({ at: [0, 2, 0], radius: rush(r, 0.08), life: 0.7, erode: gone, glow: 1.3 })
      .ring({
        radius: rush(r * 1.1, 0.05),
        height: 2.2,
        width: [
          [0, 0.5],
          [1, 0.1],
        ],
        life: 0.9,
        erode: gone,
      })
      .ring({ radius: rush(r * 1.2, 0.05), style: 'line', width: 0.04, life: 1.1, erode: gone })
      .burst(streaks, 70, { at: [0, 4, 0], size: 3, speed: 2.2 })
      .burst(embers, 120, { spread: 22, speed: 1.4, size: 1.6 })
      .light({
        at: [0, 7, 0],
        bright: [
          [0, 2.2],
          [0.25, 0.9],
          [1, 0],
        ],
        reach: 46,
        life: 1.1,
        priority: 2,
      })
      .shake(1, 0.9)
      .flash(0.4, 0.45)
      .radialBlur(0.8, 0.6)
      .impactFrame(0.09)
  },
})

defineStrikeLook('rising', {
  palette: 'stone',
  warn: (fx, t) =>
    void fx
      .stream(stones, 26, undefined, { spread: 2.4, speed: 0.4, size: 0.7 })
      .stream(dust, 14, undefined, { spread: 2 })
      .every(0.2, () => fx.shake(0.06, 0.3))
      .at(t.seconds * 0.5, () => scar(fx, 'cracks', reachOf(t.area) * 0.8, 9, { heat: 0 })),
  land(fx, t) {
    kick(fx, reachOf(t.area) * 1.3)
    fx.burst(stones, 34, { speed: 1.25, size: 1.7, spread: 3 }).shake(0.4, 0.5)
  },
})

/** Lines between stars. They light up one after another, from the middle outward. */
defineStrikeLook('constellation', {
  palette: 'arcane',
  warn(fx, t) {
    const L = lengthOf(t)
    arms(t).forEach((dir, a) => {
      for (let i = 0; i < 5; i++) {
        const m = L * (0.14 + 0.2 * i)
        fx.flare({
          at: out(dir, m, 0.3),
          style: 'star',
          size: [
            [0, 0],
            [0.12, 2.2, 'backOut'],
            [0.5, 1.1],
            [1, 0],
          ],
          spin: 0.15 * (a % 2 ? 1 : -1),
          enter: t.seconds,
          delay: i * 0.05,
          exit: 0.05,
        })
      }
    })
    fx.stream(glints, 30, undefined, { spread: L * 0.9 })
  },
  land(fx, t) {
    const L = lengthOf(t)
    const w = widthOf(t)
    for (const dir of arms(t)) {
      const sheet = {
        form: 'line',
        turn: Math.atan2(-dir[0], -dir[2]),
        torn: 0.8,
        rise: 9,
        drift: 12,
        life: 0.55,
        erode: 0,
        alpha: [
          [0, 1],
          [0.3, 0.9],
          [1, 0, 'quadIn'],
        ],
      } as const
      fx.add(curtain, {
        ...sheet,
        size: [
          [0, L * 0.2],
          [0.15, L, 'expoOut'],
          [1, L],
        ],
        height: [
          [0, 0.5],
          [0.2, 5.4, 'expoOut'],
          [1, 7],
        ],
        body: 0.55,
        glow: 1.4,
      })
      for (let i = 0; i < 4; i++) {
        const m = L * (0.14 + 0.24 * i)
        fx.beam({
          at: out(dir, m, 0),
          length: [
            [0, 1],
            [0.2, 11, 'expoOut'],
            [1, 13],
          ],
          radius: [
            [0, w * 0.3],
            [0.3, w * 0.16],
            [1, 0],
          ],
          life: 0.45,
          delay: i * 0.025,
          flow: 70,
          flares: false,
        })
      }
      fx.burst(sparks, Math.round(L * 1.4), { at: out(dir, L / 2, 0.1), up: dir, shape: { kind: 'box', half: [w * 0.3, L / 2, 0.05] } })
      scar(fx, 'glow', L * 0.4, 0.8, { at: out(dir, L * 0.45, 0) })
    }
    fx.light({
      at: [0, CLEAR, 0],
      bright: [
        [0, 1.8],
        [0.3, 0.8],
        [1, 0],
      ],
      reach: 26,
      life: 0.6,
      priority: 2,
    })
      .shake(0.45, 0.4)
      .flash(0.16, 0.2)
  },
})

defineStrikeLook('supernova', {
  palette: 'light',
  warn(fx, t) {
    const y = HEART + 1.2
    const r = reachOf(t.area)
    fx.mood({ tint: '#6a4fb8', stops: -1.3, enter: t.seconds * 0.5, exit: 0.2 })
      .flare({
        at: [0, y, 0],
        style: 'glow',
        size: [
          [0, 1],
          [0.45, 7],
          [0.5, 12, 'cubicIn'],
          [1, 30],
        ],
        glow: 1.1,
        enter: t.seconds,
        exit: 0.08,
      })
      .flare({
        at: [0, y, 0],
        style: 'star',
        stretch: 2.2,
        size: [
          [0, 1],
          [0.45, 10],
          [0.5, 22, 'cubicIn'],
          [1, 40],
        ],
        spin: 0.05,
        glow: 0.8,
        enter: t.seconds,
        exit: 0.08,
      })
      .rune({ design: 'dial', radius: 9, ground: true, enter: t.seconds * 0.6, exit: 0.1, palette: 'gold' })
      .runes({ design: 'seal', count: 3, gap: 1.1, radius: 3.4, at: [0, y + 1.6, 0], enter: t.seconds * 0.5, exit: 0.1, palette: 'gold' })
      .stream(inflow, 150, undefined, { at: [0, y, 0], spread: 9, size: 2.2 })
      .stream(gather, 60, undefined, { at: [0, y, 0], spread: 3 })
      .light({
        at: [0, CLEAR, 0],
        bright: [
          [0, 0],
          [0.5, 1.6, 'quadIn'],
          [1, 0],
        ],
        reach: 34,
        enter: t.seconds,
        priority: 2,
      })
      .every(0.35, (i) => fx.shake(0.05 + i * 0.018, 0.5))
      .every(0.5, () =>
        fx.ring({
          at: [0, 0.1, 0],
          radius: [
            [0, r * 0.9],
            [1, 1, 'cubicIn'],
          ],
          style: 'line',
          width: 0.03,
          life: 0.7,
          alpha: [
            [0, 0],
            [0.4, 0.7],
            [1, 1],
          ],
        }),
      )
  },
  land(fx, t) {
    const r = reachOf(t.area)
    const y = HEART + 1.2
    crack(fx, 34, { at: [0, y, 0] })
    fx.dome({ at: [0, 1, 0], radius: rush(r * 1.15, 0.05), life: 0.9, erode: gone, glow: 1.6 })
      .dome({ at: [0, 1, 0], radius: rush(r * 0.8, 0.05), life: 0.6, erode: gone, glow: 1.6 })
      .flare({
        at: [0, y, 0],
        style: 'star',
        stretch: 4,
        size: [
          [0, 46],
          [1, 6, 'quadIn'],
        ],
        life: 0.8,
      })
      .beam({
        radius: [
          [0, 5],
          [0.1, 3.4],
          [0.7, 2.2],
          [1, 0],
        ],
        length: 160,
        life: 1.5,
        flow: 120,
        flares: false,
      })
      .burst(streaks, 90, { at: [0, y, 0], size: 4, speed: 2.6 })
      .burst(embers, 160, { spread: 22, speed: 2.4, size: 2 })
      .burst(stones, 60, { size: 2.2, speed: 2.2, spread: 12 })
      .light({
        at: [0, CLEAR + 2, 0],
        bright: [
          [0, 4],
          [0.25, 1.8],
          [1, 0],
        ],
        reach: 60,
        life: 1.8,
        priority: 2,
      })
      .shake(1.5, 1.6)
      .flash(1, 0.7)
      .impactFrame(0.16)
      .radialBlur(1, 0.8)
    for (let i = 0; i < 3; i++) shock(fx, r * (0.8 + i * 0.35), 0.7 + i * 0.2, { delay: i * 0.1, height: 2 })
    kick(fx, r * 0.8, { life: 2.6, count: 26 })
    scar(fx, 'scorch', 7, 14)
  },
})

defineStrikeLook('tide', { palette: 'lightning', land: (fx, t) => front(fx, t, { smoke: 'snow' }) })

/** A crescent the width of a room. */
defineStrikeLook('moon', {
  palette: 'arcane',
  warn: (fx, t) =>
    void fx
      .flare({
        at: [0, 1.7, -1.4],
        style: 'star',
        size: [
          [0, 0],
          [0.4, 2.4],
          [0.5, 3.4],
          [1, 0],
        ],
        enter: t.seconds,
        exit: 0.05,
        spin: 0.3,
      })
      .stream(gather, 60, undefined, { at: [0, 1.7, -1.4] }),
  land(fx, t) {
    const r = reachOf(t.area)
    sweep(fx, r, t.area.kind === 'cone' ? t.area.angle : 160, { y: 1.15, heavy: 1, flip: fx.rng.chance(0.5), roll: fx.rng.range(-10, 10) })
    fx.burst(crackle, 14, { at: [0, 1.1, -r * 0.6], spread: 5 })
      .burst(glints, 8, { at: [0, 1.1, -r * 0.6], spread: 4 })
      .light({
        at: [0, 1.2, -2],
        bright: [
          [0, 1.6],
          [1, 0],
        ],
        reach: 9,
        life: 0.25,
      })
      .shake(0.2, 0.2)
  },
})

// --- things that fly ---

defineShotLook('comet', {
  palette: 'arcane',
  aim(fx, seconds) {
    fx.stream(gather, 70, undefined, { spread: 1.6 })
      .flare({
        style: 'star',
        size: [
          [0, 0],
          [0.5, 3.6],
          [1, 0],
        ],
        spin: 0.5,
        enter: seconds,
        exit: 0.2,
      })
      .light({
        bright: [
          [0, 0],
          [0.5, 0.9],
          [1, 0],
        ],
        reach: 8,
        enter: seconds,
      })
  },
  fly(fx) {
    fx.flare({ size: 1.5, style: 'glow', glow: 1.3, enter: 0.08, exit: 0.1 })
      .flare({ size: 2.3, style: 'star', spin: 0.8, glow: 0.8, enter: 0.08, exit: 0.1 })
      .beam({
        up: [0, 0, 1],
        length: [
          [0, 0.4],
          [0.5, 2.6],
          [1, 1],
        ],
        radius: 0.3,
        startWidth: 1,
        endWidth: 0,
        flow: -40,
        enter: 0.12,
        exit: 0.1,
        flares: false,
      })
      .trail({
        width: [
          [0, 0.5],
          [1, 0],
        ],
        linger: 0.4,
        glow: 0.8,
      })
      .stream(motes, 40, undefined, { size: 1.1 })
      .light({ bright: 0.8, reach: 7 })
  },
  hit(fx) {
    crack(fx, 1.9)
    shock(fx, 1.7, 0.35)
    fx.burst(sparks, 22)
      .burst(crackle, 9)
      .burst(glints, 5)
      .light({
        bright: [
          [0, 1.6],
          [1, 0],
        ],
        reach: 7,
        life: 0.3,
      })
      .shake(0.12, 0.2)
  },
})
const glob = (palette: string): ShotLook => ({
  palette,
  fly: (fx) =>
    void fx
      .flare({ size: 0.9, glow: 1, enter: 0.05, exit: 0.1 })
      .trail({
        width: [
          [0, 0.34],
          [1, 0],
        ],
        linger: 0.28,
        glow: 0.7,
      })
      .stream(motes, 24)
      .light({ bright: 0.5, reach: 5 }),
  hit(fx) {
    crack(fx, 1.2)
    fx.burst(sparks, 12).light({
      bright: [
        [0, 1],
        [1, 0],
      ],
      reach: 5,
      life: 0.25,
    })
  },
})
defineShotLook('bolt', glob('arcane'))
defineShotLook('ember', glob('fire'))
defineShotLook('acid', glob('poison'))
defineShotLook('frost', glob('frost'))
defineShotLook('glass', glob('blade'))
defineShotLook('sound-ring', {
  palette: 'wind',
  fly: (fx) =>
    void fx.every(0.09, () =>
      fx.ring({
        up: [0, 0, -1],
        radius: [
          [0, 0.3],
          [1, 1.1, 'quadOut'],
        ],
        width: [
          [0, 0.2],
          [1, 0.04],
        ],
        life: 0.4,
        erode: gone,
        glow: 0.8,
      }),
    ),
  hit(fx) {
    shock(fx, 2, 0.4)
    fx.burst(motes, 14)
  },
})
/** The air behind something thrown or shot. The thing itself is drawn by whoever has a model for it. */
const wake = (palette: string, width: number, linger: number, glow: number): ShotLook => ({
  palette,
  fly: (fx) =>
    void fx.trail({
      width: [
        [0, width],
        [1, 0],
      ],
      linger,
      glow,
    }),
})
defineShotLook('knife', wake('blade', 0.07, 0.16, 0.7))
defineShotLook('javelin', wake('physical', 0.09, 0.24, 0.6))
defineShotLook('arrow', wake('physical', 0.05, 0.22, 0.5))
defineShotLook('heavy-arrow', wake('steel', 0.13, 0.32, 1))
defineShotLook('boulder', {
  palette: 'stone',
  fly: (fx) =>
    void fx
      .billow({ count: 5, spread: 0.3, size: 0.6, heat: 0, smoke: 'stone', erode: 0, enter: 0.05, exit: 0.02 })
      .stream(dust, 20, undefined, { size: 0.8 })
      .stream(stones, 10, undefined, { speed: 0.3 }),
  hit: (fx) => void slam(fx, 1.8, { weight: 1.4 }),
})
