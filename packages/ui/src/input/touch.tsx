import { hypot } from '@gf/core'
import { useComputed } from '@preact/signals'
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { Icon } from '../components/atoms.tsx'
import { useUi } from '../context.tsx'
import { AbilityFace, useAbilities } from '../hud/abilities.tsx'
import { useWrite } from '../hud/presence.ts'
import type { UiService } from '../service.ts'
import { sheet } from '../sheet.ts'
import { fan, stickPush, type TouchButton } from './touch-layout.ts'

/** How far the thumb travels for a full push, in layout units. */
const RADIUS = 96

sheet(
  'touch',
  `
  .touch { position: absolute; inset: 0; pointer-events: none; color: var(--world); direction: ltr; --k: 1; }
  .touch-zone { position: absolute; pointer-events: auto; touch-action: none; }
  .touch-move { inset: 24% 60% 0 0; }
  .touch-look { inset: 0 0 0 40%; }
  .touch-stick { position: absolute; left: max(180u, calc(env(safe-area-inset-left) + 150u)); bottom: max(180u, calc(env(safe-area-inset-bottom) + 150u)); width: 0; height: 0; opacity: 0.5; transition: opacity 0.25s; }
  .touch-stick[data-on] { opacity: 1; transition-duration: 0.05s; }
  .touch-stick::before { content: ''; position: absolute; width: ${RADIUS * 2}u; height: ${RADIUS * 2}u; margin: -${RADIUS}u; border-radius: 50%; background: color-mix(in srgb, var(--world-shade) 34%, transparent); border: 2.5u solid color-mix(in srgb, var(--world) 70%, transparent); }
  .touch-knob { position: absolute; width: 82u; height: 82u; margin: -41u; border-radius: 50%; background: color-mix(in srgb, var(--world) 86%, transparent); box-shadow: 0 3u 10u rgb(0 0 0 / 0.4); will-change: transform; }
  .touch-stick[data-sprint]::before { border-color: var(--accent); border-width: 5u; }

  .touch-pad { position: absolute; right: max(150u, calc(env(safe-area-inset-right) + 120u)); bottom: max(150u, calc(env(safe-area-inset-bottom) + 120u)); width: 0; height: 0; }
  .touch-btn { position: absolute; display: grid; place-items: center; width: calc(var(--d) * var(--k)); height: calc(var(--d) * var(--k)); pointer-events: auto; touch-action: none; transition: scale 0.08s; }
  .touch-pad .touch-btn { right: calc((cos(var(--a, 0deg)) * var(--r, 0px) - var(--d) / 2) * var(--k)); bottom: calc((sin(var(--a, 0deg)) * var(--r, 0px) - var(--d) / 2) * var(--k)); }
  /* Fingers miss small targets, so each button listens a little past its edge. */
  .touch-btn::after { content: ''; position: absolute; inset: -8u; border-radius: 50%; }
  .touch-btn[data-down] { scale: 0.9; filter: brightness(1.35); }
  .touch .ability-face { width: 100%; height: 100%; pointer-events: none; }
  .touch .ability-face .icon { width: 52%; height: 52%; }
  .touch .ability-charges { inset-block: auto 9u; }
  .touch-main { --d: 156u; }
  .touch-near { --d: 94u; --r: 166u; }
  .touch-far { --d: 100u; --r: 290u; }
  .touch-side { --d: 80u; --r: 394u; }
  .touch-top { position: absolute; top: max(22u, env(safe-area-inset-top)); right: max(26u, env(safe-area-inset-right)); display: flex; gap: 14u; }
  .touch-top .touch-btn { position: relative; --d: 78u; }

  .touch-act { position: absolute; left: 50%; bottom: max(34%, calc(6% + var(--said, 0px) + 14u)); translate: -50% 0; display: flex; align-items: center; gap: 14u; width: max-content; max-width: 38%; min-height: 84u; padding: 10u 34u; pointer-events: auto; touch-action: none; font-size: var(--size-body); line-height: 1.15; animation: gf-enter 0.12s both; }
  .touch-act::before { content: ''; position: absolute; inset: 0; z-index: -1; border-radius: 42u; background: linear-gradient(90deg, var(--accent) calc(var(--hold, 0) * 100%), color-mix(in srgb, var(--world-shade) 82%, transparent) 0); border: 2.5u solid var(--world); }
  &[dir="rtl"] .touch-act { direction: rtl; }
  .touch-act[data-down] { scale: 0.96; }
  .touch-act .icon { width: 38u; height: 38u; }
  .touch-act small { display: block; font-size: var(--size-small); }
  .touch-act[aria-disabled="true"]::before { border-style: dashed; }

  &[data-orient="portrait"] .touch { --k: 0.8; }
  &[data-orient="portrait"] .touch-stick { left: 142u; bottom: 190u; }
  &[data-orient="portrait"] .touch-pad { right: 112u; bottom: 160u; }
  &[data-orient="portrait"] .touch-act { bottom: 36.5%; max-width: 80%; }

  /* The HUD makes room for thumbs. */
  &[data-touch] .hud :is(.abilities, .prompt) { display: none; }
  &[data-touch] .vitals { inset-block: var(--top) auto; }
  &[data-touch] .statuses { order: 2; }
  &[data-touch] .vitals .bar-health { max-width: 280u; }
  &[data-touch] .compass { width: 440u; margin-inline-start: -220u; }
  &[data-touch] .aside { inset-block-start: calc(var(--top) + 92u); }
  &[data-touch] .hud:has(.minimap) .combo { inset-block-start: max(36%, calc(var(--top) + var(--minimap) + 126u)); }
  &[data-touch] .hud:has(.boss[data-on]) .minimap { display: none; }
  &[data-touch] .combo-total { display: none; }
  &[data-touch] .subtitles { inset: auto 500u 6% 285u; }
  /* Room for two notes, or one while someone speaks. */
  &[data-touch] .toasts > :nth-last-child(n + 3), &[data-touch][data-said] .toasts > :nth-last-child(n + 2) { display: none; }

  /* A phone held sideways has buttons all down its right side. The little map takes the compass's place, tasks share the left with the notes, and the action sits between the thumbs. */
  &[data-touch][data-size="compact"][data-orient="landscape"] .aside { display: contents; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .minimap { position: absolute; inset-block-start: max(18u, env(safe-area-inset-top)); left: 50%; margin-left: calc(var(--minimap) / -2); transform-origin: 50% 0; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .hud:has(.minimap) .compass { display: none; }
  &[data-touch][data-size="compact"][data-orient="landscape"] :is(.toasts, .objectives) { inset-block-start: 212u; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .toasts { gap: 6u; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .toast { padding-block: 6u; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .objectives { position: absolute; inset-inline-start: var(--left); width: 330u; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .hud:has(.toast) .objectives, &[data-touch][data-size="compact"][data-orient="landscape"] .hud:has(.area) .combo { opacity: 0; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .area { inset: 9% 27% auto; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .hud:has(.boss[data-on], .hint) .vitals .bar-num { display: none; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .combo { inset-inline-end: 34%; inset-block-start: 13%; scale: 0.8; transform-origin: 100% 0; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .hud:has(.boss[data-on]) .combo { inset-block-start: 31%; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .hud:has(.boss[data-on]) .toasts { inset-block-start: 226u; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .hint { inset-block-start: 20u; inset-inline-start: 34%; width: 33.5%; }
  &[data-touch][data-size="compact"][data-orient="landscape"] .touch-stick { bottom: max(158u, calc(env(safe-area-inset-bottom) + 128u)); }
  &[data-touch][data-size="compact"][data-orient="landscape"] .touch-act { left: 42%; bottom: max(20%, calc(6% + var(--said, 0px) + 14u)); max-width: 33%; }

  /* Upright, words stack between the bars and the buttons. */
  &[data-touch][data-orient="portrait"] .bar-num { display: none; }
  &[data-touch][data-orient="portrait"] .vitals .bar-health { max-width: 262u; }
  &[data-touch][data-orient="portrait"] .area { inset-block-start: 190u; }
  &[data-touch][data-orient="portrait"] .boss { inset-block-start: 208u; }
  &[data-touch][data-orient="portrait"] .hint { inset-block-start: 208u; width: 88%; }
  &[data-touch][data-orient="portrait"] .aside { inset-block-start: 214u; }
  &[data-touch][data-orient="portrait"] .aside:has(.minimap) { inset-block-start: 116u; }
  &[data-touch][data-orient="portrait"] .toasts { inset-block-start: 410u; }
  &[data-touch][data-orient="portrait"] .combo { inset-inline-end: var(--right); inset-block-start: 410u; }
  &[data-touch][data-orient="portrait"] .hud:has(.area) .toasts { inset-block-start: 456u; }
  &[data-touch][data-orient="portrait"] .hud:has(.boss[data-on]) :is(.toasts, .combo) { inset-block-start: 446u; }
  &[data-touch][data-orient="portrait"] .hud:has(.minimap) :is(.toasts, .combo) { inset-block-start: 480u; }
  &[data-touch][data-orient="portrait"] .hud:has(.hint) .toasts { inset-block-start: 515u; }
  &[data-touch][data-orient="portrait"] .subtitles { inset: auto 5% 45%; }
`,
)

