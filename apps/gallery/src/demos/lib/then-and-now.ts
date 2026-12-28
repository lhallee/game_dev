import { hypot } from '@gf/core'
import {
  anomalyAt,
  Climate,
  type Confidence,
  DRY,
  type EarthFrame,
  type Era,
  earthSource,
  eraFor,
  formatLatLon,
  formatYear,
  GROUND_KINDS,
  type GroundKind,
  type LandFeature,
  type LandTile,
  MAP_COLORS,
  type MapBox,
  type MapLabel,
  mapMarks,
  PRESENT,
  paintMap,
  placeFrame,
  placeLabels,
  seaLevelAt,
} from '@gf/world'

export interface Place {
  id: string
  name: string
  middle: { lat: number; lon: number }
  /** Meters across. */
  size: number
  then: number
  packs: { then: string[]; now: string[] }
  /** Spots worth comparing. */
  stops: { at: [lat: number, lon: number]; title: string; text: string }[]
}

/** One year of one place, ready to draw. */
interface Sheet {
  era: Era
  tile: LandTile
  image: HTMLCanvasElement
  features: LandFeature[]
  credits: readonly string[]
}

interface Panel {
  el: HTMLElement
  plate: HTMLElement
  canvas: HTMLCanvasElement
  title: HTMLElement
  cross: HTMLElement
}

/** Samples along each side of a map. */
const CELLS = 720
const SERIF = '"Iowan Old Style", Palatino, "Palatino Linotype", Georgia, "DejaVu Serif", serif'
const PAPER = '#f4eddc'
const INK = '#2a241b'

/** Kinds of ground that read as one on a map. The first gives the color. */
const COVERS: { name: string; kinds: (GroundKind | 'water')[] }[] = [
  { name: 'Woods', kinds: ['forest', 'needles'] },
  { name: 'Fields', kinds: ['crops'] },
  { name: 'Grass and meadow', kinds: ['meadow', 'grass', 'moss', 'tundra'] },
  { name: 'Reeds and marsh', kinds: ['marsh', 'reed', 'mud'] },
  { name: 'Desert and sand', kinds: ['desert', 'sand'] },
  { name: 'Bare rock', kinds: ['rock', 'scree', 'ash', 'pebbles'] },
  { name: 'Built over', kinds: ['cobble', 'dirt', 'road'] },
  { name: 'Snow and ice', kinds: ['snow', 'ice'] },
  { name: 'Water', kinds: ['water'] },
]
const GROUND_WORDS: Partial<Record<GroundKind, string>> = {
  forest: 'Broadleaf woods',
  needles: 'Conifer woods',
  crops: 'Fields',
  cobble: 'Built over',
  dirt: 'Bare earth',
  scree: 'Loose rock',
  ice: 'Glacier',
  reed: 'Reeds',
}
const SURE: Record<Confidence, string> = { high: 'well known', medium: 'likely', low: 'a guess', invented: 'made up' }

const css = (kind: GroundKind | 'water') => `rgb(${(kind === 'water' ? [92, 137, 163] : MAP_COLORS[kind]).join(',')})`
const capital = (s: string) => s[0].toUpperCase() + s.slice(1)
const percent = (v: number) => (v < 0.001 ? '0' : v < 0.0995 ? `${(v * 100).toFixed(1)}%` : `${Math.round(v * 100)}%`)

type Child = Node | string | null | undefined
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, string> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, v)
  e.append(...children.filter((c): c is Node | string => c !== null && c !== undefined))
  return e
}

/** Two maps of one place, a cross that points at the same spot on both, and what differs. */
export class ThenAndNow {
  readonly el: HTMLElement
  private readonly places: Place[]
  private readonly known = new Map<string, Promise<[Sheet, Sheet]>>()
  private readonly panels: [Panel, Panel]
  private readonly tabs = el('nav', { 'aria-label': 'Places' })
  private readonly facts = el('table', { class: 'tn-facts' })
  private readonly shares = el('div', { class: 'tn-shares' })
  private readonly stops = el('ol', { class: 'tn-stops' })
  private readonly about = el('aside', { class: 'tn-about', hidden: '' })
  private place: Place
  private frame: EarthFrame
  private sheets: [Sheet, Sheet] | null = null
  private climate: Climate | null = null
  /** The spot both maps point at, in world coordinates. */
  private spot = { x: 0, z: 0 }

