import type { Element } from '@gf/core'
import { type Signal, signal } from '@preact/signals'

/**
 * What each menu shows, as plain data. `@gf/kit` fills these from the game's
 * systems and replaces the functions in `actions` with real ones. Names and
 * descriptions may be string keys or finished text.
 */

/** One number on an item or character, comparable with another item's. */
export interface StatLine {
  id: string
  label: string
  value: number
  /** Which direction is an improvement. */
  better?: 'higher' | 'lower'
  show?: 'number' | 'percent' | 'signed' | 'seconds'
}

export interface ItemView {
  /** Unique per stack. */
  id: string
  name: string
  icon: string
  /** Tab it belongs under: 'weapon', 'armor', 'consumable', 'material', 'key'... */
  kind: string
  /** 0 common to 4 legendary. */
  rarity: number
  count?: number
  /** One line on what it does. */
  summary?: string
  /** Lore. */
  text?: string
  stats?: StatLine[]
  /** Extra effects, one per line. */
  effects?: string[]
  element?: Element
  value?: number
  weight?: number
  /** Which slot it can go in, if it can be worn. */
  slot?: string
  equipped?: boolean
  fresh?: boolean
  favorite?: boolean
  /** Why it can't be used, if it can't. */
  locked?: string
}

export interface EquipmentSlot {
  id: string
  label: string
  /** Shown while empty. */
  icon: string
  item: string | null
}

export interface InventoryModel {
  items: Signal<ItemView[]>
  equipment: Signal<EquipmentSlot[]>
  /** Totals with everything worn. */
  totals: Signal<StatLine[]>
  money: Signal<{ icon: string; label: string; amount: number }[]>
  burden: Signal<{ value: number; max: number } | null>
  /** Tabs, in order. */
  kinds: Signal<string[]>
  actions: {
    equip(id: string): void
    unequip(slot: string): void
    use(id: string): void
    drop(id: string): void
    move(id: string, before: string | null): void
    favorite(id: string): void
    seen(id: string): void
    /** Totals as they would be with this item worn. */
    preview(id: string): StatLine[] | null
  }
}

export interface AttributeView {
  id: string
  label: string
  icon: string
  value: number
  /** Added by equipment and effects. */
  bonus?: number
  text: string
  /** What the next point would change. */
  next?: StatLine[]
}
export interface CharacterModel {
  name: Signal<string>
  title: Signal<string>
  level: Signal<number>
  experience: Signal<{ value: number; max: number }>
  points: Signal<number>
  attributes: Signal<AttributeView[]>
  stats: Signal<{ group: string; lines: StatLine[] }[]>
  actions: { raise(attribute: string, points: number): void }
}

export interface SkillNode {
  id: string
  name: string
  icon: string
  text: string
  /** Position in the tree, in steps. */
  x: number
  y: number
  requires: string[]
  rank: number
  maxRank: number
  cost: number
  state: 'locked' | 'available' | 'owned'
  /** Larger node that changes how the character plays. */
  major?: boolean
  stats?: StatLine[]
}
export interface SkillTreeModel {
  trees: Signal<{ id: string; name: string; icon: string; nodes: SkillNode[] }[]>
  points: Signal<number>
  actions: { unlock(node: string): void; refund(): void }
}

export interface SpellView {
  id: string
  name: string
  icon: string
  element: Element
  text: string
  /** How it's performed: "Hold to charge, release to throw". */
  use?: string
  cost: number
  cooldown: number
  stats?: StatLine[]
  known: boolean
  /** How to learn it, shown while unknown. */
  hint?: string
  tier?: number
}
export interface SpellbookModel {
  spells: Signal<SpellView[]>
  /** Spell ids by slot. */
  loadout: Signal<(string | null)[]>
  /** Input actions for each slot. */
  slotActions: Signal<string[]>
  actions: { assign(slot: number, spell: string | null): void }
}

export interface QuestView {
  id: string
  title: string
  kind: 'main' | 'side' | 'contract' | 'discovery'
  state: 'active' | 'done' | 'failed'
  /** The story so far, newest last. */
  entries: string[]
  steps: { id: string; text: string; done?: boolean; optional?: boolean; count?: number; total?: number }[]
  giver?: string
  place?: string
  rewards?: { icon: string; label: string }[]
  tracked?: boolean
  fresh?: boolean
}
export interface QuestLogModel {
  quests: Signal<QuestView[]>
  actions: { track(id: string): void; showOnMap(id: string): void; seen(id: string): void }
}

export interface CodexEntry {
  id: string
  category: string
  title: string
  subtitle?: string
  icon: string
  /** Paragraphs. */
  text: string[]
  facts?: { label: string; value: string }[]
  /** For creatures: what works on them. */
  affinity?: { element: Element; effect: 'weak' | 'resists' | 'immune' }[]
  known: boolean
  fresh?: boolean
}
export interface CodexModel {
  entries: Signal<CodexEntry[]>
  categories: Signal<{ id: string; label: string; icon: string }[]>
  actions: { seen(id: string): void }
}

