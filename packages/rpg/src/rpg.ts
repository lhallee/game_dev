import { type Content, idOf, type Ref, type SimAction, type Story } from '@gf/story'
import { Character, type CharacterOptions } from './character.ts'
import { Crafting } from './crafting.ts'
import { type Difficulty, type DifficultyName, DifficultyState } from './difficulty.ts'
import { foeAtLevel, xpShare } from './foes.ts'
import { Gathering } from './gathering.ts'
import type { BagRules } from './inventory.ts'
import type { Slot } from './items.ts'
import { type Drop, mergeDrops, rollLoot } from './loot.ts'
import { Shops } from './shop.ts'
import { coreStats, type StatDef } from './stats.ts'
import { StatusRules } from './status.ts'

export interface RpgOptions {
  /** How much the player can carry. No limit by default. */
  bag?: BagRules
  /** Places to wear things. */
  slots?: readonly Slot[]
  difficulty?: DifficultyName
  /** Ease off quietly after repeated defeats. */
  adaptive?: boolean
  /**
   * What happens to loot from the defeated. 'take' puts it straight in the bag.
   * 'drop' only announces it with `rpg:loot`, for games that scatter it on the
   * ground; call `rpg.hero.collect(drops)` when it's picked up.
   */
  loot?: 'take' | 'drop'
}

const SAVE_VERSION = 1
/**
 * Changes to older saves, by the version they were written with. When the
 * shape of the data changes, raise `SAVE_VERSION` and add a step here.
 */
const migrations: Record<number, (data: any) => any> = {}

const owners = new WeakMap<Story, Rpg>()

/** The progression that belongs to a story. */
export function rpgOf(story: Story): Rpg {
  const r = owners.get(story)
  if (!r)
    throw new Error(
      'This content uses levels, items, or other parts of @gf/rpg, which this story doesn’t have. Install rpgModule() after storyModule(), or call `new Rpg(story)` in a test.',
    )
  return r
}

/** Every stat the content defines, on top of the engine's own. */
export const statsOf = (content: Content): Record<string, StatDef> =>
  Object.assign({ ...coreStats }, ...content.all('stats').map((b) => b.defs))

/**
 * Levels, skills, items, money, shops, crafting, and difficulty for one story.
 *
 * Like the story, it needs no game around it. `rpgModule` connects it to
 * combat, movement, and magic.
 */
export class Rpg {
  readonly story: Story
  readonly stats: Readonly<Record<string, StatDef>>
  readonly statusRules: StatusRules
  /** The player's character. */
  readonly hero: Character
  /** Everyone who grows: the hero and any companions, by id. The hero's id is 'you'. */
  readonly characters = new Map<string, Character>()
  readonly shops: Shops
  readonly crafting: Crafting
  readonly gathering: Gathering
  readonly difficulty: DifficultyState
  /** Whoever conditions and effects are about right now. The hero, except while a companion uses something. */
  acting: Character
  /** The shop the player is looking at. */
  shop: string | null = null
  private readonly options: RpgOptions

  constructor(story: Story, options: RpgOptions = {}) {
    if (owners.has(story)) throw new Error('This story already has an Rpg.')
    owners.set(story, this)
    this.story = story
    this.options = options
    this.stats = statsOf(story.content)
    this.statusRules = new StatusRules(story.content)
    this.hero = this.acting = new Character(this, { id: 'you', bag: options.bag, slots: options.slots })
    this.characters.set('you', this.hero)
    this.shops = new Shops(story)
    this.crafting = new Crafting(story)
    this.gathering = new Gathering(story)
    this.difficulty = new DifficultyState(() => this.applyDifficulty())
    this.difficulty.adaptive = options.adaptive ?? false
    this.difficulty.set(options.difficulty ?? 'normal')

    const facts = story.stat
    story.stat = (id) => (id === 'level' || this.stats[id] ? this.acting.stat(id) : facts(id))
    story.items = {
      count: (id) => this.acting.count(id),
      give: (id, n) => this.acting.give(id, n),
      take: (id, n) => this.acting.take(id, n),
    }
    story.onSignal((s) => {
      if (s.type === 'defeat') this.reward(s.what)
      if (s.type === 'won') this.difficulty.succeeded()
    })
    story.events.on('story:respawn', ({ why }) => {
      if (why === 'fell') this.difficulty.fell()
    })
    story.events.on('story:run', ({ change }) => {
      if (change !== 'begin' && change !== 'won' && change !== 'lost') return
      // What belonged to a run goes when it does, or when another replaces it.
      for (const c of this.characters.values()) this.endRunFor(c)
    })
    story.extend({
      name: 'rpg',
      save: () => this.save(),
      load: (d) => this.load(d),
      reset: (keep) => this.reset(keep),
      actions: () => this.actions(),
    })
  }

