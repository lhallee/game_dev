import { clamp, hypot } from '@gf/core'
import type { Effect } from '@gf/vfx'
import { ash, cinders, crack, embers, gone, inflow, kick, rays, rush, scar, shock, smoke, stones } from '@gf/vfx/library/index'
import { Vector3 } from 'three'
import type { Cast } from '../cast/cast.ts'
import type { Landing } from '../cast/payload.ts'
import { defineSpell } from '../cast/spell.ts'
import { orb, shapesReady } from '../stage/shapes.ts'
import { voiceOf } from '../stage/sound.ts'

const FOREVER = Number.POSITIVE_INFINITY

// --- Candle to Sun ---

/** The ball itself, over the caster's head or in flight. */
function sun(fx: Effect, radius: number): Effect {
  fx.add(orb, {
    radius: [
      [0, 0],
      [0.5, radius, 'backOut'],
      [1, radius * 1.2],
    ],
    rough: 0.2,
  })
  return fx
    .flare({
      size: [
        [0, 0],
        [0.5, radius * 4.6],
        [1, 0],
      ],
      glow: 0.5,
    })
    .flames({
      count: 9,
      radius: radius * 0.72,
      height: [
        [0, 0],
        [0.5, radius * 1.7],
        [1, 0],
      ],
      at: [0, radius * 0.1, 0],
      ground: false,
      speed: 1.4,
      girth: 0.8,
    })
    .light({
      bright: [
        [0, 0],
        [0.5, 1.5],
        [1, 0],
      ],
      reach: 7 + radius * 7,
      flicker: 0.25,
      priority: 2,
    })
    .stream(embers, 26)
}
const overhead = (c: Cast) => c.above(0.55 + 1.75 * c.scale)

export const candleToSun = defineSpell({
  id: 'candle-to-sun',
  name: 'Candle to Sun',
  element: 'fire',
  school: 'ember',
  tier: 1,
  about: 'Hold a flame overhead and feed it. A spark lights a campfire. A small sun burns down a wood.',
  cost: { mana: 14, cooldown: 1.2 },
  style: { kind: 'grow', seconds: 2.4, least: 0.25 },
  aim: { at: 'ground', reach: 48, radius: 5.5 },
  timing: { gather: 0.25, hold: 0.06, recover: 0.5 },
  pose: { hold: 'cast-gather' },
  moving: { speed: 0.7 },
  circle: false,
  hints: { use: 'area', range: [8, 42], hold: 1.5 },
  prepare: shapesReady(orb),
  on: {
    gather(c) {
      const fx = c.until(c.fx({ at: overhead(c), seconds: FOREVER }), 'release')
      sun(fx, 1.5).stream(inflow, 22, FOREVER, { spread: 1.9 })
      fx.tick(() => {
        fx.scale = c.scale
        fx.move(overhead(c))
      })
      c.hum('fire/loop')
    },
  },
  deliver: [
    {
      kind: 'bolt',
      from: overhead,
      speed: 27,
      gravity: 8,
      radius: 0.7,
      life: 6,
      trail: { mark: 0.45, markRadius: 0.9 },
      trailEvery: 2.2,
      look: (b) => void sun(b.wear(b.cast.fx({ at: b.position, seconds: FOREVER })), 1.5).stream(cinders, 34),
      land: {
        radius: 5.5,
        falloff: 0.4,
        hit: { damage: 64, knockback: 9, launch: 5, poise: 40, hitStop: 0.05, shake: 0.35 },
        status: 60,
        mark: 1,
        markRadius: 4.6,
        impact: 19,
        run: sunburst,
      },
    },
  ],
})

