import { type Condition, contentKind, type Effect, effectKind, idOf, type Made, made, type Ref, type Story } from '@gf/story'
import type { Character } from './character.ts'
import { withA } from './crafting.ts'
import { type Drop, rollLoot } from './loot.ts'
import { rpgOf } from './rpg.ts'

/** Something to pick, mine, chop, or fish: what it gives and how soon it grows back. */
export interface GatherDef {
  id: string
  name?: string
  /** What it gives: an item, or a loot table for mixed finds. */
  item?: Ref<'item'>
  loot?: Ref<'loot'>
  count?: number | readonly [min: number, max: number]
  /** Ground it's found on, for whatever scatters these over the world: 'grass', 'rock', 'shallows'. */
  on?: readonly string[]
  /** Hours until it can be gathered again. Leave out for something that's gone for good. */
  regrow?: number
  /** Tag of a tool the player has to carry: 'pickaxe'. */
  tool?: string
  level?: number
  if?: Condition
  /** Words that train masteries, besides 'gather'. */
  trains?: readonly string[]
}
export const defineGather = (gather: GatherDef): Made<'gather', GatherDef> => made('gather', gather)

declare module '@gf/story' {
  interface ContentKinds {
    gather: GatherDef
  }
  interface EffectKinds {
    gatherFrom: { gatherFrom: string; key?: string }
  }
}
contentKind('gather', {
  noun: 'gathering spot',
  visit: (g, v) => {
    v.ref('item', g.item)
    v.ref('loot', g.loot)
    if (g.loot) v.can('loot', idOf(g.loot))
    v.condition(g.if)
    if (g.item !== undefined) v.can('item', idOf(g.item))
    if (g.item === undefined && g.loot === undefined) v.error('This gives nothing. Set `item` or `loot`.')
  },
  strings: (g, add) => {
    if (g.name) add(`gather.${g.id}.name`, g.name)
  },
})
/** Gather from a spot. `key` tells spots of the same kind apart, such as 'mint-north-bank'. */
export const gatherFrom = (gather: Ref<'gather'>, key?: string): Effect => ({ gatherFrom: idOf(gather), key })
effectKind('gatherFrom', {
  apply: (e, story) => {
    const rpg = rpgOf(story)
    rpg.gathering.gather(e.gatherFrom, rpg.acting, e.key)
  },
  visit: (e, v) => v.ref('gather', e.gatherFrom),
})

/** Remembers which spots have been picked clean. */
export class Gathering {
  private readonly story: Story
  /** When each spot was last gathered, in hours. */
  private readonly taken = new Map<string, number>()

  constructor(story: Story) {
    this.story = story
  }

  /** Whether a spot has anything on it. Show or hide its model with this. */
  isReady(ref: Ref<'gather'>, key?: string): boolean {
    const g = this.story.content.get('gather', ref)
    const at = this.taken.get(`${g.id}/${key ?? ''}`)
    return at === undefined || (g.regrow !== undefined && this.story.clock.total - at >= g.regrow)
  }
  whyNot(ref: Ref<'gather'>, who: Character, key?: string): string | null {
    const { story } = this
    const g = story.content.get('gather', ref)
    if (!this.isReady(g.id, key)) return g.regrow === undefined ? 'Nothing left' : 'Not grown back yet'
    if (g.level !== undefined && who.level < g.level) return `Requires level ${g.level}`
    if (g.tool !== undefined && !who.hasTagged(g.tool)) return `Needs ${withA(g.tool)}`
    if (!who.check(g.if)) return `Requires ${story.describe(g.if)}`
    return null
  }
  /** Returns what was found, or null if there was nothing to take. */
  gather(ref: Ref<'gather'>, who: Character, key?: string): Drop[] | null {
    const { story } = this
    const g = story.content.get('gather', ref)
    if (this.whyNot(g.id, who, key) !== null) return null
    this.taken.set(`${g.id}/${key ?? ''}`, story.clock.total)
    const n = g.count === undefined ? 1 : typeof g.count === 'number' ? g.count : story.dice.int(g.count[0], g.count[1])
    const drops: Drop[] = g.item === undefined ? [] : [{ item: idOf(g.item), count: n }]
    if (g.loot !== undefined)
      drops.push(
        ...rollLoot(story.content, g.loot, {
          dice: story.dice,
          luck: who.sheet.get('luck'),
          level: who.level,
          check: (c) => who.check(c),
          pity: who.pity,
        }),
      )
    who.collect(drops)
    who.masteries.practice(['gather', ...(g.trains ?? [])], 10)
    story.events.emit('rpg:gather', { gather: g.id, key: key ?? '', drops })
    return drops
  }

  reset() {
    this.taken.clear()
  }
  save() {
    // Spots that have grown back don't need remembering.
    const now = this.story.clock.total
    return Object.fromEntries(
      [...this.taken].filter(([k, at]) => {
        const g = this.story.content.find('gather', k.split('/')[0])
        return g !== undefined && (g.regrow === undefined || now - at < g.regrow)
      }),
    )
  }
  load(d: Record<string, number>) {
    this.taken.clear()
    for (const [k, v] of Object.entries(d)) this.taken.set(k, v)
  }
}

declare module '@gf/core' {
  interface GameEvents {
    'rpg:gather': { gather: string; key: string; drops: Drop[] }
  }
}
