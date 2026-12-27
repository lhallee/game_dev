import { at, clamp, hash01, Order, Player, Transform, teleport } from '@gf/core'
import { rpgModule } from '@gf/rpg'
import { village } from '@gf/rpg/samples/village/index'
import { actionsFor, type ChoiceView, type SpokenLine, storyModule } from '@gf/story'
import { demo } from '../demo.ts'

// The sample campaign from @gf/rpg, played on a page of plain HTML. Nothing
// here knows the story: each panel shows one view from the story or rpg service.

/** World meters to map units. The village is drawn large, and the long way north is squeezed. */
function spot(x: number, z: number): [number, number] {
  const far = clamp((-90 - z) / 300, 0, 1)
  return [300 + x * (2.5 + 1.5 * far), z > -90 ? 236 + z * 1.9 : 65 + (z + 90) * 0.05]
}
const house = 'M-9 7V-3L0 -11L9 -3V7Z'
/** How each place is drawn, and where its name goes. */
const marks: Record<string, { d: string; lit?: boolean; name: [x: number, y: number, anchor?: string] }> = {
  'heron-inn': { d: `${house}M12 7V-6H15`, lit: true, name: [0, 22] },
  hall: { d: 'M-13 7V-4L0 -13L13 -4V7Z', lit: true, name: [0, 22] },
  forge: { d: `${house}M5 -7V-14H8V-4`, lit: true, name: [0, 22] },
  'herb-garden': { d: 'M-9 5q2 -8 0 -12M-3 5q2 -9 0 -13M3 5q2 -8 0 -12M9 5q2 -9 0 -13', name: [-16, 4, 'end'] },
  mill: { d: `${house}M14 5m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M14 -2V12M7 5H21`, lit: true, name: [6, 28] },
  'maren-house': { d: house, lit: true, name: [0, 22] },
  'isla-house': { d: house, lit: true, name: [0, 22] },
  'river-road': { d: 'M-4 4L4 -4M-4 -4L4 4', name: [12, 5, 'start'] },
  'alder-gorge': { d: 'M-12 8L-6 -8L-1 8M2 8L7 -6L12 8', name: [-18, 6, 'end'] },
  dam: { d: 'M-3 -9H3V9H-3ZM-3 -3H3M-3 3H3', name: [9, 5, 'start'] },
  'upland-camp': { d: 'M-9 6L0 -8L9 6ZM0 -8V6', lit: true, name: [-14, 5, 'end'] },
}
/** The river's course, from behind the dam to past the village. */
const course = 'M600 -90C596 -40 590 10 572 34S522 60 508 80S512 132 486 158S420 190 380 186S250 172 200 208S40 250 -200 262'
const colors: Record<string, string> = { maren: '#e3b95c', tobin: '#d7785a', isla: '#8fb573', corin: '#7fa9c4' }
const doings: Record<string, string> = {
  sleep: 'asleep',
  rest: 'resting',
  eat: 'at the table',
  work: 'at work',
  socialize: 'among friends',
}
/** Width of the river on the map, by the story's fact about it. */
const river: Record<string, number> = { low: 2.5, shared: 7, freed: 13, abandoned: 1.5 }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const button = (what: string, text: string, o: { off?: string | null; cls?: string } = {}) =>
  `<button data-do="${esc(what)}" class="${o.cls ?? ''}" ${o.off ? `disabled title="${esc(o.off)}"` : ''}>${text}</button>`

