import { type ArcVolume, type AttackRun, Fighter, type HitEvent, Projectile, type ThrustVolume, type Volume } from '@gf/combat'
import { clamp, DEG, type Element, type Entity, type Game, Order, Player, Transform, tune, yawToDir } from '@gf/core'
import { Motor } from '@gf/movement'
import { makeModel } from '@gf/procgen'
import type { Effect } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { blow, lunge, slam, splat, swing } from './blades.ts'

export const combatFeelTuning = tune('kit.combat', {
  /** Afterimages left by a dash or dodge. 0 leaves none. */
  images: 2,
  /** Afterimages left by a perfect dodge. */
  perfectImages: 4,
  /** Blows stronger than this blur the screen and split its colors, 0..1.2. */
  strong: 0.75,
})

export interface CombatFeel {
  /** Colors of someone's trails and sparks, as a palette id from @gf/vfx. */
  palette?(e: Entity): string
  /** What is drawn for someone, for afterimages. By default the character @gf/anim gave them. */
  body?(e: Entity): THREE.Object3D | undefined
}

const at = new THREE.Vector3()
const dir = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

/**
 * What a fight looks like. The rules only announce what happens; this draws
 * it: blades leave trails exactly where they can hit, blows throw sparks the
 * way they travel, and the screen answers the big ones.
 */
export function combatFeel(game: Game, o: CombatFeel = {}): void {
  const vfx = game.service('vfx')
  const render = game.service('render')
  const { world, events } = game
  vfx.define(swing, lunge, blow, splat, slam)
  // The hero's steel is cool and an enemy's is hot, so a glance tells a threat from a hit.
  vfx.palettes.define('hero-steel', { core: '#ffffff', hot: '#eef7ff', main: '#a5d0ff', deep: '#4a74dc', edge: '#0a1232' })
  vfx.palettes.define('threat', { core: '#fff6ea', hot: '#ffb98a', main: '#ff5c2c', deep: '#b01a1e', edge: '#23060a' })

  const side = (e: Entity) => {
    const me = world.first(Player)
    if (e === me) return 'hero-steel'
    return me !== undefined && game.maybe('combat')?.hostile(e, me) ? 'threat' : 'blade'
  }
  /** Fire looks like fire, whoever swings it. */
  const paletteOf = (e: Entity | null, element: Element) =>
    element !== 'physical' ? element : e === null ? 'steel' : (o.palette?.(e) ?? side(e))
  const bodyOf = o.body ?? ((e: Entity) => game.maybe('anim')?.of(e)?.object)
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
    const palette = paletteOf(e, move.hit.element)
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
      vfx.play('slam', {
        at: place,
        palette: move.hit.element === 'physical' ? 'physical' : move.hit.element,
        scale: clamp(v.radius / 2.6, 0.7, 1.7),
        quiet: true,
      })
      screen.radialBlur(0.22, 0.25, place)
    }
  }

  game.system('update', Order.update.vfx - 5, 'kit:combat-feel', () => {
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
    if (h.result === 'hit' || h.result === 'killed') {
      // Spells draw their own.
      if (h.spec.tags.includes('spell') || h.spec.tags.includes('cost')) return
      const power = powerOf(h)
      vfx.play('blow', { at: h.at, dir: h.direction, palette: paletteOf(h.attacker, h.spec.element), quiet: true, params: { power } })
      if (power > combatFeelTuning.strong) {
        screen.chroma(0.4 + power * 0.3, 0.22)
        // Enough to feel the push. More would smear the pose that hit stop holds for the eye.
        screen.radialBlur(0.05 + power * 0.06, 0.24, h.at)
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
    const palette = paletteOf(c.entity, 'physical')
    const from = world.get(c.entity, Transform)?.viewPosition
    if (c.holding && s && !s.charge && from)
      s.charge = vfx.play('charge-up', { at: from, attach: c.entity, offset: [0, 1.15, 0], palette, scale: 0.55, quiet: true })
    if (!c.holding) s?.charge?.stop(0.12)
    else if (c.level >= 0 && from) vfx.play('charge-ready', { at: from, attach: c.entity, offset: [0, 1.3, 0], palette, quiet: true })
  })

  // --- speed leaves its picture behind ---

  /** Copies of someone along the way they're going. */
  const images = (e: Entity, count: number, every: number, look: { palette: string; seconds: number; glow: number }) => {
    const body = bodyOf(e)
    const from = world.get(e, Transform)?.viewPosition
    if (!body || !from || count <= 0) return
    const fx = vfx.spawn({ at: from, seconds: count * every + 0.05, quiet: true })
    for (let i = 0; i < count; i++) fx.at(0.03 + i * every, (f) => f.ghost(body, look))
  }
  events.on('combat:perfectDodge', (d) => {
    images(d.entity, combatFeelTuning.perfectImages, 0.05, { palette: 'arcane', seconds: 0.5, glow: 0.8 })
    screen.chroma(0.9, 0.5)
  })
  events.on('move', (m) => {
    if (m.kind !== 'dodge' && m.kind !== 'dash') return
    images(m.entity, combatFeelTuning.images, 0.045, { palette: paletteOf(m.entity, 'physical'), seconds: 0.22, glow: 0.4 })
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
  const shots = new Map<Entity, { mesh: THREE.Object3D; trail: Effect | null }>()
  // The AI's view gives every shot it knows a trail of its own.
  const trailed = game.maybe('ai:view') !== undefined
  events.on('combat:shot', (s) => {
    if (!/arrow/.test(world.get(s.entity, Projectile)?.def.look ?? '')) return
    const mesh = game.service('surfaces').mesh(arrow)
    mesh.scale.setScalar(1.25)
    render.add(mesh)
    const trail = trailed ? null : vfx.play('wind-trail', { at: s.at, dir: s.velocity, attach: s.entity, scale: 0.35, quiet: true })
    shots.set(s.entity, { mesh, trail })
  })
  events.on('combat:shotEnd', (s) => {
    shots.get(s.entity)?.trail?.stop(0.2)
    if (s.result === 'world') vfx.play('hit-stone', { at: s.at, normal: s.normal, scale: 0.4, quiet: true })
  })
  game.system('update', Order.update.anim + 1, 'kit:arrows', () => {
    for (const [e, s] of shots) {
      const t = world.exists(e) ? world.get(e, Transform) : undefined
      if (!t) {
        s.mesh.removeFromParent()
        s.trail?.stop(0.2)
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
