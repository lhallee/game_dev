import { useEffect, useRef, useState } from 'preact/hooks'
import {
  Button,
  Glyph,
  Icon,
  Leaf,
  Rich,
  Row,
  Rule,
  SectionHead,
  Spread,
  useChoice,
  useFrame,
  useGroups,
  useUi,
} from '../components/index.tsx'
import { Stats } from '../components/item.tsx'
import { Seal } from '../components/sigil.tsx'
import { sheet } from '../sheet.ts'
import { FieldPage } from './field.tsx'

sheet(
  'spellbook',
  `
  .spell { position: relative; display: flex; flex-direction: column; gap: 14u; min-height: 0; flex: 1; }
  .leaf-spell { overflow: hidden; }
  .spell-seal { position: absolute; z-index: -1; width: 560u; height: 560u; inset-block-start: 90u; inset-inline-end: -250u; color: var(--el); opacity: 0.22; pointer-events: none; }
  .spell-head { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 24u; align-items: center; }
  .spell-cost { display: flex; gap: 30u; }
  .spell-cost b { font-size: var(--size-h2); font-weight: var(--weight-number); margin-inline-end: 0.25em; }
  .loadout { display: flex; gap: 20u; align-items: flex-start; }
  .loadout-slot { display: grid; justify-items: center; gap: 8u; }
  .loadout-slot > button { position: relative; isolation: isolate; display: grid; place-items: center; width: 98u; height: 98u; color: var(--el, var(--ink-soft)); transition: scale var(--quick) var(--ease); }
  .loadout-slot > button::before { content: ''; position: absolute; inset: 0; z-index: -1; border-radius: 50%; background: var(--inset); }
  .loadout-slot > button .icon { width: 54u; height: 54u; }
  .loadout-slot > button:focus { scale: 1.12; }
  .loadout-slot > button:focus::before { box-shadow: 0 0 0 5u var(--accent); }
  .loadout[data-choosing] .loadout-slot > button::before { animation: gf-pulse 1.4s infinite; }
  &[data-size="compact"] .loadout { gap: 12u; }
  &[data-size="compact"] .loadout-slot > button { width: 68u; height: 68u; }
  &[data-size="compact"] .loadout-slot > button .icon { width: 38u; height: 38u; }
  &[data-size="compact"] .spell-seal { width: 320u; height: 320u; }
`,
)

/**
 * Choose a spell, then a slot. On a keyboard, pressing a slot's own key while
 * a spell is chosen puts it there straight away.
 */
