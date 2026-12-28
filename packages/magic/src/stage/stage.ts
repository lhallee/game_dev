import type { Element } from '@gf/core'
import { type Effect, type EffectOptions, rune } from '@gf/vfx'
import { climbers, crackle, embers, flakes, gather, glints, gusts, leaves, mist, motes, shards, signs, wisps } from '@gf/vfx/library/index'
import type { Vector3 } from 'three'
import type { Cast } from '../cast/cast.ts'
import type { Field } from '../cast/field.ts'
import type { Landing } from '../cast/payload.ts'
import type { Magic } from '../cast/service.ts'
import type { SpellPhase } from '../cast/spell.ts'
import type { CastPhase } from '../types.ts'
import type { Cue, Where } from './cue.ts'
import { GroundView, wildfire } from './ground.ts'
import { AimMarker } from './marker.ts'
import { schoolOf, schoolRunes } from './schools.ts'
import { SkyMoods } from './sky.ts'
import { voiceOf } from './sound.ts'

/**
 * Presentation for castings: circles, gestures, sound, camera, and time. A
 * spell with no staging of its own still looks and sounds like its school.
 */
export class Stage {
  readonly magic: Magic
  readonly sky: SkyMoods
  readonly ground: GroundView
  readonly marker: AimMarker
  private pale: { left: number; total: number; amount: number } | null = null

  constructor(magic: Magic) {
    this.magic = magic
    this.sky = new SkyMoods(magic.game)
    this.ground = new GroundView(magic)
    this.marker = new AimMarker(magic)
    for (const r of schoolRunes) magic.vfx.runes.define(r)
    // Anything can catch fire, so every game needs this one. Spells prepare their own.
    magic.vfx.gpu?.batch(wildfire)
  }

  /** Screen effects, or null without a renderer. */
  get screen() {
    return this.magic.game.maybe('render')?.fx ?? null
  }

  // --- moments ---

  /** @internal The first gesture. */
  begin(c: Cast) {
    const { spell } = c
    const school = schoolOf(spell.school)
    this.sound(`${voiceOf(c.element)}/cast`, c.hand(), { volume: 0.5 + spell.tier * 0.17, pitch: 1.12 - spell.tier * 0.07 })
    if (spell.circle === false) return
    const at = spell.circle?.at ?? (spell.tier === 1 ? 'hand' : 'feet')
    const size = spell.circle?.size ?? [0, 0.42, 1.7, 3.2][spell.tier]
    const fx = c.until(
      this.place(c, at, { scale: 1, seconds: Number.POSITIVE_INFINITY, frame: at === 'hand' ? 'flight' : 'surface', dir: c.direction }),
      'release',
    )
    if (at === 'hand')
      fx.add(rune, {
        design: school.small,
        radius: size,
        up: [0, 0, -1],
        enter: Math.max(0.12, spell.timing.gather * 0.8),
        exit: 0.2,
        fill: 0.12,
        spin: 2,
      })
    else
      fx.add(rune, {
        design: school.rune,
        radius: size,
        // Its light falls on whatever is inside a box this tall. Sunk, so that it paints the ground and not the caster's robe.
        at: [0, 0.35 - Math.max(0.6, size * 0.38), 0],
        ground: true,
        enter: Math.max(0.2, spell.timing.gather),
        exit: 0.35,
        fill: 0.2,
      })
    fx.stream(gather, 26 * spell.tier, Number.POSITIVE_INFINITY, {
      spread: at === 'hand' ? 0.8 : 1.2,
      at: at === 'hand' ? [0, 0, 0] : [0, 1.1, 0],
    })
  }

  /** @internal A stage of a long casting completed. */
  rung(c: Cast, n: number) {
    this.sound('magic/rune', c.chest(), { pitch: 2 ** (([0, 0, 2, 4, 7, 9, 12, 14, 16, 19][n] ?? n * 2) / 12) })
  }

  /** @internal */
  enter(c: Cast, phase: CastPhase) {
    const key: SpellPhase = phase === 'recover' ? 'end' : phase
    for (const cue of c.spell.stage?.[key] ?? []) this.cue(c, cue)
  }

