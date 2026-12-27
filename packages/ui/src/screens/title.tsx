import { useEffect, useRef, useState } from 'preact/hooks'
import {
  Button,
  Display,
  Empty,
  Icon,
  Leaf,
  Legend,
  Page,
  Rich,
  SectionHead,
  type SideItem,
  SideMenu,
  Spread,
  TextField,
  ToggleField,
  useChoice,
  useFrame,
  useUi,
} from '../components/index.tsx'
import { Seal } from '../components/sigil.tsx'
import type { SaveSlotView } from '../models/index.ts'
import type { UiService } from '../service.ts'
import { fade, sheet } from '../sheet.ts'

/** A menu entry that opens a screen, or nothing if the game has taken that screen out. */
const leadsTo = (ui: UiService, screen: string, item: Omit<SideItem, 'onPress'>): SideItem[] =>
  ui.screens.definition(screen) ? [{ ...item, onPress: () => void ui.screens.open(screen) }] : []

sheet(
  'title',
  `
  .title { position: absolute; inset: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto auto; padding: max(70u, env(safe-area-inset-top)) max(120u, env(safe-area-inset-right)) max(40u, env(safe-area-inset-bottom)) max(120u, env(safe-area-inset-left)); color: var(--world); }
  .title-shade { position: absolute; inset: 0; background: linear-gradient(90deg, ${fade(80, 0, 0, 68)}); }
  &[dir="rtl"] .title-shade { scale: -1 1; }
  .title-mark { position: relative; align-self: end; max-width: 1180u; margin-block-end: 54u; }
  .title-name { position: relative; }
  .title-tagline { margin-block-start: 18u; max-width: 34em; font-size: var(--size-h3); }
  .title-seal { position: absolute; }
  .title .side-menu { position: relative; margin-inline-start: -26u; }
  .title-foot { position: relative; display: flex; align-items: end; justify-content: space-between; gap: 30u; margin-block-start: 46u; }
  &[data-size="compact"] .title { padding-inline: max(34u, env(safe-area-inset-left)); padding-block-start: 30u; }
  &[data-size="compact"] .title-mark { margin-block-end: 26u; }
  &[data-size="compact"] .title-foot { margin-block-start: 20u; }
  /* A phone on its side has no height to spare, but rows stay tall enough for a thumb. */
  &[data-size="compact"][data-orient="landscape"] .title { padding-block: max(16u, env(safe-area-inset-top)) max(12u, env(safe-area-inset-bottom)); }
  &[data-size="compact"][data-orient="landscape"] .title-mark { margin-block-end: 12u; }
  &[data-size="compact"][data-orient="landscape"] .title-name { font-size: calc(var(--n-title) * 0.72 * var(--u)); }
  &[data-size="compact"][data-orient="landscape"] .title-tagline { margin-block-start: 6u; font-size: var(--size-body); }
  &[data-size="compact"][data-orient="landscape"] .title-foot { position: absolute; inset-block-end: max(16u, env(safe-area-inset-bottom)); inset-inline-end: max(34u, env(safe-area-inset-right)); margin: 0; }
  &[data-orient="portrait"] .title-shade { background: linear-gradient(0deg, ${fade(86, 0, 14, 92)}); }
`,
)

/** The first thing players see. It sits over a live scene, so it has no background of its own. */
export function TitleScreen() {
  const ui = useUi()
  const { t } = ui
  const m = ui.menus.title
  const resume = m.resume.value
  const items: SideItem[] = [
    ...(resume
      ? [
          {
            id: 'resume',
            label: t('title.continue'),
            detail: [resume.chapter, resume.place]
              .filter(Boolean)
              .map((x) => t(x))
              .join(', '),
            onPress: m.actions.resume,
          },
        ]
      : []),
    ...(ui.screens.definition('new-game')
      ? leadsTo(ui, 'new-game', { id: 'new', label: t('title.new') })
      : // A game with nothing to choose starts at once.
        [{ id: 'new', label: t('title.new'), onPress: () => ui.menus.newGame.actions.start() }]),
    ...leadsTo(ui, 'load', { id: 'load', label: t('title.load'), disabled: ui.menus.saves.slots.value.length === 0 }),
    ...leadsTo(ui, 'settings', { id: 'settings', label: t('title.settings') }),
    ...leadsTo(ui, 'credits', { id: 'credits', label: t('title.credits') }),
    ...(m.actions.quit ? [{ id: 'quit', label: t('title.quit'), onPress: m.actions.quit }] : []),
  ]
  return (
    <div class="title">
      <div class="title-shade" />
      <div class="title-mark">
        <Seal seed={m.seal.value} draw class="title-seal" />
        <Display text={t(m.title.value)} class="title-name" clear={0.05} />
        {m.tagline.value && <p class="title-tagline">{t(m.tagline.value)}</p>}
      </div>
      <SideMenu items={items} label={t('title.menu')} />
      <div class="title-foot small">
        <span>{t(m.version.value)}</span>
      </div>
    </div>
  )
}

