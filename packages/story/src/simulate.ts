import type { BeatDef } from './campaign.ts'
import { describeCondition, idNamer } from './conditions.ts'
import { type Content, idOf } from './content.ts'
import type { DialogueDef } from './dialogue.ts'
import { Dice } from './dice.ts'
import type { EncounterDef } from './encounters.ts'
import type { Point } from './places.ts'
import type { Objective, QuestDef } from './quests.ts'
import { Story } from './story.ts'
import { survey } from './validate.ts'

/** Something a player could do next. */
export interface SimAction {
  /** The same action keeps the same id, so the simulator knows what it has tried. */
  id: string
  /** For traces: 'talk to Maren', 'say "Not today."' */
  label: string
  /** How likely it is to move the story along. Greedy players take the highest. 1 is ordinary. */
  weight?: number
  do(): void
}

/**
 * How a simulated player decides.
 *
 * - `random` does anything at all, like someone poking at the edges.
 * - `greedy` follows objectives, like someone in a hurry.
 * - `thorough` prefers whatever has been tried least across every playthrough,
 *   so it finds rare branches and endings.
 */
export type Policy = 'random' | 'greedy' | 'thorough'

export interface SimOptions {
  /** Playthroughs for each policy. */
  runs?: number
  policies?: readonly Policy[]
  seed?: number
  /** Give up on a playthrough after this many actions. */
  maxSteps?: number
  campaign?: string
  /** Prepare each new story, for example to add `@gf/rpg` or raise a stat. */
  setup?: (story: Story) => void
  /** Turns latitude and longitude into world coordinates, as in the game. Without it, any flat map will do. */
  project?: (lat: number, lon: number) => Point
}

/** A flat map around the first place given by latitude and longitude. On paper, nobody minds a few meters. */
function flatMap(content: Content): SimOptions['project'] {
  for (const { at } of content.all('place'))
    if ('lat' in at) {
      const degree = 111_320
      const narrow = Math.cos((at.lat * Math.PI) / 180)
      return (lat, lon) => ({ x: (lon - at.lon) * degree * narrow, z: (at.lat - lat) * degree })
    }
}

export interface DeadEnd {
  policy: Policy
  seed: number
  /** Actions taken before the story stopped moving. */
  steps: number
  /** What the story was waiting for. */
  waitingFor: string[]
  /** The last things the player did before that. One of them is usually to blame. */
  trace: string[]
  /** Things tried afterward, without any effect. */
  triedAfter: number
  /** Playthroughs that got stuck in the same way. */
  times: number
}
export interface SimReport {
  playthroughs: number
  /** How often each ending was reached. Endings nobody reached are listed with 0. */
  endings: Record<string, number>
  deadEnds: DeadEnd[]
  /** Playthroughs that were still going at the step limit. */
  unfinished: number
  /** Exceptions thrown while playing. */
  errors: { message: string; trace: string[] }[]
  /** Dialogue nodes and quest outcomes that no playthrough saw. */
  unseen: { nodes: string[]; outcomes: string[] }
  /** Average number of actions in a finished playthrough. */
  averageSteps: number
}

