import type { Answer } from '../types.ts'

/**
 * How each kind of warning looks and sounds, everywhere in the game. Players
 * learn this once: the color says what to do before the shape says where.
 */
export const answers: Record<Answer, { color: string; sound: string; hint: string }> = {
  move: { color: '#ff5a36', sound: 'warn/move', hint: 'Leave the marked area' },
  dodge: { color: '#ff2fa0', sound: 'warn/dodge', hint: 'Dodge through it' },
  parry: { color: '#ffd166', sound: 'warn/parry', hint: 'Parry or block it' },
  jump: { color: '#3ad6ff', sound: 'warn/jump', hint: 'Jump over it' },
  interrupt: { color: '#b48cff', sound: 'warn/interrupt', hint: 'Stop it before it finishes' },
  cover: { color: '#f4f1ff', sound: 'warn/ward', hint: 'Get behind something, or raise a ward' },
}
