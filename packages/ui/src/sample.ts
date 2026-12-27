import { type Element, fbm2, Rng, ridged2, smoothstep } from '@gf/core'
import type { AbilitySlot, ItemView, MapTerrain, StatLine } from './models/index.ts'
import type { UiService } from './service.ts'

/**
 * A made-up game, for demos and tests: every model filled in, with actions
 * that work in memory. Nothing in the package depends on it.
 *
 *   import { fillSample } from '@gf/ui/sample'
 *   fillSample(game.service('ui'))
 */
export interface SampleOptions {
  /** Applied to every piece of sample text. Tests use it to tell game content from interface text. */
  mark?: (text: string) => string
}

const WORLD = 4096

/** An invented coast: one long island, a spine of hills, and a river. */
export const sampleHeight = (x: number, z: number) => {
  const u = x / WORLD
  const v = z / WORLD
  const bend = Math.sin(v * 5.2 + 0.6) * 0.09 + fbm2(v * 2.1, 3.7, { octaves: 3 }) * 0.08
  const across = Math.abs(u - bend) / (0.27 + 0.08 * Math.sin(v * 7 + 2))
  const along = Math.max(0, Math.abs(v) - 0.33) / 0.12
  const coast = 1 - across - along * along + fbm2(u * 9, v * 9, { octaves: 5, seed: 4 }) * 0.42
  const isle = 0.5 - Math.hypot(u - 0.36, v + 0.26) * 7 + fbm2(u * 14, v * 14, { octaves: 4, seed: 9 }) * 0.4
  const land = Math.max(coast, isle)
  const hills = ridged2(u * 5.5, v * 5.5, { octaves: 5, seed: 2 }) ** 1.4
  return land < 0 ? land * 90 : smoothstep(0, 0.5, land) * (30 + hills * 420 * smoothstep(0.15, 0.7, coast)) + land * 26
}
export const sampleTerrain: MapTerrain = (x, z, size, cells) => {
  const n = cells + 1
  const heights = new Float32Array(n * n)
  const water = new Float32Array(n * n)
  const trees = new Float32Array(n * n)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const wx = x + (i / cells) * size
      const wz = z + (j / cells) * size
      const h = sampleHeight(wx, wz)
      const k = j * n + i
      heights[k] = h
      water[k] = h < 0 ? 1 : 0
      const damp = fbm2(wx / 520, wz / 520, { octaves: 4, seed: 21 })
      trees[k] = h > 14 && h < 210 ? smoothstep(0.02, 0.3, damp) : 0
    }
  return { cells, heights, water, trees }
}

const st = (id: string, label: string, value: number, more: Partial<StatLine> = {}): StatLine => ({ id, label, value, ...more })

