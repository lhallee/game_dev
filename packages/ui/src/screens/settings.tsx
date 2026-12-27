import type { InputCode } from '@gf/core'
import { useEffect, useRef, useState } from 'preact/hooks'
import { ChoiceField, GlyphArt, Leaf, Page, Rich, SectionHead, SliderField, Spread, Tabs, ToggleField } from '../components/index.tsx'
import { useUi } from '../context.tsx'
import { controlName, glyphFor } from '../input/glyphs.ts'
import type { UiService } from '../service.ts'
import type { RangeSetting, SettingDef } from '../settings.ts'
import { sheet } from '../sheet.ts'

const icons: Record<string, string> = {
  graphics: 'display',
  audio: 'sound',
  controls: 'gamepad',
  camera: 'camera',
  gameplay: 'sword',
  accessibility: 'access',
  language: 'globe',
}

export function formatRange(ui: UiService, d: Pick<RangeSetting, 'show'>, v: number): string {
  switch (d.show) {
    case 'percent':
      return ui.locale.percent(v)
    case 'degrees':
      return `${ui.locale.number(v)}°`
    case 'times':
      return `${ui.locale.number(v, 2)}×`
    case 'seconds':
      return ui.t('unit.seconds', { n: ui.locale.number(v, 1) })
    default:
      return ui.locale.number(v, 1)
  }
}

/** One setting as a row, whatever kind it is. */
export function SettingField({ def, onFocus, describedBy }: { def: SettingDef; onFocus?: () => void; describedBy?: string }) {
  const ui = useUi()
  const { t, settings } = ui
  const base = { label: t(`settings.${def.id}`), navId: def.id, onFocus, describedBy }
  const value = settings.signal(def.id).value
  if (def.kind === 'toggle') return <ToggleField {...base} value={value === true} onChange={(v) => settings.set(def.id, v)} />
  if (def.kind === 'range')
    return (
      <SliderField
        {...base}
        value={Number(value)}
        min={def.min}
        max={def.max}
        step={def.step}
        format={(v) => formatRange(ui, def, v)}
        onChange={(v) => settings.set(def.id, v)}
      />
    )
  // Quality levels share their wording: "low" reads the same for shadows and for trees.
  const name = (o: { value: string; label?: string }) =>
    o.label ?? (ui.locale.has(`settings.${def.id}.${o.value}`) ? t(`settings.${def.id}.${o.value}`) : t(`settings.level.${o.value}`))
  return (
    <ChoiceField
      {...base}
      value={String(value)}
      options={def.options.map((o) => ({ value: o.value, label: name(o) }))}
      onChange={(v) => settings.set(def.id, v)}
    />
  )
}

sheet(
  'settings',
  `
  .settings-nav { flex: none; }
  .settings-nav .tabs { gap: 2u; width: 100%; }
  .settings-nav .tab { width: 100%; min-height: 60u; }
  .settings-nav .tab .icon { width: 30u; height: 30u; }
  .settings-nav .tabs-wrap { width: 100%; }
  .settings-help { margin-block-start: auto; display: grid; gap: 10u; min-height: 170u; align-content: start; }
  .settings-note { flex: none; padding-block: 12u 4u; border-block-start: 1u solid var(--line); font-size: var(--size-small); line-height: 1.35; }
  &[data-size="compact"][data-orient="portrait"] .settings-nav .tabs { flex-direction: row; overflow-x: auto; scrollbar-width: none; }
  &[data-size="compact"][data-orient="portrait"] .settings-nav .tab { width: auto; flex: none; }

  .bind { display: grid; grid-template-columns: minmax(0, 1fr) repeat(3, 118u); align-items: center; gap: 4u 8u; min-height: 58u; padding-inline-start: 20u; }
  .bind-head { min-height: 34u; color: var(--ink-soft); text-align: center; }
  .bind-cell { position: relative; isolation: isolate; display: grid; place-items: center; height: 50u; }
  .bind-cell::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--inset); }
  .bind-cell:focus::before { background: var(--accent); }
  .bind-cell:focus .glyph-none { color: var(--on-accent); }
  &[data-size="compact"] .bind { grid-template-columns: minmax(0, 1fr) repeat(2, 104u); }
  &[data-size="compact"] .bind > :nth-child(3) { display: none; }

  .capture { position: absolute; inset: 0; z-index: 20; display: grid; align-content: center; justify-items: start; gap: 14u; padding-inline-start: 12%; }
  .capture-shade { position: absolute; inset: 0; background: var(--backdrop); opacity: 0.93; }
  .capture > * { position: relative; color: var(--world); }
  .capture > .capture-shade { position: absolute; }
`,
)

const bindGroups: [string, string[]][] = [
  ['movement', ['jump', 'sprint', 'slide', 'dodge', 'glide', 'grapple']],
  ['combat', ['attack', 'heavy', 'guard', 'lockOn']],
  ['magic', ['cast', 'ultimate', 'spellNext', 'spellPrev', 'spell1', 'spell2', 'spell3', 'spell4', 'spell5', 'spell6', 'spell7', 'spell8']],
  ['world', ['interact', 'map', 'inventory', 'journal', 'skills', 'photo', 'pause']],
]

