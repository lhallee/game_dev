import type { Game } from '@gf/core'
import { computed, effect, type Signal, signal } from '@preact/signals'
import { codeForAction, controlName, type GlyphDevice, glyphFor, type PadFamily, padFamily } from './input/glyphs.ts'
import { type Dir, type Navigator, Repeater } from './input/nav.ts'
import { readSticks } from './input/pads.ts'
import { defaultTouchLayout, type TouchLayout } from './input/touch-layout.ts'
import { Locale } from './locale.ts'
import {
  createHudModel,
  createMapModel,
  createMenuModels,
  type HudModel,
  type MapModel,
  type MenuModels,
  type WorldPoint,
} from './models/index.ts'
import { ScreenStack } from './screen-stack.ts'
import { builtInScreens } from './screens.ts'
import { defaultSettings, type SettingDef, SettingsStore } from './settings.ts'
import { type SizeClass, typeUnit } from './sheet.ts'
import type { ColorVision, Theme, UiSound } from './theme/theme.ts'

declare module '@gf/core' {
  interface ServiceMap {
    ui: UiService
  }
}

/** What `game.attachInput(canvas)` returns fits here. */
export interface PointerControl {
  lockPointer(): void
  unlockPointer(): void
}

export interface UiOptions {
  theme: Theme
  /** Where to draw. Without one, or outside a browser, the interface keeps its state but draws nothing. */
  root?: HTMLElement | null
  settings?: SettingDef[]
  /** Which actions open which screens during play. Set one to null to turn it off. */
  hotkeys?: Record<string, string | null>
  /** Capture and release the mouse as menus close and open. */
  pointer?: PointerControl
  /** Finish every animation at once, for screenshots and tests. */
  instant?: boolean
  /** Tuning panel, console, and entity inspector. */
  devTools?: boolean
  /** Buttons for phones and tablets. */
  touch?: TouchLayout
}

const hotkeys: Record<string, string> = {
  pause: 'pause',
  inventory: 'inventory',
  map: 'map',
  journal: 'journal',
  skills: 'skills',
  photo: 'photo',
}

export interface ConfirmOptions {
  title: string
  text?: string
  confirm?: string
  cancel?: string
  danger?: boolean
  /** Seconds the player must hold to confirm. */
  hold?: number
}

/** The interface: its models, screens, settings, language, and look. */
export class UiService {
  readonly game: Game
  readonly settings: SettingsStore
  readonly locale: Locale
  readonly screens: ScreenStack
  readonly theme: Signal<Theme>
  readonly hud: HudModel = createHudModel()
  readonly map: MapModel = createMapModel()
  readonly menus: MenuModels = createMenuModels()
  /** What the player is holding right now. Prompts follow it. */
  readonly device = signal<GlyphDevice>('keyboard')
  readonly pad = signal<PadFamily>('xbox')
  readonly size = signal<{ size: SizeClass; portrait: boolean; unit: number }>({ size: 'wide', portrait: false, unit: 1 })
  /** The interface's box, in CSS pixels. It changes with every step of a resize, so prefer `size`. */
  readonly page = signal({ width: 1920, height: 1080 })
  /** Size of one layout unit for what's drawn over play. Below the usual phone size it keeps shrinking, so buttons and bars stay apart. */
  readonly playUnit = computed(() => {
    const { width, height } = this.page.value
    return Math.min(this.size.value.unit, Math.min(width, height) / 640, Math.max(width, height) / 1400)
  })
  readonly touch: Signal<TouchLayout>
  /** Whether touch controls are on the screen. */
  readonly touching = computed(() => {
    const want = this.settings.text('controls.touch')
    const wanted = want === 'on' || (want === 'auto' && this.device.value === 'touch')
    return wanted && !this.screens.top.value && this.screens.hudVisible.value && this.hud.shown.value
  })
  /** How much larger text is than the layout around it, from 1. Small screens and large text both raise it. */
  readonly crowding = computed(() =>
    Math.max(1, (typeUnit(this.size.value.unit) * this.settings.num('accessibility.textSize')) / this.size.value.unit),
  )
  readonly instant: boolean
  readonly devTools: boolean
  /** Read by screen readers. */
  readonly announcement = signal('')
  /** Set in the browser. */
  nav: Navigator | null = null
  hotkeys: Record<string, string | null>
  pointer: PointerControl
  /**
   * World position to pixels, or null when it's behind the camera. Uses the
   * render service when there is one.
   */
  project: (p: WorldPoint) => { x: number; y: number } | null
  /** Commands for the developer console, by name. */
  readonly commands = new Map<string, { help: string; run: (args: string[]) => unknown; offer?: () => readonly string[] }>()
  private readonly frames = new Set<(dt: number) => void>()
  private readonly repeater = new Repeater()

  constructor(game: Game, o: UiOptions) {
    this.game = game
    this.locale = new Locale(game.strings)
    this.settings = new SettingsStore(game, o.settings ?? defaultSettings)
    this.screens = new ScreenStack(game)
    this.theme = signal(o.theme)
    this.touch = signal(o.touch ?? defaultTouchLayout)
    this.instant = o.instant ?? false
    this.devTools = o.devTools ?? false
    this.hotkeys = { ...hotkeys, ...o.hotkeys }
    this.pointer = o.pointer ?? { lockPointer: () => {}, unlockPointer: () => globalThis.document?.exitPointerLock?.() }
    this.screens.define(...builtInScreens)
    this.screens.exitTime = this.instant ? 0 : o.theme.motion.exit
    this.screens.onSound = (s) => this.sound(s)
    const language = this.settings.remembered('language')
    if (typeof language === 'string') this.locale.language = language
    // The renderer is optional, and this package doesn't depend on it.
    this.project = (p) => (game as any).maybe('render')?.toScreen(p) ?? null
    this.applySettings()
  }

