// @vitest-environment happy-dom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { broadside, folio, meridian, strike, themeVariables } from '../src/index.ts'
import { stylesheet } from '../src/sheet.ts'
import { fakeLayout, nameOf, stage } from './dom.ts'

beforeAll(fakeLayout)
type Stage = Awaited<ReturnType<typeof stage>>

const $ = (s: Stage, q: string) => s.el.querySelector<HTMLElement>(q)
const at = (id: string) => `[data-nav-id="${id}"]`
const focused = () => (document.activeElement as HTMLElement | null)?.dataset.navId

/** Push a control down for a while, then let go. */
async function press(s: Stage, code: string, seconds = 1 / 30) {
  s.game.input.setCode(code, 1)
  await s.run(seconds)
  s.game.input.setCode(code, 0)
  await s.run(1 / 30)
  await s.do()
}

describe('focus', () => {
  it('goes into a screen when it opens, and back to where it was when it closes', async () => {
    const s = await stage()
    await s.show('pause')
    expect(s.el.querySelector('[data-scope="pause"]')?.contains(document.activeElement)).toBe(true)
    await press(s, 'Pad:Down')
    const before = focused()
    await s.do(() => void s.ui.screens.open('settings'))
    expect(s.el.querySelector('[data-scope="settings"]')?.contains(document.activeElement)).toBe(true)
    await press(s, 'Pad:B')
    expect(s.ui.screens.isOpen('settings')).toBe(false)
    expect(focused()).toBe(before)
    await press(s, 'Pad:B')
    expect(s.el.contains(document.activeElement)).toBe(false)
    s.end()
  })

  it('moves and presses with a controller alone', async () => {
    const s = await stage()
    await s.show('pause')
    const all = [...s.el.querySelectorAll<HTMLElement>('[data-scope="pause"] button')]
    const settings = all.findIndex((b) => nameOf(b).startsWith('Settings'))
    expect(settings).toBeGreaterThan(0)
    for (let i = 0; i < all.length && document.activeElement !== all[settings]; i++) await press(s, 'Pad:Down')
    expect(document.activeElement).toBe(all[settings])
    await press(s, 'Pad:A')
    expect(s.ui.screens.isOpen('settings')).toBe(true)
    s.end()
  })

  it('stays inside the open screen when Tab goes past the end', async () => {
    const s = await stage()
    await s.show('confirm', { title: 'Sure?' })
    const seen = new Set<Element | null>()
    for (let i = 0; i < 6; i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab', bubbles: true }))
      seen.add(document.activeElement)
    }
    expect(seen.size).toBe(2)
    for (const e of seen) expect($(s, '[data-scope="confirm"]')?.contains(e)).toBe(true)
    s.end()
  })
})

describe('a game that needs fewer screens', () => {
  it('takes them out along with everything that leads to them', async () => {
    const s = await stage()
    s.ui.screens.remove('photo', 'spellbook', 'new-game', 'credits')
    s.game.input.setCode('KeyP', 1)
    await s.run(1 / 30)
    expect(s.ui.screens.list.value).toEqual([])
    const ids = () => [...s.el.querySelectorAll<HTMLElement>('[data-nav-id]')].map((e) => e.dataset.navId)
    await s.show('pause')
    expect(ids()).toContain('settings')
    expect(ids()).not.toContain('photo')
    await s.show('inventory')
    expect($(s, '[role="tab"][aria-label="Skills"]')).toBeTruthy()
    expect($(s, '[role="tab"][aria-label="Spellbook"]')).toBeNull()
    let started = 0
    s.ui.menus.newGame.actions.start = () => started++
    await s.show('title')
    expect(ids()).not.toContain('credits')
    await s.do(() => $(s, at('new'))?.click())
    expect(started).toBe(1)
    s.end()
  })
})

describe('the mouse', () => {
  it('belongs to menus while one is open, and to the game again after', async () => {
    let locked = false
    let asked = 0
    const pointer = {
      lockPointer: () => {
        asked++
        locked = true
      },
      unlockPointer: () => {
        locked = false
      },
    }
    const s = await stage({ pointer })
    expect(asked).toBe(0)
    await s.show('pause')
    expect(locked).toBe(false)
    await s.do(() => s.ui.screens.closeAll())
    expect(asked).toBe(1)
    const click = (on: Element) => on.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true }))
    click(document.body)
    expect(asked).toBe(2)
    click(s.el)
    await s.show('pause')
    click(document.body)
    expect(asked).toBe(2)
    s.end()
  })
})