function sunburst(c: Cast, l: Landing) {
  const fx = c.fx({ at: l.at, normal: l.normal, seconds: 4 })
  crack(fx, 12, { at: [0, 1.4, 0] })
  shock(fx, 10, 0.5)
  kick(fx, 5.5)
  rays(fx, 34, { size: 1.7, speed: 1.3, at: [0, 1, 0] })
  fx.billow({
    count: 22,
    form: 'dome',
    life: 1.5,
    spread: [
      [0, 0.6],
      [0.25, 3.4, 'expoOut'],
      [1, 4.2],
    ],
    size: [
      [0, 0.8],
      [0.2, 2.1, 'expoOut'],
      [1, 2.4],
    ],
    rise: [
      [0, 0.4],
      [1, 5.2, 'sineOut'],
    ],
    heat: [
      [0, 1],
      [0.1, 0.95],
      [0.4, 0.5],
      [0.75, 0.12],
      [1, 0],
    ],
    erode: [
      [0, 0],
      [0.4, 0],
      [1, 1, 'sineIn'],
    ],
  })
    // The sun stands up out of its own blast: a pillar far taller than the fire is wide.
    .billow({
      count: 20,
      form: 'column',
      height: 11,
      delay: 0.06,
      life: 1.9,
      spread: [
        [0, 0.5],
        [0.3, 1.1, 'expoOut'],
        [1, 1.5],
      ],
      size: [
        [0, 0.4],
        [0.18, 1.7, 'expoOut'],
        [1, 2.1],
      ],
      rise: [
        [0, -4],
        [0.2, 0.4, 'expoOut'],
        [1, 2.4],
      ],
      heat: [
        [0, 1],
        [0.16, 0.92],
        [0.45, 0.46],
        [0.75, 0.1],
        [1, 0],
      ],
      smoke: 'soot',
      erode: [
        [0, 0],
        [0.45, 0.04],
        [1, 1, 'sineIn'],
      ],
      stagger: 0.14,
    })
    // What the fire turns into starts inside it and outlives it.
    .billow({
      count: 18,
      form: 'cap',
      delay: 0.3,
      life: 3.4,
      roll: 0.5,
      spread: [
        [0, 0.8],
        [0.3, 2.6, 'cubicOut'],
        [1, 3.6],
      ],
      size: [
        [0, 0.5],
        [0.25, 1.7, 'cubicOut'],
        [1, 2.3],
      ],
      rise: [
        [0, 5],
        [0.3, 10.5, 'cubicOut'],
        [1, 13],
      ],
      heat: [
        [0, 0.8],
        [0.14, 0.5],
        [0.34, 0.1],
        [1, 0],
      ],
      smoke: 'soot',
      erode: [
        [0, 0],
        [0.4, 0.1],
        [1, 1, 'sineIn'],
      ],
      wind: 0.4,
    })
    .ring({ style: 'line', radius: rush(15, 0.04), width: 0.05, life: 0.7, erode: gone })
    .flames({
      count: 30,
      radius: [
        [0, 1],
        [0.2, 4.4, 'expoOut'],
        [1, 4.8],
      ],
      height: [
        [0, 0],
        [0.1, 4, 'backOut'],
        [0.4, 2.2],
        [1, 0, 'quadIn'],
      ],
      life: 2.6,
      delay: 0.08,
    })
    .burst(cinders, 30, { at: [0, 0.6, 0], size: 1.3, speed: 1.2 })
    .burst(embers, 90, { spread: 8, size: 1.6 })
    .light({
      at: [0, 2.4, 0],
      bright: [
        [0, 3],
        [0.1, 1.8],
        [0.4, 0.9],
        [1, 0],
      ],
      reach: 24,
      life: 2.6,
      priority: 2,
    })
    .distort({
      look: 'shock',
      at: [0, 1.4, 0],
      size: [
        [0, 1],
        [1, 20, 'expoOut'],
      ],
      life: 0.45,
    })
    .distort({ look: 'haze', at: [0, 3.4, 0], size: 9, life: 2.6 })
    .at(0.5, (f) => f.stream(smoke, 9, 1.4, { at: [0, 2, 0], size: 2, spread: 5 }))
  scar(fx, 'scorch', 5.2, 16)
  fx.sound(`${voiceOf(c.element)}/impact-big`, { volume: 0.4 + c.scale * 0.6 })
  if (c.scale > 0.85) fx.flash(0.25, 0.14).radialBlur(0.35)
}

// --- Ash Step ---

