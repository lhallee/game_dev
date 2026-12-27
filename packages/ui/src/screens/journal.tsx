import { useEffect, useState } from 'preact/hooks'
import {
  Button,
  Empty,
  Icon,
  Leaf,
  Rich,
  Row,
  Rule,
  SectionHead,
  Spread,
  Tabs,
  useChoice,
  useGroups,
  useUi,
  VirtualList,
} from '../components/index.tsx'
import { Seal } from '../components/sigil.tsx'
import type { QuestView } from '../models/index.ts'
import { sheet } from '../sheet.ts'
import { FieldPage } from './field.tsx'

sheet(
  'journal',
  `
  .meta { display: flex; flex-wrap: wrap; gap: 4u 32u; color: var(--ink-soft); }
  .meta b { font-weight: inherit; color: var(--ink); }
  .steps { display: grid; gap: 9u; }
  .steps li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 14u; align-items: baseline; }
  .steps li > i { width: 0.86em; height: 0.86em; translate: 0 0.08em; border: 2u solid currentColor; display: grid; place-items: center; }
  .steps li[data-done] { color: var(--ink-soft); }
  .steps li[data-done] > i::after { content: ''; width: 0.44em; height: 0.44em; background: currentColor; }
  .rewards { display: flex; flex-wrap: wrap; gap: 10u 34u; }
  .rewards li { display: flex; align-items: center; gap: 10u; }
  .codex-plate { position: relative; display: grid; place-items: center; flex: none; height: 270u; color: var(--ink); }
  .codex-plate::before { content: ''; position: absolute; width: 200u; height: 200u; border-radius: 50%; background: radial-gradient(circle, var(--surface) 55%, transparent 72%); z-index: 1; }
  .codex-plate .icon { position: relative; z-index: 1; width: 150u; height: 150u; stroke-width: calc(var(--icon-weight) * 0.6); }
  .codex-plate .sigil { position: absolute; width: 270u; height: 270u; color: var(--ornament); opacity: 0.7; }
  .affinity { display: flex; flex-wrap: wrap; gap: 8u 22u; }
  .affinity > span { display: inline-flex; align-items: center; gap: 8u; }
  .affinity .icon { width: 28u; height: 28u; }
  &[data-size="compact"] .codex-plate { height: 150u; }
  &[data-size="compact"] .codex-plate .sigil { width: 150u; height: 150u; }
  &[data-size="compact"] .codex-plate::before { width: 116u; height: 116u; }
  &[data-size="compact"] .codex-plate .icon { width: 84u; height: 84u; }
`,
)

const kindIcon = { main: 'crown', side: 'quest', contract: 'coin', discovery: 'eye' } as const

