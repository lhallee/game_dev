import { effect } from '@preact/signals'
import { type ComponentType, render } from 'preact'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import './components/base.ts'
import { TooltipLayer } from './components/overlays.tsx'
import { UiProvider, useUi } from './context.tsx'
import { HudLayer, Subtitles } from './hud/index.tsx'
import { detectKeyboardLayout } from './input/glyphs.ts'
import { Navigator } from './input/nav.ts'
import { TouchLayer } from './input/touch.tsx'
import type { OpenScreen } from './screen-stack.ts'
import { attachScreens } from './screens/index.tsx'
import type { UiService } from './service.ts'
import { layoutUnit, mountSheet, sheet, sizeClass, typeUnit } from './sheet.ts'
import { applyTheme } from './theme/theme.ts'

/** What to call a screen out loud. */
function screenName(ui: UiService, def: OpenScreen['def']): string {
  const key = def.title ?? `screen.${def.id}`
  return ui.locale.has(key) ? ui.t(key) : def.id.replaceAll('-', ' ')
}

function ScreenFrame({ s }: { s: OpenScreen }) {
  const ui = useUi()
  const View = s.def.view
  const card = s.def.layer === 'card'
  return (
    <section
      class={`screen screen-${s.def.id}`}
      data-scope={card ? undefined : s.def.id}
      data-layer={s.def.layer === 'overlay' ? 2 : 1}
      data-leaving={s.leaving ? '' : undefined}
      data-card={card ? '' : undefined}
      data-group={s.def.group}
      data-switched={s.switched ? '' : undefined}
      {...(card ? {} : { role: 'dialog', 'aria-modal': 'true' })}
      aria-label={screenName(ui, s.def)}
      inert={s.leaving}
    >
      {View && <View {...s.props} />}
    </section>
  )
}

function ScreensLayer() {
  const ui = useUi()
  const list = ui.screens.list.value
  const top = ui.screens.top.value
  const restore = useRef(new Map<string, HTMLElement>())
  const topKey = top ? `${top.key}` : ''
  const before = useRef('')

  // Remember what was focused in a screen while another one covers it.
  useEffect(() => {
    const root = ui.nav?.root
    const remember = (e: Event) => {
      const scope = (e.target as HTMLElement).closest<HTMLElement>('[data-scope]')?.dataset.scope
      if (scope) restore.current.set(scope, e.target as HTMLElement)
    }
    root?.addEventListener('focusin', remember)
    return () => root?.removeEventListener('focusin', remember)
  }, [ui])

  useLayoutEffect(() => {
    if (before.current === topKey) return
    before.current = topKey
    if (!top) {
      const a = document.activeElement as HTMLElement | null
      if (a && ui.nav?.root.contains(a)) a.blur()
      return
    }
    const old = restore.current.get(top.def.id)
    if (old?.isConnected && ui.nav?.scope()?.contains(old)) ui.nav.focus(old)
    else ui.nav?.focusFirst()
    ui.announcement.value = top.def.title ? ui.t(top.def.title) : ''
  }, [topKey])

  return (
    <>
      {list.map((s) => (
        <ScreenFrame key={s.def.group ?? s.key} s={s} />
      ))}
    </>
  )
}

function Root({ dev: Dev }: { dev: ComponentType | null }) {
  const ui = useUi()
  return (
    <>
      <HudLayer />
      <TouchLayer />
      <ScreensLayer />
      <Subtitles />
      <TooltipLayer />
      {Dev && <Dev />}
      <div class="sr" aria-live="polite">
        {ui.announcement}
      </div>
    </>
  )
}