/** Play the content many times over without graphics, and report where players can end up. */
export function simulateStory(content: Content, o: SimOptions = {}): SimReport {
  const policies = o.policies ?? (['greedy', 'random', 'thorough'] as const)
  const runs = o.runs ?? 12
  const maxSteps = o.maxSteps ?? 600
  const wanted = wantedItems(content)
  const project = o.project ?? flatMap(content)
  const tried = new Map<string, number>()
  const nodes = new Set<string>()
  const outcomes = new Set<string>()
  const ends = new Map<string, DeadEnd>()
  const report: SimReport = {
    playthroughs: 0,
    endings: {},
    deadEnds: [],
    unfinished: 0,
    errors: [],
    unseen: { nodes: [], outcomes: [] },
    averageSteps: 0,
  }
  for (const c of content.all('campaign')) for (const e of c.endings) report.endings[e.id] = 0
  let finished = 0
  let total = 0

  for (const policy of policies) {
    for (let i = 0; i < runs; i++) {
      const seed = (o.seed ?? 1) * 1000 + i
      const story = new Story({ content, seed, project })
      const dice = new Dice(`${policy}:${seed}`)
      const trace: string[] = []
      report.playthroughs++
      try {
        o.setup?.(story)
        if (content.all('campaign').length) story.campaign.begin(o.campaign)
        const { how, moved } = play(story, policy, dice, tried, wanted, trace, maxSteps)
        if (story.campaign.ended) {
          report.endings[story.campaign.ended]++
          finished++
          total += trace.length
          epilogue(story, dice, trace)
        } else if (how === 'limit') report.unfinished++
        else if (content.all('campaign').length) {
          const waitingFor = whatNow(story)
          const key = waitingFor.join('|')
          const known = ends.get(key)
          if (known) known.times++
          else
            ends.set(key, {
              policy,
              seed,
              steps: moved,
              waitingFor,
              trace: trace.slice(Math.max(0, moved - 12), moved),
              triedAfter: trace.length - moved,
              times: 1,
            })
        }
      } catch (err) {
        const message = (err as Error).message
        if (!report.errors.some((e) => e.message === message)) report.errors.push({ message, trace: trace.slice(-14) })
      }
      for (const s of story.dialogue.seen) nodes.add(s)
      for (const q of content.all('quest')) {
        const out = story.quests.outcome(q.id)
        if (out) outcomes.add(`${q.id}/${out}`)
      }
    }
  }
  report.deadEnds = [...ends.values()].sort((a, b) => b.times - a.times)
  report.averageSteps = finished ? total / finished : 0
  for (const d of content.all('dialogue') as readonly DialogueDef[]) {
    if (!d.ambient) for (const n of Object.keys(d.nodes)) if (!nodes.has(`${d.id}/${n}`)) report.unseen.nodes.push(`${d.id}/${n}`)
  }
  for (const q of content.all('quest') as readonly QuestDef[])
    for (const n of Object.keys(q.outcomes)) if (!outcomes.has(`${q.id}/${n}`)) report.unseen.outcomes.push(`${q.id}/${n}`)
  return report
}

/**
 * Play ahead until a part of the campaign begins, and return that story. Its
 * `save()` puts a real game there, in a state a player could have reached:
 * quests, items, people met, and everything else. Null if no simulated player
 * got that far.
 */
export function playAhead(
  content: Content,
  part: string,
  o: Pick<SimOptions, 'campaign' | 'maxSteps' | 'seed' | 'setup' | 'project'> = {},
): Story | null {
  const wanted = wantedItems(content)
  const project = o.project ?? flatMap(content)
  // Someone in a hurry gets there most of the time. Otherwise try what others haven't.
  for (const policy of ['greedy', 'thorough'] as const) {
    const tried = new Map<string, number>()
    for (let i = 0; i < 12; i++) {
      const seed = (o.seed ?? 1) * 1000 + i
      const story = new Story({ content, seed, project })
      o.setup?.(story)
      story.campaign.begin(o.campaign)
      const there = () => story.campaign.is(part, 'active')
      if (there() || play(story, policy, new Dice(`${policy}:${seed}`), tried, wanted, [], o.maxSteps ?? 600, there).how === 'there')
        return story
    }
  }
  return null
}

/** Times each action is tried without anything coming of it before the player gives up on it. Choices in a talk are only worth trying once. */
const patience = (id: string) => (id.startsWith('say ') || id.startsWith('scene ') ? 1 : 4)
/** Actions without any progress in the story after which a playthrough counts as stuck. */
const LOST = 260