export function fillSample(ui: UiService, o: SampleOptions = {}) {
  const m = o.mark ?? ((s: string) => s)
  const { menus, hud, map } = ui
  const { t } = ui
  const power = (n: number) => st('power', 'stat.power', n)
  const armor = (n: number) => st('armor', 'stat.armor', n)
  const weight = (n: number) => st('weight', 'stat.weight', n, { better: 'lower' })
  const crit = (n: number) => st('crit', 'stat.crit', n, { show: 'percent' })
  const speed = (n: number) => st('speed', 'stat.speed', n)

  // --- title, saves, new game ---
  menus.title.title.value = m('Saltmere')
  menus.title.tagline.value = m('Every tide brings something back.')
  menus.title.version.value = m('0.4.1')
  menus.title.seal.value = 'saltmere'
  menus.title.resume.value = { chapter: m('The Drowned Bell'), place: m('Harrow Reach') }
  menus.title.actions.resume = () => ui.screens.closeAll()
  menus.newGame.name.value = ''
  menus.newGame.difficulties.value = [
    {
      id: 'story',
      name: 'difficulty.story',
      text: 'difficulty.story.text',
      facts: [
        { label: 'difficulty.enemies', value: 'difficulty.gentle' },
        { label: 'difficulty.supplies', value: 'difficulty.plenty' },
        { label: 'difficulty.death', value: 'difficulty.kind' },
      ],
    },
    {
      id: 'standard',
      name: 'difficulty.standard',
      text: 'difficulty.standard.text',
      facts: [
        { label: 'difficulty.enemies', value: 'difficulty.fair' },
        { label: 'difficulty.supplies', value: 'difficulty.enough' },
        { label: 'difficulty.death', value: 'difficulty.camp' },
      ],
    },
    {
      id: 'hard',
      name: 'difficulty.hard',
      text: 'difficulty.hard.text',
      facts: [
        { label: 'difficulty.enemies', value: 'difficulty.fierce' },
        { label: 'difficulty.supplies', value: 'difficulty.scarce' },
        { label: 'difficulty.death', value: 'difficulty.camp' },
      ],
    },
    {
      id: 'legend',
      name: 'difficulty.legend',
      text: 'difficulty.legend.text',
      facts: [
        { label: 'difficulty.enemies', value: 'difficulty.merciless' },
        { label: 'difficulty.supplies', value: 'difficulty.scarce' },
        { label: 'difficulty.death', value: 'difficulty.final' },
      ],
    },
  ]
  menus.newGame.options.value = [
    { id: 'tutorials', label: m('Guidance'), text: m('Short lessons the first time something new comes up.'), value: true },
    { id: 'hunger', label: m('Provisions'), text: m('Eat and rest on long journeys, or grow weak.'), value: false },
  ]
  menus.newGame.actions.start = () => ui.screens.closeAll()
  const now = Date.UTC(2026, 9, 14, 19, 42)
  menus.saves.slots.value = [
    {
      slot: 'auto',
      kind: 'auto',
      chapter: m('The Drowned Bell'),
      place: m('Harrow Reach'),
      level: 14,
      played: 40270,
      savedAt: now,
      image: scene(3),
    },
    {
      slot: 'quick',
      kind: 'quick',
      chapter: m('The Drowned Bell'),
      place: m('Causeway Inn'),
      level: 14,
      played: 39512,
      savedAt: now - 1.1e6,
      image: scene(7),
    },
    {
      slot: 'a',
      kind: 'manual',
      chapter: m('Low Water'),
      place: m('The Glass Flats'),
      level: 12,
      played: 33015,
      savedAt: now - 9.3e7,
      image: scene(12),
    },
    {
      slot: 'b',
      kind: 'manual',
      chapter: m('A Debt in Salt'),
      place: m('Orrin’s Yard'),
      level: 9,
      played: 21940,
      savedAt: now - 2.9e8,
      image: scene(21),
    },
    {
      slot: 'c',
      kind: 'manual',
      chapter: m('Landfall'),
      place: m('Saltmere Quay'),
      level: 3,
      played: 4210,
      savedAt: now - 6.1e8,
      image: scene(34),
    },
  ]
  menus.saves.actions.load = () => ui.screens.closeAll()
  menus.saves.actions.remove = (slot) => {
    menus.saves.slots.value = menus.saves.slots.value.filter((s) => s.slot !== slot)
  }
  menus.saves.actions.save = (slot) => {
    const { slots } = menus.saves
    const entry = { ...slots.value[0], kind: 'manual' as const, slot: slot ?? `m${slots.value.length}`, savedAt: now }
    slots.value = [entry, ...slots.value.filter((s) => s.slot !== slot)]
    hud.toast.emit({ icon: 'save', title: 'saves.saved', tone: 'info' })
  }
  menus.pause.place.value = m('Harrow Reach')
  menus.pause.chapter.value = m('The Drowned Bell')
  menus.pause.played.value = 40270
  menus.pause.objective.value = m('Find who rang the bell beneath the harbor.')
  menus.pause.actions.quit = () => {
    ui.screens.closeAll()
    ui.screens.open('title')
  }

  // --- inventory ---
  const item = (id: string, name: string, icon: string, kind: string, rarity: number, more: Partial<ItemView> = {}): ItemView => ({
    id,
    name: m(name),
    icon,
    kind,
    rarity,
    ...more,
    summary: more.summary && m(more.summary),
    text: more.text && m(more.text),
    effects: more.effects?.map(m),
  })
  menus.inventory.items.value = [
    item('tideblade', 'Warden’s Tideblade', 'sword', 'weapon', 3, {
      slot: 'main',
      equipped: true,
      element: 'water',
      value: 420,
      weight: 3.2,
      stats: [power(64), speed(1.1), crit(0.08), weight(3.2)],
      effects: ['Third strike sends out a wave', 'Parries restore 12 stamina'],
      text: 'The wardens kept these in brine, not oil. They said a dry blade forgets who it belongs to.',
    }),
    item('cleaver', 'Breaker’s Cleaver', 'greatsword', 'weapon', 2, {
      slot: 'main',
      value: 260,
      weight: 6.8,
      stats: [power(91), speed(0.7), crit(0.04), weight(6.8)],
      effects: ['Heavy attacks shatter guards'],
      text: 'Made for taking apart ships. It has opinions about armor, too.',
    }),
    item('needle', 'Eel-spine Needle', 'dagger', 'weapon', 2, {
      slot: 'main',
      fresh: true,
      element: 'lightning',
      value: 190,
      weight: 1.1,
      stats: [power(38), speed(1.9), crit(0.22), weight(1.1)],
      effects: ['Critical hits stun briefly'],
    }),
    item('longbow', 'Ashwood Longbow', 'bow', 'weapon', 1, {
      slot: 'off',
      equipped: true,
      value: 140,
      weight: 1.9,
      stats: [power(52), speed(0.9), weight(1.9)],
    }),
    item('staff', 'Driftglass Staff', 'staff', 'weapon', 4, {
      slot: 'main',
      favorite: true,
      element: 'light',
      value: 1250,
      weight: 2.4,
      stats: [power(47), speed(1), crit(0.1), weight(2.4), st('focus', 'stat.focus', 30)],
      effects: ['Spells cost a fifth less in daylight', 'Glows when someone nearby is lying'],
      text: 'Lightning struck the Glass Flats once. Someone patient went looking.',
    }),
    item('coat', 'Oilskin Coat', 'cloak', 'armor', 2, {
      slot: 'body',
      equipped: true,
      value: 210,
      weight: 4,
      stats: [armor(34), weight(4), st('cold', 'stat.cold', 20)],
      effects: ['Rain no longer drains warmth'],
    }),
    item('mail', 'Harbor Guard Mail', 'armor', 'armor', 2, {
      slot: 'body',
      value: 340,
      weight: 11,
      stats: [armor(58), weight(11), st('cold', 'stat.cold', 6)],
      locked: 'Needs 18 Strength',
    }),
    item('boots', 'Tidewalker Boots', 'boots', 'armor', 3, {
      slot: 'feet',
      equipped: true,
      value: 380,
      weight: 1.6,
      stats: [armor(16), weight(1.6)],
      effects: ['Run across shallow water'],
    }),
    item('gloves', 'Netmender’s Gloves', 'gloves', 'armor', 1, {
      slot: 'hands',
      equipped: true,
      value: 60,
      weight: 0.6,
      stats: [armor(8), weight(0.6)],
    }),
    item('ring', 'Ring of the Ninth Wave', 'ring', 'armor', 4, {
      slot: 'charm',
      equipped: true,
      value: 900,
      weight: 0.1,
      stats: [crit(0.06), st('focus', 'stat.focus', 12)],
      effects: ['Every ninth hit strikes twice'],
    }),
    item('potion', 'Red Kelp Tonic', 'potion', 'consumable', 1, {
      count: 6,
      value: 25,
      weight: 0.3,
      summary: 'Restores 60 health over 4 seconds.',
    }),
    item('flask', 'Bottled Squall', 'flask', 'consumable', 2, {
      count: 2,
      element: 'wind',
      value: 80,
      weight: 0.4,
      summary: 'Throw it. Then hold on to something.',
    }),
    item('bread', 'Ship’s Biscuit', 'bread', 'consumable', 0, {
      count: 11,
      value: 2,
      weight: 0.2,
      summary: 'Restores 10 health. Technically food.',
    }),
    item('scroll', 'Tide Table', 'scroll', 'consumable', 1, {
      count: 1,
      value: 40,
      weight: 0.1,
      summary: 'Shows when the causeway will be clear.',
    }),
    item('ore', 'Bog Iron', 'ore', 'material', 0, { count: 24, value: 4, weight: 0.5 }),
    item('herb', 'Sea Holly', 'herb', 'material', 0, { count: 17, value: 3, weight: 0.05, fresh: true }),
    item('hide', 'Sealskin', 'hide', 'material', 1, { count: 5, value: 18, weight: 0.9 }),
    item('gem', 'Storm Amber', 'gem', 'material', 3, { count: 2, value: 220, weight: 0.1, element: 'lightning' }),
    item('feather', 'Gull Feather', 'feather', 'material', 0, { count: 38, value: 1, weight: 0.01 }),
    item('key', 'Bell Tower Key', 'key', 'key', 2, { value: 0, text: 'Heavier than it looks, and always cold.' }),
    item('letter', 'Unsigned Letter', 'letter', 'key', 1, {
      value: 0,
      fresh: true,
      text: 'It asks you to wait for low water. The ink has not run, though the paper is soaked.',
    }),
  ]
  menus.inventory.equipment.value = [
    { id: 'main', label: 'slot.main', icon: 'sword', item: 'tideblade' },
    { id: 'off', label: 'slot.off', icon: 'bow', item: 'longbow' },
    { id: 'head', label: 'slot.head', icon: 'helmet', item: null },
    { id: 'body', label: 'slot.body', icon: 'armor', item: 'coat' },
    { id: 'hands', label: 'slot.hands', icon: 'gloves', item: 'gloves' },
    { id: 'feet', label: 'slot.feet', icon: 'boots', item: 'boots' },
    { id: 'charm', label: 'slot.charm', icon: 'ring', item: 'ring' },
    { id: 'charm2', label: 'slot.charm', icon: 'amulet', item: null },
  ]
  menus.inventory.money.value = [{ icon: 'coin', label: m('Marks'), amount: 1284 }]
  const inv = menus.inventory
  const wornIds = () => inv.equipment.value.map((s) => s.item).filter((x): x is string => !!x)
  const sum = (ids: string[]): StatLine[] => {
    const out = new Map<string, StatLine>()
    for (const id of ids)
      for (const s of inv.items.value.find((i) => i.id === id)?.stats ?? []) {
        if (s.id === 'speed') continue
        const old = out.get(s.id)
        out.set(s.id, old ? { ...old, value: old.value + s.value } : s)
      }
    return ['power', 'armor', 'crit', 'focus', 'cold', 'weight'].map((id) => out.get(id)).filter((x): x is StatLine => !!x)
  }
  const refresh = () => {
    const worn = wornIds()
    inv.items.value = inv.items.value.map((i) => (!!i.equipped === worn.includes(i.id) ? i : { ...i, equipped: worn.includes(i.id) }))
    inv.totals.value = sum(worn)
    inv.burden.value = { value: inv.items.value.reduce((a, i) => a + (i.weight ?? 0) * (i.count ?? 1), 0), max: 60 }
  }
  const slotFor = (id: string) => {
    const i = inv.items.value.find((x) => x.id === id)
    return inv.equipment.value.find((s) => s.id === i?.slot)
  }
  const edit = (id: string, f: (i: ItemView) => ItemView | null) => {
    inv.items.value = inv.items.value.flatMap((i) => (i.id === id ? (f(i) ?? []) : i))
    refresh()
  }
  inv.actions = {
    equip: (id) => {
      const slot = slotFor(id)
      if (!slot || inv.items.value.find((i) => i.id === id)?.locked) return
      inv.equipment.value = inv.equipment.value.map((s) => (s === slot ? { ...s, item: id } : s))
      refresh()
    },
    unequip: (slot) => {
      inv.equipment.value = inv.equipment.value.map((s) => (s.id === slot ? { ...s, item: null } : s))
      refresh()
    },
    use: (id) => edit(id, (i) => ((i.count ?? 1) > 1 ? { ...i, count: (i.count ?? 1) - 1 } : null)),
    drop: (id) => edit(id, () => null),
    favorite: (id) => edit(id, (i) => ({ ...i, favorite: !i.favorite })),
    seen: (id) => {
      if (inv.items.value.find((i) => i.id === id)?.fresh) edit(id, (i) => ({ ...i, fresh: false }))
    },
    move: (id, before) => {
      const moved = inv.items.value.find((i) => i.id === id)
      if (!moved) return
      const rest = inv.items.value.filter((i) => i.id !== id)
      const at = before ? rest.findIndex((i) => i.id === before) : rest.length
      inv.items.value = [...rest.slice(0, at), moved, ...rest.slice(at)]
    },
    preview: (id) => {
      const slot = slotFor(id)
      return slot ? sum(inv.equipment.value.map((s) => (s === slot ? id : s.item)).filter((x): x is string => !!x)) : null
    },
  }
  refresh()

  // --- character ---
  const c = menus.character
  c.name.value = m('Ysolde Marr')
  c.title.value = m('Warden of the Causeway')
  c.level.value = 14
  c.experience.value = { value: 8420, max: 12000 }
  c.points.value = 3
  c.attributes.value = [
    {
      id: 'strength',
      label: 'attribute.strength',
      icon: 'might',
      value: 14,
      bonus: 2,
      text: 'attribute.strength.text',
      next: [power(2), st('burden', 'stat.burden', 3)],
    },
    {
      id: 'grace',
      label: 'attribute.grace',
      icon: 'haste',
      value: 17,
      text: 'attribute.grace.text',
      next: [crit(0.01), st('dodge', 'stat.dodge', 2)],
    },
    {
      id: 'vigor',
      label: 'attribute.vigor',
      icon: 'heart',
      value: 15,
      bonus: 1,
      text: 'attribute.vigor.text',
      next: [st('health', 'stat.health', 12)],
    },
    {
      id: 'mind',
      label: 'attribute.mind',
      icon: 'spiral',
      value: 11,
      text: 'attribute.mind.text',
      next: [st('mana', 'stat.mana', 8), st('focus', 'stat.focus', 1)],
    },
    {
      id: 'resolve',
      label: 'attribute.resolve',
      icon: 'shield',
      value: 9,
      text: 'attribute.resolve.text',
      next: [st('poise', 'stat.poise', 4)],
    },
  ]
  c.stats.value = [
    {
      group: 'stat.group.body',
      lines: [
        st('health', 'stat.health', 312),
        st('stamina', 'stat.stamina', 145),
        st('mana', 'stat.mana', 90),
        st('burden', 'stat.burden', 60),
      ],
    },
    {
      group: 'stat.group.attack',
      lines: [power(116), crit(0.14), st('critDamage', 'stat.critDamage', 1.75, { show: 'percent' }), speed(1.1)],
    },
    {
      group: 'stat.group.defense',
      lines: [armor(58), st('poise', 'stat.poise', 42), st('dodge', 'stat.dodge', 24), st('cold', 'stat.cold', 20)],
    },
  ]
  c.actions.raise = (id, n) => {
    if (n > c.points.value) return
    c.points.value -= n
    c.attributes.value = c.attributes.value.map((a) => (a.id === id ? { ...a, value: a.value + n } : a))
  }

  // --- skills ---
  const node = (id: string, name: string, icon: string, x: number, y: number, requires: string[], text: string, more: object = {}) => ({
    id,
    name: m(name),
    icon,
    x,
    y,
    requires,
    text: m(text),
    rank: 0,
    maxRank: 1,
    cost: 1,
    state: 'locked' as 'locked' | 'available' | 'owned',
    ...more,
  })
  const sk = menus.skills
  sk.points.value = 2
  sk.trees.value = [
    {
      id: 'blade',
      name: m('Bladework'),
      icon: 'sword',
      nodes: [
        node('root', 'First Form', 'sword', 0, 0, [], 'Light attacks chain into a third strike.', { state: 'owned', rank: 1, major: true }),
        node('reach', 'Long Measure', 'jump', -1.5, -1, ['root'], 'Lunges reach a meter further.', { state: 'owned', rank: 1 }),
        node('edge', 'Keen Edge', 'bleed', 0, -1.2, ['root'], 'Critical hits cause bleeding.', {
          state: 'owned',
          rank: 2,
          maxRank: 3,
          stats: [crit(0.02)],
        }),
        node('ward', 'Turned Blade', 'parry', 1.5, -1, ['root'], 'Parrying costs no stamina.', { state: 'owned', rank: 1 }),
        node('sweep', 'Undertow', 'wind', -2.5, -2.1, ['reach'], 'Lunges pull nearby enemies along.', { state: 'available' }),
        node('leap', 'Falling Tide', 'climb', -1.1, -2.3, ['reach', 'edge'], 'Attack while falling to strike the ground.', {
          state: 'available',
          cost: 2,
        }),
        node('rend', 'Old Wounds', 'poison', 0.4, -2.5, ['edge'], 'Bleeding spreads when an enemy dies.'),
        node('riposte', 'Answering Stroke', 'attack', 1.6, -2.2, ['ward'], 'Attack after a parry for triple damage.', {
          state: 'owned',
          rank: 1,
        }),
        node('stance', 'Still Water', 'silence', 2.8, -2, ['ward'], 'Standing still for a moment restores poise.', {
          state: 'available',
          maxRank: 2,
        }),
        node(
          'storm',
          'Ninth Wave',
          'spark',
          -0.3,
          -3.9,
          ['leap', 'rend'],
          'Hold *heavy attack* to strike nine times, each harder than the last.',
          { major: true, cost: 3 },
        ),
        node(
          'mirror',
          'Mirror Sea',
          'eye',
          2.2,
          -3.6,
          ['riposte', 'stance'],
          'A perfect parry leaves a reflection that fights beside you.',
          { major: true, cost: 3 },
        ),
      ],
    },
    {
      id: 'tide',
      name: m('Tidecraft'),
      icon: 'water',
      nodes: [
        node('t0', 'Call Water', 'water', 0, 0, [], 'Draw water from the air.', { state: 'owned', rank: 1, major: true }),
        node('t1', 'Brine', 'frost', -1, -1.2, ['t0'], 'Water spells slow.', { state: 'available' }),
        node('t2', 'Swell', 'spiral', 1, -1.2, ['t0'], 'Water spells push harder.', { state: 'available' }),
        node('t3', 'Undertide', 'void', 0, -2.4, ['t1', 't2'], 'Walk beneath the surface.', { major: true, cost: 3 }),
      ],
    },
  ]
  sk.actions.unlock = (id) => {
    const tree = sk.trees.value.find((x) => x.nodes.some((n) => n.id === id))
    const n = tree?.nodes.find((x) => x.id === id)
    if (!n || n.state === 'locked' || n.rank >= n.maxRank || n.cost > sk.points.value) return
    sk.points.value -= n.cost
    sk.trees.value = sk.trees.value.map((x) => {
      if (x !== tree) return x
      const owned = new Set(x.nodes.filter((k) => k.rank > 0 || k.id === id).map((k) => k.id))
      return {
        ...x,
        nodes: x.nodes.map((k) =>
          k.id === id
            ? { ...k, rank: k.rank + 1, state: 'owned' as const }
            : k.state === 'locked' && k.requires.every((r) => owned.has(r))
              ? { ...k, state: 'available' as const }
              : k,
        ),
      }
    })
  }

  // --- spells ---
  const spell = (
    id: string,
    name: string,
    icon: string,
    element: Element,
    cost: number,
    cooldown: number,
    text: string,
    more: object = {},
  ) => ({ id, name: m(name), icon, element, cost, cooldown, text: m(text), known: true, tier: 1, ...more })
  const sb = menus.spellbook
  sb.spells.value = [
    spell('lance', 'Brine Lance', 'water', 'water', 18, 3, 'A spear of seawater that passes through everything it hits.', {
      use: m('Press to throw. Hold to throw three.'),
      stats: [power(80)],
    }),
    spell('breaker', 'Breaker', 'spiral', 'water', 35, 9, 'Raise a wave and send it forward. It carries you if you step on.', {
      tier: 2,
      stats: [power(140)],
    }),
    spell('squall', 'Squall', 'wind', 'wind', 22, 6, 'A burst of wind that throws you and everything near you upward.', {
      stats: [power(40)],
    }),
    spell('ember', 'Signal Fire', 'fire', 'fire', 20, 4, 'Light a flame that burns until you call it back.', { stats: [power(65)] }),
    spell('pyre', 'Beacon', 'sun', 'fire', 60, 40, 'Turn night into day for ten heartbeats. Everything unclean burns.', {
      tier: 3,
      stats: [power(420)],
    }),
    spell('frost', 'Rime', 'frost', 'frost', 16, 5, 'Freeze wet ground and whoever stands on it.', { stats: [power(55)] }),
    spell('chain', 'Mast Lightning', 'lightning', 'lightning', 30, 8, 'Lightning that jumps between enemies who touch water.', {
      tier: 2,
      stats: [power(110)],
    }),
    spell('stone', 'Breakwater', 'earth', 'earth', 25, 12, 'Pull a wall of stone from the ground.', {
      stats: [st('block', 'stat.block', 300)],
    }),
    spell('mend', 'Slack Water', 'nature', 'nature', 40, 18, 'Hold time still around a wound until it closes.', {
      tier: 2,
      stats: [st('heal', 'stat.heal', 90)],
    }),
    spell('lull', 'Undertow', 'void', 'void', 45, 25, 'Open a hole in the world. It closes when it has eaten enough.', {
      tier: 3,
      stats: [power(260)],
    }),
    spell('dawn', 'First Light', 'light', 'light', 55, 30, 'Not yet known.', {
      known: false,
      tier: 3,
      hint: m('Someone at the lighthouse remembers how this goes.'),
    }),
    spell('mist', 'Sea Fret', 'hidden', 'wind', 12, 10, 'Not yet known.', {
      known: false,
      hint: m('Read the mural under the bell tower.'),
    }),
  ]
  sb.loadout.value = ['lance', 'squall', 'chain', 'mend']
  sb.actions.assign = (slot, id) => {
    // A spell can only be in one slot, so taking a filled slot swaps the two.
    const next = [...sb.loadout.value]
    const from = id ? next.indexOf(id) : -1
    if (from >= 0) next[from] = next[slot]
    next[slot] = id
    sb.loadout.value = next
  }

  // --- quests ---
  const q = menus.quests
  q.quests.value = [
    {
      id: 'bell',
      title: m('The Drowned Bell'),
      kind: 'main',
      state: 'active',
      tracked: true,
      giver: m('Harbormaster Teodor'),
      place: m('Harrow Reach'),
      entries: [
        m('A bell rang under the harbor last night. The church has been under water for ninety years, and nobody living has the key.'),
        m('Teodor had the key. He won’t say who gave it to him, only that they were soaked through on a dry evening.'),
      ],
      steps: [
        { id: '1', text: m('Speak with the harbormaster'), done: true },
        { id: '2', text: m('Wait for low water'), done: true },
        { id: '3', text: m('Climb down to the bell tower') },
        { id: '4', text: m('Light the drowned lanterns'), count: 2, total: 5, optional: true },
      ],
      rewards: [
        { icon: 'star', label: m('1,200 experience') },
        { icon: 'amulet', label: m('Bellfounder’s Charm') },
      ],
    },
    {
      id: 'debt',
      title: m('A Debt in Salt'),
      kind: 'side',
      state: 'active',
      fresh: true,
      giver: m('Orrin'),
      place: m('Orrin’s Yard'),
      entries: [m('Orrin owes forty barrels of salt to someone who only collects in person.')],
      steps: [
        { id: '1', text: m('Search the salt cellar') },
        { id: '2', text: m('Collect sea holly'), count: 7, total: 10 },
      ],
    },
    {
      id: 'lamps',
      title: m('Keeper’s Rounds'),
      kind: 'side',
      state: 'active',
      giver: m('Ines at the lighthouse'),
      place: m('Gannet Head'),
      entries: [m('Three of the coast lamps have gone out. Ines can see them from the gallery but can’t manage the climb.')],
      steps: [{ id: '1', text: m('Relight the coast lamps'), count: 1, total: 3 }],
    },
    {
      id: 'wolf',
      title: m('Contract: The Grey Swimmer'),
      kind: 'contract',
      state: 'active',
      place: m('The Glass Flats'),
      entries: [m('Paid on proof. The last two who took this contract did not come back to argue about the fee.')],
      steps: [{ id: '1', text: m('Hunt the Grey Swimmer') }],
      rewards: [{ icon: 'coin', label: m('350 marks') }],
    },
    {
      id: 'cairn',
      title: m('The Leaning Cairn'),
      kind: 'discovery',
      state: 'active',
      entries: [m('A cairn on the ridge points somewhere it shouldn’t.')],
      steps: [{ id: '1', text: m('Follow the line of the cairn') }],
    },
    {
      id: 'landfall',
      title: m('Landfall'),
      kind: 'main',
      state: 'done',
      entries: [m('You came ashore at Saltmere with a wet map and a dry sword.')],
      steps: [{ id: '1', text: m('Reach the quay'), done: true }],
    },
    {
      id: 'ferry',
      title: m('The Last Ferry'),
      kind: 'side',
      state: 'failed',
      entries: [m('It left without you. It has not arrived, either.')],
      steps: [{ id: '1', text: m('Catch the evening ferry') }],
    },
  ]
  q.actions = {
    track: (id) => {
      q.quests.value = q.quests.value.map((x) => ({ ...x, tracked: x.id === id ? !x.tracked : false }))
    },
    showOnMap: () => ui.screens.open('map'),
    seen: (id) => {
      if (q.quests.value.find((x) => x.id === id)?.fresh)
        q.quests.value = q.quests.value.map((x) => (x.id === id ? { ...x, fresh: false } : x))
    },
  }

  // --- codex ---
  menus.codex.categories.value = [
    { id: 'creatures', label: m('Creatures'), icon: 'skull' },
    { id: 'places', label: m('Places'), icon: 'tower' },
    { id: 'people', label: m('People'), icon: 'person' },
    { id: 'lore', label: m('Histories'), icon: 'book' },
  ]
  const entry = (id: string, category: string, title: string, subtitle: string, icon: string, text: string[], more: object = {}) => ({
    id,
    category,
    title: m(title),
    subtitle: m(subtitle),
    icon,
    text: text.map(m),
    known: true,
    ...more,
  })
  menus.codex.entries.value = [
    entry(
      'swimmer',
      'creatures',
      'Grey Swimmer',
      'Drowned hound',
      'skull',
      [
        'It hunts by the sound of footsteps in wet sand. On dry stone it is nearly blind, and it knows it.',
        'Three toes in front, two behind. If the tracks end at the waterline, look up.',
      ],
      {
        facts: [
          { label: m('Found'), value: m('Tidal flats, after dusk') },
          { label: m('Size'), value: m('2.4 m at the shoulder') },
          { label: m('Defeated'), value: '7' },
        ],
        affinity: [
          { element: 'lightning', effect: 'weak' },
          { element: 'fire', effect: 'weak' },
          { element: 'water', effect: 'immune' },
          { element: 'frost', effect: 'resists' },
        ],
      },
    ),
    entry(
      'lamprey',
      'creatures',
      'Lantern Lamprey',
      'Reef predator',
      'light',
      ['The light is not bait. It is how they talk, and they are usually talking about you.'],
      {
        fresh: true,
        facts: [
          { label: m('Found'), value: m('Sea caves') },
          { label: m('Defeated'), value: '2' },
        ],
        affinity: [{ element: 'void', effect: 'weak' }],
      },
    ),
    entry('bellman', 'creatures', 'The Bellman', 'Not yet met', 'question', [], { known: false }),
    entry(
      'harrow',
      'places',
      'Harrow Reach',
      'Harbor town',
      'anchor',
      [
        'Half of Harrow Reach is under water, and the other half pretends not to notice. At low tide you can walk the old high street and read the shop signs.',
      ],
      {
        facts: [
          { label: m('People'), value: m('About four hundred') },
          { label: m('Founded'), value: m('Twice') },
        ],
      },
    ),
    entry('flats', 'places', 'The Glass Flats', 'Tidal plain', 'wind', [
      'Lightning turned the sand to glass in long branching roots. They sing when the wind is in the west.',
    ]),
    entry('teodor', 'people', 'Teodor Hask', 'Harbormaster', 'person', ['Keeps the tide tables, the harbor keys, and his mouth shut.']),
    entry('wardens', 'lore', 'The Causeway Wardens', 'An order of nine', 'shield', [
      'There were nine wardens for the nine gates of the causeway. When the sea took the eighth gate, they went on posting a guard there.',
      'The order has one member left. She has not been told whether that makes her the first or the last.',
    ]),
  ]

  // --- shop and crafting ---
  const shop = menus.shop
  shop.name.value = m('Orrin’s Yard')
  shop.keeper.value = { name: m('Orrin'), line: m('If it floats, I’ll sell it. If it sank, I’ll sell it for more.') }
  shop.money.value = { icon: 'coin', label: m('Marks'), amount: 1284 }
  const stock = [
    {
      ...item('s1', 'Boarding Axe', 'axe', 'weapon', 1, {
        slot: 'main',
        stats: [power(72), speed(0.9), crit(0.05), weight(4.1)],
        text: 'Good for rope, rails, and arguments.',
      }),
      price: 210,
      stock: 1,
    },
    {
      ...item('s2', 'Harpoon', 'spear', 'weapon', 2, {
        slot: 'main',
        stats: [power(69), speed(1), crit(0.07), weight(3.6)],
        effects: ['Thrown attacks pull the target closer'],
      }),
      price: 380,
      stock: 1,
    },
    { ...item('s3', 'Red Kelp Tonic', 'potion', 'consumable', 1, { summary: 'Restores 60 health over 4 seconds.' }), price: 45, stock: 8 },
    { ...item('s4', 'Lamp Oil', 'lantern', 'consumable', 0, { summary: 'Burns for one night.' }), price: 12, stock: 20 },
    {
      ...item('s5', 'Fishskin Hood', 'helmet', 'armor', 2, {
        slot: 'head',
        stats: [armor(14), weight(0.8)],
        effects: ['Hold your breath twice as long'],
      }),
      price: 295,
      stock: 1,
    },
    {
      ...item('s6', 'Chart of the Drowned Coast', 'map', 'key', 3, { summary: 'Marks nine places that are no longer there.' }),
      price: 1600,
      stock: 1,
    },
  ]
  shop.stock.value = stock
  const goods = () => {
    shop.goods.value = inv.items.value
      .filter((i) => i.kind !== 'key' && !i.equipped)
      .map((i) => ({ ...i, price: Math.max(1, Math.round((i.value ?? 0) * 0.4)) }))
  }
  goods()
  shop.actions = {
    buy: (id, count) => {
      const s = shop.stock.value.find((x) => x.id === id)
      if (!s || s.price * count > shop.money.value.amount) return
      shop.money.value = { ...shop.money.value, amount: shop.money.value.amount - s.price * count }
      shop.stock.value = shop.stock.value.flatMap((x) =>
        x.id !== id ? x : (x.stock ?? 99) > count ? { ...x, stock: (x.stock ?? 99) - count } : [],
      )
      inv.items.value = [...inv.items.value, { ...s, id: `${s.id}-${inv.items.value.length}`, count, fresh: true }]
      refresh()
      goods()
    },
    sell: (id, count) => {
      const g = shop.goods.value.find((x) => x.id === id)
      if (!g) return
      shop.money.value = { ...shop.money.value, amount: shop.money.value.amount + g.price * count }
      edit(id, (i) => ((i.count ?? 1) > count ? { ...i, count: (i.count ?? 1) - count } : null))
      goods()
    },
  }
  const craft = menus.craft
  craft.station.value = m('Alchemist’s Still')
  const recipe = (
    id: string,
    category: string,
    result: ItemView,
    ingredients: { icon: string; name: string; have: number; need: number }[],
    more = {},
  ) => ({
    id,
    category,
    result,
    ingredients: ingredients.map((g) => ({ ...g, name: m(g.name) })),
    possible: Math.min(...ingredients.map((g) => Math.floor(g.have / g.need))),
    ...more,
  })
  craft.recipes.value = [
    recipe('r1', m('Tonics'), item('r1', 'Red Kelp Tonic', 'potion', 'consumable', 1, { summary: 'Restores 60 health over 4 seconds.' }), [
      { icon: 'herb', name: 'Sea Holly', have: 17, need: 3 },
      { icon: 'water', name: 'Clean Water', have: 5, need: 1 },
    ]),
    recipe(
      'r2',
      m('Tonics'),
      item('r2', 'Stillwater Draught', 'flask', 'consumable', 2, { summary: 'Restores 80 mana and steadies the hands.' }),
      [
        { icon: 'gem', name: 'Storm Amber', have: 2, need: 1 },
        { icon: 'herb', name: 'Sea Holly', have: 17, need: 6 },
        { icon: 'water', name: 'Clean Water', have: 5, need: 2 },
      ],
      { fresh: true },
    ),
    recipe(
      'r3',
      m('Bombs'),
      item('r3', 'Bottled Squall', 'bomb', 'consumable', 2, { summary: 'Throw it. Then hold on to something.', element: 'wind' }),
      [
        { icon: 'feather', name: 'Gull Feather', have: 38, need: 5 },
        { icon: 'gem', name: 'Storm Amber', have: 2, need: 3 },
      ],
    ),
    recipe('r4', m('Repairs'), item('r4', 'Patched Sail', 'cloth', 'material', 0, { summary: 'Enough for one more storm.' }), [
      { icon: 'cloth', name: 'Sailcloth', have: 0, need: 2 },
      { icon: 'rope', name: 'Tarred Rope', have: 3, need: 1 },
    ]),
  ]
  craft.actions.craft = (id, count) => {
    craft.recipes.value = craft.recipes.value.map((r) =>
      r.id === id
        ? { ...r, ingredients: r.ingredients.map((g) => ({ ...g, have: g.have - g.need * count })), possible: r.possible - count }
        : r,
    )
  }

  // --- conversation ---
  const d = menus.dialogue
  const speaker = { speaker: m('Teodor'), title: m('Harbormaster') }
  const lines = [
    { ...speaker, text: m('You heard it too, then. Good... I was starting to think it was only me.') },
    {
      ...speaker,
      text: m('Ninety years that church has been down there. *Ninety*. And last night the bell rang nine times, clear as you like.'),
    },
    { ...speaker, text: m('So. Do you want the key, or do you want to sleep tonight? You can’t have both.') },
  ]
  let at = 0
  const say = () => {
    d.line.value = lines[at]
    d.log.value = lines.slice(0, at + 1)
    d.choices.value =
      at === lines.length - 1
        ? [
            { id: 'key', text: m('Give me the key.') },
            { id: 'who', text: m('Who gave it to you?'), check: { label: m('Persuasion'), value: 12, need: 10 } },
            { id: 'pay', text: m('What does the harbor pay for this?'), seen: true },
            { id: 'warden', text: m('Wardens don’t ask for keys.'), locked: m('Needs Resolve 12') },
            { id: 'leave', text: m('I’ll come back at low water.'), leave: true },
          ]
        : []
  }
  d.actions = {
    advance: () => {
      if (at < lines.length - 1) at++
      say()
    },
    choose: (id) => {
      if (id === 'leave') ui.screens.close('dialogue')
      at = 0
      say()
    },
    skip: () => {
      at = lines.length - 1
      say()
    },
  }
  say()

  // --- passing screens ---
  menus.loading.place.value = m('Harrow Reach')
  menus.loading.step.value = m('Raising the tide')
  menus.loading.progress.value = 0.62
  menus.loading.tips.value = [
    m('The causeway floods twice a day. The tide table in your pack knows when.'),
    m('An enemy standing in water conducts lightning. So do you.'),
    m('Hold {action:guard} just before a hit lands to turn it aside.'),
  ]
  menus.death.cause.value = m('Taken by the Grey Swimmer')
  menus.death.options.value = [
    { id: 'camp', label: 'death.camp', detail: m('Causeway Inn') },
    { id: 'checkpoint', label: 'death.checkpoint', detail: m('Two minutes ago') },
    { id: 'load', label: 'death.load' },
  ]
  menus.death.actions.choose = () => ui.screens.closeAll()
  menus.victory.detail.value = m('The Bellman is silent')
  menus.victory.lines.value = [
    { label: 'victory.time', value: '4:12', best: true },
    { label: 'victory.hits', value: '3' },
    { label: 'victory.combo', value: '46', best: true },
  ]
  menus.victory.rewards.value = [inv.items.value[9], { ...inv.items.value[17], count: 2 }]
  menus.victory.experience.value = { gained: 1200, from: 0.62, to: 0.18, level: 15, leveled: true }
  menus.victory.actions.done = () => ui.screens.closeAll()
  menus.credits.sections.value = [
    { heading: m('Direction'), names: [{ name: m('A. Placeholder') }] },
    {
      heading: m('World'),
      names: [
        { name: m('B. Example'), role: m('Terrain and weather') },
        { name: m('C. Example'), role: m('Buildings') },
        { name: m('D. Example'), role: m('Creatures') },
      ],
    },
    { heading: m('Combat and magic'), names: [{ name: m('E. Example') }, { name: m('F. Example') }] },
    {
      heading: m('Music and sound'),
      names: [
        { name: m('G. Example'), role: m('Score') },
        { name: m('H. Example'), role: m('Sound') },
      ],
    },
  ]
  menus.credits.closing.value = m('Thank you for playing.')
  menus.tutorial.lesson.value = [
    {
      id: 'parry',
      title: m('Turning a blow'),
      text: m(
        'Press {action:guard} just before an attack lands to parry it. A parried enemy loses its balance and can’t defend for a moment.',
      ),
    },
    {
      id: 'answer',
      title: m('Answering'),
      text: m('Press {action:attack} right after a parry. The strike does *three times* the damage.'),
    },
  ]
  menus.photo.settings.value = [
    { id: 'fov', label: 'photo.fov', kind: 'range', value: 50, min: 15, max: 100, step: 1 },
    { id: 'roll', label: 'photo.roll', kind: 'range', value: 0, min: -45, max: 45, step: 1 },
    { id: 'focus', label: 'photo.focus', kind: 'range', value: 6, min: 0.5, max: 80, step: 0.5 },
    { id: 'aperture', label: 'photo.aperture', kind: 'range', value: 2.8, min: 1.2, max: 16, step: 0.1 },
    { id: 'exposure', label: 'photo.exposure', kind: 'range', value: 0, min: -3, max: 3, step: 0.1 },
    { id: 'hour', label: 'photo.hour', kind: 'range', value: 17, min: 0, max: 24, step: 0.25 },
    { id: 'filter', label: 'photo.filter', kind: 'choice', value: 'none', options: ['none', 'faded', 'silver', 'dusk'] },
    { id: 'character', label: 'photo.character', kind: 'toggle', value: true },
  ]
  menus.photo.actions.set = (id, value) => {
    menus.photo.settings.value = menus.photo.settings.value.map((s) => (s.id === id ? { ...s, value } : s))
  }

  // --- map ---
  map.terrain.value = sampleTerrain
  map.bounds.value = { x: -WORLD / 2, z: -WORLD / 2, w: WORLD, h: WORLD }
  map.region.value = m('The Saltmere Coast')
  map.markers.value = [
    {
      id: 'harrow',
      x: -240,
      z: 640,
      icon: 'anchor',
      name: m('Harrow Reach'),
      kind: 'place',
      known: true,
      travel: true,
      rank: 2,
      text: m('Harbor town, half of it above water.'),
    },
    {
      id: 'inn',
      x: 120,
      z: 420,
      icon: 'inn',
      name: m('Causeway Inn'),
      kind: 'place',
      known: true,
      travel: true,
      rank: 0,
      text: m('Warm beds, thin walls.'),
    },
    {
      id: 'gannet',
      x: 1330,
      z: -1080,
      icon: 'tower',
      name: m('Gannet Head'),
      kind: 'place',
      known: true,
      travel: true,
      rank: 1,
      text: m('The lighthouse on the outer island.'),
    },
    { id: 'flats', x: 60, z: -160, icon: 'wind', name: m('The Glass Flats'), kind: 'place', known: true, rank: 1 },
    { id: 'yard', x: -330, z: 900, icon: 'shop', name: m('Orrin’s Yard'), kind: 'shop', known: true, rank: 0 },
    {
      id: 'bell',
      x: -470,
      z: 560,
      icon: 'quest',
      name: m('The Drowned Bell'),
      kind: 'quest',
      known: true,
      rank: 1,
      text: m('Climb down to the bell tower.'),
    },
    { id: 'cave', x: 200, z: -760, icon: 'cave', name: m('Hollow Stair'), kind: 'place', known: false, rank: 0 },
    { id: 'camp', x: 240, z: -420, icon: 'camp', name: m('Ridge Camp'), kind: 'camp', known: true, travel: true, rank: 0 },
    { id: 'swimmer', x: 330, z: 70, icon: 'skull', name: m('Grey Swimmer'), kind: 'danger', known: true, rank: 0 },
    { id: 'north', x: 180, z: -1220, icon: 'town', name: m('Upper Weir'), kind: 'place', known: true, travel: true, rank: 1 },
  ]
  const road = [
    [-240, 640],
    [-120, 560],
    [20, 500],
    [120, 420],
    [150, 260],
    [70, 60],
    [60, -160],
    [160, -300],
    [240, -420],
    [230, -620],
    [200, -900],
    [180, -1220],
  ].map(([x, z]) => ({ x, z }))
  map.lines.value = [
    { id: 'road', kind: 'road', points: road },
    {
      id: 'yard',
      kind: 'trail',
      points: [
        { x: -240, z: 640 },
        { x: -300, z: 760 },
        { x: -330, z: 900 },
      ],
    },
    {
      id: 'river',
      kind: 'river',
      points: [
        { x: 330, z: -620 },
        { x: 420, z: -420 },
        { x: 380, z: -180 },
        { x: 470, z: 60 },
        { x: 560, z: 240 },
      ],
    },
  ]
  map.player.value = { x: 86, z: 110, heading: 24 }
  map.route.value = { points: road, done: 5 }
  // Seen from the road, and from a boat along the south coast.
  const seen = [
    ...road.slice(0, 9),
    { x: -900, z: 420 },
    { x: -760, z: 980 },
    { x: -330, z: 900 },
    { x: 60, z: 1180 },
    { x: 560, z: 980 },
    { x: 700, z: 420 },
  ]
  map.explored.value = (x, z) => {
    const ragged = fbm2(x / 300, z / 300, { octaves: 3, seed: 8 }) * 230
    return seen.some((p) => Math.hypot(p.x - x, p.z - z) < 480 + ragged)
  }
  map.actions = {
    setWaypoint: (p) => {
      map.markers.value = [
        ...map.markers.value.filter((x) => x.kind !== 'waypoint'),
        ...(p
          ? [{ id: 'waypoint', x: p.x, z: p.z, icon: 'pin', name: t('map.waypoint'), kind: 'waypoint' as const, known: true, rank: 1 }]
          : []),
      ]
    },
    travel: (id) => {
      const to = map.markers.value.find((x) => x.id === id)
      if (to) map.player.value = { x: to.x, z: to.z, heading: 0 }
      ui.screens.closeAll()
    },
  }

  fillHud(ui, m)
}

