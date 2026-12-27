/** A physical control: a KeyboardEvent.code, or one of the prefixed names below. */
export type InputCode = string

/**
 * Codes beyond the keyboard:
 *   Mouse0..Mouse4, WheelUp, WheelDown
 *   Pad:A B X Y LB RB LT RT Back Start LS RS Up Down Left Right
 */
export interface Bindings {
  /** Action name to every control that triggers it. */
  buttons: Record<string, InputCode[]>
  /** Which keys push the movement stick. The left gamepad stick always works too. */
  move: { up: InputCode[]; down: InputCode[]; left: InputCode[]; right: InputCode[] }
}

/** The factory's default control scheme. Games can extend or replace any of it. */
export const defaultBindings: Bindings = {
  move: {
    up: ['KeyW', 'ArrowUp'],
    down: ['KeyS', 'ArrowDown'],
    left: ['KeyA', 'ArrowLeft'],
    right: ['KeyD', 'ArrowRight'],
  },
  buttons: {
    jump: ['Space', 'Pad:A'],
    sprint: ['ShiftLeft', 'Pad:LS'],
    slide: ['ControlLeft', 'KeyC', 'Pad:B'],
    dodge: ['AltLeft', 'KeyX', 'Pad:RB'],
    glide: ['KeyV'],
    grapple: ['KeyG', 'Pad:Up'],
    attack: ['Mouse0', 'Pad:X'],
    heavy: ['KeyF', 'Pad:Y'],
    guard: ['Mouse2', 'Pad:LB'],
    swapWeapon: ['KeyZ'],
    cast: ['KeyQ', 'Pad:RT'],
    ultimate: ['KeyR', 'Pad:LT'],
    lockOn: ['Mouse1', 'Tab', 'Pad:RS'],
    interact: ['KeyE', 'Pad:Down'],
    spell1: ['Digit1'],
    spell2: ['Digit2'],
    spell3: ['Digit3'],
    spell4: ['Digit4'],
    spell5: ['Digit5'],
    spell6: ['Digit6'],
    spell7: ['Digit7'],
    spell8: ['Digit8'],
    spellNext: ['WheelDown', 'Pad:Right'],
    spellPrev: ['WheelUp', 'Pad:Left'],
    pause: ['Escape', 'Pad:Start'],
    map: ['KeyM', 'Pad:Back'],
    inventory: ['KeyI'],
    journal: ['KeyJ'],
    skills: ['KeyK'],
    photo: ['KeyP'],
  },
}

export interface ButtonState {
  down: boolean
  /** 0..1, for analog triggers. */
  value: number
  /** Real-time seconds of the last press and release. */
  pressedAt: number
  releasedAt: number
  /** True only during the frame the change happened. */
  justPressed: boolean
  justReleased: boolean
  /** Set once game logic has acted on the latest press. */
  consumed: boolean
}