export interface ShopModel {
  name: Signal<string>
  keeper: Signal<{ name: string; line: string } | null>
  money: Signal<{ icon: string; label: string; amount: number }>
  stock: Signal<(ItemView & { price: number; stock?: number })[]>
  /** What the player can sell, with the price offered. */
  goods: Signal<(ItemView & { price: number })[]>
  actions: { buy(id: string, count: number): void; sell(id: string, count: number): void }
}

export interface RecipeView {
  id: string
  result: ItemView
  ingredients: { icon: string; name: string; have: number; need: number }[]
  /** How many could be made now. */
  possible: number
  category: string
  fresh?: boolean
}
export interface CraftModel {
  station: Signal<string>
  recipes: Signal<RecipeView[]>
  actions: { craft(id: string, count: number): void }
}

export interface DialogueLine {
  speaker: string
  title?: string
  text: string
  /** Image URL. */
  portrait?: string
  /** Changes the name plate's color. */
  tone?: 'normal' | 'player' | 'hostile' | 'narrator'
}
export interface DialogueChoice {
  id: string
  text: string
  /** What the choice needs or does: "Persuasion 12", "Leaves the conversation". */
  tag?: string
  /** Chance or requirement result. */
  check?: { label: string; value: number; need: number }
  locked?: string
  seen?: boolean
  leave?: boolean
}
export interface DialogueModel {
  line: Signal<DialogueLine | null>
  choices: Signal<DialogueChoice[]>
  log: Signal<DialogueLine[]>
  auto: Signal<boolean>
  /** Characters per second. 0 shows whole lines at once. */
  speed: Signal<number>
  actions: { advance(): void; choose(id: string): void; skip(): void }
}

export interface SaveSlotView {
  slot: string
  kind: 'auto' | 'quick' | 'manual'
  chapter: string
  place: string
  level?: number
  /** Seconds. */
  played: number
  savedAt: number
  /** Image URL. */
  image?: string
}
export interface SavesModel {
  slots: Signal<SaveSlotView[]>
  actions: { load(slot: string): void; save(slot: string | null): void; remove(slot: string): void }
}

export interface TitleModel {
  title: Signal<string>
  tagline: Signal<string>
  version: Signal<string>
  /** A newest save exists, so Continue comes first. */
  resume: Signal<{ chapter: string; place: string } | null>
  /** Seed for the game's seal. */
  seal: Signal<string>
  actions: { resume(): void; quit: (() => void) | null }
}
export interface NewGameOption {
  id: string
  label: string
  text: string
  value: boolean
}
export interface NewGameModel {
  difficulties: Signal<{ id: string; name: string; text: string; facts: { label: string; value: string }[] }[]>
  difficulty: Signal<string>
  options: Signal<NewGameOption[]>
  /** Ask for a name. Null skips it. */
  name: Signal<string | null>
  actions: { start(): void }
}

export interface PauseModel {
  place: Signal<string>
  chapter: Signal<string>
  /** Seconds. */
  played: Signal<number>
  objective: Signal<string>
  /** Null hides the entry. */
  canSave: Signal<boolean>
  actions: { quit(): void }
}

export interface LoadingModel {
  /** 0..1, or null when the length is unknown. */
  progress: Signal<number | null>
  /** What is happening now. */
  step: Signal<string>
  tips: Signal<string[]>
  place: Signal<string>
}

export interface TutorialView {
  id: string
  title: string
  /** Use `{action:jump}` to show the control for an action. */
  text: string
  /** Image URL. */
  image?: string
  seconds?: number
}
export interface TutorialModel {
  /** Small note beside the action. */
  hint: Signal<TutorialView | null>
  /** Full explanation, pages the player steps through. */
  lesson: Signal<TutorialView[]>
}

export interface PhotoModel {
  settings: Signal<
    {
      id: string
      label: string
      kind: 'range' | 'choice' | 'toggle'
      value: number | string | boolean
      min?: number
      max?: number
      step?: number
      options?: string[]
    }[]
  >
  actions: { set(id: string, value: number | string | boolean): void; capture(): void; reset(): void }
}

export interface DeathModel {
  title: Signal<string>
  cause: Signal<string>
  options: Signal<{ id: string; label: string; detail?: string }[]>
  actions: { choose(id: string): void }
}
export interface VictoryModel {
  title: Signal<string>
  detail: Signal<string>
  lines: Signal<{ label: string; value: string; best?: boolean }[]>
  rewards: Signal<ItemView[]>
  experience: Signal<{ gained: number; from: number; to: number; level: number; leveled?: boolean } | null>
  actions: { done(): void }
}
export interface CreditsModel {
  sections: Signal<{ heading: string; names: { name: string; role?: string }[] }[]>
  closing: Signal<string>
}