const ability = (
  id: string,
  action: string,
  name: string,
  icon: string,
  element: Element | undefined,
  more: Partial<AbilitySlot> = {},
): AbilitySlot => ({ id, action, name, icon, element, cooldown: 0, cooldownMax: 6, ...more })

function fillHud(ui: UiService, m: (s: string) => string) {
  const { hud } = ui
  hud.combat.value = true
  hud.health.value = { value: 214, max: 312, shield: 40 }
  hud.resources.value = [
    { id: 'mana', label: 'stat.mana', tone: 'mana', value: 62, max: 90 },
    { id: 'stamina', label: 'stat.stamina', tone: 'stamina', value: 96, max: 145 },
  ]
  hud.level.value = { level: 14, progress: 0.7 }
  hud.abilities.value = [
    ability('lance', 'spell1', m('Brine Lance'), 'water', 'water', { charges: 2, maxCharges: 3 }),
    ability('squall', 'spell2', m('Squall'), 'wind', 'wind', { cooldown: 2.4 }),
    ability('chain', 'spell3', m('Mast Lightning'), 'lightning', 'lightning'),
    ability('mend', 'spell4', m('Slack Water'), 'nature', 'nature', { poor: true, cooldown: 11, cooldownMax: 18 }),
    ability('dodge', 'dodge', m('Dash'), 'dash', undefined, { charges: 1, maxCharges: 2 }),
    ability('ultimate', 'ultimate', m('Beacon'), 'sun', 'fire', { active: true, major: true }),
  ]
  hud.statuses.value = [
    { id: 'might', name: m('Might'), icon: 'might', kind: 'buff', left: 14, duration: 20 },
    { id: 'regen', name: m('Mending'), icon: 'regen', kind: 'buff', left: 3.2, duration: 8 },
    { id: 'chill', name: m('Chill'), icon: 'slow', kind: 'debuff', buildup: 0.7 },
    { id: 'poison', name: m('Poison'), icon: 'poison', kind: 'debuff', left: 5, duration: 10, stacks: 3 },
  ]
  hud.combo.value = { hits: 23, damage: 1840, rank: 'A', progress: 0.55 }
  hud.reticle.value = { kind: 'circle', on: 'enemy', spread: 0.3, charge: 0 }
  hud.heading.value = 24
  hud.minimap.value = { x: 86, z: 110, heading: 24, radius: 260 }
  hud.markers.value = [
    { id: 'q', icon: 'quest', bearing: 52, meters: 340, kind: 'quest', label: m('The Drowned Bell') },
    { id: 'inn', icon: 'inn', bearing: 8, meters: 1200, kind: 'place' },
    { id: 'foe', icon: 'skull', bearing: 356, meters: 24, kind: 'enemy' },
  ]
  hud.objectives.value = [
    {
      id: 'bell',
      quest: m('The Drowned Bell'),
      steps: [
        { id: '3', text: m('Climb down to the bell tower') },
        { id: '4', text: m('Light the drowned lanterns'), count: 2, total: 5, optional: true },
      ],
    },
  ]
  hud.prompt.value = { action: 'interact', label: m('Open the sluice gate'), hold: 0 }
}