interface Waiting {
  action: string
  slot: number
  pad: boolean
}

/** Every action with its controls. Choosing one waits for the player to press what they want there. */
function Bindings() {
  const ui = useUi()
  const { t, settings } = ui
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const [note, setNote] = useState('')
  const known = new Set(bindGroups.flatMap(([, a]) => a))
  const actions = settings.actions
  const groups: [string, string[]][] = [
    ...bindGroups.map(([g, a]): [string, string[]] => [g, a.filter((x) => actions.includes(x))]),
    ['other', actions.filter((a) => !known.has(a))],
  ]
  settings.bindingsVersion.value

  const cell = (action: string, slot: number, pad: boolean) => {
    const code = settings.codes(action).filter((c) => c.startsWith('Pad:') === pad)[slot]
    const where = t(pad ? 'controls.gamepad' : slot ? 'controls.second' : 'controls.first')
    return (
      <button
        type="button"
        class="bind-cell"
        key={`${action}-${slot}-${pad}`}
        data-nav-id={`bind-${action}-${slot}-${pad}`}
        aria-label={`${t(`action.${action}`)}, ${where}: ${controlName(code, ui.pad.value, t)}`}
        onClick={() => setWaiting({ action, slot, pad })}
      >
        <GlyphArt shape={glyphFor(code, ui.pad.value, t)} label="–" />
      </button>
    )
  }
  return (
    <>
      {groups.map(
        ([g, list]) =>
          list.length > 0 && (
            <section key={g} aria-label={t(`controls.group.${g}`)}>
              <SectionHead>{t(`controls.group.${g}`)}</SectionHead>
              <div class="bind bind-head label" aria-hidden="true">
                <span />
                <span>{t('controls.first')}</span>
                <span>{t('controls.second')}</span>
                <span>{t('controls.gamepad')}</span>
              </div>
              {list.map((a) => (
                <div class="bind" key={a} data-nav-group>
                  <span class="clip">{t(`action.${a}`)}</span>
                  {cell(a, 0, false)}
                  {cell(a, 1, false)}
                  {cell(a, 0, true)}
                </div>
              ))}
            </section>
          ),
      )}
      <p class="soft" role="status">
        {note}
      </p>
      {waiting && (
        <Capture
          w={waiting}
          onDone={(code) => {
            const w = waiting
            setWaiting(null)
            if (code === undefined) return
            if (code === null) {
              const now = settings.codes(w.action).filter((c) => c.startsWith('Pad:') === w.pad)[w.slot]
              if (now) settings.unbind(w.action, now)
              return
            }
            const lost = settings.rebind(w.action, code, w.slot)
            ui.sound('confirm')
            setNote(lost ? t('controls.moved', { control: controlName(code, ui.pad.value, t), action: t(`action.${lost}`) }) : '')
          }}
        />
      )}
    </>
  )
}

/** `undefined` means the player backed out, `null` that they cleared it. */
function Capture({ w, onDone }: { w: Waiting; onDone: (code: InputCode | null | undefined) => void }) {
  const ui = useUi()
  const { input } = ui.game
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    let live = true
    // Menus stop listening while we wait, or the captured key would also move the focus.
    const giveBack = input.pushContext('none')
    const listen = async () => {
      while (live) {
        const code = await input.capture()
        if (!live) return
        if (code === 'Escape' || code === 'Pad:Start') return finish(undefined)
        if (code === 'Backspace' || code === 'Delete') return finish(null)
        // Pressing a key for a pad slot, or the other way around, isn't an answer.
        if (code.startsWith('Pad:') === w.pad) return finish(code)
      }
    }
    const finish = (code: InputCode | null | undefined) => {
      live = false
      done.current(code)
    }
    // Wait a moment, so the press that opened this isn't taken as the answer.
    const timer = setTimeout(listen, 120)
    const mouse = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return finish(undefined)
      e.preventDefault()
      input.setCode(`Mouse${e.button}`, 1)
      input.setCode(`Mouse${e.button}`, 0)
    }
    const wheel = (e: WheelEvent) => {
      const code = e.deltaY > 0 ? 'WheelDown' : 'WheelUp'
      input.setCode(code, 1)
      input.setCode(code, 0)
    }
    const keys = (e: KeyboardEvent) => e.preventDefault()
    const root = ui.nav?.root
    const arm = setTimeout(() => root?.addEventListener('pointerdown', mouse), 120)
    root?.addEventListener('wheel', wheel)
    window.addEventListener('keydown', keys, true)
    return () => {
      live = false
      clearTimeout(timer)
      clearTimeout(arm)
      giveBack()
      root?.removeEventListener('pointerdown', mouse)
      root?.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', keys, true)
    }
  }, [ui, w])
  return (
    <div class="capture" role="alertdialog" aria-label={ui.t('controls.press', { action: ui.t(`action.${w.action}`) })}>
      <div class="capture-shade" />
      <p class="label">{ui.t(w.pad ? 'controls.waitingPad' : 'controls.waiting')}</p>
      <h2 class="h1">{ui.t(`action.${w.action}`)}</h2>
      <p>
        <Rich text={ui.t('controls.captureHelp')} />
      </p>
    </div>
  )
}