  constructor(places: Place[]) {
    this.places = places
    this.place = places[0]
    this.frame = placeFrame(this.place.middle)
    this.panels = [this.panel('then'), this.panel('now')]
    const more = el('button', { type: 'button', class: 'tn-more', 'aria-expanded': 'false' }, 'Sources and notes')
    more.addEventListener('click', () => {
      this.about.hidden = !this.about.hidden
      more.setAttribute('aria-expanded', String(!this.about.hidden))
    })
    this.el = el(
      'div',
      { class: 'tn' },
      el('header', {}, el('h1', {}, 'One place, two years'), this.tabs, more),
      el('div', { class: 'tn-maps' }, ...this.panels.map((p) => p.el)),
      el('div', { class: 'tn-foot' }, this.stops, this.facts, this.shares),
      this.about,
    )
    for (const p of places) {
      const b = el('button', { type: 'button' }, p.name)
      b.addEventListener('click', () => void this.show(p))
      this.tabs.append(b)
    }
    new ResizeObserver(() => this.draw()).observe(this.panels[0].plate)
  }

  async show(place: Place): Promise<void> {
    this.place = place
    this.sheets = null
    this.frame = placeFrame(place.middle)
    for (const [i, b] of [...this.tabs.children].entries()) b.setAttribute('aria-pressed', String(this.places[i] === place))
    this.panels[0].title.replaceChildren(el('b', {}, formatYear(place.then)))
    this.panels[1].title.replaceChildren(el('b', {}, 'Today'))
    this.draw()
    let job = this.known.get(place.id)
    if (!job) this.known.set(place.id, (job = this.survey(place)))
    const [sheets, climate] = await Promise.all([job, Climate.load()])
    // Someone may have picked another place in the meantime.
    if (this.place !== place) return
    this.sheets = sheets
    this.climate = climate
    this.describe(sheets)
    this.visit(0)
  }

  private survey(place: Place): Promise<[Sheet, Sheet]> {
    const one = async (era: Era, packs: string[]): Promise<Sheet> => {
      const source = earthSource({ frame: this.frame, era, packs, workers: 1 })
      const corner = -place.size / 2
      try {
        const [tile, features] = await Promise.all([
          source.tile(corner, corner, place.size, CELLS),
          source.features(corner, corner, -corner, -corner),
        ])
        // The gazetteer only knows the bigger towns of today. The era pack also says what its own are called now.
        if (era === PRESENT) features.push(...this.namesToday(place, features))
        const { width, height, data } = paintMap(tile)
        const image = el('canvas', { width: String(width), height: String(height) })
        image.getContext('2d')?.putImageData(new ImageData(data, width, height), 0, 0)
        return { era, tile, image, features, credits: source.credits }
      } finally {
        source.dispose?.()
      }
    }
    return Promise.all([one(eraFor(place.middle, place.then), place.packs.then), one(PRESENT, place.packs.now)])
  }

  private namesToday(place: Place, known: LandFeature[]): LandFeature[] {
    const towns = known.filter((f) => f.kind === 'settlement').map((f) => f.points[0])
    return (eraFor(place.middle, place.then).packs[0]?.settlements ?? [])
      .map((s): LandFeature => {
        const name = s.today ?? s.name
        return { id: `today/${s.name}`, kind: 'settlement', name, points: [this.frame.toWorld(...s.at)], size: 1500, data: {} }
      })
      .filter((f) => !towns.some((t) => hypot(t.x - f.points[0].x, t.z - f.points[0].z) < 4000))
  }

  // --- maps ---