export function SpellbookScreen() {
  const ui = useUi()
  const { t, locale } = ui
  const m = ui.menus.spellbook
  const groups = useGroups(m.spells.value, (s) => s.element)
  const choice = useChoice(groups.flatMap(([, g]) => g))
  const spell = choice.item
  const [choosing, setChoosing] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  const assign = (slot: number) => {
    if (!spell?.known) return ui.sound('error')
    m.actions.assign(slot, spell.id)
    ui.sound('equip')
    if (choosing) {
      setChoosing(false)
      ui.nav?.focus(root.current?.querySelector<HTMLElement>(`[data-nav-id="spell-${spell.id}"]`))
    }
  }
  const begin = () => {
    if (!spell?.known) return ui.sound('error')
    setChoosing(true)
  }
  useEffect(() => {
    if (choosing) ui.nav?.focus(root.current?.querySelector<HTMLElement>('.loadout button'))
  }, [choosing])
  useFrame(() => {
    if (ui.device.peek() !== 'keyboard') return
    m.slotActions.peek().forEach((a, i) => {
      const s = ui.game.input.state(a)
      if (!s.justPressed || s.consumed || i >= m.loadout.peek().length) return
      s.consumed = true
      assign(i)
    })
  })
  return (
    <FieldPage id="spellbook" legend={spell?.known ? [{ action: 'ui.confirm', label: t('common.select'), onPress: begin }] : []}>
      <div ref={root}>
        <Spread>
          <Leaf side="a">
            <div class="scroll" data-nav-group>
              {groups.map(([element, list]) => (
                <section key={element} aria-label={t(`element.${element}`)}>
                  <SectionHead>{t(`element.${element}`)}</SectionHead>
                  {list.map((s) => (
                    <Row
                      key={s.id}
                      id={`spell-${s.id}`}
                      icon={s.known ? s.icon : 'question'}
                      tint={s.known ? `var(--el-${s.element})` : undefined}
                      title={t(s.name)}
                      end={
                        s.known &&
                        (m.loadout.value.includes(s.id) ? (
                          <Icon name="check" label={t('item.equipped')} />
                        ) : (
                          <span class="num">{locale.number(s.cost)}</span>
                        ))
                      }
                      current={s.id === spell?.id}
                      dim={!s.known}
                      onFocus={() => {
                        choice.set(s.id)
                        setChoosing(false)
                      }}
                      onPress={begin}
                    />
                  ))}
                </section>
              ))}
            </div>
          </Leaf>
          <Leaf side="b" class="leaf-spell">
            {spell && (
              <div class="spell" style={`--el:var(--el-${spell.element})`}>
                <Seal key={spell.id} seed={spell.id} draw class="spell-seal" />
                <header class="spell-head">
                  <span class="medallion" style={`--rarity:var(--el-${spell.element})`}>
                    <Icon name={spell.known ? spell.icon : 'question'} />
                  </span>
                  <div>
                    <h2 class="h2">{t(spell.name)}</h2>
                    <p class="label" style="color:var(--el)">
                      {t(`element.${spell.element}`)}
                      {spell.tier ? ` · ${t('spells.tier', { n: locale.number(spell.tier) })}` : ''}
                    </p>
                  </div>
                </header>
                <Rule />
                <div class="scroll" style="flex:1">
                  {spell.known ? (
                    <div class="detail">
                      <p>
                        <Rich text={t(spell.text)} />
                      </p>
                      {spell.use && (
                        <p class="soft">
                          <Rich text={t(spell.use)} />
                        </p>
                      )}
                      <p class="spell-cost">
                        <span>
                          <b class="num">{locale.number(spell.cost)}</b>
                          <span class="soft">{t('spells.cost')}</span>
                        </span>
                        <span>
                          <b class="num">{t('unit.seconds', { n: locale.number(spell.cooldown, 1) })}</b>
                          <span class="soft">{t('spells.cooldown')}</span>
                        </span>
                      </p>
                      {spell.stats && <Stats lines={spell.stats} />}
                    </div>
                  ) : (
                    <div class="detail">
                      <p class="label soft">{t('spells.unknown')}</p>
                      {spell.hint && <p class="lore">{t(spell.hint)}</p>}
                    </div>
                  )}
                </div>
              </div>
            )}
            <div>
              <SectionHead>
                {choosing && spell ? <Rich text={t('spells.assignHelp', { name: t(spell.name) })} /> : t('spells.loadout')}
              </SectionHead>
              <div class="loadout" data-choosing={choosing ? '' : undefined} data-nav-group>
                {m.loadout.value.map((id, i) => {
                  const s = m.spells.value.find((x) => x.id === id)
                  return (
                    // A slot is its position
                    <div class="loadout-slot" key={i}>
                      <button
                        type="button"
                        data-nav-id={`loadout-${i}`}
                        aria-label={`${t('spells.slot', { n: i + 1 })}: ${s ? t(s.name) : t('common.empty')}`}
                        data-tip={s ? t(s.name) : undefined}
                        style={s ? `--el:var(--el-${s.element})` : undefined}
                        onClick={() => (choosing ? assign(i) : s && choice.set(s.id))}
                      >
                        <Icon name={s?.icon ?? 'plus'} />
                      </button>
                      <Glyph action={m.slotActions.value[i] ?? `spell${i + 1}`} />
                    </div>
                  )
                })}
                {choosing && (
                  <Button navId="cancel" onPress={() => setChoosing(false)} sound="back">
                    {t('common.cancel')}
                  </Button>
                )}
              </div>
            </div>
          </Leaf>
        </Spread>
      </div>
    </FieldPage>
  )
}
