import type { ReadonlySignal } from '@preact/signals'
import type { ComponentChildren, CSSProperties, HTMLAttributes } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { useUi } from '../context.tsx'
import { iconData } from '../icons/icons.ts'
import type { GlyphShape } from '../input/glyphs.ts'
import { sheet } from '../sheet.ts'

export function Icon({
  name,
  label,
  class: cls = '',
  style,
}: {
  name: string
  label?: string
  class?: string
  style?: CSSProperties | string
}) {
  const d = iconData(name)
  const paths = (
    <>
      {d.f && <path class="icon-f" d={d.f} />}
      {d.s && <path d={d.s} />}
      {d.k && <path class="icon-k" d={d.k} />}
    </>
  )
  return label ? (
    <svg class={`icon ${cls}`} viewBox="0 0 24 24" role="img" aria-label={label} style={style}>
      {paths}
    </svg>
  ) : (
    <svg class={`icon ${cls}`} viewBox="0 0 24 24" aria-hidden="true" style={style}>
      {paths}
    </svg>
  )
}

/** Controls that belong together, under a name that screen readers say. */
export function Group({ label, children, ...rest }: HTMLAttributes<HTMLDivElement> & { label?: string }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset can't be a grid that scrolls
    <div role="group" aria-label={label} {...rest}>
      {children}
    </div>
  )
}

sheet(
  'glyph',
  `
  .glyph { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 1.7em; height: 1.7em; font: 700 0.86em/1 var(--font-label); letter-spacing: 0; text-transform: none; text-shadow: none; vertical-align: middle; font-variant-numeric: lining-nums; }
  .glyph svg { width: 1.9em; height: 1.9em; display: block; overflow: visible; }
  .glyph-key { padding: 0 0.5em; color: #1c1a17; background: linear-gradient(#fffdf6, #e4dfd2); border-radius: 0.32em; box-shadow: 0 0.14em 0 #9b9484, 0 0.14em 0 1u #26231e; border: 1u solid #26231e; }
  .glyph-wide { font-size: 0.74em; height: 1.98em; padding: 0 0.7em; }
  .glyph-touch { display: none; }
  .glyph-none { opacity: 0.6; }
`,
)