sheet(
  'new-game',
  `
  .difficulty { display: grid; gap: 6u; }
  .difficulty-row { position: relative; isolation: isolate; display: grid; gap: 2u; width: 100%; padding: 16u 24u; transition: color var(--quick); }
  .difficulty-row::before { content: ''; position: absolute; inset: 0; z-index: -1; opacity: 0; background: var(--accent); }
  .difficulty-row[aria-checked="true"]::before { opacity: 0.16; }
  .difficulty-row:focus { color: var(--on-accent); }
  .difficulty-row:focus::before { opacity: 1; }
  .difficulty-row small { font-size: var(--size-small); line-height: 1.35; opacity: 0.86; }
  .facts { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6u 26u; }
  .facts dt { color: var(--ink-soft); }
  .page-new .field { grid-template-columns: minmax(0, 1fr) auto; }
  .page-new .text-field { margin-block-start: 30u; }
  .begin { margin-block-start: auto; display: flex; justify-content: flex-end; }
  &[data-size="compact"] .difficulty-row { padding: 12u 16u; }
`,
)
export function NewGameScreen() {
  const ui = useUi()
  const { t } = ui
  const m = ui.menus.newGame
  const [shown, setShown] = useState(m.difficulty.value)
  const list = m.difficulties.value
  const d = list.find((x) => x.id === shown) ?? list[0]
  return (
    <Page title={t('newGame.title')} class="page-new" legend={[{ action: 'ui.confirm', label: t('common.select') }]}>
      <Spread>
        <Leaf side="a">
          <div class="scroll">
            <SectionHead>{t('newGame.difficulty')}</SectionHead>
            <div class="difficulty" role="radiogroup" aria-label={t('newGame.difficulty')}>
              {list.map((x) => (
                // biome-ignore lint/a11y/useSemanticElements: a native radio can't be styled or navigated like the other rows
                <button
                  type="button"
                  role="radio"
                  key={x.id}
                  class="difficulty-row"
                  aria-checked={x.id === m.difficulty.value}
                  data-nav-id={`difficulty-${x.id}`}
                  data-nav-default={x.id === m.difficulty.value ? '' : undefined}
                  onFocus={() => setShown(x.id)}
                  onClick={() => {
                    ui.sound('select')
                    m.difficulty.value = x.id
                    ui.settings.set('gameplay.difficulty', x.id)
                  }}
                >
                  <span class="h3 line" style="gap:calc(12*var(--u))">
                    {t(x.name)}
                    {x.id === m.difficulty.value && <Icon name="check" label={t('common.chosen')} />}
                  </span>
                  <small>{t(x.text)}</small>
                </button>
              ))}
            </div>
          </div>
        </Leaf>
        <Leaf side="b">
          <div class="scroll">
            {d && (
              <>
                <SectionHead>{t(d.name)}</SectionHead>
                <dl class="facts">
                  {d.facts.map((f) => (
                    <>
                      <dt>{t(f.label)}</dt>
                      <dd>{t(f.value)}</dd>
                    </>
                  ))}
                </dl>
              </>
            )}
            {m.options.value.length > 0 && <SectionHead>{t('newGame.options')}</SectionHead>}
            {m.options.value.map((o) => (
              <ToggleField
                key={o.id}
                navId={`option-${o.id}`}
                label={t(o.label)}
                detail={t(o.text)}
                value={o.value}
                onChange={(v) => {
                  m.options.value = m.options.value.map((x) => (x.id === o.id ? { ...x, value: v } : x))
                }}
              />
            ))}
            {m.name.value !== null && (
              <TextField
                label={t('newGame.name')}
                big
                navId="name"
                value={m.name.value}
                placeholder={t('newGame.namePlaceholder')}
                onInput={(v) => {
                  m.name.value = v
                }}
              />
            )}
          </div>
          <div class="begin">
            <Button primary navId="begin" sound="confirm" onPress={() => m.actions.start()}>
              {t('newGame.begin')}
            </Button>
          </div>
        </Leaf>
      </Spread>
    </Page>
  )
}

