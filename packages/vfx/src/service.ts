import { type Entity, type Game, type GameModule, hash01, Order, Rng, Transform } from '@gf/core'
import { Layer } from '@gf/physics'
import type { GroundField, RenderService } from '@gf/render'
import { windAtCpu } from '@gf/render'
import { type Object3D, Quaternion, Vector3 } from 'three'
import { Batch } from './batch.ts'
import { Distortion, distort } from './distortion.ts'
import { Effect, type EffectDef } from './effect.ts'
import { Dissolver, Ghosts } from './ghosts.ts'
import { bakeGlyphs } from './glyphs.ts'
import { effectLibrary } from './library/index.ts'
import { LightPool } from './lights.ts'
import { Mood } from './mood.ts'
import { Shade } from './nodes.ts'
import { PaletteTable } from './palette.ts'
import type { ParticleDef } from './particle-def.ts'
import { type EmitFrame, type EmitOverrides, launch, maxLife, moreAt, ParticleSystem } from './particles.ts'
import type { EffectOptions } from './playback.ts'
import { type ReactionOptions, Reactions } from './reactions.ts'
import { RuneTable } from './runes.ts'
import type { ShapeKind, ShapePlace, StripKind } from './shape.ts'
import { decal, shapeKinds } from './shapes/index.ts'
import { runeInputs } from './shapes/rune.ts'
import { bakeSprites } from './sprites.ts'
import { Strips } from './strips.ts'
import { WeatherShow } from './weather.ts'

declare module '@gf/core' {
  interface ServiceMap {
    vfx: VfxService
  }
}

/** Clocks restart this often, so shader time keeps its precision in long sessions. */
const CLOCK_SPAN = 600

const v = new Vector3()
const place = {
  position: new Vector3(),
  quaternion: new Quaternion(),
  scale: 1,
  camera: new Vector3(),
  pixel: 0,
  row: 0,
  glow: 1,
  alpha: 1,
} as ShapePlace
const isStrip = (k: object): k is StripKind<any> => 'draw' in k

/** Everything that exists only when there's a screen to draw on. */
export class VfxGpu {
  readonly render: RenderService
  readonly shade: Shade
  readonly particles: ParticleSystem
  readonly batches = new Map<ShapeKind<any>, Batch>()
  readonly strips: Strips
  readonly lights: LightPool
  readonly distortion: Distortion
  readonly ghosts: Ghosts
  readonly dissolver: Dissolver
  readonly mood: Mood
  /** Drawn frames left in which every material stays visible, so that all shaders compile before the first cast. */
  warming = 2

  constructor(render: RenderService, palettes: PaletteTable, runes: RuneTable) {
    this.render = render
    const inputs = runeInputs(runes.data, bakeGlyphs())
    runes.onChange = () => {
      inputs.attr.needsUpdate = true
    }
    const q = render.quality
    const lamps = { low: 2, medium: 3, high: 4, ultra: 8 }[q.name] ?? 3
    this.shade = new Shade(render.environment, palettes, inputs, lamps)
    this.particles = new ParticleSystem(render.renderer, this.shade, bakeSprites(q.name === 'low' ? 64 : 96), q.maxParticles)
    for (const pool of Object.values(this.particles.pools)) render.scene.add(pool.mesh)
    for (const kind of shapeKinds) this.register(kind)
    this.strips = new Strips(this.shade)
    render.scene.add(this.strips.mesh)
    this.lights = new LightPool(render, lamps)
    this.distortion = new Distortion(render, this.shade)
    this.ghosts = new Ghosts(render.scene, this.shade, palettes)
    this.dissolver = new Dissolver(this.shade, palettes)
    this.mood = new Mood(render.environment)
  }

  /** Forces and solids that act on `swarm` particles. */
  get swarm() {
    return this.particles.swarm
  }

  /** Where a kind of shape is drawn. */
  batch(kind: ShapeKind<any>): Batch | null {
    return kind === distort ? this.distortion.batch : (this.batches.get(kind) ?? this.register(kind))
  }