  private panel(which: string): Panel {
    const canvas = el('canvas', { tabindex: '0', role: 'img', 'aria-label': `Map, ${which}. Move the cross with the arrow keys.` })
    const title = el('figcaption')
    const cross = el('i', { class: 'tn-cross' })
    const plate = el('div', { class: 'tn-plate' }, canvas, cross)
    const point = (e: PointerEvent) => {
      const { scale, left, top } = this.view()
      const box = canvas.getBoundingClientRect()
      this.point({ x: left + (e.clientX - box.left) / scale, z: top + (e.clientY - box.top) / scale })
      this.pick(-1)
    }
    plate.addEventListener('pointermove', point)
    plate.addEventListener('pointerdown', point)
    canvas.addEventListener('keydown', (e) => {
      const step = (e.shiftKey ? 40 : 8) / this.view().scale
      const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
      if (!move) return
      e.preventDefault()
      this.point({ x: this.spot.x + move[0], z: this.spot.z + move[1] })
      this.pick(-1)
    })
    return { el: el('figure', {}, title, plate), plate, canvas, title, cross }
  }

  /** Both maps fill their frames, so the long side shows the whole width. The short side shows the part with the numbered stops. */
  private view() {
    const { clientWidth: w, clientHeight: h } = this.panels[0].plate
    const { size, stops } = this.place
    const scale = Math.max(w, h) / size
    const at = stops.map((s) => this.frame.toWorld(...s.at))
    const start = (values: number[], pixels: number) => {
      const spare = (size - pixels / scale) / 2
      const middle = (Math.min(...values) + Math.max(...values)) / 2
      return Math.max(-spare, Math.min(spare, middle)) - pixels / scale / 2
    }
    return {
      w,
      h,
      scale,
      left: start(
        at.map((p) => p.x),
        w,
      ),
      top: start(
        at.map((p) => p.z),
        h,
      ),
    }
  }

  private draw() {
    const { w, h, scale, left, top } = this.view()
    if (w === 0 || h === 0) return
    const dpr = Math.min(2, devicePixelRatio)
    const { size } = this.place
    for (const [i, panel] of this.panels.entries()) {
      panel.canvas.width = Math.round(w * dpr)
      panel.canvas.height = Math.round(h * dpr)
      const g = panel.canvas.getContext('2d')
      if (!g) continue
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      const sheet = this.sheets?.[i]
      if (!sheet) {
        g.fillStyle = '#6b604d'
        g.font = `italic 15px ${SERIF}`
        g.textAlign = 'center'
        g.fillText('Drawing the map…', w / 2, h / 2)
        continue
      }
      const step = size / CELLS
      g.imageSmoothingQuality = 'high'
      g.drawImage(
        sheet.image,
        (left + size / 2) / step + 0.5,
        (top + size / 2) / step + 0.5,
        w / scale / step,
        h / scale / step,
        0,
        0,
        w,
        h,
      )
      const { labels, lines } = mapMarks(sheet.features, { x: left, z: top, size: w / scale }, w)
      g.lineJoin = 'round'
      for (const l of lines) {
        g.beginPath()
        for (const p of l.points) g.lineTo(p.x, p.y)
        g.setLineDash(l.guess ? [5, 3.5] : [])
        stroke(g, l.kind === 'road' ? '#7d2f1b' : INK, 1.6, 'rgba(244,237,220,.55)', 3.6)
      }
      g.setLineDash([])
      const stops = this.place.stops.map((s) => {
        const at = this.frame.toWorld(...s.at)
        return { x: (at.x - left) * scale, y: (at.z - top) * scale - 15 }
      })
      const bar = scaleBar(g, h, scale)
      this.write(g, labels, w, h, [bar, ...stops.map(({ x, y }): MapBox => [x - 11, y - 11, x + 11, y + 11])])
      for (const [k, { x, y }] of stops.entries()) badge(g, String(k + 1), x, y)
    }
    this.moveCross()
  }

