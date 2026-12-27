import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import {
  Button,
  Empty,
  Group,
  Icon,
  Leaf,
  type LegendItem,
  Meter,
  Page,
  SectionHead,
  Slot,
  SlotGrid,
  Spread,
  Tabs,
  useAction,
  useChoice,
  useUi,
} from '../components/index.tsx'
import { ItemDetail, Price, Stats } from '../components/item.tsx'
import type { Dir } from '../input/nav.ts'
import { compareStats } from '../models/index.ts'
import { fieldTabs } from '../screens.ts'
import { sheet } from '../sheet.ts'

/** The frame around inventory, character, skills, spells, journal, codex, and map. */
export function FieldPage({
  id,
  children,
  aside,
  legend,
  class: cls,
}: {
  id: string
  children: ComponentChildren
  aside?: ComponentChildren
  legend?: LegendItem[]
  class?: string
}) {
  const ui = useUi()
  const { t, menus } = ui
  const badge: Record<string, boolean> = {
    inventory: menus.inventory.items.value.some((i) => i.fresh),
    character: menus.character.points.value > 0,
    skills: menus.skills.points.value > 0,
    journal: menus.quests.quests.value.some((q) => q.fresh),
    codex: menus.codex.entries.value.some((e) => e.fresh),
  }
  return (
    <Page
      title={t(`field.${id}`)}
      class={`page-field page-${id} ${cls ?? ''}`}
      aside={aside}
      legend={legend}
      tabs={
        <Tabs
          label={t('field.menu')}
          value={id}
          onChange={(next) => void ui.screens.open(next)}
          items={fieldTabs
            .filter((f) => ui.screens.definition(f.id)?.view)
            .map((f) => ({ id: f.id, label: t(`field.${f.id}`), icon: f.icon, badge: badge[f.id] }))}
        />
      }
    >
      {children}
    </Page>
  )
}

sheet(
  'inventory',
  `
  .inventory-foot { display: flex; align-items: center; gap: 10u 34u; flex-wrap: wrap; }
  .inventory-burden { display: grid; grid-template-columns: auto minmax(120u, 1fr) auto; gap: 14u; align-items: center; flex: 1; }
  .inventory-side { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr) auto; gap: 34u; flex: 1; min-height: 0; }
  .inventory-side > .scroll { margin-inline: -20u; padding-inline: 20u; }
  .equip { display: flex; flex-direction: column; justify-content: space-between; gap: 6u; }
  .equip .slot { width: 78u; }
  /* What the player wears stays in view all at once, so in a low window the slots shrink. */
  &:not([data-size="compact"]) .equip { width: 78u; container-type: size; align-items: center; }
  &:not([data-size="compact"]) .equip .slot { width: min(78u, calc((100cqh - (var(--slots) - 1) * 6u) / var(--slots))); }
  .inventory-totals { padding-block-start: 6u; }
  &[data-size="compact"] .equip .slot { width: 56u; }
  &[data-size="compact"] .inventory-side { gap: 14u; }
  &[data-size="compact"][data-orient="landscape"] .equip { min-height: 0; overflow-y: auto; scrollbar-width: none; justify-content: flex-start; padding: 4u; margin: -4u; }
  &[data-size="compact"][data-orient="landscape"] .equip .slot { flex: none; }
  &[data-size="compact"][data-orient="portrait"] .inventory-side { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  &[data-size="compact"][data-orient="portrait"] .equip { flex-direction: row; order: -1; overflow-x: auto; justify-content: flex-start; flex: none; }
`,
)