interface Outcome {
  how: 'done' | 'stuck' | 'limit' | 'there'
  /** Length of the trace when the story last moved. */
  moved: number
}
function play(
  story: Story,
  policy: Policy,
  dice: Dice,
  tried: Map<string, number>,
  wanted: Map<string, number>,
  trace: string[],
  maxSteps: number,
  /** Where to stop, if not at the end. */
  there?: () => boolean,
): Outcome {
  // How often each action has been tried since something last changed, including ones that aren't possible at this hour.
  const spent = new Map<string, number>()
  const most = new Map<string, number>()
  let before = ''
  let moved = 0
  for (let step = 0; step < maxSteps; step++) {
    if (there?.()) return { how: 'there', moved }
    if (story.campaign.ended) return { how: 'done', moved }
    if (pass(story)) continue
    const now = progressOf(story)
    if (now !== before) {
      before = now
      moved = trace.length
      spent.clear()
    }
    // Saving up counts as getting somewhere, even while the story stands still.
    for (const [id, need] of wanted) {
      const share = Math.floor(10 * Math.min(1, story.items.count(id) / need))
      if (share <= (most.get(id) ?? 0)) continue
      most.set(id, share)
      spent.clear()
    }
    const open = actionsFor(story)
    for (const a of open) if (!spent.has(a.id)) spent.set(a.id, 0)
    if (open.length === 0 || trace.length - moved >= LOST || [...spent].every(([id, n]) => n >= patience(id)))
      return { how: 'stuck', moved }
    const pick = choose(open, policy, dice, spent, tried)
    spent.set(pick.id, (spent.get(pick.id) ?? 0) + 1)
    tried.set(pick.id, (tried.get(pick.id) ?? 0) + 1)
    trace.push(pick.label)
    pick.do()
    story.settle()
  }
  return { how: 'limit', moved }
}

function choose(open: SimAction[], policy: Policy, dice: Dice, spent: Map<string, number>, tried: Map<string, number>): SimAction {
  // Whatever just led nowhere is less tempting now.
  const appeal = (a: SimAction) => (a.weight ?? 1) / (1 + 3 * (spent.get(a.id) ?? 0))
  if (policy === 'random') return dice.weighted(open, (a) => Math.sqrt(appeal(a))) ?? open[0]
  // A thorough player prefers what nobody has tried, and comes back to side business less often than to the story.
  const score =
    policy === 'greedy'
      ? appeal
      : (a: SimAction) =>
          Math.min(5, appeal(a)) - (10 * (tried.get(a.id) ?? 0)) / Math.max(0.2, a.weight ?? 1) - 40 * (spent.get(a.id) ?? 0)
  let best: SimAction[] = []
  let top = Number.NEGATIVE_INFINITY
  for (const a of open) {
    const s = score(a)
    if (s > top) {
      top = s
      best = []
    }
    if (s === top) best.push(a)
  }
  return dice.pick(best)
}

/** Most games go on after the ending, so look in on everyone once more. */
function epilogue(story: Story, dice: Dice, trace: string[]) {
  const visited = new Set<string>()
  for (let step = 0; step < 80; step++) {
    if (pass(story)) continue
    const next = story.busy ? dice.pick(actionsFor(story)) : actionsFor(story).find((a) => a.id.startsWith('talk ') && !visited.has(a.id))
    if (!next) return
    if (!story.busy) visited.add(next.id)
    trace.push(next.label)
    next.do()
    story.settle()
  }
}

/** Get through anything that needs no decision. Returns true if something was passed. */
function pass(story: Story): boolean {
  const scene = story.scenes.view
  if (scene) {
    if (scene.choices.length) return false
    // Watch a little more if it can't be skipped.
    if (!story.scenes.skip()) story.update(1)
    return true
  }
  const talk = story.dialogue.view
  if (talk && talk.choices.length === 0 && !talk.interrupt) {
    story.dialogue.next()
    return true
  }
  return false
}