describe('spending attribute points', () => {
  it('moves by one for each press, however often the page was redrawn', async () => {
    const s = await stage()
    await s.show('character')
    const box = $(s, '[role="spinbutton"]') as HTMLElement
    const now = () => Number(box.getAttribute('aria-valuenow'))
    const start = now()
    await s.do(() => s.ui.nav?.focus(box))
    await press(s, 'Pad:Right')
    expect(now()).toBe(start + 1)
    await press(s, 'Pad:Right')
    expect(now()).toBe(start + 2)
    await press(s, 'Pad:Left')
    expect(now()).toBe(start + 1)
    s.end()
  })
})

describe('holding to confirm', () => {
  const made = (s: Stage) => {
    let n = 0
    s.ui.menus.craft.actions.craft = () => void n++
    return () => n
  }
  const ready = async (s: Stage) => {
    await s.show('craft')
    await s.do(() => s.ui.nav?.focus($(s, at('make'))))
    expect(focused()).toBe('make')
  }

  it('takes a full hold, and counts it once', async () => {
    const s = await stage()
    const count = made(s)
    await ready(s)
    await press(s, 'Pad:A', 0.3)
    expect(count()).toBe(0)
    await s.run(0.5)
    await press(s, 'Pad:A', 2)
    expect(count()).toBe(1)
    s.end()
  })
  it('is a plain press for players who turned it off, and for screen readers', async () => {
    const s = await stage()
    const count = made(s)
    await ready(s)
    await s.do(() => $(s, at('make'))?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })))
    expect(count()).toBe(1)
    await s.do(() => s.ui.settings.set('accessibility.skipHolds', true))
    await press(s, 'Pad:A')
    expect(count()).toBe(2)
    s.end()
  })
  it('does not finish by itself when Enter is only tapped', async () => {
    const s = await stage()
    const count = made(s)
    await ready(s)
    const b = $(s, at('make'))
    b?.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }))
    b?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
    b?.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }))
    await s.run(1.5)
    expect(count()).toBe(0)
    s.end()
  })
})

describe('changing controls', () => {
  it('waits for a key, binds it, and says what it was taken from', async () => {
    const s = await stage()
    await s.show('settings', { section: 'controls' })
    const taken = s.ui.settings.codes('interact')[0]
    await s.do(() => $(s, at('bind-jump-0-false'))?.click())
    await new Promise((r) => setTimeout(r, 160))
    await s.do(async () => {
      s.game.input.setCode(taken, 1)
      await new Promise((r) => setTimeout(r, 20))
    })
    expect(s.ui.settings.codes('jump')[0]).toBe(taken)
    expect(s.ui.settings.codes('interact')).not.toContain(taken)
    expect(s.el.textContent).toContain('no longer does')
    expect(nameOf($(s, at('bind-jump-0-false')) as Element)).toContain('Jump')
    // The menu is listening again.
    expect(s.game.input.context).toBe('ui')
    s.end()
  })
})