export const ashStep = defineSpell({
  id: 'ash-step',
  name: 'Ash Step',
  element: 'fire',
  school: 'ember',
  tier: 1,
  about: 'Burn away here and kindle there. The line between keeps burning.',
  tags: ['movement'],
  cost: { mana: 12, cooldown: 3.5, charges: 2 },
  style: { kind: 'instant' },
  aim: { at: 'direction', reach: 12 },
  timing: { gather: 0, recover: 0.12 },
  pose: { release: 'cast-flick' },
  moving: { speed: 1 },
  circle: false,
  hints: { use: 'escape', range: [0, 14] },
  deliver: [
    {
      kind: 'blink',
      distance: 12,
      safe: 0.3,
      leave: { radius: 2.2, hit: { damage: 14, knockback: 5, poise: 16, hitStop: 0.02, shake: 0.05 }, status: 40, mark: 0.6 },
      arrive: { radius: 2.4, hit: { damage: 14, knockback: 6, poise: 20, hitStop: 0.02, shake: 0.05 }, status: 40, mark: 0.4 },
      look: stepAway,
    },
  ],
})

function stepAway(c: Cast, from: Vector3, to: Vector3) {
  const { magic } = c
  const way = new Vector3().subVectors(to, from)
  const far = way.length()
  if (far < 0.2) return
  way.divideScalar(far)
  // The grass between catches.
  for (let d = 1; d < far; d += 1) {
    const x = from.x + way.x * d
    const z = from.z + way.z * d
    magic.paint(x, z, 0.7 * c.scale, { heat: 0.55, char: 0.1 }, c.caster)
  }
  // What stays behind is still burning in the caster's shape.
  const out = c.fx({ at: from, dir: way, seconds: 1.1 })
  const body = { shape: { kind: 'cylinder', radius: 0.3, height: c.height } } as const
  const model = magic.modelOf(c.caster)
  if (model) out.ghost(model, { seconds: 0.7, palette: c.palette, glow: 1.2 })
  out
    .flames({
      count: 9,
      radius: 0.32,
      height: [
        [0, 0],
        [0.1, 2.3, 'backOut'],
        [0.35, 1.9],
        [1, 0, 'quadIn'],
      ],
      girth: 0.42,
      life: 0.7,
    })
    .stream(embers, 150, 0.45, { ...body, speed: 0.6 })
    .stream(ash, 80, 0.7, { ...body })
    .ring({ radius: rush(2.2), life: 0.35, erode: gone })
    .light({
      at: [0, 1.4, 1.2],
      bright: [
        [0, 0.9],
        [1, 0],
      ],
      reach: 8,
      life: 0.7,
    })
    .sound('magic/teleport', { pitch: 1.1 })
  // A torn ribbon of flame along the path.
  const mid = from.clone().addScaledVector(way, far / 2)
  mid.y += c.height * 0.5
  c.fx({ at: mid, dir: way, frame: 'flight', seconds: 0.4 })
    .beam({
      at: [0, 0, far / (2 * c.scale)],
      up: [0, 0, -1],
      length: far / c.scale,
      radius: [
        [0, 0.55],
        [0.3, 0.3],
        [1, 0],
      ],
      startWidth: 0.2,
      endWidth: 1,
      flow: 30,
      life: 0.32,
      flares: false,
      erode: [
        [0, 0.1],
        [1, 1],
      ],
    })
    .burst(cinders, 9, { speed: 0.4 })
  const arrive = c.fx({ at: to, dir: way, seconds: 0.9 })
  crack(arrive, 2.6, { at: [0, 0.9, 0] })
  shock(arrive, 3, 0.4)
  arrive
    .flames({
      count: 14,
      ring: true,
      radius: [
        [0, 0.3],
        [0.4, 1.5, 'expoOut'],
        [1, 1.8],
      ],
      height: [
        [0, 0],
        [0.12, 1.5, 'backOut'],
        [1, 0, 'quadIn'],
      ],
      life: 0.6,
    })
    .burst(embers, 34, { spread: 2 })
    .light({
      at: [0, 1.5, -1.3],
      bright: [
        [0, 1.1],
        [1, 0],
      ],
      reach: 9,
      life: 0.6,
    })
    .sound(`${voiceOf(c.element)}/release`, { volume: 0.7 })
}

// --- Fallen Ember ---

const FALL = 1.35
/** Where it comes from, relative to where it lands: over the caster's shoulder. */
const origin = (c: Cast) => {
  const side = c.notes.side ?? 0.5
  return new Vector3(-c.direction.x * 46 - c.direction.z * side * 34, 88, -c.direction.z * 46 + c.direction.x * side * 34).add(c.point)
}

