import { type GameModule, Order } from '@gf/core'
import { type UiOptions, UiService } from './service.ts'

/**
 * Menus, HUD, settings, and developer tools.
 *
 *   await game.use(uiModule({ theme: folio, root: document.getElementById('ui') }))
 *   const ui = game.service('ui')
 *   ui.hud.health.value = { value: 80, max: 100 }
 *   ui.screens.open('pause')
 */
export function uiModule(o: UiOptions): GameModule {
  let unmount: (() => void) | undefined
  return {
    name: 'ui',
    async init(game) {
      const ui = new UiService(game, o)
      game.provide('ui', ui)
      game.system('input', Order.input.ui, 'ui:input', () => ui._input())
      game.system('update', Order.update.ui, 'ui:frame', () => ui._frame(game.time.realDt))
      if (o.root && typeof document !== 'undefined') {
        // Views are loaded here so that everything else in the package works without a DOM.
        const { mount } = await import('./root.tsx')
        unmount = await mount(ui, o.root)
      }
      ui.settings.announce()
    },
    dispose: () => unmount?.(),
  }
}