export function InventoryScreen() {
  const ui = useUi()
  const { t, size } = ui
  const m = ui.menus.inventory
  const [kind, setKind] = useState('all')
  const items = m.items.value.filter((i) => kind === 'all' || i.kind === kind)
  const choice = useChoice(items)
  // An empty equipment slot, or one whose item isn't in this tab, can be chosen too.
  const [slot, setSlot] = useState<string | null>(null)
  const worn = slot ? m.equipment.value.find((s) => s.id === slot) : null
  const item = worn ? m.items.value.find((i) => i.id === worn.item) : choice.item
  const place = m.equipment.value.find((s) => s.id === item?.slot)
  const against = item && !item.equipped && place ? m.items.value.find((i) => i.id === place.item) : null
  const preview = item && !item.equipped && item.slot ? m.actions.preview(item.id) : null
  const columns = size.value.size === 'compact' ? (size.value.portrait ? 6 : 5) : size.value.size === 'medium' ? 6 : 7

  const main = () => {
    if (!item || item.locked) return
    if (item.slot) {
      ui.sound('equip')
      if (item.equipped) m.actions.unequip(m.equipment.value.find((s) => s.item === item.id)?.id ?? item.slot)
      else m.actions.equip(item.id)
    } else if (item.kind === 'consumable') m.actions.use(item.id)
  }
  const drop = async () => {
    if (
      item &&
      item.kind !== 'key' &&
      (await ui.confirm({
        title: 'item.dropTitle',
        text: t('item.dropText', { name: t(item.name) }),
        confirm: 'item.drop',
        danger: true,
        hold: 0.6,
      }))
    )
      m.actions.drop(item.id)
  }
  const verb = item?.slot ? t(item.equipped ? 'item.unequip' : 'item.equip') : item?.kind === 'consumable' ? t('item.use') : null
  return (
    <FieldPage
      id="inventory"
      legend={[
        ...(verb ? [{ action: 'ui.confirm', label: verb, onPress: main }] : []),
        ...(item
          ? [
              {
                action: 'ui.alt',
                label: t(item.favorite ? 'item.unfavorite' : 'item.favorite'),
                onPress: () => m.actions.favorite(item.id),
              },
            ]
          : []),
        ...(ui.device.value !== 'touch' ? [{ action: 'ui.extra', label: t('item.move') }] : []),
      ]}
    >
      <Spread>
        <Leaf side="a">
          <Tabs
            keys="sub"
            label={t('field.inventory')}
            value={kind}
            onChange={(k) => {
              setKind(k)
              setSlot(null)
            }}
            iconsOnly
            items={[
              { id: 'all', label: t('item.kind.all'), icon: 'bag' },
              ...m.kinds.value.map((k) => ({
                id: k,
                label: t(`item.kind.${k}`),
                icon: { weapon: 'sword', armor: 'armor', consumable: 'potion', material: 'ore', key: 'key' }[k] ?? 'gem',
              })),
            ]}
          />
          {items.length ? (
            <SlotGrid
              label={t('field.inventory')}
              columns={columns}
              capacity={columns * 7}
              selected={slot ? undefined : item?.id}
              items={items.map((i) => ({
                id: i.id,
                icon: i.icon,
                label: t(i.name),
                count: i.count,
                rarity: i.rarity,
                equipped: i.equipped,
                favorite: i.favorite,
                fresh: i.fresh,
                dim: !!i.locked,
              }))}
              onSelect={(id) => {
                setSlot(null)
                choice.set(id)
                m.actions.seen(id)
              }}
              onPress={main}
              onMove={m.actions.move}
            />
          ) : (
            <Empty icon="bag">{t('item.none')}</Empty>
          )}
          <div class="inventory-foot">
            {m.burden.value && (
              <div class="inventory-burden">
                <span class="label soft">{t('inventory.burden')}</span>
                <Meter
                  value={m.burden.value.value}
                  max={m.burden.value.max}
                  label={t('inventory.burden')}
                  tone={m.burden.value.value > m.burden.value.max ? 'bad' : 'ink-soft'}
                />
                <span class="num">
                  {ui.locale.number(m.burden.value.value, 1)} / {ui.locale.number(m.burden.value.max)}
                </span>
              </div>
            )}
            {m.money.value.map((c) => (
              <span key={c.label} title={t(c.label)}>
                <Price amount={c.amount} icon={c.icon} />
                <span class="sr">{t(c.label)}</span>
              </span>
            ))}
          </div>
        </Leaf>
        <Leaf side="b">
          <div class="inventory-side">
            <div class="scroll">
              {item ? (
                <ItemDetail item={item} against={against}>
                  {preview && compareStats(m.totals.value, preview).some((s) => s.change) && (
                    <div class="inventory-totals">
                      <SectionHead>{t('item.compare')}</SectionHead>
                      <Stats lines={preview} against={m.totals.value} onlyChanges />
                    </div>
                  )}
                  {!preview && item.equipped && (
                    <div class="inventory-totals">
                      <SectionHead>{t('inventory.totals')}</SectionHead>
                      <Stats lines={m.totals.value} />
                    </div>
                  )}
                </ItemDetail>
              ) : (
                worn && <Empty icon={worn.icon}>{t(worn.label)}</Empty>
              )}
            </div>
            <Group class="equip" label={t('inventory.equipment')} style={`--slots:${m.equipment.value.length}`} data-nav-group>
              {m.equipment.value.map((s) => {
                const it = m.items.value.find((i) => i.id === s.item)
                return (
                  <Slot
                    key={s.id}
                    navId={`equip-${s.id}`}
                    item={it ? { id: it.id, icon: it.icon, label: `${t(s.label)}: ${t(it.name)}`, rarity: it.rarity } : null}
                    empty={{ icon: s.icon, label: `${t(s.label)}: ${t('common.empty')}` }}
                    current={slot === s.id || (!!it && it.id === item?.id)}
                    onFocus={() => setSlot(s.id)}
                    onPress={main}
                  />
                )
              })}
            </Group>
          </div>
          <DropKey onDrop={drop} />
        </Leaf>
      </Spread>
    </FieldPage>
  )
}
/** Dropping is rare and final, so it has a key but no place in the legend. */
function DropKey({ onDrop }: { onDrop: () => void }) {
  const ref = useAction('ui.drop', onDrop)
  return <span ref={ref as any} hidden />
}

