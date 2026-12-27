import { Fighter } from '@gf/combat'
import { defineComponent, type Entity, Player, tune, yawOf } from '@gf/core'
import { Motor, PlayerControl } from '@gf/movement'
import { Vector3 } from 'three'
import type { Magic } from './cast/service.ts'
import { castTime, type SpellDef } from './cast/spell.ts'
import { type Aim, Caster, type CasterData } from './types.ts'

/** Help for players who want fewer buttons to hold or less precision to master. */
export const castAssist = tune('magic.assist', {
  /** Number keys cast right away. Turned off, they only choose what the cast button does. */
  numbersCast: true,
  /** Show where a spell will land while its button is held, and cast on letting go. */
  aimFirst: false,
  /** Press once to start a held spell and again to let it go. */
  toggleHold: false,
  /** On a gamepad or touch screen, ground spells bend toward an enemy this many meters from the aim. */
  snap: 3.5,
})

/** Real seconds a press stays fresh, so a spell pressed at the end of a swing still comes out. */
const FRESH = 0.35

export interface SpellHandData {
  /** Spells on the bar, by id. The first answers to `spell1`. An empty name leaves a gap. */
  slots: string[]
  /** Which slot the cast button uses. */
  selected: number
  /** What the ultimate button casts. */
  ultimate: string
  /** The spell being aimed before it's cast, when `castAssist.aimFirst` is on. */
  aiming: string | null
  /** The last attempt that failed and why, for the HUD. `at` is in game seconds. */
  refused: { spell: string; why: string; at: number } | null
}

/**
 * The spells a player has ready. Added to the player automatically, holding the
 * first eight they know. As long as nothing else changes `slots`, newly learned
 * spells fill the gaps.
 */
export const SpellHand = defineComponent<SpellHandData>('SpellHand', () => ({
  slots: [],
  selected: 0,
  ultimate: '',
  aiming: null,
  refused: null,
}))

const SLOTS = 8
const eye = new Vector3()
const look = new Vector3()
const chest = new Vector3()

/**
 * Turns the input actions into spells: `cast`, `ultimate`, `spell1` to
 * `spell8`, `spellNext`, and `spellPrev`. A spell keeps following the crosshair
 * until it goes off, so pressing and then correcting works.
 */
export class PlayerSpells {
  private readonly magic: Magic
  private want: { spell: string; button: string; until: number } | null = null
  /** The button that started what's being cast now. */
  private button: string | null = null
  private known = 0

  constructor(magic: Magic) {
    this.magic = magic
    magic.game.events.on('magic:cast', ({ entity, phase, spell }) => {
      if (phase !== 'release' || !this.mine(entity)) return
      const { tier } = magic.spell(spell)
      magic.game.input.rumble(tier * 0.26, 0.35, 0.1 + tier * 0.09)
    })
  }

  private mine(e: Entity) {
    return this.magic.game.world.get(e, Player)?.slot === 0
  }

  /** @internal */
  _step() {
    const { world } = this.magic.game
    world.each([Player, Caster], (e, p, c) => p.slot === 0 && this.drive(e, c))
  }

  private drive(e: Entity, c: CasterData) {
    const { magic } = this
    const { input, world } = magic.game
    const hand = world.get(e, SpellHand) ?? world.add(e, SpellHand())
    this.fill(hand, c)

    const now = magic.casts.get(e)
    if (!now && !hand.aiming) this.button = null
    // While a scene or a bot drives this body, its buttons do nothing.
    if (input.context !== 'gameplay' || world.get(e, PlayerControl)?.enabled === false) {
      this.want = hand.aiming = null
      if (this.button) magic.release(e)
      return
    }

    // --- choose ---
    if (input.consume('spellNext', FRESH)) this.turn(hand, 1)
    if (input.consume('spellPrev', FRESH)) this.turn(hand, -1)
    let pressed: string | null = null
    for (let i = 0; i < SLOTS; i++) {
      const button = `spell${i + 1}`
      if (!hand.slots[i] || !input.consume(button, FRESH)) continue
      hand.selected = i
      if (castAssist.numbersCast) pressed = button
    }
    if (input.consume('cast', FRESH)) pressed = 'cast'
    if (input.consume('ultimate', FRESH)) pressed = 'ultimate'

    // --- hold, aim, and let go ---
    if (now && this.button && !now.letGo) {
      const again = castAssist.toggleHold && pressed === this.button
      if (again) pressed = null
      if (castAssist.toggleHold ? again : !input.down(this.button)) magic.release(e)
    }
    if (pressed) {
      const spell = pressed === 'ultimate' ? hand.ultimate : hand.slots[hand.selected]
      if (spell) this.want = { spell, button: pressed, until: input.now + FRESH }
    }
    if (hand.aiming) this.preview(e, hand)
    if (this.want) this.attempt(e, hand)
    const cast = magic.casts.get(e)
    if (cast && this.button) magic.aim(e, this.aim(e, cast.spell))
  }

