import type { Effect } from '@gf/vfx'
import {
  crack,
  drawIn,
  gather,
  glints,
  gone,
  inflow,
  kick,
  rays,
  rising,
  rush,
  scar,
  shards,
  signs,
  stones,
  streaks,
} from '@gf/vfx/library/index'
import { Vector3 } from 'three'
import type { Cast } from '../cast/cast.ts'
import type { Landing } from '../cast/payload.ts'
import { defineSpell } from '../cast/spell.ts'
import type { Ward } from '../cast/ward.ts'
import { towering } from '../stage/towering.ts'

const FOREVER = Number.POSITIVE_INFINITY
const UP = new Vector3(0, 1, 0)

// --- Still Mirror ---

export const stillMirror = defineSpell({
  id: 'still-mirror',
  name: 'Still Mirror',
  element: 'physical',
  school: 'arcane',
  tier: 1,
  about: 'A pane of hexagons, up for a heartbeat. Raise it at the last moment and the spell goes home.',
  tags: ['ward'],
  cost: { mana: 6, cooldown: 1.3 },
  style: { kind: 'instant' },
  aim: { at: 'direction', reach: 20 },
  timing: { gather: 0, recover: 0.3 },
  moving: { speed: 0.85 },
  circle: false,
  hints: { use: 'guard', range: [0, 40] },
  deliver: [
    {
      kind: 'ward',
      radius: 1.75,
      arc: 170,
      seconds: 1.1,
      perfect: 0.22,
      strength: 70,
      look(w) {
        const c = w.cast
        const fx = w.wear(c.fx({ at: w.position, dir: w.facing, seconds: FOREVER, pace: 1 }))
        fx.barrier({
          form: 'shield',
          radius: 1.75,
          arc: 66,
          fill: 0.3,
          enter: 0.14,
          exit: 0.22,
          build: [
            [0, 0],
            [0.3, 1, 'expoOut'],
            [0.5, 1],
            [1, 0.2],
          ],
        })
          .rune({
            design: 'seal',
            at: [0, 0, -1.95],
            up: [0, 0, -1],
            radius: [
              [0, 0.3],
              [0.5, 1.15, 'backOut'],
              [1, 1.5],
            ],
            enter: 0.16,
            exit: 0.16,
            spin: 3,
            fill: 0.08,
            glow: 0.9,
          })
          .light({
            at: [0, 0, -1.4],
            bright: [
              [0, 1.1],
              [0.5, 0.35],
              [1, 0],
            ],
            reach: 7,
            enter: 0.3,
          })
        // The rim flares while the timing is still perfect. That's the tell.
        fx.ring({ at: [0, 0, -1.7], up: [0, 0, -1], radius: rush(2, 0.3), style: 'line', width: 0.05, life: 0.24, erode: gone }).sound(
          'ward/up',
        )
        c.notes.pane = fx
        w.onEnd(() => {
          if (w.left > 0) return void c.fx({ at: w.position, scale: 1, seconds: 0.1 }).sound('ward/down', { volume: 0.5 })
          c.fx({ at: w.position, dir: w.facing, seconds: 0.8 })
            .burst(shards, 46, { at: [0, 0, -1.6], shape: { kind: 'sphere', radius: 1 }, speed: 0.9 })
            .sound('ward/break')
            .shake(0.35)
        })
      },
      onReflect: sendBack,
      onAbsorb(w, at) {
        ;(w.cast.notes.pane as Effect).strike(at, 0.8)
        w.cast
          .fx({ at, scale: 1, seconds: 0.4 })
          .flare({
            style: 'star',
            size: [
              [0, 1.5],
              [1, 0],
            ],
            life: 0.2,
          })
          .burst(glints, 3, { size: 0.7 })
          .sound('ward/hit', { volume: 0.7 })
      },
    },
  ],
})

