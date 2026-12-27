import { untracked, useComputed } from '@preact/signals'
import { useRef } from 'preact/hooks'
import { Icon } from '../components/atoms.tsx'
import { useUi } from '../context.tsx'
import type { StatusEffect } from '../models/index.ts'
import { sheet } from '../sheet.ts'
import { flash, usePresence, useWrite } from './presence.ts'

sheet(
  'hud-vitals',
  `
  .vitals { inset-block-end: var(--bottom); inset-inline-start: var(--left); display: grid; gap: 14u; }
  .vitals-main { display: flex; align-items: center; }
  .level-medal { position: relative; z-index: 1; display: grid; place-items: center; width: 92u; height: 92u; margin-inline-end: 12u; }
  .level-medal b { font: var(--weight-heading) calc(38 * var(--t))/1 var(--font-heading); }
  .level-medal i { position: absolute; inset: 0; border-radius: 50%; background: conic-gradient(var(--experience) calc(var(--p, 0) * 1turn), color-mix(in srgb, var(--world-shade) 70%, transparent) 0); mask: radial-gradient(farthest-side, transparent calc(100% - 5u), #000 calc(100% - 4u)); }
  .bars { display: grid; gap: 9u; justify-items: start; }
  .bar { position: relative; width: 330u; height: 9u; background: color-mix(in srgb, var(--world-shade) 66%, transparent); --tone: var(--world); }
  .bar > i { position: absolute; inset: 0; transform-origin: left; transform: scaleX(var(--v, 0)); background: var(--tone); }
  .bar > .bar-fill { transition: transform 0.12s ease-out; }
  .bar > .bar-lag { background: var(--health-lost); transition: transform 0.4s 0.45s cubic-bezier(0.4, 0, 0.2, 1); }
  .bar > .bar-shield { inset-inline-start: calc(var(--v, 0) * 100%); width: calc(var(--s, 0) * 100%); inset-inline-end: auto; transform: none; background: var(--shield); }
  .bar-health { width: 460u; height: 20u; }
  .bar-num { position: absolute; inset-inline-start: calc(100% + 16u); inset-block: 0; display: flex; align-items: center; font-size: calc(24 * var(--t)); line-height: 1; }
  .bar:dir(rtl) > i { transform-origin: right; }

  .statuses { display: flex; gap: 10u; min-height: 46u; align-items: flex-end; }
  .status { position: relative; display: grid; place-items: center; width: 46u; height: 46u; isolation: isolate; }
  .status::before { content: ''; position: absolute; inset: 0; z-index: -1; border-radius: 50%; background: conic-gradient(var(--tone) calc(var(--p, 1) * 1turn), transparent 0); mask: radial-gradient(farthest-side, transparent calc(100% - 4.5u), #000 calc(100% - 3.5u)); }
  .status::after { content: ''; position: absolute; inset: 0; z-index: -2; border-radius: 50%; background: color-mix(in srgb, var(--world-shade) 74%, transparent); }
  .status[data-kind="buff"] { --tone: var(--glow-good); }
  .status[data-kind="debuff"] { --tone: var(--glow-bad); }
  .status[data-kind="debuff"]::before, .status[data-kind="debuff"]::after { border-radius: 24%; }
  .status[data-kind="debuff"]::before { mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); padding: 4u; }
  .status[data-building] .icon { opacity: 0.55; }
  .status .icon { width: 28u; height: 28u; filter: none; }
  .status b { position: absolute; inset-inline-end: -6u; inset-block-end: -5u; min-width: 1.3em; padding-inline: 0.25em; text-align: center; font-size: calc(17 * var(--t)); line-height: 1.3; background: var(--world-shade); color: var(--world); border-radius: 1em; }
  .status[data-ending] .icon { animation: gf-pulse 0.7s infinite; }

  &[data-size="medium"] .vitals .bar-health { max-width: 390u; }
  &[data-size="compact"] .bar-health { width: 330u; height: 18u; }
  &[data-size="compact"] .bar { width: 240u; }
  &[data-size="compact"] .level-medal { width: 72u; height: 72u; }
  &[data-size="compact"] .level-medal b { font-size: calc(30 * var(--t)); }
  &[data-size="compact"] .vitals { inset-block: var(--top) auto; }
  &[data-size="compact"] .statuses { order: 2; }
`,
)

