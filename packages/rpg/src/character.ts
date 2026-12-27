import { type Condition, idOf, type Ref, type Story } from '@gf/story'
import { Boons } from './boons.ts'
import { Wallet } from './currency.ts'
import { Equipment } from './equipment.ts'
import { type BagRules, Inventory } from './inventory.ts'
import { type ItemStack, isEquipment, makeItem, type Slot } from './items.ts'
import { Levels } from './levels.ts'
import { type Drop, mergeDrops } from './loot.ts'
import { Masteries } from './mastery.ts'
import type { Rpg } from './rpg.ts'
import { Skills } from './skills.ts'
import { type Grant, isModifier, StatSheet } from './stats.ts'
import { type ReactionDef, Statuses, type StatusHost, type StatusMap } from './status.ts'

/**
 * Where a character's health is kept. In a game that's its `Combatant`, and
 * only combat changes it. In tests and simulations a plain number will do.
 */
export interface Body extends StatusHost {
  readonly hp: number
  /** Put health back to what a save says. */
  restore(hp: number): void
}

/** Health without a game around it. */
export class PlainBody implements Body {
  readonly map: StatusMap = new Map()
  readonly driven = false
  readonly sheet: StatSheet
  hp: number
  constructor(sheet: StatSheet) {
    this.sheet = sheet
    this.hp = this.maxHp
  }
  get maxHp(): number {
    return this.sheet.get('maxHp')
  }
  heal(amount: number) {
    this.hp = Math.min(this.maxHp, this.hp + amount * this.sheet.get('healing'))
  }
  hurt(amount: number) {
    this.hp = Math.max(0, this.hp - amount)
  }
  react(r: ReactionDef) {
    if (r.damage) this.hurt(r.damage)
  }
  restore(hp: number) {
    this.hp = hp
  }
  stop() {}
  announce() {}
}

export interface CharacterOptions {
  id: string
  name?: string
  bag?: BagRules
  slots?: readonly Slot[]
  /** Carry and pay out of someone else's bag and purse, as a party usually does. */
  shares?: Character
}

type Other = Exclude<Grant, { stat: string }>

/**
 * Everything one character is and has: stats, level, skills, items, and what
 * they've picked up along the way. The player's is `rpg.hero`.
 */
export class Character {
  readonly id: string
  readonly name: string
  readonly sheet: StatSheet
  readonly levels: Levels
  readonly skills: Skills
  readonly masteries: Masteries
  readonly boons: Boons
  readonly inventory: Inventory
  readonly equipment: Equipment
  readonly wallet: Wallet
  statuses: Statuses
  body: Body
  /** Things that didn't fit. They move in as soon as there's room. */
  readonly waiting: Drop[] = []
  /** Tries since each rare find. See `LootEntry.pity`. */
  readonly pity = new Map<string, number>()

  private readonly rpg: Rpg
  private readonly story: Story
  private readonly ownsBag: boolean
  /** Everything a source gives that isn't a stat. */
  private readonly others = new Map<string, Other[]>()
  private readonly taught = new Set<string>()
  private learned = new Set<string>()
  private readonly cooldowns = new Map<string, number>()
  private untilRegen = 1

  constructor(rpg: Rpg, o: CharacterOptions) {
    const { story } = rpg
    const { content } = story
    this.rpg = rpg
    this.story = story
    this.id = o.id
    this.name = o.name ?? (o.id === 'you' ? story.playerName : story.nameOf(o.id))
    this.sheet = new StatSheet(rpg.stats)
    this.levels = new Levels(content.all('levels')[0])
    this.levels._onLevel = (level, points) => {
      this.sheet.level = level
      this.skills.points += points
      this.body.heal(this.body.maxHp)
      story.events.emit('rpg:level', { character: this.id, level, points: this.skills.points })
    }
    const granted = this.granted.bind(this)
    this.skills = new Skills(content, {
      sheet: this.sheet,
      check: (c) => this.check(c),
      describe: (c) => story.describe(c),
      say: (key, text) => story.say(key, text),
      granted,
    })
    this.masteries = new Masteries(content, granted)
    this.masteries._onRank = (mastery, rank) => story.events.emit('rpg:mastery', { character: this.id, mastery, rank })
    this.boons = new Boons(content, granted, (c) => this.check(c))
    this.boons._changed = (boon, stacks) => story.events.emit('rpg:boon', { character: this.id, boon, stacks })

    this.ownsBag = o.shares === undefined
    if (o.shares) {
      this.inventory = o.shares.inventory
      this.wallet = o.shares.wallet
    } else {
      this.inventory = new Inventory(content, o.bag)
      this.inventory._changed = (item) => this.carried(item)
      this.wallet = new Wallet(content)
      this.wallet._changed = (currency, by) => {
        story.events.emit('rpg:money', { currency, by, now: this.wallet.count(currency) })
        this.told(currency)
      }
    }
    this.equipment = new Equipment(
      content,
      { sheet: this.sheet, inventory: this.inventory, check: (c) => this.check(c), describe: (c) => story.describe(c), granted },
      o.slots,
    )
    this.equipment._changed = (slot) => {
      story.events.emit('rpg:equip', { character: this.id, slot, item: this.equipment.get(slot)?.item ?? null })
      story.touch()
    }
    this.body = new PlainBody(this.sheet)
    this.statuses = new Statuses(rpg.statusRules, this.body)
    this.sheet.onChange(() => {
      story.events.emit('rpg:stats', { character: this.id })
      story.touch()
    })
  }

