import type { GameModule } from '@gf/core'
import type { Roads } from '../survey/index.ts'
import { TownField } from './field.ts'
import type { Towns } from './land.ts'

declare module '@gf/core' {
  interface ServiceMap {
    towns: TownField
  }
}

/**
 * Stands the land's towns up around the player, as the `towns` service:
 *
 *   await game.use(landModule({ source: withTowns(source, { sites }) }), townsModule())
 *   await game.service('land').settled()
 *   await game.service('towns').settled()
 *
 * Add it after `procgenModule`, which draws the buildings. With physics they
 * are solid, with `destructionModule` they break, and with `vfxModule` their
 * chimneys smoke. Without a renderer the same walls stand around the players.
 */
export function townsModule(): GameModule {
  let field: TownField | null = null
  return {
    name: 'towns',
    needs: ['land'],
    async init(game) {
      const land = game.service('land')
      const { towns = nowhere, roads } = land.source as { towns?: Towns; roads?: Roads }
      if (towns === nowhere && !roads)
        throw new Error('This land has no towns. Wrap its source: landModule({ source: withTowns(source, { sites: [...] }) }).')
      const render = game.maybe('render')
      const surfaces = game.maybe('surfaces')
      if (render && !surfaces) throw new Error('townsModule draws buildings with the `surfaces` service. Add procgenModule() before it.')
      const view = render && surfaces ? new (await import('./view.ts')).TownView(game, render, surfaces) : null
      field = new TownField(game, land, towns, view)
      game.provide('towns', field)
    },
    dispose: () => field?.dispose(),
  }
}

/** Land with roads but no towns still has bridges to build. */
const nowhere: Towns = {
  version: 0,
  add: () => {
    throw new Error('This land has no towns to add to. Wrap its source in withTowns first.')
  },
  near: async () => [],
  town: async () => null,
  lot: async () => null,
}
