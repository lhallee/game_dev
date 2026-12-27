import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Icon, Rich } from '../components/atoms.tsx'
import { useFrame, useUi } from '../context.tsx'
import type { HudToast } from '../models/index.ts'
import { subtitleStyle } from '../screens/settings.tsx'
import { sheet } from '../sheet.ts'

sheet(
  'hud-notes',
  `
  .toasts { position: absolute; inset-block-start: 38%; inset-inline-start: var(--left); display: grid; gap: 8u; justify-items: start; }
  .toast { position: relative; isolation: isolate; display: flex; align-items: center; gap: 16u; min-width: 330u; max-width: 560u; padding-block: 10u; padding-inline: 14u 70u; line-height: 1.25; text-wrap: pretty; animation: gf-toast 0.32s var(--ease) both; }
  .toast[data-leaving] { animation: gf-leave 0.35s both; }
  .toast::before { content: ''; position: absolute; inset: 0; z-index: -1; background: linear-gradient(90deg, color-mix(in srgb, var(--world-shade) 80%, transparent) 30%, transparent); }
  .toast:dir(rtl)::before { background: linear-gradient(270deg, color-mix(in srgb, var(--world-shade) 80%, transparent) 30%, transparent); }
  .toast .icon { width: 38u; height: 38u; color: oklch(from var(--tone, var(--world)) 0.86 max(c, 0.05) h); }
  .toast small { display: block; font-size: var(--size-small); }
  .toast[data-tone="good"] { --tone: var(--good); }
  .toast[data-tone="bad"] { --tone: var(--bad); }
  .toast[data-tone="quest"], .toast[data-tone="level"] { --tone: var(--ornament); }
  .toast[data-tone="level"], .toast[data-tone="quest"] { font: var(--weight-heading) var(--size-h3)/1.15 var(--font-heading); text-transform: var(--case-heading); letter-spacing: var(--track-heading); }
  .toast[data-tone="level"] small, .toast[data-tone="quest"] small { font: var(--weight-text) var(--size-small)/1.3 var(--font-text); text-transform: none; letter-spacing: 0; }
  @keyframes gf-toast { from { opacity: 0; transform: translateX(-28px); } }
  &[data-size="compact"] .toasts { inset-block-start: 32%; }
  &[data-tight] .toasts > :nth-last-child(n + 3) { display: none; }
  &[data-size="compact"] .toast { max-width: 370t; }
  &[data-size="compact"] :is(.toast[data-tone="level"], .toast[data-tone="quest"]) { font-size: var(--size-body); }
  &[data-size="compact"][data-orient="portrait"] .toast { min-width: 280u; max-width: 325t; padding-inline-end: 24u; }

  .hint { position: absolute; inset-inline-start: var(--left); inset-block-end: 31%; width: min(var(--hint, 500u), 46%); padding: 22u 28u 24u; isolation: isolate; color: var(--ink); animation: gf-rise var(--enter) var(--ease) both; }
  .hint::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--surface); box-shadow: 0 12u 40u rgb(0 0 0 / 0.4); }
  .hint .h3 { margin-block-end: 6u; }
  .hud:has(.hint) .toasts { inset-block-start: 12%; }
  /* Large text in a small window: stay left of the prompt in the middle. */
  &[data-tight] .hint { width: min(var(--hint, 500u), 29%); }
  &[data-tight] .toast { max-width: 460u; }
  &[data-tight][data-size="medium"] .hint { width: 26%; }
  &[data-tight][data-size="medium"] .toast { max-width: 350u; }
  /* A phone has one place for words, near the top. A hint takes it, and the rest waits. */
  &[data-size="compact"] .hint { inset-block: 15% auto; width: min(600u, 88%); }
  &[data-size="compact"] .hud:has(.hint) .toasts { inset-block-start: 36%; }
  &[data-size="compact"] .hud:has(.hint) :is(.minimap, .objectives, .compass, .combo) { opacity: 0; }
  &[data-size="compact"] .hud:has(.hint) .area { display: none; }

  .subtitles { position: absolute; inset-inline: 14%; inset-block-end: 21.5%; display: grid; justify-items: center; pointer-events: none; }
  .subtitles[data-cutscene] { inset-block-end: 13.5%; }
  .subtitles .subtitle { display: flex; align-items: baseline; gap: 0.5em; }
  .subtitle-from { flex: none; align-self: center; width: 1.5em; height: 1.5em; }
  .subtitle-from svg { display: block; width: 100%; height: 100%; overflow: visible; }
  .subtitle[data-sound] { font-style: italic; }
  /* A name in one script and its line in another keep their order. */
  .subtitle b { unicode-bidi: isolate; }
  &[data-size="compact"] .subtitles { inset-inline: 5%; }
`,
)

interface Shown extends HudToast {
  key: number
  left: number
  leaving?: boolean
}
const MOST = 4

