import type { StringTable } from '@gf/core'
import { campaignTree, flatten } from './campaign.ts'
import { type Condition, describeCondition, idNamer, type Possibility, possible, visitCondition, whyImpossible } from './conditions.ts'
import { allKinds, type Content, type ContentKind, closest, idOf, kindInfo, refInfo, refKind, unknown, type Visitor } from './content.ts'
import { barkMoments, type DialogueDef, dialogueEdges, dialogueStarts } from './dialogue.ts'
import { visitEffects } from './effects.ts'
import { type FactSpec, startValue } from './facts.ts'
import { nextList, type Objective, type QuestDef } from './quests.ts'

export interface Issue {
  /** Errors break something for the player. Warnings are probably mistakes. */
  level: 'error' | 'warning'
  kind: string
  id: string
  /** Where in the definition: `quest low-water > stage ask > tobin`. */
  path: string
  message: string
}
export interface ValidateOptions {
  /** Translations to check, by language. */
  languages?: Readonly<Record<string, StringTable>>
}

// --- mentions that aren't plain ids ---

refKind('fact', { noun: 'fact', known: (c) => c.all('facts').flatMap((b) => Object.keys(b.specs)) })
refKind('place or codex entry', { noun: 'place or codex entry', known: (c) => [...c.ids('place'), ...c.ids('codex')] })
refKind('dialogue node', {
  noun: 'dialogue or node',
  known: (c) => c.all('dialogue').flatMap((d) => [d.id, ...Object.keys(d.nodes).map((n) => `${d.id}/${n}`)]),
})
refKind('quest state', {
  noun: 'quest state, stage, or outcome',
  known: (c) =>
    c
      .all('quest')
      .flatMap((q) =>
        ['locked', 'available', 'active', 'done', 'failed', 'started', 'ended', ...Object.keys(q.stages), ...Object.keys(q.outcomes)].map(
          (s) => `${q.id}/${s}`,
        ),
      ),
})
refKind('quest outcome', {
  noun: 'quest outcome',
  known: (c) => c.all('quest').flatMap((q) => Object.keys(q.outcomes).map((o) => `${q.id}/${o}`)),
})
refKind('objective', {
  noun: 'objective',
  known: (c) =>
    (c.all('quest') as readonly QuestDef[]).flatMap((q) =>
      Object.entries(q.stages).flatMap(([s, d]) => Object.keys(d.objectives).map((o) => `${q.id}/${s}/${o}`)),
    ),
})
refKind('beat', {
  noun: 'beat, chapter, or act',
  known: (c) => c.all('campaign').flatMap((k) => flatten(campaignTree(k)).map((n) => n.def.id)),
})
refKind('ending', { noun: 'ending', known: (c) => c.all('campaign').flatMap((k) => k.endings.map((e) => e.id)) })
refKind('world event', { noun: 'world event', known: (c) => c.ids('worldEvent') })
// A story can use items and enemies that code defines, so these are only checked once there are definitions to check against.
refKind('item', { noun: 'item', known: (c) => someOrUnknown([...c.ids('item'), ...c.ids('currency')]) })
refKind('foe', { noun: 'enemy', known: (c) => someOrUnknown(c.ids('foe')) })
refKind('stat', { noun: 'stat', known: () => null })
const someOrUnknown = (ids: string[]) => (ids.length ? ids : null)

// --- reading the content ---

interface Note {
  kind: ContentKind
  id: string
  path: string
  /** The part of the definition it belongs to: a dialogue's node, a quest's stage. */
  part: string
}
interface Survey {
  issues: Issue[]
  mentions: (Note & { ref: string; to: string })[]
  conditions: (Note & { if: Condition })[]
  causes: (Note & { what: string; to: string; amount: number | string | boolean })[]
  needs: (Note & { what: string; to: string; amount: number })[]
}