sheet(
  'saves',
  `
  .save { position: relative; isolation: isolate; display: grid; grid-template-columns: 168u minmax(0, 1fr) auto; gap: 0 22u; align-items: center; width: 100%; min-height: 108u; padding-block: 7u; padding-inline: 7u 20u; scroll-margin-block: 80u; transition: color var(--quick); }
  .save::before { content: ''; position: absolute; inset: 0; z-index: -1; opacity: 0; background: var(--accent); }
  .save[aria-current="true"]::before { opacity: 0.16; }
  .save:focus { color: var(--on-accent); }
  .save:focus::before { opacity: 1; }
  .save + .save { margin-block-start: 8u; }
  .save-image { position: relative; aspect-ratio: 16 / 9; background: var(--inset) center / cover; display: grid; place-items: center; overflow: hidden; }
  .save-image .icon { width: 40u; height: 40u; opacity: 0.6; }
  .save-big { width: 100%; aspect-ratio: 16 / 9; max-height: 52%; flex: 0 1 auto; min-height: 0; }
  .save-meta { display: flex; flex-wrap: wrap; gap: 4u 24u; }
  &[data-size="compact"] .save { grid-template-columns: 116u minmax(0, 1fr) auto; min-height: 84u; column-gap: 14u; }
  &[data-size="compact"][data-orient="portrait"] .save-big { display: none; }
  &[data-size="compact"][data-orient="landscape"] .save-big { max-height: 40%; }
`,
)

const Picture = ({ image, class: cls = '' }: { image?: string; class?: string }) => (
  <span class={`save-image ${cls}`} style={image ? `background-image:url("${image}")` : undefined}>
    {!image && <Icon name="map" />}
  </span>
)

