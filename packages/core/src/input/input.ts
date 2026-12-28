import { hypot } from '../math/scalar.ts'
import { type Bindings, type ButtonState, defaultBindings, type InputCode } from './actions.ts'

export interface InputSettings {
  /** Radians per pixel of mouse travel. */
  mouseSensitivity: number
  /** Radians per second at full stick. */
  stickSensitivity: number
  invertY: boolean
  deadzone: number
  /** Scales every gamepad shake, 0 to 1. */
  rumble: number
}

export type InputContext = 'gameplay' | 'ui' | 'none'

const fresh = (): ButtonState => ({
  down: false,
  value: 0,
  pressedAt: -99,
  releasedAt: -99,
  justPressed: false,
  justReleased: false,
  consumed: true,
})

/**
 * Turns device events into named actions. Knows nothing about the DOM:
 * `attachDom` feeds it in the browser, and tests and playtest bots drive it
 * through `press`, `release`, and `setMove`.
 *
 * Game logic should prefer `consume('jump', 0.12)` over reading edges. It
 * buffers early presses, works inside fixed steps, and can't fire twice.
 */
export class Input {
  bindings: Bindings
  readonly settings: InputSettings = {
    mouseSensitivity: 0.0022,
    stickSensitivity: 3.2,
    invertY: false,
    deadzone: 0.14,
    rumble: 1,
  }
  /** Real-time seconds. */
  now = 0
  /** Movement stick, length at most 1. +x is right, +y is forward. */
  readonly move = { x: 0, y: 0 }
  /** Camera turn requested this frame, in radians. +x turns right, +y looks up. */
  readonly look = { x: 0, y: 0 }
  /** Which device was used last, so the UI can show the right button prompts. */
  device: 'keyboard' | 'gamepad' | 'touch' = 'keyboard'
  /** @internal Set by `attachDom`. */
  _rumble: ((strong: number, weak: number, seconds: number) => void) | null = null

  private readonly actions = new Map<string, ButtonState>()
  private readonly codes = new Map<InputCode, number>()
  private readonly virtual = new Map<string, number>()
  private virtualMove: { x: number; y: number } | null = null
  private readonly stickMove = { x: 0, y: 0 }
  private readonly stickLook = { x: 0, y: 0 }
  private readonly pendingLook = { x: 0, y: 0 }
  private readonly pulses = new Set<InputCode>()
  private readonly contexts: InputContext[] = ['gameplay']
  private captureNext: ((code: InputCode) => void) | null = null

  constructor(bindings: Bindings = defaultBindings) {
    this.bindings = structuredClone(bindings)
  }

  // --- reading ---

  get context(): InputContext {
    return this.contexts[this.contexts.length - 1]
  }
  /** Take over input, for example while a menu is open. Returns a function that gives it back. */
  pushContext(c: InputContext): () => void {
    this.contexts.push(c)
    return () => {
      const i = this.contexts.lastIndexOf(c)
      if (i > 0) this.contexts.splice(i, 1)
      // A press that opened or closed a menu must not leak into the other context.
      for (const a of this.actions.values()) a.consumed = true
    }
  }

  state(action: string): ButtonState {
    let s = this.actions.get(action)
    if (!s) this.actions.set(action, (s = fresh()))
    return s
  }
  down(action: string) {
    return this.state(action).down
  }
  /** Went down this frame. For UI; gameplay should use `consume`. */
  pressed(action: string) {
    return this.state(action).justPressed
  }
  released(action: string) {
    return this.state(action).justReleased
  }
  /** Seconds held so far, or 0. */
  held(action: string) {
    const s = this.state(action)
    return s.down ? this.now - s.pressedAt : 0
  }
  /** Was this pressed within the last `window` seconds and not used yet? */
  buffered(action: string, window = 0.12) {
    const s = this.state(action)
    return !s.consumed && this.now - s.pressedAt <= window
  }
  /** Like `buffered`, and marks the press as used. */
  consume(action: string, window = 0.12) {
    if (!this.buffered(action, window)) return false
    this.state(action).consumed = true
    return true
  }

  /** Shake the gamepad, if the player is using one. Strengths are 0..1: `strong` is a deep thud, `weak` a fine buzz. */
  rumble(strong: number, weak: number, seconds: number) {
    const k = this.settings.rumble
    if (this.device === 'gamepad' && k > 0) this._rumble?.(strong * k, weak * k, seconds)
  }

  // --- driving from code: bots, tests, cutscenes, touch controls ---