const later =
  (what: string) =>
  (..._args: any[]) =>
    console.warn(`Nothing is connected to ${what} yet`)

export const createMenuModels = () => ({
  title: {
    title: signal('Untitled'),
    tagline: signal(''),
    version: signal(''),
    resume: signal(null),
    seal: signal('seal'),
    actions: { resume: later('title.resume'), quit: null },
  } as TitleModel,
  newGame: {
    difficulties: signal([]),
    difficulty: signal('standard'),
    options: signal([]),
    name: signal(null),
    actions: { start: later('newGame.start') },
  } as NewGameModel,
  saves: {
    slots: signal([]),
    actions: { load: later('saves.load'), save: later('saves.save'), remove: later('saves.remove') },
  } as SavesModel,
  pause: {
    place: signal(''),
    chapter: signal(''),
    played: signal(0),
    objective: signal(''),
    canSave: signal(true),
    actions: { quit: later('pause.quit') },
  } as PauseModel,
  inventory: {
    items: signal([]),
    equipment: signal([]),
    totals: signal([]),
    money: signal([]),
    burden: signal(null),
    kinds: signal(['weapon', 'armor', 'consumable', 'material', 'key']),
    actions: {
      equip: later('inventory.equip'),
      unequip: later('inventory.unequip'),
      use: later('inventory.use'),
      drop: later('inventory.drop'),
      move: later('inventory.move'),
      favorite: later('inventory.favorite'),
      seen: () => {},
      preview: () => null,
    },
  } as InventoryModel,
  character: {
    name: signal(''),
    title: signal(''),
    level: signal(1),
    experience: signal({ value: 0, max: 100 }),
    points: signal(0),
    attributes: signal([]),
    stats: signal([]),
    actions: { raise: later('character.raise') },
  } as CharacterModel,
  skills: {
    trees: signal([]),
    points: signal(0),
    actions: { unlock: later('skills.unlock'), refund: later('skills.refund') },
  } as SkillTreeModel,
  spellbook: {
    spells: signal([]),
    loadout: signal([]),
    slotActions: signal(['spell1', 'spell2', 'spell3', 'spell4']),
    actions: { assign: later('spellbook.assign') },
  } as SpellbookModel,
  quests: {
    quests: signal([]),
    actions: { track: later('quests.track'), showOnMap: later('quests.showOnMap'), seen: () => {} },
  } as QuestLogModel,
  codex: { entries: signal([]), categories: signal([]), actions: { seen: () => {} } } as CodexModel,
  shop: {
    name: signal(''),
    keeper: signal(null),
    money: signal({ icon: 'coin', label: '', amount: 0 }),
    stock: signal([]),
    goods: signal([]),
    actions: { buy: later('shop.buy'), sell: later('shop.sell') },
  } as ShopModel,
  craft: { station: signal(''), recipes: signal([]), actions: { craft: later('craft.craft') } } as CraftModel,
  dialogue: {
    line: signal(null),
    choices: signal([]),
    log: signal([]),
    auto: signal(false),
    speed: signal(48),
    actions: { advance: later('dialogue.advance'), choose: later('dialogue.choose'), skip: later('dialogue.skip') },
  } as DialogueModel,
  loading: { progress: signal(0), step: signal(''), tips: signal([]), place: signal('') } as LoadingModel,
  tutorial: { hint: signal(null), lesson: signal([]) } as TutorialModel,
  photo: {
    settings: signal([]),
    actions: { set: later('photo.set'), capture: later('photo.capture'), reset: later('photo.reset') },
  } as PhotoModel,
  death: { title: signal('death.title'), cause: signal(''), options: signal([]), actions: { choose: later('death.choose') } } as DeathModel,
  victory: {
    title: signal('victory.title'),
    detail: signal(''),
    lines: signal([]),
    rewards: signal([]),
    experience: signal(null),
    actions: { done: later('victory.done') },
  } as VictoryModel,
  credits: { sections: signal([]), closing: signal('') } as CreditsModel,
})
export type MenuModels = ReturnType<typeof createMenuModels>

/** Compare two sets of stats line by line. Used for "what changes if I wear this". */
export function compareStats(
  now: readonly StatLine[],
  then: readonly StatLine[],
): (StatLine & { from: number; change: number; verdict: 'better' | 'worse' | 'same' })[] {
  const ids = [...new Set([...then, ...now].map((s) => s.id))]
  return ids.map((id) => {
    const a = now.find((s) => s.id === id)
    const b = then.find((s) => s.id === id)
    const base = (b ?? a) as StatLine
    const from = a?.value ?? 0
    const value = b?.value ?? 0
    const change = value - from
    const good = (base.better ?? 'higher') === 'higher' ? change > 0 : change < 0
    return { ...base, value, from, change, verdict: Math.abs(change) < 1e-9 ? 'same' : good ? 'better' : 'worse' }
  })
}
