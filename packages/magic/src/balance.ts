import { Combatant, combatModule } from '@gf/combat'
import { at, type Entity, Game, MemoryStorage, Transform } from '@gf/core'
import { Motor, movementModule } from '@gf/movement'
import { Layer, physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import { Field } from './cast/field.ts'
import { castTime, type SpellDef, waiveCosts } from './cast/spell.ts'
import { magicModule } from './module.ts'
import { Caster } from './types.ts'

/**
 * Measures spells by casting them, with the real rules and no picture. Nothing
 * here is guessed from a definition, so custom spells are measured the same
 * way. Import it from `@gf/magic/balance`; games don't need it at run time.
 */
export interface SpellNumbers {
  id: string
  name: string
  tier: 1 | 2 | 3
  use: string
  /** Its strength depends on how long it's held. */
  grows: boolean
  /** Seconds from the press until it goes off, held to its fullest. */
  cast: number
  cooldown: number
  mana: number
  /** Dealt by one casting to one enemy who starts 12 m away, or as close as it has to be, and doesn't resist. */
  damage: number
  /** Of that, how much came from the ground it left burning, frozen, or charged, if the enemy just stands there. */
  lingering: number
  /** Damage over the time until it can be cast again. */
  perSecond: number
  perMana: number
  /** Square meters in which enemies were hurt or held. */
  area: number
  /** Seconds that enemy couldn't act, or acted at half speed or less. */
  control: number
  /** Health it gave its caster. */
  healing: number
}

const AWAY = 12
/** Spells that don't reach that far get their enemy closer. */
const distance = ({ aim }: SpellDef) => Math.min(AWAY, aim.at === 'self' ? (aim.radius ?? AWAY) * 0.6 : (aim.reach ?? AWAY))
/** Spacing and half the width of the square of targets that measures area, in targets. */
const GAP = 4
const HALF = 6
/** Seconds to watch after the last effect ends, for burns. */
const AFTER = 4
const LONGEST = 16

interface Trial {
  damage: number
  lingering: number
  control: number
  healing: number
  reached: number
}

async function trial(spell: SpellDef, others: SpellDef[], crowd: boolean): Promise<Trial> {
  const game = new Game({ id: 'spell-balance', storage: new MemoryStorage() })
  await game.use(
    physicsModule(),
    movementModule(),
    combatModule({ control: false, feel: false }),
    magicModule({
      bare: true,
      control: false,
      spells: [...others.filter((s) => s.id !== spell.id), spell],
      climate: { windX: 0, windZ: 0, dryness: 0.4, warmth: 0.25 },
      ground: () => ({ height: 0, fuel: 0.6, water: false }),
    }),
  )
  game
    .service('physics')
    .addStatic({ kind: 'box', half: [200, 1, 200] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'grass' })
  const magic = game.service('magic')
  const combat = game.service('combat')
  const { world } = game
  waiveCosts(magic, [spell])
  const away = distance(spell)
  const hero = world.spawn(
    at(0, 0, 0),
    Motor(),
    Combatant({ team: 'heroes', hp: 1000, maxHp: 2000 }),
    Caster({ spells: [spell.id], mana: 1e5, maxMana: 1e5, regen: 0 }),
  )
  const foes: Entity[] = []
  const target = { hp: 1e7, maxHp: 1e7, team: 'foes' }
  if (crowd)
    for (let j = -HALF; j <= HALF; j++)
      for (let i = -HALF; i <= HALF; i++) foes.push(world.spawn(at(i * GAP, 0, j * GAP - AWAY), Combatant(target)))
  else foes.push(world.spawn(at(0, 0, -away, Math.PI), Motor({ yaw: Math.PI }), Combatant({ ...target, poise: 60, maxPoise: 60 })))
  game.advance(0.2)

  const out: Trial = { damage: 0, lingering: 0, control: 0, healing: 0, reached: 0 }
  const reached = new Set<Entity>()
  game.events.on('combat:hit', (h) => {
    if (h.target === hero || h.damage <= 0) return
    reached.add(h.target)
    out.damage += h.damage
    if (h.spec.tags.includes('linger') || h.spec.tags.includes('ground')) out.lingering += h.damage
  })
  const [foe] = foes
  const dt = game.time.fixedDt
  const me = world.need(hero, Combatant)
  let hp = me.hp
  const watch = (seconds: number, done?: () => boolean) => {
    for (let t = 0; t < seconds && !done?.(); t += dt) {
      game.advance(dt)
      out.healing += Math.max(0, me.hp - hp)
      hp = me.hp
      if (crowd) {
        for (const f of magic.constructs) if (f instanceof Field) for (const e of f.inside) if (e !== hero) reached.add(e)
        continue
      }
      const p = world.need(foe, Transform).position as Vector3
      const c = world.need(foe, Combatant)
      const held =
        magic.boundFor(foe) > 0 || magic.forces.holding(foe) || magic.slow.at(p, foe) <= 0.5 || (c.status.get('freeze')?.active ?? 0) > 0
      if (held || !combat.canAct(foe)) out.control += dt
    }
  }
  const aim = { point: new Vector3(0, 0, -away), direction: new Vector3(0, 0, -1), target: spell.aim.at === 'target' ? foe : null }
  if (spell.aim.at === 'direction') aim.point.y = 1
  const full = castTime(spell) - (spell.timing.recover ?? 0.25)
  if (!magic.cast(hero, spell.id, aim)) throw new Error(`"${spell.id}" couldn't be cast on open ground: ${magic.why(hero, spell.id)}`)
  if (spell.style.kind === 'ritual') watch(full + 0.1)
  else watch(full)
  magic.release(hero)
  watch(LONGEST, () => magic.constructs.length === 0 && magic.casts.size === 0)
  watch(AFTER)
  out.reached = reached.size
  game.dispose()
  return out
}

/** Cast one spell at one enemy, then into a crowd, and report what happened. */
export async function measureSpell(spell: SpellDef, others: SpellDef[] = []): Promise<SpellNumbers> {
  const duel = await trial(spell, others, false)
  const crowd = await trial(spell, others, true)
  const { cost, style, timing } = spell
  const whole = castTime(spell)
  const mana = (cost.mana ?? 0) + (style.kind === 'channel' ? (cost.manaPerSecond ?? 0) * style.seconds : 0)
  return {
    id: spell.id,
    name: spell.name,
    tier: spell.tier,
    use: spell.hints?.use ?? 'attack',
    grows: style.kind === 'grow' || style.kind === 'charge',
    cast: whole - (timing.recover ?? 0.25) - (style.kind === 'channel' ? style.seconds : 0),
    cooldown: cost.cooldown ?? 0,
    mana,
    damage: duel.damage,
    lingering: duel.lingering,
    // Charges come back one at a time, so in the long run they don't count.
    perSecond: duel.damage / Math.max(whole, cost.cooldown ?? 0),
    perMana: mana > 0 ? duel.damage / mana : 0,
    area: crowd.reached * GAP * GAP,
    control: duel.control,
    healing: duel.healing,
  }
}

export async function measureBook(spells: SpellDef[]): Promise<SpellNumbers[]> {
  const out: SpellNumbers[] = []
  for (const s of spells) out.push(await measureSpell(s, spells))
  return out
}

/**
 * Damage to one enemy that each tier should stay within, not counting what the
 * ground does afterward. Spells that grow while held are judged one tier up.
 */
export const damageGuide: Record<1 | 2 | 3, [least: number, most: number]> = { 1: [10, 45], 2: [30, 130], 3: [100, 420] }

/** What stands out, as sentences. An empty list means the book is in balance. */
export function outliers(list: SpellNumbers[], guide = damageGuide): string[] {
  const out: string[] = []
  const attacks = list.filter((n) => n.use === 'attack' || n.use === 'area')
  for (const n of attacks) {
    const least = guide[n.tier][0]
    const most = guide[Math.min(3, n.tier + (n.grows ? 1 : 0)) as 1 | 2 | 3][1]
    if (n.damage < least) out.push(`${n.id} deals ${Math.round(n.damage)}. Tier ${n.tier} attacks deal at least ${least}.`)
    if (n.damage - n.lingering > most)
      out.push(`${n.id} deals ${Math.round(n.damage - n.lingering)}. Tier ${n.tier} spells deal at most ${most}.`)
  }
  for (const tier of [1, 2, 3] as const) {
    const all = attacks.filter((n) => n.tier === tier).map((n) => n.perSecond)
    if (all.length < 3) continue
    const middle = all.sort((a, b) => a - b)[Math.floor(all.length / 2)]
    for (const n of attacks)
      if (n.tier === tier && n.perSecond > middle * 3.5)
        out.push(
          `${n.id} deals ${n.perSecond.toFixed(1)} damage per second, more than three times what's usual for tier ${tier} (${middle.toFixed(1)}).`,
        )
  }
  for (const n of list)
    if (n.control > (n.tier === 3 ? 9 : 6.5)) out.push(`${n.id} takes ${n.control.toFixed(1)} seconds of control away from one enemy.`)
  return out
}

/** The numbers as a Markdown table. */
export function balanceTable(list: SpellNumbers[]): string {
  const f = (x: number, digits = 1) => (x < 10 ** -digits / 2 ? '–' : x.toFixed(digits))
  const head = [
    'Spell',
    'Tier',
    'Cast (s)',
    'Cooldown (s)',
    'Mana',
    'Damage',
    'From the ground',
    'Per second',
    'Per mana',
    'Area (m²)',
    'Control (s)',
    'Heals',
  ]
  const rows = list.map((n) => [
    n.name,
    String(n.tier),
    f(n.cast, 2),
    f(n.cooldown),
    f(n.mana, 0),
    f(n.damage, 0),
    f(n.lingering, 0),
    f(n.perSecond),
    f(n.perMana),
    f(n.area, 0),
    f(n.control),
    f(n.healing, 0),
  ])
  return [head, head.map((_, i) => (i ? '---:' : '---')), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n')
}
