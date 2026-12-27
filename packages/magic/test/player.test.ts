import { Combatant, combatModule, Fighter } from '@gf/combat'
import { at, Game, MemoryStorage, Player } from '@gf/core'
import { Motor, movementModule, PlayerControl } from '@gf/movement'
import { destructionModule, Layer, physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Caster, castAssist, magicModule, SpellHand } from '../src/index.ts'

const assist = { ...castAssist }
let game: Game | null = null
beforeEach(() => void Object.assign(castAssist, assist))
afterEach(() => {
  game?.dispose()
  game = null
  Object.assign(castAssist, assist)
})

const BAR = ['storm-needle', 'candle-to-sun', 'stillwater', 'tidecall']

/** A player on flat ground with a sword, a few spells, and one enemy ahead. */
async function play(spells = [...BAR, 'black-noon'], foeAt: [number, number] = [0, -8]) {
  const g = new Game({ id: 'magic-player', storage: new MemoryStorage() })
  game = g
  await g.use(
    physicsModule(),
    destructionModule(),
    movementModule(),
    combatModule(),
    magicModule({ ground: () => ({ height: 0, fuel: 0.6, water: false }) }),
  )
  g.service('physics').addStatic({ kind: 'box', half: [100, 1, 100] }, new Vector3(0, -1, 0), null, {
    layer: Layer.terrain,
    surface: 'grass',
  })
  const hero = g.world.spawn(
    at(0, 0, 0),
    Player(),
    Motor(),
    Combatant({ team: 'heroes', hp: 500, maxHp: 500 }),
    Fighter({ weapons: ['longsword'] }),
    Caster({ spells, mana: 500, maxMana: 500 }),
  )
  const foe = g.world.spawn(at(foeAt[0], 0, foeAt[1], Math.PI), Motor({ yaw: Math.PI }), Combatant({ team: 'foes', hp: 500, maxHp: 500 }))
  const cast: string[] = []
  g.events.on('magic:cast', (c) => void (c.phase === 'gather' && cast.push(c.spell)))
  g.advance(0.1)
  const hand = g.world.need(hero, SpellHand)
  const tap = (button: string, held = 0.05) => {
    g.input.press(button)
    g.advance(held)
    g.input.release(button)
    g.advance(1 / 60)
  }
  return { g, hero, foe, hand, cast, tap, magic: g.service('magic'), combat: g.service('combat') }
}

