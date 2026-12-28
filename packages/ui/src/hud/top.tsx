import { useComputed } from '@preact/signals'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Display, Icon } from '../components/atoms.tsx'
import { useFrame, useUi } from '../context.tsx'
import { sheet } from '../sheet.ts'
import { usePresence } from './presence.ts'
import { Bar, Statuses } from './vitals.tsx'

/** Layout units per degree of turn. */
const DEG = 6.6
/** How wide the compass is at most, in layout units. */
const WIDE = 820

sheet(
  'hud-top',
  `
  /* As wide as the space between the tasks and their mirror image. */
  .compass { --wide: max(360u, min(var(--most, ${WIDE}u), 100% - 2 * (var(--right) + var(--aside) + 28u))); inset-block-start: max(26u, env(safe-area-inset-top)); left: 50%; width: var(--wide); height: 74u; margin-left: calc(var(--wide) / -2); direction: ltr; overflow: hidden; mask: linear-gradient(90deg, transparent, #000 20% 80%, transparent); }
  .compass-strip { position: absolute; left: 50%; top: 0; height: 30u; width: calc(${900 * DEG} * var(--u)); will-change: transform;
    background: repeating-linear-gradient(90deg, var(--world) 0 2u, transparent 2u ${15 * DEG}u) ${-DEG * 0}u 100% / auto 9u repeat-x; }
  .compass-strip span { position: absolute; top: -3u; translate: -50% 0; font: var(--weight-heading) calc(27 * var(--t))/1 var(--font-heading); text-transform: var(--case-heading); padding-inline: 10u; }
  .compass-strip span[data-minor] { font: var(--weight-label) calc(17 * var(--t))/1.5 var(--font-label); opacity: 0.85; }
  .compass-here { position: absolute; left: 50%; top: 31u; width: 0; height: 0; margin-left: -6u; border: 6u solid transparent; border-top: 0; border-bottom: 9u solid var(--world); filter: drop-shadow(0 0 2u var(--world-shade)); }
  .compass-mark { position: absolute; left: 50%; top: 40u; width: 0; will-change: transform; visibility: hidden; }
  .compass-mark .icon { width: 28u; height: 28u; margin-inline: -14u; }
  .compass-mark[data-kind="quest"], .compass-mark[data-kind="waypoint"] { color: var(--glow-gold); }
  .compass-mark[data-kind="enemy"] { color: var(--glow-bad); }
  .compass-far { position: absolute; top: 5u; left: 19u; font-size: calc(17 * var(--t)); line-height: 1; white-space: nowrap; }
  .compass-mark[data-quiet] .compass-far { visibility: hidden; }
  &[data-size="compact"] .compass { --most: 520u; }
  &[data-size="compact"][data-orient="portrait"] .compass { display: none; }

  .boss { inset-block-start: max(40u, env(safe-area-inset-top)); left: 50%; --wide: min(1080u, 88%); width: var(--wide); margin-left: calc(var(--wide) / -2); display: grid; justify-items: center; }
  /* As wide as the space between the little map and its mirror image. */
  .hud:has(.minimap) .boss { --wide: max(560u, min(1080u, 100% - 2 * (var(--right) + var(--minimap) + 36u))); }
  .boss-name { text-align: center; font: var(--slant-heading) var(--weight-heading) calc(44 * var(--t))/1.05 var(--font-heading); letter-spacing: var(--track-heading); text-transform: var(--case-heading); }
  .boss .bar-health { width: 100%; height: 17u; margin-block: 14u 7u; }
  .boss .bar-stagger { width: 58%; height: 6u; }
  .boss[data-staggered] .bar-stagger .bar-fill { background: #fff; animation: gf-pulse 0.3s infinite; }
  .boss-pips { display: flex; gap: 14u; margin-block-start: 12u; }
  .boss-pips i { width: 13u; height: 13u; rotate: 45deg; border: 2u solid var(--world); box-shadow: 0 0 3u var(--world-shade); }
  .boss-pips i[data-on] { background: var(--world); }
  .boss .statuses { min-height: 0; margin-block-start: 10u; }
  &[data-size="compact"] .boss-name[data-long] { font-size: calc(27 * var(--t)); }
  &[data-size="compact"] .boss { width: 640u; margin-left: -320u; inset-block-start: max(20u, env(safe-area-inset-top)); }
  &[data-size="compact"][data-orient="portrait"] .boss { width: 88%; margin-left: -44%; inset-block-start: 190u; }

  .hud { --aside: 390u; }
  &[data-size="compact"] .hud { --aside: 300u; }
  .aside { position: absolute; inset-block-start: var(--top); inset-inline-end: var(--right); width: var(--aside); display: grid; gap: 26u; justify-items: stretch; }
  .objectives { position: static; display: grid; gap: 18u; }
  /* The tasks share their place with the combo, and a boss's bar reaches into it. Both go first. */
  .objectives[data-on] { transition: opacity 0.3s 0.3s; }
  .hud:has(:is(.combo, .boss)[data-on]) .objectives { opacity: 0; transition: opacity 0.05s; }
  .objective { position: relative; padding-inline-start: 30u; }
  .objective::before { content: ''; position: absolute; inset-inline-start: 2u; inset-block-start: 0.42em; width: 12u; height: 12u; rotate: 45deg; background: var(--glow-gold); box-shadow: 0 0 0 1.5u var(--world-shade); }
  .objective h3 { font: var(--weight-heading) calc(28 * var(--t))/1.15 var(--font-heading); text-transform: var(--case-heading); letter-spacing: var(--track-heading); margin-block-end: 5u; }
  .objective li { display: flex; gap: 10u; line-height: 1.3; margin-block-start: 5u; color: var(--world); }
  .objective li[data-done] { opacity: 0.7; text-decoration: line-through; }
  .objective li[data-optional] { font-style: italic; }
  .objective .num { flex: none; font-style: normal; }
  .objective[data-news] h3 { animation: gf-rise 0.5s both; }
  &[data-size="compact"] .aside { gap: 12u; }
  &[data-size="compact"] .objective h3 { font-size: calc(23 * var(--t)); }
  &[data-size="compact"] .objective li:nth-child(n + 2) { display: none; }

  .area { position: absolute; inset-inline: 0; inset-block-start: 21%; display: grid; justify-items: center; text-align: center; color: var(--world); pointer-events: none; animation: gf-area 5s both; background: radial-gradient(closest-side, color-mix(in srgb, var(--world-shade) 48%, transparent), transparent); padding-block: 40u; }
  .area .display { font-size: calc(var(--n-title) * 0.52 * var(--t)); }
  .hud:has(.boss[data-on]) .area { display: none; }
  /* Between the notes on one side and the tasks on the other. */
  &[data-size="medium"] .area { inset-inline: 28%; }
  &[data-tight]:not([data-size="compact"]) .area { inset-inline: 31%; }
  &[data-tight]:not([data-size="compact"]) .area .display { font-size: calc(var(--n-title) * 0.38 * var(--t)); }
  &[data-tight]:not([data-size="compact"]) .area[data-long] .display { font-size: calc(var(--n-title) * 0.26 * var(--t)); }
  /* On a phone it fits between the bars and the notes, and what is beside it waits. */
  &[data-size="compact"] .area { inset-block-start: 12%; padding-block: 24u; }
  &[data-size="compact"] .area .display { font-size: calc(var(--n-title) * 0.34 * var(--t)); }
  &[data-size="compact"] .area[data-long] .display { font-size: calc(var(--n-title) * 0.25 * var(--t)); }
  &[data-size="compact"] .area-line { margin-block: 8u 4u; }
  &[data-size="compact"] .hud:has(.area) :is(.minimap, .objectives, .compass) { opacity: 0; }
  .area-line { width: 320u; height: 14u; margin-block: 14u 8u; background: var(--art-rule-light, linear-gradient(var(--world), var(--world))) center / contain no-repeat; }
  &:not([data-motion="full"]) .area { animation: none; }
  @keyframes gf-area { 0% { opacity: 0; transform: translateY(14px); } 14% { opacity: 1; transform: none; } 80% { opacity: 1; } 100% { opacity: 0; } }
`,
)

