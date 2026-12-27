/**
 * Styles live next to the component they belong to and are collected here.
 * They are strings instead of `.css` files so the package also loads in Node,
 * where tests and tools run without a bundler.
 *
 * Two units scale with the screen and the player's settings:
 *
 *   24u   layout. 1u is one pixel on a 1920x1080 screen.
 *   20t   type. Like `u`, times the player's text size.
 */
const sheets = new Map<string, string>()
const listeners = new Set<() => void>()

export function sheet(id: string, css: string) {
  sheets.set(id, css)
  for (const fn of listeners) fn()
}

/** Turn `24u` and `20t` into CSS that follows the interface scale. */
export const scaleUnits = (css: string) =>
  css.replace(/(?<![\w#.%-])(-?\d*\.?\d+)(u|t)(?![\w%-])/g, (_all, n, unit) => `calc(${n} * var(--${unit}))`)

/** Everything registered so far, scoped to the interface root so nothing leaks into the page. */
export function stylesheet(): string {
  // CSS doesn't allow @keyframes inside another rule, so those move out. Their names all start with `gf-`.
  const frames: string[] = []
  const css = scaleUnits([...sheets.values()].join('\n')).replace(/@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, (block) => {
    frames.push(block)
    return ''
  })
  return `.gf {\n${css}\n}\n${frames.join('\n')}`
}

/** Keep a style element up to date as components register their styles. */
export function mountSheet(doc: Document): () => void {
  const el = doc.createElement('style')
  el.dataset.gf = 'ui'
  doc.head.append(el)
  let queued = false
  const write = () => {
    queued = false
    el.textContent = stylesheet()
  }
  const update = () => {
    if (queued) return
    queued = true
    queueMicrotask(write)
  }
  listeners.add(update)
  write()
  return () => {
    listeners.delete(update)
    el.remove()
  }
}

/** Size of one layout unit, in CSS pixels. Portrait screens fit to their height, since menus stack there. */
export function layoutUnit(width: number, height: number): number {
  const fit = height > width ? height / 1500 : Math.min(width / 1920, height / 1080)
  return Math.max(0.6, Math.min(2.4, fit))
}
/** Size of one type unit before the player's text size. Type stops shrinking sooner than layout, so it stays readable on phones. */
export const typeUnit = (unit: number) => Math.max(0.74, unit)

export type SizeClass = 'wide' | 'medium' | 'compact'

/** How much room there is, in layout units rather than pixels. */
export function sizeClass(width: number, height: number, unit: number): { size: SizeClass; portrait: boolean } {
  const w = width / unit
  const h = height / unit
  const portrait = h > w * 1.05
  // Two pages side by side need more width than an upright tablet has, so it stacks them like a phone.
  const size = w < (portrait ? 1300 : 1000) || h < 700 ? 'compact' : w < 1560 ? 'medium' : 'wide'
  return { size, portrait }
}

/**
 * Gradient stops for a shade that has no visible edge. Straight lines between
 * stops leave a band where the slope changes, so this follows an eased curve.
 * Strengths and positions are percentages.
 */
export function fade(from: number, to: number, start: number, end: number, color = 'var(--world-shade)'): string {
  const stops: string[] = []
  for (let i = 0; i <= 10; i++) {
    const t = i / 10
    const strength = from + (to - from) * t * t * (3 - 2 * t)
    stops.push(`color-mix(in srgb, ${color} ${strength.toFixed(1)}%, transparent) ${(start + (end - start) * t).toFixed(1)}%`)
  }
  return stops.join(', ')
}