  register(kind: ShapeKind<any>): Batch {
    const batch = new Batch({
      name: kind.name,
      capacity: kind.capacity,
      extra: kind.extra,
      order: kind.order,
      castShadow: kind.castShadow,
      receiveShadow: kind.receiveShadow,
      sorted: kind.sorted,
      build: (v) => kind.build(this.shade, v),
    })
    this.batches.set(kind, batch)
    this.render.scene.add(batch.mesh)
    return batch
  }

  dispose() {
    this.dissolver.clear()
    this.ghosts.dispose()
    this.mood.begin()
    this.mood.end()
    this.distortion.dispose()
    this.lights.dispose()
    this.strips.dispose()
    this.particles.dispose()
    for (const b of this.batches.values()) b.dispose()
    this.batches.clear()
  }
}

/**
 * Plays effects. `play` starts a named one, and `spawn` starts an empty one to
 * build by hand:
 *
 *   vfx.play('explosion', { at: hit.point, palette: 'frost', scale: 2 })
 *   const fx = vfx.spawn({ at, seconds: Infinity, palette: 'lightning' })
 *   fx.ring({ radius: [[0, 0], [1, 3, 'expoOut']], life: 0.5 })
 *
 * Works without a renderer, so rules that spawn effects can be tested in Node.
 */
export class VfxService {
  readonly game: Game
  readonly palettes = new PaletteTable()
  readonly runes = new RuneTable()
  readonly library = new Map<string, EffectDef>()
  readonly active: Effect[] = []
  /** Rain, snow, drifting leaves, and storms around the player. */
  readonly weather = new WeatherShow(this)
  gpu: VfxGpu | null = null
  /** Particle clock, in game seconds. */
  now = 0
  /** Multiplies every particle count. Set from quality. */
  density = 1
  private seeds = 0
  private readonly wind = new Vector3()
  /** Bursts waiting for the particles that set them off to finish. */
  private readonly later: Later[] = []
  private readonly spare: Later[] = []

  constructor(game: Game) {
    this.game = game
  }

  // --- playing ---

  /** Register named effects. A later one with the same id replaces the earlier one. */
  define(...defs: EffectDef[]) {
    for (const d of defs) this.library.set(d.id, d)
  }

  play(id: string, o: EffectOptions): Effect {
    const def = this.library.get(id)
    if (!def) throw new Error(`No effect named "${id}". Register it with vfx.define, or pick from: ${[...this.library.keys()].join(', ')}`)
    const fx = this.spawn({ palette: def.palette, seconds: def.seconds, frame: def.frame, ...o })
    def.build(fx)
    return fx
  }

  /** Start an empty effect to add shapes and particles to. */
  spawn(o: EffectOptions): Effect {
    const fx = new Effect(this, o)
    this.active.push(fx)
    return fx
  }

  /**
   * Get a model ready for `fx.ghost` and `fx.dissolve`. Call it for each kind of
   * character before `render.warm()`, behind the loading screen. Otherwise its
   * first afterimage may cost a few frames.
   */
  prepare(source: Object3D) {
    this.gpu?.ghosts.leave(source, { seconds: 0.25, glow: 0 }, this.game.origin)
    this.gpu?.dissolver.run(source, { seconds: 0.25, amount: 0 })
  }

  /** End everything, for scene changes. */
  clear() {
    for (const fx of [...this.active]) fx.kill()
    this.active.length = this.later.length = 0
    if (!this.gpu) return
    for (const p of Object.values(this.gpu.particles.pools)) p.ring.clear()
    this.gpu.dissolver.clear()
  }

  // --- used by effects ---

  /** @internal Each effect gets its own random stream, in a repeatable order. */
  nextSeed() {
    return Math.floor(hash01(++this.seeds, 71) * 0x7fffffff)
  }

