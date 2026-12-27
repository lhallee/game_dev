import { Combatant } from '@gf/combat'
import { type Element, type EventName, type Game, Player, Transform } from '@gf/core'
import { Caster, castTime, SpellHand } from '@gf/magic'
import { type Character, grantsOf, type ItemDef, type ItemStack, isModifier, itemName, rarityOf, worthOf } from '@gf/rpg'
import type { AttributeView, CodexEntry, ItemView, QuestView, SkillNode, SpellView, StatLine } from '@gf/ui'
import { batch } from '@preact/signals'
import { iconForKind } from './hud.ts'

/**
 * Fills the menus from the game's systems and connects their buttons.
 *
 * A menu is only brought up to date while it's open, so a fight never pays for
 * a journal nobody is looking at.
 */
export function bindMenus(game: Game): () => void {
  const { events } = game
  const ui = game.service('ui')
  const { menus } = ui
  const story = game.maybe('story')
  const rpg = game.maybe('rpg')
  const magic = game.maybe('magic')
  const offs: (() => void)[] = []

  /** What each screen shows, and the events that make it out of date. */
  const pages: Record<string, { fill: () => void; when: EventName[] }> = {}
  const open = new Set<string>()
  offs.push(
    events.on('ui:open', ({ screen }) => {
      const page = pages[screen]
      if (!page) return
      open.add(screen)
      batch(page.fill)
    }),
    events.on('ui:close', ({ screen }) => void open.delete(screen)),
  )
  const page = (id: string, when: EventName[], fill: () => void) => {
    pages[id] = { fill, when }
    for (const name of when) {
      offs.push(
        events.on(name, () => {
          if (open.has(id)) batch(fill)
        }),
      )
    }
  }
  const refill = (id: string) => {
    if (open.has(id)) batch(pages[id].fill)
  }

  const me = () => game.world.first(Player, Transform)
  const sayNo = (because: string | null) => {
    if (!because) return
    ui.sound('error')
    ui.hud.toast.emit({ icon: 'lock', title: because, tone: 'bad', seconds: 2 })
  }

  if (story && rpg) {
    const { content } = story
    const { hero } = rpg
    const say = (key: string, text: string) => story.say(key, text)
    const defOf = (id: string): ItemDef => content.get('item', id)

    // --- one stat, one item ---

    const line = (id: string, value: number): StatLine => {
      const s = rpg.stats[id]
      return {
        id,
        label: s ? say(`stat.${id}.name`, s.name) : id,
        value: s?.as === 'percent' ? Math.round(value * 100) : Math.round(value * 10) / 10,
        show: s?.as === 'percent' ? 'percent' : s?.as === 'seconds' ? 'seconds' : 'number',
      }
    }
    /** What a piece gives, split into numbers that can be compared and lines that can't. */
    const givesOf = (s: Pick<ItemStack, 'item' | 'make'>) => {
      const stats = new Map<string, StatLine>()
      const effects: string[] = []
      for (const g of grantsOf(content, s)) {
        if (isModifier(g)) {
          const def = rpg.stats[g.stat]
          const name = def ? say(`stat.${g.stat}.name`, def.name) : g.stat
          if ('add' in g) {
            const l = stats.get(g.stat) ?? { ...line(g.stat, 0), value: 0 }
            l.value = Math.round((l.value + g.add * (def?.as === 'percent' ? 100 : 1)) * 10) / 10
            stats.set(g.stat, l)
          } else if ('percent' in g) effects.push(`${g.percent > 0 ? '+' : ''}${g.percent}% ${name}`)
          else if ('times' in g) effects.push(`${name} ×${g.times}`)
        } else if ('unlock' in g) {
          const id = String(g.id)
          effects.push(ui.t('item.teaches', { name: (g.unlock === 'spell' && magic?.book.get(id)?.name) || id }))
        }
      }
      return { stats: [...stats.values()], effects }
    }
    const viewItem = (s: ItemStack, id: string, equipped = false): ItemView => {
      const d = defOf(s.item)
      const { stats, effects } = givesOf(s)
      return {
        id,
        name: itemName(content, s, say),
        icon: d.icon ?? iconForKind(d.kind),
        kind: d.kind,
        rarity: rarityOf(d, s.make).rank,
        count: s.count > 1 ? s.count : undefined,
        summary: d.use ? story.rewards(d.use).join(', ') || undefined : undefined,
        text: d.about ? say(`item.${d.id}.about`, d.about) : undefined,
        stats: stats.length ? stats : undefined,
        effects: effects.length ? effects : undefined,
        value: d.value ? worthOf(content, s) : undefined,
        weight: d.weight,
        slot: d.slot,
        equipped,
        fresh: s.fresh,
        favorite: s.kept,
        locked: d.slot ? (hero.equipment.whyNot(s.item) ?? undefined) : undefined,
      }
    }
    const money = () =>
      content
        .all('currency')
        .map((c) => ({ icon: c.icon ?? 'coin', label: story.nameOf(c.id, 'currency'), amount: hero.wallet.count(c.id) }))

    // --- inventory ---

    const uidOf = (id: string) => Number(id.replace(/^\w+:/, ''))
    const totals = (c: Character) =>
      Object.entries(rpg.stats)
        .filter(([, d]) => d.group && d.group !== 'travel')
        .map(([id]) => line(id, c.sheet.get(id)))
    page('inventory', ['story:item', 'rpg:equip', 'rpg:money', 'rpg:stats', 'rpg:use', 'rpg:worked'], () => {
      const m = menus.inventory
      const worn = hero.equipment.all()
      m.items.value = [
        ...worn.map(({ slot, stack }) => viewItem(stack, `worn:${slot}`, true)),
        ...hero.inventory.stacks.map((s) => viewItem(s, `bag:${s.uid}`)),
      ]
      m.equipment.value = hero.equipment.slots.map((slot) => ({
        id: slot,
        label: `slot.${slot}`,
        icon: slotIcons[slot] ?? 'ring',
        item: hero.equipment.get(slot) ? `worn:${slot}` : null,
      }))
      m.totals.value = totals(hero)
      m.money.value = money()
      m.burden.value = hero.inventory.burden
      const kinds = new Set(m.items.value.map((i) => i.kind))
      m.kinds.value = [
        'all',
        ...['weapon', 'armor', 'trinket', 'consumable', 'material', 'gem', 'book', 'tool', 'key'].filter((k) => kinds.has(k)),
      ]
    })
    Object.assign(menus.inventory.actions, {
      equip(id: string) {
        const s = hero.inventory.find(uidOf(id))
        if (s && !hero.equipment.equip(s.uid)) sayNo(hero.equipment.whyNot(s.item) ?? ui.t('toast.full'))
      },
      unequip(slot: string) {
        if (!hero.equipment.unequip(slot)) sayNo(ui.t('toast.full'))
      },
      use(id: string) {
        const uid = uidOf(id)
        const no = hero.whyNotUse(uid)
        if (no) sayNo(no)
        else hero.use(uid)
        refill('inventory')
      },
      drop(id: string) {
        const s = hero.inventory.find(uidOf(id))
        if (s) hero.inventory.takeStack(s.uid)
        refill('inventory')
      },
      move(id: string, before: string | null) {
        hero.inventory.move(uidOf(id), { before: before === null ? null : uidOf(before) })
        refill('inventory')
      },
      favorite(id: string) {
        const s = hero.inventory.find(uidOf(id))
        if (s) s.kept = !s.kept
        refill('inventory')
      },
      seen(id: string) {
        const s = hero.inventory.find(uidOf(id))
        if (s) s.fresh = false
      },
      preview(id: string): StatLine[] | null {
        const s = hero.inventory.find(uidOf(id))
        if (!s || !defOf(s.item).slot) return null
        const changes = new Map(hero.equipment.compare(s).map((c) => [c.stat, c.to]))
        return totals(hero).map((l) => (changes.has(l.id) ? line(l.id, changes.get(l.id) as number) : l))
      },
    })

    // --- character ---

    page('character', ['rpg:stats', 'rpg:level', 'rpg:xp', 'rpg:equip'], () => {
      const c = menus.character
      c.name.value = story.playerName
      c.level.value = hero.level
      c.experience.value = { value: Math.round(hero.levels.xp), max: Math.round(hero.levels.needed) }
      c.points.value = hero.skills.points
      const groups = new Map<string, StatLine[]>()
      const own: AttributeView[] = []
      for (const [id, d] of Object.entries(rpg.stats)) {
        if (!d.group) {
          const now = hero.sheet.get(id)
          own.push({
            id,
            label: say(`stat.${id}.name`, d.name),
            icon: 'star',
            value: Math.round(now),
            bonus: Math.round(now - d.base) || undefined,
            text: d.about ? say(`stat.${id}.about`, d.about) : '',
          })
          continue
        }
        const list = groups.get(d.group) ?? []
        list.push(line(id, hero.sheet.get(id)))
        groups.set(d.group, list)
      }
      c.attributes.value = own
      c.stats.value = [...groups].map(([group, lines]) => ({ group: `stat.group.${group}`, lines }))
    })

    // --- skills ---

    page('skills', ['rpg:level', 'rpg:stats', 'rpg:unlock'], () => {
      const m = menus.skills
      m.points.value = hero.skills.points
      m.trees.value = content.all('skillTree').map((t) => ({
        id: t.id,
        name: say(`skillTree.${t.id}.name`, t.name),
        icon: 'star',
        nodes: hero.skills.view(t.id).map(
          (n): SkillNode => ({
            id: `${t.id}/${n.id}`,
            name: n.name,
            icon: n.icon ?? 'star',
            text: n.because && n.state !== 'owned' && n.state !== 'full' ? `${n.about}\n${n.because}` : n.about,
            x: n.x,
            y: n.y,
            requires: n.after.map((a) => `${t.id}/${a}`),
            rank: n.rank,
            maxRank: n.ranks,
            cost: n.cost,
            state: n.state === 'full' || n.state === 'owned' ? 'owned' : n.state === 'available' ? 'available' : 'locked',
            major: n.major,
          }),
        ),
      }))
    })
    Object.assign(menus.skills.actions, {
      unlock(node: string) {
        const [tree, id] = node.split('/')
        if (!hero.skills.learn(tree, id)) sayNo(hero.skills.whyNot(tree, id))
        refill('skills')
      },
      refund() {
        hero.skills.respec()
        refill('skills')
      },
    })

    // --- shop ---

    const shopPage = () => {
      const id = rpg.shop
      if (id === null) return
      const m = menus.shop
      const def = content.get('shop', id)
      const currency = rpg.shops.currencyOf(id)
      const coin = content.find('currency', currency)
      m.name.value = say(`shop.${id}.name`, def.name)
      const keeper = def.keeper ? (typeof def.keeper === 'string' ? def.keeper : def.keeper.id) : null
      m.keeper.value = keeper ? { name: story.nameOf(keeper, 'person'), line: '' } : null
      m.money.value = { icon: coin?.icon ?? 'coin', label: story.nameOf(currency, 'currency'), amount: hero.wallet.count(currency) }
      m.stock.value = rpg.shops
        .stock(id, hero)
        .filter((l) => l.left !== 0)
        .map((l) => ({
          ...viewItem({ uid: -1 - l.index, item: l.item, count: 1 }, `buy:${l.index}`),
          price: l.price,
          stock: l.left ?? undefined,
        }))
      m.goods.value = hero.inventory.stacks
        .filter((s) => !s.kept && rpg.shops.priceToSell(id, s) > 0)
        .map((s) => ({ ...viewItem(s, `bag:${s.uid}`), price: rpg.shops.priceToSell(id, s) }))
    }
    page('shop', ['rpg:trade', 'rpg:money', 'story:item'], shopPage)
    offs.push(
      events.on('rpg:shop', ({ open: opened }) => {
        if (!opened) ui.screens.close('shop')
        else void ui.screens.open('shop').then(() => rpg.closeShop())
      }),
    )
    Object.assign(menus.shop.actions, {
      buy(id: string, count: number) {
        if (rpg.shop === null) return
        const r = rpg.shops.buy(rpg.shop, uidOf(id), hero, count)
        if (!r.ok) sayNo(r.because)
      },
      sell(id: string, count: number) {
        if (rpg.shop === null) return
        const r = rpg.shops.sell(rpg.shop, uidOf(id), hero, count)
        if (!r.ok) sayNo(r.because)
      },
    })

    // --- crafting ---

    page('craft', ['rpg:craft', 'rpg:recipe', 'story:item', 'rpg:money'], () => {
      const m = menus.craft
      const station = m.station.value || undefined
      m.recipes.value = rpg.crafting.list(hero, station).map((r) => ({
        id: r.id,
        result: viewItem({ uid: 0, item: r.makes, count: r.count }, r.makes),
        ingredients: r.parts.map((p) => ({
          icon: content.find('item', p.id)?.icon ?? iconForKind(content.find('item', p.id)?.kind ?? 'material'),
          name: p.name,
          have: p.have,
          need: p.need,
        })),
        possible: r.because ? 0 : Math.min(...r.parts.map((p) => Math.floor(p.have / p.need))),
        category: defOf(r.makes).kind,
      }))
    })
    Object.assign(menus.craft.actions, {
      craft(id: string, count: number) {
        const r = rpg.crafting.craft(id, hero, { station: menus.craft.station.value || undefined, count })
        if (!r.ok) sayNo(r.because)
      },
    })
  }

  // --- spellbook ---

  if (magic) {
    const slotCount = 8
    page('spellbook', ['rpg:unlock', 'rpg:level'], () => {
      const e = me()
      const m = menus.spellbook
      const known = new Set(e === undefined ? [] : (game.world.get(e, Caster)?.spells ?? []))
      m.spells.value = [...magic.book.values()]
        .sort((a, b) => a.tier - b.tier || a.element.localeCompare(b.element))
        .map(
          (s): SpellView => ({
            id: s.id,
            name: s.name,
            icon: s.element,
            element: s.element as Element,
            text: s.about,
            use: `cast.${s.style.kind}`,
            cost: s.cost.mana ?? 0,
            cooldown: s.cost.cooldown ?? 0,
            stats: [{ id: 'cast', label: 'spell.castTime', value: Math.round(castTime(s) * 10) / 10, better: 'lower', show: 'seconds' }],
            known: known.has(s.id),
            tier: s.tier,
          }),
        )
      const hand = e === undefined ? undefined : game.world.get(e, SpellHand)
      m.loadout.value = Array.from({ length: slotCount }, (_, i) => hand?.slots[i] || null)
      m.slotActions.value = Array.from({ length: slotCount }, (_, i) => `spell${i + 1}`)
    })
    Object.assign(menus.spellbook.actions, {
      assign(slot: number, spell: string | null) {
        const e = me()
        const hand = e === undefined ? undefined : game.world.get(e, SpellHand)
        if (!hand) return
        const was = spell ? hand.slots.indexOf(spell) : -1
        while (hand.slots.length <= slot) hand.slots.push('')
        // Putting a spell where another one is swaps the two.
        if (was >= 0) hand.slots[was] = hand.slots[slot]
        hand.slots[slot] = spell ?? ''
        refill('spellbook')
      },
    })
  }

  // --- journal and codex ---

  if (story) {
    const fresh = new Set<string>()
    offs.push(
      events.on('story:quest', ({ quest, change }) => {
        if (change === 'started' || change === 'stage') fresh.add(quest)
      }),
    )
    page('journal', ['story:quest'], () => {
      menus.quests.quests.value = story.content
        .all('quest')
        .map((q) => ({ def: q, view: story.quests.view(q.id) }))
        .filter(({ view }) => view.state === 'active' || view.state === 'done' || view.state === 'failed')
        .map(({ def, view }): QuestView => {
          const giver = def.giver ? (typeof def.giver === 'string' ? def.giver : def.giver.id) : null
          const outcome = view.outcome ? def.outcomes[view.outcome] : undefined
          return {
            id: view.id,
            title: view.name,
            kind: view.kind === 'main' ? 'main' : view.kind === 'hunt' || view.kind === 'errand' ? 'contract' : 'side',
            state: view.state as 'active' | 'done' | 'failed',
            entries: view.journal.map((j) => j.text),
            steps: view.objectives.map((o) => ({
              id: o.id,
              text: o.text,
              done: o.done,
              optional: o.optional || undefined,
              count: o.need > 1 ? o.have : undefined,
              total: o.need > 1 ? o.need : undefined,
            })),
            giver: giver ? story.nameOf(giver, 'person') : undefined,
            rewards: outcome ? story.rewards(outcome.rewards).map((label) => ({ icon: 'gem', label })) : undefined,
            tracked: view.tracked,
            fresh: fresh.has(view.id),
          }
        })
        .sort((a, b) => Number(b.tracked ?? false) - Number(a.tracked ?? false) || order(a) - order(b))
    })
    const order = (q: QuestView) => (q.state === 'active' ? 0 : 10) + (q.kind === 'main' ? 0 : 1)
    Object.assign(menus.quests.actions, {
      track(id: string) {
        story.quests.tracked = story.quests.tracked === id ? null : id
        refill('journal')
      },
      showOnMap(id: string) {
        const spot = story.quests.markers('all').find((m) => m.quest === id)
        void ui.screens.open('map', spot ? { focus: { x: spot.x, z: spot.z } } : {})
      },
      seen: (id: string) => void fresh.delete(id),
    })

    page('codex', ['story:codex'], () => {
      const known = new Map(story.journal.entries().map((e) => [e.id, e]))
      const all = story.content.all('codex')
      menus.codex.entries.value = all.map((c): CodexEntry => {
        const e = known.get(c.id)
        return {
          id: c.id,
          category: c.category,
          title: e?.title ?? '???',
          icon: 'book',
          text: e?.paragraphs ?? [],
          known: !!e,
          fresh: e?.unread,
        }
      })
      menus.codex.categories.value = [...new Set(all.map((c) => c.category))].map((id) => ({ id, label: id, icon: 'book' }))
    })
    Object.assign(menus.codex.actions, { seen: (id: string) => story.journal.read(id) })
  }

  return () => {
    for (const off of offs) off()
  }
}

const slotIcons: Record<string, string> = {
  main: 'sword',
  off: 'shield',
  head: 'helmet',
  body: 'armor',
  hands: 'gloves',
  feet: 'boots',
  neck: 'amulet',
}

/** The player's health as a share, or 1 when there is no player. */
export function healthShare(game: Game): number {
  const e = game.world.first(Player, Combatant)
  if (e === undefined) return 1
  const c = game.world.need(e, Combatant)
  return c.hp / c.maxHp
}