  /** @internal Move into a body in the game, or back out of it. */
  _inhabit(body: Body | null) {
    const kept = this.statuses.save()
    this.statuses.clear()
    this.body = body ?? new PlainBody(this.sheet)
    this.statuses = new Statuses(this.rpg.statusRules, this.body)
    this.statuses.load(kept)
  }

  get level(): number {
    return this.levels.level
  }
  /** A stat, or 'level'. */
  stat(id: string): number {
    return id === 'level' ? this.level : this.sheet.has(id) ? this.sheet.get(id) : 0
  }
  /** Is this true, with this character's stats and belongings? */
  check(c: Condition | undefined): boolean {
    return this.rpg.as(this, () => this.story.check(c))
  }

  // --- what they know ---

  private granted(source: string, label: string, grants: readonly Grant[], scale: number) {
    if (scale > 0) this.sheet.apply(source, grants, { label, scale })
    else this.sheet.remove(source)
    const rest = scale > 0 ? (grants.filter((g) => !isModifier(g)) as Other[]) : []
    const had = this.others.has(source)
    if (rest.length) this.others.set(source, rest)
    else this.others.delete(source)
    if (rest.length || had) this.relearn()
  }
  private relearn() {
    const now = new Set(this.taught)
    for (const list of this.others.values()) for (const g of list) if ('unlock' in g) now.add(`${g.unlock}/${g.id}`)
    const before = this.learned
    this.learned = now
    const tell = (key: string, on: boolean) => {
      const at = key.indexOf('/')
      this.story.events.emit('rpg:unlock', { character: this.id, what: key.slice(0, at), id: key.slice(at + 1), on })
    }
    for (const k of now) if (!before.has(k)) tell(k, true)
    for (const k of before) if (!now.has(k)) tell(k, false)
    this.story.events.emit('rpg:stats', { character: this.id })
    this.story.touch()
  }
  /** Whether a spell, move, recipe, or anything else has been unlocked. */
  knows(what: string, id: string): boolean {
    return this.learned.has(`${what}/${id}`)
  }
  /** Everything unlocked of one kind: `unlocked('spell')`. */
  unlocked(what: string): string[] {
    return [...this.learned].filter((k) => k.startsWith(`${what}/`)).map((k) => k.slice(what.length + 1))
  }
  /** Unlock something for good, whatever they wear or forget. */
  teach(what: string, id: string) {
    this.taught.add(`${what}/${id}`)
    this.relearn()
  }
  /** Improvements to a spell or move, by name. */
  upgradesFor(what: string, id: string): string[] {
    const out: string[] = []
    for (const list of this.others.values())
      for (const g of list) if ('upgrade' in g && g.upgrade === what && g.id === id) out.push(g.with as string)
    return out
  }
  /** Every improvement of one kind, by what it improves. */
  upgrades(what: string): Map<string, string[]> {
    const out = new Map<string, string[]>()
    for (const list of this.others.values()) {
      for (const g of list)
        if ('upgrade' in g && g.upgrade === what) out.set(g.id as string, [...(out.get(g.id as string) ?? []), g.with as string])
    }
    return out
  }
  /** Grants that only the game's own code understands. */
  customs(name: string): Extract<Grant, { custom: string }>[] {
    return [...this.others.values()].flat().filter((g): g is Extract<Grant, { custom: string }> => 'custom' in g && g.custom === name)
  }

  // --- what they have ---

