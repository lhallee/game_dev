import { type Bindings, defaultBindings, type Game, type InputCode } from '@gf/core'
import { type Signal, signal } from '@preact/signals'

export type SettingValue = number | boolean | string

interface Base {
  /** `section.name`. Labels come from the strings `settings.<id>` and `settings.<id>.help`. */
  id: string
  /** Heading above this setting: `settings.group.<group>`. */
  group?: string
  /** Hide when it doesn't apply. Reads other settings, so it updates by itself. */
  when?: (s: SettingsStore) => boolean
}
export interface ToggleSetting extends Base {
  kind: 'toggle'
  default: boolean
}
export interface ChoiceSetting extends Base {
  kind: 'choice'
  default: string
  /** Labels come from `settings.<id>.<option>` unless given. */
  options: { value: string; label?: string }[]
}
export interface RangeSetting extends Base {
  kind: 'range'
  default: number
  min: number
  max: number
  step: number
  show: 'percent' | 'number' | 'degrees' | 'times' | 'seconds'
}
export type SettingDef = ToggleSetting | ChoiceSetting | RangeSetting

export type SettingsSection = 'graphics' | 'audio' | 'controls' | 'camera' | 'gameplay' | 'accessibility' | 'language'

declare module '@gf/core' {
  interface GameEvents {
    /** A setting changed. Also sent once per setting at startup, so listeners need no separate setup. */
    'settings:change': { id: string; value: SettingValue }
    'settings:bindings': { bindings: Bindings }
  }
}

const options = (...values: string[]) => values.map((value) => ({ value }))