const css = `
.sl { position: absolute; inset: 0; display: grid; grid-template: 1fr auto / 1fr 320px; background: #12110f; color: #ece6da; font: 15px/1.45 "Iowan Old Style", Palatino, "Palatino Linotype", Georgia, serif; }
.sl svg { width: 100%; height: 100%; min-height: 0; display: block; background: #20231b; }
.sl aside { grid-area: 1 / 2 / 3; overflow: auto; border-left: 1px solid #2b2822; padding: 6px 20px 24px; }
.sl .talk { box-sizing: border-box; height: 216px; overflow: auto; border-top: 1px solid #2b2822; padding: 14px 24px; }
.sl .talk > * { max-width: 68ch; }
.sl .talk p { font-size: 18px; margin: 2px 0 10px; }
.sl .who { color: var(--who, #d9a441); }
.sl small, .sl .soft { color: #978e7e; font-size: 13px; }
.sl h2 { font-size: 17px; font-weight: 600; margin: 18px 0 4px; }
.sl aside p { margin: 0 0 6px; }
.sl ul { list-style: none; margin: 0; padding: 0; }
.sl li { display: flex; gap: 8px; align-items: baseline; padding: 2px 0; }
.sl li > :nth-child(2) { flex: 1; }
.sl .done { color: #978e7e; }
.sl button { font: inherit; font-size: 14px; color: inherit; background: #211e1a; border: 1px solid #3f3a31; border-radius: 3px; padding: 4px 10px; cursor: pointer; }
.sl button:hover:not(:disabled) { border-color: #d9a441; }
.sl button:disabled { color: #7d7567; cursor: default; }
.sl .say { display: block; width: 100%; text-align: left; font-size: 15px; margin-top: 5px; }
.sl .row { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
.sl :focus-visible { outline: 2px solid #d9a441; outline-offset: 1px; }
.sl .hill { fill: #262920; }
.sl .field { fill: none; stroke: #2d3125; stroke-width: 3; }
.sl .trees { fill: #2f3727; }
.sl .bed { fill: none; stroke: #33312a; stroke-width: 15; }
.sl .river { fill: none; stroke: #56808c; stroke-linecap: round; transition: stroke-width 1.5s; }
.sl .road { fill: none; stroke: #59513f; stroke-width: 1.5; stroke-dasharray: 5 5; }
.sl .place { cursor: pointer; }
.sl .place path { fill: #3a342a; stroke: #b5a98c; stroke-width: 1.4; stroke-linejoin: round; }
.sl .place text { fill: #b9b09d; font-size: 12.5px; }
.sl .place:hover path { stroke: #d9a441; }
.sl .place:hover text { fill: #ece6da; }
.sl .hit { fill: transparent; }
.sl .night { fill: #050915; opacity: calc(var(--night) * .5); pointer-events: none; }
.sl .lit { fill: #f0b955; opacity: var(--night); pointer-events: none; }
.sl .folk circle { stroke: #12110f; stroke-width: 1.5; cursor: pointer; }
.sl .folk text { fill: #12110f; font-size: 11px; font-weight: 700; text-anchor: middle; pointer-events: none; }
@media (max-width: 760px) {
  .sl { grid-template: 42% auto 1fr / 1fr; }
  .sl aside { grid-area: 3 / 1; border: 0; border-top: 1px solid #2b2822; }
}
`