  /** The spell is shown on the ground until its button comes up. */
  private preview(e: Entity, hand: SpellHandData) {
    const { input } = this.magic.game
    const spell = hand.aiming as string
    if (input.consume('guard', FRESH) || input.buffered('dodge', FRESH)) {
      hand.aiming = this.want = null
      return
    }
    this.magic.aim(e, this.aim(e, this.magic.spell(spell)))
    if (this.want || (this.button && input.down(this.button))) return
    this.want = { spell, button: this.button ?? 'cast', until: input.now + FRESH }
  }

  private attempt(e: Entity, hand: SpellHandData) {
    const { magic } = this
    const { input, time } = magic.game
    const want = this.want as NonNullable<typeof this.want>
    const spell = magic.spell(want.spell)
    const first = castAssist.aimFirst && hand.aiming !== want.spell && input.down(want.button)
    if (first && spell.aim.at !== 'self' && spell.style.kind !== 'grow' && spell.style.kind !== 'charge') {
      hand.aiming = want.spell
      this.button = want.button
      this.want = null
      return
    }
    const why = magic.why(e, want.spell)
    if (why !== null) {
      // Being in the middle of something passes. An empty pool of mana doesn't.
      if ((why === 'busy' || why === 'casting') && input.now < want.until) return
      this.want = hand.aiming = null
      if (why === 'casting') return
      hand.refused = { spell: want.spell, why, at: time.elapsed }
      magic.game.events.emit('magic:refuse', { entity: e, spell: want.spell, why })
      magic.game.events.emit('sound', { name: 'ui/cancel', volume: 0.5 })
      return
    }
    this.want = hand.aiming = null
    if (magic.cast(e, want.spell, this.aim(e, spell))) this.button = want.button
  }

  private turn(hand: SpellHandData, by: number) {
    const n = hand.slots.length
    for (let k = 1; k <= n; k++) {
      const i = (hand.selected + by * k + n * k) % n
      if (!hand.slots[i]) continue
      hand.selected = i
      this.magic.game.events.emit('sound', { name: 'ui/move', volume: 0.35 })
      return
    }
  }

  private fill(hand: SpellHandData, c: CasterData) {
    if (this.known === c.spells.length) return
    this.known = c.spells.length
    const { book } = this.magic
    for (const id of c.spells) {
      const spell = book.get(id)
      if (!spell || hand.slots.includes(id) || hand.ultimate === id) continue
      // The strongest kind of magic gets its own button, out of reach of accidents.
      if (spell.tier === 3 && !hand.ultimate) {
        hand.ultimate = id
        continue
      }
      const gap = hand.slots.indexOf('')
      if (gap >= 0) hand.slots[gap] = id
      else if (hand.slots.length < SLOTS) hand.slots.push(id)
    }
  }

  /**
   * What's under the crosshair. The camera looks over the character's shoulder,
   * so this starts from the camera and ignores anything between the two.
   */
  aim(e: Entity, spell: SpellDef): Aim {
    const { magic } = this
    const { game } = magic
    const body = magic.bodyOf(e)
    if (!body) return {}
    chest.set(body.x, body.y + body.height * 0.7, body.z)
    const cam = game.maybe('camera')
    if (cam) {
      cam.forward(look)
      eye.copy(cam.steady.position)
      eye.addScaledVector(look, Math.max(0, (chest.x - eye.x) * look.x + (chest.y - eye.y) * look.y + (chest.z - eye.z) * look.z) + 0.4)
    } else {
      look.copy(game.world.get(e, Motor)?.intent.look ?? look.set(0, 0, -1)).normalize()
      eye.copy(chest)
    }
    const reach = spell.aim.reach ?? 40
    const ground = spell.aim.at === 'ground' || spell.aim.at === 'line'

    const locked = game.world.get(e, Fighter)?.lockOn ?? null
    const foe = locked !== null && magic.alive(locked) ? magic.bodyOf(locked) : null
    if (foe) {
      // Spells that fall somewhere need to be there first.
      const v = ground ? game.world.get(locked as Entity, Motor)?.velocity : undefined
      const lead = v ? Math.min(1.2, castTime(spell) + 0.15) : 0
      const point = new Vector3(foe.x + (v?.x ?? 0) * lead, foe.y + (ground ? 0 : foe.height * 0.55), foe.z + (v?.z ?? 0) * lead)
      return { point, target: locked, direction: point.clone().sub(chest) }
    }

    const target = spell.aim.at === 'target' ? magic.pick(e, eye, look, reach) : null
    let point = magic.sight(eye, look, reach * 1.5 + 6, e)?.clone() ?? null
    if (!point) {
      point = eye.clone().addScaledVector(look, reach)
      // Looking at the sky means far away, not straight overhead.
      if (ground) point.set(chest.x + -Math.sin(yawOf(look.x, look.z)) * reach, chest.y, chest.z - Math.cos(yawOf(look.x, look.z)) * reach)
    }
    if (ground && castAssist.snap > 0 && game.input.device !== 'keyboard') {
      const near = magic.nearest(point, castAssist.snap + (spell.aim.radius ?? 0) * 0.5, (o) => magic.hostile(e, o))
      const b = near !== null ? magic.bodyOf(near) : null
      if (b) point.set(b.x, b.y, b.z)
    }
    return { point, target, direction: point.clone().sub(chest) }
  }
}
