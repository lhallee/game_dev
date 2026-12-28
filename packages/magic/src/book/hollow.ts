import { Combatant } from '@gf/combat'
import type { Entity } from '@gf/core'
import { hypot } from '@gf/core'
import { defineParticles } from '@gf/vfx'
import { climbers, crack, embers, gone, infall, inflow, kick, rays, rising, rush, scar, shock, stones, wisps } from '@gf/vfx/library/index'
import { Vector3 } from 'three'
import type { Cast } from '../cast/cast.ts'
import type { Field } from '../cast/field.ts'
import { defineSpell } from '../cast/spell.ts'
import { shapesReady, veil } from '../stage/shapes.ts'

const FOREVER = Number.POSITIVE_INFINITY

// --- Fall Upward ---

const FLOAT = 3.4
const TOP = 17
const WIDE = 9
/** Seconds from the top back to the ground. */
const FALL = 0.24

/** Light leaving the ground like rain played backward. */
const upfall = defineParticles({
  id: 'magic-upfall',
  kind: 'streamer',
  life: [0.8, 1.5],
  size: [0.025, 0.08],
  shape: { kind: 'disc', radius: 1 },
  aim: 'up',
  cone: 1,
  speed: [7, 16],
  gravity: -0.5,
  trail: 0.11,
  glow: 1.5,
  heatOver: [
    [0, 0.55],
    [1, 0.05],
  ],
  alphaOver: [
    [0, 0],
    [0.15, 1],
    [0.8, 1],
    [1, 0],
  ],
  ground: 'pass',
})

export const fallUpward = defineSpell({
  id: 'fall-upward',
  name: 'Fall Upward',
  element: 'void',
  school: 'hollow',
  tier: 2,
  about: 'Turn a circle of the world over. Everything in it drops into the sky, and then remembers.',
  cost: { mana: 46, cooldown: 17 },
  style: { kind: 'instant' },
  aim: { at: 'ground', reach: 42, radius: WIDE },
  timing: { gather: 0.7, hold: 0.2, recover: 0.5 },
  pose: { hold: 'cast-gather', release: 'cast-sky' },
  hints: { use: 'control', range: [0, 40], crowd: 2 },
  prepare: shapesReady(veil),
  on: {
    gather(c) {
      const fx = c.until(c.fx({ at: c.point, seconds: FOREVER }), 'end')
      fx.rune({ design: 'abyss', radius: WIDE * 0.96, ground: true, enter: 0.62, exit: 0.3, fill: 0.16 })
        .stream(rising, 60, FOREVER, { spread: 6, speed: 0.7 })
        .stream(wisps, 14, FOREVER, { spread: 12 })
        .tick(() => void fx.move(c.point))
      c.sky({ dark: 0.5, tint: '#b9a4e8', enter: 0.7, leave: 1.5 }, 'done')
    },
    hold: (c) => c.still(0.4, 0.7),
  },
  deliver: [
    {
      kind: 'field',
      radius: WIDE,
      height: TOP + 4,
      seconds: FLOAT,
      force: { lift: 21, drag: 0.75 },
      stones: { kind: 'levitate', strength: 22, lift: 7, hold: 80, spin: 0.35, radius: WIDE },
      look: overturn,
      onLeave(f, e) {
        // Whoever is still inside when it ends comes down at once, however high they were.
        if (f.done || f.left > 0.05) return
        const body = f.magic.bodyOf(e)
        const high = body ? body.y - f.magic.surfaceAt(body.x, body.z, body.y) : 0
        f.magic.forces.fling(e, new Vector3(0, -Math.max(12, high / FALL), 0))
      },
    },
  ],
})

