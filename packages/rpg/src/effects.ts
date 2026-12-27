import { type Condition, conditionKind, type Effect, effectKind, idOf, type Ref, refKind } from '@gf/story'
import { rpgOf } from './rpg.ts'

/** Effects and conditions for dialogue, quests, scenes, and items. */

declare module '@gf/story' {
  interface EffectKinds {
    heal: { heal: number; share?: boolean }
    status: { status: string }
    cure: { cure: true | readonly string[] }
    xp: { xp: number }
    skillPoints: { skillPoints: number }
    boon: { boon: string }
    offer: { offer: number; tag?: string }
    shop: { shop: string }
    teach: { teach: string; id: string }
    loot: { loot: string }
    join: { join: string; level?: number }
    part: { part: string }
  }
  interface ConditionKinds {
    /** Something unlocked, as 'spell/frost-lance'. */
    learned: { learned: string }
    /** A node of a skill tree, as 'tree/node'. */
    skill: { skill: string; atLeast?: number }
    wearing: { wearing: string }
    boonHeld: { boonHeld: string }
    /** Room in the bag for something. */
    room: { room: string; count: number }
  }
}

export const heal = (amount: number): Effect => ({ heal: amount })
/** Heal a share of full health: `healShare(0.5)` is half. */
export const healShare = (share: number): Effect => ({ heal: share, share: true })
export const applyStatus = (status: Ref<'status'>): Effect => ({ status: idOf(status) })
/** End every affliction, or only those named. */
export const cure = (...statuses: Ref<'status'>[]): Effect => ({ cure: statuses.length ? statuses.map(idOf) : true })
export const giveXp = (amount: number): Effect => ({ xp: amount })
export const giveSkillPoints = (points: number): Effect => ({ skillPoints: points })
export const giveBoon = (boon: Ref<'boon'>): Effect => ({ boon: idOf(boon) })
/** Put a few boons up for choice, from one family if named. */
export const offerBoons = (count = 3, tag?: string): Effect => ({ offer: count, tag })
export const openShop = (shop: Ref<'shop'>): Effect => ({ shop: idOf(shop) })
/** Unlock a spell, move, or recipe for good. */
export const teach = (what: 'spell' | 'move' | 'recipe' | (string & {}), id: string): Effect => ({ teach: what, id })
export const giveLoot = (table: Ref<'loot'>): Effect => ({ loot: idOf(table) })
export const joinParty = (person: Ref<'person'>, level?: number): Effect => ({ join: idOf(person), level })
export const leaveParty = (person: Ref<'person'>): Effect => ({ part: idOf(person) })

/** A spell, move, or recipe the player has unlocked. */
export const hasLearned = (what: 'spell' | 'move' | 'recipe' | (string & {}), id: string): Condition => ({ learned: `${what}/${id}` })
export const hasSkill = (tree: Ref<'skillTree'>, node: string, atLeast = 1): Condition => ({ skill: `${idOf(tree)}/${node}`, atLeast })
export const isWearing = (item: Ref<'item'>): Condition => ({ wearing: idOf(item) })
export const hasBoon = (boon: Ref<'boon'>): Condition => ({ boonHeld: idOf(boon) })
export const hasRoomFor = (item: Ref<'item'>, count = 1): Condition => ({ room: idOf(item), count })

