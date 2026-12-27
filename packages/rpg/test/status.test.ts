import {
  applyStatus,
  type Blow,
  coreStats,
  cure,
  DifficultyState,
  damageRules,
  defineReaction,
  defineStats,
  defineStatus,
  difficulties,
  type Fighter,
  type Grant,
  lifestealOf,
  PlainBody,
  type ReactionDef,
  StatSheet,
  Statuses,
  StatusRules,
  throughDefense,
  workOutDamage,
} from '@gf/rpg'
import { collectContent } from '@gf/story'
import { describe, expect, test } from 'vitest'
import { start } from './trial.ts'

const stats = defineStats({ ...coreStats })

/** A body that writes down what happens to it. */
class Notebook extends PlainBody {
  readonly log: string[] = []
  override hurt(amount: number, element?: string, status?: string, poise?: number) {
    this.log.push(`${status} ${Math.round(amount * 100) / 100} ${element}${poise ? ` poise ${poise}` : ''}`)
    super.hurt(amount)
  }
  override react(r: ReactionDef) {
    this.log.push(`reaction ${r.id}`)
  }
  override stop(...[seconds]: [number?]) {
    this.log.push(`stopped ${seconds}`)
  }
  override announce(...[status, active]: [string?, boolean?]) {
    this.log.push(`${active ? '+' : '-'}${status}`)
  }
}
const make = (content = {}) => {
  const sheet = new StatSheet(stats.defs)
  const body = new Notebook(sheet)
  const statuses = new Statuses(new StatusRules(collectContent({ ...content })), body)
  return { sheet, body, statuses, log: body.log }
}

describe('statuses', () => {
  test('take no share of a body that has no limit to its health, such as a boss’s armor', () => {
    const { statuses, body, log } = make()
    Object.defineProperty(body, 'maxHp', { value: Number.POSITIVE_INFINITY })
    body.hp = Number.POSITIVE_INFINITY
    statuses.apply('burn')
    statuses.tick(0.5)
    expect(log).toEqual(['+burn', 'burn 2 fire'])
    expect(body.hp).toBe(Number.POSITIVE_INFINITY)
  })

  test('build up, take hold at 100, and run out', () => {
    const { statuses, log } = make()
    expect(statuses.add('slow', 60)).toBe(false)
    expect(statuses.view()).toMatchObject([{ id: 'slow', name: 'Slowed', buildup: 0.6, left: 0, stacks: 0 }])
    expect(statuses.add('slow', 60)).toBe(true)
    expect(statuses.view()).toMatchObject([{ id: 'slow', kind: 'debuff', left: 4, stacks: 1, buildup: 1 }])
    statuses.tick(3.9)
    expect(statuses.has('slow')).toBe(true)
    statuses.tick(0.2)
    expect([statuses.has('slow'), statuses.view(), log]).toEqual([false, [], ['+slow', '-slow']])
  })

  test('buildup fades when nothing adds to it', () => {
    const { statuses } = make()
    statuses.add('slow', 60)
    statuses.tick(2)
    expect(statuses.view()[0].buildup).toBeCloseTo(0.36)
    statuses.tick(4)
    expect(statuses.view()).toEqual([])
  })

  test('resistance slows bad ones and leaves good ones alone', () => {
    const { statuses, sheet } = make()
    sheet.apply('hat', [stats.add('statusResist', 0.5)])
    statuses.add('poison', 100)
    statuses.add('haste', 100)
    expect([statuses.has('poison'), statuses.has('haste')]).toEqual([false, true])
    // A potion or a curse doesn't ask.
    statuses.apply('poison')
    expect(statuses.has('poison')).toBe(true)
  })

  test('they change stats while they last', () => {
    const { statuses, sheet } = make()
    statuses.apply('weaken')
    expect(sheet.get('attack')).toBe(7.5)
    expect(sheet.explain('attack').lines.at(-1)).toEqual({ label: 'Weakened', text: '−25%', value: -25 })
    statuses.end('weaken')
    expect(sheet.get('attack')).toBe(10)
  })

  test('damage over time adds up to what it says, whatever the frame rate', () => {
    for (const dt of [1 / 60, 0.1, 0.25, 6]) {
      const { statuses, body } = make()
      statuses.apply('burn')
      for (let t = 0; t < 6 - 1e-9; t += dt) statuses.tick(dt)
      // Twelve beats of 2 and 0.3% of full health.
      expect(body.hp).toBeCloseTo(100 - 12 * 2.3, 6)
      expect(statuses.has('burn')).toBe(false)
    }
  })

  test('some stack, and each stack counts', () => {
    const { statuses, sheet, body } = make()
    for (let i = 0; i < 5; i++) statuses.apply('poison')
    expect([statuses.stacks('poison'), sheet.get('healing')]).toEqual([3, 0.55])
    statuses.tick(1)
    expect(body.hp).toBeCloseTo(100 - 3 * 2.2)
  })

  test('another dose starts the time again', () => {
    const { statuses } = make()
    statuses.apply('slow')
    statuses.tick(3)
    statuses.add('slow', 100)
    expect(statuses.view()[0].left).toBe(4)
  })

  test('one that ignores more keeps its time', () => {
    const { statuses } = make({ stun: defineStatus({ id: 'stun', name: 'Stunned', kind: 'debuff', seconds: 2, again: 'ignore' }) })
    statuses.apply('stun')
    statuses.tick(1)
    expect(statuses.add('stun', 100)).toBe(false)
    expect(statuses.view()[0].left).toBe(1)
  })

  test('a burst happens once, with its poise', () => {
    const { statuses, log } = make()
    statuses.apply('bleed')
    expect(log.slice(0, 2)).toEqual(['+bleed', 'bleed 18 physical poise 15'])
  })

  test('being soaked puts out fire, and makes cold and lightning worse', () => {
    const { statuses, log } = make()
    statuses.apply('wet')
    statuses.add('burn', 100)
    expect(statuses.view().find((s) => s.id === 'burn')?.buildup).toBe(0.25)
    expect(statuses.add('freeze', 50)).toBe(true)
    // The water turned to ice.
    expect(statuses.has('wet')).toBe(false)
    expect(log).toContain('stopped 2.4')
  })

  test('ice breaks under a heavy blow, not a light one', () => {
    const { statuses } = make()
    statuses.apply('freeze')
    statuses.struck(29)
    expect(statuses.has('freeze')).toBe(true)
    statuses.struck(30)
    expect(statuses.has('freeze')).toBe(false)
  })

  test('shock makes everything hurt more', () => {
    const { statuses } = make()
    expect(statuses.takes).toBe(1)
    statuses.apply('shock')
    expect(statuses.takes).toBe(1.2)
  })

  test('shields soak up damage until they are gone', () => {
    const { statuses } = make({ ward: defineStatus({ id: 'ward', name: 'Ward', kind: 'buff', seconds: 5, shield: { amount: 10 } }) })
    statuses.apply('shield')
    statuses.apply('ward')
    expect(statuses.shield).toBe(35)
    expect(statuses.absorb(30)).toBe(0)
    expect([statuses.has('shield'), statuses.has('ward'), statuses.shield]).toEqual([false, true, 5])
    expect(statuses.absorb(12)).toBe(7)
    expect(statuses.has('ward')).toBe(false)
  })

  test('cures end what is bad, or only what they name', () => {
    const { statuses } = make()
    for (const s of ['poison', 'curse', 'haste']) statuses.apply(s)
    statuses.cure(['curse'])
    expect([statuses.has('poison'), statuses.has('curse')]).toEqual([true, false])
    statuses.cure()
    expect([statuses.has('poison'), statuses.has('haste')]).toEqual([false, true])
  })

  test('potions and curses reach them through the story', () => {
    const { story, hero } = start({ stats })
    story.apply([applyStatus('poison'), applyStatus('might')])
    expect([hero.statuses.has('poison'), hero.sheet.get('attack')]).toEqual([true, 12])
    story.apply(cure())
    expect([hero.statuses.has('poison'), hero.statuses.has('might')]).toEqual([false, true])
  })
})

