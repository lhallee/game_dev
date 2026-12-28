import { Combatant, Projectile } from '@gf/combat'
import { angleDelta, type Entity, type Game, lerp, Order, Transform, yawToDir } from '@gf/core'
import type { Effect, Shape, VfxService } from '@gf/vfx'
import { Vector3 } from 'three'
import { answers } from '../attacks/answers.ts'
import { reachOf } from '../attacks/area.ts'
import { Fixture } from '../bosses/fight.ts'
import type { Ai } from '../service.ts'
import type { Answer, Telegraph } from '../types.ts'
import { plainStrike, type StrikeLook, shotLooks, strikeLooks } from './looks.ts'
import { type Shelter, type WarningOptions, warning } from './warning.ts'

const FOREVER = Number.POSITIVE_INFINITY
/** Radians. Turning by this much each time never lines up with an earlier turn. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5))
const p = new Vector3()
const dir = new Vector3()

/** One marked area on screen. It keeps the last two steps, so it moves as smoothly as the people around it. */
interface Shown {
  t: Telegraph
  mark: Effect
  shape: Shape<WarningOptions>
  /** Whatever gathers while the warning runs, and then whatever stays while it's dangerous. */
  extra: Effect | null
  from: { at: Vector3; yaw: number; reach: number }
  to: { at: Vector3; yaw: number; reach: number }
  /** Where the ground under it was last measured, and how far out. */
  measured: { at: Vector3; reach: number }
}

/** How far the floor rises or falls within an area, in meters. Anything out of the strike's reach doesn't count. */
export function reliefOf(ai: Pick<Ai, 'grid' | 'land'>, t: Pick<Telegraph, 'at' | 'area' | 'height'>): number {
  const { x, y, z } = t.at
  const reach = reachOf(t.area)
  // Points spread evenly, like seeds in a sunflower: about a meter apart, so no step or ledge falls between them.
  const count = Math.min(96, Math.max(12, Math.ceil(reach * reach * 2)))
  let most = 0
  for (let i = 0; i < count; i++) {
    const r = reach * Math.sqrt((i + 1) / count)
    const [px, pz] = [x + Math.sin(i * GOLDEN) * r, z + Math.cos(i * GOLDEN) * r]
    const off = (ai.grid.floor(px, pz, y, t.height, 3) ?? ai.land?.heightAt(px, pz) ?? y) - y
    if (off <= t.height && off >= -3) most = Math.max(most, Math.abs(off))
  }
  return most
}

/** Palette of each kind of warning. Its colors come from `answers`, so changing them there changes them everywhere. */
export const warningPalette = (a: Answer) => `warn-${a}`

/**
 * Draws every warned attack: the area on the ground, what gathers over it, and
 * the blow. It only reads what the rules announce, so whatever is on screen is
 * exactly what can hurt.
 */
export class Telegraphs {
  /** Draw the marked areas. Some games leave the attack itself as the only warning. */
  marks = true
  private readonly shown = new Map<number, Shown>()
  private readonly shots = new Map<Entity, { fx: Effect; hit: (at: Vector3) => void }>()
  private readonly game: Game
  private readonly vfx: VfxService
  private readonly shelters: Shelter[] = []
  /** Looks that were asked for and that nobody defined. */
  private readonly missing = new Set<string>()