/** The settings every game starts with. Remove or add with `settings.define`. */
export const defaultSettings: SettingDef[] = [
  {
    id: 'graphics.quality',
    kind: 'choice',
    default: 'high',
    options: options('low', 'medium', 'high', 'ultra', 'custom'),
    group: 'overall',
  },
  { id: 'graphics.renderScale', kind: 'range', default: 1, min: 0.5, max: 1.5, step: 0.05, show: 'percent', group: 'overall' },
  { id: 'graphics.brightness', kind: 'range', default: 0, min: -1, max: 1, step: 0.1, show: 'number', group: 'overall' },
  { id: 'graphics.antialiasing', kind: 'choice', default: 'traa', options: options('none', 'fxaa', 'smaa', 'traa'), group: 'detail' },
  { id: 'graphics.shadows', kind: 'choice', default: 'high', options: options('low', 'medium', 'high', 'ultra'), group: 'detail' },
  { id: 'graphics.vegetation', kind: 'choice', default: 'high', options: options('low', 'medium', 'high', 'ultra'), group: 'detail' },
  { id: 'graphics.viewDistance', kind: 'choice', default: 'high', options: options('low', 'medium', 'high', 'ultra'), group: 'detail' },
  { id: 'graphics.ambientOcclusion', kind: 'toggle', default: true, group: 'effects' },
  { id: 'graphics.reflections', kind: 'toggle', default: true, group: 'effects' },
  { id: 'graphics.volumetrics', kind: 'toggle', default: true, group: 'effects' },
  { id: 'graphics.motionBlur', kind: 'toggle', default: true, group: 'effects' },
  { id: 'graphics.bloom', kind: 'toggle', default: true, group: 'effects' },
  { id: 'graphics.filmGrain', kind: 'toggle', default: true, group: 'effects' },

  { id: 'audio.master', kind: 'range', default: 0.8, min: 0, max: 1, step: 0.05, show: 'percent' },
  { id: 'audio.music', kind: 'range', default: 0.7, min: 0, max: 1, step: 0.05, show: 'percent' },
  { id: 'audio.effects', kind: 'range', default: 0.9, min: 0, max: 1, step: 0.05, show: 'percent' },
  { id: 'audio.voice', kind: 'range', default: 1, min: 0, max: 1, step: 0.05, show: 'percent' },
  { id: 'audio.ambience', kind: 'range', default: 0.8, min: 0, max: 1, step: 0.05, show: 'percent' },
  { id: 'audio.interface', kind: 'range', default: 0.7, min: 0, max: 1, step: 0.05, show: 'percent' },
  { id: 'audio.mono', kind: 'toggle', default: false },
  { id: 'audio.quietNights', kind: 'toggle', default: false },
  { id: 'audio.muteInBackground', kind: 'toggle', default: true },

  { id: 'controls.mouseSensitivity', kind: 'range', default: 1, min: 0.1, max: 4, step: 0.05, show: 'times', group: 'aiming' },
  { id: 'controls.stickSensitivity', kind: 'range', default: 1, min: 0.2, max: 3, step: 0.05, show: 'times', group: 'aiming' },
  { id: 'controls.deadzone', kind: 'range', default: 0.14, min: 0.02, max: 0.4, step: 0.01, show: 'percent', group: 'aiming' },
  { id: 'controls.invertY', kind: 'toggle', default: false, group: 'aiming' },
  { id: 'controls.vibration', kind: 'range', default: 1, min: 0, max: 1, step: 0.1, show: 'percent', group: 'device' },
  { id: 'controls.glyphs', kind: 'choice', default: 'auto', options: options('auto', 'xbox', 'playstation', 'nintendo'), group: 'device' },
  { id: 'controls.touch', kind: 'choice', default: 'auto', options: options('auto', 'on', 'off'), group: 'device' },

  { id: 'camera.fov', kind: 'range', default: 70, min: 50, max: 110, step: 1, show: 'degrees' },
  { id: 'camera.distance', kind: 'range', default: 1, min: 0.6, max: 1.6, step: 0.05, show: 'times' },
  { id: 'camera.shake', kind: 'range', default: 1, min: 0, max: 1, step: 0.1, show: 'percent' },
  { id: 'camera.follow', kind: 'range', default: 0.5, min: 0, max: 1, step: 0.1, show: 'percent' },
  { id: 'camera.shoulder', kind: 'choice', default: 'right', options: options('left', 'center', 'right') },

  {
    id: 'gameplay.difficulty',
    kind: 'choice',
    default: 'standard',
    options: options('story', 'standard', 'hard', 'legend'),
    group: 'challenge',
  },
  { id: 'gameplay.aimAssist', kind: 'range', default: 0.5, min: 0, max: 1, step: 0.1, show: 'percent', group: 'challenge' },
  { id: 'gameplay.autoLockOn', kind: 'toggle', default: false, group: 'challenge' },
  { id: 'gameplay.damageNumbers', kind: 'toggle', default: true, group: 'display' },
  { id: 'gameplay.enemyHealth', kind: 'choice', default: 'damaged', options: options('always', 'damaged', 'never'), group: 'display' },
  { id: 'gameplay.objectives', kind: 'toggle', default: true, group: 'display' },
  { id: 'gameplay.minimap', kind: 'toggle', default: false, group: 'display' },
  { id: 'gameplay.tutorials', kind: 'toggle', default: true, group: 'help' },
  { id: 'gameplay.autosave', kind: 'range', default: 5, min: 0, max: 30, step: 1, show: 'number', group: 'help' },

  { id: 'accessibility.textSize', kind: 'range', default: 1, min: 0.85, max: 1.6, step: 0.05, show: 'percent', group: 'reading' },
  { id: 'accessibility.highContrast', kind: 'toggle', default: false, group: 'reading' },
  {
    id: 'accessibility.colorVision',
    kind: 'choice',
    default: 'off',
    options: options('off', 'deutan', 'protan', 'tritan'),
    group: 'reading',
  },
  { id: 'accessibility.subtitles', kind: 'toggle', default: true, group: 'subtitles' },
  {
    id: 'accessibility.subtitleSize',
    kind: 'range',
    default: 1,
    min: 0.8,
    max: 2,
    step: 0.1,
    show: 'percent',
    group: 'subtitles',
    when: (s) => s.on('accessibility.subtitles'),
  },
  {
    id: 'accessibility.subtitleBackground',
    kind: 'range',
    default: 0.5,
    min: 0,
    max: 1,
    step: 0.1,
    show: 'percent',
    group: 'subtitles',
    when: (s) => s.on('accessibility.subtitles'),
  },
  { id: 'accessibility.speakerNames', kind: 'toggle', default: true, group: 'subtitles', when: (s) => s.on('accessibility.subtitles') },
  { id: 'accessibility.soundCaptions', kind: 'toggle', default: false, group: 'subtitles' },
  { id: 'accessibility.reduceMotion', kind: 'toggle', default: false, group: 'motion' },
  { id: 'accessibility.reduceFlashes', kind: 'toggle', default: false, group: 'motion' },
  { id: 'accessibility.toggleSprint', kind: 'choice', default: 'hold', options: options('hold', 'toggle'), group: 'effort' },
  { id: 'accessibility.toggleGuard', kind: 'choice', default: 'hold', options: options('hold', 'toggle'), group: 'effort' },
  { id: 'accessibility.toggleSlide', kind: 'choice', default: 'hold', options: options('hold', 'toggle'), group: 'effort' },
  { id: 'accessibility.skipHolds', kind: 'toggle', default: false, group: 'effort' },
  { id: 'accessibility.gameSpeed', kind: 'range', default: 1, min: 0.5, max: 1, step: 0.05, show: 'percent', group: 'effort' },
  { id: 'accessibility.hudScale', kind: 'range', default: 1, min: 0.75, max: 1.5, step: 0.05, show: 'percent', group: 'hud' },
  { id: 'accessibility.hudAlways', kind: 'toggle', default: false, group: 'hud' },
  { id: 'accessibility.hudShade', kind: 'range', default: 0.4, min: 0, max: 1, step: 0.1, show: 'percent', group: 'hud' },
]