export function JournalScreen() {
  const ui = useUi()
  const { t, locale } = ui
  const m = ui.menus.quests
  const [state, setState] = useState<QuestView['state']>('active')
  const list = m.quests.value.filter((q) => q.state === state)
  const groups = useGroups(list, (q) => q.kind)
  const choice = useChoice(
    groups.flatMap(([, g]) => g),
    list.find((q) => q.tracked)?.id,
  )
  const q = choice.item
  return (
    <FieldPage
      id="journal"
      legend={
        q && q.state === 'active'
          ? [
              { action: 'ui.confirm', label: t(q.tracked ? 'journal.untrack' : 'journal.track'), onPress: () => m.actions.track(q.id) },
              { action: 'ui.alt', label: t('journal.map'), onPress: () => m.actions.showOnMap(q.id) },
            ]
          : []
      }
    >
      <Spread>
        <Leaf side="a">
          <Tabs
            keys="sub"
            label={t('field.journal')}
            value={state}
            onChange={(s) => setState(s as QuestView['state'])}
            items={(['active', 'done', 'failed'] as const)
              .filter((s) => s !== 'failed' || m.quests.value.some((x) => x.state === s))
              .map((s) => ({ id: s, label: t(`journal.${s}`) }))}
          />
          <div class="scroll" data-nav-group>
            {groups.map(([kind, g]) => (
              <section key={kind} aria-label={t(`journal.kind.${kind}`)}>
                <SectionHead>{t(`journal.kind.${kind}`)}</SectionHead>
                {g.map((x) => (
                  <Row
                    key={x.id}
                    id={`quest-${x.id}`}
                    icon={kindIcon[x.kind]}
                    title={t(x.title)}
                    sub={x.place && t(x.place)}
                    end={x.tracked && <Icon name="pin" label={t('journal.tracked')} />}
                    current={x.id === q?.id}
                    fresh={x.fresh}
                    onFocus={() => {
                      choice.set(x.id)
                      m.actions.seen(x.id)
                    }}
                    onPress={() => x.state === 'active' && m.actions.track(x.id)}
                  />
                ))}
              </section>
            ))}
            {list.length === 0 && <Empty icon="feather">{t('journal.none')}</Empty>}
          </div>
        </Leaf>
        <Leaf side="b">
          {q && (
            <>
              <div>
                <h2 class="h2">{t(q.title)}</h2>
                <p class="meta">
                  {q.giver && (
                    <span>
                      {t('journal.from')} <b>{t(q.giver)}</b>
                    </span>
                  )}
                  {q.place && (
                    <span>
                      {t('journal.place')} <b>{t(q.place)}</b>
                    </span>
                  )}
                </p>
              </div>
              <Rule />
              <div class="scroll">
                <div class="prose">
                  {q.entries.map((e) => (
                    <p key={e}>
                      <Rich text={t(e)} />
                    </p>
                  ))}
                </div>
                <SectionHead>{t('journal.steps')}</SectionHead>
                <ul class="steps">
                  {q.steps.map((s) => (
                    <li key={s.id} data-done={s.done ? '' : undefined}>
                      <i />
                      <span>
                        {t(s.text)}
                        {s.optional && <em class="soft"> ({t('common.optional')})</em>}
                      </span>
                      {s.total && (
                        <span class="num">
                          {locale.number(s.count ?? 0)} / {locale.number(s.total)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {q.rewards && (
                  <>
                    <SectionHead>{t('journal.rewards')}</SectionHead>
                    <ul class="rewards">
                      {q.rewards.map((r) => (
                        <li key={r.label}>
                          <Icon name={r.icon} />
                          {t(r.label)}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              {q.state === 'active' && (
                <div class="actions">
                  <Button primary={!q.tracked} navId="track" onPress={() => m.actions.track(q.id)}>
                    {t(q.tracked ? 'journal.untrack' : 'journal.track')}
                  </Button>
                  <Button navId="map" icon="map" onPress={() => m.actions.showOnMap(q.id)}>
                    {t('journal.map')}
                  </Button>
                </div>
              )}
            </>
          )}
        </Leaf>
      </Spread>
    </FieldPage>
  )
}

export function CodexScreen({ entry }: { entry?: string }) {
  const ui = useUi()
  const { t, locale } = ui
  const m = ui.menus.codex
  const first = m.entries.value.find((e) => e.id === entry)
  const [category, setCategory] = useState(first?.category ?? m.categories.value[0]?.id ?? '')
  const list = m.entries.value.filter((e) => e.category === category)
  const choice = useChoice(list, entry)
  const e = choice.item
  useEffect(() => {
    if (e?.fresh) m.actions.seen(e.id)
  }, [e?.id])
  const affinities = (['weak', 'resists', 'immune'] as const)
    .map((k) => [k, e?.affinity?.filter((a) => a.effect === k) ?? []] as const)
    .filter(([, a]) => a.length)
  return (
    <FieldPage id="codex">
      <Spread>
        <Leaf side="a">
          <Tabs
            keys="sub"
            label={t('field.codex')}
            value={category}
            onChange={setCategory}
            items={m.categories.value.map((c) => ({
              id: c.id,
              label: t(c.label),
              badge: m.entries.value.some((x) => x.category === c.id && x.fresh),
            }))}
          />
          <VirtualList
            key={category}
            label={t('field.codex')}
            items={list}
            height={78}
            selected={e?.id}
            row={(x, style) => (
              <Row
                key={x.id}
                id={`entry-${x.id}`}
                style={style}
                icon={x.known ? x.icon : 'question'}
                title={x.known ? t(x.title) : t('codex.unknown')}
                sub={x.known ? x.subtitle && t(x.subtitle) : undefined}
                current={x.id === e?.id}
                fresh={x.fresh}
                dim={!x.known}
                onFocus={() => choice.set(x.id)}
              />
            )}
          />
          <p class="label soft">
            {t('codex.found', { n: locale.number(list.filter((x) => x.known).length), total: locale.number(list.length) })}
          </p>
        </Leaf>
        <Leaf side="b">
          {e &&
            (e.known ? (
              <div class="scroll" key={e.id}>
                <div class="codex-plate">
                  <Seal seed={e.id} />
                  <Icon name={e.icon} />
                </div>
                <h2 class="h2">{t(e.title)}</h2>
                {e.subtitle && <p class="label soft">{t(e.subtitle)}</p>}
                {e.facts && (
                  <dl class="facts" style="margin-block:calc(18*var(--u))">
                    {e.facts.map((f) => (
                      <>
                        <dt>{t(f.label)}</dt>
                        <dd>{t(f.value)}</dd>
                      </>
                    ))}
                  </dl>
                )}
                {affinities.length > 0 && (
                  <dl class="facts" style="margin-block-end:calc(22*var(--u))">
                    {affinities.map(([k, a]) => (
                      <>
                        <dt>{t(`codex.${k}`)}</dt>
                        <dd class="affinity">
                          {a.map((x) => (
                            <span key={x.element} style={`color:var(--el-${x.element})`}>
                              <Icon name={x.element} />
                              {t(`element.${x.element}`)}
                            </span>
                          ))}
                        </dd>
                      </>
                    ))}
                  </dl>
                )}
                <div class="prose">
                  {e.text.map((p) => (
                    <p key={p}>
                      <Rich text={t(p)} />
                    </p>
                  ))}
                </div>
              </div>
            ) : (
              <Empty icon="question">{t('codex.unknownText')}</Empty>
            ))}
        </Leaf>
      </Spread>
    </FieldPage>
  )
}
