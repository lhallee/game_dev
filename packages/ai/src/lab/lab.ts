import { Combatant } from '@gf/combat'
import { Reaction } from '@gf/combat/state'
import { type Entity, hashInt, Order } from '@gf/core'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { bosses } from '../bosses/define.ts'
import type { BossFight } from '../bosses/fight.ts'
import { Arena, type HeroOptions } from './arena.ts'
import { Bot, type BotSkill, skills } from './bot.ts'

export interface LabOptions {
  /** A boss or enemy by id, several bosses, or a group: `{ raider: 2, 'raider-archer': 1 }`. */
  against: string | readonly string[] | Readonly<Record<string, number>>
  bot?: BotSkill
  runs?: number
  seed?: number
  hero?: HeroOptions
  /** Healing drinks carried. Default 3 against a boss, 0 otherwise. */
  flasks?: number
  /** Seconds before a run counts as a draw. */
  limit?: number
  /** Change the scene before each run: walls, difficulty, bounds. */
  setup?: (a: Arena) => void
  /** Write down everything that happens in the first run, to read like a story. */
  log?: boolean
}

export interface AttackReport {
  used: number
  /** Times it hurt the hero, times it was blocked or parried, and the damage it did in total. */
  landed: number
  stopped: number
  damage: number
}

export interface LabReport {
  against: string
  bot: string
  runs: number
  wins: number
  losses: number
  draws: number
  /** Seconds: shortest, average, longest. */
  seconds: { min: number; mean: number; max: number }
  /** Health the hero had left after a win, 0..1. */
  spare: number
  attacks: Record<string, AttackReport>
  /** Attacks no run ever saw, and ones that were used but never landed. */
  neverUsed: string[]
  neverLanded: string[]
  /** Longest time in seconds the hero couldn't act. */
  lockdown: number
  /** Longest time without a safe moment to hit back. */
  drought: number
  /** Share of runs that reached each phase of a boss. */
  phases: Record<string, number>
  /** Damage dealt per second by the hero. */
  dps: number
  /** What happened in the first run, line by line, if you asked for it. */
  log: string[]
}

/**
 * Have bots fight something many times and report how it went. This is how to
 * tune a fight without hands: change a number, run it again, and compare.
 *
 *   console.log(describe(await runLab({ against: 'the-orrery', bot: skills.average, runs: 20 })))
 */
