import { clamp } from '@gf/core'
import {
  climbers,
  crack,
  dust,
  embers,
  feathers,
  glints,
  gone,
  kick,
  motes,
  petals,
  pluses,
  rays,
  rush,
  scar,
  shards,
  shock,
  signs,
  sparks,
  streaks,
} from '@gf/vfx/library/index'
import { Vector3 } from 'three'
import type { Beam } from '../cast/beam.ts'
import type { Cast } from '../cast/cast.ts'
import type { Landing } from '../cast/payload.ts'
import { defineSpell } from '../cast/spell.ts'
import { corona, type Moth, mothAt, moths, shapesReady, veil } from '../stage/shapes.ts'

const FOREVER = Number.POSITIVE_INFINITY

// --- Lantern Moths ---

const MOTHS = 9
/** How long they stay, in seconds. */
const STAY = 45

export const lanternMoths = defineSpell({
  id: 'lantern-moths',
  name: 'Lantern Moths',
  element: 'light',
  school: 'dawn',
  tier: 1,
  about: 'A handful of small lights with somewhere to be. Flowers open where they rest.',
  tags: ['charm'],
  cost: { mana: 10, cooldown: 5 },
  style: { kind: 'instant' },
  aim: { at: 'ground', reach: 18, radius: 6 },
  timing: { gather: 0.35, recover: 0.2 },
  pose: { release: 'cast-flick' },
  moving: { speed: 1 },
  circle: { at: 'hand', size: 0.34 },
  interrupt: 'stagger',
  hints: { use: 'support', range: [0, 14] },
  prepare: shapesReady(moths),
  on: {
    release(c) {
      const { magic } = c
      const from = c.hand()
      const list: Moth[] = []
      const turn = c.rng.range(0, 6.28)
      for (let i = 0; i < MOTHS; i++) {
        const a = turn + i * 2.39996
        const r = 5.4 * Math.sqrt((i + 0.6) / MOTHS) * c.scale
        const to = new Vector3(c.point.x + Math.cos(a) * r, 0, c.point.z + Math.sin(a) * r)
        to.y = magic.surfaceAt(to.x, to.z, c.point.y + 1) + 0.42
        const m = { from: from.clone(), to, lands: c.rng.range(3.4, 6.2), seed: c.rng.float() }
        list.push(m)
        c.after(m.lands, () => {
          const ground = to.clone().setY(to.y - 0.42)
          magic.paint(to.x, to.z, 1.5, { growth: 0.3, char: -0.5, heat: -0.4 }, c.caster)
          c.land({ radius: 2.6, heal: 5 }, ground)
          c.fx({ at: ground, scale: 1, seconds: STAY - 4 })
            .flowers({ palette: 'petal', count: 13, radius: 1.15, height: 0.34, size: 0.18 })
            .ring({ style: 'line', radius: rush(1.7), width: 0.04, life: 0.9, erode: gone, glow: 0.7 })
            .burst(motes, 14, { spread: 1.2 })
            .burst(glints, 4, { at: [0, 0.4, 0] })
            .sound('bell/small', { volume: 0.35, pitch: 0.9 + m.seed * 0.5 })
        })
      }
      const fx = c.fx({ at: c.point, scale: 1, seconds: FOREVER, pace: 1 })
      fx.add(moths, { list, size: 0.62 })
      const p = new Vector3()
      // Each trails a little dust, and the first few throw real light.
      list.forEach((m, i) => {
        const glow = c.fx({ at: from, scale: 1, seconds: FOREVER, quiet: true, pace: 1 })
        glow
          .flare({
            size: [
              [0, 0],
              [0.5, 1.15],
              [1, 0],
            ],
            glow: 0.42,
            exit: 1,
          })
          .stream(motes, 7, FOREVER, { spread: 0.12, size: 0.8, speed: 0.4 })
        if (i < 3)
          glow.light({
            at: [0, 0.5, 0],
            bright: [
              [0, 0],
              [0.5, 0.55],
              [1, 0],
            ],
            reach: 7,
            flicker: 0.12,
            priority: 0,
          })
        glow.tick(() => void glow.move(mothAt(m, glow.age, p)))
        c.after(STAY, () => glow.stop(1.2))
      })
      c.after(STAY, () => fx.stop(1.4))
      c.fx({ at: from, scale: 1, seconds: 0.6 })
        .flare({
          size: [
            [0, 2.2],
            [1, 0],
          ],
          life: 0.4,
        })
        .burst(glints, 8)
        .burst(motes, 24, { spread: 0.5, speed: 1.6 })
        .sound('magic/bless', { volume: 0.6 })
    },
  },
})

