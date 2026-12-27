import {
  allScores,
  allStingers,
  compose,
  defineMotif,
  findScore,
  type GameAudio,
  type Mood,
  moodOf,
  type Part,
  type Phrase,
} from '@gf/audio'
import { chips, fit, h, slider } from './audio-controls.ts'

const MOODS: { id: Mood; label: string }[] = [
  { id: 'explore', label: 'Explore' },
  { id: 'tension', label: 'Tension' },
  { id: 'combat', label: 'Combat' },
  { id: 'boss1', label: 'Boss 1' },
  { id: 'boss2', label: 'Boss 2' },
  { id: 'boss3', label: 'Boss 3' },
  { id: 'wonder', label: 'Wonder' },
  { id: 'sorrow', label: 'Sorrow' },
  { id: 'home', label: 'Home' },
  { id: 'victory', label: 'Victory' },
]

/** Tunes that belong to someone. The melody takes one up when that person is in the scene. */
const THEMES = {
  wanderer: defineMotif('wanderer', '5,:1 1:2 2:1 3:3 1:1 | 4:2 3:1 2:1 5:4'),
  hunter: defineMotif('hunter', '1:3 1:1 3:1 2:1 1:2 | 6,:4 5,:4', 'aeolian'),
}

const COLOR: Record<Part['role'], string> = {
  melody: '#fcd678',
  counter: '#f6883c',
  shadow: '#f6883c',
  chords: '#7d5fd0',
  drone: '#7d5fd0',
  arpeggio: '#d4569a',
  sparkle: '#9fdcff',
  bass: '#cc4252',
  drums: '#b9b0c6',
}
const KEY: [string, string][] = [
  ['Tune', COLOR.melody],
  ['Second line', COLOR.counter],
  ['Harmony', COLOR.chords],
  ['Figures', COLOR.arpeggio],
  ['Bass', COLOR.bass],
  ['Drums', COLOR.drums],
]