function overturn(f: Field) {
  const c = f.cast
  const seconds = FLOAT * c.mods.seconds
  const at = f.position.clone()
  const fx = f.wear(c.fx({ at, seconds: FOREVER, pace: 1 }))
  // Two circles facing each other: a floor, and the sky it has become.
  fx.rune({ design: 'abyss', radius: WIDE, ground: true, enter: 0.1, exit: 0.25, spin: 1.6, fill: 0.3 }).rune({
    design: 'abyss',
    radius: WIDE,
    at: [0, TOP, 0],
    up: [0, -1, 0],
    enter: 0.35,
    exit: 0.25,
    spin: -1.6,
    fill: 0.3,
    glow: 1.1,
  })
  fx.add(veil, { radius: WIDE, height: TOP, streaks: 46, flow: 0.8, cover: 0.12, enter: 0.3, exit: 0.3, glow: 0.7 })
  fx.stream(upfall, 170, FOREVER, { shape: { kind: 'disc', radius: WIDE * 0.95 } })
    .stream(rising, 70, FOREVER, { shape: { kind: 'disc', radius: WIDE * 0.9 }, speed: 3.2, size: 2.2, life: 1.3 })
    .stream(climbers, 12, FOREVER, { spread: 9, speed: 2.4, size: 1.8, life: 1.3 })
    .light({
      at: [0, 3.6, 0],
      bright: [
        [0, 0],
        [0.5, 0.9],
        [1, 0],
      ],
      reach: 20,
      priority: 1,
    })
    .light({
      at: [0, TOP - 2, 0],
      bright: [
        [0, 0],
        [0.5, 0.7],
        [1, 0],
      ],
      reach: 20,
      priority: 1,
    })
    .every(0.7, () => fx.ring({ at: [0, 0.3, 0], radius: rush(WIDE), style: 'line', width: 0.02, life: 0.8, erode: gone, glow: 0.7 }))
  const start = c.fx({ at, seconds: 1 })
  shock(start, WIDE * 1.3, 0.6)
  start.sound('blackhole/open', { volume: 0.7, pitch: 1.2 }).shake(0.4).chroma(0.7, 0.5)
  c.hum('blackhole/drone', 'done', { volume: 0.5 })
  // A beat before the end, everything hangs. Then down.
  c.after(Math.max(0.1, seconds - 0.12), () => c.hush(0.3, -20))
  f.onEnd(() => {
    const down = c.fx({ at, seconds: 0.5 })
    down.beam({
      at: [0, TOP, 0],
      up: [0, -1, 0],
      length: TOP,
      radius: [
        [0, 2.6],
        [1, 0],
      ],
      startWidth: 1.6,
      endWidth: 2.2,
      flow: 120,
      life: 0.24,
      flares: false,
      glow: 0.6,
    })
    c.after(FALL, () => {
      const l = c.land(
        {
          radius: WIDE,
          falloff: 0.2,
          hit: { damage: 58, knockback: 3, launch: 4, poise: 90, hitStop: 0.12, shake: 0.7 },
          status: 45,
          mark: 0.7,
          impact: 27,
        },
        at,
        { direction: new Vector3(0, -1, 0) },
      )
      const hit = c.fx({ at: l.at, seconds: 3 })
      crack(hit, 12, { at: [0, 0.6, 0] })
      shock(hit, WIDE * 2.1, 0.75, { height: 1 })
      kick(hit, WIDE * 1.5, { life: 2.2 })
      scar(hit, 'cracks', WIDE * 1.05, 16)
      hit
        .burst(stones, 70, { size: 2.6, speed: 1.6, spread: 14 })
        .burst(embers, 60, { spread: 10, size: 1.6 })
        .light({
          at: [0, 2, 0],
          bright: [
            [0, 2.6],
            [1, 0],
          ],
          reach: 24,
          life: 0.8,
          priority: 2,
        })
        .distort({
          look: 'shock',
          at: [0, 1, 0],
          size: [
            [0, 2],
            [1, 30, 'expoOut'],
          ],
          life: 0.5,
        })
        .sound('earth/impact-big')
        .shake(1, 1)
        .flash(0.25, 0.15)
        .radialBlur(0.6)
    })
  })
}

// --- Hollow Star ---

const HIGH = 9
const REACH = 22

