import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { useAction, useUi } from '../context.tsx'
import { sheet } from '../sheet.ts'
import { Glyph, Icon } from './atoms.tsx'

sheet(
  'page',
  `
  .page { position: absolute; inset: 0; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: 18u;
    padding: max(40u, env(safe-area-inset-top)) max(88u, env(safe-area-inset-right)) max(26u, env(safe-area-inset-bottom)) max(88u, env(safe-area-inset-left)); }
  .page-ground { position: absolute; inset: 0; z-index: -1; background: var(--surface); }
  .page-head { display: flex; align-items: center; gap: 18u 44u; min-width: 0; min-height: 78u; }
  .page-title { flex: none; max-width: 100%; }
  .page-aside { margin-inline-start: auto; display: flex; align-items: center; gap: 26u; }
  .page-body { position: relative; min-width: 0; min-height: 0; }
  .page-foot { display: flex; align-items: center; gap: 30u; min-height: 46u; }

  .spread { position: absolute; inset: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .spread[data-ratio="index"] { grid-template-columns: minmax(0, 0.58fr) minmax(0, 1fr); }
  .spread[data-ratio="stage"] { grid-template-columns: minmax(0, 1.62fr) minmax(0, 1fr); }
  .leaf { position: relative; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 18u; padding: 40u 48u; }
  .leaf > .scroll { flex: 1; margin-inline: -20u; padding-inline: 20u; }

  .legend { display: flex; flex-wrap: wrap; align-items: center; gap: 8u 30u; margin-inline-start: auto; }
  .legend-item { display: inline-flex; align-items: center; gap: 10u; white-space: nowrap; }

  &[data-size="compact"] .page { gap: 10u; padding: max(16u, env(safe-area-inset-top)) max(20u, env(safe-area-inset-right)) max(12u, env(safe-area-inset-bottom)) max(20u, env(safe-area-inset-left)); }
  &[data-size="compact"] .page-head { gap: 8u 20u; min-height: 60u; flex-wrap: wrap; }
  &[data-size="compact"] .leaf { padding: 20u 22u; gap: 12u; }
  &[data-size="compact"] .legend { gap: 6u 18u; }
  &[data-size="compact"][data-orient="portrait"] .spread { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) minmax(0, auto); }
  &[data-size="compact"][data-orient="portrait"] .spread > .leaf-b { max-height: 46vh; }
  &[data-size="compact"][data-orient="portrait"] .spread[data-lead="b"] > .leaf-b { max-height: none; }
  &[data-size="compact"][data-orient="portrait"] .spread[data-lead="b"] { grid-template-rows: minmax(0, auto) minmax(0, 1fr); }
`,
)

/** The controls that work here. Each entry also works as a button, for mouse and touch. */
export interface LegendItem {
  action: string
  label: string
  onPress?: () => void
}
export function Legend({ items }: { items: LegendItem[] }) {
  const ui = useUi()
  const touch = ui.device.value === 'touch'
  const back = ui.screens.top.value?.def.closable !== false
  const all: LegendItem[] = [
    ...items,
    ...(back ? [{ action: 'ui.back', label: ui.t('common.back'), onPress: () => void ui.screens.back() }] : []),
  ]
  const shown = touch ? all.filter((i) => i.onPress) : all
  return (
    <div class="legend label">
      {shown.map((i) => (
        <LegendEntry key={i.action} item={i} touch={touch} />
      ))}
    </div>
  )
}
function LegendEntry({ item: i, touch }: { item: LegendItem; touch: boolean }) {
  // Back is handled for every screen by the service.
  const ref = useAction(i.action, () => i.onPress?.(), !!i.onPress && i.action !== 'ui.back')
  if (!i.onPress)
    return (
      <span class="legend-item">
        <Glyph action={i.action} />
        {i.label}
      </span>
    )
  return (
    <button type="button" tabIndex={-1} class="legend-item" onClick={i.onPress} ref={ref as any}>
      {touch ? i.action === 'ui.back' && <Icon name="left" /> : <Glyph action={i.action} />}
      {i.label}
    </button>
  )
}

export interface PageProps {
  title: string
  children: ComponentChildren
  tabs?: ComponentChildren
  aside?: ComponentChildren
  legend?: LegendItem[]
  /** Buttons at the start of the footer. */
  foot?: ComponentChildren
  class?: string
}

/** A full-screen menu page: title, optional tabs, body, and the controls that work here. */
export function Page({ title, children, tabs, aside, legend = [], foot, class: cls = '' }: PageProps) {
  return (
    <div class={`page ${cls}`}>
      <div class="page-ground" />
      <header class="page-head">
        <h1 class="h1 page-title" data-text={title}>
          {title}
        </h1>
        {tabs && <PageTabs>{tabs}</PageTabs>}
        {aside && <div class="page-aside">{aside}</div>}
      </header>
      <main class="page-body">{children}</main>
      <footer class="page-foot">
        {foot}
        <Legend items={legend} />
      </footer>
    </div>
  )
}