  constructor(game: Game, vfx: VfxService) {
    this.game = game
    this.vfx = vfx
    for (const [id, a] of Object.entries(answers)) vfx.palettes.define(warningPalette(id as Answer), shades(a.color))
    vfx.gpu?.batch(warning)
    const { events } = game
    events.on('ai:telegraph', (t) => this.begin(t))
    events.on('ai:land', (t) => this.land(t))
    events.on('ai:telegraphEnd', (e) => this.end(e.telegraph, e.landed))
    events.on('ai:aim', (a) => {
      const look = shotLooks.get(a.look)
      const t = game.world.get(a.entity, Transform)
      if (!look?.aim || !t) return
      const height = game.world.get(a.entity, Combatant)?.height ?? 1.7
      const fx = vfx.spawn({
        at: p.copy(t.viewPosition),
        palette: look.palette,
        seconds: FOREVER,
        attach: a.entity,
        offset: [0, height * 0.62, 0],
      })
      look.aim(fx, a.seconds)
      this.game.timeline.after(a.seconds + a.count * a.every, () => fx.stop(0.2))
    })
    events.on('combat:shot', (s) => this.shoot(s.entity, s.at, s.velocity))
    events.on('combat:shotEnd', (s) => {
      // Turned around, it flies on.
      if (s.result === 'reflected') return
      const shot = this.shots.get(s.entity)
      if (!shot) return
      this.shots.delete(s.entity)
      shot.fx.stop(0.2)
      if (s.result !== 'gone') shot.hit(s.at)
    })
    // After warnings have moved in this step.
    game.system('fixed', Order.fixed.contact + 11, 'ai:marks', () => this.remember())
    game.system('update', Order.update.vfx - 10, 'ai:marks', () => this.update())
  }

  /**
   * How to draw a strike, or undefined for what its shape suggests. That is
   * what `slam` means, and what a name nobody defined gets, which says so once.
   */
  private lookOf(t: Telegraph): StrikeLook | undefined {
    const look = strikeLooks.get(t.look)
    if (!look && t.look !== 'slam')
      this.warn(
        t.look,
        `Attack "${t.attack}" is drawn as a plain blow, because no strike look is named "${t.look}".`,
        'defineStrikeLook',
        strikeLooks,
      )
    return look
  }
  private warn(look: string, trouble: string, how: string, known: ReadonlyMap<string, unknown>) {
    if (this.missing.has(how + look)) return
    this.missing.add(how + look)
    console.warn(`${trouble} Draw it with ${how}('${look}', {...}), or use one of: ${[...known.keys()].join(', ')}.`)
  }

  private begin(t: Telegraph) {
    const look = this.lookOf(t)
    const mark = this.vfx.spawn({ at: t.at, dir: yawToDir(t.yaw, dir), palette: warningPalette(t.answer), seconds: FOREVER, quiet: true })
    const shape = mark.add(warning, {
      area: t.area,
      answer: t.answer,
      fill: 0,
      glow: this.marks ? 1 : 0,
      alpha: this.marks ? undefined : 0,
    } as WarningOptions)
    if (!this.marks) shape.leave()
    const now = () => ({ at: t.at.clone(), yaw: t.yaw, reach: reachOf(t.area) })
    const s: Shown = { t, mark, shape, extra: null, from: now(), to: now(), measured: now() }
    shape.o.relief = reliefOf(this.game.service('ai'), t)
    if (look?.warn) {
      s.extra = this.vfx.spawn({ at: t.at, dir, palette: look.palette ?? t.element, seconds: FOREVER })
      look.warn(s.extra, t)
    }
    this.shown.set(t.id, s)
  }

  private land(t: Telegraph) {
    const s = this.shown.get(t.id)
    if (!s) return
    s.extra?.stop(0.12)
    s.extra = null
    const look = this.lookOf(t)
    const fx = this.vfx.spawn({
      at: t.at,
      dir: yawToDir(t.yaw, dir),
      palette: look?.palette ?? t.element,
      seconds: t.active > 0 ? FOREVER : 1,
    })
    ;(look?.land ?? plainStrike.land)(fx, t)
    if (t.active > 0) s.extra = fx
  }

  private end(t: Telegraph, landed: boolean) {
    const s = this.shown.get(t.id)
    if (!s) return
    this.shown.delete(t.id)
    s.extra?.stop(0.25)
    s.shape.o.fill = landed ? 1 : s.shape.o.fill
    // A blow leaves a flash of its own shape, so you see what it covered.
    s.shape.o.hot = landed && t.active === 0 ? 1.4 : 0
    s.mark.stop(landed ? 0.24 : 0.16)
  }

