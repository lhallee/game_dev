/** Title, caption, and controls, so that all pages about animation look and work alike. */

export interface Control {
  /** Show another state without calling back. */
  set(value: boolean | number | string): void
  hide(hidden: boolean): void
}

export interface Panel {
  /** Say what to look at. Takes the place of what it said before. */
  caption(text: string): void
  /** A switch. Lit while it's on. */
  toggle(label: string, on: boolean, change: (on: boolean) => void): Control
  /** Pick one of several. */
  choice(options: Record<string, string>, picked: string, change: (id: string) => void): Control
  slider(label: string, o: { min: number; max: number; step?: number; value: number; unit?: string }, change: (v: number) => void): Control
  button(label: string, press: () => void): Control
  /** Take a file from the visitor: dropped anywhere on the page, or chosen by hand. `ending` is like '.bvh'. */
  file(label: string, ending: string, read: (text: string, name: string) => void): Control
  /** Start another row of controls. */
  row(): void
  /** A line of its own under the caption, for numbers that change. */
  readout: HTMLElement
}

/** The page is laid out this wide and scaled to the window. */
const WIDTH = 1280
const SHADOW = 'text-shadow:0 1px 8px rgba(4,8,18,.8),0 0 2px rgba(4,8,18,.7)'
/** Dark behind the words, so that they can be read over bright clouds, and gone where the scene begins. */
const SHADE =
  'position:absolute;left:0;top:0;width:860px;height:330px;background:radial-gradient(100% 100% at 0 0,rgba(5,9,20,.74),rgba(5,9,20,.6) 38%,rgba(5,9,20,.26) 70%,transparent)'
const BUTTON = 'font:600 13.5px/1 system-ui,sans-serif;color:#fff;border:0;border-radius:5px;padding:9px 13px;cursor:pointer'
const LIT = '#d9482f'
const DIM = 'rgba(10,14,26,.66)'

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = '', into?: HTMLElement): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  e.style.cssText = css
  e.textContent = text
  into?.append(e)
  return e
}

export function panel(title: string, caption: string): Panel {
  const ui = document.getElementById('ui') as HTMLElement
  const root = make('div', `position:absolute;left:0;top:0;width:${WIDTH}px;transform-origin:0 0;pointer-events:none;color:#fff`, '', ui)
  make('div', SHADE, '', root)
  const head = make('div', `position:absolute;left:40px;top:30px;width:560px;${SHADOW}`, '', root)
  make('div', 'font:650 30px/1.15 system-ui,sans-serif;letter-spacing:-.01em', title, head)
  const says = make('div', 'font:450 15.5px/1.45 system-ui,sans-serif;margin-top:8px', caption, head)
  const readout = make(
    'div',
    'font:500 13.5px/1.5 system-ui,sans-serif;margin-top:8px;opacity:.9;font-variant-numeric:tabular-nums',
    '',
    head,
  )
  const foot = make('div', 'position:absolute;left:40px;display:flex;flex-direction:column;gap:9px;align-items:flex-start', '', root)
  const rowCss = 'display:flex;gap:7px;align-items:center;pointer-events:auto'
  let line = make('div', rowCss, '', foot)
  const fit = () => {
    const k = innerWidth / WIDTH
    root.style.transform = `scale(${k})`
    root.style.height = `${innerHeight / k}px`
    foot.style.bottom = '30px'
  }
  addEventListener('resize', fit)
  fit()

  const press = (label: string, lit: boolean, into: HTMLElement) => {
    const b = make('button', `${BUTTON};background:${lit ? LIT : DIM}`, label, into)
    // Keys go to the page, not to the button pressed last.
    b.addEventListener('pointerup', () => b.blur())
    return b
  }
  const light = (b: HTMLElement, on: boolean) => {
    b.style.background = on ? LIT : DIM
  }
  return {
    readout,
    caption(text) {
      says.textContent = text
    },
    row() {
      line = make('div', rowCss, '', foot)
    },
    toggle(label, on, change) {
      const b = press(label, on, line)
      let now = on
      const show = (v: boolean) => {
        now = v
        light(b, v)
        b.setAttribute('aria-pressed', String(v))
      }
      show(on)
      b.addEventListener('click', () => {
        show(!now)
        change(now)
      })
      return { set: (v) => show(Boolean(v)), hide: (h) => void (b.style.display = h ? 'none' : '') }
    },
    choice(options, picked, change) {
      const group = make('div', 'display:flex;gap:1px;border-radius:5px;overflow:hidden', '', line)
      const all = Object.entries(options).map(([id, label]) => {
        const b = press(label, id === picked, group)
        b.style.borderRadius = '0'
        b.addEventListener('click', () => {
          show(id)
          change(id)
        })
        return [id, b] as const
      })
      const show = (id: string) => {
        for (const [other, b] of all) light(b, other === id)
      }
      return { set: (v) => show(String(v)), hide: (h) => void (group.style.display = h ? 'none' : 'flex') }
    },
    slider(label, { min, max, step = 0.01, value, unit = '' }, change) {
      const box = make('label', `${BUTTON};display:flex;gap:10px;align-items:center;background:${DIM};padding:7px 13px`, '', line)
      make('span', '', label, box)
      const input = make('input', 'width:150px;accent-color:#d9482f;margin:0', '', box)
      input.type = 'range'
      Object.assign(input, { min: String(min), max: String(max), step: String(step), value: String(value) })
      const number = make('span', 'min-width:42px;font-variant-numeric:tabular-nums', '', box)
      const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2
      const show = (v: number) => {
        number.textContent = `${v.toFixed(digits)}${unit}`
      }
      show(value)
      input.addEventListener('input', () => {
        show(Number(input.value))
        change(Number(input.value))
      })
      return {
        set(v) {
          input.value = String(v)
          show(Number(v))
        },
        hide: (h) => void (box.style.display = h ? 'none' : 'flex'),
      }
    },
    button(label, act) {
      const b = press(label, false, line)
      b.addEventListener('click', act)
      return { set: (v) => void (b.textContent = String(v)), hide: (h) => void (b.style.display = h ? 'none' : '') }
    },
    file(label, ending, read) {
      const zone = press(label, false, line)
      zone.style.outline = '1.5px dashed rgba(255,255,255,.6)'
      zone.style.outlineOffset = '-4px'
      zone.style.padding = '12px 18px'
      const input = make('input', 'display:none', '', line)
      input.type = 'file'
      input.accept = ending
      const take = async (file: File | undefined) => {
        if (file) read(await file.text(), file.name)
      }
      zone.addEventListener('click', () => input.click())
      input.addEventListener('change', () => {
        void take(input.files?.[0])
        // So that choosing the same file again counts as a change.
        input.value = ''
      })
      addEventListener('dragover', (e) => {
        e.preventDefault()
        light(zone, true)
      })
      addEventListener('dragleave', () => light(zone, false))
      addEventListener('drop', (e) => {
        e.preventDefault()
        light(zone, false)
        void take((e as DragEvent).dataTransfer?.files[0])
      })
      return { set: (v) => void (zone.textContent = String(v)), hide: (h) => void (zone.style.display = h ? 'none' : '') }
    },
  }
}