/** Things the player picked up or achieved. The same thing twice adds up instead of stacking. */
export function Toasts() {
  const ui = useUi()
  const [list, setList] = useState<Shown[]>([])
  const now = useRef<Shown[]>([])
  const waiting = useRef<HudToast[]>([])
  const key = useRef(0)
  const put = (next: Shown[]) => {
    now.current = next
    setList(next)
  }
  const add = (t: HudToast) => {
    const same = now.current.find((x) => x.title === t.title && x.tone === t.tone && !x.leaving)
    if (same) {
      put(now.current.map((x) => (x === same ? { ...x, count: (x.count ?? 1) + (t.count ?? 1), left: t.seconds ?? 4 } : x)))
      return
    }
    if (now.current.length >= MOST) {
      waiting.current.push(t)
      return
    }
    ui.sound(t.tone === 'level' ? 'levelup' : t.tone === 'quest' ? 'quest' : 'toast')
    ui.announcement.value = [t.title, t.detail]
      .filter(Boolean)
      .map((x) => ui.t(x as string))
      .join('. ')
    put([...now.current, { ...t, key: key.current++, left: t.seconds ?? (t.tone === 'quest' || t.tone === 'level' ? 6 : 4) }])
  }
  useEffect(() => ui.hud.toast.on(add), [ui])
  useFrame((dt) => {
    if (!now.current.length) return
    let changed = false
    for (const t of now.current) {
      t.left -= dt
      if (!t.leaving && t.left <= 0) {
        t.leaving = true
        t.left = ui.instant ? 0 : 0.35
        changed = true
      }
    }
    const stay = now.current.filter((t) => !t.leaving || t.left > 0)
    if (stay.length !== now.current.length || changed) {
      put([...stay])
      const more = waiting.current.splice(0, MOST - stay.length)
      for (const t of more) add(t)
    }
  })
  return (
    <div class="toasts over-world">
      {list.map((t) => (
        <div
          class="toast"
          key={t.key}
          data-tone={t.tone ?? 'info'}
          data-leaving={t.leaving ? '' : undefined}
          style={t.rarity !== undefined ? `--tone:var(--rarity-${t.rarity})` : undefined}
        >
          {t.icon && <Icon name={t.icon} />}
          <span>
            {ui.t(t.title)}
            {t.count && t.count > 1 ? <span class="num"> ×{ui.locale.number(t.count)}</span> : null}
            {t.detail && <small>{ui.t(t.detail)}</small>}
          </span>
        </div>
      ))}
    </div>
  )
}

/** A lesson in passing. The game decides when it has been learned and clears it. */
export function Hint() {
  const ui = useUi()
  const { hint } = ui.menus.tutorial
  const h = hint.value
  const left = useRef(0)
  const last = useRef(h)
  if (last.current !== h) {
    last.current = h
    left.current = h?.seconds ?? 0
  }
  useFrame((dt) => {
    if (!hint.peek() || left.current <= 0) return
    left.current -= dt
    if (left.current <= 0) hint.value = null
  })
  if (!h || !ui.settings.on('gameplay.tutorials')) return null
  return (
    <div class="hint" key={h.id}>
      <p class="h3">{ui.t(h.title)}</p>
      <p>
        <Rich text={ui.t(h.text)} />
      </p>
    </div>
  )
}

/** Speech and sound captions. Drawn above cutscenes too, so it isn't part of the HUD proper. */
export function Subtitles() {
  const ui = useUi()
  const s = ui.hud.subtitle.value
  const top = ui.screens.top.value
  const line = useRef<HTMLParagraphElement>(null)
  // The prompt stands above whatever is being said, however many lines it takes.
  useLayoutEffect(() => {
    const root = ui.nav?.root
    root?.style.setProperty('--said', `${line.current?.offsetHeight ?? 0}px`)
    root?.toggleAttribute('data-said', !!line.current)
  })
  // Conversations show their own text, and menus cover the speaker.
  if (!s || (top && top.def.id !== 'cutscene')) return null
  if (s.sound ? !ui.settings.on('accessibility.soundCaptions') : !ui.settings.on('accessibility.subtitles')) return null
  const text = ui.t(s.text)
  return (
    <div class="subtitles" data-cutscene={top ? '' : undefined} style={`${subtitleStyle(ui)};--u:${ui.playUnit.value.toFixed(4)}px`}>
      <p class="subtitle" data-sound={s.sound ? '' : undefined} ref={line}>
        {s.direction !== undefined && (
          <span class="subtitle-from">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="10.5" fill="none" stroke="#fff" stroke-opacity="0.45" stroke-width="1.4" />
              <path d="M12 1.5L17.5 11H6.5Z" fill="#fff" transform={`rotate(${s.direction.toFixed(0)} 12 12)`} />
            </svg>
          </span>
        )}
        <span>
          {s.speaker && !s.sound && ui.settings.on('accessibility.speakerNames') && <b>{ui.t(s.speaker)}</b>}
          <bdi>{s.sound ? `[${text}]` : text}</bdi>
        </span>
      </p>
    </div>
  )
}
