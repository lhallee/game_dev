import type { Element } from '@gf/core'
import type { SpellDef } from './spell.ts'

/** What upgrades can turn up or down. Every delivery and payload reads these, so an upgrade works on any spell. */
export interface SpellMods {
  /** Damage, forces, and impacts. */
  power: number
  /** Radius, and the size of everything it shows. */
  size: number
  /** Copies sent out side by side. */
  count: number
  /** Speed of whatever it throws. */
  speed: number
  /** How long lasting parts last. */
  seconds: number
  cost: number
  cooldown: number
  /** Casting speed. 1.25 gathers a quarter faster. */
  haste: number
  /** Times it happens again shortly after, each weaker. */
  echo: number
  /** Seconds that its element stays where it lands. */
  linger: number
  /** Cast as another element: colors, damage type, and what it does to the ground. */
  element: Element | null
}

export const plainMods = (): SpellMods => ({
  power: 1,
  size: 1,
  count: 1,
  speed: 1,
  seconds: 1,
  cost: 1,
  cooldown: 1,
  haste: 1,
  echo: 0,
  linger: 0,
  element: null,
})

export interface Upgrade {
  id: string
  name: string
  about: string
  apply(m: SpellMods, spell: SpellDef): void
  /** Leave out if it suits every spell. */
  suits?(spell: SpellDef): boolean
}

export const upgrades = new Map<string, Upgrade>()
export function defineUpgrade(u: Upgrade): Upgrade {
  upgrades.set(u.id, u)
  return u
}

defineUpgrade({
  id: 'split',
  name: 'Split',
  about: 'Three weaker copies, side by side.',
  apply(m) {
    m.count += 2
    m.power *= 0.55
    m.size *= 0.8
  },
  suits: (s) => s.aim.at !== 'self' && s.aim.at !== 'line' && s.style.kind !== 'channel',
})
defineUpgrade({
  id: 'vast',
  name: 'Vast',
  about: 'Half again as large. Costs a little more.',
  apply(m) {
    m.size *= 1.5
    m.cost *= 1.25
  },
})
defineUpgrade({
  id: 'fierce',
  name: 'Fierce',
  about: 'Hits much harder. Slower to come back.',
  apply(m) {
    m.power *= 1.45
    m.cooldown *= 1.2
  },
})
defineUpgrade({
  id: 'echo',
  name: 'Echo',
  about: 'Happens again a moment later at half strength.',
  apply: (m) => void (m.echo += 1),
  suits: (s) => s.style.kind !== 'channel',
})
defineUpgrade({
  id: 'lingering',
  name: 'Lingering',
  about: 'Its element stays where it lands for a while.',
  apply: (m) => void (m.linger += 6),
})
defineUpgrade({
  id: 'swift',
  name: 'Swift',
  about: 'Faster to cast and faster to land.',
  apply(m) {
    m.haste *= 1.35
    m.speed *= 1.3
  },
})
defineUpgrade({ id: 'frugal', name: 'Frugal', about: 'Costs a third less.', apply: (m) => void (m.cost *= 0.67) })
defineUpgrade({ id: 'patient', name: 'Patient', about: 'Lasts much longer.', apply: (m) => void (m.seconds *= 1.6) })
for (const [element, name] of [
  ['fire', 'Heart of Fire'],
  ['frost', 'Heart of Frost'],
  ['lightning', 'Heart of Storm'],
  ['water', 'Heart of Tide'],
  ['nature', 'Heart of Green'],
  ['void', 'Heart of Night'],
] as const)
  defineUpgrade({
    id: `heart-of-${element}`,
    name,
    about: `Casts it with ${element} instead of its own element.`,
    apply: (m) => void (m.element = element),
  })

/** Combine upgrades by id. Unknown ids are an error, because a typo would silently do nothing. */
export function combineUpgrades(ids: Iterable<string>, spell: SpellDef): SpellMods {
  const m = plainMods()
  for (const id of ids) {
    const u = upgrades.get(id)
    if (!u) throw new Error(`No spell upgrade named "${id}". Known: ${[...upgrades.keys()].join(', ')}`)
    if (!u.suits || u.suits(spell)) u.apply(m, spell)
  }
  return m
}
