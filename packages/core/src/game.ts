import { Vector3 } from 'three'
import { type Entity, World } from './ecs.ts'
import { EventBus } from './events.ts'
import { attachDom, type DomInput } from './input/dom.ts'
import { Input } from './input/input.ts'
import { SaveManager, type SaveStorage } from './save.ts'
import { SequenceRunner } from './sequence.ts'
import { Strings } from './strings.ts'
import { Time } from './time.ts'
import { Transform } from './transform.ts'

/**
 * Services by name. A package that offers one declares its type:
 *
 *   declare module '@gf/core' { interface ServiceMap { physics: PhysicsService } }
 */
export interface ServiceMap {}

export type Phase = 'input' | 'fixed' | 'update' | 'render'

/**
 * When a system runs within its phase. Lower runs first. Use these names and
 * offset from them (`Order.update.camera + 1`) instead of inventing numbers.
 */
export const Order = {
  input: { device: 0, ui: 100 },
  fixed: {
    /** Player input and AI decide what each character wants to do. */
    intent: 0,
    /** Attacks, spells, and other abilities advance. */
    ability: 100,
    movement: 200,
    physics: 300,
    /** Read contacts and overlaps; land hits. */
    contact: 400,
    /** Rules that react to the results: status effects, quests, spawns. */
    logic: 500,
  },
  update: {
    /** Transforms are smoothed at 0. World streaming follows. */
    world: 0,
    logic: 100,
    anim: 200,
    ik: 300,
    secondary: 400,
    camera: 500,
    vfx: 600,
    ui: 800,
    audio: 900,
  },
  render: { prepare: 0, draw: 500, after: 900 },
} as const

export interface GameModule {
  name: string
  /** Modules that must be installed first. */
  needs?: string[]
  init?(game: Game): void | Promise<void>
  dispose?(game: Game): void
}

export type SystemFn = (dt: number, game: Game) => void

interface System {
  name: string
  order: number
  fn: SystemFn
  /** Smoothed cost in milliseconds. */
  ms: number
}

export interface GameOptions {
  id: string
  storage?: SaveStorage
}

const MAX_FIXED_STEPS = 5

/**
 * The running game: entities, systems, services, clock, input, and events.
 * It has no opinion about what kind of game it is. Modules add everything.
 */
export class Game {
  readonly id: string
  readonly world = new World()
  readonly events = new EventBus()
  readonly time = new Time()
  readonly input = new Input()
  readonly strings = new Strings()
  readonly saves: SaveManager
  /** Sequences on game time: affected by hit stop, slow motion, and pausing. */
  readonly timeline = new SequenceRunner()
  /** Sequences on real time: for UI and screen effects. */
  readonly realTimeline = new SequenceRunner()
  /** The world position that rendering and physics treat as zero. Only they should read it. */
  readonly origin = new Vector3()

  private readonly services = new Map<string, unknown>()
  private readonly modules = new Map<string, GameModule>()
  private readonly systems: Record<Phase, System[]> = { input: [], fixed: [], update: [], render: [] }
  private accumulator = 0
  private raf = 0
  private last = 0
  /** How often each system has failed during play. */
  private readonly troubles = new Map<string, number>()
  private readonly sequences: System = {
    name: 'timeline',
    order: 0,
    fn: (dt) => {
      this.timeline.update(this.time.dt)
      this.realTimeline.update(dt)
    },
    ms: 0,
  }
  private dom: DomInput | null = null

  constructor(options: GameOptions) {
    this.id = options.id
    this.saves = new SaveManager(options.id, options.storage)
  }

  /** Install modules in order. Each one finishes initializing before the next starts. */
  async use(...modules: GameModule[]): Promise<this> {
    for (const m of modules) {
      if (this.modules.has(m.name)) throw new Error(`Module installed twice: ${m.name}`)
      for (const n of m.needs ?? []) {
        if (!this.modules.has(n)) throw new Error(`Module "${m.name}" needs "${n}" installed before it`)
      }
      this.modules.set(m.name, m)
      await m.init?.(this)
    }
    return this
  }
  hasModule(name: string) {
    return this.modules.has(name)
  }

  system(phase: Phase, order: number, name: string, fn: SystemFn): () => void {
    const list = this.systems[phase]
    const sys: System = { name, order, fn, ms: 0 }
    let i = list.length
    while (i > 0 && list[i - 1].order > order) i--
    // Always a new list, because the old one may be running right now.
    this.systems[phase] = list.toSpliced(i, 0, sys)
    return () => {
      this.systems[phase] = this.systems[phase].filter((s) => s !== sys)
    }
  }