  /** Someone who grows, by id. */
  character(id: string): Character {
    const c = this.characters.get(id)
    if (!c)
      throw new Error(
        `"${id}" isn't in the party. Known characters: ${[...this.characters.keys()].join(', ')}. Add one with rpg.join("${id}").`,
      )
    return c
  }
  /** Bring a companion along. They share the hero's bag and purse unless told otherwise. */
  join(person: Ref<'person'>, o: Partial<CharacterOptions> & { level?: number; ownBag?: boolean } = {}): Character {
    const id = idOf(person)
    const known = this.characters.get(id)
    if (known) return known
    const c = new Character(this, { shares: o.ownBag ? undefined : this.hero, slots: this.options.slots, ...o, id })
    this.characters.set(id, c)
    if (o.level) c.levels.jumpTo(o.level)
    this.story.events.emit('rpg:party', { character: id, change: 'joined' })
    return c
  }
  leave(person: Ref<'person'>) {
    const id = idOf(person)
    if (id === 'you' || !this.characters.delete(id)) return
    this.story.events.emit('rpg:party', { character: id, change: 'left' })
  }

  /** Do something as one character, so conditions look at them and effects land on them. */
  as<T>(who: Character, fn: () => T): T {
    const before = this.acting
    // While the hero is being made there's nobody to go back to.
    this.acting = who
    try {
      return fn()
    } finally {
      this.acting = before ?? who
    }
  }

  // --- rewards ---

  /** Experience and loot for beating something. Happens by itself when the story hears of a defeat. */
  reward(foe: string, level?: number) {
    const def = this.story.content.find('foe', foe)
    if (!def) return
    const at = foeAtLevel(def, level ?? this.nextLevel ?? def.level)
    this.nextLevel = null
    for (const c of this.characters.values()) c.gainXp(at.xp * xpShare(c.level, at.level) * this.difficulty.now.xp)
    if (def.loot === undefined) return
    const drops = this.roll(def.loot, at.level)
    if (drops.length === 0) return
    const taken = this.options.loot !== 'drop'
    this.story.events.emit('rpg:loot', { from: def.id, drops, taken })
    if (taken) this.hero.collect(drops)
  }
  /** @internal The level of whatever is about to be reported as defeated. */
  nextLevel: number | null = null

  /** Roll on a loot table with the hero's luck. Nothing is picked up yet. */
  roll(table: Ref<'loot'>, level = this.hero.level): Drop[] {
    const { hero, story } = this
    const luck = hero.sheet.get('luck') + this.difficulty.now.luck
    return mergeDrops(rollLoot(story.content, table, { dice: story.dice, luck, level, check: (c) => story.check(c), pity: hero.pity }))
  }

  // --- the shop screen ---

  openShop(ref: Ref<'shop'>): boolean {
    const id = this.story.content.get('shop', ref).id
    const closed = this.shops.whyClosed(id)
    if (closed) {
      this.story.events.emit('story:refused', { entity: -1, because: closed })
      return false
    }
    this.shop = id
    this.story.events.emit('rpg:shop', { shop: id, open: true })
    return true
  }
  closeShop() {
    if (this.shop === null) return
    const id = this.shop
    this.shop = null
    this.story.events.emit('rpg:shop', { shop: id, open: false })
  }

  /** Put boons up for the hero to choose from. */
  offerBoons(o: { count?: number; tag?: string } = {}): string[] {
    const { hero, story } = this
    const offered = hero.boons.offer(story.dice, { ...o, luck: hero.sheet.get('luck') + this.difficulty.now.luck })
    if (offered.length) story.events.emit('rpg:offer', { character: hero.id, boons: [...offered] })
    return offered
  }

  // --- time and difficulty ---

  tick(dt: number) {
    for (const c of this.characters.values()) c._tick(dt)
  }
  private applyDifficulty() {
    const d = this.difficulty.now
    this.story.dials.enemyCount = d.enemies
    this.story.dials.eventRate = d.events
    this.story.events.emit('rpg:difficulty', { name: this.difficulty.name, dials: d })
  }
  private endRunFor(c: Character) {
    const { content } = this.story
    c.boons.clear(true)
    c.wallet.clear(true)
    for (const s of [...c.inventory.stacks]) if (content.get('item', s.item).perRun) c.inventory.takeStack(s.uid)
    for (const w of c.equipment.all()) if (content.get('item', w.stack.item).perRun) c.equipment._discard(w.slot)
  }

  // --- saving ---

