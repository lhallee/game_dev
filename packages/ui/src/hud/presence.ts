import { useSignalEffect } from '@preact/signals'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { useFrame, useUi } from '../context.tsx'
import { sheet } from '../sheet.ts'

sheet(
  'hud',
  `
  .hud { position: absolute; inset: 0; pointer-events: none; transition: opacity 0.2s;
    --size-h1: calc(var(--n-h1) * var(--t)); --size-h2: calc(var(--n-h2) * var(--t)); --size-h3: calc(var(--n-h3) * var(--t)); --size-title: calc(var(--n-title) * var(--u));
    --size-body: calc(var(--n-body) * var(--t)); --size-label: calc(var(--n-label) * var(--t)); --size-small: calc(var(--n-small) * var(--t)); font-size: var(--size-body);
    --edge-x: 72u; --edge-y: 58u;
    --left: max(var(--edge-x), env(safe-area-inset-left)); --right: max(var(--edge-x), env(safe-area-inset-right));
    --top: max(var(--edge-y), env(safe-area-inset-top)); --bottom: max(var(--edge-y), env(safe-area-inset-bottom)); }
  .hud[data-hidden] { opacity: 0; visibility: hidden; }
  /* The spell wheel needs the middle of the screen. */
  .hud[data-wheel] :is(.prompt, .center, .combo, .subtitles) { opacity: 0; }
  .hud[dir="ltr"] :is(h3, p, li, small, span, b) { unicode-bidi: plaintext; }
  .hud-part { position: absolute; opacity: 0; transition: opacity 0.7s; }
  .hud-part[data-on] { opacity: 1; transition-duration: 0.12s; }
  .hud-shade { position: absolute; inset: 0; opacity: var(--hud-shade, 0.4); background:
    radial-gradient(60% 46% at 0% 100%, color-mix(in srgb, var(--world-shade) 88%, transparent), transparent),
    radial-gradient(60% 46% at 100% 100%, color-mix(in srgb, var(--world-shade) 88%, transparent), transparent),
    radial-gradient(46% 24% at 50% 0%, color-mix(in srgb, var(--world-shade) 66%, transparent), transparent); }
  &[data-size="compact"] .hud { --edge-x: 26u; --edge-y: 22u; }
  /* Theme colors suit their own pages. Over the world, the same hues have to glow. */
  .hud { --glow-good: oklch(from var(--good) 0.86 max(c, 0.13) h); --glow-bad: oklch(from var(--bad) 0.76 max(c, 0.15) h); --glow-gold: oklch(from var(--ornament) 0.86 max(c, 0.11) h); }
  .hud [style*="--el:"] { --glow: oklch(from var(--el) 0.87 max(c, 0.12) h); }
`,
)

/**
 * Fade a part of the HUD in while it has something to say, and out a moment
 * after it's done. Touches the page only when the answer changes.
 *
 * Players can choose to keep the HUD on screen all the time. A `passing` part
 * goes anyway, because there is nothing left for it to show.
 */
export function usePresence<T extends HTMLElement = HTMLDivElement>(
  needed: () => boolean,
  linger = 3,
  { never, passing = false }: { never?: () => boolean; passing?: boolean } = {},
) {
  const ui = useUi()
  const ref = useRef<T>(null)
  const left = useRef(0)
  const shown = useRef(false)
  useFrame((dt) => {
    left.current = needed() ? linger : left.current - dt
    if (never?.()) left.current = 0
    const on = left.current > 0 || (!passing && !never?.() && ui.settings.on('accessibility.hudAlways'))
    if (on === shown.current || !ref.current) return
    shown.current = on
    ref.current.toggleAttribute('data-on', on)
  })
  return ref
}

/**
 * Write signal values straight to the page. Runs when they change, and again
 * after a redraw, because a redraw can be what creates the elements.
 */
export function useWrite(fn: () => void) {
  useSignalEffect(fn)
  useLayoutEffect(fn)
}

/** Play a short animation, where the browser can. Returns nothing useful on purpose: it's decoration. */
export function flash(el: Element | null | undefined, frames: Keyframe[], ms: number, easing = 'cubic-bezier(0.2, 0.7, 0.2, 1)') {
  const root = el?.closest<HTMLElement>('.gf')
  if (!el?.animate || root?.dataset.motion !== 'full') return
  el.animate(frames, { duration: ms, easing })
}