  /** Player-facing text by key. */
  get t() {
    return this.locale.t
  }

  setTheme(theme: Theme) {
    this.theme.value = theme
    this.screens.exitTime = this.instant ? 0 : theme.motion.exit
  }

  /** Change the language and remember it. */
  setLanguage(code: string) {
    this.locale.language = code
    this.settings.remember('language', code)
  }

  get reducedMotion() {
    return this.instant || this.settings.on('accessibility.reduceMotion')
  }
  get vision(): ColorVision {
    return this.settings.text('accessibility.colorVision') as ColorVision
  }

  /** Make an interface sound. Themes choose which. */
  sound(name: UiSound) {
    this.game.events.emit('sound', { name: this.theme.peek().sounds[name] ?? `ui/${name}` })
  }

  /** Ask before doing something that matters. */
  async confirm(o: ConfirmOptions): Promise<boolean> {
    return (await this.screens.open<boolean>('confirm', o as unknown as Record<string, unknown>)) === true
  }

  /** Run a function every frame while a part of the interface is on screen. */
  onFrame(fn: (dt: number) => void): () => void {
    this.frames.add(fn)
    return () => this.frames.delete(fn)
  }

  /** The control for an action, as the player would name it: "E", "Cross", "Right mouse". */
  controlFor(action: string): string {
    this.settings.bindingsVersion.value
    if (this.device.value === 'touch') return this.t('controls.tap')
    return controlName(this.codeFor(action), this.pad.value, this.t)
  }
  glyph(action: string, code?: string) {
    this.settings.bindingsVersion.value
    if (this.device.value === 'touch' && !code) return { kind: 'touch' } as const
    return glyphFor(code ?? this.codeFor(action), this.pad.value, this.t)
  }
  private codeFor(action: string) {
    const device = this.device.value
    // The browser presses the focused button for Enter, so it isn't in the bindings.
    if (action === 'ui.confirm' && device === 'keyboard') return 'Enter'
    return codeForAction(this.game.input.bindings, action, device)
  }

  /** Add a command to the developer console. `offer` lists what Tab can fill in after the name. */
  command(name: string, help: string, run: (args: string[]) => unknown, offer?: () => readonly string[]) {
    this.commands.set(name, { help, run, offer })
  }

  /** @internal */
  _input() {
    const { input } = this.game
    if (this.device.peek() !== input.device) this.device.value = input.device
    if (input.device === 'gamepad' && this.settings.text('controls.glyphs') === 'auto') {
      const id = globalThis.navigator?.getGamepads?.().find((p) => p?.connected)?.id
      const family = id ? padFamily(id) : this.pad.peek()
      if (family !== this.pad.peek()) this.pad.value = family
    }
    if (input.context === 'ui') {
      this.navigate()
      return
    }
    if (input.context !== 'gameplay' || this.screens.top.peek()) return
    for (const action in this.hotkeys) {
      const screen = this.hotkeys[action]
      if (screen && this.screens.definition(screen) && input.consume(action, 0.1)) {
        this.screens.open(screen)
        return
      }
    }
  }
  /** Directions, confirm, and back while a menu is open. */
  private navigate() {
    const { input, time } = this.game
    // `consumed` is set when a press opened this menu. It counts again once it's released and pressed anew.
    const held = (a: string) => input.state(a).down && !input.state(a).consumed
    const { left } = readSticks(0.45)
    const dir: Dir | null = held('ui.up')
      ? 'up'
      : held('ui.down')
        ? 'down'
        : held('ui.left')
          ? 'left'
          : held('ui.right')
            ? 'right'
            : left.x === 0 && left.y === 0
              ? null
              : Math.abs(left.x) > Math.abs(left.y)
                ? left.x > 0
                  ? 'right'
                  : 'left'
                : left.y > 0
                  ? 'down'
                  : 'up'
    const step = this.repeater.update(dir, time.realDt)
    if (step) this.nav?.move(step)
    const ok = input.state('ui.confirm')
    if (ok.justPressed && !ok.consumed) this.nav?.press(true)
    if (ok.justReleased && !ok.consumed) this.nav?.press(false)
    if (input.pressed('ui.back') && !input.state('ui.back').consumed) this.screens.back()
  }

  /** @internal */
  _frame(dt: number) {
    for (const fn of this.frames) fn(dt)
  }

  /** Settings the core and the interface can apply by themselves. The kit handles graphics and audio. */
  private applySettings() {
    const s = this.settings
    const { input, time } = this.game
    const base = { ...input.settings }
    effect(() => {
      input.settings.mouseSensitivity = base.mouseSensitivity * s.num('controls.mouseSensitivity')
      input.settings.stickSensitivity = base.stickSensitivity * s.num('controls.stickSensitivity')
      input.settings.deadzone = s.num('controls.deadzone')
      input.settings.invertY = s.on('controls.invertY')
      input.settings.rumble = s.num('controls.vibration')
    })
    effect(() => {
      time.baseScale = s.num('accessibility.gameSpeed')
    })
    effect(() => {
      const g = s.text('controls.glyphs')
      if (g !== 'auto') this.pad.value = g as PadFamily
    })
  }
}
