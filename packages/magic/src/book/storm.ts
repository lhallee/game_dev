import { clamp, type Entity, hypot } from '@gf/core'
import { defineParticles, type Effect } from '@gf/vfx'
import { crack, crackle, gone, mist, rays, rush } from '@gf/vfx/library/index'
import { Vector3 } from 'three'
import type { Cast } from '../cast/cast.ts'
import type { Field } from '../cast/field.ts'
import { defineSpell } from '../cast/spell.ts'

const FOREVER = Number.POSITIVE_INFINITY

// --- Storm Needle ---

export const stormNeedle = defineSpell({
  id: 'storm-needle',
  name: 'Storm Needle',
  element: 'lightning',
  school: 'storm',
  tier: 1,
  about: 'A thread of lightning, quicker than a word. It undoes whatever spell it touches.',
  tags: ['interrupt'],
  cost: { mana: 8, cooldown: 0.9, charges: 3 },
  style: { kind: 'instant' },
  aim: { at: 'direction', reach: 70 },
  timing: { gather: 0.08, recover: 0.22 },
  pose: { gather: 'cast-hold', release: 'cast-flick' },
  moving: { speed: 1 },
  circle: { at: 'hand', size: 0.4 },
  hints: { use: 'attack', range: [4, 55] },
  deliver: [
    {
      kind: 'bolt',
      speed: 150,
      radius: 0.22,
      life: 0.5,
      look(b) {
        const c = b.cast
        const from = b.position.clone()
        // The line stays where it was drawn; only its tip travels.
        const fx = c.fx({ at: from, dir: b.velocity, frame: 'flight', target: b.position, seconds: FOREVER })
        fx.beam({
          along: 'target',
          length: 1,
          radius: [
            [0, 0.16],
            [0.5, 0.11],
            [0.7, 0.05],
            [1, 0],
          ],
          startWidth: 0.2,
          endWidth: 0.7,
          flow: 60,
          enter: 0.02,
          exit: 0.34,
          flares: false,
          erode: [
            [0, 0],
            [0.55, 0],
            [1, 1],
          ],
        })
          .bolt({ width: 0.2, branches: 7, jag: 0.035, strikes: 3, hold: 0.05, enter: 0.01, exit: 0.2, glow: 0.8 })
          .flare({
            style: 'burst',
            size: [
              [0, 1.7],
              [0.5, 1.2],
              [1, 0],
            ],
            enter: 0.02,
            exit: 0.1,
          })
          .flare({ at: 'target', style: 'star', size: 3.2, stretch: 1.6, enter: 0.01, exit: 0.12 })
          .light({
            bright: [
              [0, 1.2],
              [1, 0],
            ],
            reach: 7,
            enter: 0.02,
            exit: 0.2,
          })
          .tick(() => void fx.aimAt(b.seen))
        // Rings where it broke through the air.
        for (let i = 0; i < 3; i++)
          fx.at(0.012 * (i + 1), (f) =>
            f.ring({
              at: [0, 0, -2.2 - i * 3.4],
              up: [0, 0, -1],
              stay: true,
              radius: rush(0.85 - i * 0.17, 0.2),
              width: [
                [0, 0.3],
                [1, 0.05],
              ],
              life: 0.24,
              erode: gone,
              glow: 0.8,
            }),
          )
        b.onEnd(() => {
          fx.aimAt(b.position)
          fx.stop(0.34)
        })
      },
      land: {
        hit: { damage: 20, knockback: 3, poise: 26, hitStop: 0.05, shake: 0.12, tags: ['interrupt'] },
        status: 34,
        mark: 0.4,
        markRadius: 1,
        impact: 6,
        run: (c, l) => void c.play('impact-lightning', { at: l.at, normal: l.normal, scale: 0.9 * c.scale }),
      },
    },
  ],
})

// --- Borrowed Thunder ---