/** Marks that always stay in view and say how far they are. */
const speaks = (m: { kind?: string }) => m.kind === 'quest' || m.kind === 'waypoint'

/** A ribbon of directions. Things ahead show where they are; the quest sticks to the edge when it's behind. */
export function Compass() {
  const ui = useUi()
  const { hud, t, locale } = ui
  const strip = useRef<HTMLDivElement>(null)
  const marks = useRef<HTMLDivElement>(null)
  const turned = useRef({ heading: Number.NaN, unit: 0, page: null as unknown, marks: null as unknown })
  /** Degrees that fit on each side of the middle. */
  const half = useRef(WIDE / 2 / DEG)
  /** Where each mark is on the strip, in layout units. NaN for hidden ones. */
  const spots = useRef<number[]>([])
  const ref = usePresence(
    () => {
      const h = hud.heading.peek()
      const moved = Math.abs(h - turned.current.heading) > 0.2
      return moved || hud.markers.peek().some((m) => m.kind === 'quest' || m.kind === 'waypoint')
    },
    6,
    { never: () => !!hud.boss.peek() },
  )
  useFrame(() => {
    const heading = hud.heading.peek()
    const list = hud.markers.peek()
    const scale = ui.settings.num('accessibility.hudScale')
    const unit = ui.playUnit.peek() * scale
    const page = ui.page.peek()
    const last = turned.current
    if (Math.abs(heading - last.heading) < 0.03 && last.unit === unit && last.page === page && last.marks === list) return
    if (last.unit !== unit || last.page !== page) half.current = (ref.current?.clientWidth || WIDE * unit) / unit / 2 / DEG
    turned.current = { heading, unit, page, marks: list }
    if (strip.current) strip.current.style.transform = `translateX(${(-(heading + 270) * DEG * unit).toFixed(1)}px)`
    const xs = spots.current
    xs.length = list.length
    list.forEach((m, i) => {
      let d = ((m.bearing - heading + 540) % 360) - 180
      const out = Math.abs(d) > half.current * 0.8
      // Where the ends begin to fade.
      if (out && speaks(m)) d = Math.sign(d) * half.current * 0.64
      xs[i] = out && !speaks(m) ? Number.NaN : d * DEG
    })
    list.forEach((m, i) => {
      const el = marks.current?.children[i] as HTMLElement | undefined
      if (!el) return
      // Where marks meet, only the nearest one says how far it is, and it covers others like it.
      let quiet = false
      let covered = Number.isNaN(xs[i])
      list.forEach((n, j) => {
        const nearer = (n.meters ?? Number.POSITIVE_INFINITY) - (m.meters ?? Number.POSITIVE_INFINITY)
        if (!speaks(n) || !(nearer < 0 || (nearer === 0 && j < i))) return
        const gap = Math.abs(xs[j] - xs[i])
        if (gap < 96) quiet = true
        if (gap < 24 && n.kind === m.kind) covered = true
      })
      el.toggleAttribute('data-quiet', quiet)
      el.style.visibility = covered ? 'hidden' : 'visible'
      if (!covered) el.style.transform = `translateX(${(xs[i] * unit).toFixed(1)}px)`
    })
  })
  const names: [number, string, boolean][] = []
  for (let a = -180; a <= 540; a += 90)
    names.push([a, t((['hud.north', 'hud.east', 'hud.south', 'hud.west'] as const)[(((a / 90) % 4) + 4) % 4]), false])
  return (
    <div class="hud-part compass over-world" ref={ref} role="img" aria-label={t('hud.compass')}>
      <div class="compass-strip" ref={strip}>
        {names.map(([a, n]) => (
          <span key={a} style={`left:calc(${(a + 270) * DEG} * var(--u))`}>
            {n}
          </span>
        ))}
      </div>
      <i class="compass-here" />
      <div ref={marks}>
        {hud.markers.value.map((m) => (
          <div class="compass-mark" key={m.id} data-kind={m.kind ?? 'place'}>
            <Icon name={m.icon} label={m.label && t(m.label)} />
            {m.meters !== undefined && speaks(m) && <span class="compass-far num">{locale.distance(m.meters)}</span>}
          </div>
        ))}
      </div>
    </div>
  )
}

