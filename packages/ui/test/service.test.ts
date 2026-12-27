import { describe, expect, it } from 'vitest'
import { compareStats, uiBindings } from '../src/index.ts'
import { boot } from './boot.ts'

describe('settings', () => {
  it('turns the quality preset to custom when a part of it changes by hand, and back', async () => {
    const { ui } = await boot()
    const s = ui.settings
    s.set('graphics.quality', 'low')
    expect(s.text('graphics.shadows')).toBe('low')
    expect(s.on('graphics.reflections')).toBe(false)
    s.set('graphics.shadows', 'ultra')
    expect(s.text('graphics.quality')).toBe('custom')
    s.set('graphics.shadows', 'low')
    expect(s.text('graphics.quality')).toBe('low')
  })

  it('keeps ranges on their steps and inside their limits', async () => {
    const { ui } = await boot()
    ui.settings.set('accessibility.textSize', 9)
    expect(ui.settings.num('accessibility.textSize')).toBe(1.6)
    ui.settings.set('accessibility.textSize', 1.262)
    expect(ui.settings.num('accessibility.textSize')).toBeCloseTo(1.25)
    expect(() => ui.settings.set('graphics.shadows', 'enormous')).toThrow(/isn't allowed/)
    expect(() => ui.settings.set('graphics.sparkles', true)).toThrow(/No setting/)
  })

  it('survives a restart, language and controls included', async () => {
    const first = await boot()
    first.ui.settings.set('accessibility.highContrast', true)
    first.ui.settings.rebind('jump', 'KeyJ')
    first.ui.setLanguage('pseudo')
    const second = await boot({ storage: first.storage })
    expect(second.ui.settings.on('accessibility.highContrast')).toBe(true)
    expect(second.ui.settings.codes('jump')[0]).toBe('KeyJ')
    expect(second.ui.locale.language).toBe('pseudo')
  })

  it('ignores saved values that no longer make sense', async () => {
    const first = await boot()
    first.storage.set(
      'gf:test:settings',
      JSON.stringify({
        values: { 'graphics.shadows': 'gone', 'accessibility.textSize': 'big', 'accessibility.highContrast': true },
        bindings: {},
      }),
    )
    const { ui } = await boot({ storage: first.storage })
    expect(ui.settings.text('graphics.shadows')).toBe('high')
    expect(ui.settings.num('accessibility.textSize')).toBe(1)
    expect(ui.settings.on('accessibility.highContrast')).toBe(true)
  })

  it('starts fresh when the saved settings are damaged', async () => {
    const first = await boot()
    first.storage.set('gf:test:settings', '{"values":')
    const { ui } = await boot({ storage: first.storage })
    expect(ui.settings.num('accessibility.textSize')).toBe(1)
  })

  it('hides settings that depend on one that is off', async () => {
    const { ui } = await boot()
    const shown = () => ui.settings.section('accessibility').map((d) => d.id)
    expect(shown()).toContain('accessibility.subtitleSize')
    ui.settings.set('accessibility.subtitles', false)
    expect(shown()).not.toContain('accessibility.subtitleSize')
  })

  it('tells the game about every change, and about everything once at the start', async () => {
    const { game, ui } = await boot()
    const heard: Record<string, unknown> = {}
    game.events.on('settings:change', ({ id, value }) => {
      heard[id] = value
    })
    ui.settings.set('graphics.quality', 'low')
    expect(heard['graphics.quality']).toBe('low')
    expect(heard['graphics.shadows']).toBe('low')
    ui.settings.announce()
    expect(Object.keys(heard)).toEqual(expect.arrayContaining([...ui.settings.defs.keys()]))
  })

  it('changes how the mouse, the sticks, and the shaking of the pad feel', async () => {
    const { game, ui } = await boot()
    const shakes: number[] = []
    game.input._rumble = (strong) => void shakes.push(strong)
    game.input.device = 'gamepad'
    const mouse = game.input.settings.mouseSensitivity
    ui.settings.set('controls.mouseSensitivity', 2)
    expect(game.input.settings.mouseSensitivity).toBeCloseTo(mouse * 2)
    game.input.rumble(0.8, 0.4, 0.1)
    ui.settings.set('controls.vibration', 0.5)
    game.input.rumble(0.8, 0.4, 0.1)
    ui.settings.set('controls.vibration', 0)
    game.input.rumble(0.8, 0.4, 0.1)
    expect(shakes).toEqual([0.8, 0.4])
  })

  it('slows the whole game when asked', async () => {
    const { game, ui } = await boot()
    ui.settings.set('accessibility.gameSpeed', 0.6)
    expect(game.time.baseScale).toBe(0.6)
    ui.settings.reset('accessibility')
    expect(game.time.baseScale).toBe(1)
  })
})

describe('rebinding', () => {
  it('takes a control from the action that had it, and says which', async () => {
    const { ui } = await boot()
    const s = ui.settings
    const code = s.codes('interact').find((c) => !c.startsWith('Pad:')) as string
    expect(s.rebind('jump', code)).toBe('interact')
    expect(s.codes('jump')[0]).toBe(code)
    expect(s.codes('interact')).not.toContain(code)
  })

  it('leaves pad controls alone when a key changes, and the other way round', async () => {
    const { ui } = await boot()
    const s = ui.settings
    const pad = s.codes('jump').filter((c) => c.startsWith('Pad:'))
    const keys = s.codes('jump').filter((c) => !c.startsWith('Pad:'))
    s.rebind('jump', 'KeyJ')
    expect(s.codes('jump').filter((c) => c.startsWith('Pad:'))).toEqual(pad)
    s.rebind('jump', 'Pad:RS')
    expect(s.codes('jump')).toContain('KeyJ')
    s.reset('controls')
    expect(s.codes('jump').filter((c) => !c.startsWith('Pad:'))).toEqual(keys)
  })

  it('changes what the player is shown', async () => {
    const { ui } = await boot()
    ui.settings.rebind('interact', 'KeyG')
    expect(ui.controlFor('interact')).toBe('G')
  })

  it('never lets a player lose the controls of the menus', async () => {
    const { ui } = await boot()
    expect(ui.settings.actions.some((a) => a.startsWith('ui.'))).toBe(false)
    ui.settings.rebind('jump', 'Escape')
    expect(ui.game.input.bindings.buttons['ui.back']).toEqual(uiBindings['ui.back'])
  })
})

describe('screens', () => {
  it('pauses and takes input while open, and gives both back', async () => {
    const { game, ui } = await boot()
    expect(game.input.context).toBe('gameplay')
    ui.screens.open('pause')
    expect(game.time.paused).toBe(true)
    expect(game.input.context).toBe('ui')
    ui.screens.open('settings')
    expect(ui.screens.back()).toBe(true)
    expect(ui.screens.isOpen('pause')).toBe(true)
    expect(game.time.paused).toBe(true)
    ui.screens.back()
    expect(game.time.paused).toBe(false)
    expect(game.input.context).toBe('gameplay')
  })

  it('trades places within a group instead of stacking', async () => {
    const { game, ui } = await boot()
    ui.screens.open('inventory')
    ui.screens.open('map')
    expect(ui.screens.list.value.map((s) => s.def.id)).toEqual(['map'])
    expect(ui.screens.list.value[0].switched).toBe(true)
    ui.screens.back()
    expect(game.time.paused).toBe(false)
  })

  it('answers whoever opened it', async () => {
    const { ui } = await boot()
    const yes = ui.confirm({ title: 'Sure?' })
    ui.screens.close('confirm', true)
    expect(await yes).toBe(true)
    const no = ui.confirm({ title: 'Sure?' })
    ui.screens.back()
    expect(await no).toBe(false)
  })

  it('answers everyone when the same screen is asked for twice', async () => {
    const { ui } = await boot()
    const both = [ui.screens.open('shop'), ui.screens.open('shop')]
    expect(ui.screens.list.value).toHaveLength(1)
    ui.screens.close('shop', 'sold')
    expect(await Promise.all(both)).toEqual(['sold', 'sold'])
  })

  it('keeps some screens open when the player presses back', async () => {
    const { ui } = await boot()
    ui.screens.open('title')
    expect(ui.screens.back()).toBe(false)
    expect(ui.screens.isOpen('title')).toBe(true)
  })

  it('shows a card over play for its time, then leaves', async () => {
    const { game, ui } = await boot()
    ui.screens.open('chapter', { number: 'one', title: 'Landfall' })
    expect(ui.screens.top.value).toBeNull()
    expect(ui.screens.hudVisible.value).toBe(false)
    game.advance(5.2)
    expect(ui.screens.list.value).toEqual([])
    expect(ui.screens.hudVisible.value).toBe(true)
  })

  it('stays a moment to animate out, but stops taking input at once', async () => {
    const { game, ui } = await boot({ instant: false })
    ui.screens.open('pause')
    ui.screens.back()
    expect(ui.screens.list.value[0].leaving).toBe(true)
    expect(game.input.context).toBe('gameplay')
    game.advance(0.5)
    expect(ui.screens.list.value).toEqual([])
  })

  it('opens from the keys a player has chosen', async () => {
    const { game, ui } = await boot()
    ui.settings.rebind('inventory', 'KeyB')
    game.input.setCode('KeyB', 1)
    game.tick(1 / 60)
    expect(ui.screens.isOpen('inventory')).toBe(true)
    // The same key, still down, doesn't leak into the menu.
    game.tick(1 / 60)
    expect(ui.screens.list.value).toHaveLength(1)
  })

  it('names the problem when a screen does not exist', async () => {
    const { ui } = await boot()
    expect(() => ui.screens.open('cellar')).toThrow(/ui.screens.define/)
  })
})

describe('comparing items', () => {
  const stat = (id: string, value: number, more = {}) => ({ id, label: id, value, ...more })
  it('knows that less can be better', () => {
    const worn = [stat('power', 10), stat('weight', 3, { better: 'lower' })]
    const found = [stat('power', 12), stat('weight', 5, { better: 'lower' })]
    const [power, weight] = compareStats(worn, found)
    expect(power).toMatchObject({ change: 2, verdict: 'better' })
    expect(weight).toMatchObject({ change: 2, verdict: 'worse' })
  })
  it('includes what one of the two lacks', () => {
    const all = compareStats([stat('armor', 4)], [stat('power', 12)])
    expect(all.find((s) => s.id === 'power')).toMatchObject({ from: 0, change: 12 })
    expect(all.find((s) => s.id === 'armor')).toMatchObject({ from: 4, change: -4, verdict: 'worse' })
  })
})

describe('without a browser', () => {
  it('keeps all of its state and draws nothing', async () => {
    const { game, ui } = await boot({ root: null })
    ui.screens.open('inventory')
    game.advance(1)
    expect(ui.nav).toBeNull()
    expect(ui.screens.isOpen('inventory')).toBe(true)
  })
})
