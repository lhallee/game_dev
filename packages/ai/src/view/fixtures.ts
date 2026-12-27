import { Rng } from '@gf/core'
import type { Shape } from '@gf/physics'
import { type Builder, glyphs, type Model, makeModel } from '@gf/procgen'
import { dust, stones } from '@gf/vfx/library/particles'
import { debris, kick, scar } from '@gf/vfx/library/phrases'
import { Fixture } from '../bosses/fight.ts'
import { type BodyContext, defineFixtureLook, type FixtureMaker } from './bodies.ts'

type Recipe = (b: Builder, half: number, radius: number) => void
const made = new Map<string, Model>()

/** Half height and radius of whatever solid shape it has. */
function sizeOf(s: Shape): [half: number, radius: number] {
  if (s.kind === 'box') return [s.half[1], Math.min(s.half[0], s.half[2])]
  if (s.kind === 'cylinder' || s.kind === 'capsule') return [s.halfHeight, s.radius]
  return [2, 1]
}

/** Stone raised from the ground, built to fill its solid shape. Breaks into rubble. */
function stone(look: string, palette: string, recipe: Recipe): FixtureMaker {
  return ({ game, vfx }: BodyContext, entity) => {
    const f = game.world.need(entity, Fixture)
    const [half, radius] = sizeOf(f.shape)
    // A few variants of each, turned at random, so a ring of them doesn't look stamped.
    const kind = entity % 3
    const key = `${look}|${half}|${radius}|${kind}`
    let model = made.get(key)
    if (!model) {
      model = makeModel((b) => recipe(b, half, radius), { seed: key, lods: false, ground: false, collide: 'none' })
      made.set(key, model)
    }
    const object = game.service('surfaces').mesh(model)
    return {
      object,
      gone() {
        const fx = vfx.spawn({ at: object.position.clone().setY(object.position.y - half), palette, seconds: 2.4 })
        kick(fx, radius * 2.4, { thick: 1.4, life: 1.6 })
        debris(fx, 26, { speed: 1.5, size: 2.2, spread: radius * 1.4 })
        fx.burst(stones, 40, {
          at: [0, half, 0],
          shape: { kind: 'box', half: [radius * 0.6, half * 0.9, radius * 0.6] },
          size: 2,
          speed: 1.2,
        })
          .burst(dust, 26, { at: [0, half, 0], shape: { kind: 'box', half: [radius * 0.7, half, radius * 0.7] }, size: 2 })
          .shake(0.5, 0.5)
        scar(fx, 'cracks', radius * 1.8, 9, { heat: 0 })
      },
    }
  }
}

defineFixtureLook(
  'obelisk',
  stone('obelisk', 'stone', (b, half, r) => {
    const w = r * 1.42
    const tall = half * 2
    b.use({ surface: 'basalt', bevel: 0.035, wear: 1 })
    b.box([w * 1.22, tall * 0.075, w * 1.22], { at: [0, -half, 0], from: 'base', loose: 0.02 })
    b.box([w, tall * 0.8, w], { at: [0, -half + tall * 0.07, 0], from: 'base', top: [0.72, 0.72], loose: 0.02 })
    b.box([w * 0.72, tall * 0.13, w * 0.72], {
      at: [0, -half + tall * 0.87, 0],
      from: 'base',
      top: [0.06, 0.06],
      surface: 'gold',
      bevel: 0.01,
    })
    b.box([w * 0.75, tall * 0.012, w * 0.75], { at: [0, -half + tall * 0.866, 0], surface: 'gold', bevel: 0.008 })
    // Writing down each face, leaning with it.
    const lean = Math.atan2(w * 0.14, tall * 0.8)
    for (let i = 0; i < 4; i++)
      b.group({ turn: (i * Math.PI) / 2 }, () =>
        glyphs(b, {
          at: [0, -half + tall * 0.47, w * 0.432],
          turn: [-lean, 0, 0],
          width: w * 0.42,
          height: tall * 0.66,
          columns: 2,
          rows: 10,
          raise: 0.006,
          stroke: 0.14,
          surface: 'gold',
          tint: '#ffd9a0',
          glow: 0.55,
        }),
      )
  }),
)
defineFixtureLook(
  'monolith',
  stone('monolith', 'stone', (b, half, r) => {
    const n = 6
    b.use({ surface: 'basalt', bevel: 0.03 })
    // A bundle of hexagonal columns broken off at different heights.
    const rng = new Rng(b.rng.int(0, 1e6))
    for (let i = 0; i < 7; i++) {
      const a = (i / 6) * Math.PI * 2
      const off = i === 6 ? 0 : r * 0.62
      b.lathe(
        [
          [r * 0.38, 0],
          [r * 0.36, half * 2 * (i === 6 ? 1 : rng.range(0.66, 0.95))],
        ],
        { at: [Math.cos(a) * off, -half, Math.sin(a) * off], segments: n, turn: 0.3, crease: 20 },
      )
    }
  }),
)
defineFixtureLook(
  'pillar',
  stone('pillar', 'stone', (b, half, r) => {
    b.use({ surface: 'cut-stone', bevel: 0.03 })
    const drums = Math.max(2, Math.round(half * 1.6))
    const each = (half * 2) / drums
    for (let i = 0; i < drums; i++)
      b.lathe(
        [
          [r * 0.97, 0],
          [r * 0.97, each * 0.97],
        ],
        { at: [b.rng.range(-0.03, 0.03), -half + i * each, b.rng.range(-0.03, 0.03)], turn: b.rng.range(0, 6), segments: 24 },
      )
  }),
)