export default demo({
  title: 'Story lab',
  about:
    'A small campaign on a plain page: people with daily routines, a branching quest, talks with skill checks, and three endings. Skip to evening, call up a storm, and watch who goes where.',
  techniques: ['dialogue'],
  shotAt: 0.5,
  render: { quality: 'low' },
  async setup({ game }) {
    await game.use(storyModule({ content: village, begin: false }), rpgModule())
    const story = game.service('story')
    const { hero } = game.service('rpg')
    const body = game.world.spawn(at(0, 0, 60), Player())
    game.world.flush()
    const you = game.world.need(body, Transform)

    const page = document.createElement('div')
    page.className = 'sl'
    page.innerHTML = `<style>${css}</style>
      <svg viewBox="0 -26 640 372" role="group" aria-label="Map">
        <path class="hill" d="M-200 100Q-60 40 40 78T236 58T400 20T600 -10T860 30V-90H-200Z" />
        <path class="hill" d="M-200 140Q-80 96 20 116T170 104T262 84T330 -90H-200Z" />
        <path class="field" d="M236 296l54 -14M240 304l54 -14M244 312l54 -14M248 320l54 -14M470 232l60 8M468 240l60 8M466 248l60 8M464 256l60 8" />
        <path class="bed" d="${course}" /><path class="river" d="${course}" />
        <path class="road" d="M300 240C340 205 436 160 440 112S424 64 420 48S500 36 578 24M300 240C250 262 210 280 170 293M300 240C340 246 390 260 420 274" />
        <g class="trees"></g><g class="places"></g><rect class="night" x="-400" y="-200" width="1440" height="800" /><g class="lights"></g><g class="folk"></g>
      </svg>
      <div class="talk" aria-live="polite"></div>
      <aside>${['now', 'quests', 'people', 'hero', 'news'].map((s) => `<section class="${s}"></section>`).join('')}</aside>`
    document.getElementById('ui')?.append(page)
    const find = (selector: string) => page.querySelector(selector) as HTMLElement
    const shown = new Map<string, string>()
    /** Change a panel only when it says something new, so clicks and focus survive. */
    const put = (selector: string, html: string) => {
      if (shown.get(selector) === html) return
      shown.set(selector, html)
      find(selector).innerHTML = html
    }

    put(
      '.places',
      Object.entries(marks)
        .map(([id, m]) => {
          const p = story.places.positionOf(id)
          const [x, y] = spot(p.x, p.z)
          const [dx, dy, anchor = 'middle'] = m.name
          return `<g class="place" data-do="go:${id}" transform="translate(${x} ${y})"><rect class="hit" x="-20" y="-18" width="40" height="44" /><path d="${m.d}" /><text x="${dx}" y="${dy}" text-anchor="${anchor}">${esc(story.nameOf(id))}</text></g>`
        })
        .join(''),
    )

    // Woods wherever there's nothing else.
    const taken = [...page.querySelectorAll<SVGPathElement>('.bed, .road')].flatMap((p) =>
      Array.from({ length: 60 }, (_, i) => p.getPointAtLength((p.getTotalLength() * i) / 59)),
    )
    const inTheWay = Object.keys(marks).map((id) => spot(story.places.positionOf(id).x, story.places.positionOf(id).z))
    const trees = Array.from({ length: 420 }, (_, i) => [hash01(i, 1) * 1100 - 230, hash01(i, 2) ** 1.6 * 250 - 40, 1 + hash01(i, 3)])
      .filter(
        ([x, y]) =>
          taken.every((p) => Math.hypot(p.x - x, p.y - y) > 15) && inTheWay.every(([a, b]) => Math.hypot((a - x) / 2.6, b - y) > 26),
      )
      .map(([x, y, k]) => `<path d="M0 -7L3.4 2H-3.4Z" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${k.toFixed(2)})" />`)
    put('.trees', trees.join(''))

    // --- what the player can do ---

    let goal: { x: number; z: number; then?: () => void } | null = null
    const acts: Record<string, (what: string) => void> = {
      go: (id) => {
        if (!story.busy) goal = { ...story.places.positionOf(id) }
      },
      talk: (id) => {
        const p = story.people.position(id)
        if (p && !story.busy) goal = { x: p.x, z: p.z, then: () => void story.dialogue.talkTo(id) }
      },
      next: () => void story.dialogue.next(),
      say: (i) => (story.scenes.view?.choices.length ? story.scenes.choose(Number(i)) : story.dialogue.choose(Number(i))),
      cut: () => void story.dialogue.cutIn(),
      skip: () => void story.scenes.skip(),
      win: () =>
        actionsFor(story)
          .find((a) => a.id.startsWith('win '))
          ?.do(),
      wait: (hours) => story.clock.advance(Number(hours)),
      until: (hour) => story.clock.skipTo(Number(hour)),
      weather: (w) => story.clock.setWeather(w),
      learn: (id) => void hero.skills.learn('wayfarer', id),
      again: () => story.campaign.again(),
    }
    page.addEventListener('click', (e) => {
      const [act, what = ''] = (e.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do?.split(':') ?? []
      if (act) acts[act](what)
    })
    // Number keys answer, and Enter goes on.
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLButtonElement) return
      const c = (story.dialogue.view ?? story.scenes.view)?.choices[Number(e.key) - 1]
      if (c?.available) acts.say(String(c.index))
      else if (e.key === 'Enter' && !story.dialogue.view?.choices.length) acts.next('')
    })

    // --- what has happened ---

    const news: string[] = []
    const tell = (text: string) => news.unshift(text) > 5 && news.pop()
    let overheard: { line: SpokenLine; left: number } | null = null
    const { events } = game
    events.on('story:place', (e) => e.change === 'found' && tell(`Found ${story.nameOf(e.place)}`))
    events.on('story:item', (e) => {
      const n = Math.abs(e.count)
      // Money has news of its own.
      if (!village.has('currency', e.item)) tell(`${e.count > 0 ? 'Got' : 'Gave'} ${story.nameOf(e.item)}${n > 1 ? ` ×${n}` : ''}`)
    })
    events.on('story:bond', (e) => tell(`${story.nameOf(e.person)} thinks ${e.by > 0 ? 'better' : 'worse'} of you`))
    events.on('story:heard', (e) => tell(`${story.nameOf(e.person)} ${e.firsthand ? 'saw' : 'heard'}: ${story.nameOf(e.deed, 'deed')}`))
    events.on('story:check', (e) => tell(`${story.nameOf(e.stat, 'stat')} check: ${e.pass ? 'passed' : 'failed'}`))
    events.on('story:codex', (e) => tell(`New entry: ${e.title}`))
    events.on('story:achievement', (e) => tell(`Achievement: ${e.name}`))
    events.on('rpg:money', (e) => tell(`${e.by > 0 ? '+' : '−'}${Math.abs(e.by)} coins`))
    events.on('rpg:level', (e) => tell(`Level ${e.level}`))
    events.on('story:line', (e) => {
      if (e.how === 'bark') overheard = { line: e.line, left: 6 }
    })

    // --- the panels ---

    const line = (l: SpokenLine | null) =>
      l
        ? `<span class="who" style="--who:${colors[l.who] ?? '#d9a441'}">${esc(l.name)}</span> <small>${esc(l.mood === 'neutral' ? '' : l.mood)}</small><p>${esc(l.text)}</p>`
        : ''
    const choices = (list: readonly ChoiceView[]) =>
      list
        .map((c, i) => {
          const odds = c.check && `${story.nameOf(c.check.stat, 'stat')} ${c.check.have} of ${c.check.need}`
          const note = c.available ? odds : c.because
          return button(`say:${c.index}`, `${i + 1}. ${esc(c.text)}${note ? ` <small>${esc(note)}</small>` : ''}`, {
            cls: 'say',
            off: c.available ? null : c.because,
          })
        })
        .join('')

    const talk = () => {
      const scene = story.scenes.view
      if (scene) return `${line(scene.line)}${choices(scene.choices)}<div class="row">${button('skip', 'Skip the scene')}</div>`
      const d = story.dialogue.view
      if (d)
        return `${line(d.line)}${choices(d.choices)}${d.choices.length ? '' : `<div class="row">${button('next', 'Go on')}${d.interrupt ? button('cut', esc(d.interrupt.text)) : ''}</div>`}`
      const [fight] = story.encounters.active
      if (fight)
        return `<p>${esc(story.nameOf(fight, 'encounter'))}</p><small>${story.encounters.left(fight)} left standing</small><div class="row">${button('win', 'Win the fight')}</div>`
      const { ended } = story.campaign
      if (ended)
        return `<p>${esc(story.campaign.current?.endings.find((x) => x.id === ended)?.name ?? '')}</p><div class="row">${button('again', 'Begin again with what you learned')}</div>`
      return overheard ? line(overheard.line) : '<p class="soft">Pick a place on the map to go there, or someone to talk to.</p>'
    }
    const now = () => {
      const { day, hour, weather } = story.clock
      const act = story.campaign.now().find((p) => p.kind === 'act')
      // Nobody should walk home in the middle of a sentence.
      const off = story.busy ? 'In a conversation' : null
      const time = `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 6) * 10).padStart(2, '0')}`
      return `<h2>${esc(act?.name ?? story.campaign.current?.name ?? '')}</h2><p class="soft">Day ${day}, ${time}, ${esc(weather)}</p>
        <div class="row">${button('wait:1', 'An hour', { off })}${button('until:19', 'Evening', { off })}${button('until:7', 'Morning', { off })}${weather === 'storm' ? button('weather:clear', 'Clear sky') : button('weather:storm', 'Storm')}</div>`
    }
    const quests = () =>
      story.quests.active
        .map((id) => {
          const q = story.quests.view(id)
          const todo = q.objectives.map(
            (o) =>
              `<li class="${o.done ? 'done' : ''}"><span>${o.done ? '✓' : '·'}</span><span>${esc(o.text)}${o.optional ? ' <small>if you like</small>' : ''}</span><small>${o.need > 1 ? `${o.have}/${o.need}` : ''}</small></li>`,
          )
          return `<h2>${esc(q.name)}</h2><p>${esc(q.journal.at(-1)?.text ?? q.summary)}</p><ul>${todo.join('')}</ul>`
        })
        .join('')
    const people = () =>
      `<h2>People</h2><ul>${story.people.ids
        .filter((id) => story.people.is(id, 'met') || story.places.isInside('reedwater') === (id !== 'corin'))
        .map((id) => {
          const s = story.people.state(id)
          const where = s.place === null ? '' : `${doings[s.doing] ?? s.doing}, ${story.nameOf(s.place)}`
          const quiet = story.busy ? 'In a conversation' : story.dialogue.available(id) ? null : 'Nothing to say right now'
          return `<li><span class="who" style="--who:${colors[id]}">${esc(story.nameOf(id))}</span><small>${esc(where)}</small>${button(`talk:${id}`, 'Talk', { off: quiet })}</li>`
        })
        .join('')}</ul>`
    const pack = () => {
      const things = [...hero.equipment.all().map((w) => w.stack), ...hero.inventory.stacks].map(
        (s) => `${esc(story.nameOf(s.item))}${s.count > 1 ? ` ×${s.count}` : ''}`,
      )
      const learn = hero.skills.view('wayfarer').filter((n) => n.state === 'available' || (n.state === 'owned' && n.because === null))
      return `<h2>You, level ${hero.level}</h2><p class="soft">${[`${hero.count('coin')} coins`, ...things].join(', ')}</p>${learn.length ? `<div class="row">${learn.map((n) => button(`learn:${n.id}`, `Learn ${esc(n.name.toLowerCase())}`)).join('')}</div>` : ''}`
    }

    const folk = () => {
      const beside = new Map<string, number>()
      const dots = story.people.ids.flatMap((id) => {
        const p = story.people.position(id)
        if (!p || !story.people.is(id, 'alive')) return []
        const [x, y] = spot(p.x, p.z)
        const key = `${Math.round(x)},${Math.round(y)}`
        const n = beside.get(key) ?? 0
        beside.set(key, n + 1)
        return `<g transform="translate(${(x + n * 17 - 1).toFixed(1)} ${(y - 22).toFixed(1)})"><circle r="8" fill="${colors[id]}" data-do="talk:${id}"><title>${esc(story.nameOf(id))}</title></circle><text y="4">${esc(story.nameOf(id)[0])}</text></g>`
      })
      const [x, y] = spot(you.position.x, you.position.z)
      return `${dots.join('')}<g transform="translate(${x.toFixed(1)} ${(y + 1).toFixed(1)})"><circle r="6.5" style="fill:none;stroke:#ece6da;stroke-width:2" /><circle r="2.5" fill="#ece6da" /></g>`
    }
    put(
      '.lights',
      Object.entries(marks)
        .flatMap(([id, m]) => {
          if (!m.lit) return []
          const p = story.places.positionOf(id)
          const [x, y] = spot(p.x, p.z)
          return `<rect class="lit" x="${x - 2}" y="${y - 2}" width="4" height="5" />`
        })
        .join(''),
    )

    const draw = () => {
      put('.talk', talk())
      put('.now', now())
      put('.quests', quests())
      put('.people', people())
      put('.hero', pack())
      put('.news', news.length ? `<h2>Lately</h2><ul>${news.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '')
      put('.folk', folk())
      // Dark from about nine in the evening to five in the morning.
      page.style.setProperty('--night', String(clamp((Math.abs(story.clock.hour - 13) - 5) / 3, 0, 1)))
      find('.river').style.strokeWidth = String(river[String(story.facts.get('river'))])
    }
    game.system('update', Order.update.ui, 'story lab', (dt) => {
      if (!story.busy) story.clock.advance(dt * 0.04)
      if (overheard && (overheard.left -= dt) <= 0) overheard = null
      if (goal) {
        const p = you.position
        const left = Math.hypot(goal.x - p.x, goal.z - p.z)
        // Long roads go by quickly.
        const step = Math.min(1, (dt * Math.max(45, left * 1.5)) / Math.max(left, 1e-6))
        teleport(you, p.x + (goal.x - p.x) * step, 0, p.z + (goal.z - p.z) * step)
        story.places.movePlayer(you.position.x, you.position.z)
        if (step === 1 || story.busy) {
          const { then } = goal
          goal = null
          if (step === 1) then?.()
        }
      }
      draw()
    })

    // Begin where the first conversation does.
    story.campaign.begin()
    story.scenes.skip()
    const elder = story.people.position('maren')
    if (elder) teleport(you, elder.x, 0, elder.z)
    story.places.movePlayer(you.position.x, you.position.z)
    story.dialogue.talkTo('maren')
    if (new URLSearchParams(location.search).has('shot'))
      while (story.dialogue.active && !story.dialogue.view?.choices.length) story.dialogue.next()
    draw()
  },
})