const PAD = '#26282d'
/** A picture of a key, mouse button, or pad button. */
export function GlyphArt({ shape, label }: { shape: GlyphShape; label?: string }) {
  switch (shape.kind) {
    case 'key':
      return <kbd class={`glyph glyph-key ${shape.wide ? 'glyph-wide' : ''}`}>{shape.label}</kbd>
    case 'none':
      return <span class="glyph glyph-none">{label ?? '-'}</span>
    case 'touch':
      return <span class="glyph glyph-touch" />
    case 'mouse': {
      const b = shape.button
      return (
        <span class="glyph">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M12 2a6.5 6.5 0 0 1 6.5 6.5v7a6.5 6.5 0 0 1-13 0v-7A6.5 6.5 0 0 1 12 2Z"
              fill="#fffdf6"
              stroke={PAD}
              stroke-width="1.3"
            />
            {b === 'left' && <path d="M11.4 2.7v7.3H6.2V8.5a5.8 5.8 0 0 1 5.2-5.8Z" fill="#d2452e" />}
            {b === 'right' && <path d="M12.6 2.7v7.3h5.2V8.5a5.8 5.8 0 0 0-5.2-5.8Z" fill="#d2452e" />}
            {b === 'side' && <path d="M5 10.5h2.4v4.5H5Z" fill="#d2452e" />}
            <path d="M12 2.7v7.6M5.5 10.3h13" stroke={PAD} stroke-width="1" fill="none" />
            <rect
              x="10.7"
              y="4.7"
              width="2.6"
              height="4.4"
              rx="1.3"
              fill={b === 'wheel' || b === 'middle' ? '#d2452e' : '#fffdf6'}
              stroke={PAD}
              stroke-width="0.9"
            />
          </svg>
        </span>
      )
    }
    case 'face':
      return (
        <span class="glyph">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="10.2" fill={PAD} stroke="#fff" stroke-opacity="0.35" stroke-width="0.9" />
            {shape.symbol === 'cross' && <path d="M7.7 7.7l8.6 8.6M16.3 7.7l-8.6 8.6" stroke={shape.color} stroke-width="2" fill="none" />}
            {shape.symbol === 'circle' && <circle cx="12" cy="12" r="4.9" stroke={shape.color} stroke-width="2" fill="none" />}
            {shape.symbol === 'square' && <rect x="7.5" y="7.5" width="9" height="9" stroke={shape.color} stroke-width="2" fill="none" />}
            {shape.symbol === 'triangle' && (
              <path d="M12 6.3l5.2 9H6.8Z" stroke={shape.color} stroke-width="2" fill="none" stroke-linejoin="round" />
            )}
            {!shape.symbol && (
              <text
                x="12"
                y="16.5"
                text-anchor="middle"
                font-size="12.5"
                font-weight="800"
                font-family="system-ui, sans-serif"
                fill={shape.color}
              >
                {shape.label}
              </text>
            )}
          </svg>
        </span>
      )
    case 'bumper':
    case 'trigger': {
      const left = shape.side === 'left'
      const d = shape.kind === 'bumper' ? 'M4 17V11.5Q4 7 10 7H20Q22 7 22 9V17Z' : 'M5 19V11Q5 4 12.5 4H18Q21 4 21 7.5V19Z'
      return (
        <span class="glyph">
          <svg viewBox="0 0 26 24" aria-hidden="true">
            <path
              d={d}
              fill={PAD}
              stroke="#fff"
              stroke-opacity="0.35"
              stroke-width="0.9"
              transform={left ? undefined : 'translate(26 0) scale(-1 1)'}
            />
            <text
              x="13"
              y={shape.kind === 'bumper' ? 15.6 : 15.4}
              text-anchor="middle"
              font-size="8.8"
              font-weight="800"
              font-family="system-ui, sans-serif"
              fill="#fff"
            >
              {shape.label}
            </text>
          </svg>
        </span>
      )
    }
    case 'stick':
      return (
        <span class="glyph">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="10.2" fill={PAD} stroke="#fff" stroke-opacity="0.35" stroke-width="0.9" />
            <circle cx="12" cy="12" r="6.8" fill="none" stroke="#fff" stroke-opacity="0.5" stroke-width="1" />
            <text x="12" y="15.2" text-anchor="middle" font-size="8.5" font-weight="800" font-family="system-ui, sans-serif" fill="#fff">
              {shape.label}
            </text>
          </svg>
        </span>
      )
    case 'dpad': {
      const turn = { up: 0, right: 90, down: 180, left: 270 }[shape.dir]
      return (
        <span class="glyph">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M8.7 2.5h6.6v6.2h6.2v6.6h-6.2v6.2H8.7v-6.2H2.5V8.7h6.2Z"
              fill={PAD}
              stroke="#fff"
              stroke-opacity="0.35"
              stroke-width="0.9"
              stroke-linejoin="round"
            />
            <path d="M12 3.9l2.3 3.8H9.7Z" fill="#fff" transform={`rotate(${turn} 12 12)`} />
          </svg>
        </span>
      )
    }
    case 'system':
      return (
        <span class="glyph">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="10.2" fill={PAD} stroke="#fff" stroke-opacity="0.35" stroke-width="0.9" />
            {shape.icon === 'menu' ? (
              <path d="M7.5 8.5h9M7.5 12h9M7.5 15.5h9" stroke="#fff" stroke-width="1.5" />
            ) : (
              <path d="M7 8h7v6H7ZM10 14v3h7v-6h-3" stroke="#fff" stroke-width="1.4" fill="none" />
            )}
          </svg>
        </span>
      )
  }
}

/** The control for an action, on whatever device the player is using. */
export function Glyph({ action, code }: { action: string; code?: string }) {
  const ui = useUi()
  const shape = ui.glyph(action, code)
  return (
    <>
      <GlyphArt shape={shape} />
      <span class="sr">{ui.controlFor(action)}</span>
    </>
  )
}

/**
 * Text with controls and emphasis in it: `Press {action:jump} to jump`,
 * `Costs *20 mana*`. Used by tutorials, spell descriptions, and hints.
 */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/(\{action:[\w.-]+\}|\*[^*]+\*)/g)
  return (
    <>
      {parts.map((p) => {
        const action = /^\{action:([\w.-]+)\}$/.exec(p)
        if (action) return <Glyph key={p} action={action[1]} />
        if (p.length > 2 && p.startsWith('*') && p.endsWith('*')) return <strong key={p}>{p.slice(1, -1)}</strong>
        return p
      })}
    </>
  )
}

/** Call `fit` each time fonts finish loading, until the returned function is called. A theme's fonts can arrive long after its styles. */
export function whenFontsLoad(fit: () => void) {
  const { fonts } = document
  let live = true
  const again = () => {
    if (live) fit()
  }
  fonts?.ready.then(again)
  fonts?.addEventListener?.('loadingdone', again)
  return () => {
    live = false
    fonts?.removeEventListener?.('loadingdone', again)
  }
}