/** A stick, a look area, and buttons, for playing without a keyboard or pad. */
export function TouchLayer() {
  const ui = useUi()
  const active = ui.touching.value
  useLayoutEffect(() => {
    ui.nav?.root.toggleAttribute('data-touch', active)
  }, [ui, active])
  return active ? <TouchControls /> : null
}

/** Holds actions down for as long as fingers do, and lets go of everything if the controls disappear. */
function useHeldActions(ui: UiService) {
  const { input } = ui.game
  const held = useRef(new Map<string, number>())
  useEffect(
    () => () => {
      for (const a of held.current.keys()) input.release(a)
      held.current.clear()
      input.setMove(null)
    },
    [input],
  )
  return {
    press(a: string) {
      input.device = 'touch'
      held.current.set(a, (held.current.get(a) ?? 0) + 1)
      input.press(a)
      if (ui.settings.num('controls.vibration') > 0) globalThis.navigator?.vibrate?.(8)
    },
    release(a: string) {
      const n = (held.current.get(a) ?? 0) - 1
      if (n > 0) {
        held.current.set(a, n)
        return
      }
      held.current.delete(a)
      input.release(a)
    },
  }
}
type Held = ReturnType<typeof useHeldActions>

/** Turn the camera by a finger's travel, at a rate that follows the mouse setting. */
function turn(ui: UiService, dx: number, dy: number) {
  const { settings } = ui.game.input
  const k = settings.mouseSensitivity * 2.2
  ui.game.input.addLook(dx * k, -dy * k * (settings.invertY ? -1 : 1))
}