effectKind('heal', {
  apply: (e, story) => {
    const { body } = rpgOf(story).acting
    body.heal(e.share ? e.heal * body.maxHp : e.heal)
  },
  visit: (e, v) => {
    if (!(e.heal > 0)) v.error(`This heals ${e.heal}.`)
    if (e.share && e.heal > 1) v.warn(`This heals ${e.heal * 100}% of full health. \`healShare\` takes a fraction: 0.5 is half.`)
  },
  describe: (e) => (e.share ? `Heals ${Math.round(e.heal * 100)}%` : `Heals ${e.heal}`),
})
effectKind('status', {
  apply: (e, story) => rpgOf(story).acting.statuses.apply(e.status),
  visit: (e, v) => v.ref('status', e.status),
  describe: (e, n) => n('status', e.status),
})
effectKind('cure', { apply: (e, story) => rpgOf(story).acting.statuses.cure(e.cure === true ? undefined : e.cure) })
effectKind('xp', {
  apply: (e, story) => {
    const rpg = rpgOf(story)
    for (const c of rpg.characters.values()) c.gainXp(e.xp * rpg.difficulty.now.xp)
  },
  describe: (e) => `${e.xp} experience`,
})
effectKind('skillPoints', {
  apply: (e, story) => {
    const { skills } = rpgOf(story).acting
    skills.points = Math.max(0, skills.points + e.skillPoints)
    story.touch()
  },
  describe: (e) => `${e.skillPoints} skill point${e.skillPoints === 1 ? '' : 's'}`,
})
effectKind('boon', {
  apply: (e, story) => rpgOf(story).acting.boons.take(e.boon),
  visit: (e, v) => v.ref('boon', e.boon),
  describe: (e, n) => n('boon', e.boon),
})
effectKind('offer', { apply: (e, story) => void rpgOf(story).offerBoons({ count: e.offer, tag: e.tag }) })
effectKind('shop', {
  apply: (e, story) => void rpgOf(story).openShop(e.shop),
  visit: (e, v) => {
    v.ref('shop', e.shop)
    v.can('shop', e.shop)
  },
})
effectKind('teach', {
  apply: (e, story) => {
    const rpg = rpgOf(story)
    if (e.teach === 'recipe') rpg.crafting.learn(e.id)
    else rpg.acting.teach(e.teach, e.id)
  },
  visit: (e, v) => {
    if (e.teach === 'recipe') {
      v.ref('recipe', e.id)
      v.can('recipe', e.id)
    }
    v.can('learned', `${e.teach}/${e.id}`)
  },
  describe: (e, n) => n(e.teach, e.id),
})
effectKind('loot', {
  apply: (e, story) => {
    const rpg = rpgOf(story)
    rpg.acting.collect(rpg.roll(e.loot))
  },
  visit: (e, v) => {
    v.ref('loot', e.loot)
    v.can('loot', e.loot)
  },
})
effectKind('join', {
  apply: (e, story) => void rpgOf(story).join(e.join, { level: e.level }),
  visit: (e, v) => v.ref('person', e.join),
})
effectKind('part', {
  apply: (e, story) => rpgOf(story).leave(e.part),
  visit: (e, v) => v.ref('person', e.part),
})

refKind('skill node', {
  noun: 'skill',
  known: (c) => c.all('skillTree').flatMap((t) => Object.keys(t.nodes).map((n) => `${t.id}/${n}`)),
})
const split = (key: string): [string, string] => {
  const at = key.indexOf('/')
  return [key.slice(0, at), key.slice(at + 1)]
}
conditionKind('learned', {
  test: (c, story) => rpgOf(story).acting.knows(...split(c.learned)),
  describe: (c, n) => `knowing ${n(...split(c.learned))}`,
  possible: (c, p) => p.can('learned', c.learned),
  advice: (c) => `Nothing teaches it. If code does, say so with content.fromCode('learned', '${c.learned}').`,
})
conditionKind('skill', {
  test: (c, story) => rpgOf(story).acting.skills.rank(...split(c.skill)) >= (c.atLeast ?? 1),
  describe: (c) => `the skill ${split(c.skill)[1]}`,
  visit: (c, v) => v.ref('skill node', c.skill),
})
conditionKind('wearing', {
  test: (c, story) => rpgOf(story).acting.equipment.has(c.wearing),
  describe: (c, n) => `wearing ${n('item', c.wearing)}`,
  visit: (c, v) => {
    v.ref('item', c.wearing)
    v.wants('item', c.wearing)
  },
  possible: (c, p) => p.can('item', c.wearing),
  advice: () => 'Nothing gives, sells, or drops it.',
})
conditionKind('boonHeld', {
  test: (c, story) => rpgOf(story).acting.boons.stacks(c.boonHeld) > 0,
  describe: (c, n) => n('boon', c.boonHeld),
  visit: (c, v) => v.ref('boon', c.boonHeld),
})
conditionKind('room', {
  test: (c, story) => rpgOf(story).acting.inventory.room(c.room) >= c.count,
  describe: (c, n) => `room for ${c.count === 1 ? '' : `${c.count}× `}${n('item', c.room)}`,
  visit: (c, v) => v.ref('item', c.room),
})
