import { useEffect, useRef, useState } from 'preact/hooks'
import { useUi } from '../context.tsx'
import type { ConfirmOptions } from '../service.ts'
import { sheet } from '../sheet.ts'
import { Rich } from './atoms.tsx'
import { Button } from './controls.tsx'

sheet(
  'tooltip',
  `
  .tip { position: absolute; z-index: 60; inset-block-start: 0; left: 0; max-width: 420u; padding: 12u 18u; pointer-events: none; color: var(--ink); font-size: var(--size-small); line-height: 1.35; animation: gf-enter var(--quick) both; isolation: isolate; }
  .tip::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--surface); box-shadow: 0 6u 24u rgb(0 0 0 / 0.35); }
  .tip-title { font: var(--slant-heading) var(--weight-heading) var(--size-h3)/1.2 var(--font-heading); }
`,
)

/**
 * One tooltip for the whole interface. Any element with `data-tip` gets it on
 * hover and on focus, and may add `data-tip-text` for a longer line.
 */
export function TooltipLayer() {
  const ui = useUi()
  const [tip, setTip] = useState<{ title: string; text: string; x: number; y: number; above: boolean } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = ui.nav?.root
    if (!root) return
    let timer = 0
    let on: Element | null = null
    const find = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>('[data-tip]') ?? null
    const show = (e: Event) => {
      const el = find(e)
      if (el === on) return
      on = el
      clearTimeout(timer)
      if (!el) return setTip(null)
      timer = window.setTimeout(() => {
        const r = el.getBoundingClientRect()
        const f = root.getBoundingClientRect()
        const above = r.top - f.top > f.height * 0.5
        setTip({
          title: el.dataset.tip ?? '',
          text: el.dataset.tipText ?? '',
          x: r.left + r.width / 2 - f.left,
          y: (above ? r.top : r.bottom) - f.top,
          above,
        })
      }, 320)
    }
    const hide = () => {
      on = null
      clearTimeout(timer)
      setTip(null)
    }
    root.addEventListener('pointerover', show)
    root.addEventListener('focusin', show)
    root.addEventListener('pointerdown', hide)
    root.addEventListener('focusout', hide)
    return () => {
      hide()
      root.removeEventListener('pointerover', show)
      root.removeEventListener('focusin', show)
      root.removeEventListener('pointerdown', hide)
      root.removeEventListener('focusout', hide)
    }
  }, [ui])
  useEffect(() => {
    const el = box.current
    const root = ui.nav?.root
    if (!el || !tip || !root) return
    // Keep it on screen.
    const w = el.offsetWidth
    const x = Math.max(8, Math.min(root.clientWidth - w - 8, tip.x - w / 2))
    el.style.transform = `translate(${x}px,${tip.above ? tip.y - el.offsetHeight - 10 : tip.y + 10}px)`
  }, [tip])
  return tip ? (
    <div class="tip" role="tooltip" ref={box}>
      <div class={tip.text ? 'tip-title' : ''}>{tip.title}</div>
      {tip.text && <Rich text={tip.text} />}
    </div>
  ) : null
}

sheet(
  'dialog',
  `
  .screen-confirm, .screen-lesson { display: grid; align-items: center; justify-items: start; }
  .dialog-shade { position: absolute; inset: 0; background: var(--backdrop); opacity: 0.72; }
  .dialog { position: relative; isolation: isolate; width: min(760u, 100% - 40u); margin-inline-start: 8%; padding: 48u 56u; display: grid; gap: 20u; }
  .dialog::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--surface); }
  .dialog .actions { margin-block-start: 10u; }
  &[data-size="compact"] .dialog { margin-inline: auto; padding: 34u 34u; }
`,
)

/** Asks before something that matters. Open it with `ui.confirm(...)`. */
export function ConfirmScreen(p: ConfirmOptions) {
  const ui = useUi()
  const t = ui.t
  const answer = (v: boolean) => ui.screens.close('confirm', v)
  return (
    <>
      <div class="dialog-shade" />
      <div class="dialog">
        <h2 class="h2">{t(p.title)}</h2>
        {p.text && (
          <p class="prose">
            <Rich text={t(p.text)} />
          </p>
        )}
        <div class="actions">
          {/* The safe answer is first and focused, so a stray press can't do harm. */}
          <Button navId="cancel" navDefault onPress={() => answer(false)} sound="back">
            {t(p.cancel ?? 'common.cancel')}
          </Button>
          <Button navId="confirm" primary danger={p.danger} hold={p.hold} onPress={() => answer(true)} sound="confirm">
            {t(p.confirm ?? 'common.confirm')}
          </Button>
        </div>
      </div>
    </>
  )
}
