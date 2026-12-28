import { hypot } from '@gf/core'
import { chips, dust, gone, kick, leaves, motes, petals, rush, scar, shock, stones } from '@gf/vfx/library/index'
import { Vector3 } from 'three'
import type { Cast } from '../cast/cast.ts'
import { defineSpell } from '../cast/spell.ts'
import { warmRoots } from '../stage/roots.ts'
import { underfoot } from '../stage/shapes.ts'
import { type GreatTree, TREES, treeGeometry } from '../stage/tree.ts'

const FOREVER = Number.POSITIVE_INFINITY

// --- Briar Snare ---

const HOLD = 2.8

export const briarSnare = defineSpell({
  id: 'briar-snare',
  name: 'Briar Snare',
  element: 'nature',
  school: 'verdant',
  tier: 1,
  about: 'The ground closes its hand. It lets go later, and leaves flowers to apologize.',
  tags: ['root'],
  cost: { mana: 16, cooldown: 7 },
  style: { kind: 'instant' },
  aim: { at: 'target', reach: 32, radius: 3.4 },
  timing: { gather: 0.28, hold: 0.05, recover: 0.3 },
  pose: { release: 'cast-slam' },
  moving: { speed: 0.8 },
  hints: { use: 'control', range: [3, 30] },
  on: {
    gather(c) {
      // The grass stirs before anything breaks through.
      const fx = c.until(
        c.fx({ at: c.mark().setY(c.magic.surfaceAt(c.mark().x, c.mark().z, c.mark().y)), scale: 1, seconds: FOREVER }),
        'release',
      )
      fx.rune({ design: 'bloom', radius: 2.3, at: underfoot(2.3), ground: true, enter: 0.3, exit: 0.2, fill: 0.2 }).stream(
        leaves,
        26,
        FOREVER,
        {
          spread: 2.4,
          speed: 0.5,
        },
      )
    },
  },
  deliver: [
    {
      kind: 'bind',
      seconds: HOLD,
      radius: 3.4,
      payload: { hit: { damage: 12, poise: 30, knockback: 0, hitStop: 0.03, shake: 0.12 }, status: 40, mark: 0.75, markRadius: 2.6 },
      look(c, e) {
        const b = c.magic.bodyOf(e)
        if (!b) return
        const at = new Vector3(b.x, c.magic.surfaceAt(b.x, b.z, b.y + 0.5), b.z)
        const seconds = HOLD * c.mods.seconds
        const wide = b.radius + 0.42
        const fx = c.fx({ at, scale: 1, seconds: seconds + 1.2, pace: 1 })
        const grow = [
          [0, 0],
          [0.07, 1.04, 'backOut'],
          [0.12, 1],
          [seconds / (seconds + 1.2), 1],
          [1, 0, 'quadIn'],
        ] as const
        // Three thick roots do the holding, thinner briars weave between, and leaves follow.
        fx.tendrils({
          palette: 'wood',
          surface: 'wood',
          form: 'cage',
          count: 5,
          radius: wide,
          length: b.height * 1.35,
          thick: 0.34,
          curl: 0.9,
          grow,
          stagger: 0.05,
          sway: 0.015,
        })
          .tendrils({
            palette: 'leaf',
            surface: 'vine',
            form: 'cage',
            count: 9,
            radius: wide * 0.92,
            length: b.height * 1.15,
            thick: 0.12,
            curl: 1,
            grow,
            delay: 0.05,
            stagger: 0.1,
            sway: 0.03,
          })
          .tendrils({
            palette: 'wood',
            surface: 'wood',
            form: 'creep',
            count: 9,
            radius: 0.3,
            length: 2.1,
            thick: 0.2,
            curl: 0.7,
            grow,
            stagger: 0.12,
          })
          .decal({
            look: 'cracks',
            radius: rush(2.1, 0.4),
            heat: 0,
            alpha: [
              [0, 1],
              [0.8, 1],
              [1, 0],
            ],
          })
          .burst(dust, 12, { spread: 2.6, size: 1.2, speed: 1.3 })
          .burst(chips, 18, { speed: 0.9, size: 0.8 })
          .burst(leaves, 26, { spread: 1.8, speed: 1.2 })
          .ring({ palette: 'nature', radius: rush(3), life: 0.4, erode: gone, glow: 0.7 })
          // Light from below, so that the roots stand dark against it.
          .rune({
            palette: 'nature',
            design: 'bloom',
            radius: 2.5,
            at: underfoot(2.5),
            ground: true,
            draw: 1,
            life: 1.8,
            fill: [
              [0, 0.6],
              [0.5, 0.35],
              [1, 0],
            ],
            erode: [
              [0, 0],
              [0.6, 0],
              [1, 1],
            ],
          })
          // Above the cage. Inside it, roots at arm's length would burn out white.
          .light({
            palette: 'nature',
            at: [0, b.height + 1.4, 0],
            bright: [
              [0, 0.9],
              [0.15, 0.3],
              [1, 0],
            ],
            reach: 7,
          })
          .sound('nature/release')
          .shake(0.18)
          .at(0.5, (f) => f.flowers({ palette: 'petal', count: 30, radius: 2.6, height: 0.34, size: 0.17, life: seconds + 7, stay: true }))
          .at(seconds, (f) =>
            f
              .burst(petals, 34, { at: [0, b.height * 0.6, 0], spread: 1.6 })
              .burst(leaves, 22, { at: [0, b.height * 0.5, 0], spread: 1.6 })
              .sound('nature/impact', { volume: 0.5 }),
          )
      },
    },
  ],
})