/** Walk every definition once and write down everything it mentions. */
export function survey(content: Content): Survey {
  const out: Survey = { issues: [], mentions: [], conditions: [], causes: [], needs: [] }
  for (const kind of allKinds()) {
    const info = kindInfo(kind)
    for (const def of content.all(kind)) {
      const trail: string[] = []
      const id = (def as { id: string }).id
      const note = (): Note => ({
        kind,
        id,
        path: [kind === 'facts' ? 'facts' : `${info.noun} ${id}`, ...trail].join(' > '),
        part: trail[0] ?? '',
      })
      // Conditions report their own parts. Only whole ones are checked for being possible.
      let inside = 0
      const v: Visitor = {
        at(part, fn) {
          trail.push(part)
          fn()
          trail.pop()
        },
        ref(ref, to) {
          if (to !== undefined) out.mentions.push({ ...note(), ref, to: idOf(to) })
        },
        condition(c) {
          if (c === undefined) return
          if (inside === 0) out.conditions.push({ ...note(), if: c })
          inside++
          visitCondition(c, v)
          inside--
        },
        effects(e) {
          visitEffects(e, v)
        },
        can(what, to, amount = 1) {
          out.causes.push({ ...note(), what, to, amount })
        },
        wants(what, to, amount = 1) {
          out.needs.push({ ...note(), what, to, amount })
        },
        error(message) {
          out.issues.push({ level: 'error', ...pick(note()), message })
        },
        warn(message) {
          out.issues.push({ level: 'warning', ...pick(note()), message })
        },
      }
      info.visit?.(def, v)
    }
  }
  return out
}
const pick = ({ kind, id, path }: Note) => ({ kind: kind as string, id, path })

// --- working out what can happen ---

/**
 * Finds everything that could ever happen, by following causes to their
 * effects until nothing new turns up. It ignores how likely something is and
 * assumes the player can win fights and find their way around, so anything it
 * calls impossible really is.
 */
export class Reach implements Possibility {
  /** Dialogue nodes, quest stages, and outcomes the player can get to: `dialogue maren-talk/offer`. */
  readonly parts = new Set<string>()
  private readonly content: Content
  private readonly found: Survey
  private readonly open = new Map<string, Set<number | string | boolean>>()
  private readonly codeItems: boolean

  constructor(content: Content, found: Survey = survey(content)) {
    this.content = content
    this.found = found
    this.codeItems = refInfo('item').known(content) === null
    for (;;) {
      const before = this.parts.size + this.size()
      this.spread()
      if (this.parts.size + this.size() === before) break
    }
  }

  can(what: string, id: string): boolean {
    // Without item definitions, items come from code, and there's no telling which.
    if (what === 'item' && this.codeItems) return true
    return this.open.has(`${what} ${id}`) || this.content.code.has(`${what} ${id}`)
  }
  values(what: string, id: string): readonly (number | string | boolean)[] | null {
    if (what === 'fact' && this.content.code.has(`fact ${id}`)) return null
    const start = this.content.all('facts').find((b) => id in b.specs)?.specs[id] as FactSpec | undefined
    if (start === undefined) return null
    return [startValue(start), ...(this.open.get(`${what} ${id}`) ?? [])]
  }
  possible(c: Condition | undefined): boolean {
    return possible(c, this)
  }
  certain(): boolean {
    return false
  }
  exists(kind: string, id: string): boolean {
    return this.content.has(kind, id)
  }
  used(kind: string, id: string): boolean {
    const def = this.content.find(kind as ContentKind, id)
    return this.can(kind, id) || (def !== undefined && (kindInfo(kind).unused?.(def) ?? null) === null)
  }
  /** Can the player ever get to this part of a dialogue or quest? */
  reaches(kind: 'dialogue' | 'quest', id: string, part: string): boolean {
    return this.parts.has(`${kind} ${id}/${part}`)
  }

  private size() {
    let n = 0
    for (const v of this.open.values()) n += v.size
    return n
  }
  private cause(what: string, id: string, amount: number | string | boolean = 1) {
    const key = `${what} ${id}`
    const set = this.open.get(key)
    if (set) set.add(amount)
    else this.open.set(key, new Set([amount]))
  }

  private spread() {
    const { content } = this
    for (const c of this.found.causes) {
      // What happens in a node or stage only counts once the player can get there.
      const gated =
        (c.kind === 'dialogue' && c.part in (content.find('dialogue', c.id)?.nodes ?? {})) ||
        (c.kind === 'quest' && /^(stage|outcome) /.test(c.part))
      if (gated && !this.parts.has(`${c.kind} ${c.id}/${c.part.replace(/^(stage|outcome) /, '')}`)) continue
      if (this.used(c.kind, c.id)) this.cause(c.what, c.to, c.amount)
    }
    for (const d of content.all('dialogue') as readonly DialogueDef[]) this.spreadDialogue(d)
    for (const q of content.all('quest') as readonly QuestDef[]) this.spreadQuest(q)
  }

