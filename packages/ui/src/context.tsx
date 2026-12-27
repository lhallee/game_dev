import { type ReadonlySignal, useSignalEffect } from '@preact/signals'
import { type ComponentChildren, createContext } from 'preact'
import { useContext, useEffect, useRef } from 'preact/hooks'
import type { UiService } from './service.ts'

const Context = createContext<UiService | null>(null)

export const UiProvider = ({ ui, children }: { ui: UiService; children: ComponentChildren }) => (
  <Context.Provider value={ui}>{children}</Context.Provider>
)

/** The interface service, from any component. */
export function useUi(): UiService {
  const ui = useContext(Context)
  if (!ui) throw new Error('useUi() only works inside the interface. Draw this component from a screen or the HUD.')
  return ui
}
/** Text by key, redrawn when the language changes. */
export const useT = () => useUi().t

/** Run every frame while mounted. Use it to move things, never to re-render. */
export function useFrame(fn: (dt: number) => void) {
  const ui = useUi()
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => ui.onFrame((dt) => latest.current(dt)), [ui])
}

/** Respond to a UI action such as `ui.alt` while this component is on the top screen. */
export function useAction(action: string, fn: () => void, enabled = true) {
  const ui = useUi()
  const latest = useRef(fn)
  latest.current = fn
  const ref = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!enabled) return
    return ui.onFrame(() => {
      const s = ui.game.input.state(action)
      if (!s.justPressed || s.consumed) return
      const scope = ui.nav?.scope()
      if (ref.current && scope && !scope.contains(ref.current)) return
      s.consumed = true
      latest.current()
    })
  }, [ui, action, enabled])
  return ref
}

/** Call `fn` when a signal changes, but not for its first value. */
export function useChange<T>(s: ReadonlySignal<T>, fn: (now: T, before: T) => void) {
  const before = useRef(s.peek())
  useSignalEffect(() => {
    const now = s.value
    if (now === before.current) return
    const old = before.current
    before.current = now
    fn(now, old)
  })
}
