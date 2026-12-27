import type { ComponentChildren } from 'preact'
import { useUi } from '../context.tsx'
import { compareStats, type ItemView, type StatLine } from '../models/index.ts'
import type { UiService } from '../service.ts'
import { sheet } from '../sheet.ts'
import { Icon, Rich, Rule } from './atoms.tsx'

export function formatStat(ui: UiService, s: Pick<StatLine, 'show'>, value: number): string {
  switch (s.show) {
    case 'percent':
      return ui.locale.percent(value)
    case 'signed':
      return ui.locale.signed(value, 1)
    case 'seconds':
      return ui.t('unit.seconds', { n: ui.locale.number(value, 1) })
    default:
      return ui.locale.number(value, 1)
  }
}
const signedStat = (ui: UiService, s: StatLine, v: number) =>
  s.show === 'percent' ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${ui.locale.percent(Math.abs(v))}` : ui.locale.signed(v, 1)

sheet(
  'stats',
  `
  .stats { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 18u; align-items: baseline; }
  .stats[data-compare] { grid-template-columns: minmax(0, 1fr) auto auto; }
  .stats > div { display: contents; }
  .stats dt, .stats dd { padding-block: 5u; }
  .stats dd { text-align: end; }
  .stats dt { color: var(--ink-soft); }
  .stat-change { min-width: 3.6em; font-size: var(--size-small); }
  .stat-change[data-verdict="better"] { color: var(--good); }
  .stat-change[data-verdict="worse"] { color: var(--bad); }
  .stat-change:not([data-verdict="same"])::before { content: ''; display: inline-block; width: 0.62em; height: 0.52em; margin-inline-end: 0.4em; background: currentColor; clip-path: polygon(50% 0, 100% 100%, 0 100%); }
  .stat-change[data-verdict="worse"]::before { rotate: 180deg; }
`,
)

/** A table of stats. With `against`, each line also says what would change, by arrow, sign, and color. */
export function Stats({ lines, against, onlyChanges }: { lines: StatLine[]; against?: StatLine[] | null; onlyChanges?: boolean }) {
  const ui = useUi()
  const rows = against ? compareStats(against, lines) : lines.map((l) => ({ ...l, from: l.value, change: 0, verdict: 'same' as const }))
  return (
    <dl class="stats" data-compare={against ? '' : undefined}>
      {rows
        .filter((r) => !onlyChanges || r.change !== 0)
        .map((r) => (
          <div key={r.id}>
            <dt>{ui.t(r.label)}</dt>
            <dd class="num">{formatStat(ui, r, r.value)}</dd>
            {against && (
              <dd class="stat-change num" data-verdict={r.verdict}>
                {r.change !== 0 && (
                  <>
                    {signedStat(ui, r, r.change)}
                    <span class="sr"> {ui.t(r.verdict === 'better' ? 'stat.better' : 'stat.worse')}</span>
                  </>
                )}
              </dd>
            )}
          </div>
        ))}
    </dl>
  )
}

sheet(
  'item-detail',
  `
  .detail { display: flex; flex-direction: column; gap: 14u; }
  .detail-head { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4u 24u; align-items: center; }
  .medallion { position: relative; isolation: isolate; display: grid; place-items: center; width: 124u; height: 124u; color: var(--rarity, var(--ink)); }
  .medallion::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--inset); }
  .medallion .icon { width: 62%; height: 62%; }
  .detail-kind { display: flex; flex-wrap: wrap; align-items: center; gap: 2u 14u; color: var(--ink-soft); }
  .detail-kind b { font-weight: inherit; color: var(--rarity, inherit); }
  .detail-kind .icon { width: 24u; height: 24u; }
  .effects { display: grid; gap: 6u; }
  .effects li { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12u; }
  .effects li::before { content: ''; width: 9u; height: 9u; margin-block-start: 0.52em; background: var(--rarity, var(--accent)); rotate: 45deg; }
  .lore { font-style: italic; color: var(--ink-soft); }
  .locked-note { display: flex; align-items: center; gap: 10u; color: var(--bad); }
  .price { display: inline-flex; align-items: center; gap: 6u; }
  .price .icon { width: 1.15em; height: 1.15em; }
  &[data-size="compact"] .medallion { width: 78u; height: 78u; }
  &[data-size="compact"] .detail { gap: 10u; }
`,
)

/** Everything about one item. `against` is the item it would replace. */
export function ItemDetail({ item, against, children }: { item: ItemView; against?: ItemView | null; children?: ComponentChildren }) {
  const ui = useUi()
  const { t } = ui
  return (
    <div class="detail" style={`--rarity:var(--rarity-${item.rarity})`}>
      <header class="detail-head">
        <span class="medallion">
          <Icon name={item.icon} />
        </span>
        <div>
          <h2 class="h2">{t(item.name)}</h2>
          <p class="detail-kind label">
            <b>{t(`item.rarity.${item.rarity}`)}</b>
            <span>{t(`item.kind.${item.kind}`)}</span>
            {item.element && (
              <span class="line" style={`gap:calc(6*var(--u));color:var(--el-${item.element})`}>
                <Icon name={item.element} />
                {t(`element.${item.element}`)}
              </span>
            )}
          </p>
        </div>
      </header>
      <Rule />
      {item.summary && (
        <p>
          <Rich text={t(item.summary)} />
        </p>
      )}
      {item.stats && item.stats.length > 0 && <Stats lines={item.stats} against={item.equipped ? null : against?.stats} />}
      {item.effects && (
        <ul class="effects">
          {item.effects.map((e) => (
            <li key={e}>
              <span>
                <Rich text={t(e)} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {item.text && <p class="lore">{t(item.text)}</p>}
      {item.locked && (
        <p class="locked-note">
          <Icon name="lock" />
          {t(item.locked)}
        </p>
      )}
      {children}
    </div>
  )
}

export function Price({ amount, icon = 'coin', poor }: { amount: number; icon?: string; poor?: boolean }) {
  const ui = useUi()
  return (
    <span class={`price num ${poor ? 'bad' : ''}`}>
      <Icon name={icon} />
      {ui.locale.number(amount)}
    </span>
  )
}