// --- Root Bridge ---

const near = (c: Cast) => {
  const at = c.feet()
  const d = new Vector3().subVectors(c.point, at).setY(0)
  const far = d.length()
  if (far > 1e-3) d.divideScalar(far)
  else c.look(d).setY(0).normalize()
  // It starts a step ahead, so nobody is lifted by it by surprise.
  at.addScaledVector(d, Math.min(2.2, far * 0.3))
  at.y = c.magic.surfaceAt(at.x, at.z, at.y + 0.5)
  return at
}

export const rootBridge = defineSpell({
  id: 'root-bridge',
  name: 'Root Bridge',
  element: 'nature',
  school: 'verdant',
  tier: 2,
  about: 'Ask the old roots for a road. A grove comes up where it lands.',
  tags: ['path'],
  cost: { mana: 32, cooldown: 9 },
  style: { kind: 'instant' },
  aim: { at: 'ground', reach: 52, radius: 4 },
  timing: { gather: 0.6, hold: 0.1, recover: 0.5 },
  pose: { hold: 'cast-gather', release: 'cast-slam' },
  moving: { speed: 0.5 },
  hints: { use: 'flavor', range: [6, 50] },
  prepare: warmRoots,
  on: {
    gather(c) {
      const far = c.until(c.fx({ at: c.point, scale: c.mods.size, seconds: FOREVER }), 'end')
      far
        .rune({ design: 'bloom', radius: 3.6, ground: true, enter: 0.55, exit: 0.6, fill: 0.2 })
        .stream(motes, 24, FOREVER, { spread: 5 })
        .stream(leaves, 14, FOREVER, { spread: 5, speed: 0.6 })
        .tick(() => void far.move(c.point))
      c.hum('nature/loop', 'end')
    },
    release(c) {
      const { magic } = c
      const from = near(c)
      const to = c.point.clone()
      const bridge = magic.bridge(c, from, to)
      const k = c.mods.size
      // The ground heaves and lets go of the first root.
      c.fx({ at: from, scale: k, seconds: 2.6 })
        .tendrils({
          palette: 'wood',
          surface: 'wood',
          form: 'creep',
          count: 11,
          radius: 0.5,
          length: 3.2,
          thick: 0.42,
          curl: 0.8,
          grow: [
            [0, 0],
            [0.12, 1, 'cubicOut'],
            [1, 1],
          ],
          stagger: 0.15,
          life: 40,
          stay: true,
        })
        .burst(dust, 26, { spread: 5, size: 1.7, speed: 1.6 })
        .burst(leaves, 46, { spread: 4, speed: 1.4 })
        .sound('nature/impact-big')
        .shake(0.4, 0.9)
      // Leaves and dirt fly off the growing tip.
      const tip = c.fx({ at: from, scale: k, seconds: bridge.takes + 0.4, pace: 1 })
      const p = new Vector3()
      tip
        .stream(dust, 30, bridge.takes, { spread: 2.4, size: 1.2 })
        .stream(chips, 34, bridge.takes, { size: 0.7 })
        .stream(leaves, 60, bridge.takes, { spread: 2 })
        .stream(motes, 60, bridge.takes, { spread: 2.2, size: 1.4 })
        .light({
          palette: 'nature',
          at: [0, 2.4, 0],
          bright: [
            [0, 0.6],
            [0.8, 1],
            [1, 0],
          ],
          reach: 12,
        })
        .tick(() => void tip.move(bridge.path.getPointAt(Math.min(1, tip.age / bridge.takes), p)))
      // Moss and flowers fill in behind it, and a grove rises at the far end.
      for (let d = 2; d < bridge.length; d += 2.5) {
        const at = bridge.path.getPointAt(d / bridge.length, new Vector3())
        const ground = magic.surfaceAt(at.x, at.z, at.y - 1.5)
        if (at.y - ground < 1.6) c.after(d / 17, () => magic.paint(at.x, at.z, 1.8 * k, { growth: 0.35 }, c.caster))
      }
      for (const [at, wait, r] of [
        [from, 0.05, 3.6],
        [to, bridge.takes, 6.5],
      ] as [Vector3, number, number][])
        c.after(wait, () => {
          magic.paint(at.x, at.z, r * k, { growth: 0.85, char: -0.6 }, c.caster)
          magic.grow(at, r * k, 1, c.caster)
          c.fx({ at, scale: k, seconds: 3 })
            .flowers({ palette: 'petal', count: 60, radius: r * 0.85, height: 0.38, size: 0.19, life: 60, stay: true })
            .tendrils({
              palette: 'wood',
              surface: 'wood',
              form: 'creep',
              count: 8,
              radius: 0.6,
              length: 3,
              thick: 0.36,
              curl: 0.8,
              grow: [
                [0, 0],
                [0.02, 1, 'cubicOut'],
                [1, 1],
              ],
              life: 60,
              stay: true,
            })
            .burst(petals, 60, { spread: 7 })
            .burst(leaves, 50, { spread: 6, speed: 1.3 })
            .burst(motes, 60, { spread: 7, size: 1.5 })
            .ring({ palette: 'nature', radius: rush(r * 1.3), life: 0.8, erode: gone, glow: 0.6 })
            .sound('nature/impact')
        })
    },
  },
})

