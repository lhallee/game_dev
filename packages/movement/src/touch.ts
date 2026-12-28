import type { Game } from '@gf/core'
import { hypot } from '@gf/core'

export interface TouchButton {
  action: string
  label: string
  /** Distance from the bottom right corner, in units of the button size. */
  x: number
  y: number
}

const BUTTONS: TouchButton[] = [
  { action: 'jump', label: '⤒', x: 0, y: 0 },
  { action: 'dodge', label: '»', x: 1.15, y: 0.1 },
  { action: 'slide', label: '⤓', x: 0.1, y: 1.15 },
  { action: 'grapple', label: '⌁', x: 1.2, y: 1.2 },
]

/** Pixels of thumb travel for a full push. */
const REACH = 56
const TURN = 0.0052

/**
 * On-screen controls. The left half is a stick that appears under the thumb,
 * the right half turns the camera, and a few buttons sit in the corner.
 * Returns a function that removes them.
 */
export function touchControls(game: Game, target: HTMLElement, buttons: readonly TouchButton[] = BUTTONS): () => void {
  const { input } = game
  const abort = new AbortController()
  const { signal } = abort
  const root = document.createElement('div')
  root.style.cssText = 'position:absolute;inset:0;pointer-events:none;user-select:none;touch-action:none;font:22px system-ui;color:#fffc'
  const circle = (size: number) => {
    const d = document.createElement('div')
    d.style.cssText = `position:absolute;width:${size}px;height:${size}px;border-radius:50%;background:#0005;box-shadow:inset 0 0 0 1.5px #fff5;display:grid;place-items:center`
    return d
  }
  const ring = circle(REACH * 2)
  const knob = circle(48)
  ring.style.display = knob.style.display = 'none'
  root.append(ring, knob)
  target.append(root)
  // Otherwise the browser scrolls the page and takes the touch away.
  const { touchAction } = target.style
  target.style.touchAction = 'none'

  let stick: { id: number; x: number; y: number } | null = null
  let turn: { id: number; x: number; y: number } | null = null
  const used = () => {
    input.device = 'touch'
  }

  target.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch') return
      used()
      const box = target.getBoundingClientRect()
      const x = e.clientX - box.left
      const y = e.clientY - box.top
      if (x < box.width / 2 && !stick) {
        stick = { id: e.pointerId, x, y }
        ring.style.display = knob.style.display = 'grid'
        ring.style.transform = `translate(${x - REACH}px,${y - REACH}px)`
        knob.style.transform = `translate(${x - 24}px,${y - 24}px)`
        input.setMove(0, 0)
      } else if (!turn) turn = { id: e.pointerId, x: e.clientX, y: e.clientY }
    },
    { signal },
  )
  window.addEventListener(
    'pointermove',
    (e) => {
      if (stick?.id === e.pointerId) {
        const box = target.getBoundingClientRect()
        const dx = e.clientX - box.left - stick.x
        const dy = e.clientY - box.top - stick.y
        const k = Math.min(1, REACH / Math.max(1, hypot(dx, dy)))
        knob.style.transform = `translate(${stick.x + dx * k - 24}px,${stick.y + dy * k - 24}px)`
        input.setMove((dx * k) / REACH, (-dy * k) / REACH)
      } else if (turn?.id === e.pointerId) {
        input.addLook((e.clientX - turn.x) * TURN, -(e.clientY - turn.y) * TURN)
        turn.x = e.clientX
        turn.y = e.clientY
      }
    },
    // Before anything on the page can stop the event on its way.
    { signal, capture: true },
  )
  const lift = (e: PointerEvent) => {
    if (stick?.id === e.pointerId) {
      stick = null
      ring.style.display = knob.style.display = 'none'
      input.setMove(null)
    } else if (turn?.id === e.pointerId) turn = null
  }
  window.addEventListener('pointerup', lift, { signal })
  window.addEventListener('pointercancel', lift, { signal })

  const size = 64
  for (const b of buttons) {
    const d = circle(size)
    d.textContent = b.label
    d.style.pointerEvents = 'auto'
    d.style.right = `${28 + b.x * size}px`
    d.style.bottom = `${32 + b.y * size}px`
    d.addEventListener(
      'pointerdown',
      (e) => {
        e.stopPropagation()
        used()
        input.press(b.action)
        d.style.background = '#fff4'
        d.setPointerCapture(e.pointerId)
      },
      { signal },
    )
    const up = () => {
      input.release(b.action)
      d.style.background = '#0005'
    }
    d.addEventListener('pointerup', up, { signal })
    d.addEventListener('pointercancel', up, { signal })
    root.append(d)
  }
  return () => {
    abort.abort()
    root.remove()
    target.style.touchAction = touchAction
    input.setMove(null)
  }
}