  /** @internal Launch particles. Returns the longest time any of them lives. All chance comes from `rng`, so a seed repeats. */
  emit(fx: Emitter | null, def: ParticleDef, count: number, f: EmitFrame, over: EmitOverrides, rng: Rng = fx?.rng ?? ambient): number {
    const life = maxLife(def) * (over.life ?? 1) * f.pace
    const gpu = this.gpu
    if (!gpu || count <= 0) return life
    const pool = gpu.particles.pools[def.kind ?? 'glow'].ring
    // As the pool fills, ambience thins out first and hero effects never do.
    const room = [1 - smooth(0.35, 0.75, pool.fill), 1 - smooth(0.7, 1, pool.fill), 1][def.priority ?? 1]
    const wanted = count * moreAt(def, f.scale) * room * (count > 3 ? this.density : 1)
    const n = Math.floor(wanted) + (rng.chance(wanted % 1) ? 1 : 0)
    if (n === 0) return life
    if (def.follow && fx && fx.slot === 0) {
      fx.slot = f.slot = gpu.particles.takeFrame()
      this.moveSlot(fx)
    }
    windAtCpu(gpu.render.environment, f.position.x, f.position.z, this.wind)
    const ctx = { now: this.now, origin: this.game.origin, wind: this.wind, palettes: this.palettes, rng }
    launch(
      pool,
      gpu.particles.defs.row(def),
      def,
      n,
      f,
      ctx,
      over,
      def.death ? (at, delay) => this.follows(def, at, delay, f, over, rng) : undefined,
    )
    return life
  }

  /** Queue what a particle leaves behind when it ends. */
  private follows(def: ParticleDef, at: Vector3, delay: number, f: EmitFrame, over: EmitOverrides, rng: Rng) {
    const { emit, count } = def.death as NonNullable<ParticleDef['death']>
    const l = this.spare.pop() ?? {
      position: new Vector3(),
      quaternion: new Quaternion(),
      over: {} as EmitOverrides,
      def: emit,
      rng,
      count: 0,
      wait: 0,
      scale: 1,
      pace: 1,
      floor: 0,
      slot: 0,
    }
    l.def = emit
    l.rng = rng
    l.count = typeof count === 'number' ? count : Math.round(rng.range(count[0], count[1]))
    l.wait = delay
    l.position.copy(at)
    l.scale = f.scale
    l.pace = f.pace
    l.floor = f.floor
    l.over.palette = emit.palette ?? over.palette
    l.over.strength = over.strength
    this.later.push(l)
  }

  /** @internal */
  release(fx: Emitter, linger: number) {
    // Particles that move with an effect keep its last position until they finish.
    if (fx.slot > 0) this.gpu?.particles.freeFrame(fx.slot, linger + 0.1)
  }

  /** Screen effects, or null without a renderer. */
  get screen() {
    return this.gpu?.render.fx ?? null
  }
  /** The player asked for fewer flashes. Whatever flickers holds still, and light swells instead of jumping. */
  get steady(): boolean {
    return this.screen?.flashes === false
  }
  /** Where the camera is, or null without a renderer. */
  get eye(): Vector3 | null {
    return this.gpu?.render.view.position ?? null
  }

  /** Wind velocity at a point. Zero without a renderer. */
  windAt(p: Vector3): Vector3 {
    return this.gpu ? windAtCpu(this.gpu.render.environment, p.x, p.z, this.wind) : this.wind.set(0, 0, 0)
  }

  /** Height of the ground or water below a point. */
  groundAt(x: number, z: number, y: number): number {
    const land = (this.game.maybe as (n: string) => LandLike | undefined).call(this.game, 'land')
    if (land) return Math.max(land.heightAt(x, z), land.waterAt(x, z) ?? Number.NEGATIVE_INFINITY)
    const hit = this.game.maybe('physics')?.raycast(v.set(x, y + 1.2, z), DOWN, 60, { layers: Layer.terrain | Layer.static })
    return hit ? hit.point.y : this.floor
  }
  /** Ground height where there is neither land nor physics, such as in a menu scene. */
  floor = 0

  /** @internal A function that says where something is right now, or null once it's gone. */
  follower(to: Entity | Object3D): () => Vector3 | null {
    const out = new Vector3()
    if (typeof to === 'number') {
      return () => {
        const t = this.game.world.exists(to) ? this.game.world.get(to, Transform) : undefined
        return t ? out.copy(t.viewPosition) : null
      }
    }
    // Scene objects are placed relative to the render origin.
    return () => (to.parent ? out.setFromMatrixPosition(to.matrixWorld).add(this.game.origin) : null)
  }