interface BarState {
  value: number
  max: number
  shield?: number
  refused?: number
}
/** A bar that writes its own width, so a value that changes every frame never redraws anything. */
export function Bar({
  read,
  label,
  kind,
  lag,
  number,
}: {
  read: () => BarState | undefined
  label: string
  kind: string
  lag?: boolean
  number?: boolean
}) {
  const { locale } = useUi()
  const ref = useRef<HTMLDivElement>(null)
  const num = useRef<HTMLSpanElement>(null)
  const before = useRef({ v: 1, refused: undefined as number | undefined })
  useWrite(() => {
    const b = read()
    const el = ref.current
    if (!el || !b) return
    const v = b.max > 0 ? Math.max(0, Math.min(1, b.value / b.max)) : 0
    const s = b.shield && b.max > 0 ? Math.min(1 - v, b.shield / b.max) : 0
    el.style.setProperty('--v', v.toFixed(4))
    el.style.setProperty('--s', s.toFixed(4))
    el.setAttribute('aria-valuenow', String(Math.round(b.value)))
    el.setAttribute('aria-valuemax', String(Math.round(b.max)))
    if (num.current) num.current.textContent = locale.number(Math.ceil(b.value))
    if (b.refused !== before.current.refused && b.refused)
      flash(el, [{ translate: '0' }, { translate: '-6px' }, { translate: '5px' }, { translate: '0' }], 220)
    before.current = { v, refused: b.refused }
  })
  return (
    // biome-ignore lint/a11y/useSemanticElements: browsers draw their own <meter>, and it can't be restyled everywhere
    <div
      class={`bar bar-${kind}`}
      ref={ref}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuenow={0}
      style={`--tone:var(--${kind})`}
    >
      {lag && <i class="bar-lag" />}
      <i class="bar-fill" />
      {lag && <i class="bar-shield" />}
      {number && <span class="bar-num num" ref={num} aria-hidden="true" />}
    </div>
  )
}

/** Small round marks for good effects and square ones for bad, so shape says what color says. */
export function Statuses({ read }: { read: () => readonly StatusEffect[] }) {
  const ui = useUi()
  const root = useRef<HTMLUListElement>(null)
  // The list is redrawn when effects come and go, not while they count down.
  const shape = useComputed(() =>
    read()
      .map((s) => `${s.id}|${s.icon}|${s.stacks ?? ''}|${s.name}|${s.kind}`)
      .join('\n'),
  )
  shape.value
  const list = untracked(read)
  useWrite(() => {
    const now = read()
    const items = root.current?.children
    if (!items) return
    now.forEach((s, i) => {
      const el = items[i] as HTMLElement | undefined
      if (!el) return
      const p = s.buildup ?? (s.left !== undefined && s.duration ? s.left / s.duration : 1)
      const text = Math.max(0, Math.min(1, p)).toFixed(3)
      if (el.style.getPropertyValue('--p') !== text) el.style.setProperty('--p', text)
      el.toggleAttribute('data-ending', s.left !== undefined && s.left < 3)
      el.toggleAttribute('data-building', s.buildup !== undefined)
    })
  })
  return (
    <ul class="statuses" ref={root}>
      {list.map((s) => (
        <li key={s.id} class="status" data-kind={s.kind} aria-label={ui.t(s.name)}>
          <Icon name={s.icon} />
          {s.stacks && s.stacks > 1 ? <b class="num">{s.stacks}</b> : null}
        </li>
      ))}
    </ul>
  )
}

export function Vitals() {
  const ui = useUi()
  const { hud } = ui
  const last = useRef('')
  const ref = usePresence(() => {
    const h = hud.health.peek()
    const res = hud.resources.peek()
    // A change counts as news even when everything is full, such as after healing.
    const now = `${Math.round(h.value)}/${h.max}/${hud.level.peek()?.level}`
    const news = now !== last.current && last.current !== ''
    last.current = now
    return (
      news ||
      hud.combat.peek() ||
      h.value < h.max ||
      res.some((r) => r.tone !== 'experience' && r.value < r.max * 0.995) ||
      hud.statuses.peek().length > 0
    )
  }, 4)
  const ids = useComputed(() => hud.resources.value.map((r) => `${r.id}|${r.tone}|${r.label}`).join('\n'))
  return (
    <div class="hud-part vitals over-world" ref={ref}>
      <Statuses read={() => hud.statuses.value} />
      <div class="vitals-main">
        <Level />
        <div class="bars">
          <Bar kind="health" label={ui.t('hud.health')} lag number read={() => hud.health.value} />
          {ids.value
            .split('\n')
            .filter(Boolean)
            .map((row) => {
              const [id, tone, label] = row.split('|')
              return <Bar key={id} kind={tone} label={ui.t(label)} read={() => hud.resources.value.find((r) => r.id === id)} />
            })}
        </div>
      </div>
    </div>
  )
}

function Level() {
  const { hud } = useUi()
  const known = useComputed(() => !!hud.level.value)
  return known.value ? <LevelMedal /> : null
}

/** The level in a ring that fills with experience. Mounted only once there is a level to show. */
function LevelMedal() {
  const ui = useUi()
  const { hud } = ui
  const level = useComputed(() => hud.level.value?.level ?? 0)
  const ring = useRef<HTMLElement>(null)
  useWrite(() => {
    ring.current?.style.setProperty('--p', (hud.level.value?.progress ?? 0).toFixed(3))
  })
  return (
    <div class="level-medal" role="img" aria-label={ui.t('hud.levelUp', { n: level.value })}>
      <i ref={ring} />
      <b>{ui.locale.number(level.value)}</b>
    </div>
  )
}
