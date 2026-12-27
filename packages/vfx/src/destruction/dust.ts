import { type Game, hash01, saturate } from '@gf/core'
import type { Cluster, DestructionService, StructureMaterial, StructureNode } from '@gf/physics'
import { Quaternion, Vector3 } from 'three'
import type { Effect } from '../effect.ts'
import { ash, chips, embers, glints, shards, smoke, sparks, stones } from '../library/particles.ts'
import type { Palette } from '../palette.ts'
import { defineParticles, type ParticleDef } from '../particle-def.ts'
import type { EmitFrame, EmitOverrides } from '../particles.ts'
import type { VfxService } from '../service.ts'

// Dust takes its color from what broke. These are darker than the effects library's, because a building makes a lot of it.
const palettes: Record<string, Palette> = {
  rubble: { core: '#e3d9c9', hot: '#c6baa7', main: '#9d907c', deep: '#695e50', edge: '#29241e', gain: 0.6 },
  brick: { core: '#ecd3c5', hot: '#cc9f89', main: '#9c6850', deep: '#643d2e', edge: '#25130d', gain: 0.6 },
  straw: { core: '#fbeec9', hot: '#dcc086', main: '#af8f52', deep: '#70562a', edge: '#2b1f0d', gain: 0.6 },
  plaster: { core: '#fbf8f2', hot: '#e4dccf', main: '#c2b7a5', deep: '#8b8071', edge: '#3a342d', gain: 0.65 },
  glass: { core: '#ffffff', hot: '#e8fbff', main: '#b4dbe6', deep: '#5f8f9f', edge: '#16303a', gain: 0.9 },
}

/** Dust torn loose by a break or a landing. It bursts out, hangs, and drifts off. */
const plume = defineParticles({
  id: 'rubble-plume',
  kind: 'soft',
  // Even in every direction, since each cloud starts at its own angle. The fog bank's streaks would stand on end.
  sprite: 'dust',
  life: [1.7, 4],
  size: [1.3, 2.9],
  shape: { kind: 'sphere', radius: 0.5 },
  aim: 'out',
  cone: 40,
  speed: [0.5, 3.2],
  drag: 2.4,
  gravity: -0.01,
  wind: 0.5,
  turbulence: { amount: 0.35, size: 2.6, speed: 0.35 },
  sizeOver: [
    [0, 0.3],
    [0.18, 1, 'quadOut'],
    [1, 1.8],
  ],
  alphaOver: [
    [0, 0],
    [0.07, 0.5],
    [0.35, 0.3],
    [1, 0],
  ],
  heatOver: 0.36,
  falloff: 0.3,
  glow: 0,
  lit: 1,
  cover: 0.9,
  palette: 'rubble',
  spin: [-0.08, 0.08],
  soft: 1.1,
})
/** The front of a cloud that rolls out from something huge. */
const front = defineParticles({
  ...plume,
  id: 'rubble-front',
  life: [2.6, 5.4],
  size: [2.4, 4.8],
  shape: { kind: 'disc', radius: 1, inner: 0.55 },
  aim: 'out',
  cone: 14,
  speed: [2.5, 7.5],
  drag: 1.3,
  turbulence: { amount: 0.6, size: 4, speed: 0.3 },
  sizeOver: [
    [0, 0.35],
    [0.25, 1, 'quadOut'],
    [1, 1.7],
  ],
  alphaOver: [
    [0, 0],
    [0.06, 0.5],
    [0.4, 0.3],
    [1, 0],
  ],
  soft: 1.6,
  priority: 2,
})
/** Dust that streams off a falling mass and marks its path through the air. */
const shed = defineParticles({
  ...plume,
  id: 'rubble-shed',
  life: [1.1, 2.6],
  size: [0.8, 1.7],
  speed: [0.1, 0.8],
  alphaOver: [
    [0, 0],
    [0.12, 0.3],
    [1, 0],
  ],
  priority: 0,
})
/** Grains that run out of a joint before it goes. */
const trickle = defineParticles({
  ...plume,
  id: 'rubble-trickle',
  life: [0.7, 1.4],
  size: [0.25, 0.7],
  shape: { kind: 'sphere', radius: 0.4 },
  aim: 'random',
  speed: [0.1, 0.6],
  drag: 0.7,
  gravity: 0.32,
  wind: 0.3,
  sizeOver: [
    [0, 0.4],
    [1, 1.6],
  ],
  alphaOver: [
    [0, 0],
    [0.1, 0.6],
    [1, 0],
  ],
  soft: 0.3,
})
/** Loose straw and scraps of cloth that flutter down after everything else. */
const wisp = defineParticles({
  id: 'rubble-straw',
  kind: 'soft',
  sprite: 'spark',
  facing: 'tumble',
  life: [1.4, 3.6],
  size: [0.06, 0.26],
  shape: { kind: 'sphere', radius: 0.5 },
  aim: 'up',
  cone: 80,
  speed: [1, 6],
  drag: 2.4,
  gravity: 0.13,
  wind: 0.9,
  turbulence: { amount: 0.5, size: 1.2, speed: 0.8 },
  glow: 0,
  lit: 1,
  cover: 1,
  crisp: 0.9,
  palette: 'straw',
  spin: [-1.6, 1.6],
  sizeOver: [
    [0, 1],
    [0.85, 1],
    [1, 0],
  ],
  ground: 'stop',
})

