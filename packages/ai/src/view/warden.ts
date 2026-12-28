import { clamp, damp, TAU } from '@gf/core'
import { type Builder, type Model, makeModel, rockPoly, type V3 } from '@gf/procgen'
import type { Effect } from '@gf/vfx'
import { cinders, dust, stones } from '@gf/vfx/library/particles'
import { crack, debris, kick, shock } from '@gf/vfx/library/phrases'
import * as THREE from 'three/webgpu'
import type { Boss } from '../bosses/fight.ts'
import { gaitOf } from '../bosses/samples/the-warden.ts'
import { type BodyContext, type BossBody, defineBossBody } from './bodies.ts'
import { RigidBody, type RigidPart } from './rigid.ts'

/**
 * The Warden: a hill of cut stone on four pillars, with a ruined shrine on its
 * back and fire in its joints. The rules move its solid parts, and this hangs
 * stone on them: the legs bend to follow, and the tail swings behind.
 */

const STONE = '#a9a294'
const DARK = '#6f6a66'
const MOSS = '#7d8a4c'
const EMBER = '#ff8a3c'
const HIP = 3
const HIPS: V3[] = [
  [-1.55, 3.45, -2.1],
  [1.55, 3.45, -2.1],
  [-1.55, 3.45, 2.3],
  [1.55, 3.45, 2.3],
]
const IDS = ['left-foreleg', 'right-foreleg', 'left-hindleg', 'right-hindleg'] as const
const UPPER = 1.7
const LOWER = 1.75
const LINKS = 8
const options = (seed: number) => ({ seed, lods: false, ground: false, collide: 'none' }) as const

/** Rough blocks packed into a shape, with light showing between them. */
function pack(b: Builder, size: V3, n: V3, o: { tint?: string; fill?: number; loose?: number } = {}) {
  const { fill = 1.06, loose = 0.09 } = o
  const cell: V3 = [size[0] / n[0], size[1] / n[1], size[2] / n[2]]
  for (let x = 0; x < n[0]; x++)
    for (let y = 0; y < n[1]; y++)
      for (let z = 0; z < n[2]; z++) {
        const edge = x === 0 || y === 0 || z === 0 || x === n[0] - 1 || y === n[1] - 1 || z === n[2] - 1
        if (!edge) continue
        const s = b.rng.range(0.9, 1.1) * fill
        b.poly(rockPoly(b.rng, [cell[0] * s, cell[1] * s, cell[2] * s], { cuts: 7, rounded: 0.25 }), {
          at: [
            (x + 0.5) * cell[0] - size[0] / 2 + b.rng.range(-1, 1) * loose,
            (y + 0.5) * cell[1] - size[1] / 2 + b.rng.range(-1, 1) * loose,
            (z + 0.5) * cell[2] - size[2] / 2 + b.rng.range(-1, 1) * loose,
          ],
          surface: b.rng.chance(0.3) ? 'fieldstone' : 'cut-stone',
          tint: b.rng.chance(0.35) ? DARK : (o.tint ?? STONE),
          bevel: 0.035,
        })
      }
  // What burns inside.
  b.box([size[0] * 0.8, size[1] * 0.8, size[2] * 0.8], { surface: 'basalt', tint: EMBER, glow: 0.62, bevel: 0.05 })
}

