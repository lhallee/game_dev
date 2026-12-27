export type Dir = 'up' | 'down' | 'left' | 'right'
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Which box does the player mean when they push a direction? The nearest one
 * that way, strongly preferring ones in line with where they are.
 * Returns an index into `others`, or -1.
 */
export function pickNext(from: Box, others: readonly Box[], dir: Dir): number {
  // Turn everything so the direction of travel is +x, then only solve one case.
  const turn = (b: Box): Box =>
    dir === 'right'
      ? b
      : dir === 'left'
        ? { x: -b.x - b.w, y: b.y, w: b.w, h: b.h }
        : dir === 'down'
          ? { x: b.y, y: b.x, w: b.h, h: b.w }
          : { x: -b.y - b.h, y: b.x, w: b.h, h: b.w }
  const a = turn(from)
  let best = -1
  let bestScore = Number.POSITIVE_INFINITY
  others.forEach((o, i) => {
    const b = turn(o)
    const ahead = b.x + b.w / 2 - (a.x + a.w / 2)
    const inLine = b.y >= a.y - 1 && b.y + b.h <= a.y + a.h + 1
    // It must really be further along. In a column, the next item is often just wider or narrower.
    if (ahead <= 1 || b.x <= a.x + 1 || (b.x + b.w <= a.x + a.w + 1 && !inLine)) return
    const gap = Math.max(0, b.x - (a.x + a.w))
    const cross = Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h))
    const drift = Math.abs(b.y + b.h / 2 - (a.y + a.h / 2))
    const overlap = b.x < a.x + a.w - 1 ? 40 : 0
    const score = gap + cross * 3 + drift * 0.18 + overlap
    if (score < bestScore) {
      bestScore = score
      best = i
    }
  })
  return best
}

/** The box at the far end, for wrapping around when nothing lies ahead. */
export function pickWrap(from: Box, others: readonly Box[], dir: Dir): number {
  const vertical = dir === 'up' || dir === 'down'
  const sign = dir === 'down' || dir === 'right' ? 1 : -1
  let best = -1
  let bestScore = Number.POSITIVE_INFINITY
  others.forEach((b, i) => {
    const main = (vertical ? b.y : b.x) * sign
    const drift = vertical ? Math.abs(b.x + b.w / 2 - (from.x + from.w / 2)) : Math.abs(b.y + b.h / 2 - (from.y + from.h / 2))
    // Only wrap within the same column or row.
    const inLine = vertical ? drift < (b.w + from.w) / 2 : drift < (b.h + from.h) / 2
    if (!inLine) return
    const score = main + drift * 0.1
    if (score < bestScore) {
      bestScore = score
      best = i
    }
  })
  return best
}

/** Turns a held direction into a first step, a pause, then steady repeats. */
export class Repeater {
  private dir: Dir | null = null
  private wait = 0
  private readonly delay: number
  private readonly every: number
  constructor(delay = 0.34, every = 0.085) {
    this.delay = delay
    this.every = every
  }
  update(dir: Dir | null, dt: number): Dir | null {
    if (dir !== this.dir) {
      this.dir = dir
      this.wait = this.delay
      return dir
    }
    if (!dir) return null
    this.wait -= dt
    if (this.wait > 0) return null
    this.wait += this.every
    return dir
  }
}

export const FOCUSABLE =
  'button:not([disabled]):not([tabindex="-1"]), [data-nav]:not([aria-disabled="true"]), input:not([disabled]), textarea:not([disabled]), a[href]'

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}

/**
 * Moves focus around the interface for arrow keys, d-pads, and sticks, so one
 * layout works with every device. Elements can handle a direction themselves by
 * calling `preventDefault` on the `gf-nav` event, as sliders do.
 */
export class Navigator {
  readonly root: HTMLElement
  /** Called when focus moves because of a direction press. */
  onMove: () => void = () => {}
  private readonly memory = new Map<string, string>()

  constructor(root: HTMLElement) {
    this.root = root
  }

  /** The part of the interface that currently has the player's attention: the topmost dialog or screen. */
  scope(): HTMLElement | null {
    const all = this.root.querySelectorAll<HTMLElement>('[data-scope]:not([data-leaving])')
    let top: HTMLElement | null = null
    for (const el of all) {
      if (!top || Number(el.dataset.layer ?? 0) >= Number(top.dataset.layer ?? 0)) top = el
    }
    return top
  }

  candidates(scope = this.scope()): HTMLElement[] {
    if (!scope) return []
    return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => {
      if (el.closest('[inert], [hidden]')) return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
  }

  get current(): HTMLElement | null {
    const a = this.root.ownerDocument.activeElement as HTMLElement | null
    return a && this.root.contains(a) && this.scope()?.contains(a) ? a : null
  }

  focus(el: HTMLElement | null | undefined, scroll = true) {
    if (!el) return
    el.focus({ preventScroll: true })
    if (scroll) el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    const id = this.scope()?.dataset.scope
    const nav = el.dataset.navId
    if (id && nav) this.memory.set(id, nav)
  }

  /** Put focus somewhere sensible: where it was last time, else the marked default, else the first item. */
  focusFirst() {
    const scope = this.scope()
    if (!scope) return
    const all = this.candidates(scope)
    const remembered = this.memory.get(scope.dataset.scope ?? '')
    const byName = all.find((e) => remembered && e.dataset.navId === remembered)
    // Tabs have their own keys, so start on the content.
    this.focus(byName ?? all.find((e) => 'navDefault' in e.dataset) ?? all.find((e) => e.getAttribute('role') !== 'tab') ?? all[0])
  }
  forget(scope: string) {
    this.memory.delete(scope)
  }

  move(dir: Dir): boolean {
    const here = this.current
    if (!here) {
      this.focusFirst()
      this.onMove()
      return true
    }
    const ev = new (this.root.ownerDocument.defaultView as any).CustomEvent('gf-nav', { detail: dir, bubbles: true, cancelable: true })
    if (!here.dispatchEvent(ev)) return true
    const all = this.candidates().filter((e) => e !== here && !e.contains(here) && !here.contains(e))
    const from = boxOf(here)
    // Stay inside a group such as a list or toolbar while there is somewhere to go in it.
    const group = here.closest<HTMLElement>('[data-nav-group]')
    for (const pool of group ? [all.filter((e) => group.contains(e)), all] : [all]) {
      const boxes = pool.map(boxOf)
      let i = pickNext(from, boxes, dir)
      if (i < 0 && pool !== all && group?.dataset.navGroup === 'wrap') i = pickWrap(from, boxes, dir)
      if (i >= 0) {
        this.focus(pool[i])
        this.onMove()
        return true
      }
    }
    return false
  }

  /** Press or release the focused element, for buttons that react to holding. */
  press(down: boolean) {
    const here = this.current
    if (!here) {
      if (down) this.focusFirst()
      return
    }
    const View = this.root.ownerDocument.defaultView as any
    const handled = !here.dispatchEvent(new View.CustomEvent(down ? 'gf-press' : 'gf-release', { bubbles: true, cancelable: true }))
    if (!down && !handled) here.click()
  }
}