/** What comes off each material when it breaks. */
interface Crumbs {
  bits: ParticleDef
  /** Palette of the bits, and of the dust. */
  color: string
  dust: string
  /** How dusty it is, 0..1. */
  haze: number
}
const crumbs: Record<StructureMaterial, Crumbs> = {
  stone: { bits: stones, color: 'stone', dust: 'rubble', haze: 1 },
  brick: { bits: stones, color: 'brick', dust: 'brick', haze: 1 },
  wood: { bits: chips, color: 'wood', dust: 'rubble', haze: 0.35 },
  thatch: { bits: wisp, color: 'straw', dust: 'straw', haze: 0.55 },
  plaster: { bits: stones, color: 'plaster', dust: 'plaster', haze: 1.3 },
  tile: { bits: chips, color: 'brick', dust: 'brick', haze: 0.4 },
  metal: { bits: sparks, color: 'steel', dust: 'rubble', haze: 0.1 },
  glass: { bits: shards, color: 'glass', dust: 'glass', haze: 0.05 },
  ice: { bits: shards, color: 'frost', dust: 'snow', haze: 0.5 },
  earth: { bits: stones, color: 'mud', dust: 'mud', haze: 1 },
  cloth: { bits: wisp, color: 'dust', dust: 'rubble', haze: 0.2 },
}

/** One thing to show. The strongest go first, and the rest are dropped when a frame has too many. */
interface Puff {
  kind: 'break' | 'hit' | 'bits'
  force: number
  at: Vector3
  /** Velocity of bits, or the surface something landed on. */
  way: Vector3
  size: number
  count: number
  speed: number
  material: StructureMaterial
}

const DOORS = { open: 'door/open', closed: 'door/close', forced: 'door/slam', stuck: 'door/locked' } as const
const UP = new Vector3(0, 1, 0)
const LEVEL = new Quaternion()
/** Fires with real flames at once. The rest of what burns only glows and smokes. */
const MAX_FIRES = 14

/**
 * Dust, splinters, and flames for everything that breaks. It reads events and
 * decides nothing, so a game can leave it out and do its own. Sounds for the
 * events of `destruction` come from the rules in `@gf/audio`; this adds only
 * those that have no rule.
 */
export class Dust {
  private readonly game: Game
  private readonly destruction: DestructionService
  private readonly queue: Puff[] = []
  private readonly fires = new Map<StructureNode, Effect>()
  private readonly heard = new Map<string, number>()
  private readonly frame: EmitFrame = { position: new Vector3(), quaternion: new Quaternion(), scale: 1, pace: 1, floor: 0, slot: 0 }
  private readonly push = new Vector3()
  private readonly over: EmitOverrides = { push: this.push }
  private time = 0
  private trail = 0
  private look = 0
  private rolls = 0
  private nextRoll = 0