/** Everything the player could do from here. */
export function actionsFor(story: Story): SimAction[] {
  const { content, places, people } = story
  const scene = story.scenes.view
  if (scene?.choices.length) {
    return scene.choices.map((c) => ({
      id: `scene ${scene.scene}/${c.index}`,
      label: `choose "${c.text}"`,
      do: () => story.scenes.choose(c.index),
    }))
  }
  const talk = story.dialogue.view
  if (talk) {
    if (talk.choices.length) {
      const says: SimAction[] = talk.choices
        .filter((c) => c.available)
        .map((c) => ({
          id: `say ${talk.dialogue}/${talk.node}/${c.text}`,
          label: `say "${c.text}"`,
          weight: c.seen ? 1 : 3,
          do: () => story.dialogue.choose(c.index),
        }))
      // Walking off in the middle only matters where the writer planned for it.
      const left = content.find('dialogue', talk.dialogue)?.interrupted?.left !== undefined
      if (left || says.length === 0)
        says.push({ id: `say ${talk.dialogue}/${talk.node}/(leave)`, label: 'walk away', weight: 0.2, do: () => story.dialogue.leave() })
      return says
    }
    return [
      { id: `hear out ${talk.dialogue}/${talk.node}`, label: 'keep listening', do: () => story.dialogue.next() },
      { id: `cut in ${talk.dialogue}/${talk.node}`, label: `cut in: "${talk.interrupt?.text}"`, do: () => story.dialogue.cutIn() },
    ]
  }
  const fights = story.encounters.active
  if (fights.length) {
    return fights.map((id) => ({ id: `win ${id}`, label: `win the fight "${id.split('#')[0]}"`, do: () => win(story, id) }))
  }

  const out: SimAction[] = []
  const run = story.run.view()
  if (run?.state === 'choosing') {
    return run.doors.map((d) => ({
      id: `door ${run.depth}/${d.room}/${d.reward?.id}`,
      label: `take the door to ${d.name || d.room}`,
      do: () => story.run.open(d.index),
    }))
  }
  if (run?.state === 'inside')
    out.push({ id: `clear ${run.depth}`, label: `leave ${run.room?.name || run.room?.id}`, weight: 5, do: () => story.run.clear() })

  const go = (place: string) => {
    const p = places.positionOf(place)
    places.movePlayer(p.x, p.z)
  }
  const find = (person: string) => {
    // Nobody knocks at midnight.
    for (const hour of [9, 14, 19]) {
      if (people.is(person, 'awake')) break
      story.clock.skipTo(hour)
      people._update()
    }
    const at = people.position(person)
    if (at) places.movePlayer(at.x, at.z)
  }

  for (const person of people.ids) {
    if (!people.is(person, 'alive') || !story.dialogue.available(person)) continue
    const news = !people.is(person, 'met')
    out.push({
      id: `talk ${person}`,
      label: `talk to ${story.nameOf(person)}`,
      weight: news ? 5 : 3,
      do: () => {
        find(person)
        story.dialogue.talkTo(person)
      },
    })
  }
  for (const { quest, stage, id, objective, have } of story.quests._open()) {
    const act = pursue(story, objective, have, go, find)
    if (act) out.push({ id: `${quest}/${stage}/${id}`, label: act.label, weight: objective.optional ? 4 : 8, do: act.do })
  }
  for (const p of content.all('place')) {
    if (places.isInside(p.id)) continue
    out.push({ id: `go ${p.id}`, label: `go to ${p.name}`, weight: places.found.has(p.id) ? 0.5 : 2, do: () => go(p.id) })
  }
  if (story.journey.route) out.push({ id: 'travel', label: 'travel for a day', weight: 6, do: () => travel(story) })
  for (const e of content.all('encounter')) {
    if (e.trigger === 'manual' || story.encounters.won.has(e.id)) continue
    // Fights that start on arrival need a fresh arrival.
    if (places.isInside(e.at))
      out.push({
        id: `fight ${e.id}`,
        label: `look for trouble at ${story.nameOf(idOf(e.at))}`,
        do: () => void story.encounters.start(e.id),
      })
  }
  for (const ext of story.extensions) out.push(...(ext.actions?.() ?? []))
  for (const [hour, name] of [
    [7, 'morning'],
    [13, 'afternoon'],
    [19, 'evening'],
    [23, 'night'],
  ] as const) {
    out.push({ id: `wait ${hour}`, label: `wait until ${name}`, weight: 0.2, do: () => story.clock.skipTo(hour) })
  }
  out.push({ id: 'wait days', label: 'wait three days', weight: 0.1, do: () => story.clock.advance(72) })
  return out
}