// --- Daybreak Blades ---

const BLADES = 26
const FROM = 34
const SPEED = 95

export const daybreakBlades = defineSpell({
  id: 'daybreak-blades',
  name: 'Daybreak Blades',
  element: 'light',
  school: 'dawn',
  tier: 2,
  about: 'Swords drawn from the first hour of the day. They hang behind you like a crown until you lower your hand.',
  cost: { mana: 44, cooldown: 14 },
  style: { kind: 'instant' },
  aim: { at: 'ground', reach: 52, radius: 9, steer: true },
  timing: { gather: 0.95, hold: 0.22, recover: 0.5 },
  pose: { gather: 'cast-sky-hold', hold: 'cast-sky-hold', release: 'cast-point' },
  moving: { speed: 0.6 },
  hints: { use: 'area', range: [8, 50], crowd: 2 },
  on: {
    gather(c) {
      // Behind the caster, facing the way they face.
      const place = () => c.feet().setY(c.feet().y + c.height * 0.9)
      const fx = c.until(c.fx({ at: place(), dir: c.direction, scale: c.mods.size, seconds: FOREVER, pace: 1 }), 'release')
      fx.blades({ form: 'halo', count: 13, radius: 2.5, size: 1.7, flight: 0.3, spread: 0.75, at: [0, 0, 0.7], exit: 0.16 })
        .rune({ design: 'dawn', at: [0, 0, 1], up: [0, 0, 1], radius: 2.1, enter: 0.8, exit: 0.2, fill: 0.15 })
        .stream(motes, 40, FOREVER, { spread: 3 })
        .light({
          at: [0, 1, 2.2],
          bright: [
            [0, 0],
            [0.5, 1.2],
            [1, 0],
          ],
          reach: 12,
          priority: 1,
        })
        .tick(() => void fx.move(place()).aim(new Vector3(c.direction.x, 0, c.direction.z)))
      const mark = c.until(c.fx({ at: c.point, seconds: FOREVER }), 'done')
      mark
        .rune({ design: 'dawn', radius: 9, ground: true, enter: 0.8, exit: 0.6, fill: 0.14, glow: 0.7 })
        .tick(() => void mark.move(c.point))
      c.hum('magic/gather')
    },
    hold: (c) => c.hush(0.35, -22),
    release(c) {
      c.fx({ at: c.above(1), scale: c.mods.size, seconds: 0.8 })
        .beam({
          radius: [
            [0, 0.7],
            [1, 0],
          ],
          length: 60,
          life: 0.35,
          flares: false,
        })
        .flare({
          style: 'star',
          size: [
            [0, 9],
            [1, 0],
          ],
          life: 0.4,
        })
        .burst(feathers, 26, { spread: 2.4 })
        .flash(0.2, 0.14)
    },
  },
  deliver: [
    {
      kind: 'rain',
      count: BLADES,
      seconds: 1.7,
      radius: 9,
      height: FROM,
      slant: 9,
      seek: 0.42,
      bolt: {
        speed: SPEED,
        radius: 0.5,
        look(b) {
          b.wear(b.cast.fx({ at: b.position, dir: b.velocity, frame: 'flight', seconds: FOREVER, pace: 1 }))
            .blades({ form: 'volley', count: 1, radius: 0, distance: 0, flight: 1e6, size: 3.2, enter: 0.01, exit: 0.01 })
            .beam({
              at: [0, 0, 0.6],
              up: [0, 0, 1],
              length: [
                [0, 0.5],
                [0.5, 9],
                [1, 9],
              ],
              radius: 0.16,
              startWidth: 1.2,
              endWidth: 0,
              enter: 0.12,
              exit: 0.08,
              flares: false,
              flow: -60,
            })
            .flare({ size: 1.8, glow: 0.6, enter: 0.02, exit: 0.02 })
        },
        land: {
          radius: 2.4,
          falloff: 0.3,
          hit: { damage: 13, poise: 22, knockback: 2, hitStop: 0.03, shake: 0.12 },
          status: 18,
          mark: 0.3,
          impact: 11,
          run: stick,
        },
      },
    },
  ],
})