  press(action: string, value = 1) {
    this.virtual.set(action, value)
  }
  release(action: string) {
    this.virtual.delete(action)
  }
  /** Drive the stick from code, or pass null to hand control back to the player. */
  setMove(x: number, y: number): void
  setMove(x: null): void
  setMove(x: number | null, y = 0) {
    this.virtualMove = x === null ? null : { x, y }
  }
  /** Add camera motion in radians. */
  addLook(x: number, y: number) {
    this.pendingLook.x += x
    this.pendingLook.y += y
  }

  // --- feeding from devices ---

  /** @internal A control changed. */
  setCode(code: InputCode, value: number) {
    if (value > 0) {
      if (this.captureNext && !this.codes.get(code)) {
        const cb = this.captureNext
        this.captureNext = null
        cb(code)
        return
      }
      this.codes.set(code, value)
      this.device = code.startsWith('Pad:') ? 'gamepad' : 'keyboard'
      // Remember very short taps, so a press and release between frames still counts.
      this.pulses.add(code)
    } else this.codes.delete(code)
  }
  /** @internal */
  setStick(which: 'move' | 'look', x: number, y: number) {
    const dz = this.settings.deadzone
    const len = hypot(x, y)
    const k = len <= dz ? 0 : Math.min(1, (len - dz) / (1 - dz)) / len
    const s = which === 'move' ? this.stickMove : this.stickLook
    s.x = x * k
    s.y = y * k
    if (k > 0) this.device = 'gamepad'
  }
  /** @internal */
  mouseMoved(dx: number, dy: number) {
    const k = this.settings.mouseSensitivity
    this.pendingLook.x += dx * k
    this.pendingLook.y -= dy * k * (this.settings.invertY ? -1 : 1)
  }
  /** @internal Drop everything held, for example when the window loses focus. */
  releaseAll() {
    this.codes.clear()
    this.stickMove.x = this.stickMove.y = this.stickLook.x = this.stickLook.y = 0
  }

  // --- rebinding ---

  /** Resolve with the next control the player presses. */
  capture(): Promise<InputCode> {
    return new Promise((resolve) => {
      this.captureNext = resolve
    })
  }
  /** Bind a control to an action and take it away from any other action. */
  rebind(action: string, code: InputCode, slot = 0) {
    for (const list of Object.values(this.bindings.buttons)) {
      const i = list.indexOf(code)
      if (i >= 0) list.splice(i, 1)
    }
    const list = (this.bindings.buttons[action] ??= [])
    list[Math.min(slot, list.length)] = code
  }

  // --- frame ---

  private pushed(codes: readonly InputCode[]): number {
    for (const c of codes) if (this.codes.has(c)) return 1
    return 0
  }

  /** Find out how far a button is down, whatever presses it. */
  private read(name: string, now: number) {
    let value = this.virtual.get(name) ?? 0
    const codes = this.bindings.buttons[name]
    if (codes) for (const code of codes) value = Math.max(value, this.codes.get(code) ?? (this.pulses.has(code) ? 1 : 0))
    const s = this.state(name)
    const down = value > 0.3
    s.justPressed = down && !s.down
    s.justReleased = !down && s.down
    if (s.justPressed) {
      s.pressedAt = now
      s.consumed = false
    }
    if (s.justReleased) s.releasedAt = now
    s.down = down
    s.value = value
  }

  /** @internal Called by `Game` at the start of each frame. */
  _begin(now: number, realDt: number) {
    this.now = now
    const { buttons } = this.bindings
    for (const name in buttons) this.read(name, now)
    for (const name of this.virtual.keys()) if (!(name in buttons)) this.read(name, now)
    for (const name of this.actions.keys()) if (!(name in buttons) && !this.virtual.has(name)) this.read(name, now)
    this.pulses.clear()

    const m = this.bindings.move
    let x = this.pushed(m.right) - this.pushed(m.left) + this.stickMove.x
    let y = this.pushed(m.up) - this.pushed(m.down) + this.stickMove.y
    if (this.virtualMove) ({ x, y } = this.virtualMove)
    const len = hypot(x, y)
    const k = len > 1 ? 1 / len : 1
    this.move.x = x * k
    this.move.y = y * k

    const rate = this.settings.stickSensitivity * realDt
    const flip = this.settings.invertY ? -1 : 1
    this.look.x = this.pendingLook.x + this.stickLook.x * rate
    this.look.y = this.pendingLook.y + this.stickLook.y * rate * flip
    this.pendingLook.x = this.pendingLook.y = 0
    if (this.context !== 'gameplay') {
      this.move.x = this.move.y = this.look.x = this.look.y = 0
    }
  }
}
