// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { broadside, builtInScreens, folio, meridian, PSEUDO, strike } from '../src/index.ts'
import { FOCUSABLE } from '../src/input/nav.ts'
import { fakeLayout, nameOf, props, stage, texts } from './dom.ts'

beforeAll(fakeLayout)
const errors: string[] = []
beforeEach(() => {
  errors.length = 0
  for (const k of ['error', 'warn'] as const) vi.spyOn(console, k).mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
})
afterEach(() => vi.restoreAllMocks())

const ids = builtInScreens.map((s) => s.id)

describe('every screen', () => {
  for (const theme of [folio, strike, broadside, meridian])
    it(`opens in ${theme.name} without complaint, and every control has a name`, async () => {
      const s = await stage({ theme })
      for (const id of ids) {
        await s.show(id, props[id])
        const view = s.el.querySelector(`[data-scope="${id}"], [data-screen="${id}"]`) ?? s.el
        expect(errors, id).toEqual([])
        const seen = texts(view)
        expect(seen.length, `${id} shows something`).toBeGreaterThan(0)
        // Signs of a missing value or a missing translation.
        expect(
          seen.filter((x) => /undefined|NaN|\[object|^[a-z]+(\.[a-zA-Z]+)+$/.test(x.text)),
          id,
        ).toEqual([])
        const nameless = [...view.querySelectorAll(FOCUSABLE)].filter((e) => !nameOf(e)).map((e) => e.outerHTML.slice(0, 160))
        expect(nameless, id).toEqual([])
        const all = [...s.el.querySelectorAll('[id]')].map((e) => e.id)
        expect(
          all.filter((x, i) => all.indexOf(x) !== i),
          `${id} repeats an id`,
        ).toEqual([])
      }
      s.end()
    })

  it('says nothing that skips localization', async () => {
    const s = await stage({ mark: (t) => `⟨${t}⟩` })
    await s.do(() => {
      s.ui.setLanguage(PSEUDO)
    })
    const bare: string[] = []
    // Translated text is in [brackets], and the sample game's own text is in ⟨brackets⟩. Whatever has letters after removing both was typed in.
    const strip = (t: string) => t.replace(/\[[^[\]]*(\[[^\]]*\][^[\]]*)*\]/g, '').replace(/⟨[^⟩]*⟩/g, '')
    for (const id of ids) {
      await s.show(id, props[id])
      const view = s.el.querySelector(`[data-scope="${id}"], [data-screen="${id}"]`) ?? s.el
      for (const { text, where } of texts(view)) if (/\p{L}{2,}/u.test(strip(text))) bare.push(`${id}: "${text}" in ${where}`)
    }
    expect(bare).toEqual([])
    s.end()
  })

  it('turns around for languages read from right to left', async () => {
    const s = await stage()
    await s.do(() => {
      s.ui.locale.add('he', { 'pause.title': 'הפסקה' })
      s.ui.setLanguage('he')
    })
    expect(s.el.dir).toBe('rtl')
    await s.show('pause')
    expect(s.el.textContent).toContain('הפסקה')
    for (const id of ids) await s.show(id, props[id])
    expect(errors).toEqual([])
    s.end()
  })
})

describe('at rest', () => {
  /** What changes on the page while time passes and nothing happens. */
  const churn = async (s: Awaited<ReturnType<typeof stage>>, seconds: number) => {
    const seen: string[] = []
    const name = (n: Node) =>
      n instanceof Element ? `${n.tagName.toLowerCase()}.${n.getAttribute('class') ?? ''}` : `text in ${n.parentElement?.className}`
    const o = new MutationObserver((list) => {
      for (const m of list) seen.push(`${m.type} ${m.attributeName ?? ''} on ${name(m.target)}`)
    })
    o.observe(s.el, { subtree: true, childList: true, attributes: true, characterData: true })
    const set = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty').mockClear()
    await s.run(seconds)
    await new Promise((r) => setTimeout(r))
    o.disconnect()
    return [...seen, ...set.mock.calls.map(([k]) => `style ${k}`)]
  }

  it('the HUD touches nothing', async () => {
    const s = await stage()
    await s.do(() => {
      s.ui.hud.toast.emit({ title: 'Salt Thyme', icon: 'herb' })
    })
    // Let the sample's toasts and timers run out first.
    await s.run(12)
    expect(await churn(s, 1)).toEqual([])
    s.end()
  })
  it('no open screen touches anything', async () => {
    const s = await stage()
    const busy: string[] = []
    // These three move by design: a typing line, a playing scene, and a countdown bar.
    for (const id of ids.filter((x) => !['loading', 'credits', 'chapter', 'boss-intro'].includes(x))) {
      await s.show(id, props[id])
      await s.run(6)
      const n = await churn(s, 1)
      if (n.length) busy.push(`${id}: ${n.length}, such as ${[...new Set(n)].slice(0, 3).join('; ')}`)
    }
    expect(busy).toEqual([])
    s.end()
  })
})