/** The sword stands where it fell for a while, then lets go of its shape. */
function stick(c: Cast, l: Landing) {
  const at = l.at.clone()
  at.y = c.magic.surfaceAt(at.x, at.z, at.y + 0.5)
  const fx = c.fx({ at, seconds: 3.1, pace: 1 })
  fx.blades({
    form: 'rain',
    count: 1,
    radius: 0,
    distance: 0,
    flight: 0.001,
    size: 3.2,
    spread: 0,
    erode: [
      [0, 0],
      [0.86, 0],
      [1, 1],
    ],
    glow: [
      [0, 1.6],
      [0.08, 1],
      [1, 1],
    ],
  })
  crack(fx, 2.6, { at: [0, 0.3, 0] })
  fx.ring({ radius: rush(2.8), life: 0.4, erode: gone, height: 0.2 })
    .ring({ style: 'line', radius: rush(4.4, 0.05), width: 0.03, life: 0.6, erode: gone })
    .decal({
      look: 'cracks',
      radius: rush(1.7, 0.4),
      life: 3,
      alpha: [
        [0, 1],
        [0.8, 1],
        [1, 0],
      ],
    })
    .burst(streaks, 10, { size: 0.9 })
    .burst(dust, 5)
    .light({
      at: [0, 1, 0],
      bright: [
        [0, 1.4],
        [0.2, 0.35],
        [1, 0],
      ],
      reach: 7,
      life: 2.4,
    })
    .sound('light/impact', { volume: 0.6 })
    .at(2.7, (f) =>
      f
        .burst(shards, 9, { at: [0, 1, 0], size: 0.8, speed: 0.4 })
        .burst(motes, 14, { at: [0, 1, 0] })
        .burst(feathers, 3, { at: [0, 1.3, 0] }),
    )
}

// --- Mendsong ---

const SONG = 5

export const mendsong = defineSpell({
  id: 'mendsong',
  name: 'Mendsong',
  element: 'light',
  school: 'dawn',
  tier: 2,
  about: 'Sing the place back to how it remembers itself. Stones go home. Ash turns green.',
  tags: ['heal'],
  cost: { mana: 40, cooldown: 24 },
  style: { kind: 'instant' },
  aim: { at: 'ground', reach: 48, radius: 14 },
  timing: { gather: 0.7, hold: 0.1, recover: 0.6 },
  pose: { gather: 'cast-chant', hold: 'cast-chant', release: 'cast-sky' },
  moving: { speed: 0.6 },
  hints: { use: 'support', range: [0, 40] },
  prepare: shapesReady(veil),
  on: {
    gather(c) {
      const fx = c.until(c.fx({ at: c.point, seconds: FOREVER, palette: 'gold' }), 'end')
      fx.rune({ design: 'dawn', radius: 13, ground: true, enter: 0.66, exit: 0.5, fill: 0.12 })
        .stream(motes, 60, FOREVER, { spread: 16 })
        .tick(() => void fx.move(c.point))
    },
    release(c) {
      const at = c.point.clone()
      const fx = c.fx({ at, seconds: SONG + 1.6, palette: 'gold', pace: 1 })
      const last = SONG + 1.4
      // Verse by verse: a circle on the ground, rings that climb, and long ribbons winding up between them.
      fx.rune({
        design: 'dawn',
        radius: 14,
        ground: true,
        life: last,
        draw: 1,
        erode: [
          [0, 0],
          [0.8, 0],
          [1, 1],
        ],
        fill: 0.28,
      })
      fx.add(veil, {
        radius: 14,
        height: 9,
        streaks: 60,
        flow: 0.3,
        life: last,
        erode: [
          [0, 1],
          [0.15, 0.1],
          [0.8, 0.1],
          [1, 1],
        ],
        glow: 0.75,
      })
      for (let i = 0; i < 6; i++)
        fx.at(i * 0.75, (f) => {
          f.ring({
            style: 'line',
            radius: [
              [0, 14.4],
              [1, 11.6, 'sineOut'],
            ],
            width: 0.012,
            at: [0, 0.4, 0],
            life: 2.6,
            alpha: [
              [0, 0],
              [0.12, 1],
              [0.7, 0.8],
              [1, 0],
            ],
          })
            .ring({ radius: rush(14), life: 1, erode: gone, glow: 0.4 })
            .sound('bell/small', { volume: 0.6, pitch: 2 ** ([0, 4, 7, 12, 7, 16][i] / 12) })
        })
      // Rings are lifted by an effect of their own, since a shape stays at one height.
      for (let i = 0; i < 4; i++)
        fx.at(0.3 + i * 0.95, () => {
          const hoop = c.fx({ at, seconds: 2.8, palette: 'gold', quiet: true, pace: 1 })
          hoop
            .ring({
              style: 'line',
              radius: [
                [0, 13.6],
                [1, 8, 'sineInOut'],
              ],
              width: 0.014,
              life: 2.8,
              alpha: [
                [0, 0],
                [0.15, 1],
                [0.75, 0.9],
                [1, 0],
              ],
            })
            .rune({
              design: 'dawn',
              radius: [
                [0, 13],
                [1, 7.6, 'sineInOut'],
              ],
              life: 2.8,
              alpha: [
                [0, 0],
                [0.2, 0.55],
                [0.7, 0.45],
                [1, 0],
              ],
              fill: 0,
              draw: 1,
            })
          const p = at.clone()
          hoop.tick(() => void hoop.move(p.setY(at.y + 0.5 + (hoop.age / 2.8) ** 0.8 * 15)))
        })
      fx.stream(climbers, 26, SONG, { spread: 15, size: 2.6, speed: 2.4, life: 1.8 })
        .stream(motes, 130, SONG, { spread: 18, size: 1.4, speed: 1.6 })
        .stream(petals, 16, SONG, { spread: 16, speed: 0.8 })
        .stream(feathers, 9, SONG, { spread: 14, at: [0, 4, 0], speed: 0.6 })
        .stream(pluses, 12, SONG, { spread: 12 })
        .light({
          at: [0, 4, 0],
          bright: [
            [0, 0],
            [0.12, 1.3],
            [0.8, 1],
            [1, 0],
          ],
          reach: 34,
          life: last,
          priority: 2,
        })
        .sound('heal/big')
        .at(0.6, (f) =>
          f.flowers({ palette: 'petal', count: 130, radius: 13, height: 0.36, size: 0.18, life: 60, stay: true, stagger: 0.04 }),
        )
      c.sky({ dark: -0.25, tint: '#ffe9c4', enter: 0.8, stay: SONG, leave: 2 })
    },
  },
  deliver: [{ kind: 'mend', radius: 14, seconds: SONG, heal: 60 }],
})