  private write(g: CanvasRenderingContext2D, labels: MapLabel[], w: number, h: number, keepClear: MapBox[]) {
    const font = (l: MapLabel) => `${l.kind === 'town' ? (l.major ? '600 ' : '') : 'italic '}${l.major ? 14 : 13}px ${SERIF}`
    const width = (l: MapLabel) => {
      g.font = font(l)
      return g.measureText(l.text).width
    }
    g.textAlign = 'left'
    for (const l of placeLabels(labels.slice(0, 40), w, h, width, keepClear)) {
      g.beginPath()
      if (l.kind === 'town') {
        g.arc(l.x, l.y, l.major ? 3.6 : 2.6, 0, 7)
        g.fillStyle = l.guess ? PAPER : '#a5341f'
        g.strokeStyle = l.guess ? '#a5341f' : PAPER
      } else if (l.kind === 'mountain') {
        g.moveTo(l.x, l.y - 5)
        g.lineTo(l.x + 5, l.y + 4)
        g.lineTo(l.x - 5, l.y + 4)
        g.closePath()
        g.fillStyle = '#4a4036'
        g.strokeStyle = PAPER
      }
      g.lineWidth = 1.3
      if (l.kind === 'town' || l.kind === 'mountain') {
        g.fill()
        g.stroke()
      }
      g.font = font(l)
      g.lineWidth = 3
      g.strokeStyle = 'rgba(244,237,220,.9)'
      g.strokeText(l.text, l.left, l.baseline)
      g.fillStyle = l.kind === 'water' ? '#1f4a75' : INK
      g.fillText(l.text, l.left, l.baseline)
    }
  }

  // --- the spot both maps point at ---

  private point(to: { x: number; z: number }) {
    const { w, h, scale, left, top } = this.view()
    const within = (v: number, from: number, pixels: number) => Math.max(from + 1, Math.min(from + pixels / scale - 1, v))
    this.spot = { x: within(to.x, left, w), z: within(to.z, top, h) }
    this.moveCross()
    this.compare()
  }

  private moveCross() {
    const { scale, left, top } = this.view()
    for (const p of this.panels) {
      p.cross.hidden = !this.sheets
      p.cross.style.transform = `translate(${(this.spot.x - left) * scale}px, ${(this.spot.z - top) * scale}px)`
    }
  }

  private visit(k: number) {
    this.point(this.frame.toWorld(...this.place.stops[k].at))
    this.pick(k)
  }

  private pick(k: number) {
    for (const [i, li] of [...this.stops.children].entries()) li.classList.toggle('on', i === k)
  }

  private compare() {
    if (!this.sheets || !this.climate) return
    const { climate, spot } = this
    const g = this.frame.toGeo(spot.x, spot.z)
    const columns = this.sheets.map((s) => {
      const t = s.tile
      const n = t.cells + 1
      const at = (v: number, from: number) => Math.min(t.cells, Math.max(0, Math.round(((v - from) / t.size) * t.cells)))
      const i = at(spot.z, t.z) * n + at(spot.x, t.x)
      const [h, water] = [t.heights[i], t.water[i]]
      const depth = water > DRY / 2 ? water - h : 0
      const kind = GROUND_KINDS[t.kinds[i]]
      const year = climate.year(g.lat, g.lon, Math.max(h, water), anomalyAt(s.era, g.lat, g.lon))
      const town = s.features
        .filter((f) => f.kind === 'settlement')
        .map((f) => ({ name: f.name, away: hypot(f.points[0].x - spot.x, f.points[0].z - spot.z), size: f.size }))
        .sort((a, b) => a.away - b.away)[0]
      const degrees = (v: number) => `${v.toFixed(0).replace('-', '−')}°`
      return [
        depth > 0 ? (Math.abs(water) < 0.05 ? 'Sea' : 'Fresh water') : (GROUND_WORDS[kind] ?? capital(kind)),
        depth > 0 ? `${Math.max(1, depth).toFixed(0)} m deep` : `${h.toFixed(0)} m`,
        town ? (town.away < town.size ? `In ${town.name}` : `${town.name}, ${(town.away / 1000).toFixed(0)} km`) : 'None on the map',
        `${degrees(year.temperature[0])}, ${degrees(year.temperature[6])}C`,
        `${(Math.round(year.annualRain / 10) * 10).toLocaleString('en')} mm`,
      ]
    })
    const rows = ['Ground', 'Height', 'Nearest town', 'January, July', 'Yearly rain']
    this.facts.replaceChildren(
      el('caption', {}, `At the cross, ${formatLatLon(g, 2)}`),
      el('tr', {}, el('td'), ...this.sheets.map((s) => el('th', { scope: 'col' }, yearName(s.era)))),
      ...rows.map((name, r) => {
        const cells = columns.map((c) => c[r])
        return el(
          'tr',
          cells[0] === cells[1] ? {} : { class: 'differs' },
          el('th', { scope: 'row' }, name),
          ...cells.map((c) => el('td', {}, c)),
        )
      }),
    )
  }