/** Tabs in the page head. When the words don't fit on one line, `data-short` tells the theme to show icons instead. */
function PageTabs({ children }: { children: ComponentChildren }) {
  const ui = useUi()
  const ref = useRef<HTMLDivElement>(null)
  const small = ui.size.value.size === 'compact' || ui.crowding.value > 1.12
  const { unit } = ui.size.value
  const { language } = ui.locale
  const theme = ui.theme.value
  // Each of these changes how wide the words are
  useLayoutEffect(() => {
    let live = true
    const fit = () => {
      const el = ref.current
      const tabs = el?.querySelectorAll<HTMLElement>('.tab')
      if (!live || !el || !tabs?.length) return
      el.toggleAttribute('data-short', small)
      if (!small && tabs[tabs.length - 1].offsetTop > tabs[0].offsetTop + tabs[0].offsetHeight / 2) el.toggleAttribute('data-short', true)
    }
    fit()
    document.fonts?.ready.then(fit)
    return () => {
      live = false
    }
  }, [small, unit, language, theme])
  return (
    <div class="page-tabs" ref={ref}>
      {children}
    </div>
  )
}

/** Two facing pages. On a phone they stack, with `lead` naming the one that gets the room. */
export function Spread({
  ratio = 'even',
  lead = 'a',
  children,
}: {
  ratio?: 'even' | 'index' | 'stage'
  lead?: 'a' | 'b'
  children: ComponentChildren
}) {
  return (
    <div class="spread" data-ratio={ratio} data-lead={lead}>
      {children}
    </div>
  )
}
export function Leaf({
  side,
  children,
  class: cls = '',
  label,
}: {
  side: 'a' | 'b'
  children: ComponentChildren
  class?: string
  label?: string
}) {
  return (
    <section class={`leaf leaf-${side} ${cls}`} aria-label={label}>
      {children}
    </section>
  )
}

sheet(
  'section',
  `
  .section-head { display: flex; align-items: center; gap: 16u; margin-block: 34u 8u; color: var(--ink-soft); }
  :first-child > .section-head:first-child { margin-block-start: 0; }
  .section-head::after { content: ''; flex: 1; height: 1u; background: var(--line); }
  .section-end { order: 1; font: var(--slant-label) var(--weight-label) var(--size-label)/1.2 var(--font-label); letter-spacing: var(--track-label); text-transform: var(--case-label); }
  .empty { display: grid; place-items: center; align-content: center; gap: 14u; min-height: 180u; height: 100%; text-align: center; color: var(--ink-soft); }
  .empty .icon { width: 64u; height: 64u; stroke-width: 1; opacity: 0.7; }
`,
)
export const SectionHead = ({ children, end }: { children: ComponentChildren; end?: ComponentChildren }) => (
  <h3 class="section-head label">
    <span>{children}</span>
    {end && <span class="section-end">{end}</span>}
  </h3>
)
export const Empty = ({ icon, children }: { icon: string; children: ComponentChildren }) => (
  <div class="empty">
    <Icon name={icon} />
    <p>{children}</p>
  </div>
)

sheet(
  'side-menu',
  `
  .side-menu { display: flex; flex-direction: column; align-items: flex-start; gap: 4u; }
  .side-item { position: relative; isolation: isolate; display: flex; align-items: baseline; gap: 18u; padding: 8u 26u; font: var(--slant-heading) var(--weight-heading) var(--size-h2)/1.16 var(--font-heading); letter-spacing: var(--track-heading); text-transform: var(--case-heading); transition: color var(--quick), padding var(--quick) var(--ease); }
  .side-item::before { content: ''; position: absolute; inset: 0; z-index: -1; opacity: 0; background: var(--accent); transition: opacity var(--quick), transform var(--quick) var(--ease); }
  .side-item:focus { color: var(--on-accent); }
  .side-item:focus::before { opacity: 1; }
  .side-item small { font: var(--weight-text) var(--size-small)/1.3 var(--font-text); letter-spacing: 0; text-transform: none; opacity: 0.85; }
  .side-item:disabled { opacity: 0.45; }
  &[data-size="compact"][data-orient="portrait"] .side-item { flex-wrap: wrap; gap: 0 18u; }
`,
)
export interface SideItem {
  id: string
  label: string
  detail?: string
  disabled?: boolean
  onPress: () => void
}
/** Big text entries down one edge of the screen, for the title and pause menus. */
export function SideMenu({ items, label }: { items: SideItem[]; label: string }) {
  const ui = useUi()
  return (
    <nav class="side-menu" aria-label={label} data-nav-group="wrap">
      {items.map((i) => (
        <button
          type="button"
          class="side-item"
          key={i.id}
          data-nav-id={i.id}
          disabled={i.disabled}
          onClick={() => {
            ui.sound('select')
            i.onPress()
          }}
        >
          <span>{i.label}</span>
          {i.detail && <small>{i.detail}</small>}
        </button>
      ))}
    </nav>
  )
}

/** Keep a scrolling area at its end when its content grows, for logs. */
export function useStickToEnd<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T>(null)
  // `dep` is what says the content grew
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [dep])
  return ref
}