// --- Black Noon ---

const SWEEP = 3.8

/** Where the dark sun hangs: far off and high, ahead of the caster and a little to one side. */
function noon(c: Cast): Vector3 {
  const at = c.notes.noon as Vector3 | undefined
  if (at) return at
  const d = new Vector3(c.direction.x, 0, c.direction.z).normalize()
  d.applyAxisAngle(new Vector3(0, 1, 0), c.rng.range(-0.22, 0.22))
  const p = c.feet().addScaledVector(d, 330)
  p.y += 210
  c.notes.noon = p
  return p
}

export const blackNoon = defineSpell({
  id: 'black-noon',
  name: 'Black Noon',
  element: 'light',
  school: 'dawn',
  tier: 3,
  about: 'Close the eye of the sun, and open it once, narrowly, on whatever you are looking at.',
  tags: ['steered'],
  cost: { mana: 90, cooldown: 60 },
  style: { kind: 'ritual', stages: [0.9, 0.9] },
  aim: { at: 'ground', reach: 85, radius: 7, steer: true },
  timing: { gather: 0.5, hold: 0.45, recover: 1 },
  pose: { gather: 'cast-chant', hold: 'cast-sky-hold', release: 'cast-point' },
  moving: { speed: 0.25, hover: 0.6 },
  hints: { use: 'area', range: [15, 80], crowd: 3 },
  prepare: shapesReady(corona),
  on: {
    gather(c) {
      const at = noon(c)
      const fx = c.until(c.fx({ at, scale: 1, seconds: FOREVER, palette: 'light', pace: 1 }), 'done')
      fx.add(corona, { radius: 25, enter: 2.1, exit: 1.8 })
      c.sky({ dark: 2.1, tint: '#8f86c9', cover: 0.35, enter: 1.9, stay: 2.6 + SWEEP, leave: 3.4 })
      const mark = c.until(c.fx({ at: c.point, seconds: FOREVER }), 'release')
      mark
        .rune({ design: 'dawn', radius: 7, ground: true, enter: 1.6, exit: 0.2, fill: 0.15 })
        .stream(motes, 40, FOREVER, { spread: 8 })
        .tick(() => void mark.move(c.point))
      c.hum('magic/gather')
    },
    hold: (c) => c.still(0.7, 0.6),
    release(c) {
      c.notes.aim = c.point.clone()
    },
  },
  deliver: [
    {
      kind: 'beam',
      length: 600,
      width: 2.6,
      seconds: SWEEP,
      every: 0.15,
      through: false,
      from: noon,
      // Slow to turn at that distance: about twenty meters a second along the ground.
      turn: 3,
      toward: (c) => c.magic.aimOf(c),
      hit: {
        hit: { damage: 21, poise: 26, knockback: 3, launch: 1, hitStop: 0, shake: 0.05, blockable: false, parryable: false },
        status: 14,
      },
      land: {
        radius: 5.5,
        falloff: 0.5,
        hit: { damage: 13, poise: 20, knockback: 5, launch: 3, hitStop: 0, shake: 0.1, blockable: false, parryable: false },
        ground: { heat: 0.5, char: 0.7, push: 'out' },
        impact: 26,
        run: carve,
      },
      look: openEye,
    },
  ],
})