/** The moment worth practicing for: everything stops, and then it's someone else's problem. */
function sendBack(w: Ward, at: Vector3) {
  const c = w.cast
  ;(c.notes.pane as Effect).strike(at, 2.2)
  const out = at.clone().sub(w.position).normalize()
  const fx = c.fx({ at, dir: out, frame: 'flight', scale: 1, seconds: 0.9, pace: 1 })
  // Small enough to see the pane ring behind it.
  crack(fx, 1.5)
  fx.ring({
    up: [0, 0, -1],
    radius: rush(3.6),
    life: 0.35,
    erode: gone,
    width: [
      [0, 0.3],
      [1, 0.05],
    ],
  })
    .ring({ up: [0, 0, -1], radius: rush(6.5, 0.05), style: 'line', width: 0.02, life: 0.5, erode: gone })
    .burst(shards, 26, { speed: 1.2 })
    .burst(glints, 10, { spread: 2 })
    .light({
      bright: [
        [0, 1.4],
        [1, 0],
      ],
      reach: 6,
      life: 0.4,
      priority: 2,
    })
    .sound('ward/hit', { pitch: 1.5 })
    .sound('magic/charged')
    .chroma(0.7, 0.35)
  const { time } = c.game
  time.hitStop(0.09)
  time.slowMo(0.42, 0.3, { blendIn: 0, blendOut: 0.25 })
}

// --- Horizon Cut ---

/** Seconds between the line and what it does. */
const BEAT = 0.38
const FAR = 50

export const horizonCut = defineSpell({
  id: 'horizon-cut',
  name: 'Horizon Cut',
  element: 'physical',
  school: 'arcane',
  tier: 2,
  about: 'Draw one line across the world. Nothing happens. Then everything above it moves.',
  tags: ['cut'],
  cost: { mana: 36, cooldown: 11 },
  style: { kind: 'instant' },
  aim: { at: 'direction', reach: FAR },
  timing: { gather: 0.6, hold: 0.24, recover: 0.7 },
  pose: { gather: 'cast-hold', release: 'cast-wave' },
  moving: { speed: 0.3 },
  circle: { at: 'feet', size: 2.2 },
  hints: { use: 'attack', range: [5, 45], crowd: 1 },
  on: {
    gather(c) {
      const fx = c.until(c.fx({ at: c.hand(), dir: c.direction, frame: 'flight', scale: 1, seconds: FOREVER, pace: 1 }), 'end')
      // Light thins out sideways until it's a single level line.
      fx.flare({
        style: 'star',
        size: [
          [0, 0],
          [0.5, 3],
        ],
        stretch: 4,
        enter: 0.6,
        exit: 0.06,
      })
        .stream(gather, 60, FOREVER, { spread: 1.4 })
        .stream(inflow, 20, FOREVER, { spread: 1.5 })
        .tick(() => void fx.move(c.hand()).aim(c.direction))
      c.hum('magic/gather')
    },
    hold: (c) => c.still(0.6, 1),
    release: drawLine,
  },
  deliver: [
    {
      kind: 'wave',
      width: 52,
      length: FAR,
      speed: 300,
      height: 3.2,
      from: (c) => c.feet(),
      hit: { hit: { damage: 78, knockback: 7, poise: 85, hitStop: 0.1, shake: 0.4 } },
    },
  ],
})