/**
 * The largest type on a screen. Game names and translations vary in length, so
 * it shrinks until its longest line leaves the same margin after it as before it.
 */
export function Display({
  text,
  level = 1,
  class: cls = '',
  style,
  clear,
}: {
  text: string
  level?: 1 | 2 | 0
  class?: string
  style?: string
  /** For a block that grows upward: how much of the page to keep clear above it, 0 to 1. Long names shrink to fit. */
  clear?: number
}) {
  const ui = useUi()
  const ref = useRef<HTMLHeadingElement>(null)
  const { width, height } = ui.page.value
  const crowding = ui.crowding.value
  const theme = ui.theme.value
  // Each of these changes how much room the text needs or has
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current
      const root = el?.closest('.gf')
      if (!el || !root) return
      el.style.removeProperty('zoom')
      const words = document.createRange()
      words.selectNodeContents(el)
      const box = words.getBoundingClientRect()
      const page = root.getBoundingClientRect()
      const before = ui.locale.rtl ? page.right - box.right : box.left - page.left
      const margin = Math.max(16, Math.min(before, page.width * 0.1))
      const room = Math.min(page.width - margin - Math.max(before, margin), el.parentElement?.clientWidth || page.width)
      let most = box.width > room + 1 && room > 40 ? room / box.width : 1
      const block = el.parentElement
      const above = (zoom: number) => {
        el.style.setProperty('zoom', zoom.toFixed(3))
        return block ? (block.getBoundingClientRect().top - page.top) / page.height : 1
      }
      let space = above(most)
      if (clear === undefined) return
      if (space < clear) {
        // Smaller text also breaks into lines differently, so try sizes instead of working one out.
        let least = most * 0.3
        for (let i = 0; i < 6; i++) {
          const middle = (least + most) / 2
          if (above(middle) >= clear) least = middle
          else most = middle
        }
        space = above(least)
      }
      // Lets a theme drop what it draws above the block when there's no room for it.
      block?.toggleAttribute('data-high', space < 0.28)
    }
    fit()
    return whenFontsLoad(fit)
  }, [text, width, height, crowding, theme, clear])
  const Tag = (level ? `h${level}` : 'span') as 'h1'
  return (
    <Tag class={`display ${cls}`} data-text={text} style={style} ref={ref}>
      {text}
    </Tag>
  )
}

export const Rule = () => <div class="rule" />

export function Heading({ level = 2, children, class: cls = '' }: { level?: 1 | 2 | 3; children: ComponentChildren; class?: string }) {
  const Tag = `h${level}` as 'h1'
  return <Tag class={`h${level} ${cls}`}>{children}</Tag>
}

sheet(
  'meter',
  `
  .meter { position: relative; height: 12u; background: var(--inset); overflow: hidden; --tone: var(--accent); }
  .meter i { position: absolute; inset: 0; transform-origin: left; transform: scaleX(var(--v, 0)); background: var(--tone); }
  .meter-lag { background: var(--health-lost) !important; transition: transform 0.45s 0.4s cubic-bezier(0.3, 0, 0.2, 1); }
  .meter-fill { transition: transform 0.14s ease-out; }
  &[dir="rtl"] .meter i { transform-origin: right; }
`,
)

/** A bar. `value` may be a signal, in which case changes move the bar without redrawing anything. */
export function Meter({
  value,
  max,
  label,
  tone,
  lag,
  class: cls = '',
}: {
  value: number
  max: number
  label: string
  tone?: string
  lag?: boolean
  class?: string
}) {
  const v = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  return (
    // biome-ignore lint/a11y/useSemanticElements: browsers draw their own <meter>, and it can't be restyled everywhere
    <div
      class={`meter ${cls}`}
      role="meter"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      style={`--v:${v.toFixed(4)};${tone ? `--tone:var(--${tone})` : ''}`}
    >
      {lag && <i class="meter-lag" />}
      <i class="meter-fill" />
    </div>
  )
}

/** Text that follows a signal without redrawing its parent. */
export const Live = ({ of }: { of: ReadonlySignal<string | number> }) => <>{of}</>

sheet(
  'sigil',
  `
  .sigil { display: block; overflow: visible; fill: none; stroke: currentColor; stroke-width: 0.9; }
  .sigil-fill { fill: currentColor; stroke: none; }
  .sigil path[pathLength] { stroke-dasharray: 1; }
`,
)
