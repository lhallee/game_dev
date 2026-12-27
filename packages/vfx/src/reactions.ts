import type { Entity, Game, Impact } from '@gf/core'
import { Motor, type MoveEvent } from '@gf/movement/motor'
import { Vector3 } from 'three'
import type { Effect } from './effect.ts'
import { droplets, dust, flakes, leaves, stones } from './library/particles.ts'
import { crack } from './library/phrases.ts'
import type { EffectOptions } from './playback.ts'
import type { VfxService } from './service.ts'

export interface ReactionOptions {
  /** Show blasts and blows announced with `world:impact` that nothing else drew. On by default. */
  impacts?: boolean
  /** Dust, air rings, and trails for `move` events. On by default. */
  movement?: boolean
}

/** What a foot throws up from each surface. Surfaces left out stay clean. */
const surfaces: Record<string, { dust?: string; bits?: 'leaves' | 'stones' | 'flakes' | 'drops' }> = {
  dirt: { dust: 'mud', bits: 'stones' },
  mud: { bits: 'drops' },
  sand: { dust: 'dust' },
  gravel: { dust: 'stone', bits: 'stones' },
  stone: { dust: 'stone' },
  grass: { dust: 'dust', bits: 'leaves' },
  leaves: { bits: 'leaves' },
  snow: { dust: 'snow', bits: 'flakes' },
  ice: { bits: 'flakes' },
  wood: { dust: 'dust' },
  water: { bits: 'drops' },
}
const bits = { leaves, stones, flakes, drops: droplets }

/** Beyond this, footsteps aren't worth drawing. Meters. */
const NEAR = 45
const UP = new Vector3(0, 1, 0)

/**
 * Default pictures for things other systems announce. Impacts wait until just
 * before effects update, and are skipped when something has already drawn them,
 * so a spell with its own explosion doesn't get a second one.
 */
export class Reactions {
  private readonly vfx: VfxService
  private readonly offs: (() => void)[] = []
  private readonly impacts: Impact[] = []
  private readonly mine = new WeakSet<Effect>()
  /** Slides, glides, and wall runs in progress. */
  private readonly held = new Map<Entity, Effect>()

  constructor(game: Game, vfx: VfxService, o: ReactionOptions) {
    this.vfx = vfx
    if (o.impacts !== false) {
      this.offs.push(
        game.events.on('world:impact', (i) => void this.impacts.push({ ...i, at: i.at.clone(), direction: i.direction?.clone() })),
      )
    }
    if (o.movement !== false) this.offs.push(game.events.on('move', (e) => this.move(e)))
  }

  dispose() {
    for (const off of this.offs.splice(0)) off()
    this.held.clear()
  }

  update() {
    for (const i of this.impacts) if (!this.drawn(i)) this.impact(i)
    this.impacts.length = 0
  }

  private play(id: string, o: EffectOptions): Effect {
    const fx = this.vfx.play(id, { quiet: true, ...o })
    this.mine.add(fx)
    return fx
  }

  /** Has something else just shown this, or is a beam or bolt ending here? */
  private drawn(i: Impact): boolean {
    for (const fx of this.vfx.active) {
      if (this.mine.has(fx)) continue
      const near = i.radius + fx.scale + 0.5
      if (fx.age * fx.pace < 0.25 && fx.position.distanceTo(i.at) < near) return true
      if (fx.target && fx.target.distanceTo(i.at) < near) return true
    }
    return false
  }

  private impact(i: Impact) {
    if (i.power < 2) return
    // A blow from the side lands on something upright.
    const flat = i.direction && Math.abs(i.direction.y) < 0.6
    const normal = flat ? (i.direction as Vector3).clone().negate() : UP
    const { element: e, radius: r, power: p } = i
    const [id, size] =
      e === 'fire' && r >= 2.2 && p >= 14
        ? ['explosion', r / 4.6]
        : e === 'frost' && r >= 3.5
          ? ['frost-nova', r / 4.8]
          : e === 'earth' && r >= 3
            ? ['ground-slam', r / 3.4]
            : e === 'physical' && p >= 16 && !flat
              ? ['ground-slam', r / 3.4]
              : [`impact-${e}`, r / 2.1]
    this.play(id, { at: i.at, normal, dir: i.direction, scale: Math.min(12, Math.max(0.35, size)) })
  }