const trunk = () =>
  makeModel((b) => {
    pack(b, [3.5, 1.7, 6], [4, 2, 6])
    b.use({ surface: 'cut-stone', tint: STONE, bevel: 0.04 })
    // A shrine once stood on its back.
    b.box([2.9, 0.3, 4.6], { at: [0, 0.98, 0.3], loose: 0.05 })
    b.box([2.3, 0.24, 3.4], { at: [0, 1.22, 0.7], loose: 0.05 })
    for (const [x, z, tall] of [
      [-0.95, -0.55, 1.9],
      [0.95, -0.55, 1.3],
      [-0.95, 0.75, 2.2],
      [0.95, 0.75, 2.2],
      [-0.95, 2.05, 0.7],
      [0.95, 2.05, 2],
    ] as const) {
      b.lathe(
        [
          [0.27, 0],
          [0.27, 0.1],
          [0.19, 0.18],
          [0.17, tall],
        ],
        { at: [x, 1.32, z], segments: 12, surface: 'marble', tint: '#d9d2c2' },
      )
      if (tall > 1.9) b.box([0.5, 0.14, 0.5], { at: [x, 1.36 + tall, z], surface: 'marble', tint: '#d9d2c2' })
    }
    b.box([2.5, 0.26, 0.5], { at: [0, 3.76, 0.75], loose: 0.05 })
    for (let i = 0; i < 22; i++)
      b.stone([b.rng.range(0.25, 0.7), b.rng.range(0.06, 0.16), b.rng.range(0.25, 0.8)], {
        at: [b.rng.range(-1.6, 1.6), 0.88 + b.rng.range(0, 0.1), b.rng.range(-2.8, 2.9)],
        surface: 'fieldstone',
        tint: MOSS,
        turn: b.rng.range(0, 6),
      })
    // Plates along the spine.
    for (let i = 0; i < 5; i++)
      b.box([0.34, 0.9 - Math.abs(i - 1) * 0.14, 0.5], {
        at: [0, 0.9, -2.75 + i * 0.52],
        from: 'base',
        top: [0.5, 0.4],
        turn: [0.25, 0, 0],
        loose: 0.05,
      })
  }, options(61))

const skull = () =>
  makeModel((b) => {
    pack(b, [1.8, 1.15, 1.7], [3, 2, 3], { fill: 1.1 })
    b.use({ surface: 'cut-stone', tint: STONE, bevel: 0.04 })
    b.box([1.95, 0.34, 0.75], { at: [0, 0.42, -0.72], turn: [0.32, 0, 0], loose: 0.05, tint: DARK })
    b.box([1.25, 0.55, 0.85], { at: [0, -0.12, -1.05], top: [0.86, 0.8], loose: 0.05 })
    for (const s of [-1, 1]) {
      // Eyes deep under the brow, and tusks of pale stone.
      b.ball(0.13, { at: [s * 0.52, 0.12, -0.98], surface: 'crystal', tint: EMBER, glow: 1 })
      b.tube(
        [
          [s * 0.62, -0.42, -1],
          [s * 0.98, -0.62, -1.5],
          [s * 1.02, -0.42, -2.05],
          [s * 0.86, 0.02, -2.4],
        ],
        (t) => 0.16 * (1 - t * 0.86),
        { surface: 'marble', tint: '#e6dcc6', sides: 10 },
      )
      b.tube(
        [
          [s * 0.7, 0.55, -0.1],
          [s * 1.25, 1, 0.15],
          [s * 1.5, 1.55, 0.05],
          [s * 1.42, 2, -0.35],
        ],
        (t) => 0.2 * (1 - t * 0.84),
        { surface: 'basalt', sides: 9 },
      )
    }
  }, options(62))
const jaw = () =>
  makeModel((b) => {
    b.use({ surface: 'cut-stone', tint: DARK, bevel: 0.04 })
    b.box([1.2, 0.3, 1.5], { at: [0, -0.1, -0.7], top: [1.06, 1], loose: 0.05 })
    for (let i = 0; i < 5; i++)
      b.box([0.13, 0.22, 0.13], { at: [-0.44 + i * 0.22, 0.04, -1.36], from: 'base', top: [0.3, 0.3], surface: 'marble', tint: '#e6dcc6' })
  }, options(63))
const gem = (size: number) =>
  makeModel((b) => {
    b.poly(rockPoly(b.rng, [size, size * 1.35, size * 0.8], { cuts: 12 }), { surface: 'crystal', tint: EMBER, glow: 0.95, bevel: 0.01 })
    b.use({ surface: 'bronze', bevel: 0.012 })
    for (let i = 0; i < 4; i++)
      b.group({ turn: (i / 4) * TAU }, () =>
        b.tube(
          [
            [0, -size * 0.95, size * 0.2],
            [0, -size * 0.3, size * 0.78],
            [0, size * 0.45, size * 0.62],
            [0, size * 1.05, size * 0.12],
          ],
          size * 0.07,
          { sides: 6 },
        ),
      )
  }, options(64))
