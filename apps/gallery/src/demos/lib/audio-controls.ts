import { heat, spectrogram } from '@gf/audio'

/** Small building blocks for the audio page: elements, sliders, chips, and pictures of sound. */

type Child = Node | string | null | undefined | false
type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & {
  style?: string
  [attribute: `data-${string}` | `aria-${string}`]: string
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style' || k.startsWith('data-') || k.startsWith('aria-')) el.setAttribute(k, String(v))
    else (el as unknown as Record<string, unknown>)[k] = v
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false))
  return el
}

export interface Slider {
  el: HTMLElement
  set(v: number): void
}

export function slider(o: {
  label: string
  min?: number
  max?: number
  step?: number
  value: number
  show?: (v: number) => string
  onInput: (v: number) => void
}): Slider {
  const { min = 0, max = 1, step = 0.01, show = (v) => `${Math.round(v * 100)}` } = o
  const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': o.label })
  const out = h('output', {})
  const paint = (v: number) => {
    input.style.setProperty('--at', `${((v - min) / (max - min)) * 100}%`)
    out.textContent = show(v)
  }
  input.addEventListener('input', () => {
    paint(input.valueAsNumber)
    o.onInput(input.valueAsNumber)
  })
  const set = (v: number) => {
    input.value = String(v)
    paint(v)
  }
  set(o.value)
  return { el: h('label', { className: 'slider' }, h('span', {}, o.label), input, out), set }
}

export interface Chips<T extends string> {
  el: HTMLElement
  set(value: T | null): void
  /** Dim the ones that don't apply. */
  dim(test: (id: T) => boolean): void
}

export function chips<T extends string>(
  list: readonly { id: T; label: string; title?: string }[],
  value: T | null,
  onPick: (id: T) => void,
): Chips<T> {
  const buttons = new Map<T, HTMLButtonElement>()
  const set = (v: T | null) => {
    for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === v))
  }
  for (const { id, label, title } of list) {
    const b = h('button', { type: 'button', title: title ?? '' }, label)
    b.addEventListener('click', () => {
      set(id)
      onPick(id)
    })
    buttons.set(id, b)
  }
  set(value)
  return {
    el: h('div', { className: 'chips' }, ...buttons.values()),
    set,
    dim: (test) => {
      for (const [id, b] of buttons) b.classList.toggle('dim', test(id))
    },
  }
}

/** Match a canvas to its size on screen, clear it, and return a context that draws in CSS pixels. */
export function fit(canvas: HTMLCanvasElement): { g: CanvasRenderingContext2D; w: number; h: number } | null {
  const w = canvas.clientWidth
  const height = canvas.clientHeight
  if (w < 2 || height < 2) return null
  const ratio = Math.min(2, devicePixelRatio)
  const [pw, ph] = [Math.round(w * ratio), Math.round(height * ratio)]
  // Setting the size allocates new memory, so only do it when it changed.
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw
    canvas.height = ph
  }
  const g = canvas.getContext('2d') as CanvasRenderingContext2D
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
  g.clearRect(0, 0, w, height)
  return { g, w, h: height }
}