function SavesPage({ mode }: { mode: 'load' | 'save' }) {
  const ui = useUi()
  const { t, locale } = ui
  const m = ui.menus.saves
  const slots = m.slots.value
  // New saves only go in new slots, so the entry comes first and overwriting is always a choice.
  const list = mode === 'save' ? slots.filter((s) => s.kind === 'manual') : slots
  const choice = useChoice(list.map((s) => ({ ...s, id: s.slot })))
  const s = choice.item as SaveSlotView | undefined
  const name = (x: SaveSlotView) => t(x.chapter)
  const go = async (x: SaveSlotView) => {
    if (mode === 'load') return m.actions.load(x.slot)
    if (await ui.confirm({ title: 'saves.overwriteTitle', text: t('saves.overwriteText', { name: name(x) }), confirm: 'saves.overwrite' }))
      m.actions.save(x.slot)
  }
  const remove = async () => {
    if (
      s &&
      (await ui.confirm({
        title: 'saves.deleteTitle',
        text: t('saves.deleteText', { name: name(s), date: locale.date(s.savedAt) }),
        confirm: 'saves.delete',
        danger: true,
        hold: 0.8,
      }))
    )
      m.actions.remove(s.slot)
  }
  return (
    <Page
      title={t(mode === 'load' ? 'saves.load' : 'saves.save')}
      class="page-saves"
      legend={[
        { action: 'ui.confirm', label: t(mode === 'load' ? 'saves.loadThis' : 'saves.saveHere') },
        ...(s ? [{ action: 'ui.alt', label: t('saves.delete'), onPress: remove }] : []),
      ]}
    >
      <Spread>
        <Leaf side="a">
          <div class="scroll" data-nav-group>
            {mode === 'save' && (
              <button type="button" class="save" data-nav-id="new-save" onClick={() => m.actions.save(null)}>
                <span class="save-image">
                  <Icon name="plus" />
                </span>
                <span class="h3">{t('saves.new')}</span>
              </button>
            )}
            {list.map((x) => (
              <button
                type="button"
                key={x.slot}
                class="save"
                data-nav-id={`save-${x.slot}`}
                aria-current={x.slot === s?.slot ? 'true' : undefined}
                onFocus={() => choice.set(x.slot)}
                onClick={() => go(x)}
              >
                <Picture image={x.image} />
                <span class="stack" style="min-width:0">
                  <span class="h3 clip">{name(x)}</span>
                  <span class="small clip">{t(x.place)}</span>
                  <span class="small clip">{locale.date(x.savedAt)}</span>
                </span>
                <span class="small label">{x.kind !== 'manual' && t(`saves.${x.kind}`)}</span>
              </button>
            ))}
            {list.length === 0 && mode === 'load' && <Empty icon="save">{t('saves.none')}</Empty>}
          </div>
        </Leaf>
        <Leaf side="b">
          {s && (
            <>
              <Picture image={s.image} class="save-big" />
              <div>
                <h2 class="h2">{name(s)}</h2>
                <p class="soft">{t(s.place)}</p>
              </div>
              <dl class="facts">
                {s.level !== undefined && (
                  <>
                    <dt>{t('saves.level')}</dt>
                    <dd class="num">{locale.number(s.level)}</dd>
                  </>
                )}
                <dt>{t('saves.played')}</dt>
                <dd class="num">{locale.duration(s.played)}</dd>
                <dt>{t('saves.savedAt')}</dt>
                <dd>{locale.date(s.savedAt)}</dd>
              </dl>
            </>
          )}
        </Leaf>
      </Spread>
    </Page>
  )
}
export const LoadScreen = () => <SavesPage mode="load" />
export const SaveScreen = () => <SavesPage mode="save" />

sheet(
  'pause',
  `
  .pause { position: absolute; inset: 0; display: grid; grid-template-columns: minmax(0, 720u) minmax(0, 1fr); color: var(--world); }
  .pause-shade { position: absolute; inset: 0; background: linear-gradient(90deg, ${fade(92, 32, 8, 74)}); }
  .pause-shade::after { content: ''; position: absolute; inset: 0; background: radial-gradient(56% 64% at 100% 100%, ${fade(80, 0, 0, 100)}); }
  &[dir="rtl"] .pause-shade { scale: -1 1; }
  .pause-side { position: relative; display: flex; flex-direction: column; justify-content: center; gap: 34u; padding-block: 60u; padding-inline: max(120u, env(safe-area-inset-left), env(safe-area-inset-right)) 40u; min-height: 0; }
  .pause-side .side-menu { margin-inline-start: -26u; }
  .pause-info { position: relative; align-self: end; justify-self: end; max-width: 620u; padding-block: 60u max(40u, env(safe-area-inset-bottom)); padding-inline: 0 max(88u, env(safe-area-inset-left), env(safe-area-inset-right)); text-align: end; display: grid; gap: 12u; }
  &[data-size="compact"] .pause { grid-template-columns: minmax(0, 1fr); }
  &[data-size="compact"] .pause-side { padding: 20u 34u; justify-content: center; gap: 16u; }
  &[data-size="compact"] .pause-info { display: none; }
`,
)
export function PauseScreen() {
  const ui = useUi()
  const { t, locale } = ui
  const m = ui.menus.pause
  const items: SideItem[] = [
    { id: 'resume', label: t('pause.resume'), onPress: () => ui.screens.close('pause') },
    ...(m.canSave.value ? leadsTo(ui, 'save', { id: 'save', label: t('pause.save') }) : []),
    ...leadsTo(ui, 'load', { id: 'load', label: t('pause.load') }),
    ...leadsTo(ui, 'settings', { id: 'settings', label: t('pause.settings') }),
    ...leadsTo(ui, 'photo', { id: 'photo', label: t('pause.photo') }),
    {
      id: 'quit',
      label: t('pause.quit'),
      onPress: async () => {
        if (await ui.confirm({ title: 'pause.quitTitle', text: 'pause.quitText', confirm: 'pause.quit' })) m.actions.quit()
      },
    },
  ]
  return (
    <div class="pause">
      <div class="pause-shade" />
      <div class="pause-side">
        <h1 class="h1 page-title" data-text={t('pause.title')}>
          {t('pause.title')}
        </h1>
        <SideMenu items={items} label={t('pause.title')} />
      </div>
      <div class="pause-info">
        <p class="label">{t(m.chapter.value)}</p>
        <p class="h2">{t(m.place.value)}</p>
        {m.objective.value && <p>{t(m.objective.value)}</p>}
        <p class="small">{t('pause.played', { time: locale.duration(m.played.value) })}</p>
      </div>
    </div>
  )
}