/** Do what an objective asks, assuming the player is able to. */
function pursue(
  story: Story,
  o: Objective,
  have: number,
  go: (place: string) => void,
  find: (person: string) => void,
): { label: string; do(): void } | null {
  const name = (id: string) => story.nameOf(id)
  if (o.kind === 'reach') return { label: `go to ${name(o.place)}`, do: () => go(o.place) }
  if (o.kind === 'discover' && story.content.has('place', o.what)) return { label: `find ${name(o.what)}`, do: () => go(o.what) }
  if (o.kind === 'talk' || o.kind === 'deliver') {
    const who = o.kind === 'talk' ? o.person : o.to
    if (!story.people.is(who, 'alive') || !story.dialogue.available(who)) return null
    return {
      label: `talk to ${name(who)}`,
      do: () => {
        find(who)
        story.dialogue.talkTo(who)
      },
    }
  }
  if (o.kind === 'defeat') {
    const foes = story.encounters._tally(o.foe, o.at)
    const next = foes?.fights[0]
    if (foes && !next && foes.coming === 0) return null
    return {
      label: `defeat ${o.count - have} × ${o.foe}`,
      do: () => {
        if (o.at !== undefined || next) go(o.at ?? idOf((next as EncounterDef).at))
        // Arriving may have started the fight that has them.
        if (next && !story.encounters.isActive(next.id)) story.encounters.start(next.id)
        const waiting = story.encounters.active[0]
        if (waiting) win(story, waiting)
        // Nothing the story knows of has them, so trust the game to.
        else if (!next) for (let i = have; i < o.count; i++) story.signal({ type: 'defeat', what: o.foe })
      },
    }
  }
  if (o.kind === 'collect') {
    // With real item definitions, things have to come from somewhere.
    if (story.content.ids('item').length) return null
    return { label: `find ${o.count} × ${o.item}`, do: () => story.items.give(o.item, o.count - story.items.count(o.item)) }
  }
  if (o.kind === 'escort') {
    return {
      label: `bring ${name(o.person)} to ${name(o.to)}`,
      do: () => {
        go(o.to)
        story.escorted(o.person, o.to)
      },
    }
  }
  if (o.kind === 'survive' || (o.kind === 'protect' && o.seconds !== undefined)) {
    const seconds = o.seconds as number
    return {
      label: `hold out for ${seconds} seconds`,
      do: () => {
        if (o.kind === 'survive' && o.at !== undefined) go(o.at)
        for (let t = 0; t < seconds + 1; t++) story.update(1)
      },
    }
  }
  if (o.kind === 'signal' && story.content.code.has(`signal ${o.name}`)) {
    return { label: `make "${o.name}" happen`, do: () => story.signal({ type: 'custom', name: o.name, amount: o.count - have }) }
  }
  return null
}

/** Defeat everything in a fight, wave by wave. */
function win(story: Story, id: string) {
  for (let guard = 0; story.encounters.isActive(id) && guard < 500; guard++) {
    const left = story.encounters.save().fights[id]?.left ?? {}
    const foe = Object.keys(left).find((k) => left[k] > 0)
    if (foe) story.signal({ type: 'defeat', what: foe, tags: tagsOf(story, foe), encounter: id })
    else story.update(1)
  }
}
const tagsOf = (story: Story, foe: string) => (story.content.find('foe' as never, foe) as { tags?: readonly string[] } | undefined)?.tags

function travel(story: Story) {
  for (let hours = 8; hours > 0; ) {
    const leg = story.journey.travel(hours)
    if (leg.halt !== null || leg.hours === 0) return
    hours -= leg.hours
  }
  story.journey.camp()
}

/** The most of each item that anything asks for. */
function wantedItems(content: Content): Map<string, number> {
  const out = new Map<string, number>()
  for (const n of survey(content).needs) if (n.what === 'item') out.set(n.to, Math.max(out.get(n.to) ?? 1, n.amount))
  return out
}