/** What each quality preset sets. Changing one of these by hand turns the preset to `custom`. */
export const qualityPresetSettings: Record<string, Record<string, SettingValue>> = {
  low: {
    'graphics.antialiasing': 'fxaa',
    'graphics.shadows': 'low',
    'graphics.vegetation': 'low',
    'graphics.viewDistance': 'low',
    'graphics.ambientOcclusion': false,
    'graphics.reflections': false,
    'graphics.volumetrics': false,
    'graphics.motionBlur': false,
  },
  medium: {
    'graphics.antialiasing': 'smaa',
    'graphics.shadows': 'medium',
    'graphics.vegetation': 'medium',
    'graphics.viewDistance': 'medium',
    'graphics.ambientOcclusion': true,
    'graphics.reflections': false,
    'graphics.volumetrics': true,
    'graphics.motionBlur': false,
  },
  high: {
    'graphics.antialiasing': 'traa',
    'graphics.shadows': 'high',
    'graphics.vegetation': 'high',
    'graphics.viewDistance': 'high',
    'graphics.ambientOcclusion': true,
    'graphics.reflections': true,
    'graphics.volumetrics': true,
    'graphics.motionBlur': true,
  },
  ultra: {
    'graphics.antialiasing': 'traa',
    'graphics.shadows': 'ultra',
    'graphics.vegetation': 'ultra',
    'graphics.viewDistance': 'ultra',
    'graphics.ambientOcclusion': true,
    'graphics.reflections': true,
    'graphics.volumetrics': true,
    'graphics.motionBlur': true,
  },
}

/** Controls the interface itself uses. Players can't rebind these, so a menu can always be operated. */
export const uiBindings: Record<string, InputCode[]> = {
  'ui.up': ['ArrowUp', 'KeyW', 'Pad:Up'],
  'ui.down': ['ArrowDown', 'KeyS', 'Pad:Down'],
  'ui.left': ['ArrowLeft', 'KeyA', 'Pad:Left'],
  'ui.right': ['ArrowRight', 'KeyD', 'Pad:Right'],
  // Enter and Space reach the focused button through the browser.
  'ui.confirm': ['Pad:A'],
  'ui.back': ['Escape', 'Pad:B'],
  'ui.alt': ['KeyR', 'Pad:X'],
  'ui.extra': ['KeyF', 'Pad:Y'],
  'ui.tabNext': ['KeyE', 'PageDown', 'Pad:RB'],
  'ui.tabPrev': ['KeyQ', 'PageUp', 'Pad:LB'],
  'ui.subNext': ['KeyC', 'Pad:RT'],
  'ui.drop': ['Delete', 'Pad:RS'],
  'ui.subPrev': ['KeyZ', 'Pad:LT'],
}

