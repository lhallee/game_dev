/** What a fight looks like: every announcement from the rules becomes a trail, a spark, a ring, or a cloud of dust. */
import { type ArcVolume, type AttackRun, Combatant, Fighter, type HitEvent, type ThrustVolume, type Volume } from '@gf/combat'
import { clamp, DEG, type Entity, Order, Transform, yawToDir } from '@gf/core'
import { Motor } from '@gf/movement'
import { makeModel } from '@gf/procgen'
import { defineEffect, type Effect, type Track } from '@gf/vfx'
import { glints, sparks, streaks } from '@gf/vfx/library/particles'
import { crack, debris, gone, kick, rush, scar, shock } from '@gf/vfx/library/phrases'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'
import type { Duelist } from './duelist.ts'

/** The blade's path through the air. `params` are measured from the move, so it covers exactly what can be hit, exactly when. */
const swing = defineEffect({
  id: 'swing',
  about: 'A cut drawn from a move’s own arc and timing.',
  palette: 'steel',
  reach: 2.4,
  seconds: 0.8,
  frame: 'flight',
  build(fx) {
    const [strike, heavy, radius, roll, turn] = [
      fx.param('strike', 0.06),
      fx.param('heavy', 0),
      fx.param('radius', 2),
      fx.param('roll', 0),
      fx.param('turn', 0),
    ]
    const path = { arc: fx.param('arc', 160), flip: fx.param('flip', 0) > 0, roll, turn, lift: 0.1 }
    const layer = (life: number, more: { radius: number; width: number; rough: number; glow: number; delay?: number }) => {
      const cut = strike / life
      const head: Track = [
        [0, 0.05],
        [cut, 1.02],
        [1, 1.02],
      ]
      const tail: Track = [
        [0, 0],
        [cut * 0.9, 0.04],
        [1, 0.86, 'quadIn'],
      ]
      fx.slash({
        ...path,
        life,
        head,
        tail,
        erode: [
          [0, 0],
          [Math.min(0.9, cut * 1.1), 0],
          [1, 1, 'quadIn'],
        ],
        ...more,
      })
    }
    layer(strike + 0.17 + heavy * 0.14, { radius, width: 0.62 + heavy * 0.75, rough: 0.6, glow: 0.85 + heavy * 0.4 })
    // A hard bright edge exactly where the blade went.
    layer(strike + 0.1 + heavy * 0.05, { radius: radius * 1.012, width: 0.13 + heavy * 0.1, rough: 0.08, glow: 1.7 + heavy })
    if (heavy > 0.45) {
      layer(strike + 0.34, { radius: radius * 0.94, width: 1.5, rough: 1, glow: 0.4, delay: 0.03 })
      fx.burst(streaks, Math.round(5 + heavy * 9), {
        shape: { kind: 'disc', radius: radius * 0.95, inner: radius * 0.7 },
        aim: 'tangent',
        speed: 0.45,
        size: 0.8,
      })
    }
  },
})

const lunge = defineEffect({
  id: 'lunge',
  about: 'A point driven straight ahead.',
  palette: 'steel',
  reach: 2.6,
  seconds: 0.6,
  frame: 'flight',
  build(fx) {
    const [strike, heavy, reach] = [fx.param('strike', 0.06), fx.param('heavy', 0), fx.param('radius', 2.4)]
    const life = strike + 0.12 + heavy * 0.08
    const cut = Math.min(0.7, (strike / life) * 0.8)
    fx.beam({
      along: 'dir',
      length: [
        [0, 0.7],
        [cut, reach, 'expoOut'],
        [1, reach * 1.04],
      ],
      radius: [
        [0, 0.09 + heavy * 0.09],
        [cut, 0.07 + heavy * 0.07],
        [1, 0],
      ],
      startWidth: 0.12,
      endWidth: 0,
      life,
      flow: 40,
      flares: false,
    })
    const rings = heavy > 0.45 ? 3 : 1
    for (let i = 0; i < rings; i++)
      fx.ring({
        along: 'dir',
        at: [0, 0, -reach * (0.42 + i * 0.2)],
        delay: strike * 0.5 + i * 0.02,
        radius: rush(0.34 + heavy * 0.42 - i * 0.12, 0.2),
        width: [
          [0, 0.4],
          [1, 0.1],
        ],
        life: 0.2,
        erode: gone,
        glow: 0.8,
      })
    fx.at(strike * 0.7, (f) =>
      f.flare({
        style: 'star',
        at: [0, 0, -reach],
        size: [
          [0, 0.3],
          [0.25, 0.9 + heavy * 1.1, 'expoOut'],
          [1, 0.1],
        ],
        life: 0.16,
      }),
    )
    if (heavy > 0.45) fx.burst(streaks, 10, { aim: 'forward', speed: 0.8, at: [0, 0, -reach * 0.4] })
  },
})