export async function runLab(o: LabOptions): Promise<LabReport> {
  const { bot: skill = skills.average, runs = 10, seed = 1 } = o
  const names = typeof o.against === 'string' ? [o.against] : Array.isArray(o.against) ? [...o.against] : Object.keys(o.against)
  const boss = names.every((n) => bosses.has(n))
  const limit = o.limit ?? (boss ? 480 : 90)
  const report: LabReport = {
    against:
      typeof o.against === 'string' || Array.isArray(o.against)
        ? names.join(' and ')
        : names.map((n) => `${(o.against as Record<string, number>)[n]} ${n}`).join(', '),
    bot: skill.name,
    runs,
    wins: 0,
    losses: 0,
    draws: 0,
    seconds: { min: Number.POSITIVE_INFINITY, mean: 0, max: 0 },
    spare: 0,
    attacks: {},
    neverUsed: [],
    neverLanded: [],
    lockdown: 0,
    drought: 0,
    phases: {},
    dps: 0,
    log: [],
  }
  const known = new Set<string>()
  const attack = (id: string) => (report.attacks[id] ??= { used: 0, landed: 0, stopped: 0, damage: 0 })

  for (let run = 0; run < runs; run++) {
    const runSeed = hashInt(seed, run, 5)
    const a = await Arena.create({ seed: runSeed })
    const { game, ai } = a
    const { world, events } = game
    o.setup?.(a)
    const hero = a.spawnHero({ at: [0, 0, 9], ...o.hero })
    const body = world.need(hero, Combatant)
    const motor = world.need(hero, Motor)
    const bot = new Bot(game, hero, skill, { seed: hashInt(runSeed, 2), flasks: o.flasks ?? (boss ? 3 : 0) })
    game.system('fixed', Order.fixed.intent + 20, 'lab:bot', (dt) => bot.step(dt))

    const foes: Entity[] = []
    let fight: BossFight | null = null
    if (boss) {
      fight = ai.fight(names, new Vector3(0, 0, 0), { retry: false, intro: false, start: true })
      for (const b of fight.bosses) for (const x of b.def.attacks) if (!x.hidden) known.add(x.id)
    } else {
      const squad = ai.squads.create()
      const list = typeof o.against === 'string' ? { [o.against]: 1 } : (o.against as Record<string, number>)
      const total = Object.values(list).reduce((x, y) => x + y, 0)
      let i = 0
      for (const [kind, n] of Object.entries(list))
        for (let k = 0; k < n; k++, i++) {
          const x = (i - (total - 1) / 2) * 2.2
          const e = ai.spawn(kind, [x, 0, -4 - Math.abs(x) * 0.4], {
            squad: total > 1 ? squad : undefined,
            yaw: Math.PI,
            target: hero,
            bounds: { at: new Vector3(0, 0, 0), radius: 26 },
          })
          foes.push(e)
          for (const y of ai.mind(e)?.attacks ?? []) if (!y.hidden) known.add(y.id)
        }
    }

    let dealt = 0
    const reached = new Set<string>()
    const idOf = (tags: readonly string[], attacker: Entity | null) =>
      tags.find((t) => t.startsWith('attack:'))?.slice(7) ??
      (attacker === null ? 'surroundings' : (ai.mind(attacker)?.attacking?.id ?? 'other'))
    events.on('ai:attack', (x) => attack(x.attack).used++)
    events.on('boss:moment', (m) => {
      if (m.moment === 'start' || m.moment === 'phase') reached.add(m.id)
    })
    events.on('combat:hit', (h) => {
      if (h.target !== hero) {
        if (h.attacker === hero && !h.spec.tags.includes('through')) dealt += h.damage
        return
      }
      const r = attack(idOf(h.spec.tags, h.attacker))
      if (h.result === 'hit' || h.result === 'killed') {
        r.landed++
        r.damage += h.damage
      } else if (h.result === 'blocked' || h.result === 'parried') {
        r.stopped++
        r.damage += h.damage
      }
    })

    if (o.log && run === 0) narrate(a, hero, bot, report.log)

    let stuck = 0
    let dry = 0
    const over = () => {
      if (body.dead) return true
      if (fight) return fight.state === 'ending' || fight.state === 'won'
      return foes.every((e) => !world.exists(e) || world.get(e, Combatant)?.dead)
    }
    let time = 0
    while (!over() && time < limit) {
      a.step()
      time += 1 / 60
      const kind = world.get(hero, Reaction)?.kind
      const helpless =
        body.hitstun > 0 ||
        body.staggered > 0 ||
        kind === 'airborne' ||
        kind === 'down' ||
        kind === 'rising' ||
        (motor.control === 0 && motor.drive !== null)
      stuck = helpless && !body.dead ? stuck + 1 / 60 : 0
      report.lockdown = Math.max(report.lockdown, stuck)
      const minds = fight
        ? fight.bosses.filter((b) => !b.down).map((b) => b.mind)
        : ai.minds.filter((m) => foes.includes(m.entity) && !m.dead)
      const staged = fight?.bosses.some((b) => b.staged) === true
      const open =
        staged ||
        minds.length === 0 ||
        minds.some(
          (m) => m.recall('resting') || m.recall('dazed') || m.recall('stuck') || m.helpless || (!m.attacking && ai.isOpen(m.entity)),
        )
      dry = open ? 0 : dry + 1 / 60
      report.drought = Math.max(report.drought, dry)
    }

    const won = !body.dead && over()
    if (won) {
      report.wins++
      report.spare += body.hp / body.maxHp
    } else if (body.dead) report.losses++
    else report.draws++
    report.seconds.min = Math.min(report.seconds.min, time)
    report.seconds.max = Math.max(report.seconds.max, time)
    report.seconds.mean += time / runs
    report.dps += dealt / Math.max(1, time) / runs
    for (const p of reached) report.phases[p] = (report.phases[p] ?? 0) + 1 / runs
    fight?.dispose()
    ai.dispose()
    game.dispose?.()
  }
  if (report.wins) report.spare /= report.wins
  for (const id of known) {
    const r = report.attacks[id]
    if (!r) report.neverUsed.push(id)
    else if (r.landed + r.stopped === 0) report.neverLanded.push(id)
  }
  return report
}

