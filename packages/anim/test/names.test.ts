import { describe, expect, it } from 'vitest'
import { bosses, enemies } from '../../ai/src/index.ts'
import '../../ai/src/bosses/samples.ts'
import '../../ai/src/enemies/samples.ts'
import { CAST, findAct, findMotion, looks } from '../src/index.ts'
import { isCreature } from '../src/looks.ts'

/** Whether a body can show what gameplay calls `name`. */
const can = (look: string, name: string) => {
  const def = looks.get(look)
  if (!def) return false
  if (isCreature(def) && def.plan !== 'fiend') return def.plan === 'none' || findMotion(name, look) !== null
  return findAct(name, 'unarmed', look) !== null
}

describe('the ready-made enemies of @gf/ai', () => {
  it('have a body, and a motion for every attack', () => {
    const missing: string[] = []
    for (const def of [...enemies.values(), ...bosses.values()]) {
      const look = def.look ?? def.id
      if (!looks.has(look)) missing.push(`${def.id} looks like "${look}", which is not registered`)
      for (const [, name] of JSON.stringify(def).matchAll(/"anim":"([a-z-]+)"/g))
        if (!can(look, name)) missing.push(`${look} has nothing for "${name}"`)
    }
    expect(missing).toEqual([])
  })
})

describe('people', () => {
  it('can do what the AI asks of villagers', () => {
    const asked =
      'sit sit-ground sleep eat drink read pray think talk talk-explain nod shake-head shrug laugh point wave bow cheer warm-hands idle-look idle-proud idle-crossed hammer chop sweep carry cower startle roar salute kneel'
    const people = Object.keys(CAST)
    expect(asked.split(' ').filter((act) => !can(people[0], act))).toEqual([])
  })
})

describe('animals', () => {
  it('can do what the AI asks of them', () => {
    const asked =
      'alert notice bite pounce crouch hide feint howl pant eat drink graze sleep look-up burrow underground cower startle stagger'
    for (const look of ['wolf', 'deer', 'hare', 'crow']) expect(asked.split(' ').filter((act) => !can(look, act))).toEqual([])
  })
})