function openEye(b: Beam) {
  const c = b.cast
  const from = noon(c)
  const fx = b.wear(c.fx({ at: from, target: b.end, seconds: FOREVER, pace: 1, scale: c.scale }))
  // A white blade of light with a dark edge, as wide as a house and as long as the sky.
  fx.beam({
    along: 'target',
    length: 1,
    radius: [
      [0, 0.1],
      [0.2, 4.6, 'backOut'],
      [0.5, 2.9],
      [1, 0],
    ],
    startWidth: 0.25,
    endWidth: 1,
    flow: 260,
    twist: 2.4,
    enter: 0.45,
    exit: 0.3,
    flares: false,
  })
    .flare({
      size: [
        [0, 0],
        [0.3, 120],
        [0.5, 70],
        [1, 0],
      ],
      enter: 0.4,
      exit: 0.4,
      glow: 0.7,
    })
    .flare({
      style: 'star',
      size: [
        [0, 0],
        [0.3, 240],
        [0.5, 150],
        [1, 0],
      ],
      enter: 0.4,
      exit: 0.4,
    })
  const foot = b.wear(c.fx({ at: b.end, seconds: FOREVER, pace: 1 }))
  const put = () => void foot.move(b.end)
  foot
    .flare({
      at: [0, 1.4, 0],
      size: [
        [0, 0],
        [0.3, 26],
        [0.5, 17],
        [1, 0],
      ],
      enter: 0.3,
    })
    .flare({ at: [0, 1.4, 0], style: 'burst', size: 12, spin: 3, enter: 0.2 })
    .light({
      at: [0, 4, 0],
      bright: [
        [0, 0],
        [0.5, 2.6],
        [1, 0],
      ],
      reach: 48,
      flicker: 0.25,
      priority: 2,
    })
    .stream(sparks, 160, FOREVER, { size: 2.4, speed: 1.6 })
    .stream(streaks, 90, FOREVER, { size: 2.2, speed: 1.2 })
    .stream(embers, 130, FOREVER, { spread: 6, size: 2.4, speed: 2.2 })
    .stream(dust, 50, FOREVER, { spread: 8, size: 3.4, speed: 2.4 })
    .distort({ look: 'haze', at: [0, 4, 0], size: 16, tall: 1.4 })
    .every(0.12, () =>
      foot.ring({
        radius: rush(10),
        width: [
          [0, 0.35],
          [1, 0.06],
        ],
        life: 0.45,
        erode: gone,
        glow: 0.7,
      }),
    )
    .every(0.25, () => foot.shake(0.4, 0.5))
    .tick(put)
  foot.sound('light/impact-big')
  c.hum('magic/beam', 'done', { pitch: 0.6 })
  const open = c.fx({ at: b.end, seconds: 1.4 })
  crack(open, 20, { at: [0, 1, 0] })
  shock(open, 26, 0.8, { height: 1.4 })
  kick(open, 16, { life: 2.2 })
  rays(open, 40, { size: 2.4, speed: 1.8 })
  open.flash(0.6, 0.35).impactFrame(0.14).shake(1.2, 1.2).radialBlur(0.7, 0.5)
}

/** It writes on the ground as it goes, and the writing stays. */
function carve(c: Cast, l: Landing) {
  const { magic } = c
  const last = c.notes.carved as Vector3 | undefined
  const far = last ? last.distanceTo(l.at) : 9
  if (far < 1.7) return
  c.notes.carved = l.at.clone()
  magic.crater(l.at, 3 * c.scale, 0.75 * clamp(c.power, 0.5, 1.4))
  const fx = c.fx({ at: l.at, scale: c.scale, seconds: 24, quiet: true })
  scar(fx, 'cracks', 4.6, 24, {
    heat: [
      [0, 1],
      [0.4, 0.7],
      [0.8, 0],
      [1, 0],
    ],
  })
  fx.burst(embers, 24, { spread: 5, size: 2, speed: 1.6 }).burst(signs, 2, { size: 2 })
}