/** Everything that shows how far the story has come, as text. Time, place, and belongings don't count. */
function progressOf(story: Story): string {
  const s = story.save()
  const facts = Object.entries(s.facts).map(([k, v]) => `${k}=${typeof v === 'number' ? Math.min(v, 20) : v}`)
  const quests = Object.entries(s.quests.progress).map(
    ([k, p]) => `${k}:${p.state}:${p.stage}:${p.outcome}:${p.finished.join()}:${Object.values(p.counts).map(Math.floor).join()}`,
  )
  const people = Object.values(s.people.states).map((p) => `${p.alive ? 1 : 0}${Math.round(p.bond / 10)}`)
  const run = s.run.run
  return [
    facts,
    quests,
    people,
    s.dialogue.seen.length,
    s.scenes.seen.length,
    s.encounters.won.length,
    s.places.found.length,
    s.journal.open.length,
    Object.entries(s.campaign.states).join(),
    s.campaign.ended,
    `${Math.floor(s.journey.km)}/${s.journey.passed.length}`,
    run ? `${run.id}${run.seed}${run.depth}${run.state}` : '',
  ].join(';')
}

/** Say what the story is waiting for, for the report. */
function whatNow(story: Story): string[] {
  const out: string[] = []
  const { campaign } = story
  const def = campaign.current
  for (const p of campaign.now()) {
    if (p.kind !== 'beat') continue
    const beat = def?.acts
      .flatMap((a) => a.chapters)
      .flatMap((c) => c.beats)
      .find((b) => b.id === p.id) as BeatDef
    const parts = [
      beat.until !== undefined && !story.check(beat.until) && describeCondition(beat.until, idNamer),
      beat.encounter !== undefined && !story.encounters.won.has(idOf(beat.encounter)) && `the fight "${idOf(beat.encounter)}" to be won`,
      beat.route !== undefined && !story.journey.finished.has(idOf(beat.route)) && `the journey "${idOf(beat.route)}" to be finished`,
    ].filter(Boolean)
    out.push(`beat "${p.id}" waits for ${parts.join(' and ') || 'something'}`)
  }
  if (out.length === 0) out.push('no beat is active, and no ending fits')
  for (const o of story.quests._open()) if (!o.objective.optional) out.push(`quest "${o.quest}", stage "${o.stage}": ${o.objective.text}`)
  return out
}

/** The simulation's findings as text. */
export function formatSimulation(r: SimReport): string {
  const lines = [`${r.playthroughs} playthroughs, ${Math.round(r.averageSteps)} actions in a typical one`, '']
  if (Object.keys(r.endings).length) {
    lines.push('Endings')
    for (const [id, n] of Object.entries(r.endings))
      lines.push(`  ${id}: ${n === 0 ? 'never reached' : `${n} (${Math.round((n / r.playthroughs) * 100)}%)`}`)
  }
  lines.push('', r.deadEnds.length ? 'Dead ends' : 'No dead ends found.')
  for (const d of r.deadEnds) {
    lines.push(`  ${d.times} time${d.times === 1 ? '' : 's'}, first with the ${d.policy} player (seed ${d.seed}) after ${d.steps} actions`)
    for (const w of d.waitingFor) lines.push(`    ${w}`)
    lines.push(`    last actions: ${d.trace.join(' → ')}`, `    then ${d.triedAfter} other things were tried, and nothing helped`)
  }
  if (r.unfinished) lines.push('', `${r.unfinished} playthroughs were still going at the step limit.`)
  if (r.errors.length) lines.push('', 'Errors', ...r.errors.map((e) => `  ${e.message}\n    after: ${e.trace.join(' → ')}`))
  if (r.unseen.nodes.length) lines.push('', 'Dialogue nobody saw', ...r.unseen.nodes.map((n) => `  ${n}`))
  if (r.unseen.outcomes.length) lines.push('', 'Quest outcomes nobody reached', ...r.unseen.outcomes.map((n) => `  ${n}`))
  return lines.join('\n')
}
