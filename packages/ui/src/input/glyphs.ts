import type { Bindings, InputCode } from '@gf/core'
import { english } from '../strings/en.ts'

export type PadFamily = 'xbox' | 'playstation' | 'nintendo'
export type GlyphDevice = 'keyboard' | 'gamepad' | 'touch'

/** What to draw for a control. The view turns this into a key cap, a mouse, or a pad button. */
export type GlyphShape =
  | { kind: 'key'; label: string; wide: boolean }
  | { kind: 'mouse'; button: 'left' | 'right' | 'middle' | 'wheel' | 'side' }
  | { kind: 'face'; label: string; color: string; symbol?: 'cross' | 'circle' | 'square' | 'triangle' }
  | { kind: 'bumper' | 'trigger'; label: string; side: 'left' | 'right' }
  | { kind: 'stick'; label: string; press: boolean }
  | { kind: 'dpad'; dir: 'up' | 'down' | 'left' | 'right' }
  | { kind: 'system'; icon: 'menu' | 'view' }
  | { kind: 'touch' }
  | { kind: 'none' }

/** Looks up text by key. The interface passes its own, which follows the player's language. */
export type Say = (key: string, vars?: Record<string, string>) => string
const inEnglish: Say = (key, vars) => (english[key] ?? key).replace(/\{(\w+)\}/g, (_all, name) => vars?.[name] ?? '')

/** Keys with a word printed on them, by the end of their string key. A right-hand one is named after its twin. */
const WORDS: Record<string, string> = {
  Space: 'space',
  Shift: 'shift',
  Control: 'ctrl',
  Alt: 'alt',
  Meta: 'meta',
  Escape: 'esc',
  Enter: 'enter',
  Tab: 'tab',
  Backspace: 'backspace',
  CapsLock: 'caps',
  Delete: 'delete',
  Insert: 'insert',
  Home: 'home',
  End: 'end',
  PageUp: 'pageUp',
  PageDown: 'pageDown',
}
const MARKS: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
}
const NUMPAD: Record<string, string> = { Enter: '↵', Add: '+', Subtract: '-', Multiply: '*', Divide: '/', Decimal: '.' }

/** A keyboard layout from the browser, so AZERTY players see A where the code says KeyQ. */
let layout: ReadonlyMap<string, string> | null = null
export async function detectKeyboardLayout() {
  try {
    layout = (await (globalThis.navigator as any)?.keyboard?.getLayoutMap?.()) ?? null
  } catch {
    layout = null
  }
}

export function keyLabel(code: InputCode, say: Say = inEnglish): string {
  const word = WORDS[code.replace(/(Left|Right)$/, '')]
  if (word) return code.endsWith('Right') ? say('key.right', { key: say(`key.${word}`) }) : say(`key.${word}`)
  if (code.startsWith('Numpad')) return say('key.numpad', { key: NUMPAD[code.slice(6)] ?? code.slice(6) })
  const typed = layout?.get(code)
  if (typed) return typed.toUpperCase()
  if (MARKS[code]) return MARKS[code]
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  return code
}

const FACE: Record<PadFamily, Record<string, { label?: string; color: string; symbol?: 'cross' | 'circle' | 'square' | 'triangle' }>> = {
  xbox: {
    A: { label: 'A', color: '#7cc142' },
    B: { label: 'B', color: '#ee4b3a' },
    X: { label: 'X', color: '#3f9be8' },
    Y: { label: 'Y', color: '#f3b52f' },
  },
  playstation: {
    A: { color: '#8fb0ea', symbol: 'cross' },
    B: { color: '#f0716e', symbol: 'circle' },
    X: { color: '#e79ac8', symbol: 'square' },
    Y: { color: '#5cc9a7', symbol: 'triangle' },
  },
  // Same positions, different letters.
  nintendo: {
    A: { label: 'B', color: '#e8e8e8' },
    B: { label: 'A', color: '#e8e8e8' },
    X: { label: 'Y', color: '#e8e8e8' },
    Y: { label: 'X', color: '#e8e8e8' },
  },
}
const SHOULDER: Record<PadFamily, [string, string, string, string, string, string]> = {
  xbox: ['LB', 'RB', 'LT', 'RT', 'LS', 'RS'],
  playstation: ['L1', 'R1', 'L2', 'R2', 'L3', 'R3'],
  nintendo: ['L', 'R', 'ZL', 'ZR', 'LS', 'RS'],
}

export function glyphFor(code: InputCode | undefined, family: PadFamily = 'xbox', say: Say = inEnglish): GlyphShape {
  if (!code) return { kind: 'none' }
  if (code.startsWith('Mouse')) return { kind: 'mouse', button: (['left', 'middle', 'right'] as const)[Number(code.slice(5))] ?? 'side' }
  if (code.startsWith('Wheel')) return { kind: 'mouse', button: 'wheel' }
  if (!code.startsWith('Pad:')) {
    const label = keyLabel(code, say)
    return { kind: 'key', label, wide: label.length > 2 }
  }
  const b = code.slice(4)
  const face = FACE[family][b]
  if (face) return { kind: 'face', ...face, label: face.label ?? say(`control.${face.symbol}`) }
  const s = SHOULDER[family]
  switch (b) {
    case 'LB':
      return { kind: 'bumper', label: s[0], side: 'left' }
    case 'RB':
      return { kind: 'bumper', label: s[1], side: 'right' }
    case 'LT':
      return { kind: 'trigger', label: s[2], side: 'left' }
    case 'RT':
      return { kind: 'trigger', label: s[3], side: 'right' }
    case 'LS':
      return { kind: 'stick', label: s[4], press: true }
    case 'RS':
      return { kind: 'stick', label: s[5], press: true }
    case 'Start':
      return { kind: 'system', icon: 'menu' }
    case 'Back':
      return { kind: 'system', icon: 'view' }
    default:
      return { kind: 'dpad', dir: b.toLowerCase() as 'up' }
  }
}

/** What to call a control in text and to screen readers. */
export function controlName(code: InputCode | undefined, family: PadFamily = 'xbox', say: Say = inEnglish): string {
  const g = glyphFor(code, family, say)
  switch (g.kind) {
    case 'key':
      return g.label
    case 'mouse':
      return say(`control.mouse.${g.button}`)
    case 'face':
    case 'bumper':
    case 'trigger':
    case 'stick':
      return g.label
    case 'dpad':
      return say(`control.dpad.${g.dir}`)
    case 'system':
      return say(`control.${g.icon}`)
    case 'touch':
      return say('controls.tap')
    default:
      return say('controls.unbound')
  }
}

/** The control to show for an action on the device in the player's hands. */
export function codeForAction(b: Bindings, action: string, device: GlyphDevice): InputCode | undefined {
  const codes = b.buttons[action] ?? []
  const pad = device === 'gamepad'
  return codes.find((c) => c.startsWith('Pad:') === pad)
}

/** Work out the controller family from the name the browser reports. */
export function padFamily(id: string): PadFamily {
  if (/054c|dualsense|dualshock|playstation|wireless controller/i.test(id)) return 'playstation'
  if (/057e|nintendo|switch|joy-?con|pro controller/i.test(id)) return 'nintendo'
  return 'xbox'
}