/** Waveform above, spectrogram below: time runs right, pitch runs up. */
export function drawSound(canvas: HTMLCanvasElement, channels: readonly Float32Array[], rate: number, axis = false) {
  const c = fit(canvas)
  if (!c || channels.length === 0) return
  const { g, w, h: height } = c
  const n = channels[0].length
  const mono = new Float32Array(n)
  for (const x of channels) for (let i = 0; i < n; i++) mono[i] += x[i] / channels.length

  const waveH = Math.round(height * 0.24)
  let peak = 1e-6
  for (const v of mono) peak = Math.max(peak, Math.abs(v))
  g.fillStyle = '#e8d9bd'
  for (let x = 0; x < w; x += 0.5) {
    const a = Math.floor((x / w) * n)
    const b = Math.max(a + 1, Math.floor(((x + 0.5) / w) * n))
    let lo = 0
    let hi = 0
    for (let k = a; k < b; k++) {
      lo = Math.min(lo, mono[k])
      hi = Math.max(hi, mono[k])
    }
    const half = waveH / 2 - 1
    g.fillRect(x, waveH / 2 - (hi / peak) * half - 0.25, 0.5, ((hi - lo) / peak) * half + 0.5)
  }

  const top = waveH + 2
  const columns = Math.min(320, Math.round(w))
  const rows = Math.round(height - top)
  const s = spectrogram(mono, columns, rows, rate, 40, 15000)
  let most = -200
  for (const v of s.data) most = Math.max(most, v)
  const image = new ImageData(columns, rows)
  for (let r = 0; r < rows; r++)
    for (let x = 0; x < columns; x++) {
      const [red, green, blue] = heat((s.data[r * columns + x] - most + 68) / 68)
      image.data.set([red, green, blue, 255], ((rows - 1 - r) * columns + x) * 4)
    }
  const small = new OffscreenCanvas(columns, rows)
  small.getContext('2d')?.putImageData(image, 0, 0)
  g.imageSmoothingQuality = 'high'
  g.drawImage(small, 0, top, w, rows)
  if (axis) {
    g.font = '10px system-ui'
    g.fillStyle = '#efe8dc'
    g.strokeStyle = 'rgba(8,9,20,.75)'
    g.lineWidth = 3
    g.lineJoin = 'round'
    for (const [hz, label] of [
      [100, '100 Hz'],
      [1000, '1 kHz'],
      [10000, '10 kHz'],
    ] as const) {
      const y = top + rows * (1 - Math.log(hz / 40) / Math.log(15000 / 40))
      g.fillRect(0, y, 5, 1)
      g.strokeText(label, 8, y + 3)
      g.fillText(label, 8, y + 3)
    }
  }
}