export const borrowedThunder = defineSpell({
  id: 'borrowed-thunder',
  name: 'Borrowed Thunder',
  element: 'lightning',
  school: 'storm',
  tier: 1,
  about: 'Lend your weapon to the storm for five blows. Each one looks for someone else to visit.',
  tags: ['melee-combo'],
  cost: { mana: 18, cooldown: 8 },
  style: { kind: 'instant' },
  aim: { at: 'self' },
  timing: { gather: 0.18, recover: 0.12 },
  pose: { hold: 'cast-gather', release: 'cast-circle' },
  moving: { speed: 1 },
  circle: false,
  hints: { use: 'support', range: [0, 6] },
  deliver: [
    {
      kind: 'imbue',
      hits: 5,
      seconds: 14,
      payload: {
        hit: { damage: 12, poise: 14, knockback: 1, hitStop: 0.03, shake: 0.1, tags: ['imbue'] },
        status: 30,
        mark: 0.5,
        run: (c, l) => void c.play('impact-lightning', { at: l.at, scale: 0.8 }),
        then: [
          {
            kind: 'chain',
            jumps: 3,
            reach: 7,
            delay: 0.05,
            keep: 0.75,
            payload: { hit: { damage: 14, poise: 10, knockback: 1, hitStop: 0, shake: 0.05, tags: ['imbue'] }, status: 24, mark: 0.3 },
            look: arc,
          },
        ],
      },
    },
  ],
  on: {
    gather(c) {
      // A thread goes up from the blade first and asks. What comes down is the answer.
      const ask = c.until(c.fx({ at: c.feet(), seconds: FOREVER }), 'release')
      ask
        .bolt({ at: [0.3, 2.1, -0.2], to: [0.5, 8, -0.4], width: 0.12, branches: 4, jag: 0.1, hold: 0.045, enter: 0.03, exit: 0.05 })
        .flare({
          at: [0.3, 2.1, -0.2],
          style: 'star',
          size: [
            [0, 0.3],
            [0.5, 1.6],
            [1, 0],
          ],
          enter: 0.16,
          exit: 0.05,
        })
        .ring({
          radius: [
            [0, 2],
            [0.5, 0.5],
          ],
          style: 'line',
          enter: 0.17,
          exit: 0.05,
        })
        .light({ at: [0.3, 2.4, -0.2], bright: 0.5, reach: 5, flicker: 0.7, enter: 0.05, exit: 0.05 })
    },
    release(c) {
      const at = c.hand()
      const down = c.fx({ at: c.feet(), seconds: 0.7 })
      // A small answer from the sky, into the raised blade.
      down
        .bolt({
          at: [0.4, 22, -0.3],
          to: [0.3, 2.1, -0.2],
          width: [
            [0, 0.7],
            [1, 0.1],
          ],
          branches: 7,
          life: 0.24,
          strikes: 3,
          hold: 0.05,
        })
        .ring({ radius: rush(2.6), life: 0.35, erode: gone })
      down.flash(0.12, 0.1).sound('thunder/near', { volume: 0.35, pitch: 1.5 })
      crack(c.fx({ at, seconds: 0.4 }), 1.3).burst(crackle, 24)
      const glow = c.fx({ at, seconds: 14 * c.mods.seconds })
      const { magic } = c
      glow
        .flare({ size: 1.1, glow: 0.7 })
        .light({ at: [0, 0.9, 0], bright: 0.4, reach: 6, flicker: 0.6 })
        .stream(crackle, 16, FOREVER, { size: 0.8, speed: 0.5 })
        .every(
          0.16,
          () =>
            void glow.bolt({
              at: [0, -0.5, 0],
              to: [glow.rng.range(-0.5, 0.5), glow.rng.range(0.1, 0.8), glow.rng.range(-0.5, 0.5)],
              width: 0.07,
              branches: 2,
              jag: 0.3,
              life: 0.12,
            }),
        )
        .tick(() => {
          if (!magic.imbued.has(c.caster)) glow.stop(0.2)
          else glow.move(c.hand())
        })
    },
  },
})

/** A hard bright arc from one place to another. */
export function arc(c: Cast, from: Vector3, to: Vector3, jump = 0) {
  c.play('chain-lightning', { at: from, target: to, scale: 1, strength: 1 - jump * 0.08 })
}

// --- Thunderhead ---

/** Rain seen as thin bright lines. */
const rain = defineParticles({
  id: 'magic-rain',
  kind: 'streamer',
  life: [0.5, 0.7],
  size: [0.012, 0.028],
  shape: { kind: 'box', half: [1, 0.2, 1] },
  aim: 'up',
  cone: 3,
  speed: [30, 38],
  trail: 0.03,
  glow: 0.28,
  lit: 0.5,
  heatOver: 0.4,
  alphaOver: 0.55,
  palette: 'steel',
  ground: 'die',
})
const REACH = 19
const STORM = 7.5
/** Seconds before lightning looks at the same enemy again. */
const REST = 1.5

export const thunderhead = defineSpell({
  id: 'thunderhead',
  name: 'Thunderhead',
  element: 'lightning',
  school: 'storm',
  tier: 2,
  about: 'Invite the weather. It rains first, so that everything conducts.',
  cost: { mana: 46, cooldown: 18 },
  style: { kind: 'instant' },
  aim: { at: 'ground', reach: 55, radius: REACH, steer: true },
  timing: { gather: 0.9, hold: 0.2, recover: 0.6 },
  pose: { hold: 'cast-gather', release: 'cast-sky' },
  moving: { speed: 0.5 },
  hints: { use: 'area', range: [6, 50], crowd: 3 },
  on: {
    gather(c) {
      const fx = c.until(c.fx({ at: c.hand(), seconds: FOREVER }), 'release')
      fx.flare({
        size: [
          [0, 0],
          [0.5, 1.7],
          [1, 5],
        ],
        enter: 0.8,
      })
        .stream(crackle, 40)
        .tick(() => void fx.move(c.hand()))
      c.hum('lightning/loop')
    },
    release(c) {
      // It answers: one bolt up, and then the clouds close.
      const hand = c.hand()
      c.fx({ at: hand, seconds: 0.8 })
        .bolt({
          to: [c.rng.range(-4, 4), 46, c.rng.range(-4, 4)],
          width: [
            [0, 1.1],
            [1, 0.1],
          ],
          branches: 12,
          life: 0.4,
          strikes: 4,
        })
        .light({
          bright: [
            [0, 2.4],
            [0.2, 0.6],
            [0.4, 1.6],
            [1, 0],
          ],
          reach: 22,
          life: 0.5,
          priority: 2,
        })
        .flash(0.3, 0.16)
        .sound('thunder/near', { volume: 0.7 })
      c.sky({
        dark: 1.35,
        tint: '#8fa2d8',
        cover: 0.96,
        density: 1.9,
        fog: 0.006,
        fogColor: '#3a4560',
        wind: 11,
        enter: 1.3,
        stay: STORM,
        leave: 6,
      })
    },
  },
  deliver: [{ kind: 'field', radius: REACH, height: 30, seconds: STORM, follow: 5, look: gatherStorm, onStep: storm }],
})