function drawLine(c: Cast) {
  const { magic } = c
  const at = c.chest()
  const d = c.direction.clone()
  // Tilted a little one way or the other, and it leans with the aim.
  const roll = (c.rng.float() < 0.5 ? -1 : 1) * c.rng.range(5, 11)
  const right = new Vector3().crossVectors(d, UP).normalize()
  const normal = new Vector3()
    .crossVectors(right, d)
    .normalize()
    .applyAxisAngle(d, (-roll * Math.PI) / 180)
  // A disc whose near edge is just ahead of the caster, so nothing behind them is touched.
  const reach = (FAR / 2) * c.scale
  const middle = at.clone().addScaledVector(d, reach + 1.5)
  const fx = c.fx({ at, dir: d, frame: 'flight', seconds: 2.4, pace: 1 })
  fx.slash({
    arc: 172,
    radius: [
      [0, 3],
      [0.35, FAR * 0.86, 'expoOut'],
      [1, FAR],
    ],
    width: [
      [0, 0.7],
      [0.3, 2.1],
      [1, 0.3],
    ],
    head: [
      [0, 0.1],
      [0.16, 1],
    ],
    tail: [
      [0, 0],
      [0.4, 0],
      [1, 0.9],
    ],
    roll,
    life: 0.5,
    rough: 0.12,
    glow: 1.4,
  })
    .slash({
      arc: 160,
      radius: [
        [0, 2],
        [0.35, FAR * 0.6, 'expoOut'],
        [1, FAR * 0.7],
      ],
      width: [
        [0, 0.3],
        [0.3, 0.7],
        [1, 0],
      ],
      head: [
        [0, 0.1],
        [0.16, 1],
      ],
      tail: [
        [0, 0],
        [0.3, 0],
        [1, 1],
      ],
      roll,
      life: 0.34,
      rough: 0.05,
    })
    .burst(streaks, 40, { size: 1.2, speed: 1.4 })
    .sound('arcane/release')
    .impactFrame(0.1)
    .chroma(0.5, 0.3)
  // The line stays in the air, thin as a hair, while the world catches up.
  const line = c.fx({ at, normal, seconds: 2.2, pace: 1 })
  line.ring({
    style: 'line',
    radius: [
      [0, FAR * 0.5],
      [0.05, FAR, 'expoOut'],
      [1, FAR],
    ],
    width: 0.0035,
    life: 1.9,
    alpha: [
      [0, 0],
      [0.05, 1],
      [0.3, 0.8],
      [1, 0],
    ],
    glow: 1.1,
  })
  c.after(BEAT, () => {
    const n = magic.slice(middle, normal, reach, c.caster, 2.6)
    line.sound(n > 0 ? 'explosion/large' : 'arcane/impact', { volume: n > 0 ? 0.9 : 0.5, pitch: 0.7 }).shake(n > 0 ? 0.8 : 0.25, 0.8)
    // Grass and dust are pressed flat along it.
    const flat = c.fx({ at: c.feet(), dir: d, seconds: 1.6 })
    flat.ring({
      radius: rush(FAR * 0.8, 0.05),
      height: 0.5,
      width: [
        [0, 0.2],
        [1, 0.03],
      ],
      life: 0.9,
      erode: gone,
      glow: 0.35,
    })
    for (let i = 1; i < 6; i++)
      magic.paint(at.x + d.x * i * 7, at.z + d.z * i * 7, 4 + i * 1.6, { press: 0.55, push: [d.x, d.z] }, c.caster)
  })
}

// --- Ninefold Seal ---

const FIRST = 4.5
const GAP = 6.3
/** Radius of each circle, from the ground up. Uneven on purpose: it reads as a machine, not a cone. */
const SIZES = [10.5, 6.2, 12.6, 4.6, 8.4, 14.5, 5.4, 9.6, 3.6]
const DESIGNS = ['seal', 'dial', 'gate', 'spark', 'seal', 'dial', 'gate', 'seal', 'spark']
/** Meters per second that the light falls. */
const DROP = 105