export const CSS = `
.au { position: fixed; inset: 0; display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 1.1em; padding: 1.3em 1.9em 1.4em;
  background: #080914; color: #efe8dc; font-size: clamp(10.5px, 1.05vw, 17px); line-height: 1.4; color-scheme: dark; font-variant-numeric: tabular-nums; }
.au * { box-sizing: border-box; }
.au canvas { position: static; width: auto; height: auto; }
.au h1 { font-size: 1.75em; font-weight: 640; letter-spacing: -.02em; line-height: 1; margin: 0; }
.au h2 { font-size: 1.12em; font-weight: 620; margin: 0; }
.au p { margin: 0; }
.au .soft { color: #a59db3; }
.au header { display: flex; align-items: center; gap: 1.6em; }
.au header .grow { flex: 1; }
.au header canvas { width: 11em; height: 1.5em; }
.au main { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1.18fr) minmax(0, .92fr); gap: 2.1em; min-height: 0; }
.au section { display: flex; flex-direction: column; gap: .8em; min-height: 0; min-width: 0; }
.au .row { display: flex; align-items: center; gap: .7em; }
.au .row > h2 { flex: 1; }
.au .row.top { align-items: baseline; }
.au .row > .name { flex: none; width: 4.2em; color: #a59db3; }
.au button, .au select, .au input[type=search] { font: inherit; color: inherit; background: #171a2c; border: 1px solid transparent; border-radius: .45em; padding: .28em .7em; }
.au button { cursor: pointer; }
.au button:hover { background: #242842; }
.au :is(button, select, input):focus-visible { outline: 2px solid #fcd678; outline-offset: 1px; }
.au button[aria-pressed=true] { background: #f6883c; color: #16100b; font-weight: 600; }
.au button.play { background: #f6883c; color: #16100b; font-weight: 640; min-width: 5.6em; }
.au button.play:hover { background: #ff9d57; }
.au button.dim { color: #7d7690; }
.au input[type=search] { flex: 1; min-width: 0; padding: .38em .8em; }
.au input[type=search]::placeholder { color: #8b849b; }
.au .chips { display: flex; flex-wrap: wrap; gap: .35em; }
.au .browser { flex: 1; min-height: 0; display: grid; grid-template-columns: 7.4em minmax(0, 1fr); gap: 1em; }
.au .groups, .au .tiles { overflow-y: auto; scrollbar-width: thin; scrollbar-color: #2c304d transparent; min-height: 0; }
.au .groups button { display: flex; justify-content: space-between; width: 100%; background: none; padding: .16em .55em; text-align: left; font-weight: 400; }
.au .groups button:hover { background: #171a2c; }
.au .groups button[aria-pressed=true] { background: #2a2340; color: #fcd678; }
.au .groups small { color: #8b849b; font-size: .86em; }
.au .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(8.1em, 1fr)); grid-auto-rows: 7.1em; gap: .7em .75em; align-content: start; }
.au .tile { position: relative; display: flex; flex-direction: column; gap: .25em; padding: 0; background: none; text-align: left; border-radius: .4em; overflow: hidden; }
.au .tile:hover { background: none; }
.au .tile:hover canvas { filter: brightness(1.25); }
.au .tile canvas { width: 100%; flex: 1; min-height: 0; border-radius: .4em; background: #0e1020; }
.au .tile b { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.au .tile i { position: absolute; top: .2em; right: .2em; padding: 0 .35em; border-radius: .3em; background: rgba(14,16,32,.82); font-style: normal; font-size: .86em; color: #b5adc2; }
.au .tile[aria-pressed=true] { background: none; color: #fcd678; font-weight: 400; }
.au .tile.on::after { content: ''; position: absolute; top: 0; bottom: 1.6em; width: 2px; background: #fff; animation: au-sweep var(--long) linear forwards; }
.au .tile.on.loop::after { animation-iteration-count: infinite; }
@keyframes au-sweep { from { left: 0 } to { left: 100% } }
.au .detail { flex: none; display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 1.1em; height: 8.6em; }
.au .detail canvas { width: 100%; height: 8.6em; border-radius: .4em; background: #0e1020; }
.au .detail b { font-size: 1.12em; font-weight: 620; }
.au .detail .about { margin: .1em 0 .2em; min-height: 2.8em; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.au dl { display: grid; grid-template-columns: repeat(2, auto 1fr); gap: .08em .6em; margin: 0; white-space: nowrap; }
.au dt { color: #a59db3; }
.au dd { margin: 0; }
.au .scores { display: grid; grid-template-columns: repeat(3, 1fr); gap: .4em; }
.au .scores .chips { display: contents; }
.au .roll { flex: 1; min-height: 6em; position: relative; }
.au .roll canvas { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: .4em; background: #0e1020; }
.au .key { display: flex; flex-wrap: wrap; gap: .1em 1em; font-size: .92em; }
.au .key i { display: inline-block; width: .7em; height: .7em; border-radius: .2em; margin-right: .4em; }
.au .slider { display: grid; grid-template-columns: 6.4em minmax(0, 1fr) 3.7em; align-items: center; gap: .7em; white-space: nowrap; }
.au .slider output { text-align: right; color: #c9c1d4; }
.au .slider input { -webkit-appearance: none; appearance: none; width: 100%; height: 1.25em; margin: 0; background: none; cursor: pointer; }
.au .slider input::-webkit-slider-runnable-track { height: .3em; border-radius: 1em; background: linear-gradient(90deg, #f6883c var(--at), #242842 var(--at)); }
.au .slider input::-webkit-slider-thumb { -webkit-appearance: none; width: 1em; height: 1em; margin-top: -.35em; border-radius: 50%; background: #fff3dd; }
.au .slider input::-moz-range-track { height: .3em; border-radius: 1em; background: linear-gradient(90deg, #f6883c var(--at), #242842 var(--at)); }
.au .slider input::-moz-range-thumb { width: 1em; height: 1em; border: 0; border-radius: 50%; background: #fff3dd; }
.au .heard { flex: 1; min-height: 0; overflow: hidden; display: grid; grid-template-columns: 7.6em minmax(0, 1fr); align-content: start; gap: .1em .8em; }
.au .heard div { height: .5em; align-self: center; border-radius: 1em; background: #cc4252; width: var(--w); transition: width .3s; }
.au .heard .calls { grid-column: 1 / -1; margin-top: .5em; }
.au .line { flex: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #8b849b; }
.au .line b { color: #efe8dc; font-weight: 400; }
@media (prefers-reduced-motion: reduce) { .au .heard div { transition: none } }
`