  constructor(game: Game, destruction: DestructionService) {
    this.game = game
    this.destruction = destruction
    const vfx = game.maybe('vfx')
    if (vfx) for (const [name, p] of Object.entries(palettes)) if (!vfx.palettes.has(name)) vfx.palettes.define(name, p)
    const { events } = game
    events.on('structure:break', (e) => {
      this.queue.push({
        kind: 'break',
        force: e.energy,
        at: e.at,
        way: new Vector3(),
        size: Math.min(4, 0.4 + Math.cbrt(e.mass / 900)),
        count: e.count,
        speed: 0,
        material: e.material,
      })
    })
    events.on('debris:hit', (e) => {
      this.queue.push({
        kind: 'hit',
        force: 0.5 * e.mass * e.speed * e.speed,
        at: e.at,
        way: e.normal,
        size: e.size,
        count: 1,
        speed: e.speed,
        material: e.material,
      })
    })
    events.on('debris:bits', (e) => {
      this.queue.push({
        kind: 'bits',
        force: e.volume * 4e5 + e.count * 100,
        at: e.at,
        way: e.velocity,
        size: e.spread,
        count: e.count,
        speed: 0,
        material: e.material,
      })
    })
    events.on('structure:strain', (e) => {
      const c = crumbs[e.material]
      this.emit(trickle, 7, e.at, 1.4, { palette: c.dust, spread: 2 })
      this.emit(c.bits, 3, e.at, 0.8, { palette: c.color, speed: 0.12, aim: 'random' })
    })
    events.on('structure:ruined', (e) => {
      const { reach, position, plan } = e.structure
      if (reach > 2) this.roll(position, reach * 0.8, crumbs[plan.pieces[0].material])
    })
    events.on('structure:mend', (e) => {
      this.emit(glints, 3, e.at, Math.max(0.5, e.size), { palette: 'gold' })
    })
    events.on('structure:repair', (e) => {
      if (!e.done) this.say('magic/resume', e.structure.middle, 0.8, 1)
    })
    // Ropes, doors, and what falls in the water.
    events.on('rope:part', (e) => {
      const chain = e.rope.kind === 'chain'
      this.emit(chain ? sparks : wisp, chain ? 6 : 9, e.at, 0.5, { palette: chain ? 'steel' : 'straw', speed: 0.5 })
      this.say(chain ? 'break/metal' : 'break/cloth', e.at, 0.8, 0.05)
    })
    events.on('joint:break', (e) => {
      this.emit(chips, 5, e.at, 0.7, { palette: 'wood', speed: 0.6 })
      this.say('break/wood', e.at, Math.min(1, 0.3 + e.load / 8e4), 0.06)
    })
    events.on('door:move', (e) => {
      this.say(DOORS[e.to], e.at, e.to === 'forced' ? 1 : 0.7, 0.1)
      if (e.to === 'forced') this.emit(chips, 10, e.at, 0.9, { palette: 'wood' })
    })
    events.on('water:splash', (e) => {
      const big = e.speed * e.size > 3
      this.vfx?.play(big ? 'impact-water' : 'hit-water', { at: e.at, scale: Math.min(2.2, 0.3 + e.size * 1.1), quiet: true })
      this.say(big ? 'move/splash-big' : 'move/splash', e.at, Math.min(1, 0.2 + e.speed * 0.08), 0.08, Math.max(0.7, 1.25 - e.size * 0.4))
    })
  }

  private get vfx(): VfxService | undefined {
    return this.game.maybe('vfx')
  }

  /** Play a sound, unless the same one just played. */
  private say(name: string, at: Vector3, volume: number, gap: number, pitch = 1) {
    this.rolls++
    if (this.time - (this.heard.get(name) ?? -9) < gap) return
    this.heard.set(name, this.time)
    this.game.events.emit('sound', { name, at: at.clone(), volume, pitch })
  }

