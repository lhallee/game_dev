import type { ComponentChildren, TargetedPointerEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useAction, useFrame, useUi } from '../context.tsx'
import type { Dir } from '../input/nav.ts'
import { sheet } from '../sheet.ts'
import type { UiSound } from '../theme/theme.ts'
import { Glyph, Icon } from './atoms.tsx'

/** Data attributes keep `false` as text, so a missing flag has to be undefined. */
export const flag = (on: unknown) => (on ? '' : undefined)

sheet(
  'button',
  `
  .btn { position: relative; isolation: isolate; display: inline-flex; align-items: center; justify-content: center; gap: 12u; min-height: 54u; padding: 8u 28u; color: var(--ink); text-align: center; transition: color var(--quick); touch-action: manipulation; }
  .btn::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--inset); transition: background var(--quick), opacity var(--quick), transform var(--quick); }
  .btn:focus { color: var(--on-accent); }
  .btn:focus::before { background: var(--accent); }
  .btn:active::before { transform: scale(0.98); }
  .btn:disabled { opacity: 0.45; }
  .btn > small { font-size: 0.86em; opacity: 0.8; }
  .btn-hold { position: absolute; inset: 0; z-index: -1; overflow: hidden; }
  .btn-hold::after { content: ''; position: absolute; inset: 0; background: currentColor; opacity: 0.28; transform: scaleX(var(--hold, 0)); transform-origin: left; }
  &[dir="rtl"] .btn-hold::after { transform-origin: right; }
  .btn-icon { padding: 0; width: 54u; }
  .actions { display: flex; flex-wrap: wrap; gap: 14u; align-items: center; }
`,
)

export interface ButtonProps {
  children?: ComponentChildren
  onPress: () => void
  icon?: string
  /** A UI action that also presses it, such as `ui.alt`. Its glyph is shown on the button. */
  action?: string
  primary?: boolean
  danger?: boolean
  disabled?: boolean
  /** Seconds the player must hold it. For things that can't be undone. */
  hold?: number
  /** For buttons that show only an icon. */
  label?: string
  navId?: string
  navDefault?: boolean
  sound?: UiSound | null
  class?: string
}

/**
 * Hold-to-confirm. Works for a mouse, a finger, Enter, Space, and a pad button,
 * and becomes a plain press when the player has turned holds off.
 */
export function useHold(seconds: number, onDone: () => void) {
  const ui = useUi()
  const bar = useRef<HTMLElement | null>(null)
  const state = useRef({ held: 0, down: false, done: false })
  const skip = seconds <= 0 || ui.settings.on('accessibility.skipHolds')
  const start = () => {
    if (skip || state.current.down) return
    state.current.down = true
    state.current.done = false
    ui.sound('hold')
  }
  const stop = () => {
    state.current.down = false
  }
  useFrame((dt) => {
    const s = state.current
    if (!s.down && s.held === 0) return
    s.held = Math.max(0, Math.min(seconds, s.held + (s.down && !s.done ? dt : -dt * 3)))
    bar.current?.style.setProperty('--hold', (s.held / Math.max(seconds, 0.001)).toFixed(3))
    if (s.down && !s.done && s.held >= seconds) {
      s.done = true
      s.down = false
      s.held = 0
      bar.current?.style.setProperty('--hold', '0')
      onDone()
    }
  })
  return { bar, start, stop, skip }
}