  private shoot(e: Entity, at: Vector3, velocity: Vector3) {
    const def = this.game.world.get(e, Projectile)?.def
    if (!def) return
    const look = shotLooks.get(def.look)
    if (!look)
      return this.warn(
        def.look,
        `The shot "${def.id}" is invisible, because no shot look is named "${def.look}".`,
        'defineShotLook',
        shotLooks,
      )
    const fx = this.vfx.spawn({ at, dir: velocity, frame: 'flight', palette: look.palette, seconds: FOREVER, attach: e })
    look.fly(fx)
    fx.tick(() => {
      const v = this.game.world.exists(e) ? this.game.world.get(e, Projectile)?.velocity : undefined
      if (v) fx.aim(v)
    })
    this.shots.set(e, {
      fx,
      hit: (where) => look.hit?.(this.vfx.spawn({ at: where, palette: look.palette, seconds: 0.8 })),
    })
  }

  /** Keep the last two steps of everything that moves. */
  private remember() {
    for (const s of this.shown.values()) {
      s.from.at.copy(s.to.at)
      s.from.yaw = s.to.yaw
      s.from.reach = s.to.reach
      s.to.at.copy(s.t.at)
      s.to.yaw = s.t.yaw
      s.to.reach = reachOf(s.t.area)
      if (s.measured.at.distanceToSquared(s.to.at) < 2 && Math.abs(s.measured.reach - s.to.reach) < 1.5) continue
      s.measured.at.copy(s.to.at)
      s.measured.reach = s.to.reach
      s.shape.o.relief = reliefOf(this.game.service('ai'), s.t)
    }
  }

  private update() {
    const { alpha } = this.game.time
    for (const s of this.shown.values()) {
      const { t, shape, from, to } = s
      const yaw = from.yaw + angleDelta(from.yaw, to.yaw) * alpha
      yawToDir(yaw, dir)
      p.lerpVectors(from.at, to.at, alpha)
      s.mark.move(p).aim(dir)
      s.extra?.move(p).aim(dir)
      const { o } = shape
      o.area = t.area
      o.grow = lerp(from.reach, to.reach, alpha) - to.reach
      if (t.phase === 'warning') {
        const left = t.seconds - t.time
        o.fill = t.seconds > 0 ? t.time / t.seconds : 1
        // The last moment before it lands burns brighter.
        o.hot = Math.max(0, 1 - left / 0.26) * 0.9
      } else {
        o.fill = 1
        o.hot = 0.25
      }
      if (t.answer === 'cover') o.shelters = this.pillars(t)
    }
  }

  /** What someone could hide behind. The areas behind them stay dark. */
  private pillars(t: Telegraph): Shelter[] {
    const list = this.shelters
    list.length = 0
    this.game.world.each([Fixture, Transform], (_e, f, at) => {
      if (f.risen < 0.5 || at.position.distanceToSquared(t.at) > reachOf(t.area) ** 2) return
      const radius = f.shape.kind === 'box' ? Math.min(f.shape.half[0], f.shape.half[2]) : 'radius' in f.shape ? f.shape.radius : 1
      list.push({ x: at.position.x, z: at.position.z, radius, shade: true })
    })
    return list
  }
}

/** Five shades of one warning color: pale and hot at the heart, deep at the rim. */
function shades(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16) / 255)
  const hex = (f: (c: number) => number) =>
    `#${[r, g, b]
      .map((c) =>
        Math.round(Math.max(0, Math.min(1, f(c))) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`
  return {
    core: hex((c) => 0.82 + c * 0.18),
    hot: hex((c) => 0.4 + c * 0.6),
    main: color,
    deep: hex((c) => c * c * 0.72),
    edge: hex((c) => c * c * 0.14),
  }
}