  private emit(def: ParticleDef, count: number, at: Vector3, scale: number, o: EmitOverrides & { up?: Vector3; pace?: number } = {}) {
    const { vfx } = this
    if (!vfx) return
    const f = this.frame
    f.position.copy(at)
    f.quaternion.copy(o.up ? f.quaternion.setFromUnitVectors(UP, o.up) : LEVEL)
    f.scale = scale
    f.pace = o.pace ?? 1
    f.floor = vfx.gpu ? vfx.groundAt(at.x, at.z, at.y) : 0
    const { over } = this
    over.size = o.size
    over.speed = o.speed
    over.life = o.life
    over.strength = o.strength
    over.spread = o.spread
    over.palette = o.palette
    over.shape = o.shape
    over.aim = o.aim
    if (o.push) this.push.copy(o.push)
    else this.push.set(0, 0, 0)
    vfx.emit(null, def, count, f, over)
  }

  update(dt: number, alpha: number) {
    this.time += dt
    if (this.queue.length) this.show()
    if (!this.vfx) return
    this.trail += dt
    if (this.trail > 0.045) {
      this.trail = 0
      this.streams()
    }
    this.burn(dt, alpha)
  }

  // --- blows and landings ---

  private show() {
    const { queue } = this
    if (this.vfx?.gpu) {
      queue.sort((a, b) => b.force - a.force)
      let left = 22
      for (const p of queue) {
        if (left-- <= 0) break
        if (p.kind === 'hit') this.landed(p)
        else if (p.kind === 'bits') this.bits(p)
        else this.broke(p)
      }
    }
    queue.length = 0
  }

  private broke(p: Puff) {
    const c = crumbs[p.material]
    const k = Math.min(1, p.force / 1.2e5)
    this.emit(plume, (3 + 8 * k) * c.haze, p.at, 0.6 + p.size * 0.4, { palette: c.dust, speed: 0.8 + k, spread: 1.4, pace: 1.15 })
    this.emit(c.bits, 5 + 16 * k, p.at, 0.9 + p.size * 0.25, { palette: c.color, speed: 0.6 + k * 0.7, spread: 1.6, aim: 'out' })
  }

  private landed(p: Puff) {
    const c = crumbs[p.material]
    const k = saturate(p.force / 6e4)
    if (p.force < 150) return
    const wide = Math.min(2.6, 0.35 + p.size * 0.9)
    // Dust squeezed out from underneath runs along the ground.
    this.emit(plume, (1 + 6 * k) * (0.3 + 0.7 * c.haze), p.at, 0.3 + 0.6 * wide, {
      palette: c.dust,
      up: p.way,
      shape: SPLAT,
      speed: 0.5 + Math.min(2, p.speed * 0.11),
      size: 0.75,
      pace: 1 + k * 0.4,
      life: 0.8 + k * 0.5,
    })
    if (p.force > 1200)
      this.emit(c.bits, 2 + 9 * k, p.at, 0.6 + 0.5 * wide, { palette: c.color, up: p.way, speed: 0.3 + Math.min(0.8, p.speed * 0.05) })
    if (p.force > 9e4) this.roll(p.at, Math.min(4, 0.8 + p.size), c)
    if (p.force > 4000 && p.way.y > 0.6) this.vfx?.paint(p.at, wide * 1.1, { press: 0.6 * k, push: 'out' })
  }

  private bits(p: Puff) {
    const c = crumbs[p.material]
    const spread = Math.max(0.4, p.size * 1.6)
    this.emit(c.bits, p.count * 1.6, p.at, 1, {
      palette: c.color,
      push: v.copy(p.way).multiplyScalar(0.8),
      spread,
      speed: 0.42,
      aim: 'out',
      size: 0.7 + Math.min(0.9, p.size),
    })
    this.emit(plume, (1 + Math.min(3, p.count * 0.2)) * c.haze, p.at, 0.4 + Math.min(1, p.size * 0.8), {
      palette: c.dust,
      push: v.copy(p.way).multiplyScalar(0.35),
      speed: 0.6,
    })
  }

