import type { Input } from './input.ts'

const PAD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right']

/** Keys the browser would otherwise act on while playing. */
const CAPTURED = new Set(['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'AltLeft'])

export interface DomInput {
  /** Poll gamepads. Call once per frame. */
  poll(): void
  lockPointer(): void
  unlockPointer(): void
  dispose(): void
}

/** Feed keyboard, mouse, and gamepad events from the page into an `Input`. */
export function attachDom(input: Input, target: HTMLElement): DomInput {
  const abort = new AbortController()
  const { signal } = abort
  const typing = (e: Event) =>
    e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement

  window.addEventListener(
    'keydown',
    (e) => {
      if (typing(e)) return
      if (input.context === 'gameplay' && CAPTURED.has(e.code)) e.preventDefault()
      if (!e.repeat) input.setCode(e.code, 1)
    },
    { signal },
  )
  window.addEventListener('keyup', (e) => input.setCode(e.code, 0), { signal })
  window.addEventListener('blur', () => input.releaseAll(), { signal })

  target.addEventListener('mousedown', (e) => input.setCode(`Mouse${e.button}`, 1), { signal })
  window.addEventListener('mouseup', (e) => input.setCode(`Mouse${e.button}`, 0), { signal })
  target.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
  window.addEventListener(
    'mousemove',
    (e) => {
      if (document.pointerLockElement === target) input.mouseMoved(e.movementX, e.movementY)
    },
    { signal },
  )
  target.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const code = e.deltaY > 0 ? 'WheelDown' : 'WheelUp'
      input.setCode(code, 1)
      input.setCode(code, 0)
    },
    { signal, passive: false },
  )

  input._rumble = (strongMagnitude, weakMagnitude, seconds) => {
    const pad = (navigator.getGamepads?.() ?? []).find((p) => p?.connected)
    // Not every browser or pad can shake, and one that can't isn't an error.
    pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: seconds * 1000, strongMagnitude, weakMagnitude }).catch(() => {})
  }

  const padDown = new Set<string>()
  return {
    poll() {
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad?.connected) continue
        pad.buttons.forEach((b, i) => {
          const name = PAD_BUTTONS[i]
          if (!name) return
          const code = `Pad:${name}`
          if (b.value > 0.3) {
            padDown.add(code)
            input.setCode(code, b.value)
          } else if (padDown.delete(code)) input.setCode(code, 0)
        })
        input.setStick('move', pad.axes[0] ?? 0, -(pad.axes[1] ?? 0))
        input.setStick('look', pad.axes[2] ?? 0, -(pad.axes[3] ?? 0))
        break
      }
    },
    lockPointer() {
      if (document.pointerLockElement !== target) {
        // Rejects when the page isn't focused or the user just pressed Escape. Neither is an error.
        Promise.resolve(target.requestPointerLock({ unadjustedMovement: true })).catch(() => {
          Promise.resolve(target.requestPointerLock()).catch(() => {})
        })
      }
    },
    unlockPointer() {
      if (document.pointerLockElement === target) document.exitPointerLock()
    },
    dispose: () => abort.abort(),
  }
}