export function Boss() {
  const ui = useUi()
  const { hud, t } = ui
  const shape = useComputed(() => {
    const b = hud.boss.value
    return b ? `${b.id}|${b.name}|${b.title ?? ''}|${b.phase}|${b.phases}|${b.stagger === undefined ? '' : 1}|${b.staggered ? 1 : ''}` : ''
  })
  shape.value
  const now = hud.boss.peek()
  const last = useRef(now)
  if (now) last.current = now
  const b = last.current
  const ref = usePresence(() => !!hud.boss.peek(), 0.6, { passing: true })
  return (
    <div class="hud-part boss over-world" ref={ref} data-staggered={b?.staggered ? '' : undefined}>
      {b && (
        <>
          {b.title && <span class="label">{t(b.title)}</span>}
          <span class="boss-name" data-long={t(b.name).length > 22 ? '' : undefined}>
            {t(b.name)}
          </span>
          <Bar
            kind="health"
            lag
            label={t(b.name)}
            read={() => (hud.boss.value ? { value: hud.boss.value.hp, max: hud.boss.value.maxHp } : undefined)}
          />
          {b.stagger !== undefined && (
            <Bar
              kind="stagger"
              label={t('hud.stagger')}
              read={() => (hud.boss.value ? { value: hud.boss.value.stagger ?? 0, max: 1 } : undefined)}
            />
          )}
          {b.phases > 1 && (
            <span class="boss-pips" role="img" aria-label={t('hud.phase', { n: b.phase, total: b.phases })}>
              {Array.from({ length: b.phases }, (_, i) => (
                // A phase is its position
                <i key={i} data-on={i >= b.phase - 1 ? '' : undefined} />
              ))}
            </span>
          )}
          <Statuses read={() => hud.boss.value?.statuses ?? []} />
        </>
      )}
    </div>
  )
}