/** Choose a score, a mood, and how hard it plays, and watch what is being written. */
export function musicPanel(audio: GameAudio) {
  const state = { score: 'long-road', mood: 'explore' as Mood, intensity: 0.6, theme: null as string | null }
  const canvas = h('canvas', { 'aria-label': 'The notes of the current phrase' })
  const about = h('p', { className: 'soft' })
  const words = h('p', { className: 'soft' })
  const play = h('button', { type: 'button', className: 'play' }, 'Play')

  /** What would be played, for looking at before pressing play: the first phrase with a tune in it. */
  const preview = (): Phrase => {
    const s = findScore(state.score)
    const tunes = s.moods[moodOf(s, state.mood)]?.melody ?? []
    const wanted = Math.max(
      0,
      tunes.findIndex((m) => m !== '-'),
    )
    let p: Phrase | null = null
    for (let i = 0; i <= wanted; i++)
      p = compose(s, {
        mood: state.mood,
        index: i,
        seed: 1,
        theme: state.theme ? THEMES[state.theme as keyof typeof THEMES] : null,
        memory: p?.memory,
      })
    return p as Phrase
  }
  let written = preview()
  let last = ''

  const draw = () => {
    const c = fit(canvas)
    if (!c) return
    const { g, w, h: height } = c
    const live = audio.music.phrase
    const p = live?.phrase ?? written
    const s = findScore(p.score)
    const mood = s.moods[p.mood]
    if (!mood) return
    const x = (step: number) => 6 + (step / p.length) * (w - 12)
    const drums = [...new Set(p.events.flatMap((e) => (e.drum ? [e.drum] : [])))]
    const lanes = Math.min(drums.length * 7, height * 0.3)
    const notes = p.events.filter((e) => !e.drum)
    const low = Math.min(...notes.map((e) => e.midi)) - 1
    const high = Math.max(...notes.map((e) => e.midi)) + 1
    const top = 20
    const bottom = height - lanes - 10
    const y = (midi: number) => bottom - ((midi - low) / (high - low)) * (bottom - top)
    const tall = Math.max(2.5, ((bottom - top) / (high - low)) * 0.9)

    g.font = '11px system-ui'
    for (let b = 0; b < p.bars; b++) {
      g.fillStyle = 'rgba(239,232,220,.09)'
      g.fillRect(x(b * p.meter.steps), 0, 1, height)
    }
    g.fillStyle = '#c9c1d4'
    for (const k of p.chords) if (k.length > 3) g.fillText(k.chord.symbol, x(k.at) + 4, 13)
    // Players that are silent at this intensity are drawn faintly.
    const heard = (part: string) => {
      const [from, full] = mood.parts[part] ?? [0, 0]
      return full <= from ? 1 : Math.max(0, Math.min(1, (state.intensity - from) / (full - from)))
    }
    for (const e of p.events) {
      const role = s.parts[e.part].role
      g.globalAlpha = (0.13 + 0.87 * heard(e.part)) * (0.55 + 0.45 * e.velocity)
      g.fillStyle = COLOR[role]
      if (e.drum) {
        const lane = drums.indexOf(e.drum)
        g.fillRect(x(e.at), height - lanes - 4 + (lane * lanes) / drums.length, 2.5, Math.max(2, lanes / drums.length - 1.5))
      } else {
        g.beginPath()
        g.roundRect(x(e.at), y(e.midi) - tall / 2, Math.max(2, x(e.at + e.length) - x(e.at) - 1), tall, 2)
        g.fill()
      }
    }
    g.globalAlpha = 1
    if (live && live.at >= 0) {
      g.fillStyle = '#fff'
      g.fillRect(x(Math.min(p.length, live.at)), 0, 1.5, height)
    }
    const text = `${s.key} ${(mood.scale ?? s.scale).replace(/[A-Z]/g, (m) => ` ${m.toLowerCase()}`)}, ${mood.meter ?? s.meter}, ${Math.round(60 / p.step / p.meter.beat)} beats a minute`
    if (text !== last) words.textContent = text
    last = text
  }

  const refresh = () => {
    const s = findScore(state.score)
    about.textContent = s.about
    moods.dim((m) => moodOf(s, m) !== m)
    written = preview()
    draw()
  }
  const scores = chips(
    allScores().map((s) => ({ id: s.name, label: s.name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), title: s.about })),
    state.score,
    (id) => {
      state.score = id
      if (audio.music.score) audio.music.play(id, { mood: state.mood, intensity: state.intensity })
      refresh()
    },
  )
  const moods = chips(MOODS, state.mood, (id) => {
    state.mood = id
    if (audio.music.score) audio.music.setMood(id)
    refresh()
  })
  const intensity = slider({
    label: 'Intensity',
    value: state.intensity,
    onInput: (v) => {
      state.intensity = v
      audio.music.intensity = v
      draw()
    },
  })
  const themes = chips(
    [
      { id: 'none', label: 'None' },
      { id: 'wanderer', label: 'The wanderer' },
      { id: 'hunter', label: 'The hunter' },
    ],
    'none',
    (id) => {
      state.theme = id === 'none' ? null : id
      audio.music.setTheme(state.theme)
      refresh()
    },
  )
  play.addEventListener('click', () => {
    if (audio.music.score) audio.music.stop(1.5)
    else audio.music.play(state.score, { mood: state.mood, intensity: state.intensity, theme: state.theme, fade: 0.2 })
  })
  const stings = h('div', { className: 'chips' })
  for (const s of allStingers()) {
    const b = h('button', { type: 'button', title: 'A short figure in the current key, on the next beat' }, s.name.replace('-', ' '))
    b.addEventListener('click', () => audio.music.sting(s.name))
    stings.append(b)
  }

  return {
    el: h(
      'section',
      { 'aria-label': 'Music' },
      h('div', { className: 'row' }, h('h2', {}, 'Music'), play),
      h('div', { className: 'scores' }, scores.el),
      about,
      moods.el,
      intensity.el,
      h('div', { className: 'roll' }, canvas),
      h('div', { className: 'key soft' }, ...KEY.map(([name, color]) => h('span', {}, h('i', { style: `background:${color}` }), name))),
      words,
      h('div', { className: 'row top' }, h('span', { className: 'name' }, 'Theme'), themes.el),
      h('div', { className: 'row top' }, h('span', { className: 'name' }, 'Stingers'), stings),
    ),
    start: refresh,
    update() {
      const on = audio.music.playing
      play.textContent = on ? 'Stop' : audio.music.score ? 'Preparing' : 'Play'
      if (on) draw()
    },
  }
}