export const ninefoldSeal = defineSpell({
  id: 'ninefold-seal',
  name: 'Ninefold Seal',
  element: 'physical',
  school: 'arcane',
  tier: 3,
  about: 'Nine circles, each the key to the one below. Let a single drop of light fall through all of them.',
  cost: { mana: 95, cooldown: 60 },
  style: { kind: 'ritual', stages: [0.42, 0.42, 0.42, 0.42, 0.42, 0.42, 0.42, 0.42, 0.42] },
  aim: { at: 'ground', reach: 95, radius: 24 },
  timing: { gather: 0.4, hold: 0.6, recover: 1.2 },
  pose: { gather: 'cast-chant', hold: 'cast-chant', release: 'cast-sky' },
  moving: { speed: 0.2, hover: 0.5 },
  interrupt: 'stagger',
  circle: { at: 'feet', size: 3.6 },
  hints: { use: 'area', range: [28, 90], crowd: 4 },
  on: {
    gather(c) {
      c.notes.circles = []
      // Its aim is fixed by the first circle.
      c.notes.place = c.point.clone()
      const k = c.mods.size
      const fx = c.until(c.fx({ at: c.point, scale: k, seconds: FOREVER, pace: 1 }), 'end')
      fx.rune({ design: 'seal', radius: 23, ground: true, enter: 3.8, exit: 0.5, fill: 0.14 }).stream(rising, 50, FOREVER, {
        spread: 14,
        speed: 1.4,
        size: 2.4,
      })
      c.sky({ dark: 1.1, tint: '#a9b2ff', cover: 0.88, density: 1.6, enter: 3, leave: 5 }, 'done')
      c.hum('magic/gather')
    },
    stage: addCircle,
    hold: (c) => c.still(1.2, 1),
    end(c) {
      for (const s of c.notes.circles as Circle[]) if (c.interrupted && !c.released) shatter(c, s)
    },
  },
  deliver: [
    {
      kind: 'bolt',
      from: (c) => new Vector3().copy(c.notes.place).setY(c.notes.place.y + (FIRST + GAP * (Math.max(1, c.stage) - 1) + 5) * c.mods.size),
      toward: (c) => c.notes.place,
      speed: DROP,
      radius: 0.5,
      life: 4,
      unstoppable: true,
      look(b) {
        const c = b.cast
        const fx = b.wear(
          c.fx({ at: b.position, dir: new Vector3(0, -1, 0), frame: 'flight', scale: c.mods.size, seconds: FOREVER, pace: 1 }),
        )
        fx.flare({ size: 5.5, enter: 0.02, exit: 0.02 })
          .flare({ style: 'star', size: 12, enter: 0.02, exit: 0.02 })
          .beam({
            up: [0, 0, 1],
            length: [
              [0, 1],
              [0.5, 70],
              [1, 70],
            ],
            radius: 0.42,
            startWidth: 1,
            endWidth: 0.4,
            enter: 0.6,
            exit: 0.4,
            flares: false,
          })
          .light({ bright: 1.6, reach: 26, priority: 2 })
        // Each circle turns its key as the light goes through it.
        fx.tick(() => {
          for (const s of c.notes.circles as Circle[]) {
            if (s.used || b.position.y > s.y) continue
            s.used = true
            s.fx.stop(0.45)
            c.fx({ at: s.fx.position, scale: c.mods.size, seconds: 0.7, pace: 1 })
              .ring({
                radius: rush(s.radius * 1.7, 0.2),
                life: 0.5,
                erode: gone,
                width: [
                  [0, 0.3],
                  [1, 0.04],
                ],
              })
              .ring({ style: 'line', radius: rush(s.radius * 2.4, 0.2), width: 0.02, life: 0.6, erode: gone })
              .burst(signs, 8, { spread: s.radius, size: 2.6, speed: 2 })
          }
        })
      },
      land: {
        radius: 25,
        falloff: 0.55,
        everyone: true,
        hit: { damage: 300, knockback: 26, launch: 16, poise: 400, hitStop: 0.2, shake: 1.6, blockable: false, parryable: false },
        mark: 1,
        markRadius: 23,
        ground: { heat: 0.35, char: 0.9 },
        impact: 80,
        crater: [9, 5.2],
        run: unlock,
      },
    },
  ],
})

interface Circle {
  fx: Effect
  y: number
  radius: number
  used: boolean
}