sheet(
  'character',
  `
  .who { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 28u; align-items: center; }
  .level-badge { position: relative; isolation: isolate; display: grid; place-items: center; width: 132u; height: 132u; font: var(--weight-display) calc(70 * var(--t))/1 var(--font-display); }
  .level-badge::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--inset); }
  .who .meter { margin-block-start: 10u; }
  .attribute { position: relative; isolation: isolate; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 0 18u; align-items: center; width: 100%; min-height: 74u; padding: 6u 20u; transition: color var(--quick); }
  .attribute::before { content: ''; position: absolute; inset: 0; z-index: -1; opacity: 0; background: var(--accent); }
  .attribute:focus { color: var(--on-accent); }
  .attribute:focus::before { opacity: 1; }
  .attribute > .icon { width: 38u; height: 38u; }
  .attribute-value { display: flex; align-items: center; gap: 8u; font-size: var(--size-h3); }
  .attribute-value small { font-size: var(--size-small); }
  .attribute-bonus { color: var(--good); font-size: var(--size-small); }
  .attribute:focus .attribute-bonus { color: inherit; }
  .stat-columns .section-head { margin-block-start: 0; }
  .stat-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22u 48u; align-items: start; }
  &[data-size="compact"] .stat-columns { grid-template-columns: minmax(0, 1fr); }
  &[data-size="compact"] .level-badge { width: 84u; height: 84u; font-size: calc(44 * var(--t)); }
`,
)