describe('player controls', () => {
  it('fills the bar with what the player knows, and gives the strongest its own button', async () => {
    const { hand, g, hero } = await play()
    expect(hand.slots).toEqual(BAR)
    expect(hand.ultimate).toBe('black-noon')
    g.world.need(hero, Caster).spells.push('mendsong')
    g.advance(0.05)
    expect(hand.slots).toEqual([...BAR, 'mendsong'])
  })

  it('casts nothing while something else moves the body', async () => {
    const { tap, cast, g, hero } = await play()
    const control = g.world.add(hero, PlayerControl({ enabled: false }))
    g.advance(0.05)
    tap('spell1')
    g.advance(1)
    expect(cast).toEqual([])
    control.enabled = true
    g.advance(0.5)
    tap('spell1')
    g.advance(1)
    expect(cast).toEqual(['storm-needle'])
  })

  it('casts with number keys, the cast button, and the ultimate button', async () => {
    const { tap, cast, g, hand } = await play()
    tap('spell1')
    g.advance(1)
    expect(cast).toEqual(['storm-needle'])
    tap('spell3')
    g.advance(2)
    expect(hand.selected).toBe(2)
    tap('spell1')
    g.advance(1)
    tap('cast')
    expect(cast).toEqual(['storm-needle', 'stillwater', 'storm-needle', 'storm-needle'])
    g.advance(1)
    tap('ultimate')
    expect(cast.at(-1)).toBe('black-noon')
  })

  it('only chooses with number keys when the player prefers that', async () => {
    castAssist.numbersCast = false
    const { tap, cast, hand } = await play()
    tap('spell3')
    expect(cast).toEqual([])
    expect(hand.selected).toBe(2)
    tap('cast')
    expect(cast).toEqual(['stillwater'])
  })

  it('steps through the bar and skips gaps', async () => {
    const { tap, hand } = await play()
    hand.slots[1] = ''
    tap('spellNext')
    expect(hand.selected).toBe(2)
    tap('spellPrev')
    tap('spellPrev')
    expect(hand.selected).toBe(3)
  })

  it('grows a held spell until the button comes up', async () => {
    const { g, hero, magic } = await play()
    g.input.press('spell2')
    g.advance(1.2)
    const c = magic.casts.get(hero)
    expect(c?.spell.id).toBe('candle-to-sun')
    expect(c?.released).toBe(false)
    const early = c?.charge ?? 0
    g.advance(0.5)
    expect(c?.charge).toBeGreaterThan(early)
    g.input.release('spell2')
    g.advance(0.4)
    expect(c?.released).toBe(true)
  })

  it('can hold with two presses instead', async () => {
    castAssist.toggleHold = true
    const { g, hero, magic, tap, cast } = await play()
    tap('spell2')
    g.advance(1)
    const c = magic.casts.get(hero)
    expect(c?.released).toBe(false)
    tap('spell2')
    g.advance(0.4)
    expect(c?.released).toBe(true)
    expect(cast).toEqual(['candle-to-sun'])
  })

  it('keeps following the aim until the spell goes off', async () => {
    const { g, hero, magic } = await play()
    const m = g.world.need(hero, Motor)
    m.intent.look.set(0, -0.12, -1).normalize()
    g.input.press('spell3')
    g.advance(0.1)
    const c = magic.casts.get(hero)
    const first = c?.point.clone() as Vector3
    // Motor's look comes from the camera in a real game. Here it's set by hand.
    g.system('fixed', 5, 'test:look', () => void m.intent.look.set(-1, -0.12, 0).normalize())
    g.advance(0.15)
    expect(c?.released).toBe(false)
    expect(c?.point.x).toBeLessThan(first.x - 3)
    g.input.release('spell3')
  })

  it('shows the target first when asked, and casts on letting go', async () => {
    castAssist.aimFirst = true
    const { g, hero, hand, cast, magic } = await play()
    g.input.press('spell3')
    g.advance(0.4)
    expect(cast).toEqual([])
    expect(hand.aiming).toBe('stillwater')
    expect(magic.landing(hero, magic.spell('stillwater'))?.point.z).toBeLessThan(-2)
    g.input.release('spell3')
    g.advance(0.05)
    expect(cast).toEqual(['stillwater'])
    expect(hand.aiming).toBeNull()

    g.advance(3)
    g.input.press('spell4')
    g.advance(0.2)
    g.input.press('guard')
    g.advance(0.05)
    g.input.release('guard')
    g.input.release('spell4')
    g.advance(0.3)
    expect(cast).toEqual(['stillwater'])
    expect(hand.aiming).toBeNull()
  })

  it('says why a spell would not come', async () => {
    const { g, hero, tap, hand } = await play()
    const refused: string[] = []
    g.events.on('magic:refuse', (r) => void refused.push(`${r.spell} ${r.why}`))
    g.world.need(hero, Caster).mana = 0
    g.world.need(hero, Caster).regen = 0
    tap('spell3')
    expect(refused).toEqual(['stillwater mana'])
    expect(hand.refused?.why).toBe('mana')
  })

  it('casts the next spell as soon as the last one lets it', async () => {
    const { g, tap, cast } = await play()
    tap('spell3', 0.02)
    // Too early on purpose: the first is still going.
    for (let i = 0; i < 40 && cast.length < 2; i++) tap('spell1', 0.03)
    g.advance(0.3)
    expect(cast.slice(0, 2)).toEqual(['stillwater', 'storm-needle'])
  })

  it('aims ground spells at whoever is locked on', async () => {
    const { g, hero, foe, combat, magic } = await play(BAR, [6, -7])
    combat.lockOn(hero, foe)
    g.input.press('spell3')
    g.advance(0.1)
    const c = magic.casts.get(hero)
    expect(c?.point.x).toBeCloseTo(6, 0)
    expect(c?.point.z).toBeCloseTo(-7, 0)
    g.input.release('spell3')
  })

  it('weaves a spell out of a swing that landed, and gathers faster', async () => {
    const slow = await play(BAR, [0, -1.6])
    slow.g.input.press('spell3')
    const plain = until(slow.g, () => slow.magic.casts.get(slow.hero)?.released === true)
    slow.g.dispose()

    const { g, hero, magic, combat } = await play(BAR, [0, -1.6])
    combat.press(hero, 'light')
    until(g, () => g.world.need(hero, Fighter).attack?.connected === 'hit')
    const before = g.world.need(hero, Fighter).attack
    g.input.press('spell3')
    until(g, () => magic.casts.has(hero))
    expect(magic.casts.get(hero)?.woven).toBe(true)
    expect(g.world.need(hero, Fighter).attack).not.toBe(before)
    const quick = until(g, () => magic.casts.get(hero)?.released === true)
    expect(quick).toBeLessThan(plain * 0.85)
  })

  it('never swings and casts at once, and turns a late press into a swing after the spell', async () => {
    const { g, hero, magic, tap } = await play(BAR, [0, -1.6])
    const swinging = () => g.world.need(hero, Fighter).attack !== null
    let both = false
    g.system('fixed', 450, 'watch', () => void (both ||= swinging() && magic.casts.has(hero)))

    // Asked for at the very start, it's long forgotten by the end.
    g.input.press('spell3')
    until(g, () => magic.casts.has(hero))
    tap('attack')
    until(g, () => !magic.casts.has(hero))
    g.advance(0.3)
    expect(swinging()).toBe(false)

    g.advance(12)
    g.input.release('spell3')
    g.advance(0.05)
    g.input.press('spell3')
    until(g, () => magic.casts.get(hero)?.phase === 'recover')
    tap('attack')
    expect(until(g, swinging)).toBeLessThan(0.4)
    expect(both).toBe(false)
  })
})

/** Seconds until something is true. */
function until(g: Game, done: () => boolean, most = 5): number {
  let t = 0
  while (!done()) {
    g.advance(1 / 60)
    t += 1 / 60
    if (t > most) throw new Error('It never happened')
  }
  return t
}