/** What to do next. Steps back during a fight, and returns when something changes. */
export function Objectives() {
  const ui = useUi()
  const { hud, t, locale } = ui
  const list = hud.objectives.value
  // Tasks that arrive during play rise into place. The ones there from the start don't.
  const first = useRef(new Set(list.map((o) => o.id)))
  const ref = usePresence(() => !hud.combat.peek() && hud.objectives.peek().length > 0, 0.4)
  if (!ui.settings.on('gameplay.objectives')) return null
  return (
    <section class="hud-part objectives over-world" ref={ref as any} aria-label={t('hud.objectives')}>
      {list.map((o) => (
        <div class="objective" key={o.id} data-news={first.current.has(o.id) ? undefined : ''}>
          <h3>{t(o.quest)}</h3>
          <ul>
            {o.steps.map((s) => (
              <li key={s.id} data-done={s.done ? '' : undefined} data-optional={s.optional ? '' : undefined}>
                <span>{t(s.text)}</span>
                {s.total !== undefined && (
                  <span class="num">
                    {locale.number(s.count ?? 0)}/{locale.number(s.total)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

/** The name of a place, once, as the player arrives. */
export function Area() {
  const ui = useUi()
  const [now, setNow] = useState<{ name: string; detail?: string; key: number } | null>(null)
  const left = useRef(0)
  useEffect(
    () =>
      ui.hud.area.on((a) => {
        left.current = 5
        setNow({ ...a, key: performance.now() })
        ui.sound('area')
        ui.announcement.value = ui.t(a.name)
      }),
    [ui],
  )
  useFrame((dt) => {
    if (left.current <= 0) return
    left.current -= dt
    if (left.current <= 0) setNow(null)
  })
  if (!now) return null
  return (
    <div class="area" key={now.key} data-long={ui.t(now.name).length > 22 ? '' : undefined}>
      <Display level={0} text={ui.t(now.name)} clear={0.08} />
      <i class="area-line" />
      {now.detail && <span class="h3">{ui.t(now.detail)}</span>}
    </div>
  )
}