export function Button({
  children,
  onPress,
  icon,
  action,
  primary,
  danger,
  disabled,
  hold = 0,
  label,
  navId,
  navDefault,
  sound = 'select',
  class: cls = '',
}: ButtonProps) {
  const ui = useUi()
  const press = () => {
    if (disabled) return
    if (sound) ui.sound(sound)
    onPress()
  }
  const h = useHold(hold, press)
  const holds = hold > 0 && !h.skip
  const ref = useAction(action ?? 'ui.none', holds ? h.start : press, !!action && !disabled)
  useFrame(() => {
    if (action && holds && ui.game.input.state(action).justReleased) h.stop()
  })
  const el = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const b = el.current
    ref.current = b
    if (!b || !holds) return
    const down = () => h.start()
    const up = (e: Event) => {
      e.preventDefault()
      h.stop()
    }
    b.addEventListener('gf-press', down)
    b.addEventListener('gf-release', up)
    return () => {
      b.removeEventListener('gf-press', down)
      b.removeEventListener('gf-release', up)
    }
  })
  const enter = (e: KeyboardEvent) => e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter'
  const typed = useRef(false)
  /** A click with no press before it comes from a screen reader, which can't hold. */
  const assist = (e: MouseEvent) => {
    if (e.detail === 0 && !typed.current) press()
    typed.current = false
  }
  return (
    <button
      type="button"
      ref={el}
      class={`btn label ${icon && !children ? 'btn-icon' : ''} ${cls}`}
      data-primary={flag(primary)}
      data-danger={flag(danger)}
      data-nav-id={navId}
      data-nav-default={flag(navDefault)}
      disabled={disabled}
      aria-label={label}
      onClick={holds ? assist : press}
      onPointerDown={holds ? h.start : undefined}
      onPointerUp={holds ? h.stop : undefined}
      onPointerLeave={holds ? h.stop : undefined}
      onBlur={holds ? h.stop : undefined}
      onKeyDown={
        holds
          ? (e) => {
              if (!enter(e)) return
              typed.current = true
              if (!e.repeat) h.start()
            }
          : undefined
      }
      onKeyUp={holds ? (e) => enter(e) && h.stop() : undefined}
    >
      {holds && <span class="btn-hold" ref={h.bar as any} />}
      {action && ui.device.value !== 'touch' && <Glyph action={action} />}
      {icon && <Icon name={icon} />}
      {children && <span>{children}</span>}
    </button>
  )
}

sheet(
  'tabs',
  `
  .tabs-wrap { min-width: 0; max-width: 100%; }
  .tabs { display: flex; flex-wrap: wrap; align-items: stretch; gap: 8u; min-width: 0; }
  .tab { position: relative; isolation: isolate; display: flex; align-items: center; gap: 10u; padding: 10u 20u; color: var(--ink-soft); white-space: nowrap; transition: color var(--quick); }
  .tab[aria-selected="true"] { color: var(--ink); }
  .tab::before { content: ''; position: absolute; inset: 0; z-index: -1; }
  .tab-badge { position: absolute; inset-block-start: 4u; inset-inline-end: 4u; min-width: 10u; height: 10u; border-radius: 50%; background: var(--accent); }
  .tabs[data-column] { flex-direction: column; }
`,
)

export interface TabItem {
  id: string
  label: string
  icon?: string
  /** Something new inside. */
  badge?: boolean
}

/** Tabs that the shoulder buttons switch. `keys` picks which pair, so two sets can sit on one page. */
export function Tabs({
  items,
  value,
  onChange,
  keys = 'main',
  column,
  iconsOnly,
  label,
  class: cls = '',
}: {
  items: TabItem[]
  value: string
  onChange: (id: string) => void
  keys?: 'main' | 'sub' | 'none'
  column?: boolean
  iconsOnly?: boolean
  label: string
  class?: string
}) {
  const ui = useUi()
  const root = useRef<HTMLDivElement>(null)
  const step = (by: number, wrap = true) => {
    const i = items.findIndex((t) => t.id === value) + by
    const next = wrap ? items[(i + items.length) % items.length] : items[i]
    if (!next || next.id === value) return false
    ui.sound('tab')
    onChange(next.id)
    return true
  }
  const [prev, next] = keys === 'sub' ? ['ui.subPrev', 'ui.subNext'] : ['ui.tabPrev', 'ui.tabNext']
  const many = items.length > 1 && keys !== 'none'
  const a = useAction(prev, () => step(-1), many)
  const b = useAction(next, () => step(1), many)
  useEffect(() => {
    const el = root.current
    a.current = b.current = el
    const nav = (e: Event) => {
      const dir = (e as CustomEvent<Dir>).detail
      const by = column
        ? { up: -1, down: 1, left: 0, right: 0 }[dir]
        : { left: -1, right: 1, up: 0, down: 0 }[dir] * (ui.locale.rtl ? -1 : 1)
      if (by && step(by, false)) {
        e.preventDefault()
        requestAnimationFrame(() => el?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true }))
      }
    }
    el?.addEventListener('gf-nav', nav)
    return () => el?.removeEventListener('gf-nav', nav)
  })
  const keyHint = many && ui.device.value !== 'touch' && !column
  return (
    <div class={`tabs-wrap line ${cls}`} style="gap:calc(10 * var(--u))">
      {keyHint && <Glyph action={prev} />}
      <div
        class="tabs"
        role="tablist"
        aria-label={label}
        aria-orientation={column ? 'vertical' : 'horizontal'}
        data-column={flag(column)}
        ref={root}
      >
        {items.map((t) => (
          <button
            type="button"
            key={t.id}
            role="tab"
            class="tab label"
            aria-selected={t.id === value}
            // Some layouts show only the icon.
            aria-label={t.label}
            data-tip={iconsOnly ? t.label : undefined}
            data-nav-id={`tab-${t.id}`}
            tabIndex={t.id === value ? 0 : -1}
            onClick={() => {
              if (t.id === value) return
              ui.sound('tab')
              onChange(t.id)
            }}
          >
            {t.icon && <Icon name={t.icon} />}
            {!iconsOnly && <span>{t.label}</span>}
            {t.badge && <span class="tab-badge" />}
          </button>
        ))}
      </div>
      {keyHint && <Glyph action={next} />}
    </div>
  )
}