const limb = (long: number, wide: number, seed: number) =>
  makeModel((b) => {
    b.group({ at: [0, -long / 2, 0] }, () => pack(b, [wide, long, wide], [2, 2, 2], { fill: 1.1, loose: 0.05 }))
    b.lathe(
      [
        [wide * 0.5, -0.16],
        [wide * 0.62, 0],
        [wide * 0.5, 0.16],
      ],
      { surface: 'bronze', segments: 14, turn: [0, 0, Math.PI / 2], bevel: 0.03 },
    )
  }, options(seed))
const foot = () =>
  makeModel((b) => {
    b.use({ surface: 'cut-stone', tint: STONE, bevel: 0.05 })
    b.box([1.35, 0.5, 1.45], { at: [0, 0.25, -0.08], top: [0.78, 0.76], loose: 0.05 })
    for (let i = -1; i <= 1; i++)
      b.box([0.4, 0.34, 0.6], {
        at: [i * 0.45, 0.17, -0.95 + Math.abs(i) * 0.12],
        turn: [0, -i * 0.25, 0],
        top: [0.8, 0.5],
        tint: DARK,
        loose: 0.04,
      })
    b.ring(0.62, 0.07, { at: [0, 0.52, 0], surface: 'bronze', sides: 8 })
  }, options(67))
const vertebra = (k: number) =>
  makeModel(
    (b) => {
      const r = 0.52 * (1 - k * 0.55)
      if (k >= 1) {
        b.poly(rockPoly(b.rng, [1.5, 1.35, 1.6], { cuts: 10, rounded: 0.4 }), { surface: 'cut-stone', tint: DARK, bevel: 0.05 })
        for (let i = 0; i < 9; i++)
          b.group({ turn: [b.rng.range(-1.2, 1.2), (i / 9) * TAU, 0] }, () =>
            b.box([0.26, 0.7, 0.26], { at: [0, 0.5, 0], from: 'base', top: [0.1, 0.1], surface: 'basalt' }),
          )
        return
      }
      b.poly(rockPoly(b.rng, [r * 2, r * 1.7, 0.95], { cuts: 9, rounded: 0.3 }), { surface: 'fieldstone', tint: STONE, bevel: 0.035 })
      b.box([0.2, r * 1.3, 0.4], {
        at: [0, r * 0.6, 0],
        from: 'base',
        top: [0.4, 0.3],
        turn: [0.4, 0, 0],
        surface: 'cut-stone',
        tint: DARK,
      })
    },
    options(70 + Math.round(k * 10)),
  )

const a = new THREE.Vector3()
const b3 = new THREE.Vector3()
const c = new THREE.Vector3()
const DOWN = new THREE.Vector3(0, -1, 0)

class WardenBody implements BossBody {
  readonly object = new THREE.Group()
  private readonly body: RigidBody
  private readonly boss: Boss
  private readonly ctx: BodyContext
  private readonly fires: Effect
  private readonly tail = Array.from({ length: LINKS }, () => 0)
  private roar = 0
  private hit = 0
  private time = 0
  private readonly broken = new Set<string>()
  /** Which feet were on the ground last frame. */
  private readonly down = [true, true, true, true]
  private readonly offs: (() => void)[]

  constructor(ctx: BodyContext, boss: Boss) {
    this.ctx = ctx
    this.boss = boss
    const { game, render, vfx } = ctx
    const thigh = limb(UPPER, 1.02, 65)
    const shin = limb(LOWER, 0.86, 66)
    const hoof = foot()
    const bones: Model[] = Array.from({ length: LINKS }, (_, i) => vertebra(i / (LINKS - 1)))
    const parts: RigidPart[] = [
      { id: 'body', model: trunk() },
      { id: 'head', model: skull() },
      { id: 'jaw', parent: 'head', at: [0, -0.5, 0.1], model: jaw() },
      { id: 'brow', model: gem(0.34) },
      { id: 'seal', model: gem(0.62) },
      ...IDS.flatMap((id): RigidPart[] => [
        { id: `${id}-upper`, model: thigh },
        { id: `${id}-lower`, model: shin },
        { id: `${id}-foot`, model: hoof },
      ]),
      ...bones.map((model, i): RigidPart => ({ id: `tail${i}`, model })),
    ]
    this.body = new RigidBody({ parts, lib: game.service('surfaces'), env: render.environment, reach: 14, traits: { rim: 0.4 } })
    this.object.add(this.body)
    this.fires = vfx
      .spawn({ at: boss.at, palette: 'fire', seconds: Number.POSITIVE_INFINITY, quiet: true })
      .stream(cinders, 14, undefined, { at: [0, 3.4, 0], shape: { kind: 'box', half: [1.7, 0.8, 2.8] }, size: 0.8 })
      .stream(dust, 5, undefined, { at: [0, 3, 0], shape: { kind: 'box', half: [1.7, 0.3, 2.8] }, palette: 'stone' })
      .light({ at: [0, 1.6, 0], bright: 0.9, reach: 12 })
    this.offs = [
      game.events.on('combat:hit', (h) => {
        if (h.damage > 0 && game.service('ai').ownerOf(h.target) === boss.entity) this.hit = Math.min(1, this.hit + 0.5)
      }),
      game.events.on('boss:part', (p) => {
        if (p.boss !== boss) return
        if (p.change === 'whole') this.broken.delete(p.part)
        else this.shed(p.part)
      }),
    ]
  }