sheet(
  'credits',
  `
  .credits { position: absolute; inset: 0; background: var(--backdrop); color: var(--world); overflow: hidden; }
  /* Everything hangs from one line down the page: what people did before it, who they are after it. */
  .credits-roll { position: absolute; inset-inline: 0; inset-block-start: 100%; padding-inline: 12%; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2.2fr); column-gap: 60u; will-change: transform; }
  .credits-roll > * { grid-column: 2; }
  .credits-section { grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; align-items: baseline; margin-block-end: 110u; }
  .credits-section > h2 { text-align: end; }
  .credits-names { display: grid; gap: 14u; }
  .credits-names small { display: block; font: var(--weight-text) var(--size-small)/1.4 var(--font-text); letter-spacing: 0; text-transform: none; opacity: 0.8; }
  .credits-foot { position: absolute; inset-block-end: 26u; inset-inline-end: 60u; }
  &[data-size="compact"] .credits-roll { padding-inline: 8%; column-gap: 24u; }
  &[data-size="compact"] .credits-foot { inset-inline-end: 26u; }
`,
)
/** Rolls by itself. Up and down, the wheel, and the stick change the speed. */
export function CreditsScreen() {
  const ui = useUi()
  const { t } = ui
  const m = ui.menus.credits
  const roll = useRef<HTMLDivElement>(null)
  const at = useRef({ y: 0, push: 0 })
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Everything is visible at once when motion is off: the page just scrolls.
    if (ui.instant) at.current.y = (root.current?.clientHeight ?? 0) * 0.82
    const wheel = (e: WheelEvent) => {
      at.current.push += e.deltaY * 0.8
    }
    const el = root.current
    el?.addEventListener('wheel', wheel, { passive: true })
    return () => el?.removeEventListener('wheel', wheel)
  }, [ui])
  useFrame((dt) => {
    const s = at.current
    const { input } = ui.game
    const auto = ui.instant ? 0 : 62 * ui.size.peek().unit
    const push = (input.down('ui.down') ? 6 : 0) - (input.down('ui.up') ? 8 : 0)
    s.y = Math.max(0, s.y + (auto + push * 90) * dt + s.push * Math.min(1, dt * 12))
    s.push *= Math.max(0, 1 - dt * 12)
    const el = roll.current
    if (!el || !root.current) return
    el.style.transform = `translateY(${-s.y.toFixed(1)}px)`
    if (!ui.instant && s.y > el.offsetHeight + root.current.clientHeight) ui.screens.close('credits')
  })
  return (
    <div class="credits" ref={root}>
      <div class="credits-roll" ref={roll}>
        <Display text={t(ui.menus.title.title.value)} style="margin-block-end:calc(120*var(--u))" />
        {m.sections.value.map((s) => (
          <section class="credits-section" key={s.heading}>
            <h2 class="label">{t(s.heading)}</h2>
            <div class="credits-names">
              {s.names.map((n) => (
                <p class="h3" key={n.name + n.role}>
                  {n.name}
                  {n.role && <small>{t(n.role)}</small>}
                </p>
              ))}
            </div>
          </section>
        ))}
        {m.closing.value && (
          <p class="h2" style="max-width:20em">
            <Rich text={t(m.closing.value)} />
          </p>
        )}
      </div>
      <div class="credits-foot">
        <Legend items={[]} />
      </div>
    </div>
  )
}