/** A small painted landscape for save thumbnails, as an image URL. The same seed gives the same picture. */
export function scene(seed: number): string {
  const r = new Rng(seed)
  const skies = [
    ['#27364f', '#c98f62', '#f2d3a0'],
    ['#8fb3c9', '#cfdfe2', '#f4f0df'],
    ['#1b2136', '#4c5a86', '#a9b2cf'],
    ['#5b4a5e', '#c26b55', '#f3b77a'],
  ]
  const sky = r.pick(skies)
  const ridge = (y: number, amp: number, s: number) => {
    let d = `M0 180`
    for (let x = 0; x <= 320; x += 8) d += `L${x} ${(y + fbm2(x / 90, s, { octaves: 4, seed }) * amp).toFixed(1)}`
    return `${d}L320 180Z`
  }
  const sun = `<circle cx="${r.range(60, 260).toFixed(0)}" cy="${r.range(40, 80).toFixed(0)}" r="${r.range(9, 18).toFixed(0)}" fill="${sky[2]}"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${sky[0]}"/><stop offset=".55" stop-color="${sky[1]}"/><stop offset="1" stop-color="${sky[2]}"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/>${sun}<path d="${ridge(96, 46, 1)}" fill="${sky[0]}" opacity=".35"/><path d="${ridge(116, 40, 5)}" fill="${sky[0]}" opacity=".6"/><path d="${ridge(142, 30, 9)}" fill="#151a22" opacity=".92"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