function addCircle(c: Cast, n: number) {
  const i = n - 1
  const place = c.notes.place as Vector3
  const k = c.mods.size
  const radius = SIZES[i % SIZES.length]
  const at = place.clone()
  at.y += (FIRST + GAP * i) * k
  const fx = c.fx({ at, scale: k, seconds: FOREVER, pace: 1 })
  const way = i % 2 ? -1 : 1
  fx.rune({ design: DESIGNS[i % DESIGNS.length], radius, enter: 0.4, exit: 0.45, spin: way * (2 + i * 0.25), fill: 0.16, glow: 1.15 })
    .ring({
      style: 'line',
      radius: [
        [0, radius * 0.2],
        [0.5, radius * 1.08, 'expoOut'],
        [1, radius * 1.6],
      ],
      width: 0.02,
      enter: 0.3,
      exit: 0.4,
    })
    .stream(signs, 5, FOREVER, { spread: radius, size: 1.8, speed: 0.5 })
  if (i % 3 === 0)
    fx.light({
      bright: [
        [0, 0],
        [0.5, 0.8],
        [1, 0],
      ],
      reach: 26,
      priority: 1,
    })
  c.fx({ at, scale: k, seconds: 0.6, pace: 1 })
    .flare({
      size: [
        [0, radius * 1.6],
        [1, radius],
      ],
      alpha: [
        [0, 0.7],
        [1, 0],
      ],
      life: 0.35,
      glow: 0.6,
    })
    .ring({ radius: rush(radius * 1.5, 0.3), life: 0.4, erode: gone, glow: 0.8 })
    .sound('magic/circle', { pitch: 2 ** ([0, 2, 4, 7, 9, 12, 14, 16, 19][i % 9] / 12) * 0.8 })
    .shake(0.12 + i * 0.03)
  ;(c.notes.circles as Circle[]).push({ fx, y: at.y, radius, used: false })
}

function shatter(c: Cast, s: Circle) {
  s.fx.stop(0.2)
  c.fx({ at: s.fx.position, scale: c.mods.size, seconds: 1 }).burst(shards, 30, {
    shape: { kind: 'disc', radius: s.radius, inner: s.radius * 0.6 },
    size: 2,
    speed: 0.6,
  })
}

/** The last lock opens. */
function unlock(c: Cast, l: Landing) {
  const k = c.scale
  c.sky({ dark: -0.35, tint: '#e8d8ff', enter: 0.05, stay: 0.8, leave: 3 })
  const fx = c.fx({ at: l.at, scale: k, seconds: 7 })
  drawIn(fx, 0.06, 14, { at: [0, 1, 0] })
  crack(fx, 46, { at: [0, 3, 0] })
  fx.dome({ radius: rush(24, 0.06), half: true, life: 1, erode: gone, glow: 0.9 })
    .beam({
      radius: [
        [0, 2],
        [0.06, 7.5, 'expoOut'],
        [0.5, 4.6],
        [1, 0, 'cubicIn'],
      ],
      length: 260,
      life: 1.9,
      twist: 2,
      flow: 160,
      flares: false,
    })
    .ring({
      radius: rush(46),
      height: 2.2,
      width: [
        [0, 0.35],
        [1, 0.05],
      ],
      life: 1.5,
      erode: gone,
    })
    .ring({ style: 'line', radius: rush(70), width: 0.012, life: 2.2, erode: gone })
    .every(
      0.22,
      () =>
        fx.ring({
          at: [0, 1, 0],
          radius: rush(20),
          life: 0.7,
          erode: gone,
          glow: 0.6,
          width: [
            [0, 0.3],
            [1, 0.05],
          ],
        }),
      6,
    )
    .burst(streaks, 90, { at: [0, 2, 0], size: 4.5, speed: 3 })
    .burst(stones, 90, { size: 4.5, speed: 2.6, spread: 16 })
    .stream(rising, 60, 1.6, { spread: 16, speed: 9, size: 3 })
    .light({
      at: [0, 9, 0],
      bright: [
        [0, 5],
        [0.1, 3],
        [0.4, 1.3],
        [1, 0],
      ],
      reach: 95,
      life: 6,
      priority: 2,
    })
    .sound('explosion-big')
    .shake(1.8, 2.6)
    .flash(0.85, 0.5)
    .impactFrame(0.22)
    .radialBlur(1, 0.9)
  rays(fx, 60, { size: 5, speed: 3.4, at: [0, 2, 0] })
  scar(fx, 'cracks', 24, 30, {
    heat: [
      [0, 1],
      [0.35, 0.8],
      [0.8, 0],
      [1, 0],
    ],
  })
  kick(fx, 34, { life: 3.6, thick: 0.8 })
  // The cloud comes up through the light as it fades. It glows from inside with the color of the seal.
  c.after(0.55, () => void towering(c.fx({ at: l.at, scale: 5.2 * k, seconds: 11 })))
}
