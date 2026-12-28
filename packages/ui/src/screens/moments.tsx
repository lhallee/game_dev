import { useSignalEffect } from '@preact/signals'
import { useEffect, useRef, useState } from 'preact/hooks'
import {
  Button,
  ChoiceField,
  Display,
  Legend,
  Meter,
  Rich,
  SideMenu,
  SliderField,
  Slot,
  ToggleField,
  useAction,
  useFrame,
  useUi,
} from '../components/index.tsx'
import { Seal } from '../components/sigil.tsx'
import { fade, sheet } from '../sheet.ts'

sheet(
  'loading',
  `
  .loading { position: absolute; inset: 0; background: var(--backdrop); color: var(--world); display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; padding: max(70u, env(safe-area-inset-top)) max(110u, env(safe-area-inset-right)) max(80u, env(safe-area-inset-bottom)) max(110u, env(safe-area-inset-left)); overflow: hidden; }
  .loading-seal { position: absolute; width: 1240u; height: 1240u; inset-block-start: 50%; inset-inline-end: -330u; translate: 0 -50%; color: var(--ornament); opacity: 0.55; stroke-width: 0.5; }
  .loading-place { font-size: calc(var(--size-title) * 0.62); }
  .loading-main { position: relative; display: grid; gap: 14u; max-width: 860u; }
  .loading-tip { max-width: 30em; margin-block-start: 34u; min-height: 4.4em; color: var(--world-soft); }
  .loading-bar { position: relative; height: 3u; width: 620u; max-width: 70vw; background: color-mix(in srgb, var(--world) 22%, transparent); margin-block-start: 20u; }
  .loading-bar i { position: absolute; inset: 0; background: var(--world); transform-origin: left; transform: scaleX(var(--p, 0)); transition: transform 0.25s; }
  &[dir="rtl"] .loading-bar i { transform-origin: right; }
  .loading[data-unknown] .loading-bar i { transform: scaleX(0.25); animation: gf-seek 1.6s ease-in-out infinite alternate; }
  @keyframes gf-seek { to { translate: 300% 0; } }
  &[data-size="compact"] .loading { padding: 40u 34u; }
  &[data-size="compact"] .loading-seal { width: 760u; height: 760u; }
`,
)