function Languages() {
  const ui = useUi()
  const { t, locale } = ui
  const names = (code: string) => {
    if (code === 'pseudo') return 'Pseudo'
    try {
      return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code
    } catch {
      return code
    }
  }
  return (
    <div role="radiogroup" aria-label={t('settings.section.language')}>
      {locale.languages.map((code) => (
        // biome-ignore lint/a11y/useSemanticElements: a native radio can't be styled or navigated like the other rows
        <button
          type="button"
          role="radio"
          class="field"
          key={code}
          aria-checked={code === locale.language}
          data-nav-id={`lang-${code}`}
          onClick={() => setLanguage(ui, code)}
        >
          <span lang={code}>{names(code)}</span>
          <span class="field-value">{code === locale.language && <span class="label">{t('settings.language.current')}</span>}</span>
        </button>
      ))}
    </div>
  )
}
const setLanguage = (ui: UiService, code: string) => {
  ui.sound('select')
  ui.setLanguage(code)
}

export function SettingsScreen({ section: first = 'graphics' }: { section?: string }) {
  const ui = useUi()
  const { t, settings } = ui
  const [section, setSection] = useState(first)
  const [focused, setFocused] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const sections = [...settings.sections, ...(settings.sections.includes('language') ? [] : ['language'])]
  const defs = settings.section(section)
  const groups = new Map<string, SettingDef[]>()
  for (const d of defs) groups.set(d.group ?? '', [...(groups.get(d.group ?? '') ?? []), d])
  const help = focused && defs.some((d) => d.id === focused) ? focused : defs[0]?.id
  // Without room beside the settings, the explanation goes under them.
  const under = ui.size.value.size === 'compact' || ui.crowding.value > 1.12
  const change = (s: string) => {
    setSection(s)
    setFocused(null)
    scroller.current?.scrollTo?.(0, 0)
  }
  return (
    <Page
      title={t('settings.title')}
      class="page-settings"
      legend={[{ action: 'ui.alt', label: t('settings.reset'), onPress: () => reset(ui, section) }]}
    >
      <Spread ratio="index" lead="b">
        <Leaf side="a">
          <div class="settings-nav">
            <Tabs
              column
              label={t('settings.title')}
              value={section}
              onChange={change}
              items={sections.map((s) => ({ id: s, label: t(`settings.section.${s}`), icon: icons[s] ?? 'gear' }))}
            />
          </div>
          {help && !under && (
            <div class="settings-help" id="settings-help">
              <h2 class="h3">{t(`settings.${help}`)}</h2>
              <p class="soft prose">
                <Rich text={t(`settings.${help}.help`)} />
              </p>
            </div>
          )}
        </Leaf>
        <Leaf side="b">
          <div class="scroll" ref={scroller}>
            {section === 'language' && <Languages />}
            {[...groups].map(([g, list]) => (
              <section key={g} aria-label={g ? t(`settings.group.${g}`) : t(`settings.section.${section}`)}>
                {g && <SectionHead>{t(`settings.group.${g}`)}</SectionHead>}
                {list.map((d) => (
                  <SettingField key={d.id} def={d} onFocus={() => setFocused(d.id)} describedBy="settings-help" />
                ))}
              </section>
            ))}
            {section === 'controls' && <Bindings />}
          </div>
          {section === 'accessibility' && <SubtitleSample />}
          {help && under && (
            <p class="settings-note soft" id="settings-help">
              <Rich text={t(`settings.${help}.help`)} />
            </p>
          )}
        </Leaf>
      </Spread>
    </Page>
  )
}

async function reset(ui: UiService, section: string) {
  if (section === 'language') return
  const ok = await ui.confirm({ title: 'settings.resetTitle', text: 'settings.resetText', confirm: 'settings.reset' })
  if (ok) ui.settings.reset(section)
}

sheet(
  'subtitle-sample',
  `
  .sample { flex: none; display: grid; place-items: center; min-height: 110u; padding: 16u; background: linear-gradient(100deg, #46586a, #93a5ab 40%, #dfe3dc 62%, #5b6b52); overflow: hidden; }
  &[data-size="compact"] .sample { min-height: 70u; }
`,
)
/** How subtitles will look with these settings, over a bright and a dark background at once. */
function SubtitleSample() {
  const ui = useUi()
  const s = ui.settings
  if (!s.on('accessibility.subtitles')) return null
  return (
    <div class="sample" aria-hidden="true">
      <p class="subtitle" style={subtitleStyle(ui)}>
        {s.on('accessibility.speakerNames') && <b>{ui.t('settings.sample.speaker')}</b>} {ui.t('settings.sample.line')}
      </p>
    </div>
  )
}
export const subtitleStyle = (ui: UiService) =>
  `--sub:${ui.settings.num('accessibility.subtitleSize')};--sub-shade:${ui.settings.num('accessibility.subtitleBackground')}`
