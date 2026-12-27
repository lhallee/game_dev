import { calmDay, type GameAudio, mixAmbience, type Surroundings } from '@gf/audio'
import { chips, h, type Slider, slider } from './audio-controls.ts'

type Facts = Partial<Surroundings>

const PLACES: { id: string; label: string; facts: Facts }[] = [
  { id: 'dawn', label: 'Forest at dawn', facts: { hour: 6.2, temperature: 14, wind: 2.5, forest: 0.9, stream: 0.35 } },
  { id: 'meadow', label: 'Meadow', facts: { hour: 11, temperature: 21, wind: 3, grass: 0.9 } },
  { id: 'night', label: 'Summer night', facts: { hour: 23, temperature: 21, wind: 1.5, forest: 0.5, grass: 0.6, lake: 0.5 } },
  { id: 'storm', label: 'Thunderstorm', facts: { hour: 17, temperature: 16, rain: 0.9, wind: 13, storm: 0.8, forest: 0.4 } },
  { id: 'shore', label: 'Shore', facts: { hour: 14, temperature: 17, sea: 1, wind: 7, grass: 0.2 } },
  { id: 'village', label: 'Village', facts: { hour: 9.5, temperature: 16, people: 0.6, wind: 2.5, grass: 0.3 } },
  { id: 'tavern', label: 'Tavern', facts: { hour: 21, people: 0.85, indoors: 1, hearth: 0.8 } },
  { id: 'pines', label: 'Winter pines', facts: { hour: 10, temperature: -8, wind: 5, snow: 0.12, forest: 0.8, needles: 1 } },
  { id: 'blizzard', label: 'Blizzard', facts: { hour: 15, temperature: -14, snow: 1, wind: 17, forest: 0.3 } },
  { id: 'cabin', label: 'Cabin', facts: { hour: 22, temperature: -12, indoors: 1, hearth: 1, wind: 15, snow: 0.9 } },
  { id: 'cave', label: 'Cave', facts: { cave: 1, wind: 0 } },
  { id: 'dread', label: 'Something is wrong', facts: { hour: 1, dread: 1, wind: 4, forest: 0.6, temperature: 3 } },
]

const clock = (v: number) => `${Math.floor(v) % 24}:${String(Math.floor((v % 1) * 60)).padStart(2, '0')}`
const SLIDERS: { id: keyof Surroundings; label: string; min?: number; max?: number; step?: number; show?: (v: number) => string }[] = [
  { id: 'hour', label: 'Time', max: 24, step: 0.1, show: clock },
  { id: 'temperature', label: 'Temperature', min: -25, max: 35, step: 1, show: (v) => `${v}°` },
  { id: 'wind', label: 'Wind', max: 25, step: 0.5, show: (v) => `${v} m/s` },
  { id: 'rain', label: 'Rain' },
  { id: 'snow', label: 'Snow' },
  { id: 'storm', label: 'Lightning' },
  { id: 'forest', label: 'Trees' },
  { id: 'sea', label: 'Sea' },
  { id: 'people', label: 'People' },
  { id: 'indoors', label: 'Indoors' },
  { id: 'hearth', label: 'Hearth' },
  { id: 'dread', label: 'Dread' },
]

/** `bird/owl` reads as "owl", and `branch/creak` as "branch creak". */
const nameOf = (sound: string) => sound.replace(/^(bird|creature)\//, '').replace(/[/-]/g, ' ')

/** Describe a place, and hear and see what the ambience makes of it. */
export function ambiencePanel(audio: GameAudio) {
  let facts: Surroundings = { ...calmDay, ...PLACES[0].facts }
  let on = false
  audio.ambience.enabled = false
  const heard = h('div', { className: 'heard' })
  const listen = h('button', { type: 'button', className: 'play' }, 'Listen')
  listen.addEventListener('click', () => {
    on = !on
    audio.ambience.enabled = on
    listen.textContent = on ? 'Stop' : 'Listen'
  })
  const show = () => {
    audio.ambience.set(facts)
    const mix = mixAmbience(facts)
    const beds = [...mix.beds].sort((a, b) => b[1].level - a[1].level).slice(0, 8)
    const calls = mix.calls.sort((a, b) => b.perMinute - a.perMinute).slice(0, 7)
    heard.replaceChildren(
      ...beds.flatMap(([name, b]) => [
        h('span', {}, name.slice(4).replace(/-/g, ' ')),
        h('div', { style: `--w:${Math.min(100, b.level * 80)}%` }),
      ]),
      h('p', { className: 'calls soft' }, calls.length > 0 ? `Now and then: ${calls.map((c) => nameOf(c.call.sound)).join(', ')}` : ''),
    )
  }
  const sliders = new Map<keyof Surroundings, Slider>()
  const places = chips(PLACES, PLACES[0].id, (id) => {
    facts = { ...calmDay, ...PLACES.find((p) => p.id === id)?.facts }
    for (const [k, s] of sliders) s.set(facts[k] ?? 0)
    show()
  })
  for (const { id, ...o } of SLIDERS)
    sliders.set(
      id,
      slider({
        ...o,
        value: facts[id] ?? 0,
        onInput: (v) => {
          ;(facts as Record<keyof Surroundings, number | null>)[id] = v
          places.set(null)
          show()
        },
      }),
    )

  return {
    el: h(
      'section',
      { 'aria-label': 'Ambience' },
      h('div', { className: 'row' }, h('h2', {}, 'Ambience'), listen),
      places.el,
      h('div', {}, ...[...sliders.values()].map((s) => s.el)),
      heard,
    ),
    start: show,
  }
}
