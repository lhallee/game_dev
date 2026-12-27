import type { Element } from '@gf/core'
import { defineParticles, type ParticleDef } from '@gf/vfx'
import { crackle, dust, embers, flakes, gone, gusts, gyre, gyreLeaves, leaves, mist, rush, smoke, spray } from '@gf/vfx/library/index'
import { Vector3 } from 'three'
import type { Field } from '../cast/field.ts'
import { defineSpell } from '../cast/spell.ts'
import type { CellChannel } from '../elements/table.ts'

const FOREVER = Number.POSITIVE_INFINITY

/** What a storm can carry, and what it looks like and does once it does. */
const cargo: { channel: CellChannel; element: Element; palette: string; name: string }[] = [
  { channel: 'heat', element: 'fire', palette: 'fire', name: 'fire/release' },
  { channel: 'charge', element: 'lightning', palette: 'lightning', name: 'lightning/release' },
  { channel: 'frost', element: 'frost', palette: 'frost', name: 'frost/release' },
  { channel: 'wet', element: 'water', palette: 'water', name: 'water/release' },
]

/** A copy of a particle that rides around the storm instead of drifting off. */
const riding = (d: ParticleDef): ParticleDef =>
  defineParticles({
    ...d,
    id: `gale-${d.id}`,
    life: [1.1, 2.6],
    shape: { kind: 'cylinder', radius: 2.8, height: 5, shell: true },
    aim: 'up',
    cone: 14,
    speed: [1.5, 6],
    drag: 0.1,
    gravity: 0,
    wind: 0,
    orbit: [0.7, 1.4],
    ground: 'pass',
    follow: true,
  })
const [ridingEmbers, ridingFlakes, ridingSpray, ridingSparks] = [embers, flakes, spray, crackle].map(riding)

const R = 8

export const wanderingGale = defineSpell({
  id: 'wandering-gale',
  name: 'Wandering Gale',
  element: 'wind',
  school: 'gale',
  tier: 2,
  about: 'A storm on a leash. It wears whatever it walks through: fire, frost, sea, or lightning.',
  cost: { mana: 42, cooldown: 16 },
  style: { kind: 'instant' },
  aim: { at: 'ground', reach: 60, radius: R, steer: true },
  timing: { gather: 0.6, hold: 0.12, recover: 0.4 },
  pose: { hold: 'cast-gather', release: 'cast-circle' },
  moving: { speed: 0.7 },
  hints: { use: 'area', range: [8, 50], crowd: 2 },
  on: {
    gather(c) {
      const fx = c.until(c.fx({ at: c.point, seconds: FOREVER }), 'release')
      fx.rune({ design: 'gale', radius: 4.6, ground: true, enter: 0.5, exit: 0.3, spin: 2.4, fill: 0.12 })
        .stream(gusts, 50, FOREVER, { spread: 6, size: 1.6 })
        .stream(leaves, 24, FOREVER, { spread: 5, aim: 'tangent' })
        .stream(dust, 20, FOREVER, { spread: 6, aim: 'tangent' })
        .tick(() => void fx.move(c.point))
      c.sky({ dark: 0.45, tint: '#c9d2c8', cover: 0.82, density: 1.5, wind: 13, enter: 0.9, stay: 7, leave: 3 })
    },
  },
  deliver: [
    {
      kind: 'field',
      radius: R,
      height: 20,
      seconds: 8,
      follow: 11,
      every: 0.35,
      payload: {
        hit: { damage: 7, poise: 8, knockback: 0, hitStop: 0, shake: 0, blockable: false, parryable: false, tags: ['storm'] },
        impact: 7,
        gust: 1,
      },
      force: { pull: 30, swirl: 36, lift: 23, drag: 0.5 },
      stones: { kind: 'vortex', strength: 95, pull: 7, orbit: R * 0.7, hold: 60, lift: 2, radius: R * 1.25 },
      look: twister,
      onStep: carry,
    },
  ],
})

function twister(f: Field) {
  const c = f.cast
  const fx = f.wear(c.fx({ at: f.position, seconds: FOREVER, palette: 'dust' }))
  // A dense dark heart, a torn outer wall, and a skirt of dust where it touches.
  fx.funnel({
    radius: [
      [0, 0.8],
      [0.5, 5.4, 'cubicOut'],
      [1, 7],
    ],
    height: [
      [0, 3],
      [0.5, 21, 'cubicOut'],
      [1, 22],
    ],
    foot: 0.2,
    flare: 1.7,
    enter: 1.1,
    exit: 1.4,
    layers: 5,
    spin: 1.1,
    sway: 0.13,
  })
    .stream(dust, 80, FOREVER, { shape: { kind: 'disc', radius: 3.2, inner: 1.2 }, aim: 'tangent', size: 2.8, speed: 1.9 })
    .stream(gyre, 44, FOREVER, { size: 1.2 })
    .stream(gyreLeaves, 40)
    .stream(gusts, 34, FOREVER, { spread: 7, size: 2.8, at: [0, 2, 0] })
    .stream(smoke, 6, FOREVER, { palette: 'dust', size: 2.6, spread: 6 })
    .distort({ look: 'haze', at: [0, 7, 0], size: 12, tall: 1.5, power: 0.6 })
    .sound('tornado/loop')
    .every(0.5, () => fx.shake(0.14, 0.6))
  // The light that whatever it carries gives off. Dim until there is something.
  const skin = f.wear(c.fx({ at: f.position, seconds: FOREVER, palette: 'wind' }))
  skin.funnel({
    radius: [
      [0, 1],
      [0.5, 6.1],
      [1, 8],
    ],
    height: [
      [0, 2],
      [0.5, 19],
      [1, 19],
    ],
    foot: 0.24,
    flare: 1.6,
    layers: 2,
    lit: 0,
    glow: 0.55,
    cover: 0.12,
    spin: 1.7,
    sway: 0.13,
    erode: [
      [0, 1],
      [0.5, 0.58],
      [1, 1],
    ],
    enter: 1.3,
    exit: 1,
  })
  skin.light({
    at: [0, 3, 0],
    bright: [
      [0, 0],
      [0.5, 0.5],
      [1, 0],
    ],
    reach: 16,
    priority: 1,
  })
  c.notes.skin = skin
  c.notes.load = 0
  c.notes.carries = null
}