  provide<K extends keyof ServiceMap>(name: K, service: ServiceMap[K]) {
    if (this.services.has(name)) throw new Error(`Service provided twice: ${String(name)}`)
    this.services.set(name, service)
  }
  /** Get a service, or throw a clear error if its module isn't installed. */
  service<K extends keyof ServiceMap>(name: K): ServiceMap[K] {
    const s = this.services.get(name)
    if (s === undefined) throw new Error(`No "${String(name)}" service. Is its module installed?`)
    return s as ServiceMap[K]
  }
  /** Get a service if it exists. For optional integrations. */
  maybe<K extends keyof ServiceMap>(name: K): ServiceMap[K] | undefined {
    return this.services.get(name) as ServiceMap[K] | undefined
  }

  /** Move the render and physics origin. World positions held by game code don't change. */
  setOrigin(x: number, y: number, z: number) {
    const dx = x - this.origin.x
    const dy = y - this.origin.y
    const dz = z - this.origin.z
    if (dx === 0 && dy === 0 && dz === 0) return
    this.origin.set(x, y, z)
    this.events.emit('origin:shift', { dx, dy, dz })
  }

  /** Listen to the keyboard, mouse, and gamepads on this element. */
  attachInput(target: HTMLElement): DomInput {
    this.dom?.dispose()
    this.dom = attachDom(this.input, target)
    return this.dom
  }

  /** Run with the display. Automated runs call `tick` directly instead. */
  start() {
    if (this.raf) return
    this.events.emit('game:start')
    this.last = performance.now()
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop)
      // After a stall (hidden tab, debugger), continue from now instead of catching up.
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000))
      this.last = now
      this.tick(dt)
    }
    this.raf = requestAnimationFrame(loop)
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
  }
  get running() {
    return this.raf !== 0
  }

  /** Advance one frame. With `draw: false` the simulation runs without rendering. */
  tick(realDt: number, opts: { draw?: boolean } = {}) {
    this.dom?.poll()
    this.time._begin(realDt)
    this.input._begin(this.time.realElapsed, realDt)
    this.run('input', realDt)

    this.accumulator += this.time.dt
    const step = this.time.fixedDt
    let steps = 0
    while (this.accumulator >= step - 1e-9) {
      if (++steps > MAX_FIXED_STEPS) {
        this.accumulator = 0
        break
      }
      this.accumulator -= step
      this.time.tick++
      this.world.each([Transform], (_e, t) => {
        t.prevPosition.copy(t.position)
        t.prevQuaternion.copy(t.quaternion)
      })
      this.run('fixed', step)
    }
    const alpha = Math.max(0, Math.min(1, this.accumulator / step))
    this.time.alpha = alpha
    this.world.each([Transform], (_e, t) => {
      if (Number.isNaN(t.prevPosition.x)) {
        t.prevPosition.copy(t.position)
        t.prevQuaternion.copy(t.quaternion)
      }
      t.viewPosition.lerpVectors(t.prevPosition, t.position, alpha)
      t.viewQuaternion.slerpQuaternions(t.prevQuaternion, t.quaternion, alpha)
    })

    this.step(this.sequences, realDt)
    this.run('update', this.time.dt)
    if (opts.draw !== false) this.run('render', this.time.dt)
  }

  /** Simulate `seconds` at a steady 60 frames per second without drawing. For tests and bots. */
  advance(seconds: number) {
    const frames = Math.round(seconds * 60)
    for (let i = 0; i < frames; i++) this.tick(1 / 60, { draw: false })
  }

  /** The slowest systems, for the profiler overlay. */
  profile(): { phase: Phase; name: string; ms: number }[] {
    const out: { phase: Phase; name: string; ms: number }[] = []
    for (const phase of Object.keys(this.systems) as Phase[]) {
      for (const s of this.systems[phase]) out.push({ phase, name: s.name, ms: s.ms })
    }
    return out.sort((a, b) => b.ms - a.ms)
  }

  dispose() {
    this.stop()
    this.dom?.dispose()
    this.timeline.clear()
    this.realTimeline.clear()
    this.world.clear()
    for (const m of [...this.modules.values()].reverse()) m.dispose?.(this)
    this.modules.clear()
  }

  private run(phase: Phase, dt: number) {
    for (const s of this.systems[phase]) this.step(s, dt)
    this.world.flush()
  }

  /**
   * While someone plays, one broken system mustn't freeze the picture and stop
   * the sound with it. Tests, bots, and screenshots call `tick` themselves, and
   * get the error at once.
   */
  private step(s: System, dt: number) {
    const t0 = performance.now()
    if (this.raf === 0) s.fn(dt, this)
    else {
      try {
        s.fn(dt, this)
      } catch (error) {
        this.trouble(s.name, error)
      }
    }
    s.ms += (performance.now() - t0 - s.ms) * 0.05
  }
  private trouble(system: string, error: unknown) {
    const n = (this.troubles.get(system) ?? 0) + 1
    this.troubles.set(system, n)
    // Whatever fails usually fails again on the next frame.
    if (n > 3) return
    console.error(`"${system}" failed, and the game goes on without it.`, error)
    this.events.emit('game:trouble', { system, error })
  }
}

export type { Entity }