/** Write down a fight as it happens. */
function narrate(a: Arena, hero: Entity, bot: Bot, log: string[]) {
  const { game, ai } = a
  const { events } = game
  const who = (e: Entity | null) => (e === hero ? 'hero' : e === null ? 'nobody' : `${ai.mind(ai.ownerOf(e))?.kind ?? 'someone'} #${e}`)
  const say = (text: string) => log.push(`${ai.now.toFixed(2).padStart(6)}  ${text}`)
  const doing = new Map<Entity, string>()
  let botWas = ''
  events.on('ai:attack', (x) => say(`${who(x.entity)} starts ${x.attack}, ${ai.mind(x.entity)?.gap(hero).toFixed(1)} m away`))
  events.on('ai:attackEnd', (x) => say(`${who(x.entity)} ${x.finished ? 'finishes' : 'breaks off'} ${x.attack}`))
  events.on('ai:telegraph', (t) => say(`  warning: ${t.attack} (${t.answer}), lands in ${t.seconds.toFixed(2)} s`))
  events.on('ai:mood', (x) => say(`${who(x.entity)} is ${x.mood}`))
  events.on('ai:bark', (x) => say(`${who(x.entity)} says "${x.line}"`))
  events.on('combat:attack', (x) => x.entity === hero && say(`hero swings ${x.move}`))
  events.on(
    'combat:hit',
    (h) =>
      !h.spec.tags.includes('through') &&
      say(
        `${who(h.attacker)} ${h.result === 'hit' ? 'hits' : h.result} ${who(h.target)} for ${h.damage.toFixed(0)}${h.critical ? ', critical' : ''} [${h.spec.tags
          .filter((t) => t.startsWith('attack:'))
          .map((t) => t.slice(7))
          .join()}]`,
      ),
  )
  events.on('combat:stagger', (x) => say(`${who(x.entity)} staggers`))
  events.on('combat:death', (x) => say(`${who(x.entity)} dies`))
  events.on('boss:moment', (m) => say(`== ${m.boss.def.name}: ${m.moment} ${m.id}`))
  events.on('boss:part', (m) => say(`== ${m.boss.def.name}: ${m.part} is ${m.change}`))
  game.system('fixed', Order.fixed.contact + 20, 'lab:narrate', () => {
    for (const m of ai.minds) {
      if (doing.get(m.entity) === m.doing) continue
      doing.set(m.entity, m.doing)
      say(`    ${m.kind} #${m.entity}: ${m.doing}`)
    }
    if (bot.doing !== botWas) {
      botWas = bot.doing
      say(`    hero: ${botWas}`)
    }
  })
}

/** A report as text. */
export function describe(r: LabReport): string {
  const s = (x: number) => x.toFixed(1)
  const out = [
    `${r.against} against a ${r.bot} bot, ${r.runs} runs`,
    `  won ${r.wins}, lost ${r.losses}, undecided ${r.draws}. ${s(r.seconds.mean)} s on average (${s(r.seconds.min)} to ${s(r.seconds.max)})`,
    `  ${s(r.dps)} damage per second dealt, ${Math.round(r.spare * 100)}% health left after a win`,
    `  longest without control ${r.lockdown.toFixed(2)} s, longest without an opening ${s(r.drought)} s`,
  ]
  const phases = Object.entries(r.phases)
  if (phases.length) out.push(`  phases reached: ${phases.map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', ')}`)
  const total = Object.values(r.attacks).reduce((n, a) => n + a.damage, 0) || 1
  const rows = Object.entries(r.attacks).sort((a, b) => b[1].damage - a[1].damage)
  out.push(`  ${'attack'.padEnd(18)} used  landed  stopped  share of damage`)
  for (const [id, a] of rows)
    out.push(
      `  ${id.padEnd(18)} ${String(a.used).padStart(4)}  ${String(a.landed).padStart(6)}  ${String(a.stopped).padStart(7)}  ${`${Math.round((a.damage / total) * 100)}%`.padStart(5)}`,
    )
  if (r.neverUsed.length) out.push(`  never used: ${r.neverUsed.join(', ')}`)
  if (r.neverLanded.length) out.push(`  never landed: ${r.neverLanded.join(', ')}`)
  return out.join('\n')
}

/** Things in a report that are worth a look, in words. */
export function concerns(r: LabReport): string[] {
  const out: string[] = []
  const boss = Object.keys(r.phases).length > 0
  const rate = r.wins / r.runs
  if (r.bot === 'reckless' && boss && rate > 0)
    out.push('A player who never defends can win. Raise its damage, or shorten the time between attacks.')
  if (r.bot === 'average' && rate === 0) out.push('An average player never wins. Lengthen warnings or openings, or lower damage.')
  if (r.bot === 'expert' && rate < 0.8)
    out.push(
      `Even an expert wins only ${Math.round(rate * 100)}% of the time. Something can't be avoided. See which attack does the most damage.`,
    )
  if (r.lockdown > 1.6) out.push(`The hero couldn't act for ${r.lockdown.toFixed(1)} s in a row. Lower poise damage or space out the hits.`)
  if (r.drought > 14) out.push(`${r.drought.toFixed(0)} s passed without a safe moment to hit back. Give more attacks a \`rest\`.`)
  if (r.draws > 0) out.push(`${r.draws} of ${r.runs} runs never ended. Someone may be out of reach or stuck.`)
  if (r.neverUsed.length) out.push(`Never used: ${r.neverUsed.join(', ')}. Check their ranges, weights, and conditions.`)
  return out
}
