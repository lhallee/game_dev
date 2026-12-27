import { useState } from 'preact/hooks'
import {
  Button,
  Empty,
  Icon,
  Leaf,
  Page,
  Row,
  SectionHead,
  Spread,
  Stepper,
  Tabs,
  useChoice,
  useGroups,
  useUi,
} from '../components/index.tsx'
import { ItemDetail, Price } from '../components/item.tsx'
import type { ItemView } from '../models/index.ts'
import { sheet } from '../sheet.ts'

sheet(
  'trade',
  `
  .keeper { display: grid; gap: 4u; padding-block-end: 6u; }
  .keeper blockquote { margin: 0; font-style: italic; font-size: var(--size-h3); line-height: 1.3; }
  .total { display: flex; align-items: baseline; gap: 14u; margin-inline-start: auto; font-size: var(--size-h3); }
  .purse { display: flex; align-items: center; gap: 12u; font-size: var(--size-h3); }
  .needs { display: grid; gap: 4u; }
  .needs li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 16u; align-items: center; padding-block: 5u; }
  .needs .icon { width: 34u; height: 34u; }
  .needs [data-short] { color: var(--bad); }
`,
)

export function ShopScreen() {
  const ui = useUi()
  const { t } = ui
  const m = ui.menus.shop
  const [side, setSide] = useState<'buy' | 'sell'>('buy')
  const [count, setCount] = useState(1)
  const list: (ItemView & { price: number; stock?: number })[] = side === 'buy' ? m.stock.value : m.goods.value
  const choice = useChoice(list)
  const item = choice.item
  const purse = m.money.value
  const have = side === 'buy' ? (item?.stock ?? 99) : (item?.count ?? 1)
  const most = item ? Math.max(1, side === 'buy' ? Math.min(have, Math.floor(purse.amount / Math.max(1, item.price))) : have) : 1
  const n = Math.min(count, most)
  const poor = side === 'buy' && !!item && item.price > purse.amount
  const place = ui.menus.inventory.equipment.value.find((s) => s.id === item?.slot)
  const against = ui.menus.inventory.items.value.find((i) => i.id === place?.item)
  const deal = () => {
    if (!item || poor) return ui.sound('error')
    m.actions[side](item.id, n)
    ui.sound('purchase')
    setCount(1)
  }
  return (
    <Page
      title={t(m.name.value || 'shop.title')}
      class="page-shop"
      aside={
        <span class="purse" title={t(purse.label)}>
          <Price amount={purse.amount} icon={purse.icon} />
          <span class="sr">{t(purse.label)}</span>
        </span>
      }
      legend={item ? [{ action: 'ui.confirm', label: t(`shop.${side}`), onPress: deal }] : []}
    >
      <Spread>
        <Leaf side="a">
          <Tabs
            label={t('shop.title')}
            value={side}
            onChange={(s) => {
              setSide(s as 'buy' | 'sell')
              setCount(1)
            }}
            items={[
              { id: 'buy', label: t('shop.buy') },
              { id: 'sell', label: t('shop.sell') },
            ]}
          />
          <div class="scroll" data-nav-group>
            {list.map((i) => (
              <Row
                key={i.id}
                id={`goods-${i.id}`}
                icon={i.icon}
                tint={`var(--rarity-${i.rarity})`}
                title={t(i.name)}
                sub={
                  i.stock && i.stock > 1
                    ? t('shop.stock', { n: i.stock })
                    : side === 'sell' && (i.count ?? 1) > 1
                      ? `×${i.count}`
                      : undefined
                }
                end={<Price amount={i.price} icon={purse.icon} poor={side === 'buy' && i.price > purse.amount} />}
                current={i.id === item?.id}
                sound={false}
                onFocus={() => {
                  choice.set(i.id)
                  setCount(1)
                }}
                onPress={deal}
              />
            ))}
            {list.length === 0 && <Empty icon="coin">{t('shop.nothing')}</Empty>}
          </div>
        </Leaf>
        <Leaf side="b">
          {m.keeper.value && (
            <div class="keeper">
              <blockquote>{t(m.keeper.value.line)}</blockquote>
              <p class="label soft">{t(m.keeper.value.name)}</p>
            </div>
          )}
          <div class="scroll">{item && <ItemDetail item={item} against={side === 'buy' ? against : null} />}</div>
          {item && (
            <div class="actions">
              {most > 1 && <Stepper label={t('shop.amount')} value={n} min={1} max={most} onChange={setCount} />}
              <Button primary navId="deal" disabled={poor} onPress={deal} sound={null}>
                {t(`shop.${side}`)}
              </Button>
              <span class="total">
                {poor ? <span class="bad small">{t('shop.poor')}</span> : <span class="label soft">{t('shop.total')}</span>}
                <Price amount={item.price * n} icon={purse.icon} poor={poor} />
              </span>
            </div>
          )}
        </Leaf>
      </Spread>
    </Page>
  )
}

export function CraftScreen() {
  const ui = useUi()
  const { t, locale } = ui
  const m = ui.menus.craft
  const [count, setCount] = useState(1)
  const groups = useGroups(m.recipes.value, (r) => r.category)
  const choice = useChoice(groups.flatMap(([, g]) => g))
  const r = choice.item
  const n = r ? Math.max(1, Math.min(count, r.possible)) : 1
  const make = () => {
    if (!r?.possible) return ui.sound('error')
    m.actions.craft(r.id, n)
    ui.sound('craft')
    setCount(1)
  }
  return (
    <Page
      title={t(m.station.value || 'craft.title')}
      class="page-craft"
      legend={r?.possible ? [{ action: 'ui.confirm', label: t('craft.make') }] : []}
    >
      <Spread>
        <Leaf side="a">
          <div class="scroll" data-nav-group>
            {groups.map(([category, list]) => (
              <section key={category} aria-label={t(category)}>
                <SectionHead>{t(category)}</SectionHead>
                {list.map((x) => (
                  <Row
                    key={x.id}
                    id={`recipe-${x.id}`}
                    icon={x.result.icon}
                    tint={`var(--rarity-${x.result.rarity})`}
                    title={t(x.result.name)}
                    sub={x.possible ? t('craft.possible', { n: locale.number(x.possible) }) : t('craft.impossible')}
                    dim={!x.possible}
                    fresh={x.fresh}
                    current={x.id === r?.id}
                    onFocus={() => {
                      choice.set(x.id)
                      setCount(1)
                    }}
                    onPress={() => ui.nav?.focus(document.querySelector<HTMLElement>('[data-nav-id="make"]'))}
                  />
                ))}
              </section>
            ))}
          </div>
        </Leaf>
        <Leaf side="b">
          {r && (
            <>
              <div class="scroll">
                <ItemDetail item={r.result}>
                  <SectionHead>{t('craft.needs')}</SectionHead>
                  <ul class="needs">
                    {r.ingredients.map((g) => (
                      <li key={g.name}>
                        <Icon name={g.icon} />
                        <span>{t(g.name)}</span>
                        <span class="num" data-short={g.have < g.need * n ? '' : undefined}>
                          {t('craft.have', { have: locale.number(g.have), need: locale.number(g.need * n) })}
                        </span>
                      </li>
                    ))}
                  </ul>
                </ItemDetail>
              </div>
              <div class="actions">
                {r.possible > 1 && <Stepper label={t('shop.amount')} value={n} min={1} max={r.possible} onChange={setCount} />}
                <Button primary hold={0.7} navId="make" disabled={!r.possible} onPress={make} sound={null}>
                  {t('craft.make')}
                </Button>
              </div>
            </>
          )}
        </Leaf>
      </Spread>
    </Page>
  )
}
