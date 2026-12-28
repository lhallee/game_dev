import type { Game } from '@gf/core'
import { computed, type ReadonlySignal, signal } from '@preact/signals'
import type { ComponentType } from 'preact'
import type { UiSound } from './theme/theme.ts'

export interface ScreenDef {
  id: string
  /** Stop the game while it's open. */
  pause?: boolean
  /** Who gets input: `ui` for menus, `none` for title cards, `gameplay` for hints over play. */
  input?: 'ui' | 'none' | 'gameplay'
  /** `page` fills the screen, `overlay` sits on top of what's open, `card` is a passing announcement. */
  layer?: 'page' | 'overlay' | 'card'
  /** Escape or B closes it. On by default for pages and overlays. */
  closable?: boolean
  /** Keep the HUD visible behind it. */
  hud?: boolean
  /** Screens in a group take each other's place, like tabs in one menu. */
  group?: string
  /** The page title, as a string key. */
  title?: string
  /** Close by itself after this many seconds. A card opened with `seconds` among its props uses those. */
  seconds?: number
  sound?: UiSound
  view?: ComponentType<any>
}

export interface OpenScreen {
  key: number
  def: ScreenDef
  props: Record<string, unknown>
  leaving: boolean
  /** Took the place of another screen in its group, so it shouldn't make an entrance. */
  switched: boolean
}

declare module '@gf/core' {
  interface GameEvents {
    'ui:open': { screen: string }
    'ui:close': { screen: string; result?: unknown }
  }
}

interface Record_ extends OpenScreen {
  release: () => void
  resolve: (result: unknown) => void
  closed: Promise<unknown>
}

/**
 * What is open, in order. Opening a screen takes over input and pauses the
 * game if it should. Closing gives both back, no matter how it was closed.
 */
export class ScreenStack {
  readonly list = signal<OpenScreen[]>([])
  /** The screen that has the player's attention. */
  readonly top: ReadonlySignal<OpenScreen | null>
  readonly hudVisible: ReadonlySignal<boolean>
  /** Seconds that a closing screen stays to animate out. 0 removes it at once. */
  exitTime = 0.18
  /** Called before a screen opens or closes, for sounds and pointer lock. */
  onSound: (s: UiSound) => void = () => {}

  private readonly game: Game
  private readonly defs = new Map<string, ScreenDef>()
  private open_: Record_[] = []
  private nextKey = 1

  constructor(game: Game) {
    this.game = game
    this.top = computed(() => this.list.value.findLast((s) => !s.leaving && s.def.layer !== 'card') ?? null)
    this.hudVisible = computed(() => this.list.value.every((s) => s.leaving || s.def.hud))
  }

  define(...defs: ScreenDef[]) {
    for (const d of defs) this.defs.set(d.id, { ...this.defs.get(d.id), ...d })
  }
  /** Take out screens the game has no use for. The tabs, menu entries, and shortcuts that lead to them go too. */
  remove(...ids: string[]) {
    for (const id of ids) {
      this.close(id)
      this.defs.delete(id)
    }
  }
  definition(id: string) {
    return this.defs.get(id)
  }
  get ids() {
    return [...this.defs.keys()]
  }

  /** Open a screen. Resolves when it closes, with whatever it was closed with. */
  open<T = unknown>(id: string, props: Record<string, unknown> = {}): Promise<T | undefined> {
    const def = this.defs.get(id)
    if (!def) throw new Error(`No screen named "${id}". Define it with ui.screens.define({ id: '${id}', view: ... })`)
    const existing = this.open_.find((s) => s.def.id === id && !s.leaving)
    if (existing) {
      existing.props = props
      this.publish()
      return existing.closed as Promise<T | undefined>
    }
    const inGroup = def.group ? this.open_.filter((s) => s.def.group === def.group && !s.leaving) : []

    const input = def.input ?? (def.layer === 'card' ? 'gameplay' : 'ui')
    const giveBack = input === 'gameplay' ? () => {} : this.game.input.pushContext(input)
    // The press that opened this screen mustn't also press something in it.
    if (input !== 'gameplay') for (const a of Object.keys(this.game.input.bindings.buttons)) this.game.input.state(a).consumed = true
    const reason = `ui:${id}:${this.nextKey}`
    if (def.pause) this.game.time.pause(reason)
    this.onSound(def.sound ?? 'open')
    const { promise, resolve } = Promise.withResolvers<unknown>()
    const key = this.nextKey++
    this.open_.push({
      key,
      def,
      props,
      leaving: false,
      switched: inGroup.length > 0,
      closed: promise,
      resolve,
      release: () => {
        giveBack()
        this.game.time.resume(reason)
      },
    })
    // Take over first and let go after, so the game never runs for a moment in between.
    for (const s of inGroup) this.finish(s, undefined, true, true)
    this.publish()
    this.game.events.emit('ui:open', { screen: id })
    const seconds = def.layer === 'card' && typeof props.seconds === 'number' ? props.seconds : def.seconds
    // It may have been closed and opened again by then.
    if (seconds) this.game.realTimeline.after(seconds, () => this.open_.some((s) => s.key === key && !s.leaving) && this.close(id))
    return promise as Promise<T | undefined>
  }

  isOpen(id: string) {
    return this.list.value.some((s) => s.def.id === id && !s.leaving)
  }

  /** Close a screen by name, or the one on top. */
  close(id?: string, result?: unknown) {
    const s = id
      ? this.open_.findLast((x) => x.def.id === id && !x.leaving)
      : this.open_.findLast((x) => !x.leaving && x.def.layer !== 'card')
    if (s) this.finish(s, result)
  }

  /** The player pressed Back. Returns false if nothing could close. */
  back(): boolean {
    const s = this.open_.findLast((x) => !x.leaving && x.def.layer !== 'card')
    if (!s || s.def.closable === false) return false
    this.onSound('back')
    this.finish(s, undefined, true)
    return true
  }

  closeAll() {
    for (const s of [...this.open_].reverse()) if (!s.leaving) this.finish(s, undefined, true)
  }

  private finish(s: Record_, result: unknown, quiet = false, atOnce = false) {
    if (s.leaving) return
    s.leaving = true
    s.release()
    if (!quiet && s.def.layer !== 'card') this.onSound('close')
    const remove = () => {
      this.open_ = this.open_.filter((x) => x !== s)
      this.publish()
    }
    if (this.exitTime > 0 && !atOnce) {
      this.publish()
      this.game.realTimeline.after(this.exitTime, remove)
    } else remove()
    this.game.events.emit('ui:close', { screen: s.def.id, result })
    s.resolve(result)
  }

  private publish() {
    this.list.value = this.open_.map(({ key, def, props, leaving, switched }) => ({ key, def, props, leaving, switched }))
  }
}