  /** Dust that rolls out along the ground from under something huge. `r` is how wide that is, in meters. */
  private roll(at: Vector3, r: number, c: Crumbs) {
    // A few at a time read as one cloud. More would only hide the wreck.
    if (c.haze < 0.3 || this.time < this.nextRoll) return
    this.nextRoll = this.time + 0.22
    this.emit(front, (9 + r * 3.2) * c.haze, at, 0.45 + r * 0.13, { palette: c.dust, spread: r / (0.45 + r * 0.13), speed: 0.6 + r * 0.1 })
  }

  /** Falling masses trail dust, the heavy fast ones most. */
  private streams() {
    let left = 12
    for (const c of this.destruction.clusters) {
      if (left <= 0) break
      const speed = c.velocity.length()
      if (c.mass < 120 || speed < 3.2 || c.field) continue
      const want = Math.min(1, (speed / 14) * Math.min(1, c.mass / 1500))
      if (hash01(++this.rolls, 11) > want) continue
      left--
      const m = c.nodes[Math.floor(hash01(this.rolls, 12) * c.nodes.length)]
      const { dust, haze } = crumbs[m.material]
      if (hash01(this.rolls, 13) > haze) continue
      this.emit(shed, 1, m.position, Math.min(2.2, 0.6 + m.radius), { palette: dust, push: v.copy(c.velocity).multiplyScalar(0.3) })
    }
  }

  // --- fire ---

  private burn(dt: number, alpha: number) {
    const { burning } = this.destruction
    if (!burning.size && !this.fires.size) return
    this.look += dt
    if (this.look > 0.15) {
      this.look = 0
      for (const [n, fx] of this.fires) {
        if (n.burning > 0 && burning.has(n)) continue
        fx.stop(0.7)
        this.fires.delete(n)
      }
      for (const n of burning) {
        if (this.fires.size >= MAX_FIRES) break
        if (this.fires.has(n) || this.crowded(n)) continue
        this.kindle(n)
      }
    }
    for (const [n, fx] of this.fires) {
      const c = n.cluster as Cluster | null
      if (c && n.state === 'moving') v.lerpVectors(c.lastPosition, c.position, alpha).add(w.copy(n.local).applyQuaternion(c.quaternion))
      else v.copy(n.position)
      v.y += n.radius * 0.15
      fx.move(v)
    }
  }

  private crowded(n: StructureNode): boolean {
    for (const m of this.fires.keys()) if (m.position.distanceToSquared(n.position) < 0.7) return true
    return false
  }

  private kindle(n: StructureNode) {
    const { vfx } = this
    if (!vfx) return
    const r = Math.min(1.1, Math.max(0.25, n.radius * 0.75))
    const fx = vfx.spawn({ at: n.position, palette: 'fire', seconds: Number.POSITIVE_INFINITY, quiet: true })
    fx.flames({
      count: Math.round(4 + r * 6),
      radius: r * 0.8,
      height: [
        [0, 0],
        [0.3, r * 1.5, 'backOut'],
        [0.6, r * 1.3],
        [1, 0, 'quadIn'],
      ],
      ground: false,
    })
      .stream(embers, 5, undefined, { size: 0.8, speed: 0.7, spread: 2 })
      .stream(smoke, 1.6, undefined, { at: [0, r, 0], size: 0.8 + r * 0.8 })
      .stream(ash, 2, undefined, { spread: 2 })
    if (this.fires.size < 4) fx.light({ at: [0, 0.6, 0], bright: 0.8, reach: 7, flicker: 0.5, priority: 0 })
    this.fires.set(n, fx)
    this.say('fire/ignite', n.position, 0.5, 0.4)
  }

  clear() {
    for (const fx of this.fires.values()) fx.stop(0.2)
    this.fires.clear()
    this.queue.length = 0
  }
}

const v = new Vector3()
const w = new Vector3()
const SPLAT = { kind: 'disc', radius: 0.7, inner: 0.2 } as const
