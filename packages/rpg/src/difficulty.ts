import { clamp } from '@gf/core'

/**
 * How hard the game is, as separate dials. 1 is normal for each. Offer the
 * presets by name and let players change single dials too.
 */
export interface Difficulty {
  /** Damage the player's side takes, and deals. */
  damageTaken: number
  damageDealt: number
  /** How many enemies a fight brings. */
  enemies: number
  /** How eagerly enemies attack, how fast they react, and how many attack at once. */
  aggression: number
  /** Length of the moment in which a raised guard parries. */
  parryWindow: number
  /** Better finds, and more experience. */
  luck: number
  xp: number
  /** How often the world throws something in the player's way. */
  events: number
}
export type DifficultyName = 'story' | 'easy' | 'normal' | 'hard' | 'brutal' | (string & {})

const normal: Difficulty = { damageTaken: 1, damageDealt: 1, enemies: 1, aggression: 1, parryWindow: 1, luck: 0, xp: 1, events: 1 }
/** Presets by name. Games can change these or add their own. */
export const difficulties: Record<string, { name: string; about: string; dials: Difficulty }> = {
  story: {
    name: 'Story',
    about: 'For following the tale. Fights are short and forgiving.',
    dials: { ...normal, damageTaken: 0.35, damageDealt: 1.6, enemies: 0.7, aggression: 0.6, parryWindow: 1.6, luck: 0.3 },
  },
  easy: {
    name: 'Easy',
    about: 'Room for mistakes.',
    dials: { ...normal, damageTaken: 0.65, damageDealt: 1.2, enemies: 0.85, aggression: 0.8, parryWindow: 1.3 },
  },
  normal: { name: 'Normal', about: 'As designed.', dials: { ...normal } },
  hard: {
    name: 'Hard',
    about: 'Enemies press harder and mistakes cost more.',
    dials: { ...normal, damageTaken: 1.4, damageDealt: 0.9, enemies: 1.2, aggression: 1.25, parryWindow: 0.9, luck: 0.1 },
  },
  brutal: {
    name: 'Brutal',
    about: 'For people who parry in their sleep.',
    dials: { ...normal, damageTaken: 2, damageDealt: 0.8, enemies: 1.4, aggression: 1.5, parryWindow: 0.75, luck: 0.25 },
  },
}

/**
 * The chosen difficulty, with an optional helping hand: after several defeats
 * in a row it quietly eases off, and it returns to normal with success. It
 * never makes the game harder than the player asked for.
 */
export class DifficultyState {
  name: DifficultyName = 'normal'
  /** Turn on to ease off after repeated defeats. */
  adaptive = false
  /** The dials as chosen, before any helping hand. */
  chosen: Difficulty = { ...normal }
  private readonly changed: () => void
  /** 0 for none to 1 for the most. */
  private help = 0

  constructor(changed: () => void) {
    this.changed = changed
  }

  set(name: DifficultyName) {
    const d = difficulties[name]
    if (!d) throw new Error(`There is no difficulty called "${name}". Known ones: ${Object.keys(difficulties).join(', ')}.`)
    this.name = name
    this.chosen = { ...d.dials }
    this.changed()
  }
  /** Change single dials. The preset's name becomes 'custom'. */
  adjust(dials: Partial<Difficulty>) {
    Object.assign(this.chosen, dials)
    this.name = 'custom'
    this.changed()
  }

  get easing(): number {
    return this.adaptive ? this.help : 0
  }
  /** The dials in effect. */
  get now(): Difficulty {
    const k = this.easing
    const d = this.chosen
    if (k === 0) return d
    return {
      ...d,
      damageTaken: d.damageTaken * (1 - 0.4 * k),
      damageDealt: d.damageDealt * (1 + 0.25 * k),
      aggression: d.aggression * (1 - 0.3 * k),
      parryWindow: d.parryWindow * (1 + 0.3 * k),
    }
  }

  /** The player fell. The first time in a while changes nothing. */
  fell() {
    this.help = clamp(this.help + (this.help === 0 && !this.warned ? 0 : 0.25), 0, 1)
    this.warned = true
    this.changed()
  }
  /** The player won something worth winning. */
  succeeded() {
    this.help = clamp(this.help - 0.2, 0, 1)
    if (this.help === 0) this.warned = false
    this.changed()
  }
  private warned = false

  save() {
    return { name: this.name, chosen: { ...this.chosen }, adaptive: this.adaptive, help: this.help, warned: this.warned }
  }
  load(d: ReturnType<DifficultyState['save']>) {
    this.name = d.name
    this.chosen = { ...normal, ...d.chosen }
    this.adaptive = d.adaptive
    this.help = d.help
    this.warned = d.warned
    this.changed()
  }
}