  // --- what doesn't depend on the spot ---

  private describe(sheets: [Sheet, Sheet]) {
    const { place } = this
    const [then] = sheets
    const pack = then.era.packs[0]
    this.panels[0].title.replaceChildren(el('b', {}, formatYear(place.then)), pack ? el('span', {}, pack.name) : '')
    this.panels[1].title.replaceChildren(el('b', {}, 'Today'), el('span', {}, 'As surveyed'))
    this.stops.replaceChildren(
      ...place.stops.map((s, k) => {
        const b = el('button', { type: 'button' }, el('b', {}, s.title), el('span', {}, s.text))
        b.addEventListener('click', () => this.visit(k))
        return el('li', {}, b)
      }),
    )
    const shares = sheets.map((s) => coverShares(s.tile))
    const shown = COVERS.map((c, i) => ({ ...c, then: shares[0][i], now: shares[1][i] })).filter((c) => Math.max(c.then, c.now) > 0.004)
    const bar = (key: 'then' | 'now') =>
      el(
        'div',
        { class: 'tn-bar' },
        ...shown.map((c) => el('i', { style: `flex: ${c[key].toFixed(4)} 0 0; background: ${css(c.kinds[0])}` })),
      )
    this.shares.replaceChildren(
      el(
        'table',
        {},
        el('caption', {}, 'What covers this land'),
        el('tr', {}, el('td'), ...sheets.map((s) => el('th', { scope: 'col' }, yearName(s.era)))),
        ...shown.map((c) =>
          el(
            'tr',
            {},
            el('th', { scope: 'row' }, el('i', { style: `background: ${css(c.kinds[0])}` }), c.name),
            el('td', {}, percent(c.then)),
            el('td', {}, percent(c.now)),
          ),
        ),
      ),
      el('div', { class: 'tn-bars', 'aria-hidden': 'true' }, bar('then'), bar('now')),
    )
    this.about.replaceChildren(...this.notes(then))
    this.draw()
  }

  /** What the era pack says about itself. */
  private notes(then: Sheet): Node[] {
    const { place } = this
    const pack = then.era.packs[0]
    const list = (items: Child[]) => el('ul', {}, ...items.map((i) => el('li', {}, i)))
    const claim = (text: string, sure: Confidence) => el('span', {}, `${text} `, el('em', { class: sure }, SURE[sure]))
    const sea = seaLevelAt(then.era, place.middle.lat, place.middle.lon)
    const level =
      Math.abs(sea) < 0.05
        ? 'The sea stands about where it does today.'
        : `The sea stands ${Math.abs(sea).toFixed(2)} m ${sea < 0 ? 'lower' : 'higher'} than today.`
    return [
      el('h2', {}, `${place.name} in ${formatYear(place.then)}`),
      el('p', {}, pack ? pack.summary : 'No era pack describes this place, so general rules decide everything.', ` ${level}`),
      ...(pack
        ? [
            el('p', {}, claim(pack.calendar.local ?? '', pack.calendar.confidence)),
            el('p', {}, 'Hollow marks on the map are towns whose size is a guess. Dashed roads are guesses altogether.'),
            el('h3', {}, 'What to know'),
            list((pack.notes ?? []).map((n) => claim(`${capital(n.topic)}. ${n.text}`, n.confidence))),
            el('h3', {}, 'Places'),
            list((pack.settlements ?? []).map((s) => claim(`${s.name}, about ${s.population.toLocaleString('en')} people.`, s.confidence))),
            el('h3', {}, 'Sources'),
            list(
              pack.sources.map((s) =>
                s.url
                  ? el('a', { href: s.url, target: '_blank', rel: 'noreferrer' }, s.title)
                  : `${s.title}${s.author ? `, ${s.author}` : ''}`,
              ),
            ),
          ]
        : []),
      el('h3', {}, 'Map data'),
      list([...then.credits]),
    ]
  }
}

