import { bosses, enemies } from '@gf/ai'
import { Combatant, hitSpec } from '@gf/combat'
import { type Entity, Transform } from '@gf/core'
import { Caster } from '@gf/magic'
import { Vector3 } from 'three'
import { didYouMean } from './check.ts'
import type { Kit } from './kit.ts'
import { weathers } from './sky.ts'

/**
 * What the developer console (backquote key) can do in a whole game, on top
 * of what the interface brings. `help` lists everything, and Tab completes
 * names.
 */
export function bindConsole(kit: Kit): void {
  const { game } = kit
  const ui = game.service('ui')
  const { world } = game
  const story = game.maybe('story')
  const combat = game.maybe('combat')

  const me = (): Entity => {
    if (kit.player === undefined) throw new Error('Start a game first')
    return kit.player
  }
  const known = (id: string | undefined, ids: string[], what: string): string => {
    if (!id) throw new Error(`Say which ${what}: ${ids.join(', ')}`)
    if (!ids.includes(id)) throw new Error(`No ${what} called "${id}".${didYouMean(id, ids) || ` There are: ${ids.join(', ')}`}`)
    return id
  }
  const ids = (kind: string) => story?.content.all(kind as 'place').map((d) => d.id) ?? []
  const foes = () => [...enemies.keys()].filter((id) => !bosses.has(id))
  const hour = () => {
    const h = story?.clock.hour ?? 0
    return `Day ${story?.clock.day}, ${Math.floor(h)}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`
  }

  if (ui.devTools)
    game.events.on('game:trouble', ({ system, error }) =>
      ui.hud.toast.emit({
        icon: 'warning',
        title: `${system}: ${error instanceof Error ? error.message : error}`.slice(0, 160),
        tone: 'bad',
      }),
    )

  // --- where and when ---

  ui.command('where', 'Print where you are, ready to paste into a content file', () => {
    const p = world.need(me(), Transform).position
    const near = story?.places.nearest(p)
    return `at: [${Math.round(p.x)}, ${Math.round(p.z)}], ${p.y.toFixed(1)} m up${near ? `, near ${near.id}` : ''}`
  })
  ui.command(
    'go',
    'go <place> or go <x> <z>: travel there at once',
    async ([a, b]) => {
      me()
      const to = b === undefined ? known(a, ids('place'), 'place') : ([Number(a), Number(b)] as const)
      await kit.travel(to, { hours: 0 })
      return typeof to === 'string' ? `You are at ${to}` : `You are at ${to.join(', ')}`
    },
    () => ids('place'),
  )
  if (story) {
    ui.command('hour', 'hour <0-24>: change the time of day', ([h]) => {
      if (h !== undefined) story.clock.set(story.clock.day, Number(h))
      return hour()
    })
    ui.command(
      'weather',
      'weather <name>: change it. "climate" hands it back to the climate',
      ([name]) => {
        story.clock.setWeather(known(name, ['climate', ...Object.keys(weathers)], 'weather'))
      },
      () => ['climate', ...Object.keys(weathers)],
    )
    ui.command('snow', 'snow <meters>: let that much lie on the ground, whatever the weather', ([depth]) => {
      if (depth !== undefined) kit.sky.snow = Math.max(0, Number(depth) || 0)
      return `${kit.sky.now.snowDepth.toFixed(2)} m of snow`
    })
    ui.command(
      'quest',
      'quest <id> [stage]: start a quest, or skip to one of its stages',
      ([id, stage]) => {
        const quest = known(id, ids('quest'), 'quest')
        if (!stage) story.quests.start(quest)
        else {
          if (story.quests.state(quest) !== 'active') story.quests.start(quest)
          story.quests.advance(quest, stage)
        }
        return `${quest} is ${story.quests.state(quest)}${story.quests.stage(quest) ? `, at ${story.quests.stage(quest)}` : ''}`
      },
      () => ids('quest'),
    )
    ui.command('story', 'Every part of the story, and how far along it is', () =>
      story.campaign
        .outline()
        .map((p) => `${{ act: '', chapter: '  ', beat: '    ' }[p.kind]}${p.id}: ${p.state}`)
        .join('\n'),
    )
    ui.command(
      'jump',
      'jump <act, chapter, or beat>: begin again at a later part of the story',
      async ([part]) => {
        const parts = story.campaign.outline().map((p) => p.id)
        await kit.newGame(known(part, parts, 'part of the story'))
      },
      () => story.campaign.outline().map((p) => p.id),
    )
  }

  // --- fighting ---

  const ai = game.maybe('ai')
  if (ai) {
    ui.command('foes', 'List enemies and bosses', () => `${foes().join(', ')}\nBosses: ${[...bosses.keys()].join(', ')}`)
    ui.command(
      'spawn',
      'spawn <enemy> [count]: put enemies in front of you',
      ([id, count = '1']) => {
        me()
        const kind = known(id, foes(), 'enemy')
        const n = Math.max(1, Math.min(60, Math.round(Number(count)) || 1))
        for (let i = 0; i < n; i++) ai.spawn(kind, kit.ahead(9 + 2 * Math.floor(i / 5), ((i % 5) - (Math.min(n, 5) - 1) / 2) * 2))
      },
      foes,
    )
    ui.command(
      'fight',
      'fight <boss>: start a boss fight right here',
      ([id]) => {
        me()
        ai.fight(known(id, [...bosses.keys()], 'boss'), kit.ahead(16), { start: true })
      },
      () => [...bosses.keys()],
    )
    ui.command('minds', 'Show or hide what everyone nearby senses, wants, and is doing', () => {
      const view = game.maybe('ai:view')
      if (!view) throw new Error('Nobody draws this without a screen')
      view.debug.toggle()
    })
  }
  if (combat) {
    ui.command('win', 'Defeat every enemy near you', () => {
      const p = world.need(me(), Transform).position
      const all = new Set<Entity>()
      world.each([Combatant, Transform], (e, c, t) => {
        // The arm of a giant falls with the giant.
        if (!c.dead && t.position.distanceTo(p) < 80 && combat.hostile(me(), e)) all.add(ai?.ownerOf(e) ?? e)
      })
      const end = hitSpec({ damage: 1e6, blockable: false, parryable: false, dodgeable: false, tags: ['console'] })
      for (const e of all) {
        // Bosses can't be hurt while they make an entrance, and hold on until their next phase has begun. Not this time.
        Object.assign(world.need(e, Combatant), { floor: 0, protected: false })
        combat.strike(e, end, { attacker: me(), at: world.need(e, Transform).position, direction: new Vector3(0, 0, -1) })
      }
      return `Struck ${all.size}`
    })
    let safe = false
    combat.modifiers.push((hit) => {
      if (safe && hit.target === kit.player) hit.damage = 0
    })
    ui.command('safe', 'Stop or start losing health', () => {
      safe = !safe
      return safe ? 'Nothing hurts you' : 'Things hurt again'
    })
    ui.command('heal', 'Fill health and magic', () => {
      const c = world.get(me(), Combatant)
      if (c) combat.heal(me(), c.maxHp)
      const caster = world.get(me(), Caster)
      if (caster) {
        caster.mana = caster.maxMana
        caster.cooldowns.clear()
      }
    })
  }

  // --- what you have ---

  const hero = game.maybe('rpg')?.hero
  if (hero) {
    ui.command(
      'give',
      'give <item> [count]',
      ([id, count = '1']) => {
        hero.give(known(id, ids('item'), 'item'), Number(count) || 1)
      },
      () => ids('item'),
    )
    ui.command('level', 'level <n>: go straight to a level', ([n]) => {
      if (n !== undefined) hero.levels.jumpTo(Number(n))
      return `Level ${hero.level}, ${hero.skills.points} skill points to spend`
    })
    const spells = () => [...(game.maybe('magic')?.book.keys() ?? [])]
    ui.command(
      'learn',
      'learn <spell>: add a spell to your book',
      ([id]) => {
        hero.teach('spell', known(id, spells(), 'spell'))
      },
      spells,
    )
  }
}