function carry(f: Field, dt: number) {
  const { cast: c, magic, position: p, velocity } = f
  // Grass lies down in the direction it turns.
  const a = f.age * 7
  const beat = Math.floor(f.age / 0.2) !== Math.floor((f.age - dt) / 0.2)
  if (beat)
    magic.paint(
      p.x + Math.cos(a) * 3.4,
      p.z + Math.sin(a) * 3.4,
      3.2 * c.scale,
      { press: 0.16, push: [-Math.sin(a), Math.cos(a)] },
      c.caster,
    )
  if (!beat) return
  // Trees go over the way the air is turning, and old ones hold on.
  magic.topple(p, 4 * c.scale, 34 * c.power, { x: -Math.sin(a), z: Math.cos(a) }, 2)
  // Take up whatever it crosses.
  let best = c.notes.carries as (typeof cargo)[number] | null
  for (const k of cargo) {
    const got = magic.elements.take(p.x, p.z, f.radius * 0.75, k.channel, k.channel === 'charge' ? 0.8 : 0.16)
    if (got < 2.2) continue
    if (best !== k && got > (c.notes.load as number)) {
      best = k
      c.notes.load = 0
      become(f, k)
    }
    if (best === k) c.notes.load = Math.min(60, (c.notes.load as number) + got)
  }
  c.notes.carries = best
  const load = c.notes.load as number
  if (!best || load < 1) return
  // And leave some of it behind, on the ground and on anyone inside.
  const share = Math.min(1, load / 14)
  c.notes.load = load * 0.97
  const drop = new Vector3(p.x - velocity.x * 0.3, p.y, p.z - velocity.z * 0.3)
  if (best.channel === 'charge') magic.shock(drop, share, f.radius * 1.5, c.caster)
  else magic.paint(drop.x, drop.z, f.radius * 0.6, { [best.channel]: 0.3 * share }, c.caster)
  if (Math.floor(f.age / 0.6) !== Math.floor((f.age - dt) / 0.6))
    c.land(
      {
        radius: f.radius / c.scale,
        status: 26 * share,
        hit: {
          damage: 9 * share,
          element: best.element,
          poise: 4,
          knockback: 0,
          hitStop: 0,
          shake: 0,
          blockable: false,
          parryable: false,
          status: [{ name: statusOf[best.element] as string, amount: 26 * share }],
        },
      },
      p,
      { owner: f.owner, direction: new Vector3(0, 1, 0) },
    )
}

const statusOf: Partial<Record<Element, string>> = { fire: 'burn', frost: 'freeze', lightning: 'shock', water: 'wet' }

/** Put on a new coat. */
function become(f: Field, k: (typeof cargo)[number]) {
  const { cast: c } = f
  const skin = c.notes.skin as ReturnType<typeof c.fx>
  skin.palette = k.palette
  skin.strength = 1.9
  const at = f.position
  c.fx({ at, palette: k.palette, seconds: 1.6 })
    .ring({ radius: rush(12), life: 0.7, erode: gone })
    .ring({ at: [0, 6, 0], radius: rush(10), life: 0.8, erode: gone, style: 'line', width: 0.05 })
    .flash(0.12, 0.15)
    .sound(k.name)
  const fx = f.wear(c.fx({ at, palette: k.palette, seconds: FOREVER, quiet: true }))
  if (k.element === 'fire')
    fx.stream(ridingEmbers, 190, FOREVER, { size: 2.6 })
      .flames({
        count: 26,
        ring: true,
        radius: 2.6,
        height: [
          [0, 0],
          [0.5, 4.2],
          [1, 0],
        ],
        girth: 0.5,
        speed: 1.6,
      })
      .stream(smoke, 5, FOREVER, { at: [0, 14, 0], palette: 'smoke', size: 3, spread: 6 })
  else if (k.element === 'frost') fx.stream(ridingFlakes, 150, FOREVER, { size: 2.2 }).stream(mist, 18, FOREVER, { spread: 8, size: 2 })
  else if (k.element === 'water') fx.stream(ridingSpray, 70, FOREVER, { size: 2.2 }).stream(mist, 14, FOREVER, { spread: 8, size: 2 })
  else
    fx.stream(ridingSparks, 60, FOREVER, { size: 2 }).every(0.14, () => {
      const [a, y] = [fx.rng.range(0, 6.28), fx.rng.range(1, 15)]
      const b = a + fx.rng.range(0.8, 2)
      const [r, s] = [1.4 + y * 0.28, 1.6 + y * 0.3]
      fx.bolt({
        at: [Math.cos(a) * r, y, Math.sin(a) * r],
        to: [Math.cos(b) * s, y + fx.rng.range(-3, 3), Math.sin(b) * s],
        width: 0.4,
        branches: 5,
        life: 0.2,
        strikes: 2,
      })
    })
}