export const fallenEmber = defineSpell({
  id: 'fallen-ember',
  name: 'Fallen Ember',
  element: 'fire',
  school: 'ember',
  tier: 3,
  about: 'Pull one coal out of the sky. Wherever it lands, the maps will need correcting.',
  cost: { mana: 85, cooldown: 45 },
  style: { kind: 'ritual', stages: [0.45, 0.45, 0.5] },
  aim: { at: 'ground', reach: 75, radius: 15 },
  timing: { gather: 0.5, hold: 0.2, recover: 0.9 },
  pose: { gather: 'cast-chant', hold: 'cast-chant', release: 'cast-slam' },
  moving: { speed: 0.3 },
  circle: { at: 'feet', size: 3.4 },
  hints: { use: 'area', range: [20, 75], crowd: 3 },
  prepare: shapesReady(orb),
  on: {
    gather(c) {
      c.notes.side = c.rng.float() < 0.5 ? -1 : 1
      c.sky({ dark: 0.9, tint: '#ff9a78', cover: 0.62, enter: 1.4, leave: 3.5 }, 'done')
      // A red star that wasn't there before, getting bigger.
      const star = c.until(c.fx({ at: origin(c), scale: 1, seconds: FOREVER }), 'release')
      star
        .flare({
          style: 'star',
          size: [
            [0, 0],
            [0.5, 22],
            [1, 60],
          ],
          spin: 0.1,
          enter: 1.5,
        })
        .flare({
          size: [
            [0, 0],
            [0.5, 16],
            [1, 40],
          ],
          enter: 1.5,
        })
        .tick(() => void star.move(origin(c)))
      const mark = c.until(c.fx({ at: c.point, scale: 1, seconds: FOREVER }), 'release')
      mark
        .rune({ design: 'sun', radius: 9, ground: true, enter: 1.4, exit: 0.4, fill: 0.25 })
        .stream(embers, 26, FOREVER, { spread: 14 })
        .tick(() => void mark.move(c.point))
      c.hum('magic/gather', 'release')
    },
    stage: (c, n) =>
      void c
        .fx({ at: c.feet(), scale: 1, seconds: 0.7 })
        .ring({ radius: rush(3 + n * 1.6), life: 0.5, erode: gone, glow: 0.8 })
        .burst(embers, 16, { spread: 5 }),
  },
  deliver: [
    {
      kind: 'bolt',
      from: origin,
      toward: (c) => c.point,
      speed: 108 / FALL,
      radius: 1.2,
      life: 6,
      unstoppable: true,
      look: (b) => {
        const fx = b.wear(b.cast.fx({ at: b.position, dir: b.velocity, frame: 'flight', seconds: FOREVER, pace: 1 }))
        fx.add(orb, { radius: 2.5, rough: 0.3, crust: 0.55, speed: 0.6, enter: 0.05, exit: 0.02 })
        fx.billow({ count: 13, spread: 1.9, size: 2.3, at: [0, 0, 1.6], heat: 0.86, erode: 0.22, enter: 0.1, exit: 0.05 })
          .billow({ count: 9, form: 'ball', at: [0, 0, 5.5], spread: 1.6, size: 2, heat: 0.5, erode: 0.35, enter: 0.1, exit: 0.1 })
          .flare({ size: 24, glow: 0.8 })
          .flare({ style: 'burst', size: 15, spin: 0.6, glow: 0.7, erode: 0.3 })
          .beam({
            up: [0, 0, 1],
            length: [
              [0, 4],
              [0.5, 34],
              [1, 34],
            ],
            radius: 3,
            startWidth: 1.15,
            endWidth: 0,
            flow: -70,
            enter: 0.2,
            exit: 0.05,
            flares: false,
          })
          .trail({
            style: 'smoke',
            width: [
              [0, 3.4],
              [0.3, 6],
              [1, 9],
            ],
            linger: 2.4,
            palette: 'smoke',
            glow: 0.5,
            cover: 0.85,
            exit: 2.4,
          })
          .stream(embers, 170, FOREVER, { size: 3.4, spread: 9 })
          .stream(cinders, 26, FOREVER, { size: 2.4, speed: 0.6 })
          .light({ bright: 2.2, reach: 46, priority: 2 })
          .sound('meteor/fall')
      },
      land: {
        radius: 15,
        falloff: 0.55,
        everyone: true,
        hit: { damage: 210, knockback: 20, launch: 13, poise: 200, hitStop: 0.16, shake: 1.2, blockable: false, parryable: false },
        status: 100,
        mark: 1,
        markRadius: 13,
        impact: 46,
        crater: [7.5, 3],
        run: skyfall,
      },
    },
  ],
})