  act(act: string | null) {
    if (act === 'rear' || act === 'buck') this.roar = 1
  }
  moment(moment: string) {
    if (moment === 'phase' || moment === 'enrage' || moment === 'start') this.roar = 1
    if (moment === 'phase' || moment === 'break') {
      const fx = this.ctx.vfx.spawn({ at: this.boss.at, palette: 'dust', seconds: 1.5 })
      shock(fx, 9, 0.7)
      kick(fx, 6)
      fx.burst(stones, 40, { at: [0, 3, 0], spread: 5 }).shake(0.8, 0.8)
    }
  }

  /** A broken part loses its stone, and what's inside shows. */
  private shed(id: string) {
    this.broken.add(id)
    const p = this.boss.part(id)
    const fx = this.ctx.vfx.spawn({ at: this.boss.toWorld(p.at), palette: 'fire', seconds: 1.4 })
    crack(fx, 3.4)
    debris(fx, 24, { speed: 1.4, size: 2, spread: 1.6, palette: 'stone' })
    fx.burst(stones, 40, { size: 1.8, spread: 1.6 })
      .burst(cinders, 20)
      .light({
        bright: [
          [0, 2],
          [1, 0],
        ],
        reach: 12,
        life: 0.6,
      })
      .shake(0.6, 0.5)
  }