sheet(
  'field',
  `
  .field { position: relative; isolation: isolate; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 330u); align-items: center; gap: 4u 28u; width: 100%; min-height: 58u; padding: 8u 20u; cursor: pointer; scroll-margin-block: 60u; transition: color var(--quick); }
  .field::before { content: ''; position: absolute; inset: 0; z-index: -1; opacity: 0; background: var(--accent); transition: opacity var(--quick), transform var(--quick); }
  .field:focus { color: var(--on-accent); }
  .field:focus::before { opacity: 1; }
  .field[aria-disabled="true"] { opacity: 0.5; }
  .field-detail { display: block; font-size: var(--size-small); line-height: 1.32; opacity: 0.82; }
  .field-value { display: flex; align-items: center; justify-content: flex-end; gap: 16u; min-width: 0; }

  .slider { position: relative; flex: 1; height: 28u; display: flex; align-items: center; touch-action: none; }
  .slider-track { position: relative; width: 100%; height: 6u; background: color-mix(in srgb, currentColor 26%, transparent); }
  .slider-fill { position: absolute; inset-block: 0; inset-inline-start: 0; width: calc(var(--v) * 100%); background: currentColor; }
  .slider-knob { position: absolute; inset-block-start: 50%; inset-inline-start: calc(var(--v) * 100%); width: 18u; height: 18u; margin: -9u; background: currentColor; }
  .slider-num { min-width: 4.2em; text-align: end; }

  .toggle { position: relative; width: 62u; height: 30u; border: 2u solid currentColor; }
  .toggle::after { content: ''; position: absolute; inset-block: 4u; inset-inline-start: 4u; width: 22u; background: currentColor; opacity: 0.6; transition: translate var(--quick), opacity var(--quick); }
  [aria-checked="true"] > .field-value > .toggle::after { translate: 28u 0; opacity: 1; }
  &[dir="rtl"] [aria-checked="true"] > .field-value > .toggle::after { translate: -28u 0; }
  .toggle-word { min-width: 2.4em; text-align: end; }

  .choice { flex: 1; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; text-align: center; gap: 2u 6u; }
  .choice-step { display: grid; place-items: center; width: 34u; height: 34u; opacity: 0.75; }
  .choice-step:hover { opacity: 1; }
  .choice-step .icon { width: 24u; height: 24u; }
  &[dir="rtl"] .choice-step .icon { scale: -1 1; }
  .choice-pips { grid-column: 2; display: flex; justify-content: center; gap: 5u; height: 4u; }
  .choice-pips i { flex: 0 1 26u; height: 3u; background: currentColor; opacity: 0.28; }
  .choice-pips i[data-on] { opacity: 1; }
  &[data-size="compact"] .field { grid-template-columns: minmax(0, 1fr) minmax(0, 46%); padding-inline: 14u; gap: 4u 14u; min-height: 66u; }
`,
)