/** Steel meeting a body. The whole effect leans the way the blow travels. */
const blow = defineEffect({
  id: 'blow',
  about: 'A weapon connects: a flash held for a few frames, and sparks thrown the way it was going.',
  palette: 'steel',
  reach: 1.6,
  peak: 0.05,
  seconds: 0.7,
  frame: 'flight',
  build(fx) {
    const power = fx.param('power', 0.3)
    crack(fx, 0.95 + power * 1.5)
    // A line across the wound, along the cut.
    fx.flare({
      style: 'star',
      size: [
        [0, 1.5 + power * 2.2],
        [0.3, 1.9 + power * 2.8, 'expoOut'],
        [1, 0.2],
      ],
      stretch: 4.5,
      spin: 0,
      life: 0.13 + power * 0.06,
    })
      .burst(sparks, Math.round(9 + power * 26), { up: [0, 0.3, -1], speed: 0.7 + power * 0.5 })
      .burst(streaks, Math.round(5 + power * 14), { up: [0, 0.12, -1], speed: 0.6 + power * 0.5 })
      .light({ bright: 0.5 + power * 0.9, reach: 4 + power * 4, life: 0.16, priority: 1 })
    if (power > 0.45) {
      fx.ring({
        along: 'dir',
        radius: rush(0.8 + power * 0.9, 0.2),
        width: [
          [0, 0.5],
          [1, 0.08],
        ],
        life: 0.26,
        erode: gone,
      })
      fx.burst(glints, 5).distort({
        look: 'shock',
        size: [
          [0, 0.4],
          [1, 2.6 + power * 2, 'expoOut'],
        ],
        life: 0.22,
      })
    }
  },
})

const splat = defineEffect({
  id: 'splat',
  about: 'A body thrown into a wall: the stone cracks and gives up its dust.',
  palette: 'physical',
  reach: 2,
  seconds: 1.4,
  build(fx) {
    crack(fx, 1.8)
    shock(fx, 1.7, 0.35)
    kick(fx, 1.1)
    debris(fx, 18, { speed: 0.8, spread: 0.7 })
    scar(fx, 'cracks', 1.05, 9, {
      heat: [
        [0, 0.4],
        [0.1, 0],
        [1, 0],
      ],
    })
  },
})

const slam = defineEffect({
  id: 'slam',
  about: 'A heavy weapon meets the floor.',
  palette: 'physical',
  reach: 2.6,
  seconds: 1.3,
  build(fx) {
    crack(fx, 1.7)
    shock(fx, 2.6, 0.42)
    kick(fx, 1.9)
    debris(fx, 22, { spread: 1, speed: 1 })
    scar(fx, 'cracks', 1.5, 7, {
      heat: [
        [0, 0.7],
        [0.12, 0],
        [1, 0],
      ],
    })
    fx.light({ bright: 0.8, reach: 7, life: 0.25 }).distort({
      look: 'shock',
      size: [
        [0, 0.8],
        [1, 5.5, 'expoOut'],
      ],
      life: 0.3,
    })
  },
})

export interface CombatFxOptions {
  /** Color of a fighter's trails. */
  palette?: (e: Entity) => string
  /** Bodies to leave afterimages of and to dissolve. */
  bodies: () => Duelist[]
  /** Seconds a fallen enemy lies there before fading. 0 leaves them. */
  fade?: number
}

const at = new THREE.Vector3()
const dir = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