export function CharacterScreen() {
  const ui = useUi()
  const { t, locale } = ui
  const m = ui.menus.character
  const [pending, setPending] = useState<Record<string, number>>({})
  const [shown, setShown] = useState<string | undefined>(m.attributes.value[0]?.id)
  const spent = Object.values(pending).reduce((a, b) => a + b, 0)
  const left = m.points.value - spent
  const a = m.attributes.value.find((x) => x.id === shown)
  const change = (id: string, by: number) => {
    const now = pending[id] ?? 0
    if ((by > 0 && left < by) || now + by < 0) return ui.sound('error')
    ui.sound('slide')
    setPending({ ...pending, [id]: now + by })
  }
  const accept = () => {
    for (const [id, n] of Object.entries(pending)) if (n) m.actions.raise(id, n)
    setPending({})
    ui.sound('levelup')
  }
  const xp = m.experience.value
  return (
    <FieldPage id="character" legend={spent ? [{ action: 'ui.alt', label: t('common.confirm'), onPress: accept }] : []}>
      <Spread>
        <Leaf side="a">
          <div class="who">
            <span class="level-badge" role="img" aria-label={t('character.level', { n: m.level.value })}>
              {locale.number(m.level.value)}
            </span>
            <div>
              <h2 class="h2">{t(m.name.value)}</h2>
              <p class="soft">{t(m.title.value)}</p>
              <Meter
                value={xp.value}
                max={xp.max}
                label={t('character.toNext', { n: locale.number(xp.max - xp.value) })}
                tone="experience"
              />
              <p class="small soft">{t('character.toNext', { n: locale.number(xp.max - xp.value) })}</p>
            </div>
          </div>
          <div class="scroll" data-nav-group>
            <SectionHead end={m.points.value > 0 && t('character.points', { count: left })}>{t('character.attributes')}</SectionHead>
            {m.attributes.value.map((x) => (
              <Attribute
                key={x.id}
                a={x}
                pending={pending[x.id] ?? 0}
                canAdd={left > 0}
                onFocus={() => setShown(x.id)}
                onChange={(by) => change(x.id, by)}
              />
            ))}
          </div>
          {spent > 0 && (
            <div class="actions">
              <Button primary navId="accept" onPress={accept} sound={null}>
                {t('common.confirm')}
              </Button>
              <Button navId="undo" onPress={() => setPending({})} sound="back">
                {t('common.cancel')}
              </Button>
            </div>
          )}
        </Leaf>
        <Leaf side="b">
          <div class="scroll">
            {a && (
              <>
                <SectionHead>{t(a.label)}</SectionHead>
                <p>{t(a.text)}</p>
                {a.next && (
                  <>
                    <p class="label soft" style="margin-block-start:calc(12*var(--u))">
                      {t('character.next')}
                    </p>
                    <Stats lines={a.next.map((s) => ({ ...s, show: s.show === 'percent' ? 'percent' : 'signed' }))} />
                  </>
                )}
              </>
            )}
            <div class="stat-columns" style="margin-block-start:calc(30*var(--u))">
              {m.stats.value.map((g) => (
                <section key={g.group}>
                  <SectionHead>{t(g.group)}</SectionHead>
                  <Stats lines={g.lines} />
                </section>
              ))}
            </div>
          </div>
        </Leaf>
      </Spread>
    </FieldPage>
  )
}

function Attribute({
  a,
  pending,
  canAdd,
  onFocus,
  onChange,
}: {
  a: { id: string; label: string; icon: string; value: number; bonus?: number }
  pending: number
  canAdd: boolean
  onFocus: () => void
  onChange: (by: number) => void
}) {
  const ui = useUi()
  const { t, locale } = ui
  const nav = (e: Event) => {
    const d = (e as CustomEvent<Dir>).detail
    if (d !== 'left' && d !== 'right') return
    e.preventDefault()
    onChange((d === 'right' ? 1 : -1) * (locale.rtl ? -1 : 1))
  }
  return (
    <div
      class="attribute"
      role="spinbutton"
      tabIndex={0}
      data-nav
      data-nav-id={`attribute-${a.id}`}
      aria-label={t(a.label)}
      aria-valuenow={a.value + pending}
      aria-valuemin={a.value}
      onFocus={onFocus}
      onClick={() => canAdd && onChange(1)}
      onKeyDown={(e) => (e.code === 'Enter' || e.code === 'Space') && onChange(1)}
      ref={(el) => {
        el?.addEventListener('gf-nav', nav)
        return () => el?.removeEventListener('gf-nav', nav)
      }}
    >
      <Icon name={a.icon} />
      <span class="h3">{t(a.label)}</span>
      <span class="attribute-value num">
        {(canAdd || pending > 0) && (
          <button
            type="button"
            class="choice-step"
            tabIndex={-1}
            aria-hidden="true"
            style={pending ? undefined : 'visibility:hidden'}
            onClick={(e) => {
              e.stopPropagation()
              onChange(-1)
            }}
          >
            <Icon name="minus" />
          </button>
        )}
        <b>{locale.number(a.value + pending)}</b>
        {a.bonus && <span class="attribute-bonus">{locale.signed(a.bonus)}</span>}
        {(canAdd || pending > 0) && (
          <span class="choice-step" style={canAdd ? undefined : 'visibility:hidden'}>
            <Icon name="plus" />
          </span>
        )}
      </span>
    </div>
  )
}