// --- Thousand-Year Acorn ---

const REACH = 12
/** Seconds from the first root to the last leaf. */
const GROW = 1.7

export const thousandYearAcorn = defineSpell({
  id: 'thousand-year-acorn',
  name: 'Thousand-Year Acorn',
  element: 'nature',
  school: 'verdant',
  tier: 3,
  about: 'Plant it, and step back. All thousand years arrive at once.',
  tags: ['path', 'cover'],
  cost: { mana: 90, cooldown: 60 },
  style: { kind: 'ritual', stages: [0.5, 0.45, 0.4] },
  aim: { at: 'ground', reach: 60, radius: REACH },
  timing: { gather: 0.6, hold: 0.36, recover: 0.8 },
  pose: { gather: 'cast-chant', hold: 'cast-gather', release: 'cast-sky' },
  moving: { speed: 0.35 },
  hints: { use: 'area', range: [14, 55], crowd: 3 },
  circle: { at: 'feet', size: 2.6 },
  prepare: (magic) => {
    warmRoots(magic)
    for (const seed of TREES) {
      treeGeometry(seed)
      treeGeometry(seed, true)
    }
  },
  on: {
    gather(c) {
      const { magic } = c
      // It's thrown first. Whatever happens next happens where it lands.
      c.pin()
      const from = c.hand()
      const to = c.point.clone()
      const high = 3.5 + from.distanceTo(to) * 0.16
      const seed = c.fx({ at: from, seconds: 0.62, scale: 1, palette: 'gold' })
      seed.flare({ size: 0.7, glow: 1.2 }).light({ bright: 0.8, reach: 6 }).stream(motes, 60, 0.6, { spread: 0.2, size: 0.8 })
      seed.tick(() => {
        const t = Math.min(1, seed.age / 0.58)
        seed.move(new Vector3().lerpVectors(from, to, t).setY(from.y + (to.y - from.y) * t + 4 * high * t * (1 - t)))
      })
      c.after(0.58, () => {
        magic.paint(to.x, to.z, 1.4, { growth: 0.6 }, c.caster)
        c.fx({ at: to, seconds: 1.4 })
          .burst(dust, 12, { spread: 1, size: 0.8 })
          .ring({ radius: rush(3), life: 0.6, erode: gone })
          .sound('nature/impact', { volume: 0.4, pitch: 1.5 })
        const circle = c.until(c.fx({ at: to, seconds: FOREVER, scale: c.scale }), 'end')
        circle
          .rune({ design: 'bloom', radius: REACH, ground: true, enter: 1.3, exit: 0.5, fill: 0.16 })
          .stream(motes, 40, FOREVER, { spread: 20, size: 1.3 })
      })
      c.sky({ dark: 0.85, tint: '#8fc49a', cover: 0.6, enter: 1.2, stay: 2.4, leave: 5 })
      c.hum('nature/loop', 'release')
    },
    stage(c, stage) {
      // A heartbeat in the soil, stronger each time.
      const at = c.point
      const k = 0.4 + stage * 0.2
      const fx = c.fx({ at, seconds: 1.6 })
      fx.ring({ radius: rush(REACH * k * 1.5), life: 0.75, erode: gone, height: 0.4, glow: 0.8 })
        .ring({ style: 'line', radius: rush(REACH * k * 2.1), life: 0.9, width: 0.02, erode: gone })
        .decal({
          look: 'cracks',
          radius: [
            [0, 1],
            [0.2, REACH * k, 'expoOut'],
            [1, REACH * k],
          ],
          life: 1.4,
          heat: [
            [0, 1],
            [0.3, 0.35],
            [1, 0],
          ],
        })
        .burst(dust, 10 * stage, { spread: REACH * k, size: 1.1 })
        .burst(chips, 8 * stage, { spread: REACH * k * 0.7 })
        .sound('heart/beat', { volume: 0.7 + stage * 0.1, pitch: 0.62 })
        .shake(0.1 * stage, 0.35)
      c.magic.paint(at.x, at.z, REACH * k, { growth: 0.12 }, c.caster)
    },
    hold(c) {
      // Silence, and one small sapling in the only light there is.
      c.still(0.42, 1)
      c.hush(0.5)
      c.notes.sprout = c.magic.tree(c.caster, c.point, { seed: TREES[1], scale: 0.045, takes: 0.34 })
      c.until(c.fx({ at: c.point, seconds: FOREVER }), 'release')
        .light({
          at: [0, 1.6, 0],
          bright: [
            [0, 0],
            [0.5, 1.6],
            [1, 0],
          ],
          enter: 0.2,
          reach: 5,
        })
        .beam({
          at: [0, 15, 0],
          up: [0, -1, 0],
          length: 15,
          radius: 0.5,
          startWidth: 0.7,
          endWidth: 1.4,
          enter: 0.12,
          exit: 0.1,
          glow: 0.35,
          flares: false,
        })
        .sound('bell/small', { volume: 0.4, pitch: 1.4 })
    },
    release: erupt,
    end: (c) => (c.notes.sprout as GreatTree | undefined)?.remove(),
  },
})