describe('the HUD', () => {
  const hud = async (o = {}) => {
    const s = await stage(o)
    await s.do()
    return s
  }
  it('shows health to eyes and to screen readers', async () => {
    const s = await hud()
    await s.do(() => {
      s.ui.hud.health.value = { value: 30, max: 120 }
    })
    const bar = $(s, '.vitals .bar-health')
    expect(bar?.getAttribute('aria-valuenow')).toBe('30')
    expect(bar?.getAttribute('aria-valuemax')).toBe('120')
    expect(bar && nameOf(bar)).toBeTruthy()
    s.end()
  })

  it('shows the control for the device in use, and follows rebinding', async () => {
    const s = await hud()
    await s.do(() => {
      s.ui.hud.prompt.value = { action: 'interact', label: 'Open the gate' }
    })
    const text = () => $(s, '.prompt')?.textContent ?? ''
    expect(text()).toContain('Open the gate')
    expect(text()).toContain('E')
    await s.do(() => void s.ui.settings.rebind('interact', 'KeyG'))
    expect($(s, '.prompt kbd')?.textContent).toBe('G')
    s.game.input.device = 'gamepad'
    await s.run(1 / 30)
    await s.do()
    expect($(s, '.prompt kbd')).toBeNull()
    expect($(s, '.prompt svg')).not.toBeNull()
    s.end()
  })

  it('lets a boss go once it is beaten, even for players who keep everything on screen', async () => {
    const s = await hud()
    await s.do(() => s.ui.settings.set('accessibility.hudAlways', true))
    const on = (part: string) => $(s, part)?.hasAttribute('data-on')
    await s.run(0.1)
    expect(on('.boss')).toBe(false)
    expect(on('.objectives')).toBe(true)
    await s.do(() => {
      s.ui.hud.boss.value = { id: 'giant', name: 'The Giant', hp: 50, maxHp: 100, phase: 1, phases: 2 }
    })
    await s.run(0.1)
    expect(on('.boss')).toBe(true)
    await s.do(() => {
      s.ui.hud.boss.value = null
    })
    // Its empty bar stays for a moment, so that people see the last of it go.
    await s.run(0.3)
    expect(on('.boss')).toBe(true)
    await s.run(0.5)
    expect(on('.boss')).toBe(false)
    s.end()
  })

  it('goes away under menus and title cards, and comes back', async () => {
    const s = await hud()
    const hidden = () => $(s, '.hud')?.hasAttribute('data-hidden')
    expect(hidden()).toBe(false)
    await s.show('chapter', { number: 'one', title: 'Landfall' })
    expect(hidden()).toBe(true)
    await s.run(5.5)
    await s.do()
    expect(hidden()).toBe(false)
    s.end()
  })

  it('draws a plate over each ally and each hurt enemy, as the player prefers', async () => {
    const s = await hud()
    const foe = (id: number, hp: number) => ({ id, name: `Foe ${id}`, hp, maxHp: 100, at: { x: 0, y: 0, z: 0 } })
    await s.do(() => {
      s.ui.hud.lockOn.value = null
      s.ui.hud.plates.value = [foe(1, 70), foe(2, 40), foe(3, 100), { ...foe(4, 100), kind: 'ally' }]
    })
    expect([...s.el.querySelectorAll('.plate-name')].map((e) => e.textContent?.trim())).toEqual(['Foe 1', 'Foe 2', 'Foe 4'])
    await s.do(() => {
      s.ui.hud.plates.value = [foe(2, 10)]
    })
    expect(s.el.querySelectorAll('.plate')).toHaveLength(1)
    await s.do(() => s.ui.settings.set('gameplay.enemyHealth', 'never'))
    expect(s.el.querySelectorAll('.plate')).toHaveLength(0)
    s.end()
  })

  it('writes down what is said, unless the player turned that off', async () => {
    const s = await hud()
    const say = () => {
      s.ui.hud.subtitle.value = { speaker: 'Ana', text: 'Mind the step.' }
    }
    await s.do(say)
    expect(s.el.textContent).toContain('Mind the step.')
    await s.do(() => s.ui.settings.set('accessibility.subtitles', false))
    expect(s.el.textContent).not.toContain('Mind the step.')
    s.end()
  })

  it('shows a pickup for a while', async () => {
    const s = await hud()
    await s.run(10)
    await s.do(() => s.ui.hud.toast.emit({ title: 'Salt Thyme', count: 3 }))
    const shown = () => [...s.el.querySelectorAll('.toast')].map((e) => e.textContent).join()
    expect(shown()).toContain('Salt Thyme')
    await s.run(9)
    await s.do()
    expect(shown()).toBe('')
    s.end()
  })
})