  /** How many they have, counting what they wear. Works for money too. */
  count(id: string): number {
    if (this.story.content.has('currency', id)) return this.wallet.count(id)
    if (!this.story.content.has('item', id)) return 0
    return this.inventory.count(id) + this.equipment.all().filter((w) => w.stack.item === id).length
  }
  /** Carries something with this tag, in the bag or on the body. */
  hasTagged(tag: string): boolean {
    const { content } = this.story
    return [...this.inventory.stacks, ...this.equipment.all().map((w) => w.stack)].some((s) =>
      content.get('item', s.item).tags?.includes(tag),
    )
  }
  give(id: string, count = 1) {
    const { content, dice } = this.story
    if (content.has('currency', id)) {
      this.wallet.give(id, count)
      return
    }
    const def = content.get('item', id)
    if (!isEquipment(def)) this.collect([{ item: id, count }])
    else
      this.collect(Array.from({ length: count }, () => ({ item: id, count: 1, make: makeItem(content, id, { dice, level: this.level }) })))
  }
  /** Take things from the bag, then off the body if there aren't enough in the bag. */
  take(id: string, count = 1): boolean {
    if (this.story.content.has('currency', id)) return this.wallet.take(id, count)
    if (this.count(id) < count) return false
    const loose = Math.min(count, this.inventory.count(id))
    for (let n = count - loose; n > 0; n--) {
      const worn = this.equipment.all().find((w) => w.stack.item === id)
      if (worn) this.equipment._discard(worn.slot)
    }
    if (loose > 0) this.inventory.remove(id, loose)
    else this.told(id)
    return true
  }
  /** Pick things up. What doesn't fit waits in `waiting`. */
  collect(drops: readonly Drop[]) {
    const { content } = this.story
    let full = false
    for (const d of mergeDrops(drops)) {
      if (content.has('currency', d.item)) {
        this.wallet.give(d.item, d.count * this.sheet.get('goldGain'))
        continue
      }
      const over = this.inventory.add(d.item, d.count, d.make)
      if (over > 0) {
        this.waiting.push({ ...d, count: over })
        full = true
      }
    }
    if (full) this.story.events.emit('rpg:full', { character: this.id, waiting: this.waiting.length })
  }

  /** Why an item can't be used right now, or null if it can. */
  whyNotUse(uid: number): string | null {
    const s = this.inventory.find(uid)
    const def = s && this.story.content.get('item', s.item)
    if (!def || def.use === undefined) return "Can't be used"
    if ((this.cooldowns.get(def.id) ?? 0) > 0) return 'Not yet'
    if (def.level !== undefined && this.level < def.level) return `Requires level ${def.level}`
    return this.check(def.needs) ? null : `Requires ${this.story.describe(def.needs)}`
  }
  /** Eat, drink, read, or ring it. Consumables are used up. */
  use(item: number | Ref<'item'>): boolean {
    const uid = typeof item === 'number' ? item : this.inventory.stacks.find((s) => s.item === idOf(item))?.uid
    if (uid === undefined || this.whyNotUse(uid) !== null) return false
    const def = this.story.content.get('item', (this.inventory.find(uid) as ItemStack).item)
    if (def.kind === 'consumable') this.inventory.takeStack(uid, 1)
    if (def.cooldown) this.cooldowns.set(def.id, def.cooldown)
    this.story.events.emit('rpg:use', { character: this.id, item: def.id })
    this.rpg.as(this, () => this.story.apply(def.use))
    return true
  }
  /** Seconds before an item can be used again. */
  cooldownOf(item: Ref<'item'>): number {
    return Math.max(0, this.cooldowns.get(idOf(item)) ?? 0)
  }
  /** Put on whatever raises these stats most. Handy for companions and simulations. */
  wearBest(stats: readonly string[] = ['attack', 'defense', 'maxHp']) {
    const score = (s: ItemStack) =>
      this.equipment
        .compare(s)
        .reduce((sum, c) => (stats.includes(c.stat) ? sum + (c.to - c.from) / Math.max(1, Math.abs(this.rpg.stats[c.stat].base)) : sum), 0)
    for (let round = 0; round < 40; round++) {
      let best: ItemStack | null = null
      let top = 1e-6
      for (const s of this.inventory.stacks) {
        if (this.equipment.whyNot(s.item) !== null) continue
        const v = score(s)
        if (v > top) {
          top = v
          best = s
        }
      }
      if (!best || !this.equipment.equip(best.uid)) return
    }
  }

  private carried(item: string) {
    this.moveIn()
    if (item) this.told(item)
  }
  private told(item: string) {
    // Only what the player has matters to the story.
    if (this !== this.rpg.hero && this.rpg.hero !== undefined) return
    this.story.events.emit('story:item', { item, count: this.count(item) })
    this.story.signal({ type: 'item', item })
  }
  private moving = false
  private moveIn() {
    if (this.waiting.length === 0 || this.moving) return
    this.moving = true
    for (const d of this.waiting.splice(0)) {
      const over = this.inventory.add(d.item, d.count, d.make)
      if (over > 0) this.waiting.push({ ...d, count: over })
      if (over < d.count) this.told(d.item)
    }
    this.moving = false
  }

