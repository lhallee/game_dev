import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useHold } from '../components/controls.tsx'
import { Button, Group, Icon, Legend, type LegendItem, useAction, useFrame, useStickToEnd, useUi } from '../components/index.tsx'
import type { DialogueChoice, DialogueLine } from '../models/index.ts'
import { FILM_BAR } from '../screens.ts'
import { fade, sheet } from '../sheet.ts'

sheet(
  'talk',
  `
  .talk { position: absolute; inset: 0; color: var(--world); }
  .talk-shade { position: absolute; inset: 40% 0 0; background: linear-gradient(0deg, ${fade(92, 0, 18, 100)}); }
  /* Choices stand on the text box, so a longer line pushes them up instead of running into them. */
  .talk-stack { position: absolute; inset-block-end: max(84u, env(safe-area-inset-bottom)); inset-inline: 0; max-height: calc(100% - max(110u, env(safe-area-inset-bottom))); display: grid; grid-template-rows: minmax(0, auto) auto; gap: 26u; pointer-events: none; }
  .talk-box { grid-row: 2; margin-inline: 16% 25%; min-height: 232u; }
  .talk-name { display: flex; align-items: baseline; gap: 16u; margin-block-end: 10u; }
  .talk-name b { font: var(--slant-heading) var(--weight-heading) var(--size-h2)/1.1 var(--font-heading); letter-spacing: var(--track-heading); text-transform: var(--case-heading); }
  .talk-text { font-size: calc(var(--size-body) * 1.32); line-height: 1.38; max-width: 33em; text-wrap: pretty; }
  .talk-rest { visibility: hidden; }
  .talk-next { display: inline-block; width: 0.8em; height: 0.8em; margin-inline-start: 0.4em; translate: 0 0.08em; opacity: 0; }
  .talk-next[data-on] { opacity: 1; animation: gf-nudge 1.1s ease-in-out infinite; }
  @keyframes gf-nudge { 50% { transform: translateY(5u); } }
  .talk-portrait { position: absolute; inset-block-end: 0; inset-inline-start: 0; width: 26%; height: 74%; background: bottom / contain no-repeat; pointer-events: none; }
  .talk[data-portrait] .talk-box { margin-inline-start: 27%; }
  .talk-choices { grid-row: 1; justify-self: end; width: 640u; margin-inline-end: max(68u, env(safe-area-inset-right)); padding: 6u 20u; display: grid; align-content: start; gap: 6u; overflow-y: auto; scrollbar-width: none; pointer-events: auto; }
  .talk-choice { position: relative; isolation: isolate; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 16u; align-items: center; width: 100%; min-height: 58u; padding: 10u 26u; text-align: start; line-height: 1.25; transition: color var(--quick); animation: gf-rise var(--enter) calc(var(--i) * 0.05s) var(--ease) both; }
  .talk-choice::before { content: ''; position: absolute; inset: 0; z-index: -1; background: color-mix(in srgb, var(--world-shade) 70%, transparent); }
  .talk-choice:focus { color: var(--on-accent); }
  .talk-choice:focus::before { background: var(--accent); }
  .talk-choice[data-seen] > span:first-child { opacity: 0.68; }
  .talk-choice[aria-disabled="true"] > span:first-child { opacity: 0.6; }
  .talk-tag { display: inline-flex; align-items: center; gap: 8u; font-size: var(--size-small); }
  .talk-tag .icon { width: 1.2em; height: 1.2em; }
  .talk-foot { position: absolute; inset-block-end: max(24u, env(safe-area-inset-bottom)); inset-inline: 88u; display: flex; color: var(--world-soft); }
  .talk-log { position: absolute; inset: 0; z-index: 3; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: 24u; padding: 70u 22% 34u; background: color-mix(in srgb, var(--world-shade) 93%, transparent); }
  .talk-log dl { display: grid; gap: 24u; }
  .talk-log dt { color: var(--world-soft); }
  .talk-log dd { font-size: calc(var(--size-body) * 1.1); }
  &[data-size="compact"] .talk-stack { gap: 12u; }
  &[data-size="compact"] .talk-box { margin-inline: 34u; min-height: 150u; }
  &[data-size="compact"] .talk[data-portrait] .talk-box { margin-inline: 30% 34u; }
  &[data-size="compact"] .talk-choices { width: min(600u, 66%); margin-inline-end: 14u; }
  &[data-size="compact"][data-orient="portrait"] .talk-choices { width: auto; justify-self: stretch; margin-inline: 14u; }
  &[data-size="compact"][data-orient="portrait"] .talk-portrait { width: 60%; height: 46%; inset-block-end: 34%; }
  &[data-size="compact"][data-orient="portrait"] .talk[data-portrait] .talk-box { margin-inline: 34u; }
  &[data-size="compact"] .talk-foot { inset-inline: 34u; }
  &[data-size="compact"] .talk-log { padding: 40u 34u 24u; }
`,
)

