import { type BeatDef, type CampaignDef, type ChapterDef, campaignTree } from './campaign.ts'
import { type Condition, describeCondition } from './conditions.ts'
import { type Content, idOf, type Ref } from './content.ts'
import { type DialogueDef, dialogueEdges, dialogueStarts, isLine, textsOf } from './dialogue.ts'
import { nextList, type QuestDef } from './quests.ts'

// Mermaid diagrams, for reading a story at a glance in Markdown, on GitHub, or
// in the browser. Paste the result into a ```mermaid block.

const text = (s: string, max = 48) => {
  const cut = s.length > max ? `${s.slice(0, max - 3)}...` : s
  return `"${cut.replaceAll('"', '#quot;').replaceAll('\n', ' ')}"`
}
const node = (id: string) => `n_${id.replace(/[^A-Za-z0-9]/g, '_')}`
const when = (c: Condition | undefined) => (c === undefined ? '' : describeCondition(c))

/** Nodes of a dialogue and the choices that connect them. */
export function dialogueGraph(raw: DialogueDef<any, any>): string {
  const d = raw as DialogueDef
  const lines = ['flowchart TD']
  for (const [name, steps] of Object.entries(d.nodes)) {
    const first = steps.find(isLine)
    const said = first ? `<br/>${textsOf(first as any)[0].slice(0, 40)}` : ''
    lines.push(`  ${node(name)}[${text(`${name}${said}`, 80)}]`)
  }
  lines.push('  start((start))')
  for (const s of dialogueStarts(d)) lines.push(`  start -->${s.if ? `|${text(when(s.if))}|` : ''} ${node(s.node)}`)
  for (const e of dialogueEdges(d)) {
    const label = [e.label, e.if ? `if ${when(e.if)}` : ''].filter(Boolean).join(' ')
    lines.push(`  ${node(e.from)} -->${label ? `|${text(label)}|` : ''} ${node(e.to)}`)
  }
  return lines.join('\n')
}

/** Stages of a quest, their objectives, and its outcomes. */
export function questGraph(raw: QuestDef<any, any>): string {
  const q = raw as QuestDef
  const lines = ['flowchart TD']
  for (const [name, s] of Object.entries(q.stages)) {
    const goals = Object.values(s.objectives).map((o) => `<br/>- ${o.text}${o.optional ? ' (optional)' : ''}`)
    lines.push(`  ${node(name)}[${text(`${name}${goals.join('')}`, 240)}]`)
  }
  for (const [name, o] of Object.entries(q.outcomes)) lines.push(`  ${node(name)}([${text(o.failed ? `${name} (failed)` : name)}])`)
  lines.push(`  start((start)) --> ${node(q.start)}`)
  for (const [name, s] of Object.entries(q.stages)) {
    for (const n of nextList(s.next)) lines.push(`  ${node(name)} -->${n.if ? `|${text(when(n.if))}|` : ''} ${node(n.go)}`)
    if (s.late) lines.push(`  ${node(name)} -.->|"out of time"| ${node(s.late)}`)
    if (s.lost) lines.push(`  ${node(name)} -.->|"someone is lost"| ${node(s.lost)}`)
  }
  for (const f of q.fails ?? [])
    for (const name of Object.keys(q.stages)) lines.push(`  ${node(name)} -.->|${text(when(f.if))}| ${node(f.go)}`)
  return lines.join('\n')
}

/** Acts, chapters, and beats in order, with the endings. */
export function campaignGraph(c: CampaignDef): string {
  const lines = ['flowchart TD']
  const detail = (d: BeatDef) => {
    const parts = [
      d.scene && `scene ${idOf(d.scene as Ref)}`,
      d.talk && `talk ${idOf(d.talk as Ref)}`,
      d.encounter && `fight ${idOf(d.encounter as Ref)}`,
      d.route && `route ${idOf(d.route as Ref)}`,
      d.run && `run ${idOf(d.run as Ref)}`,
      d.until && `until ${when(d.until)}`,
      d.only && `only if ${when(d.only)}`,
    ]
    return parts
      .filter(Boolean)
      .map((p) => `<br/>${p}`)
      .join('')
  }
  let last = 'start'
  lines.push('  start((start))')
  for (const act of campaignTree(c)) {
    lines.push(`  subgraph ${node(`act ${act.def.id}`)}[${text(act.def.name ?? act.def.id)}]`)
    const links: string[] = []
    for (const chapter of act.children) {
      const free = (chapter.def as ChapterDef).order === 'free'
      const from = last
      const ends: string[] = []
      for (const beat of chapter.children) {
        const id = node(`beat ${beat.def.id}`)
        lines.push(`    ${id}[${text(`${beat.def.id}${detail(beat.def as BeatDef)}`, 200)}]`)
        links.push(`  ${free ? from : last} ${beat.def.optional ? '-.->' : '-->'} ${id}`)
        if (free) ends.push(id)
        else last = id
      }
      if (free && ends.length) {
        const join = node(`after ${chapter.def.id}`)
        lines.push(`    ${join}{{${text(chapter.def.name ?? chapter.def.id)}}}`)
        for (const e of ends) links.push(`  ${e} --> ${join}`)
        last = join
      }
    }
    lines.push('  end', ...links)
  }
  for (const e of c.endings) {
    lines.push(`  ${node(`ending ${e.id}`)}([${text(e.name)}])`)
    lines.push(`  ${last} -->${e.if ? `|${text(when(e.if))}|` : ''} ${node(`ending ${e.id}`)}`)
  }
  return lines.join('\n')
}

/** Every diagram for a set of content, as one Markdown document. */
export function storyMap(content: Content): string {
  const out: string[] = ['# Story map']
  const section = (title: string, graph: string) => out.push('', `## ${title}`, '', '```mermaid', graph, '```')
  for (const c of content.all('campaign')) section(`Campaign: ${c.name}`, campaignGraph(c))
  for (const q of content.all('quest')) section(`Quest: ${q.name}`, questGraph(q))
  for (const d of content.all('dialogue')) section(`Dialogue: ${d.id}`, dialogueGraph(d))
  return `${out.join('\n')}\n`
}