  // --- growing ---

  /** Earn experience. Returns how many levels it brought. */
  gainXp(amount: number): number {
    const xp = amount * this.sheet.get('xpGain')
    const gained = this.levels.gain(xp)
    this.story.events.emit('rpg:xp', { character: this.id, amount: xp, level: this.level, progress: this.levels.progress })
    this.story.touch()
    return gained
  }

  /** @internal */
  _tick(dt: number) {
    this.sheet.tick(dt)
    for (const [k, left] of this.cooldowns) {
      if (left <= dt) this.cooldowns.delete(k)
      else this.cooldowns.set(k, left - dt)
    }
    this.statuses.tick(dt)
    // Once a second is enough, and it keeps the numbers readable.
    this.untilRegen -= dt
    if (this.untilRegen > 1e-6) return
    this.untilRegen += 1
    const regen = this.sheet.get('hpRegen')
    if (regen > 0 && this.body.hp > 0 && this.body.hp < this.body.maxHp) this.body.heal(regen)
  }

  // --- saving ---

  save() {
    return {
      levels: this.levels.save(),
      skills: this.skills.save(),
      masteries: this.masteries.save(),
      boons: this.boons.save(),
      bag: this.ownsBag ? this.inventory.save() : null,
      wallet: this.ownsBag ? this.wallet.save() : null,
      equipment: this.equipment.save(),
      taught: [...this.taught],
      waiting: structuredClone(this.waiting),
      pity: Object.fromEntries(this.pity),
      timed: this.sheet._saveTimed(),
      statuses: this.statuses.save(),
      hp: this.body.hp,
    }
  }
  load(d: ReturnType<Character['save']>) {
    this._wipe([])
    this.levels.load(d.levels)
    this.sheet.level = this.level
    if (d.bag) this.inventory.load(d.bag)
    if (d.wallet) this.wallet.load(d.wallet)
    for (const k of d.taught) this.taught.add(k)
    this.relearn()
    this.skills.load(d.skills)
    this.masteries.load(d.masteries)
    this.boons.load(d.boons)
    this.equipment.load(d.equipment)
    this.waiting.push(...structuredClone(d.waiting).filter((w) => this.story.content.has('item', w.item)))
    for (const [k, v] of Object.entries(d.pity)) this.pity.set(k, v)
    this.sheet._loadTimed(d.timed)
    this.statuses.load(d.statuses)
    this.body.restore(Math.min(d.hp, this.body.maxHp))
  }

  /** @internal Start over, except for what `keep` names. */
  _wipe(keep: readonly string[]) {
    const has = (k: string) => keep.includes(k)
    this.statuses.clear()
    this.cooldowns.clear()
    this.sheet._loadTimed([])
    if (!has('boons')) this.boons.clear()
    if (!has('mastery')) this.masteries.reset()
    if (!has('items')) {
      this.equipment._clear()
      this.waiting.length = 0
      this.pity.clear()
      if (this.ownsBag) this.inventory.clear()
    }
    if (!has('money') && this.ownsBag) this.wallet.clear()
    if (!has('skills')) {
      // Points come back, and belong to the level that earned them.
      this.skills.respec()
      this.taught.clear()
      this.relearn()
    }
    if (!has('level')) {
      this.levels.load({ level: 1, xp: 0 })
      this.sheet.level = 1
      this.skills.points = 0
    }
    this.body.restore(this.body.maxHp)
  }
}

declare module '@gf/core' {
  interface GameEvents {
    /** A character's stats, unlocks, or upgrades changed. Read them from `rpg.character(id)`. */
    'rpg:stats': { character: string }
    'rpg:level': { character: string; level: number; points: number }
    'rpg:xp': { character: string; amount: number; level: number; progress: number }
    /** A spell, move, or recipe became known, or was lost. */
    'rpg:unlock': { character: string; what: string; id: string; on: boolean }
    'rpg:mastery': { character: string; mastery: string; rank: number }
    /** `stacks` is 0 when a boon is lost. */
    'rpg:boon': { character: string; boon: string; stacks: number }
    'rpg:equip': { character: string; slot: string; item: string | null }
    'rpg:money': { currency: string; by: number; now: number }
    'rpg:use': { character: string; item: string }
    /** The bag is full, and some things are waiting for room. */
    'rpg:full': { character: string; waiting: number }
  }
}
