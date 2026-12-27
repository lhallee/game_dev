import { act } from 'preact/test-utils'
import { vi } from 'vitest'
import { type BootOptions, boot } from './boot.ts'

/** The test DOM has no layout and no canvas, so give elements a size and drawing somewhere to go. */
export function fakeLayout() {
  let n = 0
  const places = new WeakMap<Element, DOMRect>()
  Element.prototype.getBoundingClientRect = function () {
    // One long column, in document order.
    let r = places.get(this)
    if (!r) places.set(this, (r = new DOMRect(0, n++ * 40, 200, 30)))
    return r
  }
  const pixels = new Uint8ClampedArray(4 * 512 * 512)
  const nothing: unknown = new Proxy(() => {}, {
    get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'data' ? pixels : key === 'width' ? 40 : nothing),
    apply: () => nothing,
    set: () => true,
  })
  HTMLCanvasElement.prototype.getContext = (() => nothing) as never
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
      closePath() {}
      arc() {}
      rect() {}
      quadraticCurveTo() {}
      bezierCurveTo() {}
      addPath() {}
    },
  )
}

export async function stage(o: BootOptions = {}) {
  document.body.innerHTML = '<div id="ui"></div>'
  const root = document.getElementById('ui') as HTMLElement
  let b = {} as Awaited<ReturnType<typeof boot>>
  await act(async () => {
    b = await boot({ root, ...o })
  })
  const { ui } = b
  const el = root.firstElementChild as HTMLElement
  return {
    ...b,
    el,
    /** Do something, then let the interface catch up. */
    do: async (fn: () => unknown = () => {}) => {
      await act(async () => {
        await fn()
      })
      await act(async () => {})
    },
    show: async (id: string, props: Record<string, unknown> = {}) => {
      await act(async () => {
        ui.screens.closeAll()
        ui.screens.open(id, props)
      })
      await act(async () => {})
    },
    /** Run the game for some frames, as the player's browser would. */
    run: async (seconds: number) => {
      await act(async () => {
        for (let t = 0; t < seconds; t += 1 / 60) b.game.tick(1 / 60)
      })
    },
    end: () => b.game.dispose?.(),
  }
}

/** What each screen needs to be told, for the ones that need anything. */
export const props: Record<string, Record<string, unknown>> = {
  chapter: { number: '⟨two⟩', title: '⟨The Drowned Bell⟩', detail: '⟨Harrow Reach⟩' },
  'boss-intro': { name: '⟨The Bellman⟩', title: '⟨Keeper of the drowned hour⟩' },
  confirm: { title: '⟨Overwrite?⟩', text: '⟨Eleven hours played⟩', confirm: '⟨Overwrite⟩', danger: true },
}

/** The name a screen reader would say for a control. */
export function nameOf(el: Element): string {
  const by = el.getAttribute('aria-labelledby')
  if (by)
    return by
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim()
  const label = el.getAttribute('aria-label')
  if (label) return label.trim()
  const parts: string[] = []
  const walk = (n: Node) => {
    if (n.nodeType === 3) parts.push(n.textContent ?? '')
    else if (n instanceof Element && n.getAttribute('aria-hidden') !== 'true') {
      const own = n.getAttribute('aria-label') ?? n.getAttribute('alt')
      if (own) parts.push(own)
      else for (const c of n.childNodes) walk(c)
    }
  }
  for (const c of el.childNodes) walk(c)
  const text = parts.join(' ').trim()
  if (text) return text
  const id = el.id && document.querySelector(`label[for="${el.id}"]`)
  return ((id || el.closest('label'))?.textContent ?? el.getAttribute('title') ?? el.getAttribute('placeholder') ?? '').trim()
}

/** Every piece of text a player could see or hear. */
export function texts(root: Element): { text: string; where: string }[] {
  const out: { text: string; where: string }[] = []
  const at = (e: Element | null) => (e ? `${e.tagName.toLowerCase()}.${String(e.getAttribute('class') ?? '').split(' ')[0]}` : '')
  const walk = (n: Node) => {
    if (n.nodeType === 3) {
      const text = (n.textContent ?? '').trim()
      if (text) out.push({ text, where: at(n.parentElement) })
    } else if (n instanceof Element && !['STYLE', 'SCRIPT'].includes(n.tagName.toUpperCase())) {
      for (const a of ['aria-label', 'title', 'alt', 'placeholder', 'aria-valuetext', 'aria-description']) {
        const v = n.getAttribute(a)?.trim()
        if (v) out.push({ text: v, where: `${at(n)}[${a}]` })
      }
      for (const c of n.childNodes) walk(c)
    }
  }
  walk(root)
  return out
}