  save() {
    return {
      version: SAVE_VERSION,
      characters: Object.fromEntries(
        [...this.characters].map(([id, c]) => [id, { name: c.name, ownBag: c.inventory !== this.hero.inventory, data: c.save() }]),
      ),
      shops: this.shops.save(),
      crafting: this.crafting.save(),
      gathering: this.gathering.save(),
      difficulty: this.difficulty.save(),
    }
  }
  load(saved: ReturnType<Rpg['save']>) {
    let d = saved
    for (let v = d.version; v < SAVE_VERSION; v++) d = migrations[v]?.(d) ?? d
    for (const id of [...this.characters.keys()]) if (id !== 'you' && !d.characters[id]) this.leave(id)
    this.hero.load(d.characters.you.data)
    for (const [id, c] of Object.entries(d.characters)) if (id !== 'you') this.join(id, { name: c.name, ownBag: c.ownBag }).load(c.data)
    this.shops.load(d.shops)
    this.crafting.load(d.crafting)
    this.gathering.load(d.gathering)
    this.difficulty.load(d.difficulty)
    this.closeShop()
  }
  /** Back to a new game. `keep` may name 'level', 'skills', 'items', 'money', 'boons', 'mastery', or 'recipes'. */
  reset(keep: readonly string[] = []) {
    this.closeShop()
    for (const id of [...this.characters.keys()]) if (id !== 'you') this.leave(id)
    this.hero._wipe(keep)
    this.shops.reset()
    if (!keep.includes('recipes')) this.crafting.reset()
    this.gathering.reset()
  }

  // --- for the simulator ---

  /** What a simulated player could do with money, tools, and time. */
  private actions(): SimAction[] {
    const { story, hero } = this
    const { content } = story
    if (hero.boons.offered.length) {
      return hero.boons.offered.map((id) => ({
        id: `boon ${id}`,
        label: `choose the boon "${content.nameOf('boon', id)}"`,
        weight: 6,
        do: () => void hero.boons.choose(id),
      }))
    }
    const out: SimAction[] = []
    for (const t of content.all('skillTree')) {
      for (const n of hero.skills.view(t.id)) {
        if (n.state !== 'available' && !(n.state === 'owned' && n.because === null)) continue
        out.push({ id: `learn ${t.id}/${n.id}`, label: `learn ${n.name}`, weight: 1.5, do: () => void hero.skills.learn(t.id, n.id) })
      }
    }
    // What a quest asks for is worth more trouble.
    const asked = new Set(
      story.quests._open().flatMap(({ objective: o }) => (o.kind === 'collect' || o.kind === 'deliver' ? [o.item] : [])),
    )
    for (const g of content.all('gather')) {
      const name = g.name ?? (g.item === undefined ? g.id : story.nameOf(idOf(g.item)))
      const sought = g.item !== undefined && asked.has(idOf(g.item))
      if (this.gathering.whyNot(g.id, hero) === null) {
        out.push({
          id: `gather ${g.id}`,
          label: `gather ${name}`,
          weight: sought ? 5 : 1.2,
          do: () => void this.gathering.gather(g.id, hero),
        })
      } else if (sought && g.regrow !== undefined && !this.gathering.isReady(g.id)) {
        out.push({ id: `regrow ${g.id}`, label: `wait for more ${name}`, weight: 4, do: () => story.clock.advance(g.regrow as number) })
      }
    }
    for (const r of content.all('recipe')) {
      if (this.crafting.whyNot(r.id, hero, r.station) !== null) continue
      out.push({
        id: `craft ${r.id}`,
        label: `make ${story.nameOf(idOf(r.makes))}`,
        weight: 0.6,
        do: () => void this.crafting.craft(r.id, hero, { station: r.station }),
      })
    }
    for (const s of content.all('shop')) {
      if (this.shops.whyClosed(s.id) !== null) continue
      for (const l of this.shops.stock(s.id, hero)) {
        if (l.left === 0 || !l.affordable) continue
        out.push({
          id: `buy ${s.id}/${l.item}`,
          label: `buy ${story.nameOf(l.item)}`,
          weight: 0.4,
          do: () => void this.shops.buy(s.id, l.index, hero),
        })
      }
      for (const stack of hero.inventory.stacks.filter((x) => s.buys?.includes(content.get('item', x.item).kind)).slice(0, 6)) {
        out.push({
          id: `sell ${stack.item}`,
          label: `sell ${story.nameOf(stack.item)}`,
          weight: 0.3,
          do: () => void this.shops.sell(s.id, stack.uid, hero, stack.count),
        })
      }
    }
    for (const f of content.all('foe')) {
      // Bosses don't wander around waiting to be hunted.
      if (f.loot === undefined || f.tags?.includes('boss')) continue
      out.push({
        id: `hunt ${f.id}`,
        label: `hunt a ${f.name}`,
        weight: 0.5,
        do: () => story.signal({ type: 'defeat', what: f.id, tags: f.tags }),
      })
    }
    return out
  }
}

declare module '@gf/core' {
  interface GameEvents {
    'rpg:party': { character: string; change: 'joined' | 'left' }
    /** Something defeated left things behind. If `taken` is false, the game still has to put them somewhere. */
    'rpg:loot': { from: string; drops: Drop[]; taken: boolean }
    /** Boons are waiting for a choice: `rpg.hero.boons.choose(id)`. */
    'rpg:offer': { character: string; boons: string[] }
    'rpg:difficulty': { name: string; dials: Difficulty }
  }
}