/** A seal that is inscribed as the game loads. It's the progress bar, and the bar beneath says the same thing precisely. */
export function LoadingScreen() {
  const ui = useUi()
  const { t } = ui
  const m = ui.menus.loading
  const [tip, setTip] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const clock = useRef(0)
  useSignalEffect(() => {
    root.current?.style.setProperty('--p', String(m.progress.value ?? 0))
  })
  useFrame((dt) => {
    clock.current += dt
    if (clock.current > 8) {
      clock.current = 0
      setTip((i) => i + 1)
    }
  })
  const p = m.progress.value
  const tips = m.tips.value
  return (
    <div
      class="loading"
      ref={root}
      data-unknown={p === null ? '' : undefined}
      role="progressbar"
      aria-label={t('loading.title')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={p === null ? undefined : Math.round(p * 100)}
    >
      <Seal seed={m.place.value || 'loading'} progress class="loading-seal" />
      <div class="loading-main">
        <p class="label">{t(m.step.value)}</p>
        <Display text={t(m.place.value)} class="loading-place" />
        <div class="loading-bar">
          <i />
        </div>
        {tips.length > 0 && (
          <p class="loading-tip" key={tip}>
            <Rich text={t(tips[tip % tips.length])} />
          </p>
        )}
      </div>
    </div>
  )
}

sheet(
  'fall',
  `
  .fall { position: absolute; inset: 0; color: var(--world); display: grid; align-content: center; gap: 40u; padding-inline: max(120u, env(safe-area-inset-left)); }
  .fall-shade { position: absolute; inset: 0; background: linear-gradient(90deg, ${fade(95, 68, 10, 90)}); animation: gf-enter 1.6s both; }
  .fall > * { position: relative; }
  .fall > .fall-shade { position: absolute; }
  .fall h1 { animation: gf-settle 1.8s var(--ease) both; }
  @keyframes gf-settle { from { opacity: 0; transform: translateX(30u); letter-spacing: 0.06em; } }
  .fall .side-menu { margin-inline-start: -26u; }
  &[data-size="compact"] .fall { padding-inline: 34u; gap: 22u; }
`,
)
export function DeathScreen() {
  const ui = useUi()
  const { t } = ui
  const m = ui.menus.death
  return (
    <div class="fall">
      <div class="fall-shade" />
      <div>
        <Display text={t(m.title.value)} />
        {m.cause.value && (
          <p class="h3" style="margin-block-start:calc(14*var(--u))">
            {t(m.cause.value)}
          </p>
        )}
      </div>
      <SideMenu
        label={t(m.title.value)}
        items={m.options.value.map((o) => ({
          id: o.id,
          label: t(o.label),
          detail: o.detail && t(o.detail),
          onPress: () => m.actions.choose(o.id),
        }))}
      />
    </div>
  )
}

sheet(
  'victory',
  `
  .victory { position: absolute; inset: 0; color: var(--world); display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 640u); gap: 60u; align-items: end; padding: 80u max(120u, env(safe-area-inset-right)) max(90u, env(safe-area-inset-bottom)) max(120u, env(safe-area-inset-left)); }
  .victory-shade { position: absolute; inset: 0; background: linear-gradient(270deg, ${fade(88, 0, 22, 74)}), radial-gradient(90% 90% at 0% 100%, ${fade(78, 26, 0, 100)}); }
  .victory > * { position: relative; }
  .victory > .victory-shade { position: absolute; }
  .victory-seal { position: absolute; width: 880u; height: 880u; inset-block-end: -160u; inset-inline-start: -200u; color: var(--ornament); opacity: 0.42; }
  .victory-lines { display: grid; gap: 4u; }
  .victory-lines > div { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; padding-block: 8u; border-block-end: 1u solid color-mix(in srgb, var(--world) 26%, transparent); }
  .victory-lines dd { font-size: var(--size-h2); }
  .victory-best { color: var(--ornament); margin-inline-end: 16u; font-size: var(--size-small); }
  .victory-side { display: grid; gap: 26u; }
  .victory-finds { display: flex; gap: 14u; }
  .victory-finds .slot { width: 84u; }
  .victory .meter { height: 6u; margin-block: 10u; background: color-mix(in srgb, var(--world) 24%, transparent); }
  &[data-size="compact"] .victory { grid-template-columns: minmax(0, 1fr) minmax(0, 440u); padding: 34u max(34u, env(safe-area-inset-right)) 34u max(34u, env(safe-area-inset-left)); gap: 20u 34u; }
  &[data-size="compact"] .victory-side { gap: 14u; }
  &[data-size="compact"][data-orient="landscape"] .victory-lines > div { padding-block: 2u; }
  &[data-size="compact"][data-orient="landscape"] .victory-lines dd { font-size: var(--size-h3); }
  &[data-size="compact"][data-orient="portrait"] .victory { grid-template-columns: minmax(0, 1fr); align-content: end; }
`,
)
export function VictoryScreen() {
  const ui = useUi()
  const { t, locale } = ui
  const m = ui.menus.victory
  const xp = m.experience.value
  const [filled, setFilled] = useState(ui.instant)
  useEffect(() => {
    const id = setTimeout(() => {
      setFilled(true)
      if (xp?.leveled) ui.sound('levelup')
    }, 700)
    return () => clearTimeout(id)
  }, [ui, xp])
  return (
    <div class="victory">
      <div class="victory-shade" />
      <Seal seed={m.detail.value || 'victory'} draw class="victory-seal" />
      <div>
        <Display text={t(m.title.value)} />
        {m.detail.value && (
          <p class="h2" style="margin-block-start:calc(14*var(--u))">
            {t(m.detail.value)}
          </p>
        )}
      </div>
      <div class="victory-side">
        <dl class="victory-lines">
          {m.lines.value.map((l) => (
            <div key={l.label}>
              <dt>{t(l.label)}</dt>
              <dd class="num">
                {l.best && <span class="victory-best label">{t('victory.best')}</span>}
                {l.value}
              </dd>
            </div>
          ))}
        </dl>
        {xp && (
          <div>
            <p class="line" style="justify-content:space-between">
              <span>{t('victory.experience', { n: locale.signed(xp.gained) })}</span>
              <b class="label">{t('victory.level', { n: locale.number(xp.level) })}</b>
            </p>
            <Meter value={filled ? xp.to : xp.from} max={1} label={t('victory.level', { n: locale.number(xp.level) })} tone="ornament" />
          </div>
        )}
        {m.rewards.value.length > 0 && (
          <div>
            <p class="label" style="margin-block-end:calc(10*var(--u))">
              {t('victory.rewards')}
            </p>
            <div class="victory-finds">
              {m.rewards.value.map((r) => (
                <Slot
                  key={r.id}
                  navId={`found-${r.id}`}
                  item={{ id: r.id, icon: r.icon, label: t(r.name), rarity: r.rarity, count: r.count }}
                />
              ))}
            </div>
          </div>
        )}
        <div class="actions">
          <Button primary navId="done" navDefault onPress={m.actions.done} sound="confirm">
            {t('common.continue')}
          </Button>
        </div>
      </div>
    </div>
  )
}

sheet(
  'cards',
  `
  .card { position: absolute; inset: 0; color: var(--world); pointer-events: none; }
  .card-shade { position: absolute; inset: 0; background: radial-gradient(86% 82% at 26% 66%, ${fade(78, 24, 0, 100)}); animation: gf-enter 0.9s both; }
  .card-body { position: absolute; inset-block-end: 18%; inset-inline-start: max(120u, env(safe-area-inset-left)); max-width: 1300u; }
  .card-number { display: block; margin-block-end: 14u; }
  .card-line { height: 3u; width: 420u; margin-block: 26u 18u; background: var(--ornament); transform-origin: left; animation: gf-grow 1s 0.4s var(--ease) both; }
  .card h2 { animation: gf-rise 1.1s 0.15s var(--ease) both; }
  /* In a small window letters shrink less than the picture does. A name mustn't take more than its half. */
  .card .display { font-size: min(var(--size-title), 10vw); }
  .card-detail { animation: gf-rise 1.1s 0.55s var(--ease) both; font-size: var(--size-h3); }
  .card-boss .card-body { inset-block-end: 13%; }
  .card-boss .card-shade { background: linear-gradient(0deg, ${fade(90, 0, 4, 64)}); }
  .card[data-side="left"] .card-body { left: max(120u, env(safe-area-inset-left)); right: auto; text-align: left; }
  .card[data-side="right"] .card-body { left: auto; right: max(120u, env(safe-area-inset-right)); text-align: right; }
  .card[data-side="right"] .card-line { margin-inline: auto 0; transform-origin: right; }
  &[data-size="compact"] .card .card-body { left: max(34u, env(safe-area-inset-left)); right: max(34u, env(safe-area-inset-right)); }
  &[data-orient="portrait"] .card .display { font-size: min(var(--size-title), 14vw); }
`,
)
/** The start of a chapter: `ui.screens.open('chapter', { number: 2, title: 'Low Water' })`. */
export function ChapterCard({ number, title, detail }: { number?: number | string; title: string; detail?: string }) {
  const { t } = useUi()
  return (
    <div class="card card-chapter">
      <div class="card-shade" />
      <div class="card-body">
        {number !== undefined && <span class="card-number label">{t('chapter.label', { n: number })}</span>}
        <Display level={2} text={t(title)} clear={0.05} />
        <div class="card-line" />
        {detail && <p class="card-detail">{t(detail)}</p>}
      </div>
    </div>
  )
}
/** A boss's entrance: `ui.screens.open('boss-intro', { name, title })`. `side` keeps the name off whoever stands on the other. */
export function BossCard({ name, title, side }: { name: string; title?: string; side?: 'left' | 'right' }) {
  const { t } = useUi()
  return (
    <div class="card card-boss" data-side={side}>
      <div class="card-shade" />
      <div class="card-body">
        {title && <span class="card-number label">{t(title)}</span>}
        <Display level={2} text={t(name)} clear={0.05} />
        <div class="card-line" />
      </div>
    </div>
  )
}

/** A lesson the player pages through. */
export function LessonScreen() {
  const ui = useUi()
  const { t, locale } = ui
  const pages = ui.menus.tutorial.lesson.value
  const [at, setAt] = useState(0)
  const p = pages[Math.min(at, pages.length - 1)]
  const last = at >= pages.length - 1
  const next = () => {
    if (last) ui.screens.close('lesson')
    else setAt(at + 1)
  }
  if (!p) return null
  return (
    <>
      <div class="dialog-shade" />
      <div class="dialog lesson" key={p.id}>
        {p.image && <span class="save-image" style={`background-image:url("${p.image}")`} />}
        <h2 class="h2">{t(p.title)}</h2>
        <p style="font-size:calc(var(--size-body)*1.1)">
          <Rich text={t(p.text)} />
        </p>
        <div class="actions">
          <Button primary navId="next" navDefault onPress={next} sound="page">
            {t(last ? 'common.close' : 'common.next')}
          </Button>
          {pages.length > 1 && (
            <span class="label soft">{t('common.of', { n: locale.number(at + 1), total: locale.number(pages.length) })}</span>
          )}
        </div>
      </div>
    </>
  )
}

sheet(
  'photo',
  `
  .photo { position: absolute; inset: 0; color: var(--world); }
  .photo-panel { position: absolute; inset-block: max(60u, env(safe-area-inset-top)) auto; inset-inline-end: max(60u, env(safe-area-inset-right)); width: 560u; max-height: calc(100% - 150u); display: flex; flex-direction: column; padding: 26u 10u 20u; isolation: isolate; }
  .photo-panel::before { content: ''; position: absolute; inset: 0; z-index: -1; background: color-mix(in srgb, var(--world-shade) 78%, transparent); }
  .photo-panel h1 { padding-inline: 20u; margin-block-end: 8u; }
  .photo-panel .field { grid-template-columns: minmax(0, 1fr) minmax(0, 260u); }
  .photo-grid { position: absolute; inset: 0; background: linear-gradient(90deg, transparent calc(33.33% - 1px), rgb(255 255 255 / 0.35) 33.33%, transparent calc(33.33% + 1px), transparent calc(66.66% - 1px), rgb(255 255 255 / 0.35) 66.66%, transparent calc(66.66% + 1px)), linear-gradient(transparent calc(33.33% - 1px), rgb(255 255 255 / 0.35) 33.33%, transparent calc(33.33% + 1px), transparent calc(66.66% - 1px), rgb(255 255 255 / 0.35) 66.66%, transparent calc(66.66% + 1px)); pointer-events: none; }
  .photo-foot { position: absolute; inset-block-end: max(26u, env(safe-area-inset-bottom)); inset-inline: 60u; display: flex; }
  .photo-flash { position: absolute; inset: 0; background: #fff; pointer-events: none; animation: gf-leave 0.5s ease-out both; }
  &[data-size="compact"] .photo-panel { inset-inline-end: 20u; inset-block-start: 20u; width: min(480u, 60%); }
  &[data-size="compact"][data-orient="portrait"] .photo-panel { inset-block: auto 90u; inset-inline: 20u; width: auto; max-height: 44%; }
  &[data-size="compact"] .photo-foot { inset-inline: 20u; }
`,
)
/** Controls for the photo camera. The game applies the values and takes the picture. */
export function PhotoScreen() {
  const ui = useUi()
  const { t, locale } = ui
  const m = ui.menus.photo
  const [hidden, setHidden] = useState(false)
  const [flash, setFlash] = useState(0)
  const shoot = () => {
    m.actions.capture()
    if (!ui.settings.on('accessibility.reduceFlashes')) setFlash((n) => n + 1)
  }
  const ref = useAction('ui.alt', shoot)
  return (
    <div class="photo" ref={ref as any}>
      {!hidden && <div class="photo-grid" />}
      {!hidden && (
        <div class="photo-panel">
          <h1 class="h2">{t('photo.title')}</h1>
          <div class="scroll">
            {m.settings.value.map((s) => {
              const base = { label: t(s.label), navId: `photo-${s.id}` }
              if (s.kind === 'toggle')
                return <ToggleField key={s.id} {...base} value={s.value === true} onChange={(v) => m.actions.set(s.id, v)} />
              if (s.kind === 'choice')
                return (
                  <ChoiceField
                    key={s.id}
                    {...base}
                    value={String(s.value)}
                    options={(s.options ?? []).map((o) => ({ value: o, label: t(`${s.label}.${o}`) }))}
                    onChange={(v) => m.actions.set(s.id, v)}
                  />
                )
              return (
                <SliderField
                  key={s.id}
                  {...base}
                  value={Number(s.value)}
                  min={s.min ?? 0}
                  max={s.max ?? 1}
                  step={s.step ?? 0.1}
                  format={(v) => locale.number(v, 2)}
                  onChange={(v) => m.actions.set(s.id, v)}
                />
              )
            })}
          </div>
        </div>
      )}
      <div class="photo-foot over-world">
        {!hidden && (
          <Legend
            items={[
              { action: 'ui.alt', label: t('photo.take'), onPress: shoot },
              { action: 'ui.extra', label: t('photo.hide'), onPress: () => setHidden(true) },
              { action: 'ui.subPrev', label: t('photo.reset'), onPress: m.actions.reset },
            ]}
          />
        )}
        {hidden && <Reveal onShow={() => setHidden(false)} />}
      </div>
      {flash > 0 && <div class="photo-flash" key={flash} />}
    </div>
  )
}
/** Any press brings the controls back. */
function Reveal({ onShow }: { onShow: () => void }) {
  const ui = useUi()
  const ref = useAction('ui.extra', onShow)
  return (
    <button
      type="button"
      class="layer"
      style="position:fixed;pointer-events:auto"
      aria-label={ui.t('photo.title')}
      data-nav-id="reveal"
      ref={ref as any}
      onClick={onShow}
    >
      <span class="sr">{ui.t('photo.title')}</span>
    </button>
  )
}