export const hollowStar = defineSpell({
  id: 'hollow-star',
  name: 'Hollow Star',
  element: 'void',
  school: 'hollow',
  tier: 3,
  about: 'Hang a hole in the air. It takes the town apart, stone by stone, and holds it. Point, and it gives the town to someone else.',
  cost: { mana: 60, manaPerSecond: 12, cooldown: 40 },
  style: { kind: 'channel', seconds: 6 },
  aim: { at: 'ground', reach: 65, radius: REACH * 0.7, steer: true },
  timing: { gather: 1, hold: 0.35, recover: 0.8 },
  pose: { gather: 'cast-gather', hold: 'cast-hold' },
  moving: { speed: 0.35 },
  hints: { use: 'area', range: [15, 60], hold: 5, crowd: 3 },
  on: {
    gather(c) {
      const up = [0, HIGH, 0] as const
      const fx = c.until(c.fx({ at: c.point, scale: c.mods.size, seconds: FOREVER }), 'release')
      // A point too dark to look at, with rings closing on it.
      fx.flare({
        at: up,
        size: [
          [0, 0],
          [0.5, 4],
          [1, 1],
        ],
        enter: 0.9,
        glow: 0.8,
      })
        .rune({
          design: 'abyss',
          at: up,
          up: [0.32, 1, 0.24],
          radius: [
            [0, 9],
            [0.5, 5],
          ],
          enter: 0.9,
          exit: 0.35,
          spin: 3,
          fill: 0.1,
        })
        .rune({
          design: 'abyss',
          at: up,
          up: [-0.4, 0.5, 0.9],
          radius: [
            [0, 7],
            [0.5, 3.4],
          ],
          enter: 1,
          exit: 0.35,
          spin: -4,
          fill: 0.06,
        })
        .stream(inflow, 60, FOREVER, { at: up, spread: 4.5, size: 2 })
        .stream(rising, 40, FOREVER, { spread: 6, speed: 1.4, size: 1.6 })
        .every(0.3, () =>
          fx.ring({
            at: up,
            up: [fx.rng.range(-1, 1), 1, fx.rng.range(-1, 1)],
            radius: [
              [0, 9],
              [1, 0.4, 'cubicIn'],
            ],
            style: 'line',
            width: 0.05,
            life: 0.5,
            alpha: [
              [0, 0],
              [0.4, 1],
              [1, 1],
            ],
          }),
        )
        .tick(() => void fx.move(c.point))
      c.sky({ dark: 1.4, tint: '#a48cff', cover: 0.7, enter: 1.6, leave: 2.6 }, 'done')
      c.hum('magic/gather')
    },
    hold: (c) => c.still(0.6, 1),
    end(c) {
      const f = c.notes.star as Field | undefined
      if (f && !f.done) letGo(c, f)
    },
  },
  deliver: [
    {
      kind: 'field',
      radius: REACH,
      height: 24,
      force: { pull: 33, swirl: 15, lift: 19, drag: 0.55 },
      stones: { kind: 'attract', strength: 46, lift: HIGH, pull: 15, orbit: 6, spin: 0.6, hold: 90, radius: REACH * 1.25 },
      look: hangStar,
      onStep: feed,
    },
  ],
})

function hangStar(f: Field) {
  const c = f.cast
  c.notes.star = f
  const fx = f.wear(c.fx({ at: f.position, scale: c.mods.size, seconds: FOREVER, pace: 1.4 }))
  const up = [0, HIGH, 0] as const
  const tilt = [0.32, 1, 0.24] as const
  fx.blackHole({
    at: up,
    radius: [
      [0, 0],
      [0.3, 2, 'expoOut'],
      [0.5, 1.55],
      [1, 0],
    ],
    up: tilt,
    enter: 1.2,
    exit: 0.1,
    palette: 'fire',
  })
    .stream(infall, 130, FOREVER, { at: up, up: tilt, palette: 'fire', size: 1.6, spread: 1.4 })
    .stream(inflow, 34, FOREVER, { at: up, spread: 7, size: 2.6, life: 1.6 })
    .stream(rising, 60, FOREVER, { spread: 11, speed: 4, size: 2.4, life: 1.4 })
    .light({
      at: up,
      palette: 'fire',
      bright: [
        [0, 0],
        [0.5, 1.7],
        [1, 0],
      ],
      reach: 34,
      priority: 2,
    })
    .decal({
      look: 'cracks',
      radius: [
        [0, 2],
        [0.5, 12, 'quadOut'],
        [1, 12],
      ],
      enter: 4,
      exit: 6,
      heat: 0.35,
    })
    .sound('blackhole/open')
    .every(0.45, () => fx.shake(0.16, 0.7))
  c.hum('blackhole/drone', 'end', { volume: 0.9 })
}