  /** Mark the ground near a point. See `GroundField.paint`. */
  paint(at: Vector3, radius: number, change: Parameters<GroundField['paint']>[3]) {
    this.gpu?.render.ground.paint(at.x, at.z, radius, change)
  }

  // --- frame ---

  /** @internal */
  _update(dt: number) {
    this.now += dt
    if (this.now > CLOCK_SPAN) {
      this.now -= CLOCK_SPAN
      this.gpu?.particles.rebase(CLOCK_SPAN)
    }
    const { active } = this
    for (let i = 0; i < active.length; i++) active[i].update(dt)
    let n = 0
    for (const fx of active) if (fx.alive) active[n++] = fx
    active.length = n
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i]
      l.wait -= dt
      if (l.wait > 0) continue
      this.later[i] = this.later[this.later.length - 1]
      this.later.pop()
      this.emit(null, l.def, l.count, l, l.over, l.rng)
      this.spare.push(l)
    }
    this.weather._update(dt)
    if (!this.gpu) return
    this.gpu.ghosts.update(dt, this.game.origin)
    this.gpu.dissolver.update(dt)
    this.draw(this.gpu, dt)
  }

  private moveSlot(fx: Emitter) {
    const o = this.game.origin
    this.gpu?.particles.moveFrame(fx.slot, fx.position.x - o.x, fx.position.y - o.y, fx.position.z - o.z)
  }

  private draw(gpu: VfxGpu, dt: number) {
    const { shade, particles, render } = gpu
    shade.time.value = this.now
    shade.display.value = 1 / Math.max(1e-4, render.environment.exposure * render.style.grade.exposure)
    particles.now.value = this.now
    const keep = gpu.warming > 0
    for (const b of gpu.batches.values()) b.begin()
    gpu.strips.begin(this.game.origin)
    const o = this.game.origin
    place.camera.copy(render.view.position)
    place.pixel = (2 * Math.tan((render.view.fov * Math.PI) / 360)) / render.canvas.height
    place.gpu = gpu
    gpu.mood.begin()
    gpu.lights.begin()
    gpu.swarm.begin(o)
    gpu.distortion.batch?.begin()
    for (const fx of this.active) {
      if (fx.slot > 0) this.moveSlot(fx)
      for (const s of fx.shapes) {
        if (s.age < 0) continue
        const { position: p, quaternion: r } = place
        if (s.home) {
          p.set(s.home.x, s.home.y, s.home.z)
          r.set(...s.home.q)
        } else {
          if (s.o.at) fx.point(s.o.at, p)
          else p.copy(fx.position)
          fx.shapeTurn(s.o, r)
        }
        place.scale = fx.scale
        place.row = this.palettes.row(s.o.palette ?? fx.palette)
        place.glow = s.value(s.o.glow, 1) * fx.strength
        place.alpha = s.value(s.o.alpha, 1)
        if (isStrip(s.kind)) {
          s.kind.draw(s, gpu.strips, place)
          continue
        }
        const { kind } = s
        const batch = gpu.batch(kind)
        if (!batch) continue
        const count = kind.count?.(s.o, s) ?? 1
        for (let n = 0; n < count; n++) {
          const i = batch.next()
          if (i < 0) break
          const d = batch.data
          put(d, i, p.x - o.x, p.y - o.y, p.z - o.z, r, fx.scale, place.row, place.glow, place.alpha)
          d[i + 3] = s.life
          d[i + 14] = s.value(s.o.erode, 0)
          d[i + 15] = s.seed
          d[i + 16] = s.o.cover ?? 0.5
          d[i + 17] = s.age
          kind.write(d, i, s.o, fx.scale, s, n)
        }
      }
    }
    gpu.strips.end(keep)
    gpu.mood.end(dt, this.steady)
    gpu.lights.end(o, shade)
    this.glowUnderneath(gpu)
    gpu.distortion.batch?.end(keep)
    eye.copy(place.camera).sub(o)
    for (const b of gpu.batches.values()) b.end(keep, eye)
    for (const p of Object.values(particles.pools)) p.update(this.now, keep)
    if (dt > 0 || keep) gpu.swarm.step(dt, particles.pools.swarm.ring.live, keep)
  }

  /**
   * Every light also lays its own color on the ground. Real light only
   * multiplies what's there, so blue magic over green grass would look green.
   * For effects that didn't get a real light, this is all they have.
   */
  private glowUnderneath(gpu: VfxGpu) {
    const { requests, lights } = gpu.lights
    const batch = gpu.batch(decal) as Batch
    const o = this.game.origin
    for (let n = 0; n < requests.length; n++) {
      const l = requests[n]
      const lift = l.y - l.floor
      if (lift > l.reach || lift < -1) continue
      const i = batch.next()
      if (i < 0) return
      const bright = Math.min(1.5, l.bright) * (n < lights.length ? 0.2 : 0.45) * (1 - Math.max(0, lift) / l.reach)
      put(batch.data, i, l.x - o.x, l.floor - o.y, l.z - o.z, LEVEL, l.reach * 0.75, l.row, bright, 1)
      batch.data[i + 9] = Math.min(l.reach * 0.5, 3)
      batch.data.fill(0, i + 14, i + 22)
      batch.data[i + 16] = Math.min(1, bright * 2)
    }
  }

  /** @internal */
  _shift(d: { dx: number; dy: number; dz: number }) {
    this.gpu?.particles.shift(d.dx, d.dy, d.dz)
  }
}