  /** @internal It goes off. `n` counts split copies. */
  release(c: Cast, n: number) {
    if (n > 0) return
    this.sound(`${voiceOf(c.element)}/release`, c.hand(), { volume: 0.6 + c.spell.tier * 0.2, pitch: 1.1 - c.spell.tier * 0.06 })
  }

  /** @internal The casting was broken: the circle cracks and light spills out. */
  broken(c: Cast) {
    const at = c.hand()
    this.sound('magic/fizzle', at)
    c.fx({ at, scale: 1, seconds: 0.4 })
      .burst(shards, 10 + c.spell.tier * 6, { speed: 0.7 })
      .burst(signs, 3 + c.spell.tier * 2)
  }

  /** @internal Dress a patch of an element that a lingering spell left behind. */
  linger(f: Field) {
    const { cast } = f
    const r = f.radius
    const fx = f.wear(cast.fx({ at: f.position, scale: 1, seconds: Number.POSITIVE_INFINITY, quiet: true }))
    patches[cast.element](fx, r)
  }

  // --- cues ---

  /** Run one cue. `landing` places it where a payload landed. */
  cue(c: Cast, cue: Cue, landing?: Landing) {
    const run = () => {
      const { magic } = this
      const at = landing ? landing.at : this.where(c, cue.where ?? 'feet')
      if (cue.effect) {
        const fx = c.play(cue.effect, {
          at,
          dir: landing?.direction ?? c.direction,
          normal: landing?.normal,
          scale: (cue.scale ?? 1) * c.scale,
          ...(cue.seconds ? { seconds: cue.seconds } : {}),
          ...(cue.palette ? { palette: cue.palette } : {}),
          ...(cue.follow ? { attach: c.caster } : {}),
        })
        if (cue.follow) c.until(fx, 'done')
      }
      if (cue.sound) this.sound(cue.sound, at, { volume: cue.volume, pitch: cue.pitch })
      if (cue.shake) magic.game.events.emit('camera:shake', { strength: cue.shake, at: at.clone() })
      if (cue.hitStop) magic.game.time.hitStop(cue.hitStop)
      if (cue.slowMo) magic.game.time.slowMo(cue.slowMo.seconds, cue.slowMo.scale)
      const s = this.screen
      if (s) {
        if (cue.flash) s.flash(cue.flash.color ?? '#ffffff', cue.flash.amount ?? 0.4, cue.flash.seconds ?? 0.2)
        if (cue.impactFrame) s.impactFrame(cue.impactFrame)
        if (cue.radialBlur) s.radialBlur(cue.radialBlur, 0.4, at)
      }
      cue.run?.(c)
    }
    if (cue.at) c.after(cue.at, run)
    else run()
  }

  sound(name: string, at: Vector3, o: { volume?: number; pitch?: number } = {}) {
    this.magic.game.events.emit('sound', { name, at: at.clone(), ...o })
  }

  where(c: Cast, w: Where): Vector3 {
    switch (w) {
      case 'hand':
        return c.hand()
      case 'chest':
        return c.chest()
      case 'above':
        return c.above()
      case 'aim':
        return c.point.clone()
      case 'target':
        return c.mark()
      case 'sky':
        return c.point.clone().setY(c.point.y + 40)
      default:
        return c.feet()
    }
  }

  private place(c: Cast, w: Where, o: Omit<EffectOptions, 'at'>): Effect {
    const fx = c.fx({ ...o, at: this.where(c, w) })
    // Things drawn around the caster stay with them.
    if (w !== 'sky') fx.tick(() => void fx.move(this.where(c, w)).aim(c.direction))
    return fx
  }

  // --- time ---

  /** Take the color out of the picture for a beat, so that what follows has all of it. */
  drain(seconds: number, amount = 0.9) {
    this.pale = { left: seconds, total: seconds, amount }
  }

  update(dt: number) {
    this.sky.update(dt)
    this.ground.update(dt)
    this.marker.update()
    const p = this.pale
    if (!p) return
    p.left -= dt
    const t = 1 - p.left / p.total
    const s = this.screen
    // Quick to go and quicker to come back.
    if (s) s.desaturate = p.left <= 0 ? 0 : p.amount * Math.min(1, t / 0.3, (1 - t) / 0.08)
    if (p.left <= 0) this.pale = null
  }
  clear() {
    this.sky.clear()
    this.ground.clear()
    this.marker.clear()
    if (this.pale && this.screen) this.screen.desaturate = 0
    this.pale = null
  }
}