  private move(e: MoveEvent) {
    const { vfx } = this
    if (e.kind !== 'climb') this.release(e.entity)
    const eye = vfx.eye
    if (eye && eye.distanceTo(e.at) > NEAR) return
    const s = surfaces[e.surface] ?? {}
    const at = e.at
    const kickUp = (count: number, size: number) => {
      const fx = vfx.spawn({ at, seconds: 0.1, quiet: true, palette: s.dust ?? 'dust' })
      this.mine.add(fx)
      if (s.dust) fx.burst(dust, count, { palette: s.dust, size, speed: 0.6 })
      if (s.bits) fx.burst(bits[s.bits], count * 0.8, { size: size * 0.6, speed: 0.4 })
      return fx
    }
    switch (e.kind) {
      case 'step':
        if (e.speed > 4.5) kickUp(e.speed > 8 ? 3 : 2, 0.5)
        break
      case 'jump':
      case 'walljump':
        if (s.dust || s.bits) this.play('dust-jump', { at, palette: s.dust ?? 'dust', scale: 0.8 })
        break
      case 'land':
        if (e.surface === 'water') break
        if (e.speed > 17) this.play('ground-slam', { at, scale: 0.7 })
        else if (e.speed > 4) this.play('dust-land', { at, palette: s.dust ?? 'dust', scale: 0.4 + e.speed / 16 })
        break
      case 'airjump':
        this.play('air-jump', { at })
        break
      case 'dash':
        this.play('dash', { at: at.clone().add(CHEST), dir: this.heading(e.entity) })
        break
      case 'dodge':
        this.play('dodge', { at: at.clone().add(CHEST), dir: this.heading(e.entity) })
        break
      case 'splash':
        this.play('hit-water', { at, scale: Math.min(3.5, 0.8 + e.speed / 5) })
        break
      case 'grapple':
      case 'mantle':
        this.mine.add(crack(vfx.spawn({ at, seconds: 0.1, quiet: true, palette: 'physical' }), 0.5))
        break
      case 'slide':
      case 'wallrun':
        this.hold(e.entity, 'dust-slide', { at, palette: s.dust ?? 'dust', scale: e.kind === 'slide' ? 1 : 0.6 }, 2.5)
        break
      case 'glide':
        this.hold(e.entity, 'wind-trail', { at, offset: [0, 1.1, 0] }, 3)
        break
    }
  }

  /** Keep an effect on someone until their next move, or until they slow down. */
  private hold(entity: Entity, id: string, o: EffectOptions, slowest: number) {
    const fx = this.play(id, { ...o, attach: entity })
    const last = fx.position.clone()
    let slow = 0
    fx.tick((dt) => {
      const speed = fx.position.distanceTo(last) / Math.max(1e-4, dt * fx.pace)
      last.copy(fx.position)
      slow = speed < slowest ? slow + dt : 0
      if (slow > 0.12) fx.stop(0.2)
    })
    fx.onEnd(() => {
      if (this.held.get(entity) === fx) this.held.delete(entity)
    })
    this.held.set(entity, fx)
  }
  private release(entity: Entity) {
    this.held.get(entity)?.stop(0.2)
    this.held.delete(entity)
  }

  /** Which way someone is moving. */
  private heading(entity: Entity): Vector3 | undefined {
    const { world } = this.vfx.game
    const v = world.exists(entity) ? world.get(entity, Motor)?.velocity : undefined
    return v && v.lengthSq() > 0.1 ? v : undefined
  }
}
const CHEST = new Vector3(0, 1, 0)