interface Saved {
  values: Record<string, SettingValue>
  bindings: Record<string, InputCode[]>
  move?: Bindings['move']
  other?: Record<string, SettingValue>
}

/**
 * The player's preferences. They belong to the player, not to a save slot, so
 * they are stored on their own and survive starting a new game.
 */
export class SettingsStore {
  readonly defs = new Map<string, SettingDef>()
  /** Changes whenever a control is rebound, so prompts redraw. */
  readonly bindingsVersion = signal(0)
  private readonly signals = new Map<string, Signal<SettingValue>>()
  private readonly game: Game
  private readonly key: string
  private applyingPreset = false
  private stored: Saved = { values: {}, bindings: {} }

  constructor(game: Game, defs: SettingDef[] = defaultSettings) {
    this.game = game
    this.key = `gf:${game.id}:settings`
    this.read()
    this.define(...defs)
    Object.assign(game.input.bindings.buttons, structuredClone(uiBindings))
    for (const [action, codes] of Object.entries(this.stored.bindings)) game.input.bindings.buttons[action] = [...codes]
    if (this.stored.move) game.input.bindings.move = structuredClone(this.stored.move)
  }

  define(...defs: SettingDef[]) {
    for (const d of defs) {
      this.defs.set(d.id, d)
      const saved = this.stored.values[d.id]
      const value = this.valid(d, saved) ? saved : d.default
      const s = this.signals.get(d.id)
      if (s) s.value = value
      else this.signals.set(d.id, signal<SettingValue>(value))
    }
  }
  remove(...ids: string[]) {
    for (const id of ids) {
      this.defs.delete(id)
      this.signals.delete(id)
    }
  }

  /** Settings in a section, in order, without those that don't apply right now. */
  section(name: string): SettingDef[] {
    return [...this.defs.values()].filter((d) => d.id.startsWith(`${name}.`) && (d.when?.(this) ?? true))
  }
  get sections(): string[] {
    return [...new Set([...this.defs.keys()].map((id) => id.split('.')[0]))]
  }

  signal(id: string): Signal<SettingValue> {
    const s = this.signals.get(id)
    if (!s) throw new Error(`No setting named "${id}". Define it with ui.settings.define(...)`)
    return s
  }
  /** Read a setting. Inside a component or effect, this also subscribes to it. */
  num(id: string) {
    return Number(this.signal(id).value)
  }
  on(id: string) {
    return this.signal(id).value === true
  }
  text(id: string) {
    return String(this.signal(id).value)
  }

  set(id: string, value: SettingValue) {
    const d = this.defs.get(id)
    if (!d) throw new Error(`No setting named "${id}"`)
    let v = value
    if (d.kind === 'range') v = clampStep(Number(value), d)
    if (!this.valid(d, v)) throw new Error(`${JSON.stringify(value)} isn't allowed for ${id}`)
    const s = this.signal(id)
    if (s.value === v) return
    s.value = v
    this.stored.values[id] = v
    if (id === 'graphics.quality' && qualityPresetSettings[v as string]) {
      this.applyingPreset = true
      for (const [k, x] of Object.entries(qualityPresetSettings[v as string])) if (this.defs.has(k)) this.set(k, x)
      this.applyingPreset = false
    } else if (!this.applyingPreset && id in qualityPresetSettings.high && this.defs.has('graphics.quality')) {
      this.set('graphics.quality', this.matchingPreset())
    }
    this.write()
    this.game.events.emit('settings:change', { id, value: v })
  }

  /** Put one section, or everything, back to how it started. */
  reset(section?: string) {
    for (const d of this.defs.values()) if (!section || d.id.startsWith(`${section}.`)) this.set(d.id, d.default)
    if (!section || section === 'controls') this.resetBindings()
  }