/** What a patch of each element looks like while it lasts. `r` is its radius in meters. */
const patches: Record<Element, (fx: Effect, r: number) => void> = {
  physical: (fx, r) => void fx.rune({ design: 'seal', radius: r, ground: true, fill: 0.2 }).stream(signs, 5, undefined, { spread: r }),
  fire: (fx, r) =>
    void fx
      .flames({
        count: 16,
        radius: r * 0.9,
        height: [
          [0, 0],
          [0.5, 1.3],
          [1, 0],
        ],
      })
      .decal({ look: 'scorch', radius: r * 1.1, heat: 0.7 })
      .stream(embers, 14, undefined, { spread: r * 1.5 })
      .light({ at: [0, 1, 0], reach: r * 4, flicker: 0.5, priority: 0 }),
  frost: (fx, r) =>
    void fx
      .crystals({ form: 'ring', count: 12, radius: r * 0.8, height: 0.6, lean: 30 })
      .decal({ look: 'frost', radius: r * 1.2 })
      .stream(mist, 5, undefined, { spread: r })
      .stream(flakes, 9, undefined, { spread: r }),
  lightning: (fx, r) =>
    void fx
      .decal({ look: 'glow', radius: r, glow: 0.6 })
      .stream(crackle, 12, undefined, { spread: r * 2 })
      .every(0.17, () => {
        const a = fx.rng.range(0, 6.28)
        const b = a + fx.rng.range(1.6, 4.6)
        fx.bolt({
          at: [Math.cos(a) * r * 0.9, 0.1, Math.sin(a) * r * 0.9],
          to: [Math.cos(b) * r * 0.9, 0.1, Math.sin(b) * r * 0.9],
          width: 0.14,
          arc: 0.25,
          branches: 3,
          life: 0.16,
          strikes: 2,
        })
      }),
  wind: (fx, r) =>
    void fx
      .funnel({ radius: r * 0.55, height: r * 1.1, foot: 0.6, flare: 1, layers: 2, lit: 0, glow: 0.5, cover: 0.1 })
      .stream(gusts, 14, undefined, { spread: r * 1.6 })
      .stream(leaves, 5, undefined, { spread: r }),
  water: (fx, r) =>
    void fx
      .decal({ look: 'splat', radius: r * 1.1, heat: 0 })
      .every(0.5, () =>
        fx.ring({
          style: 'line',
          radius: [
            [0, 0.1],
            [1, r],
          ],
          width: 0.06,
          life: 1.1,
          erode: [
            [0, 0],
            [1, 1],
          ],
          glow: 0.5,
        }),
      )
      .stream(mist, 4, undefined, { spread: r }),
  earth: (fx, r) =>
    void fx
      .crystals({ palette: 'stone', form: 'ring', count: 11, radius: r * 0.8, height: 0.8, girth: 0.4, inner: 0 })
      .decal({ look: 'cracks', radius: r * 1.2, heat: 0 }),
  nature: (fx, r) =>
    void fx
      .tendrils({ palette: 'leaf', form: 'creep', surface: 'vine', count: 12, length: r, thick: 0.1 })
      .flowers({ palette: 'petal', count: 20, radius: r, height: 0.3, size: 0.16 })
      .stream(motes, 5, undefined, { spread: r }),
  light: (fx, r) =>
    void fx
      .rune({ design: 'dawn', radius: r, ground: true, fill: 0.3 })
      .stream(motes, 16, undefined, { spread: r * 1.3 })
      .stream(glints, 5, undefined, { spread: r })
      .light({
        at: [0, 0.8, 0],
        reach: r * 3.5,
        bright: [
          [0, 0],
          [0.5, 0.6],
          [1, 0],
        ],
        priority: 0,
      }),
  void: (fx, r) =>
    void fx
      .decal({ look: 'glow', radius: r, glow: 0.7 })
      .tendrils({ form: 'burst', surface: 'spirit', count: 7, length: r * 0.8, thick: 0.12, sway: 0.3 })
      .stream(wisps, 6, undefined, { spread: r })
      .stream(climbers, 4, undefined, { spread: r }),
}