describe('touch controls in a language read from the right', () => {
  it('keep the HUD on its usual sides, because thumbs stay where they are', async () => {
    const s = await stage()
    const hud = () => $(s, '.hud')?.getAttribute('dir')
    await s.do(() => void (s.ui.locale.language = 'ar'))
    expect(s.el.querySelector('.gf')?.getAttribute('dir') ?? s.el.getAttribute('dir')).toBe('rtl')
    expect(hud()).toBeNull()
    await s.do(() => s.ui.settings.set('controls.touch', 'on'))
    await s.run(1 / 30)
    expect($(s, '.touch')).toBeTruthy()
    expect(hud()).toBe('ltr')
    await s.do(() => s.ui.settings.set('controls.touch', 'off'))
    await s.run(1 / 30)
    expect($(s, '.touch')).toBeNull()
    expect(hud()).toBeNull()
    s.end()
  })
})

describe('scenes', () => {
  it('show what is said while the HUD is away, with title cards over them', async () => {
    const s = await stage()
    await s.do(() => {
      s.ui.hud.subtitle.value = null
      s.ui.screens.open('cutscene')
    })
    expect($(s, '.hud')?.hasAttribute('data-hidden')).toBe(true)
    await s.do(() => {
      s.ui.hud.subtitle.value = { speaker: 'Ana', text: 'The tide turned at noon.' }
    })
    const said = () => $(s, '.subtitles')?.textContent ?? ''
    expect(said()).toContain('The tide turned at noon.')
    await s.do(() => void s.ui.screens.open('chapter', { title: 'Landfall' }))
    expect(said()).toContain('The tide turned at noon.')
    // A choice inside a scene shows the line itself.
    await s.do(() => void s.ui.screens.open('dialogue'))
    expect(said()).toBe('')
    await s.do(() => s.ui.screens.close('dialogue'))
    expect(said()).toContain('The tide turned at noon.')
    s.end()
  })
})

describe('conversation', () => {
  it('types a line, finishes it on the first press, and moves on with the second', async () => {
    const s = await stage({ instant: false })
    await s.do(() => void s.ui.screens.open('dialogue'))
    const first = s.ui.menus.dialogue.line.value?.text
    const next = $(s, at('advance'))
    const typed = () => $(s, '.talk-rest')?.textContent
    await s.run(0.3)
    expect(typed()).not.toBe('')
    // The whole line is there for screen readers from the start.
    expect($(s, '.talk-text .sr')?.textContent).toBe(first)
    await s.do(() => next?.click())
    expect(typed()).toBe('')
    expect(s.ui.menus.dialogue.line.value?.text).toBe(first)
    await s.do(() => next?.click())
    expect(s.ui.menus.dialogue.line.value?.text).not.toBe(first)
    s.end()
  })
  it('does not let a player take a choice they haven’t earned', async () => {
    const s = await stage()
    const chosen: string[] = []
    await s.show('dialogue')
    await s.do(() => s.ui.menus.dialogue.actions.skip())
    s.ui.menus.dialogue.actions.choose = (id) => void chosen.push(id)
    await s.do(() => {
      s.ui.menus.dialogue.choices.value = [
        { id: 'open', text: 'Ask nicely' },
        { id: 'shut', text: 'Order them', locked: 'Needs Resolve 12' },
      ]
    })
    expect(focused()).toBe('choice-open')
    await s.do(() => $(s, at('choice-shut'))?.click())
    await s.do(() => $(s, at('choice-open'))?.click())
    expect(chosen).toEqual(['open'])
    s.end()
  })
})

describe('styles', () => {
  it('use no variable that nothing sets', async () => {
    const s = await stage()
    s.end()
    const src = join(import.meta.dirname, '../src')
    const code = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => readFileSync(join(src, f), 'utf8'))
      .join('\n')
    // Set in CSS, in a style attribute, or from code.
    const set = new Set([...code.matchAll(/(--[\w-]+)['"`]?\s*[:,]/g)].map((m) => m[1]))
    const css = stylesheet()
    for (const theme of [folio, strike, broadside, meridian]) {
      const has = new Set([...set, ...Object.keys(themeVariables(theme))])
      // `var(--x, fallback)` is allowed to be missing.
      const used = [...`${css}\n${theme.css ?? ''}`.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1])
      const art = (k: string) => k.startsWith('--art-') && !(theme.css ?? '').includes(`var(${k})`)
      expect(
        [...new Set(used)].filter((k) => !has.has(k) && !art(k)),
        theme.name,
      ).toEqual([])
    }
  })
})