  update(dt: number, boss: Boss) {
    const { part } = this.body
    const g = gaitOf(boss)
    this.time += dt
    this.object.position.copy(boss.t.viewPosition)
    this.object.quaternion.copy(boss.t.viewQuaternion)
    const place = (id: string) => {
      const p = boss.part(id)
      // The rules move in fixed steps, so ease between them.
      part[id].position.lerp(p.at, 1 - Math.exp(-28 * dt))
      part[id].quaternion.slerp(p.turn, 1 - Math.exp(-28 * dt))
      return part[id]
    }
    const body = place('body')
    const head = place('head')
    head.rotateX(Math.sin(this.time * 1.1) * 0.03 - this.roar * 0.3)
    this.roar = damp(this.roar, 0, 1.6, dt)
    part.jaw.rotation.x = 0.06 + Math.max(0, Math.sin(this.time * 0.9)) * 0.05 + this.roar * 0.6
    place('seal').rotateY(this.time * 0.7)
    part.seal.position.y += Math.sin(this.time * 1.6) * 0.08
    place('brow')
    for (const id of ['seal', 'brow'] as const) part[id].scale.setScalar(damp(part[id].scale.x, this.broken.has(id) ? 0.001 : 1, 10, dt))

    IDS.forEach((id, i) => {
      const p = boss.part(id)
      const [x, y, z] = HIPS[i]
      // Hips ride on the body.
      const hip = a
        .set(x, y - 3.85, z)
        .applyQuaternion(body.quaternion)
        .add(body.position)
      const sole = b3.copy(p.at).setY(Math.max(0, p.at.y - HIP / 2 - (i < 2 && g.lean > 0 ? -g.lean * 0.75 : 0)))
      const ankle = c.copy(sole).setY(sole.y + 0.42)
      const bend = i < 2 ? -1 : 1
      this.reach(part[`${id}-upper`], part[`${id}-lower`], hip, ankle, bend)
      part[`${id}-foot`].position.copy(sole)
      part[`${id}-foot`].rotation.x = clamp(sole.y * 0.5, 0, 0.6)
      const s = this.broken.has(id) ? 0.72 : 1
      for (const k of ['upper', 'lower', 'foot'])
        part[`${id}-${k}`].scale.x = part[`${id}-${k}`].scale.z = damp(part[`${id}-${k}`].scale.x, s, 12, dt)
      const landed = sole.y < 0.06
      if (landed && !this.down[i] && g.leanTo === 0) {
        const fx = this.ctx.vfx.spawn({ at: boss.toWorld(sole), palette: 'dust', seconds: 0.8 })
        kick(fx, 1.5, { thick: 0.7 })
        fx.shake(0.16, 0.25)
      }
      this.down[i] = landed
    })

    // The tail hangs from the rump, each link turning a little later than the one before.
    let yaw = 0
    a.set(0, 0.1, 2.95).applyQuaternion(body.quaternion).add(body.position)
    for (let i = 0; i < LINKS; i++) {
      this.tail[i] = damp(this.tail[i], g.tail, 26 - i * 2, dt)
      yaw = this.tail[i] + Math.sin(this.time * 1.2 - i * 0.5) * 0.05 * (1 - Math.min(1, Math.abs(g.tail)))
      const k = i / (LINKS - 1)
      const low = Math.max(0.55, a.y - 0.62 * (1 - k * 0.4))
      const bone = part[`tail${i}`]
      b3.set(a.x + Math.sin(yaw) * 0.86, low, a.z + Math.cos(yaw) * 0.86)
      bone.position.lerpVectors(a, b3, 0.5)
      bone.rotation.set(Math.atan2(a.y - low, 0.86), yaw, 0, 'YXZ')
      a.copy(b3)
    }
    this.hit = damp(this.hit, 0, 12, dt)
    this.body.shine('#ffb070', this.hit * 0.4)
    this.fires.move(boss.t.viewPosition).aim(c.set(0, 0, -1).applyQuaternion(boss.t.viewQuaternion))
  }

  /** Bend a leg so that it runs from the hip to the ankle. */
  private reach(upper: THREE.Bone, lower: THREE.Bone, hip: THREE.Vector3, ankle: THREE.Vector3, bend: number) {
    const to = new THREE.Vector3().subVectors(ankle, hip)
    const d = clamp(to.length(), 0.6, (UPPER + LOWER) * 0.999)
    to.normalize()
    const along = (UPPER ** 2 - LOWER ** 2 + d * d) / (2 * d)
    const out = Math.sqrt(Math.max(0, UPPER ** 2 - along ** 2))
    // Knees point back in front and forward behind, like most animals'.
    const side = new THREE.Vector3(Math.sign(hip.x) * 0.25, 0, -bend)
      .addScaledVector(to, bend * to.z - Math.sign(hip.x) * 0.25 * to.x)
      .normalize()
    const knee = new THREE.Vector3().copy(hip).addScaledVector(to, along).addScaledVector(side, out)
    upper.position.copy(hip)
    upper.quaternion.setFromUnitVectors(DOWN, side.subVectors(knee, hip).normalize())
    lower.position.copy(knee)
    lower.quaternion.setFromUnitVectors(DOWN, side.subVectors(hip.copy(ankle), knee).normalize())
  }

  crumble(k: number) {
    this.fires.stop(0.6)
    this.body.crumble(k, (at, size) => {
      const fx = this.ctx.vfx.spawn({ at, palette: 'stone', seconds: 1.6 })
      debris(fx, Math.round(5 + size * 5), { speed: 0.5, size: 0.8 + size * 0.7, spread: size * 0.7, palette: 'stone' })
      fx.burst(stones, Math.round(8 + size * 10), { size: 1.2, spread: size * 0.8 })
      kick(fx, 0.6 + size, { thick: 0.8 })
      fx.shake(0.08 + size * 0.08, 0.25)
    })
  }

  dispose() {
    for (const f of this.offs) f()
    this.fires.stop(0.3)
    this.body.dispose()
  }
}

defineBossBody('warden', (ctx, boss) => new WardenBody(ctx, boss))