const yearName = (era: Era) => (era === PRESENT ? 'Today' : formatYear(era.year))

/** Share of the land under each of `COVERS`. */
function coverShares(t: LandTile): number[] {
  const of = new Uint8Array(GROUND_KINDS.length)
  for (const [i, c] of COVERS.entries()) for (const k of c.kinds) if (k !== 'water') of[GROUND_KINDS.indexOf(k)] = i
  const out = COVERS.map(() => 0)
  for (let i = 0; i < t.kinds.length; i++) out[t.water[i] > DRY / 2 && t.water[i] > t.heights[i] ? COVERS.length - 1 : of[t.kinds[i]]]++
  return out.map((c) => c / t.kinds.length)
}

function stroke(g: CanvasRenderingContext2D, color: string, width: number, halo: string, wide: number) {
  g.strokeStyle = halo
  g.lineWidth = wide
  g.stroke()
  g.strokeStyle = color
  g.lineWidth = width
  g.stroke()
}

function badge(g: CanvasRenderingContext2D, text: string, x: number, y: number) {
  g.beginPath()
  g.arc(x, y, 8, 0, 7)
  g.fillStyle = INK
  g.fill()
  g.fillStyle = PAPER
  g.font = `600 11.5px ${SERIF}`
  g.textAlign = 'center'
  g.fillText(text, x, y + 4)
}

/** Draws a round number of meters and returns the room it took. */
function scaleBar(g: CanvasRenderingContext2D, h: number, scale: number): MapBox {
  const room = 110 / scale
  const unit = 10 ** Math.floor(Math.log10(room))
  const length = [5, 2, 1].map((k) => k * unit).find((v) => v <= room) ?? unit
  g.beginPath()
  g.moveTo(14, h - 19)
  g.lineTo(14, h - 14)
  g.lineTo(14 + length * scale, h - 14)
  g.lineTo(14 + length * scale, h - 19)
  stroke(g, INK, 1.6, PAPER, 4.5)
  g.font = `12px ${SERIF}`
  g.textAlign = 'left'
  g.lineWidth = 3
  g.strokeStyle = PAPER
  g.strokeText(`${length / 1000} km`, 20 + length * scale, h - 13)
  g.fillStyle = INK
  g.fillText(`${length / 1000} km`, 20 + length * scale, h - 13)
  return [8, h - 28, 66 + length * scale, h - 6]
}