const useNavKeys = (fn: (by: number) => void) => {
  const ui = useUi()
  const ref = useRef<HTMLElement>(null)
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => {
    const el = ref.current
    const nav = (e: Event) => {
      const d = (e as CustomEvent<Dir>).detail
      if (d !== 'left' && d !== 'right') return
      e.preventDefault()
      latest.current((d === 'right' ? 1 : -1) * (ui.locale.rtl ? -1 : 1))
    }
    el?.addEventListener('gf-nav', nav)
    return () => el?.removeEventListener('gf-nav', nav)
  }, [ui])
  return ref
}

interface FieldBase {
  label: string
  navId?: string
  onFocus?: () => void
  /** Id of an element that explains it. */
  describedBy?: string
  disabled?: boolean
}

export function SliderField({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  navId,
  onFocus,
  describedBy,
  disabled,
}: FieldBase & { value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  const ui = useUi()
  const last = useRef(0)
  const run = useRef(0)
  const set = (v: number) => {
    const next = Math.max(min, Math.min(max, min + Math.round((v - min) / step) * step))
    if (Math.abs(next - value) < step / 10) return
    ui.sound('slide')
    onChange(Number(next.toFixed(5)))
  }
  const ref = useNavKeys((by) => {
    // Holding a direction speeds up, so long ranges don't take forever.
    const now = performance.now()
    run.current = now - last.current < 160 ? run.current + 1 : 0
    last.current = now
    set(value + by * step * (run.current > 10 ? 4 : run.current > 4 ? 2 : 1))
  })
  const track = useRef<HTMLDivElement>(null)
  const drag = (e: TargetedPointerEvent<HTMLElement>) => {
    if (disabled || (e.type === 'pointermove' && !(e.buttons & 1))) return
    const r = track.current?.getBoundingClientRect()
    if (!r) return
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture?.(e.pointerId)
    const x = (e.clientX - r.left) / Math.max(1, r.width)
    set(min + (ui.locale.rtl ? 1 - x : x) * (max - min))
  }
  const v = (value - min) / (max - min)
  return (
    <div
      class="field"
      role="slider"
      tabIndex={0}
      data-nav
      data-nav-id={navId}
      ref={ref as any}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={format(value)}
      aria-describedby={describedBy}
      aria-disabled={disabled}
      onFocus={onFocus}
    >
      <span>{label}</span>
      <span class="field-value">
        {/* The row around it is the slider, this is its handle */}
        <span class="slider" style={`--v:${v}`} onPointerDown={drag} onPointerMove={drag}>
          <span class="slider-track" ref={track as any}>
            <span class="slider-fill" />
            <span class="slider-knob" />
          </span>
        </span>
        <span class="slider-num num">{format(value)}</span>
      </span>
    </div>
  )
}

/** `detail` is a line of help shown under the label, as part of the same control. */
export function ToggleField({
  label,
  detail,
  value,
  onChange,
  navId,
  onFocus,
  describedBy,
  disabled,
}: FieldBase & { detail?: string; value: boolean; onChange: (v: boolean) => void }) {
  const ui = useUi()
  const set = (v: boolean) => {
    if (disabled || v === value) return
    ui.sound('toggle')
    onChange(v)
  }
  const ref = useNavKeys((by) => set(by > 0))
  return (
    <button
      type="button"
      class="field"
      role="switch"
      data-nav-id={navId}
      ref={ref as any}
      aria-checked={value}
      aria-label={label}
      aria-description={detail}
      aria-describedby={describedBy}
      disabled={disabled}
      onFocus={onFocus}
      onClick={() => set(!value)}
    >
      <span>
        {label}
        {detail && <small class="field-detail">{detail}</small>}
      </span>
      <span class="field-value">
        <span class="toggle-word label">{ui.t(value ? 'common.on' : 'common.off')}</span>
        <span class="toggle" />
      </span>
    </button>
  )
}

export function ChoiceField({
  label,
  value,
  options,
  onChange,
  navId,
  onFocus,
  describedBy,
  disabled,
}: FieldBase & { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const ui = useUi()
  const at = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )
  const step = (by: number, wrap = false) => {
    let i = at + by
    if (wrap) i = (i + options.length) % options.length
    if (disabled || i < 0 || i >= options.length) return
    ui.sound('slide')
    onChange(options[i].value)
  }
  const ref = useNavKeys((by) => step(by))
  const arrow = (by: number) => (e: MouseEvent) => {
    // The row itself steps forward when clicked.
    e.stopPropagation()
    step(by, true)
  }
  return (
    // A slider over named stops: screen readers announce the name, and left and right move through them.
    <div
      class="field"
      role="slider"
      tabIndex={0}
      data-nav
      data-nav-id={navId}
      ref={ref as any}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={options.length - 1}
      aria-valuenow={at}
      aria-valuetext={options[at]?.label}
      aria-describedby={describedBy}
      aria-disabled={disabled}
      onFocus={onFocus}
      onClick={() => step(1, true)}
      onKeyDown={(e) => (e.code === 'Enter' || e.code === 'Space') && step(1, true)}
    >
      <span>{label}</span>
      <span class="field-value">
        <span class="choice">
          <button type="button" class="choice-step" tabIndex={-1} aria-hidden="true" onClick={arrow(-1)}>
            <Icon name="left" />
          </button>
          <span class="clip">{options[at]?.label}</span>
          <button type="button" class="choice-step" tabIndex={-1} aria-hidden="true" onClick={arrow(1)}>
            <Icon name="right" />
          </button>
          <span class="choice-pips" aria-hidden="true">
            {options.length <= 8 && options.map((o, i) => <i key={o.value} data-on={i === at ? '' : undefined} />)}
          </span>
        </span>
      </span>
    </div>
  )
}

sheet(
  'text-field',
  `
  .text-field { display: grid; gap: 8u; }
  .text-field input { all: unset; box-sizing: border-box; width: 100%; min-height: 60u; padding: 8u 18u; background: var(--inset); border-block-end: 2u solid var(--line); user-select: text; -webkit-user-select: text; cursor: text; }
  .text-field input:focus { border-color: var(--accent); }
  .text-field input::placeholder { color: var(--ink-soft); opacity: 1; }
`,
)

export function TextField({
  label,
  value,
  placeholder,
  maxLength = 24,
  onInput,
  onSubmit,
  navId,
  big,
}: {
  label: string
  value: string
  placeholder?: string
  maxLength?: number
  onInput: (v: string) => void
  onSubmit?: () => void
  navId?: string
  big?: boolean
}) {
  return (
    <label class="text-field">
      <span class="label soft">{label}</span>
      <input
        type="text"
        class={big ? 'h2' : ''}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        spellcheck={false}
        autocomplete="off"
        data-nav-id={navId}
        onInput={(e) => onInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSubmit?.()
          // While typing, keys go to the field and not to the game, so Escape has to leave it here.
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
          e.stopPropagation()
        }}
      />
    </label>
  )
}