function Stick({ held }: { held: Held }) {
  const ui = useUi()
  const { input } = ui.game
  const zone = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const grip = useRef<{ id: number; x: number; y: number; sprint: boolean } | null>(null)
  const sprint = (on: boolean) => {
    const g = grip.current
    if (!g || g.sprint === on) return
    g.sprint = on
    base.current?.toggleAttribute('data-sprint', on)
    held[on ? 'press' : 'release']('sprint')
  }
  const end = (e: PointerEvent) => {
    if (grip.current?.id !== e.pointerId) return
    sprint(false)
    grip.current = null
    input.setMove(null)
    if (knob.current) knob.current.style.transform = ''
    if (base.current) {
      base.current.removeAttribute('data-on')
      base.current.style.left = base.current.style.bottom = base.current.style.top = ''
    }
  }
  return (
    <>
      <div
        class="touch-zone touch-move"
        ref={zone}
        role="application"
        aria-label={ui.t('touch.move')}
        onPointerDown={(e) => {
          if (grip.current) return
          e.preventDefault()
          input.device = 'touch'
          e.currentTarget.setPointerCapture(e.pointerId)
          grip.current = { id: e.pointerId, x: e.clientX, y: e.clientY, sprint: false }
          const el = base.current
          const box = el?.offsetParent?.getBoundingClientRect()
          if (!el || !box) return
          el.style.left = `${e.clientX - box.left}px`
          el.style.top = `${e.clientY - box.top}px`
          el.style.bottom = 'auto'
          el.setAttribute('data-on', '')
        }}
        onPointerMove={(e) => {
          const g = grip.current
          if (g?.id !== e.pointerId) return
          const r = RADIUS * ui.playUnit.peek()
          let dx = e.clientX - g.x
          let dy = e.clientY - g.y
          const len = hypot(dx, dy)
          // The stick follows a thumb that drifts far out, so turning back is instant.
          if (len > r * 1.8) {
            const k = 1 - (r * 1.8) / len
            g.x += dx * k
            g.y += dy * k
            dx = e.clientX - g.x
            dy = e.clientY - g.y
          }
          const p = stickPush(dx, dy, r)
          input.setMove(p.x, p.y)
          // Past the rim and mostly forward means run.
          sprint(p.far > 1.3 && p.y > 0.5)
          const shown = Math.min(1, r / Math.max(1, hypot(dx, dy)))
          if (knob.current) knob.current.style.transform = `translate(${(dx * shown).toFixed(1)}px,${(dy * shown).toFixed(1)}px)`
        }}
        onPointerUp={end}
        onPointerCancel={end}
      />
      <div class="touch-stick" ref={base} aria-hidden="true">
        <div class="touch-knob" ref={knob} />
      </div>
    </>
  )
}