export const THEN_AND_NOW = `
.tn { position: absolute; inset: 0; overflow: auto; box-sizing: border-box; display: grid; grid-template-rows: auto minmax(220px, 1fr) auto; gap: 10px;
  padding: 12px 18px 12px; background: ${PAPER}; color: ${INK}; font: 13.5px/1.4 ${SERIF}; }
.tn [hidden] { display: none; }
.tn button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; text-align: left; }
.tn button:focus-visible, .tn canvas:focus-visible, .tn a:focus-visible { outline: 2px solid #a5341f; outline-offset: 2px; }
.tn header { display: flex; align-items: baseline; gap: 22px; }
.tn h1 { margin: 0; font-size: 21px; font-weight: 600; }
.tn nav { display: flex; gap: 16px; flex: 1; }
.tn nav button, .tn .tn-more { padding: 2px 0; border-bottom: 2px solid transparent; color: #6b604d; }
.tn nav button:hover, .tn .tn-more:hover { color: ${INK}; }
.tn nav button[aria-pressed=true], .tn .tn-more[aria-expanded=true] { color: ${INK}; border-color: #a5341f; }
.tn-maps { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; min-height: 0; }
.tn figure { margin: 0; min-height: 0; display: grid; grid-template-rows: auto 1fr; gap: 4px; }
.tn figcaption { display: flex; align-items: baseline; gap: 10px; color: #6b604d; white-space: nowrap; overflow: hidden; }
.tn figcaption b { font-size: 19px; line-height: 1.2; font-weight: 600; color: ${INK}; }
.tn-plate { position: relative; min-height: 0; overflow: hidden; outline: 1px solid #5b4f3c; background: #ebe2cc; cursor: crosshair; touch-action: none; }
.tn-plate canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.tn-cross { position: absolute; left: 0; top: 0; pointer-events: none; }
.tn-cross::before, .tn-cross::after { content: ''; position: absolute; background: #fffaf0; box-shadow: 0 0 0 1px #a5341f; }
.tn-cross::before { left: -11px; top: -.5px; width: 22px; height: 1px; }
.tn-cross::after { top: -11px; left: -.5px; height: 22px; width: 1px; }
.tn-foot { display: grid; grid-template-columns: 1fr 1.45fr 1fr; gap: 26px; align-items: start; }
.tn-stops { margin: 0; padding: 0; list-style: none; counter-reset: stop; display: grid; gap: 5px; }
.tn-stops li { counter-increment: stop; position: relative; padding-left: 26px; }
.tn-stops li::before { content: counter(stop); position: absolute; left: 0; top: 1px; width: 17px; height: 17px; border-radius: 50%; background: ${INK}; color: ${PAPER}; font-size: 11.5px; line-height: 17px; text-align: center; font-weight: 600; }
.tn-stops b { display: block; font-weight: 600; border-bottom: 1px solid transparent; width: fit-content; }
.tn-stops button:hover b { border-color: currentColor; }
.tn-stops span { display: none; color: #57503f; font-size: 12.5px; line-height: 1.35; }
.tn-stops li.on span { display: block; }
.tn-stops li.on::before { background: #a5341f; }
.tn table { border-collapse: collapse; width: 100%; font-size: 13px; }
.tn caption { text-align: left; font-weight: 600; font-size: 13.5px; padding-bottom: 2px; }
.tn th { font-weight: 400; text-align: left; color: #6b604d; padding: 1px 8px 1px 0; white-space: nowrap; }
.tn td { padding: 1px 8px 1px 0; font-variant-numeric: tabular-nums; }
.tn-facts { table-layout: fixed; }
.tn-facts td:first-child { width: 7.6em; }
.tn-facts .differs td { font-weight: 600; }
.tn-shares th i { display: inline-block; width: 10px; height: 10px; margin-right: 7px; outline: 1px solid #0003; }
.tn-shares th[scope=row] { color: ${INK}; }
.tn-shares td, .tn-shares th[scope=col] { text-align: right; }
.tn-shares { display: grid; grid-template-columns: 1fr 30px; gap: 12px; }
.tn-bars { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.tn-bar { display: flex; flex-direction: column; outline: 1px solid #0003; }
.tn-about { position: absolute; right: 18px; top: 46px; bottom: 12px; width: min(430px, calc(100% - 36px)); box-sizing: border-box; overflow: auto; padding: 14px 18px; background: ${PAPER}; border: 1px solid #5b4f3c; box-shadow: 0 6px 24px #0004; }
.tn-about h2 { margin: 0 0 6px; font-size: 18px; font-weight: 600; }
.tn-about h3 { margin: 12px 0 2px; font-size: 13.5px; font-weight: 600; }
.tn-about p { margin: 0 0 6px; }
.tn-about ul { margin: 0; padding-left: 16px; }
.tn-about li { margin: 2px 0; }
.tn-about a { color: #1f4a75; }
.tn-about em { color: #6b604d; font-size: 12px; white-space: nowrap; }
.tn-about em::before { content: '('; }
.tn-about em::after { content: ')'; }
.tn-about em.low, .tn-about em.invented { color: #a5341f; }
@media (max-height: 700px) {
  .tn { gap: 8px; padding-block: 8px 10px; }
  .tn table { font-size: 12.5px; line-height: 1.26; }
  .tn-stops { gap: 3px; }
  .tn-stops span { font-size: 12px; line-height: 1.3; }
}
@media (max-width: 760px) {
  .tn { display: block; }
  .tn header { flex-wrap: wrap; gap: 4px 16px; }
  .tn h1 { width: 100%; }
  .tn-maps, .tn-foot { grid-template-columns: 1fr; margin-top: 12px; }
  .tn-plate { height: 72vw; touch-action: pan-y; }
}
`