export function combatFx({ game, render }: DemoContext, o: CombatFxOptions) {
  const vfx = game.service('vfx')
  vfx.define(swing, lunge, blow, splat, slam)
  // The hero's steel is cool and everyone else's is hot, so a glance tells a threat from a hit.
  vfx.palettes.define('blade', { core: '#ffffff', hot: '#eef7ff', main: '#a5d0ff', deep: '#4a74dc', edge: '#0a1232' })
  vfx.palettes.define('threat', { core: '#fff6ea', hot: '#ffb98a', main: '#ff5c2c', deep: '#b01a1e', edge: '#23060a' })
  const { world, events } = game
  const paletteOf = (e: Entity | null) => (e !== null && o.palette?.(e)) || 'steel'
  const bodyOf = (e: Entity) => o.bodies().find((b) => b.entity === e)
  const screen = render.fx
  /** Swings under way, and how many of their parts have been drawn. */
  const live = new Map<Entity, { run: AttackRun; drawn: Set<number>; charge: Effect | null }>()

  /** Draw one part of an attack as it begins to hit. */
  const draw = (e: Entity, run: AttackRun, v: Volume) => {
    const { move } = run
    const t = world.get(e, Transform)
    const m = world.get(e, Motor)
    const f = world.get(e, Fighter)
    if (!t || !m) return
    const heavy = clamp((move.hit.poise - 8) / 28, 0, 1)
    const from = v.frames?.[0] ?? 0
    const to = v.frames?.[1] ?? move.active
    const strike = (to - from) / 60 / (f?.tempo ?? 1)
    const facing = yawToDir(m.yaw, dir)
    const palette = paletteOf(e)
    const place = at.copy(t.viewPosition)
    const drawArc = (a: ArcVolume) => {
      place.addScaledVector(facing, a.forward).y += a.height
      vfx.play('swing', {
        at: place,
        dir: facing,
        palette,
        quiet: true,
        attach: e,
        offset: [facing.x * a.forward, a.height, facing.z * a.forward],
        params: {
          arc: Math.abs(a.to - a.from),
          roll: -a.tilt,
          turn: ((a.from + a.to) / 2) * DEG,
          flip: a.to > a.from ? 1 : 0,
          radius: a.reach * 0.94,
          strike,
          heavy,
        },
      })
    }
    const drawThrust = (a: ThrustVolume) => {
      const [s, p] = [a.side * DEG, a.pitch * DEG]
      const d = facing.clone().applyAxisAngle(UP, s).multiplyScalar(Math.cos(p)).setY(Math.sin(p))
      place.addScaledVector(facing, a.forward).y += a.height
      vfx.play('lunge', {
        at: place,
        dir: d,
        palette,
        quiet: true,
        attach: e,
        offset: [facing.x * a.forward, a.height, facing.z * a.forward],
        params: { radius: a.reach, strike, heavy },
      })
    }
    if (v.kind === 'arc') drawArc(v)
    else if (v.kind === 'thrust') drawThrust(v)
    else if (v.kind === 'burst') {
      place.addScaledVector(facing, v.forward).y = t.position.y + 0.02
      vfx.play('slam', { at: place, palette: 'physical', scale: clamp(v.radius / 2.6, 0.7, 1.7), quiet: true })
      screen.radialBlur(0.22, 0.25, place)
    }
  }

  game.system('update', Order.update.vfx - 5, 'combat-fx', () => {
    world.each([Fighter, Transform], (e, f) => {
      const run = f.attack
      let s = live.get(e)
      if (!run) {
        if (s) {
          s.charge?.stop(0.1)
          live.delete(e)
        }
        return
      }
      if (s?.run !== run) {
        s?.charge?.stop(0.1)
        s = { run, drawn: new Set(), charge: null }
        live.set(e, s)
      }
      const { move } = run
      move.volumes.forEach((v, i) => {
        if (s.drawn.has(i) || run.frame < move.windup + (v.frames?.[0] ?? 0) - 0.01) return
        // A plunge meets the ground when the ground arrives, not on a set frame.
        if (v.kind === 'burst' && move.plunge && !run.landed) return
        s.drawn.add(i)
        draw(e, run, v)
      })
    })
    for (const [e, s] of live)
      if (!world.exists(e)) {
        s.charge?.stop()
        live.delete(e)
      }
  })

  const powerOf = (h: HitEvent) => clamp((h.spec.poise - 6) / 34 + (h.critical ? 0.3 : 0) + (h.result === 'killed' ? 0.2 : 0), 0.12, 1.2)

  events.on('combat:hit', (h) => {
    const palette = paletteOf(h.attacker)
    if (h.result === 'hit' || h.result === 'killed') {
      const power = powerOf(h)
      vfx.play('blow', { at: h.at, dir: h.direction, palette, quiet: true, params: { power } })
      if (power > 0.75) {
        screen.chroma(0.5 + power * 0.4, 0.22)
        screen.radialBlur(0.16 + power * 0.14, 0.24, h.at)
      }
      if (h.critical && power > 0.9) screen.impactFrame(0.05)
    } else if (h.result === 'blocked') vfx.play('block', { at: h.at, dir: at.copy(h.direction).negate(), quiet: true, scale: 0.75 })
    else if (h.result === 'parried') {
      vfx.play('parry', { at: h.at, dir: at.copy(h.direction).negate(), quiet: true, scale: 0.85 })
      screen.chroma(0.8, 0.25)
      screen.radialBlur(0.24, 0.26, h.at)
    }
  })

  events.on('combat:reaction', (r) => {
    const t = world.get(r.entity, Transform)
    if (!t) return
    const p = at.copy(t.position)
    if (r.kind === 'wallsplat') {
      const back = dir.copy(r.direction).setY(0).normalize()
      p.addScaledVector(back, 0.36).y += 0.95
      vfx.play('splat', { at: p, normal: back.clone().negate(), quiet: true })
    } else if (r.kind === 'down') vfx.play('dust-land', { at: p, scale: 0.85, quiet: true })
    else if (r.kind === 'guardbreak')
      vfx.play('guard-break', { at: p.setY(p.y + 1.15), dir: dir.copy(r.direction).negate(), quiet: true, scale: 0.9 })
  })

  events.on('combat:clang', (c) => {
    const hard = /iron|steel|metal|bronze|gold/.test(c.surface)
    const wood = /wood|plank|bark|straw/.test(c.surface)
    vfx.play(hard ? 'hit-metal' : wood ? 'hit-wood' : 'hit-stone', { at: c.at, normal: c.normal, scale: 0.7, quiet: true })
  })

  events.on('combat:charge', (c) => {
    const s = live.get(c.entity)
    const palette = paletteOf(c.entity)
    if (c.holding && s && !s.charge)
      s.charge = vfx.play('charge-up', {
        at: world.need(c.entity, Transform).viewPosition,
        attach: c.entity,
        offset: [0, 1.15, 0],
        palette,
        scale: 0.55,
        quiet: true,
      })
    if (!c.holding) s?.charge?.stop(0.12)
    else if (c.level >= 0)
      vfx.play('charge-ready', {
        at: world.need(c.entity, Transform).viewPosition,
        attach: c.entity,
        offset: [0, 1.3, 0],
        palette,
        quiet: true,
      })
  })

  events.on('combat:perfectDodge', (d) => {
    const t = world.need(d.entity, Transform)
    const fx = vfx.play('dodge', {
      at: at.copy(t.viewPosition).setY(t.viewPosition.y + 1),
      dir: world.need(d.entity, Motor).velocity,
      palette: 'arcane',
      quiet: true,
    })
    const body = bodyOf(d.entity)
    if (body)
      for (let i = 0; i < 4; i++)
        fx.at(i * 0.05, (f) => afterimage(f, body.person.rig.object, { palette: 'arcane', seconds: 0.5, glow: 0.8 }))
    screen.chroma(0.9, 0.5)
  })

  events.on('move', (m) => {
    if (m.kind === 'step' && m.speed > 4.5) vfx.play('dust-step', { at: m.at, quiet: true })
    else if (m.kind === 'jump') vfx.play('dust-jump', { at: m.at, quiet: true, scale: 0.8 })
    else if (m.kind === 'land' && m.speed > 5) vfx.play('dust-land', { at: m.at, quiet: true, scale: clamp(m.speed / 14, 0.5, 1.3) })
    else if (m.kind === 'slide') vfx.play('dust-slide', { at: m.at, attach: m.entity, seconds: 0.5, quiet: true })
    else if (m.kind === 'dodge' || m.kind === 'dash') {
      // A kick of dust and two fading images along the way. The full swirl is saved for a perfect one.
      const fx = vfx.play('dust-jump', { at: m.at, quiet: true })
      const body = bodyOf(m.entity)
      if (body)
        for (const when of [0.03, 0.075])
          fx.at(when, (f) => afterimage(f, body.person.rig.object, { palette: paletteOf(m.entity), seconds: 0.22, glow: 0.4 }))
    }
  })

  const fade = o.fade ?? 2.6
  if (fade > 0)
    events.on('combat:death', ({ entity }) => {
      game.timeline.after(fade, () => {
        const body = bodyOf(entity)
        const t = world.exists(entity) ? world.get(entity, Transform) : undefined
        if (!body || !t || !world.get(entity, Combatant)?.dead) return
        vfx
          .play('death-dissolve', { at: t.position, palette: 'embers', quiet: true, scale: 0.9 })
          .dissolve(body.person.rig.object, { seconds: 1.3, palette: 'fire', done: () => world.exists(entity) && world.destroy(entity) })
      })
    })

  // --- arrows and thrown things ---
  const arrow = makeModel(
    (b) => {
      b.cylinder(0.006, 0.74, { at: [0, -0.4, 0], surface: 'wood', segments: 6 }).lathe(
        [
          [0.013, 0.33],
          [0.009, 0.36],
          [0, 0.42],
        ],
        { surface: 'steel', segments: 5 },
      )
      for (let i = 0; i < 3; i++)
        b.group(
          { turn: (i * Math.PI * 2) / 3 },
          () => void b.box([0.002, 0.15, 0.032], { at: [0, -0.32, 0.02], surface: 'linen', tint: '#c9503a' }),
        )
    },
    { seed: 1, collide: 'none', lods: false, ground: false },
  )
  const shots = new Map<Entity, { mesh: THREE.Object3D; trail: Effect }>()
  events.on('combat:shot', (s) => {
    const mesh = game.service('surfaces').mesh(arrow)
    mesh.scale.setScalar(1.25)
    render.add(mesh)
    shots.set(s.entity, { mesh, trail: vfx.play('wind-trail', { at: s.at, dir: s.velocity, attach: s.entity, scale: 0.35, quiet: true }) })
  })
  events.on('combat:shotEnd', (s) => {
    shots.get(s.entity)?.trail.stop(0.2)
    if (s.result === 'world') vfx.play('hit-stone', { at: s.at, normal: s.normal, scale: 0.4, quiet: true })
  })
  game.system('update', Order.update.anim + 1, 'arrows', () => {
    for (const [e, s] of shots) {
      const t = world.exists(e) ? world.get(e, Transform) : undefined
      if (!t) {
        s.mesh.removeFromParent()
        s.trail.stop(0.2)
        shots.delete(e)
        continue
      }
      s.mesh.position.copy(t.viewPosition)
      // The model points along +Y, and flight is along -Z.
      s.mesh.quaternion.copy(t.quaternion).multiply(TIP)
    }
  })
}
const TIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)

/**
 * `fx.ghost`, for bodies that have already been drawn. Drawing pads a
 * skeleton's bone matrices to fill a texture, and a new ghost has no room for
 * the padding, so it is hidden while the copy is made.
 */
function afterimage(fx: Pick<Effect, 'ghost'>, body: THREE.Object3D, o: Parameters<Effect['ghost']>[1]) {
  const padded: [THREE.Skeleton, Float32Array][] = []
  body.traverse((x) => {
    const { skeleton } = x as THREE.SkinnedMesh
    const all = skeleton?.boneMatrices as Float32Array | undefined
    if (!all || all.length <= skeleton.bones.length * 16) return
    padded.push([skeleton, all])
    skeleton.boneMatrices = all.subarray(0, skeleton.bones.length * 16)
  })
  fx.ghost(body, o)
  for (const [skeleton, all] of padded) skeleton.boneMatrices = all
}
