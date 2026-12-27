import { allSounds, allVoices, findSound, type GameAudio, levels, manners, report, type SoundDef, type SoundHandle } from '@gf/audio'
import { drawSound, h } from './audio-controls.ts'

/** Shown first: one of each kind of thing the library can do. */
const HIGHLIGHTS = [
  'fire/impact-big',
  'frost/impact',
  'lightning/release',
  'void/cast',
  'parry/ring',
  'swing/heavy',
  'explosion/huge',
  'break/glass-big',
  'step/snow-run',
  'bird/robin',
  'creature/howl',
  'bell/large',
]

const LINES = [
  'Not tonight. The ice is thin, and the river has a long memory.',
  'You came all this way, in the snow, for a lantern?',
  'Stand behind me. Whatever you hear, do not look back!',
]

interface Drawing {
  channels: Float32Array[]
  rate: number
}

/** Browse, look at, and play every sound in the library. */
export function soundsPanel(audio: GameAudio) {
  const all = allSounds()
  const groups = new Map<string, SoundDef[]>()
  for (const s of all) {
    const g = s.name.split('/')[0]
    groups.set(g, [...(groups.get(g) ?? []), s])
  }
  const drawings = new Map<string, Promise<Drawing>>()
  /** The same samples you hear, made by the same threads. */
  const render = (def: SoundDef) => {
    let d = drawings.get(def.name)
    if (!d) {
      d = audio.bank.queue.run({ kind: 'sound', def, variation: 0, rate: 32000 }, 6)
      drawings.set(def.name, d)
      if (drawings.size > 90) drawings.delete(drawings.keys().next().value as string)
    }
    return d
  }

  const tiles = h('div', { className: 'tiles' })
  const search = h('input', { type: 'search', placeholder: `Search ${all.length} sounds`, 'aria-label': 'Search sounds' })
  const picture = h('canvas', {})
  const title = h('b', {})
  const about = h('p', { className: 'about soft' })
  const facts = h('dl', {})
  let shown = 0
  let playing: { handle: SoundHandle; tile: HTMLElement } | null = null

  const inspect = async (def: SoundDef) => {
    const d = await render(def)
    title.textContent = def.name
    about.textContent = def.about ?? `One of ${groups.get(def.name.split('/')[0])?.length} sounds in "${def.name.split('/')[0]}".`
    const r = report(d.channels, d.rate)
    const rows: [string, string][] = [
      ['Length', `${r.seconds.toFixed(2)} s${def.loop ? ', loops' : ''}`],
      ['Class', def.loudness],
      ['LUFS', `${(levels[def.loudness] + (def.level ?? 0)).toFixed(0)}`],
      ['Peak', `${r.peak.toFixed(0)} dB`],
      ['Center', `${r.centroid < 1000 ? `${r.centroid.toFixed(0)} Hz` : `${(r.centroid / 1000).toFixed(1)} kHz`}`],
      ['Takes', String(def.loop ? 1 : (def.variations ?? 3))],
    ]
    facts.replaceChildren(...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))
    drawSound(picture, d.channels, d.rate, true)
  }

  const stop = () => {
    playing?.handle.stop(0.25)
    playing?.tile.classList.remove('on')
    playing = null
  }
  const press = async (def: SoundDef, tile: HTMLElement) => {
    const again = playing?.tile === tile && playing.handle.playing && (def.loop ?? 0) > 0
    stop()
    for (const t of tiles.children) t.setAttribute('aria-pressed', String(t === tile))
    if (again) return
    const handle = audio.play(def.name, { patient: true })
    playing = { handle, tile }
    const d = await render(def)
    tile.style.setProperty('--long', `${d.channels[0].length / d.rate}s`)
    tile.classList.toggle('loop', (def.loop ?? 0) > 0)
    tile.classList.remove('on')
    void tile.offsetWidth
    tile.classList.add('on')
    if (!def.loop) setTimeout(() => tile.classList.remove('on'), (1000 * d.channels[0].length) / d.rate)
    await inspect(def)
  }

  const fill = async (list: readonly SoundDef[]) => {
    const mine = ++shown
    stop()
    const made = list.slice(0, 60).map((def) => {
      const canvas = h('canvas', {})
      const short = list.every((s) => s.name.split('/')[0] === def.name.split('/')[0]) ? def.name.split('/')[1] : def.name
      const long = h('i', {})
      const tile = h('button', { type: 'button', className: 'tile', title: def.about ?? def.name }, canvas, long, h('b', {}, short))
      tile.addEventListener('click', () => press(def, tile))
      return { def, tile, canvas, long }
    })
    tiles.replaceChildren(...made.map((m) => m.tile))
    tiles.scrollTop = 0
    if (list.length === 0) tiles.append(h('p', { className: 'soft' }, 'No sound has that name. Try "fire", "step", or "bell".'))
    await Promise.all(
      made.map(async ({ def, canvas, long }) => {
        const d = await render(def)
        if (mine !== shown) return
        long.textContent = def.loop ? 'loop' : `${(d.channels[0].length / d.rate).toFixed(1)} s`
        drawSound(canvas, d.channels, d.rate)
      }),
    )
  }

  const names = new Map<string, HTMLButtonElement>()
  const pick = (id: string) => {
    for (const [k, b] of names) b.setAttribute('aria-pressed', String(k === id))
    return fill(id === 'highlights' ? HIGHLIGHTS.map((n) => findSound(n)).filter((s): s is SoundDef => !!s) : (groups.get(id) ?? []))
  }
  const list = h('div', { className: 'groups' })
  for (const [id, count] of [['highlights', HIGHLIGHTS.length] as const, ...[...groups].map(([g, s]) => [g, s.length] as const)]) {
    const b = h('button', { type: 'button' }, id, h('small', {}, String(count)))
    b.addEventListener('click', () => {
      search.value = ''
      pick(id)
    })
    names.set(id, b)
    list.append(b)
  }
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase()
    if (!q) return pick('highlights')
    for (const b of names.values()) b.setAttribute('aria-pressed', 'false')
    const words = q.split(/\s+/)
    return fill(all.filter((s) => words.every((w) => s.name.includes(w) || s.about?.toLowerCase().includes(w))))
  })

  const who = h(
    'select',
    { 'aria-label': 'Voice' },
    ...allVoices()
      .slice(0, 7)
      .map((v) => h('option', { value: v }, v)),
  )
  const mood = h('select', { 'aria-label': 'Mood' }, ...Object.keys(manners).map((m) => h('option', { value: m }, m)))
  const said = h('b', {})
  const unsaid = h('span', {}, LINES[0])
  const speak = h('button', { type: 'button' }, 'Speak')
  let line = -1
  let speech: ReturnType<GameAudio['voices']['say']> | null = null
  speak.addEventListener('click', () => {
    line = (line + 1) % LINES.length
    speech = audio.voices.say(LINES[line], { who: who.value, mood: mood.value, perSecond: 30 })
  })

  return {
    el: h(
      'section',
      { 'aria-label': 'Sounds' },
      h('div', { className: 'row' }, h('h2', {}, 'Sounds'), search),
      h('div', { className: 'browser' }, list, tiles),
      h('div', { className: 'detail' }, picture, h('div', {}, title, about, facts)),
      h('div', { className: 'row' }, h('h2', { style: 'flex:none' }, 'Voices'), who, mood, speak),
      h('p', { className: 'line' }, said, unsaid),
    ),
    async start() {
      await pick('highlights')
      await inspect(findSound(HIGHLIGHTS[0]) as SoundDef)
    },
    update() {
      if (!speech) return
      said.textContent = speech.text.slice(0, speech.playing ? speech.chars : undefined)
      unsaid.textContent = speech.playing ? speech.text.slice(speech.chars) : ''
      if (!speech.playing) speech = null
    },
  }
}