/** Whoever drifts too close to the middle is hurt by it. */
function feed(f: Field, dt: number) {
  const { cast: c, magic } = f
  if (Math.floor(f.age / 0.3) === Math.floor((f.age - dt) / 0.3)) return
  magic.paint(f.position.x, f.position.z, f.radius * 0.8, { press: 0.05, growth: -0.06, heat: -0.2, push: 'out' }, c.caster)
  const at = f.heart.clone()
  for (const e of f.inside) {
    const b = magic.bodyOf(e)
    if (!b || hypot(b.x - at.x, b.y - at.y, b.z - at.z) > 5.5 * c.scale) continue
    c.land(
      { hit: { damage: 11, poise: 12, knockback: 0, hitStop: 0, shake: 0.03, blockable: false, parryable: false }, status: 12 },
      new Vector3(b.x, b.y + b.height / 2, b.z),
      { target: e, direction: at.clone().sub(b).normalize() },
    )
  }
}

/** The star falls in on itself, and everything it held goes where you point. */
function letGo(c: Cast, f: Field) {
  const { magic } = c
  const at = f.heart.clone()
  const aim = magic.aimOf(c).clone()
  const way = aim.clone().sub(at)
  // Still pointing at the star itself: send it on past, away from the caster.
  if (hypot(way.x, way.z) < 5) {
    c.look(way).setY(0)
    if (way.lengthSq() < 1e-6) way.set(0, 0, -1)
    way.normalize().multiplyScalar(34)
    aim.copy(f.position).add(way)
    aim.y = magic.surfaceAt(aim.x, aim.z, aim.y + 20)
    way.copy(aim).sub(at)
  }
  way.normalize()
  const victims: Entity[] = [...f.inside]
  c.play('singularity-collapse', { at, scale: 1.5 * c.mods.size, palette: 'fire', pace: 1.15 })
  c.still(0.45, 1)
  c.after(0.5, () => {
    f.stones?.release({ at: aim, speed: 44, spread: 11, stagger: 0.35 })
    for (const e of victims) {
      if (!magic.alive(e) || (magic.game.world.get(e, Combatant)?.maxPoise ?? 40) > 200) continue
      magic.forces.fling(
        e,
        way
          .clone()
          .multiplyScalar(30)
          .setY(way.y * 12 + 7),
      )
    }
    c.land(
      {
        radius: 12,
        falloff: 0.5,
        hit: { damage: 95, knockback: 0, poise: 150, hitStop: 0.14, shake: 1.1, blockable: false, parryable: false },
        status: 60,
        impact: 26,
      },
      at,
    )
    f.finish(0.05)
    // What was one place lands on another.
    c.after(0.2 + at.distanceTo(aim) / 44, () => {
      const l = c.land(
        {
          radius: 9,
          falloff: 0.5,
          hit: { damage: 80, knockback: 14, launch: 7, poise: 120, hitStop: 0.08, shake: 0.8 },
          mark: 0.8,
          impact: 34,
        },
        aim,
        { direction: way },
      )
      const hit = c.fx({ at: l.at, seconds: 3 })
      crack(hit, 9, { at: [0, 0.8, 0] })
      shock(hit, 20, 0.8, { height: 1 })
      kick(hit, 14, { life: 2.4 })
      scar(hit, 'cracks', 10, 18, { heat: 0 })
      rays(hit, 30, { size: 2, speed: 1.6 })
      hit.burst(stones, 70, { size: 3, speed: 2, spread: 10 }).sound('explosion/large').shake(0.9, 1)
    })
  })
}