  private spreadDialogue(d: DialogueDef) {
    const mark = (n: string) => {
      this.parts.add(`dialogue ${d.id}/${n}`)
      this.cause('seen', `${d.id}/${n}`)
      this.cause('seen', d.id)
    }
    const opens = d.with !== undefined || d.ambient || this.can('dialogue', d.id)
    if (opens && this.possible(d.if)) {
      // Entries are tried in order, so nothing after one that always fits is ever used.
      for (const s of dialogueStarts(d)) {
        if (this.possible(s.if)) mark(s.node)
        if (s.if === undefined) break
      }
      if (d.interrupted?.left) mark(d.interrupted.left)
      if (d.interrupted?.attacked) mark(d.interrupted.attacked)
    }
    for (const n of Object.keys(d.nodes)) if (this.can('dialogue', `${d.id}/${n}`)) mark(n)
    const edges = dialogueEdges(d)
    for (let grew = true; grew; ) {
      const before = this.parts.size
      for (const e of edges) if (this.parts.has(`dialogue ${d.id}/${e.from}`) && this.possible(e.if)) mark(e.to)
      grew = this.parts.size > before
    }
  }

  private spreadQuest(q: QuestDef) {
    const has = (n: string) => this.parts.has(`quest ${q.id}/${n}`)
    const mark = (n: string) => {
      this.parts.add(`quest ${q.id}/${n}`)
      this.cause('quest step', `${q.id}/${n}`)
      const o = q.outcomes[n]
      if (!o) return
      this.cause('quest end', `${q.id}/ended`)
      this.cause('quest end', `${q.id}/${o.failed ? 'failed' : 'done'}`)
    }
    if (this.can('quest', q.id) && this.possible(q.if)) mark(q.start)
    if (!has(q.start)) return
    for (const f of q.fails ?? []) if (this.possible(f.if)) mark(f.go)
    for (const n of [...Object.keys(q.stages), ...Object.keys(q.outcomes)]) if (this.can('quest step', `${q.id}/${n}`)) mark(n)
    if (this.can('quest step', `${q.id}/*`)) mark(Object.keys(q.outcomes)[0])
    for (let grew = true; grew; ) {
      const before = this.parts.size
      for (const [name, s] of Object.entries(q.stages)) {
        if (!has(name)) continue
        for (const [key, ob] of Object.entries(s.objectives)) if (this.doable(ob)) this.cause('objective', `${q.id}/${name}/${key}`)
        if (s.late) mark(s.late)
        const risky = Object.values(s.objectives).some((o) => o.kind === 'escort' || o.kind === 'protect')
        const failed = Object.keys(q.outcomes).find((k) => q.outcomes[k].failed)
        if (risky && (s.lost ?? failed)) mark((s.lost ?? failed) as string)
        if (this.stuckOn(q, name).length > 0) continue
        for (const n of nextList(s.next)) {
          if (this.possible(n.if)) mark(n.go)
          if (n.if === undefined) break
        }
      }
      grew = this.parts.size > before
    }
  }

  /** Required objectives in a stage that can never be finished. */
  stuckOn(q: QuestDef, stage: string): string[] {
    const s = q.stages[stage]
    const required = Object.entries(s.objectives).filter(([, o]) => !o.optional)
    // An objective that never applies doesn't have to be done.
    const bad = required
      .filter(([key, o]) => this.possible(o.if) && !this.doable(o) && !this.can('objective', `${q.id}/${stage}/${key}`))
      .map(([key]) => key)
    const need = s.need ?? required.length
    return required.length - bad.length >= need ? [] : bad
  }
  private doable(o: Objective): boolean {
    if (!this.possible(o.if)) return false
    if (o.kind === 'collect' || o.kind === 'deliver') return this.can('item', o.item)
    if (o.kind === 'decide') {
      const values = this.values('fact', o.fact)
      return values === null || new Set(values).size > 1
    }
    if (o.kind === 'until') return this.possible(o.when)
    if (o.kind === 'signal') return this.can('signal', o.name)
    if (o.kind === 'discover') return this.exists('place', o.what) || this.can('codex', o.what)
    return true
  }
}

// --- the report ---

/**
 * Check content for mistakes before anyone plays it: misspelled ids, dialogue
 * nobody can reach, conditions that can never hold, quests that can't be
 * finished, items with no source, and missing translations.
 */