  /** Call now and whenever it changes. Returns a function that stops. */
  watch(id: string, fn: (v: SettingValue) => void): () => void {
    return this.signal(id).subscribe(fn)
  }
  /** Keep something else about the player across sessions, such as their language. */
  remember(key: string, value: string | number | boolean) {
    ;(this.stored.other ??= {})[key] = value
    this.write()
  }
  remembered(key: string) {
    return this.stored.other?.[key]
  }
  /** Tell every listener about every setting. The module calls this once everything has loaded. */
  announce() {
    for (const [id, s] of this.signals) this.game.events.emit('settings:change', { id, value: s.peek() })
    this.game.events.emit('settings:bindings', { bindings: this.game.input.bindings })
  }

  // --- controls ---

  /** Actions a player may rebind, in the order they were defined. */
  get actions(): string[] {
    return Object.keys(this.game.input.bindings.buttons).filter((a) => !a.startsWith('ui.'))
  }
  codes(action: string): InputCode[] {
    this.bindingsVersion.value
    return this.game.input.bindings.buttons[action] ?? []
  }

  /**
   * Bind a control. A keyboard control replaces only keyboard ones, and a pad
   * control only pad ones. Returns the action that lost this control, if any.
   */
  rebind(action: string, code: InputCode, slot = 0): string | null {
    const b = this.game.input.bindings.buttons
    const pad = code.startsWith('Pad:')
    const previous = this.actions.find((a) => a !== action && b[a].includes(code)) ?? null
    if (previous) b[previous] = b[previous].filter((c) => c !== code)
    const same = b[action].filter((c) => c.startsWith('Pad:') === pad && c !== code)
    const other = b[action].filter((c) => c.startsWith('Pad:') !== pad)
    same[Math.min(slot, same.length)] = code
    b[action] = pad ? [...other, ...same] : [...same, ...other]
    this.bindingsChanged()
    return previous
  }
  unbind(action: string, code: InputCode) {
    const b = this.game.input.bindings.buttons
    b[action] = b[action].filter((c) => c !== code)
    this.bindingsChanged()
  }
  rebindMove(dir: keyof Bindings['move'], code: InputCode) {
    this.game.input.bindings.move[dir] = [code, ...this.game.input.bindings.move[dir].filter((c) => c !== code)].slice(0, 2)
    this.bindingsChanged()
  }
  resetBindings() {
    const b = this.game.input.bindings
    const fresh = structuredClone(defaultBindings)
    b.move = fresh.move
    for (const a of Object.keys(b.buttons)) if (!a.startsWith('ui.')) b.buttons[a] = fresh.buttons[a] ?? []
    this.stored.bindings = {}
    delete this.stored.move
    this.bindingsVersion.value++
    this.write()
    this.game.events.emit('settings:bindings', { bindings: b })
  }

  private bindingsChanged() {
    const b = this.game.input.bindings
    this.stored.bindings = Object.fromEntries(this.actions.map((a) => [a, b.buttons[a]]))
    this.stored.move = b.move
    this.bindingsVersion.value++
    this.write()
    this.game.events.emit('settings:bindings', { bindings: b })
  }

  private matchingPreset(): string {
    for (const [name, values] of Object.entries(qualityPresetSettings)) {
      if (Object.entries(values).every(([k, v]) => !this.defs.has(k) || this.signal(k).peek() === v)) return name
    }
    return 'custom'
  }

  private valid(d: SettingDef, v: unknown): v is SettingValue {
    if (d.kind === 'toggle') return typeof v === 'boolean'
    if (d.kind === 'range') return typeof v === 'number' && v >= d.min - 1e-6 && v <= d.max + 1e-6
    return typeof v === 'string' && d.options.some((o) => o.value === v)
  }
  private read() {
    try {
      const s = JSON.parse(this.game.saves.storage.get(this.key) ?? 'null') as Saved | null
      if (s && typeof s.values === 'object' && typeof s.bindings === 'object') this.stored = s
    } catch {
      // Unreadable preferences are the same as none.
    }
  }
  private write() {
    this.game.saves.storage.set(this.key, JSON.stringify(this.stored))
  }
}

function clampStep(v: number, d: RangeSetting) {
  const stepped = d.min + Math.round((v - d.min) / d.step) * d.step
  return Number(Math.max(d.min, Math.min(d.max, stepped)).toFixed(4))
}