/** A number the player steps up and down, for buying and crafting several at once. */
export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}) {
  const ui = useUi()
  const set = (v: number) => {
    const next = Math.max(min, Math.min(max, v))
    if (next === value) return
    ui.sound('slide')
    onChange(next)
  }
  const ref = useNavKeys((by) => set(value + by))
  return (
    <div
      class="stepper line"
      role="spinbutton"
      tabIndex={0}
      data-nav
      data-nav-id="stepper"
      ref={ref as any}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <button type="button" class="choice-step" tabIndex={-1} aria-hidden="true" onClick={() => set(value - 1)}>
        <Icon name="minus" />
      </button>
      <span class="num h3">{ui.locale.number(value)}</span>
      <button type="button" class="choice-step" tabIndex={-1} aria-hidden="true" onClick={() => set(value + 1)}>
        <Icon name="plus" />
      </button>
    </div>
  )
}
sheet(
  'stepper',
  `
  .stepper { position: relative; isolation: isolate; gap: 6u; min-height: 54u; padding: 0 8u; cursor: pointer; }
  .stepper::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--inset); }
  .stepper .num { min-width: 2em; text-align: center; }
  .stepper:focus { color: var(--on-accent); }
  .stepper:focus::before { background: var(--accent); }
`,
)

/** State that lasts while a component is mounted, plus a setter that ignores repeats. */
export function useStateOnce<T>(initial: T) {
  const [v, set] = useState(initial)
  return [v, (n: T) => (n === v ? undefined : set(n))] as const
}