describe('reactions', () => {
  test('lightning on someone soaked runs through the water', () => {
    const { statuses, log } = make()
    statuses.apply('wet')
    statuses.add('shock', 50)
    expect(log).toEqual(['+wet', '-wet', 'reaction surge', '+shock', 'stopped 0.5'])
    expect(statuses.has('shock')).toBe(true)
  })

  test('fire on ice uses up both', () => {
    const { statuses, log } = make()
    statuses.apply('freeze')
    log.length = 0
    statuses.apply('burn')
    expect(log).toEqual(['-freeze', 'reaction thermal-crack'])
    expect(statuses.view()).toEqual([])
    // And the other way around.
    statuses.apply('burn')
    statuses.apply('freeze')
    expect(statuses.view()).toEqual([])
  })

  test('order can matter', () => {
    const { statuses, log } = make()
    statuses.apply('burn')
    log.length = 0
    statuses.apply('wet')
    expect(log).toEqual(['-burn', 'reaction steam'])
    log.length = 0
    // Fire on water makes no steam. It only takes a while to catch.
    statuses.apply('wet')
    statuses.apply('burn')
    expect(log).toEqual(['+wet', '-wet', '+burn'])
  })

  test('games add their own, and can leave something behind', () => {
    const { statuses, log } = make({
      oily: defineStatus({ id: 'oily', name: 'Oily', kind: 'debuff', seconds: 9 }),
      flash: defineReaction({ id: 'flash', name: 'Flash fire', of: ['oily', 'burn'], leaves: 'shaken' }),
      steam: defineReaction({ id: 'steam', name: 'Fog', of: ['burn', 'wet'], uses: 'neither' }),
    })
    statuses.apply('oily')
    statuses.apply('burn')
    expect(log).toEqual(['+oily', '-oily', 'reaction flash', '+shaken'])
    expect([statuses.has('burn'), statuses.has('shaken')]).toEqual([false, true])
  })
})