function skyfall(c: Cast, l: Landing) {
  const { magic } = c
  // The crater is there by now, so stand on its floor.
  const at = l.at.clone()
  at.y = magic.surfaceAt(at.x, at.z, at.y)
  c.play('explosion', { at: l.at, scale: 3.6 * c.scale })
  const fx = c.fx({ at: l.at, scale: c.scale, seconds: 4 })
  shock(fx, 30, 0.9, { height: 1.2 })
  kick(fx, 21, { life: 3.4, thick: 1.2 })
  scar(fx, 'cracks', 13, 26, {
    heat: [
      [0, 1],
      [0.35, 0.75],
      [0.8, 0],
      [1, 0],
    ],
  })
  fx.ring({ style: 'line', radius: rush(44, 0.03), width: 0.02, life: 1.3, erode: gone })
    .burst(stones, 60, { size: 3.4, speed: 2.3, spread: 12 })
    .burst(cinders, 44, { size: 2.6, speed: 2.2, spread: 6 })
    .light({
      at: [0, 5, 0],
      bright: [
        [0, 4],
        [0.08, 2.4],
        [0.4, 1],
        [1, 0],
      ],
      reach: 60,
      life: 4,
      priority: 2,
    })
    .sound('explosion/huge')
  // The rock stays where it fell, and takes its time cooling.
  const rock = c.fx({ at, scale: c.scale, seconds: 70 })
  rock.add(orb, {
    radius: 2.4,
    at: [0, 0.5, 0],
    rough: 0.34,
    speed: 0.12,
    crust: [
      [0, 0.45],
      [0.12, 0.8],
      [0.45, 1],
      [1, 1],
    ],
    glow: [
      [0, 1.2],
      [0.3, 0.7],
      [0.7, 0.12],
      [1, 0.05],
    ],
    alpha: [
      [0, 1],
      [0.97, 1],
      [1, 0],
    ],
    life: 70,
    erode: [
      [0, 0],
      [0.96, 0],
      [1, 1],
    ],
  })
  rock
    .stream(smoke, 5, 22, { at: [0, 2.6, 0], size: 2.2, spread: 3 })
    .stream(embers, 12, 18, { at: [0, 2, 0], spread: 5 })
    .light({
      at: [0, 2.4, 0],
      bright: [
        [0, 1.2],
        [0.3, 0.5],
        [1, 0],
      ],
      reach: 16,
      life: 30,
      flicker: 0.3,
      priority: 1,
    })
  // Burning pieces go out in all directions and start fires of their own.
  const n = Math.round(8 * clamp(c.scale, 0.5, 2))
  const from = at.clone().setY(at.y + 3)
  const land = c.copy({ power: 0.16, origin: from })
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + c.rng.range(-0.25, 0.25)
    const r = c.rng.range(15, 30) * Math.sqrt(c.scale)
    const to = new Vector3(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r)
    to.y = magic.surfaceAt(to.x, to.z, at.y + 20)
    const speed = c.rng.range(15, 20)
    const time = hypot(to.x - from.x, to.z - from.z) / speed
    land.deliver({
      kind: 'bolt',
      from: () => from,
      toward: () => to.clone().setY(to.y + 0.5 * 14 * time * time),
      speed: hypot(speed, (to.y - from.y) / time + 0.5 * 14 * time),
      gravity: 14,
      life: 5,
      radius: 0.3,
      look: (b) =>
        void b
          .wear(b.cast.fx({ at: b.position, scale: 1, seconds: FOREVER }))
          .flare({ size: 2.4 })
          .billow({ count: 4, spread: 0.2, size: 0.42, heat: 0.7, erode: 0.2 })
          .trail({
            style: 'smoke',
            width: [
              [0, 0.5],
              [1, 1.5],
            ],
            linger: 0.9,
            palette: 'smoke',
            cover: 0.6,
            exit: 0.9,
          })
          .stream(embers, 16),
      land: {
        radius: 2.2,
        mark: 0.9,
        hit: { damage: 90, poise: 20 },
        run: (k, m) => void k.play('impact-fire', { at: m.at, normal: m.normal, scale: 1.3 }),
      },
    })
  }
}