/** How long the voice rests after each mark, in seconds. */
const rest: Record<string, number> = {
  '.': 0.3,
  '!': 0.3,
  '?': 0.32,
  '…': 0.4,
  ',': 0.13,
  ';': 0.18,
  ':': 0.18,
  '—': 0.2,
  '–': 0.2,
  '。': 0.3,
  '、': 0.14,
  '！': 0.3,
  '？': 0.32,
}

export interface Timed {
  /** Runs of plain or stressed text. */
  parts: { text: string; strong: boolean; from: number }[]
  /** The moment each character appears, in seconds. */
  at: number[]
}

/** Work out when each character of a line appears: steady typing that rests at punctuation, like speech. */
export function timeText(raw: string, perSecond: number): Timed {
  const parts: Timed['parts'] = []
  const at: number[] = []
  let time = 0
  for (const piece of raw.split(/(\*[^*]+\*)/g)) {
    if (!piece) continue
    const strong = piece.length > 2 && piece.startsWith('*') && piece.endsWith('*')
    const text = strong ? piece.slice(1, -1) : piece
    parts.push({ text, strong, from: at.length })
    const chars = [...text]
    chars.forEach((c, i) => {
      time += perSecond > 0 ? 1 / perSecond : 0
      at.push(time)
      const next = chars[i + 1]
      // "3.5" and "..." shouldn't stall: rest only where a sentence really breaks.
      if (perSecond > 0 && rest[c] && (next === undefined || /[\s”’"')]/.test(next))) time += rest[c]
    })
  }
  return { parts, at }
}

/** A line of dialogue that types itself out. The full text is there from the start, so nothing moves and screen readers get it whole. */
function Typed({ text, speed, onDone, control }: { text: string; speed: number; onDone: () => void; control: { finish: () => void } }) {
  const ui = useUi()
  const timed = useMemo(() => timeText(text, speed), [text, speed])
  const root = useRef<HTMLParagraphElement>(null)
  const state = useRef({ t: 0, shown: -1, done: false })
  const show = (n: number) => {
    const el = root.current
    if (!el) return
    timed.parts.forEach((p, i) => {
      const chars = [...p.text]
      const k = Math.max(0, Math.min(chars.length, n - p.from))
      const [a, b] = [el.children[i * 2 + 1], el.children[i * 2 + 2]]
      a.textContent = chars.slice(0, k).join('')
      b.textContent = chars.slice(k).join('')
    })
  }
  const finish = () => {
    if (state.current.done) return
    state.current.done = true
    show(timed.at.length)
    onDone()
  }
  control.finish = finish
  // A new line starts over, nothing else does
  useEffect(() => {
    state.current = { t: 0, shown: -1, done: false }
    if (ui.instant || speed <= 0) finish()
    else show(0)
  }, [timed])
  useFrame((dt) => {
    const s = state.current
    if (s.done) return
    s.t += dt
    let n = Math.max(0, s.shown)
    while (n < timed.at.length && timed.at[n] <= s.t) n++
    if (n === s.shown) return
    if (n % 3 === 0) ui.sound('type')
    s.shown = n
    show(n)
    if (n >= timed.at.length) finish()
  })
  return (
    <p class="talk-text" ref={root}>
      <span class="sr">{text.replace(/\*/g, '')}</span>
      {timed.parts.map((p) => (
        <>
          <span aria-hidden="true" class={p.strong ? 'strong' : ''} style={p.strong ? 'font-weight:700' : undefined} />
          <span aria-hidden="true" class="talk-rest" style={p.strong ? 'font-weight:700' : undefined} />
        </>
      ))}
    </p>
  )
}

export function DialogueScreen() {
  const ui = useUi()
  const { t } = ui
  const m = ui.menus.dialogue
  const line = m.line.value
  const choices = m.choices.value
  const [doneLine, setDoneLine] = useState<DialogueLine | null>(null)
  const done = !!line && doneLine === line
  const [log, setLog] = useState(false)
  const control = useRef({ finish: () => {} })
  const waited = useRef(0)
  const asking = done && choices.length > 0
  const advance = () => {
    if (log) return
    if (!done) return control.current.finish()
    if (choices.length) return
    ui.sound('page')
    m.actions.advance()
  }
  const choose = (c: DialogueChoice) => {
    if (c.locked) return ui.sound('error')
    ui.sound('select')
    m.actions.choose(c.id)
  }
  // Auto waits long enough to read: a moment, plus time for the length of the line.
  useFrame((dt) => {
    if (!m.auto.peek() || !done || choices.length || log || !line) return
    waited.current += dt
    if (waited.current > 1.2 + line.text.length * 0.035) {
      waited.current = 0
      m.actions.advance()
    }
  })
  useEffect(() => {
    // Also when the choices change under the player, which removes the one that had focus.
    if (asking && !ui.nav?.current?.matches('.talk-choice')) ui.nav?.focus(ui.nav.root.querySelector<HTMLElement>('.talk-choice'))
  }, [asking, choices])
  const legend: LegendItem[] = [
    ...(asking ? [] : [{ action: 'ui.confirm', label: t('dialogue.next'), onPress: advance }]),
    { action: 'ui.alt', label: t('dialogue.log'), onPress: () => setLog((v) => !v) },
    {
      action: 'ui.extra',
      label: `${t('dialogue.auto')}: ${t(m.auto.value ? 'common.on' : 'common.off')}`,
      onPress: () => void (m.auto.value = !m.auto.value),
    },
    { action: 'ui.subNext', label: t('dialogue.skip'), onPress: m.actions.skip },
  ]
  return (
    <div class="talk" data-tone={line?.tone ?? 'normal'} data-portrait={line?.portrait ? '' : undefined}>
      <div class="talk-shade" />
      {line?.portrait && <div class="talk-portrait" style={`background-image:url("${line.portrait}")`} />}
      {/* The whole screen is the Next button, for mouse and touch. */}
      <button
        type="button"
        class="layer"
        style="pointer-events:auto"
        data-nav-id="advance"
        tabIndex={asking || log ? -1 : 0}
        aria-label={t('dialogue.next')}
        onClick={advance}
      />
      <div class="talk-stack">
        {line && (
          <div class="talk-box">
            <p class="talk-name">
              <b>{t(line.speaker)}</b>
              {line.title && <span class="label">{t(line.title)}</span>}
            </p>
            <Typed
              key={`${line.speaker}:${line.text}`}
              text={t(line.text)}
              speed={m.speed.value}
              control={control.current}
              onDone={() => {
                waited.current = 0
                setDoneLine(line)
              }}
            />
            <span class="talk-next" data-on={done && !choices.length ? '' : undefined}>
              <Icon name="down" />
            </span>
          </div>
        )}
        {asking && (
          <Group class="talk-choices" label={t('dialogue.choices')} data-nav-group="wrap">
            {choices.map((c, i) => (
              <button
                type="button"
                key={c.id}
                class="talk-choice"
                data-nav-id={`choice-${c.id}`}
                data-seen={c.seen ? '' : undefined}
                aria-disabled={c.locked ? 'true' : undefined}
                style={`--i:${i}`}
                onClick={() => choose(c)}
              >
                <span>{t(c.text)}</span>
                <ChoiceTag c={c} />
              </button>
            ))}
          </Group>
        )}
      </div>
      <div class="talk-foot">
        <Legend items={legend} />
      </div>
      {log && <Log lines={m.log.value} onClose={() => setLog(false)} />}
    </div>
  )
}

function ChoiceTag({ c }: { c: DialogueChoice }) {
  const { t, locale } = useUi()
  if (c.locked)
    return (
      <span class="talk-tag">
        <Icon name="lock" />
        {t(c.locked)}
      </span>
    )
  if (c.check) {
    const ok = c.check.value >= c.check.need
    return (
      <span class="talk-tag">
        <Icon name={ok ? 'check' : 'cross'} label={t(ok ? 'dialogue.pass' : 'dialogue.fail')} />
        {t(c.check.label)} {locale.number(c.check.need)}
      </span>
    )
  }
  if (c.tag) return <span class="talk-tag">{t(c.tag)}</span>
  if (c.leave)
    return (
      <span class="talk-tag">
        <Icon name="exit" />
      </span>
    )
  return c.seen ? <span class="sr">{t('dialogue.seen')}</span> : null
}

function Log({ lines, onClose }: { lines: DialogueLine[]; onClose: () => void }) {
  const ui = useUi()
  const scroll = useStickToEnd<HTMLDivElement>(lines)
  const ref = useAction('ui.confirm', onClose)
  return (
    <div class="talk-log" ref={ref as any}>
      <h2 class="h2">{ui.t('dialogue.log')}</h2>
      <div class="scroll" ref={scroll}>
        <dl>
          {lines.map((l, i) => (
            // The same line can be said twice
            <div key={i}>
              <dt class="label">{ui.t(l.speaker)}</dt>
              <dd>{ui.t(l.text).replace(/\*/g, '')}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div class="actions">
        <Button navId="close-log" onPress={onClose} sound="back">
          {ui.t('common.close')}
        </Button>
      </div>
    </div>
  )
}

sheet(
  'cutscene',
  `
  .letterbox { position: absolute; inset: 0; pointer-events: none; }
  .letterbox::before, .letterbox::after { content: ''; position: absolute; inset-inline: 0; height: ${FILM_BAR * 100}%; background: #000; animation: gf-bar 0.9s var(--ease) both; }
  .letterbox::before { inset-block-start: 0; transform-origin: top; }
  .letterbox::after { inset-block-end: 0; transform-origin: bottom; }
  .screen[data-leaving] .letterbox::before, .screen[data-leaving] .letterbox::after { scale: 1 0; transition: scale var(--exit); }
  @keyframes gf-bar { from { transform: scaleY(0); } }
  .cutscene-line { position: absolute; inset-inline: 12%; inset-block-end: 13.5%; display: grid; justify-items: center; }
  .cutscene-skip { position: absolute; inset-block-end: 3.2%; inset-inline-end: 60u; display: flex; align-items: center; gap: 12u; color: #fff; opacity: 0; transition: opacity 0.3s; }
  .cutscene-skip[data-on] { opacity: 1; }
  .cutscene-skip i { display: block; width: 90u; height: 4u; background: rgb(255 255 255 / 0.3); }
  .cutscene-skip i::after { content: ''; display: block; height: 100%; background: #fff; transform-origin: left; transform: scaleX(var(--hold, 0)); }

  .subtitle { padding: 0.28em 0.8em 0.36em; max-width: 34em; text-align: center; text-wrap: balance; font-size: calc(var(--size-body) * 1.18 * var(--sub, 1)); line-height: 1.36; color: #fff; text-shadow: 0 0 3px #000, 0 1px 4px #000; background: rgb(0 0 0 / calc(var(--sub-shade, 0.5) * 0.9)); }
  .subtitle b { font-weight: 700; margin-inline-end: 0.4em; color: #ffe08a; }
`,
)

/** Bars, subtitles, and hold to skip. The game drives the camera; subtitles come from `hud.subtitle`. */
export function CutsceneScreen({ onSkip, skippable = true }: { onSkip?: () => void; skippable?: boolean }) {
  const ui = useUi()
  const [hint, setHint] = useState(ui.instant)
  const timer = useRef(0)
  const skip = useHold(1, () => {
    onSkip?.()
    ui.screens.close('cutscene', 'skipped')
  })
  useFrame((dt) => {
    if (!skippable) return
    const { input } = ui.game
    // The hint stays hidden until a button is pressed, so it never spoils the picture.
    const any = ['ui.confirm', 'ui.back', 'ui.alt', 'interact', 'jump'].some((a) => input.down(a))
    if (any) {
      timer.current = 2.5
      setHint(true)
      skip.start()
    } else skip.stop()
    if (timer.current > 0) {
      timer.current -= dt
      if (timer.current <= 0) setHint(false)
    }
  })
  return (
    <div class="letterbox" onPointerDown={skip.start} onPointerUp={skip.stop} style="pointer-events:auto">
      <div class="cutscene-line" />
      {skippable && (
        <div class="cutscene-skip label" data-on={hint ? '' : undefined} ref={skip.bar as any}>
          {ui.t('cutscene.skip')}
          <i />
        </div>
      )}
    </div>
  )
}
