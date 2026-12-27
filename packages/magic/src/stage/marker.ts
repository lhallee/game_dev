import { Player } from '@gf/core'
import { defineRune, type Effect, type RuneDef, rune } from '@gf/vfx'
import { Vector3 } from 'three'
import type { Magic } from '../cast/service.ts'
import type { SpellDef } from '../cast/spell.ts'
import { SpellHand } from '../player.ts'

/** Marks that show the player where a spell will land. Plain and thin, so they never look like the spell itself. */
export const markerRunes: RuneDef[] = [
  defineRune({
    id: 'mark-place',
    elements: [
      { kind: 'ring', r: 0.97, width: 0.012, level: 1 },
      { kind: 'dashes', r: 0.9, width: 0.006, count: 24, duty: 0.4, spin: 0.03, level: 0.5 },
      { kind: 'spikes', r: 0.95, length: -0.16, count: 4, duty: 0.1, level: 1 },
      { kind: 'dots', r: 0, radius: 0.03, count: 1, level: 1 },
    ],
  }),
  defineRune({ id: 'mark-foe', elements: [{ kind: 'dashes', r: 0.92, width: 0.05, count: 3, duty: 0.62, spin: 0.22, level: 1 }] }),
  // One arrowhead. Several in a row show which way a wave or a cut will run.
  defineRune({ id: 'mark-way', elements: [{ kind: 'spikes', r: 0.15, length: 0.75, count: 1, duty: 0.3, phase: 0.25, level: 1 }] }),
]

/** Arrowheads along a line spell. */
const ARROWS = 5

/** Shows the player where the spell in their hands is going. Nobody else's spells are marked. */
export class AimMarker {
  private readonly magic: Magic
  private ring: Effect | null = null
  private design = ''
  private arrows: Effect[] = []
  private readonly at = new Vector3()
  private readonly way = new Vector3()

  constructor(magic: Magic) {
    this.magic = magic
    for (const r of markerRunes) magic.vfx.runes.define(r)
  }

  update() {
    const { magic } = this
    if (!magic.vfx.gpu) return
    let shown = false
    magic.game.world.each([Player, SpellHand], (e, p, hand) => {
      if (p.slot !== 0 || shown) return
      const cast = magic.casts.get(e)
      if (cast && !cast.released)
        shown = this.show(cast.spell, cast.point, cast.feet(), cast.mods.size, cast.target !== null ? magic.bodyOf(cast.target) : null)
      else if (cast?.spell.aim.steer && cast.phase === 'channel') shown = this.show(cast.spell, magic.aimOf(cast), cast.feet(), 0.3, null)
      else if (hand.aiming) {
        const spell = magic.spell(hand.aiming)
        const land = magic.landing(e, spell)
        shown = land !== null && this.show(spell, land.point, land.feet, 1, land.target)
      }
    })
    if (!shown) this.clear(0.15)
  }

  private show(
    spell: SpellDef,
    point: Vector3,
    feet: Vector3,
    size: number,
    foe: { x: number; y: number; z: number; radius: number } | null,
  ): boolean {
    const { at } = spell.aim
    if (at === 'self' || at === 'direction') return false
    if (at === 'target') {
      if (!foe) return false
      this.put('mark-foe', this.at.set(foe.x, foe.y, foe.z), foe.radius * 2.2 + 0.3, spell)
      return true
    }
    this.put('mark-place', this.at.copy(point), Math.max(0.8, (spell.aim.radius ?? 1.2) * size), spell)
    if (at === 'line') this.line(spell, feet, point)
    return true
  }

  private put(design: string, at: Vector3, radius: number, spell: SpellDef) {
    if (!this.ring?.alive || this.design !== design) {
      this.ring?.stop(0.1)
      this.design = design
      this.ring = this.magic.vfx.spawn({
        at,
        scale: radius,
        seconds: Number.POSITIVE_INFINITY,
        palette: spell.element,
        quiet: true,
        frame: 'surface',
      })
      this.ring.add(rune, { design, radius: 1, ground: true, enter: 0.12, exit: 0.12, fill: 0.06, glow: 0.7 })
    }
    this.ring.palette = spell.element
    this.ring.scale = radius
    this.ring.move(at)
  }

  private line(spell: SpellDef, from: Vector3, to: Vector3) {
    const way = this.way.subVectors(to, from).setY(0)
    const far = way.length()
    if (far < 1) return
    way.divideScalar(far)
    for (let i = 0; i < ARROWS; i++) {
      const d = 2.2 + ((far - 3.5) * i) / ARROWS
      const x = from.x + way.x * d
      const z = from.z + way.z * d
      this.at.set(x, this.magic.surfaceAt(x, z, from.y + 2), z)
      let a = this.arrows[i]
      if (!a?.alive) {
        a = this.magic.vfx.spawn({
          at: this.at,
          dir: way,
          scale: 0.8,
          seconds: Number.POSITIVE_INFINITY,
          palette: spell.element,
          quiet: true,
          frame: 'surface',
        })
        a.add(rune, { design: 'mark-way', radius: 1, ground: true, enter: 0.12 + i * 0.05, exit: 0.12, fill: 0, glow: 0.6 })
        this.arrows[i] = a
      }
      a.move(this.at).aim(way)
    }
  }

  clear(fade = 0) {
    this.ring?.stop(fade)
    this.ring = null
    for (const a of this.arrows) a.stop(fade)
    this.arrows.length = 0
  }
}