/** Draw the interface into an element and connect it to the page. Returns a function that removes it. */
export async function mount(ui: UiService, host: HTMLElement): Promise<() => void> {
  attachScreens(ui)
  const doc = host.ownerDocument
  const win = doc.defaultView as Window & typeof globalThis
  const el = doc.createElement('div')
  el.className = 'gf'
  // The game underneath keeps the mouse wherever nothing is drawn.
  el.style.pointerEvents = 'none'
  host.append(el)
  const nav = new Navigator(el)
  nav.onMove = () => ui.sound('focus')
  ui.nav = nav

  const { input } = ui.game
  const stop: (() => void)[] = []
  const on = (target: EventTarget, type: string, fn: (e: any) => void, o?: AddEventListenerOptions) => {
    target.addEventListener(type, fn, o)
    stop.push(() => target.removeEventListener(type, fn, o))
  }

  // --- look ---
  const loaded = new Set<string>()
  const fonts: Promise<unknown>[] = []
  stop.push(
    effect(() => {
      const theme = ui.theme.value
      if (!loaded.has(theme.id)) {
        loaded.add(theme.id)
        sheet(`theme:${theme.id}`, `&[data-theme="${theme.id}"] {\n${theme.css}\n}`)
        // Fonts are worth waiting for, but never worth failing for.
        fonts.push(theme.loadFonts().catch((e) => console.warn(`Couldn't load the fonts for the ${theme.id} theme:`, e)))
      }
      applyTheme(el, theme, { highContrast: ui.settings.on('accessibility.highContrast'), vision: ui.vision })
    }),
  )
  stop.push(mountSheet(doc))
  const measure = () => {
    const w = el.clientWidth || win.innerWidth
    const h = el.clientHeight || win.innerHeight
    const unit = layoutUnit(w, h)
    const old = ui.size.peek()
    const now = { ...sizeClass(w, h, unit), unit }
    if (old.unit !== now.unit || old.size !== now.size || old.portrait !== now.portrait) ui.size.value = now
    const page = ui.page.peek()
    if (page.width !== w || page.height !== h) ui.page.value = { width: w, height: h }
  }
  measure()
  if (win.ResizeObserver) {
    const ro = new win.ResizeObserver(measure)
    ro.observe(el)
    stop.push(() => ro.disconnect())
  }
  stop.push(
    effect(() => {
      const { unit, size, portrait } = ui.size.value
      el.style.setProperty('--u', `${unit.toFixed(4)}px`)
      el.style.setProperty('--t', `${(typeUnit(unit) * ui.settings.num('accessibility.textSize')).toFixed(4)}px`)
      el.dataset.size = size
      el.toggleAttribute('data-tight', ui.crowding.value > 1.12)
      el.dataset.orient = portrait ? 'portrait' : 'landscape'
    }),
    effect(() => {
      el.dataset.motion = ui.instant ? 'instant' : ui.settings.on('accessibility.reduceMotion') ? 'reduced' : 'full'
    }),
    effect(() => {
      el.dataset.device = ui.device.value
    }),
    effect(() => {
      el.lang = ui.locale.language === 'pseudo' ? 'en' : ui.locale.language
      el.dir = ui.locale.rtl ? 'rtl' : 'ltr'
    }),
  )

  // --- pointer ---
  // The mouse moves the same focus that keys do, so there is only ever one highlight.
  let last = { x: -1, y: -1 }
  on(el, 'pointermove', (e: PointerEvent) => {
    if (e.pointerType === 'touch') return
    // Content scrolling under a still mouse isn't the player pointing at something.
    if (e.clientX === last.x && e.clientY === last.y) return
    last = { x: e.clientX, y: e.clientY }
    if (input.device !== 'keyboard') input.device = 'keyboard'
    const target = (e.target as Element).closest?.<HTMLElement>('button, [data-nav], a[href]')
    if (
      !target ||
      target.tabIndex < 0 ||
      target === doc.activeElement ||
      (doc.activeElement as HTMLElement)?.matches?.('input[type="text"], textarea')
    )
      return
    if (nav.scope()?.contains(target)) nav.focus(target, false)
  })
  on(el, 'pointerdown', (e: PointerEvent) => {
    input.device = e.pointerType === 'touch' ? 'touch' : 'keyboard'
  })
  on(el, 'contextmenu', (e) => e.preventDefault())
  on(
    win,
    'touchstart',
    () => {
      input.device = 'touch'
    },
    { passive: true },
  )

  // Leaving pointer lock with Escape never reaches the game as a key press, so it opens the pause menu here.
  let locked = false
  on(doc, 'pointerlockchange', () => {
    const now = !!doc.pointerLockElement
    const pause = ui.hotkeys.pause
    if (locked && !now && pause && ui.screens.definition(pause) && input.context === 'gameplay' && !ui.screens.top.peek() && doc.hasFocus())
      ui.screens.open(pause)
    locked = now
  })
  // Browsers refuse to lock right after Escape, so the next click on the game asks again.
  on(doc, 'pointerdown', (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || el.contains(e.target as Node) || doc.pointerLockElement) return
    if (input.context === 'gameplay' && !ui.screens.top.peek()) ui.pointer.lockPointer()
  })
  let inMenu = false
  stop.push(
    effect(() => {
      const top = ui.screens.top.value
      const now = !!top && (top.def.input ?? 'ui') === 'ui'
      if (now !== inMenu) ui.pointer[now ? 'unlockPointer' : 'lockPointer']()
      inMenu = now
    }),
  )

  // --- keyboard ---
  on(win, 'keydown', (e: KeyboardEvent) => {
    if (!ui.screens.top.peek()) return
    const typing = (e.target as Element)?.matches?.('input, textarea')
    if (e.code === 'Tab') {
      // Keep Tab inside the open screen.
      e.preventDefault()
      const all = nav.candidates()
      const i = all.indexOf(nav.current as HTMLElement)
      nav.focus(all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length])
    } else if (!typing && (e.code.startsWith('Arrow') || (e.code === 'Space' && !nav.current))) e.preventDefault()
  })
  detectKeyboardLayout().then(() => {
    ui.settings.bindingsVersion.value++
  })

  // Loaded separately, so a shipped game doesn't carry them.
  const dev = ui.devTools ? (await import('./dev/index.tsx')).DevLayer : null
  render(
    <UiProvider ui={ui}>
      <Root dev={dev} />
    </UiProvider>,
    el,
  )
  await Promise.all(fonts)
  return () => {
    for (const fn of stop) fn()
    render(null, el)
    el.remove()
    ui.nav = null
  }
}