const seedOf = (c: Cast) => TREES[c.id % TREES.length]

function erupt(c: Cast) {
  const { magic } = c
  const at = c.point.clone()
  const k = c.scale
  const tree = magic.tree(c.caster, at, { seed: seedOf(c), scale: k, takes: GROW })
  c.land(
    {
      radius: REACH * 0.8,
      falloff: 0.45,
      hit: { damage: 165, knockback: 15, launch: 15, poise: 160, hitStop: 0.14, shake: 1.2, blockable: false },
      status: 60,
      impact: 46,
    },
    at,
    { direction: new Vector3(0, 1, 0) },
  )
  // Roots keep hold of whoever it only pushed aside.
  c.after(0.45, () => {
    for (const b of magic.bodies)
      if (magic.hostile(c.caster, b.entity) && hypot(b.x - at.x, b.z - at.z) < REACH * 1.7 * k) magic.bind(b.entity, 1.8, c.caster)
  })

  // The shape first: a green-white spear out of the ground, one frame before the wood.
  const spear = c.fx({ at, seconds: 0.7 })
  spear
    .beam({
      up: [0, 1, 0],
      length: 60,
      radius: [
        [0, 3.4],
        [0.3, 1.5],
        [1, 0],
      ],
      life: 0.36,
      startWidth: 1.5,
      endWidth: 0.3,
      flow: 90,
      flares: false,
    })
    .flash(0.35, 0.14)
    .impactFrame(0.1)
    .radialBlur(0.7)
    .chroma(0.5, 0.4)
  const ground = c.fx({ at, seconds: 5 })
  shock(ground, 34, 0.9, { height: 1.2 })
  kick(ground, 19, { life: 3.4, thick: 1.2, palette: 'dust' })
  scar(ground, 'cracks', REACH * 1.2, 24, {
    heat: [
      [0, 0.6],
      [0.1, 0],
    ],
  })
  ground
    .tendrils({
      palette: 'wood',
      surface: 'wood',
      form: 'burst',
      count: 15,
      radius: 2.4,
      length: 12,
      thick: 0.85,
      curl: 0.55,
      grow: [
        [0, 0],
        [0.1, 1, 'expoOut'],
        [1, 1],
      ],
      stagger: 0.08,
      life: 60,
      stay: true,
    })
    .burst(stones, 90, { size: 3, speed: 2.2, spread: 5 })
    .burst(chips, 70, { size: 1.6, speed: 2, spread: 4 })
    .burst(dust, 60, { spread: 12, size: 2.6, speed: 2 })
    .distort({
      look: 'shock',
      at: [0, 1, 0],
      size: [
        [0, 2],
        [1, 44, 'expoOut'],
      ],
      life: 0.6,
    })
    .light({
      palette: 'nature',
      at: [0, 3, 0],
      bright: [
        [0, 3],
        [0.2, 1.4],
        [1, 0],
      ],
      reach: 40,
      life: 1.4,
      priority: 2,
    })
    .sound('earth/impact-big')
    .sound('nature/impact-big')
    .shake(1.1, 1.6)

  // Then the crown opens, all at once, and the wind of it reaches the ground.
  const heart = tree.heart
  c.after(GROW * 0.5, () => {
    c.fx({ at: heart, seconds: 4, scale: k })
      .burst(leaves, 190, { spread: 26, speed: 2.4, size: 2 })
      .burst(petals, 120, { spread: 24, speed: 2, size: 1.8 })
      .burst(motes, 120, { spread: 24, size: 2.4 })
      .ring({ palette: 'nature', radius: rush(26, 0.3), life: 0.9, erode: gone, glow: 0.7 })
      .light({
        palette: 'gold',
        bright: [
          [0, 0],
          [0.2, 1.6],
          [1, 0],
        ],
        reach: 44,
        life: 2.6,
        priority: 2,
      })
      .sound('nature/release', { pitch: 0.7 })
      .sound('gust/pass', { volume: 0.9 })
      .shake(0.35, 1)
    magic.gust(at, 34 * k, new Vector3(0, 0, 0), 1.2, c.caster)
    // What was dark a moment ago is the light under leaves.
    c.sky({ dark: 0.12, tint: '#fff0b8', enter: 0.7, stay: 6, leave: 6 })
  })
  const shade = c.fx({ at: heart, seconds: 22, scale: k, quiet: true })
  shade.at(GROW * 0.7, (f) =>
    f
      .stream(petals, 12, 18, { spread: 26, size: 1.5 })
      .stream(leaves, 8, 18, { spread: 26, size: 1.4 })
      .stream(motes, 22, 18, { at: [0, -16, 0], spread: 30, size: 1.8 }),
  )

  // Green runs outward from it, and a grove follows.
  for (let i = 1; i <= 6; i++)
    c.after(0.12 + i * 0.2, () => magic.paint(at.x, at.z, i * 4.2 * k, { growth: 0.34, char: -0.5, heat: -0.6 }, c.caster))
  c.after(1.2, () => magic.grow(at, 28 * k, 1, c.caster))
  for (let i = 0; i < 7; i++) {
    const a = i * 2.39996 + c.rng.float() * 0.7
    const r = c.rng.range(14, 27) * k
    const p = new Vector3(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r)
    p.y = magic.surfaceAt(p.x, p.z, at.y + 12)
    c.after(0.75 + r / (24 * k) + c.rng.float() * 0.25, () => {
      magic.tree(c.caster, p, { seed: TREES[i % TREES.length], scale: c.rng.range(0.17, 0.3) * k, takes: 0.9 })
      c.fx({ at: p, seconds: 2.4 })
        .burst(dust, 12, { spread: 2.4, size: 1.4 })
        .burst(leaves, 26, { spread: 5, speed: 1.4, at: [0, 5, 0] })
        .ring({ radius: rush(5), life: 0.6, erode: gone, glow: 0.5 })
        .flowers({ palette: 'petal', count: 26, radius: 3.4, height: 0.34, size: 0.2, life: 60, stay: true })
        .sound('nature/impact', { volume: 0.5, pitch: 0.9 + c.rng.float() * 0.3 })
    })
  }
  // Shelter: whoever stands under it is looked after for a while.
  for (let i = 1; i <= 8; i++) c.after(GROW + i * 1.2, () => !tree.done && magic.healAround(c.caster, at, 17 * k, 9 * c.power))
}