function gatherStorm(f: Field) {
  const c = f.cast
  const fx = f.wear(c.fx({ at: f.position, seconds: FOREVER }))
  // The eye of it, turning overhead.
  fx.rune({ design: 'storm', radius: REACH * 0.62, at: [0, 24, 0], up: [0, -1, 0], enter: 1, exit: 0.8, spin: 1.4, fill: 0.15, glow: 0.8 })
    .stream(rain, 420, FOREVER, { at: [0, 21, 0], up: [0, -1, 0], shape: { kind: 'box', half: [REACH * 0.8, 1, REACH * 0.8] } })
    .stream(mist, 7, FOREVER, { spread: REACH, size: 1.6 })
}

function storm(f: Field, dt: number) {
  const { cast: c, magic, position } = f
  const n = f.age / 0.42
  f.strength = 1
  // Rain soaks the ground a little at a time.
  if (Math.floor(f.age / 0.3) !== Math.floor((f.age - dt) / 0.3))
    magic.paint(position.x, position.z, f.radius, { wet: 0.06, heat: -0.1 }, c.caster)
  if (f.age < 0.7 || Math.floor(n) === Math.floor((f.age - dt) / 0.42)) return
  // Lightning takes the tallest way down: foes first, then roofs, then wherever.
  // Nobody is struck twice in a row, so a storm is for crowds.
  const struck = (c.notes.struck ??= new Map<Entity, number>()) as Map<Entity, number>
  const foes = magic.bodies.filter(
    (b) =>
      magic.hostile(f.owner, b.entity) &&
      f.age - (struck.get(b.entity) ?? -9) > REST &&
      hypot(b.x - position.x, b.z - position.z) < f.radius,
  )
  const at = new Vector3()
  let chosen: Entity | null = null
  if (foes.length > 0 && c.rng.float() < 0.72) {
    const b = c.rng.pick(foes)
    chosen = b.entity
    struck.set(chosen, f.age)
    at.set(b.x, b.y, b.z)
  } else {
    let best = Number.NEGATIVE_INFINITY
    for (let i = 0; i < 5; i++) {
      const a = c.rng.range(0, Math.PI * 2)
      const r = Math.sqrt(c.rng.float()) * f.radius
      const x = position.x + Math.cos(a) * r
      const z = position.z + Math.sin(a) * r
      const y = magic.surfaceAt(x, z, position.y + 26)
      if (y < best) continue
      best = y
      at.set(x, y, z)
    }
  }
  c.play('lightning-strike', { at, scale: 1.15 * c.scale })
  // The rune-blue instant before the crack is the warning; it lands with the light.
  c.after(0.14, () => {
    c.land(
      {
        radius: 3.4,
        falloff: 0.5,
        hit: { damage: 16, poise: 45, knockback: 5, launch: 3, hitStop: 0.05, shake: 0.4 },
        status: 60,
        mark: 1,
        markRadius: 2.4,
        impact: 17,
        ground: { char: 0.4 },
      },
      at,
      { direction: new Vector3(0, -1, 0) },
    )
    const near = magic.nearest(at, 9, (e) => e !== chosen && magic.hostile(f.owner, e))
    if (near === null) return
    const branch = c.copy({ power: 0.6, point: at, origin: at.clone().setY(at.y + 1) })
    branch.target = near
    branch.deliver({
      kind: 'chain',
      jumps: 5,
      reach: 10,
      delay: 0.06,
      keep: 0.85,
      payload: { hit: { damage: 7, poise: 18, knockback: 2, hitStop: 0, shake: 0.08 }, status: 35, mark: 0.5 },
      look: arc,
    })
  })
}

/** Used by tests and other spells that want a small discharge. */
export function spark(fx: Effect, size: number): Effect {
  crack(fx, size)
  return rays(fx, Math.round(clamp(size * 5, 6, 30))).burst(crackle, 14)
}