function Look() {
  const ui = useUi()
  const last = useRef<{ id: number; x: number; y: number } | null>(null)
  const end = (e: PointerEvent) => {
    if (last.current?.id === e.pointerId) last.current = null
  }
  return (
    <div
      class="touch-zone touch-look"
      role="application"
      aria-label={ui.t('touch.look')}
      onPointerDown={(e) => {
        if (last.current) return
        e.preventDefault()
        ui.game.input.device = 'touch'
        e.currentTarget.setPointerCapture(e.pointerId)
        last.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
      }}
      onPointerMove={(e) => {
        const l = last.current
        if (l?.id !== e.pointerId) return
        turn(ui, e.clientX - l.x, e.clientY - l.y)
        l.x = e.clientX
        l.y = e.clientY
      }}
      onPointerUp={end}
      onPointerCancel={end}
    />
  )
}

interface PressProps {
  held: Held
  action: string
  label: string
  class: string
  style?: string
  disabled?: boolean
  children: ComponentChildren
  data?: Record<string, string | undefined>
}
/** A button that holds its action. Dragging from it still turns the camera, so a player can aim while charging. */
function Press({ held, action, label, class: cls, style, disabled, children, data }: PressProps) {
  const ui = useUi()
  const at = useRef<{ id: number; x: number; y: number; moved: number } | null>(null)
  const el = useRef<HTMLButtonElement>(null)
  const end = (e: PointerEvent) => {
    if (at.current?.id !== e.pointerId) return
    at.current = null
    el.current?.removeAttribute('data-down')
    held.release(action)
  }
  return (
    <button
      type="button"
      ref={el}
      class={cls}
      style={style}
      aria-label={label}
      aria-disabled={disabled ? 'true' : undefined}
      tabIndex={-1}
      {...data}
      onPointerDown={(e) => {
        if (at.current || disabled) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        at.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 }
        e.currentTarget.setAttribute('data-down', '')
        held.press(action)
      }}
      onPointerMove={(e) => {
        const l = at.current
        if (l?.id !== e.pointerId) return
        const dx = e.clientX - l.x
        const dy = e.clientY - l.y
        l.moved += hypot(dx, dy)
        l.x = e.clientX
        l.y = e.clientY
        // Ignore the wobble of an ordinary tap.
        if (l.moved > 10) turn(ui, dx, dy)
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {children}
    </button>
  )
}

function TouchControls() {
  const ui = useUi()
  const { hud, t } = ui
  const held = useHeldActions(ui)
  const abilities = useAbilities()
  const layout = ui.touch.value
  const label = (action: string) => t(`action.${action}`)
  const inLayout = new Set([layout.main, ...layout.near, ...layout.far, ...layout.side].map((b) => b.action))
  const near = fan(layout.near.length, -14, 98)
  const rest = abilities.map((a, index) => ({ a, index })).filter((x) => !inLayout.has(x.a.action) && !x.a.empty)
  const far = fan(layout.far.length + rest.length, -12, 98)

  /** Show an action that is also an ability with its cooldown and charges. */
  const face = (b: TouchButton, cls: string, style?: string) => {
    const i = abilities.findIndex((a) => a.action === b.action)
    return i >= 0 ? (
      ability(i, cls, style)
    ) : (
      <Press key={b.action} held={held} action={b.action} label={label(b.action)} class={`touch-btn ${cls}`} style={style}>
        <div class="ability-face">
          <Icon name={b.icon} />
        </div>
      </Press>
    )
  }
  const ability = (index: number, cls: string, style = '') => {
    const a = abilities[index]
    return (
      <Press
        key={a.id}
        held={held}
        action={a.action}
        label={t(a.name)}
        class={`touch-btn ability ${cls}`}
        style={`${style};${a.element ? `--el:var(--el-${a.element})` : ''}`}
        data={{ 'data-active': a.active ? '' : undefined, 'data-poor': a.poor ? '' : undefined }}
      >
        <AbilityFace index={index} />
      </Press>
    )
  }
  return (
    <div class="touch" style={`--u:${ui.playUnit.value.toFixed(4)}px`}>
      <Look />
      <Stick held={held} />
      <div class="touch-pad">
        {face(layout.main, 'touch-main')}
        {layout.near.map((b, i) => face(b, 'touch-near', `--a:${near[i]}deg`))}
        {layout.far.map((b, i) => face(b, 'touch-far', `--a:${far[i]}deg`))}
        {rest.map((x, i) => ability(x.index, 'touch-far', `--a:${far[layout.far.length + i]}deg`))}
        {layout.side.map((b, i) => face(b, 'touch-side', `--a:${62 - i * 14}deg`))}
      </div>
      <div class="touch-top">{layout.top.map((b) => face(b, 'touch-corner'))}</div>
      {hud.prompt.value && <Act held={held} />}
    </div>
  )
}

/** What the player can do here, as something to tap. */
function Act({ held }: { held: Held }) {
  const { hud, t } = useUi()
  const root = useRef<HTMLDivElement>(null)
  const shape = useComputed(() => {
    const p = hud.prompt.value
    return p ? `${p.action}|${p.label}|${p.detail ?? ''}|${p.locked ?? ''}` : ''
  })
  shape.value
  const p = hud.prompt.peek()
  useWrite(() => {
    ;(root.current?.firstElementChild as HTMLElement | null)?.style.setProperty('--hold', (hud.prompt.value?.hold ?? 0).toFixed(3))
  })
  if (!p) return null
  return (
    <div ref={root}>
      <Press key={shape.value} held={held} action={p.action} label={t(p.label)} class="touch-act over-world" disabled={!!p.locked}>
        <Icon name={p.locked ? 'lock' : 'interact'} />
        <span>
          {t(p.label)}
          {(p.locked || p.detail) && <small>{t(p.locked ?? p.detail ?? '')}</small>}
        </span>
      </Press>
    </div>
  )
}