/** What launching particles needs to know about an effect. */
interface Emitter {
  slot: number
  readonly position: Vector3
  readonly rng: Rng
}

interface Later extends EmitFrame {
  def: ParticleDef
  rng: Rng
  count: number
  wait: number
  over: EmitOverrides
}

interface LandLike {
  heightAt(x: number, z: number): number
  waterAt(x: number, z: number): number | null
}

const DOWN = new Vector3(0, -1, 0)
const LEVEL = new Quaternion()
const eye = new Vector3()

/** Fill in the slots every instance shares. */
function put(
  d: Float32Array,
  i: number,
  x: number,
  y: number,
  z: number,
  r: Quaternion,
  scale: number,
  row: number,
  glow: number,
  alpha: number,
) {
  d[i] = x
  d[i + 1] = y
  d[i + 2] = z
  d[i + 4] = r.x
  d[i + 5] = r.y
  d[i + 6] = r.z
  d[i + 7] = r.w
  d[i + 8] = d[i + 9] = d[i + 10] = scale
  d[i + 11] = row
  d[i + 12] = glow
  d[i + 13] = alpha
  d[i + 18] = d[i + 19] = 0
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const ambient = new Rng('vfx')

export interface VfxOptions {
  /** Play default effects for `world:impact` and `move` events. On by default. */
  reactions?: boolean | ReactionOptions
  /** More named effects. */
  effects?: EffectDef[]
}

export function vfxModule(options: VfxOptions = {}): GameModule {
  let reactions: Reactions | null = null
  return {
    name: 'vfx',
    async init(game) {
      const service = new VfxService(game)
      service.define(...effectLibrary, ...(options.effects ?? []))
      game.provide('vfx', service)
      const render = game.maybe('render')
      if (render) {
        service.gpu = new VfxGpu(render, service.palettes, service.runes)
        service.density = { low: 0.45, medium: 0.75, high: 1, ultra: 1.25 }[render.quality.name] ?? 1
      }
      const { reactions: r = true } = options
      if (r) reactions = new Reactions(game, service, r === true ? {} : r)
      game.events.on('origin:shift', (d) => service._shift(d))
      game.system('update', Order.update.vfx, 'vfx:update', (dt) => {
        reactions?.update()
        service._update(dt)
      })
      game.system('render', Order.render.after, 'vfx:warm', () => {
        if (service.gpu && service.gpu.warming > 0) service.gpu.warming--
      })
    },
    dispose(game) {
      reactions?.dispose()
      const service = game.service('vfx')
      service.clear()
      service.weather.dispose()
      service.gpu?.dispose()
      service.gpu = null
    },
  }
}