export function validateContent(content: Content, o: ValidateOptions = {}): Issue[] {
  const found = survey(content)
  const issues = [...found.issues]
  const add = (level: Issue['level'], kind: string, id: string, path: string, message: string) =>
    issues.push({ level, kind, id, path, message })
  const nounOf = (kind: string) => kindInfo(kind).noun

  for (const d of content.duplicates)
    add(
      'error',
      d.kind,
      d.id,
      `${nounOf(d.kind)} ${d.id}`,
      `Two ${nounOf(d.kind)} definitions use the id "${d.id}". Only the first counts. Rename one.`,
    )

  const knownIds = new Map<string, Set<string> | null>()
  const broken = new Set<string>()
  for (const m of found.mentions) {
    if (!knownIds.has(m.ref)) {
      const ids = refInfo(m.ref).known(content)
      knownIds.set(m.ref, ids === null ? null : new Set(ids))
    }
    const ids = knownIds.get(m.ref)
    if (!ids || ids.has(m.to)) continue
    broken.add(m.path)
    // A quest that doesn't exist is reported once, not again for each of its stages.
    const owner = m.to.split('/')[0]
    if (m.ref.startsWith('quest ') && !content.has('quest', owner)) continue
    add('error', m.kind, m.id, m.path, unknown(refInfo(m.ref).noun, m.to, [...ids]))
  }

  const reach = new Reach(content, found)
  for (const c of found.conditions) {
    if (broken.has(c.path) || reach.possible(c.if)) continue
    const { part, advice } = whyImpossible(c.if, reach)
    add(
      c.kind === 'quest' || c.kind === 'campaign' ? 'error' : 'warning',
      c.kind,
      c.id,
      c.path,
      `This can never be true: ${describeCondition(part, idNamer)}. ${advice}`.trim(),
    )
  }

  for (const d of content.all('dialogue') as readonly DialogueDef[]) {
    const path = `dialogue ${d.id}`
    if (d.with === undefined && !d.ambient && !reach.can('dialogue', d.id)) {
      add(
        'warning',
        'dialogue',
        d.id,
        path,
        'Nothing opens this dialogue. Give it `with: someone`, make it `ambient`, or start it with `startTalk(...)`.',
      )
      continue
    }
    const leads = new Set(dialogueEdges(d).map((e) => e.to))
    for (const s of dialogueStarts(d)) leads.add(s.node)
    for (const n of Object.values(d.interrupted ?? {})) leads.add(n)
    for (const n of Object.keys(d.nodes)) {
      if (reach.reaches('dialogue', d.id, n)) continue
      const linked = leads.has(n) || found.causes.some((c) => c.what === 'dialogue' && c.to === `${d.id}/${n}`)
      add(
        'warning',
        'dialogue',
        d.id,
        `${path} > ${n}`,
        linked ? 'Players can never get here, because every way in depends on something that can’t happen.' : 'Nothing leads to this node.',
      )
    }
  }

  for (const q of content.all('quest') as readonly QuestDef[]) {
    const path = `quest ${q.id}`
    if (!q.auto && !reach.can('quest', q.id)) {
      add('error', 'quest', q.id, path, 'Nothing starts this quest. Add `do: startQuest(...)` to a dialogue choice, or set `auto: true`.')
      continue
    }
    for (const [stage, s] of Object.entries(q.stages)) {
      if (!reach.reaches('quest', q.id, stage)) {
        add('warning', 'quest', q.id, `${path} > stage ${stage}`, 'The quest never gets to this stage.')
        continue
      }
      for (const key of reach.stuckOn(q, stage)) {
        const ob = s.objectives[key]
        const about =
          ob.kind === 'collect' || ob.kind === 'deliver'
            ? `Nothing gives, sells, or drops "${ob.item}".`
            : ob.kind === 'decide'
              ? `Nothing ever changes the fact "${ob.fact}".`
              : ob.kind === 'signal'
                ? `Nothing sends the signal "${ob.name}". If code does, say so with content.fromCode('signal', '${ob.name}').`
                : 'What it waits for can never happen.'
        add('error', 'quest', q.id, `${path} > stage ${stage} > ${key}`, `This objective can never be finished. ${about}`)
      }
    }
    const ends = Object.keys(q.outcomes).filter((k) => reach.reaches('quest', q.id, k))
    if (ends.length === 0) add('error', 'quest', q.id, path, 'This quest can never end.')
    else
      for (const k of Object.keys(q.outcomes))
        if (!ends.includes(k)) add('warning', 'quest', q.id, `${path} > outcome ${k}`, 'The quest can never end this way.')
  }

  const announced = new Set([...barkMoments, ...found.causes.flatMap((c) => (c.what === 'moment' ? [c.to] : []))])
  for (const b of content.all('barks')) {
    for (const [i, { on }] of b.lines.entries()) {
      if (announced.has(on) || content.code.has(`moment ${on}`)) continue
      const near = closest(on, [...announced])
      add(
        'warning',
        'barks',
        b.id,
        `bark set ${b.id} > line ${i + 1}`,
        `Nobody speaks up on "${on}" by themselves.${near ? ` Did you mean "${near}"?` : ` Trigger it with \`sayBark\`, or if code does, say so with content.fromCode('moment', '${on}').`}`,
      )
    }
  }

  unused(content, found, reach, add)

  const texts = extractStrings(content)
  for (const [key, text] of Object.entries(texts)) {
    for (const [, inner] of text.matchAll(/\{([\w-]+)\}/g)) {
      const known =
        inner === 'player' ||
        content.all('facts').some((b) => inner in b.specs) ||
        ['person', 'place', 'item', 'faction', 'quest'].some((k) => content.has(k, inner))
      // Skill descriptions fill in their own numbers.
      if (!known && !key.startsWith('skill.'))
        add('warning', 'text', key, `text ${key}`, `"{${inner}}" isn't a fact, a name, or {player}, so players will see it as written.`)
    }
  }
  for (const [language, table] of Object.entries(o.languages ?? {})) {
    const missing = Object.keys(texts).filter((k) => !(k in table))
    for (const k of missing) add('warning', 'translation', k, `${language} > ${k}`, `Not translated: "${shorten(texts[k])}"`)
    for (const k of Object.keys(table))
      if (!(k in texts))
        add(
          'warning',
          'translation',
          k,
          `${language} > ${k}`,
          'Nothing uses this translation anymore. The original text has probably changed.',
        )
  }
  return issues.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1))
}