describe('damage', () => {
  const sheet = (...grants: Grant[]) => {
    const s = new StatSheet(stats.defs)
    s.apply('test', [stats.set('critChance', 0), ...grants])
    return s
  }
  const deal = (blow: Blow, by: Fighter = {}, on: Fighter = {}, roll = 0.99) => workOutDamage(blow, by, on, roll)

  test('with ordinary numbers a blow does exactly what it says', () => {
    expect(deal({ damage: 20 }, { sheet: sheet(), level: 1 }, { sheet: sheet(), level: 1 })).toEqual({
      damage: 20,
      critical: false,
      steps: [],
    })
    expect(deal({ damage: 20 }).damage).toBe(20)
  })

  test('attack is for weapons, spell power for magic, and the better of the two for poison', () => {
    const by = { sheet: sheet(stats.add('attack', 5), stats.add('spellPower', 10)) }
    expect(deal({ damage: 10, tags: ['melee'] }, by).damage).toBe(15)
    expect(deal({ damage: 10, tags: ['spell'] }, by).damage).toBe(20)
    expect(deal({ damage: 10, tags: ['status'] }, by).damage).toBe(20)
    // Magic that already counted its power isn't counted twice.
    expect(deal({ damage: 10, tags: ['spell'], powered: true }, by).damage).toBe(10)
  })

  test('elements have bonuses on one side and resistance on the other', () => {
    const by = { sheet: sheet(stats.add('fireBonus', 0.5)) }
    const on = { sheet: sheet(stats.add('fireResist', 0.4), stats.add('frostResist', -0.5)) }
    expect(deal({ damage: 10, element: 'fire' }, by, on)).toMatchObject({
      damage: 9,
      steps: [
        { why: 'fire bonus', times: 1.5 },
        { why: 'fire resistance', times: 0.6 },
      ],
    })
    expect(deal({ damage: 10, element: 'frost' }, by, on).damage).toBe(15)
  })

  test('defense halves damage at 50, and matters less against higher levels', () => {
    expect([throughDefense(0, 1), throughDefense(50, 1), throughDefense(50, 11)]).toEqual([1, 0.5, 0.75])
    expect(throughDefense(-50, 1)).toBeCloseTo(1.5)
    expect(deal({ damage: 20 }, { level: 1 }, { sheet: sheet(stats.add('defense', 50)) }).damage).toBe(10)
  })

  test('critical hits come from luck or from an opening, and use the sheet for their size', () => {
    const by = { sheet: sheet(stats.set('critChance', 0.2), stats.add('critDamage', 0.5)) }
    expect([deal({ damage: 10 }, by, {}, 0.19).critical, deal({ damage: 10 }, by, {}, 0.21).critical]).toEqual([true, false])
    expect(deal({ damage: 10, critical: true }, by).damage).toBe(20)
    expect(deal({ damage: 10, critical: true }).damage).toBe(15)
  })

  test('lasting damage skips armor and never crits', () => {
    const by = { sheet: sheet(stats.set('critChance', 0.75)) }
    const on = { sheet: sheet(stats.add('defense', 500)) }
    expect(deal({ damage: 10, tags: ['status'] }, by, on, 0)).toMatchObject({ damage: 10, critical: false })
  })

  test('nobody is ever completely safe', () => {
    const on = { sheet: sheet(stats.add('defense', 99_999)) }
    expect(deal({ damage: 20 }, {}, on).damage).toBeCloseTo(20 * damageRules.least)
  })

  test('life steal is a share of what was dealt', () => {
    expect(lifestealOf(sheet(stats.add('lifesteal', 0.1)), 40)).toBe(4)
  })
})

describe('difficulty', () => {
  test('presets set every dial, and single ones can be turned', () => {
    let told = 0
    const d = new DifficultyState(() => told++)
    d.set('hard')
    expect([d.now, d.name, told]).toEqual([difficulties.hard.dials, 'hard', 1])
    d.adjust({ parryWindow: 2 })
    expect([d.name, d.now.parryWindow, d.now.damageTaken, difficulties.hard.dials.parryWindow]).toEqual(['custom', 2, 1.4, 0.9])
    expect(() => d.set('nightmare')).toThrow('There is no difficulty called "nightmare". Known ones: story, easy, normal, hard, brutal.')
  })

  test('the helping hand waits for a second defeat, and lets go after success', () => {
    const d = new DifficultyState(() => {})
    d.adaptive = true
    d.fell()
    expect(d.now).toEqual(difficulties.normal.dials)
    d.fell()
    d.fell()
    expect(d.easing).toBe(0.5)
    expect(d.now).toMatchObject({ damageTaken: 0.8, damageDealt: 1.125, aggression: 0.85, parryWindow: 1.15 })
    for (let i = 0; i < 3; i++) d.succeeded()
    expect(d.now).toEqual(difficulties.normal.dials)
    // Turned off, it does nothing.
    d.fell()
    d.fell()
    d.adaptive = false
    expect(d.now).toEqual(difficulties.normal.dials)
  })

  test('it reaches the story: fewer enemies, and events more or less often', () => {
    const { story, rpg } = start({ stats }, { difficulty: 'story' })
    expect(story.dials).toEqual({ enemyCount: 0.7, eventRate: 1 })
    rpg.difficulty.set('brutal')
    expect(story.dials.enemyCount).toBe(1.4)
  })
})