/** Content that nothing brings into play, and facts that make no difference. */
function unused(
  content: Content,
  found: Survey,
  reach: Reach,
  add: (level: Issue['level'], kind: string, id: string, path: string, message: string) => void,
) {
  const read = new Set(found.needs.filter((n) => n.what === 'fact').map((n) => n.to))
  // Without character stats, checks read a fact with the stat's name.
  for (const m of found.mentions) if (m.ref === 'stat') read.add(m.to)
  for (const book of content.all('facts')) {
    for (const id of Object.keys(book.specs)) {
      if (content.code.has(`fact ${id}`) || read.has(id)) continue
      add(
        'warning',
        'facts',
        id,
        `facts > ${id}`,
        reach.can('fact', id) ? 'This is set but never checked, so it changes nothing.' : 'Nothing uses this fact.',
      )
    }
  }
  for (const kind of allKinds()) {
    const info = kindInfo(kind)
    for (const def of content.all(kind)) {
      const { id } = def as { id: string }
      const message = reach.can(kind, id) ? null : info.unused?.(def)
      if (message) add('warning', kind, id, `${info.noun} ${id}`, message)
    }
  }
}

const shorten = (t: string) => (t.length > 60 ? `${t.slice(0, 57)}...` : t)

/** A readable report, grouped by definition, with errors first. */
export function formatIssues(issues: readonly Issue[]): string {
  if (issues.length === 0) return 'No problems found.'
  const groups = new Map<string, Issue[]>()
  for (const i of issues) {
    const head = i.path.split(' > ')[0]
    groups.set(head, [...(groups.get(head) ?? []), i])
  }
  const lines: string[] = []
  for (const [head, list] of groups) {
    lines.push(head)
    for (const i of list) {
      const rest = i.path.split(' > ').slice(1).join(' > ')
      lines.push(`  ${i.level === 'error' ? 'error  ' : 'warning'}  ${rest ? `${rest}: ` : ''}${i.message}`)
    }
  }
  const errors = issues.filter((i) => i.level === 'error').length
  const warnings = issues.length - errors
  lines.push('', `${count(errors, 'error')} and ${count(warnings, 'warning')}.`)
  return lines.join('\n')
}
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Every piece of text the player can read, by translation key. Give this to translators. */
export function extractStrings(content: Content): StringTable {
  const out: StringTable = {}
  for (const kind of allKinds()) {
    const info = kindInfo(kind)
    for (const def of content.all(kind)) {
      info.strings?.(def, (key, text) => {
        out[key] = text
      })
    }
  }
  return out
}
