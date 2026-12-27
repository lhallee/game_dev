import type { GameModule } from '@gf/core'
import { PlantField, type PlantFieldOptions } from './field.ts'

declare module '@gf/core' {
  interface ServiceMap {
    plants: PlantField
  }
}

/**
 * Trees, undergrowth, and grass on the land, as the `plants` service:
 *
 *   await game.use(landModule({ source, palette: 'autumn' }), plantsModule({ biome: 'temperate deciduous', season: 'autumn' }))
 *   await game.service('land').settled()
 *   await game.service('plants').settled()
 *
 * Without a renderer the same trees stand around the players, solid and ready
 * to be cut, so rules about them can be tested in Node.
 */
export function plantsModule(o: PlantFieldOptions): GameModule {
  let field: PlantField | null = null
  return {
    name: 'plants',
    needs: ['land'],
    init(game) {
      field = new PlantField(game, o)
      game.provide('plants', field)
    },
    dispose: () => field?.dispose(),
  }
}
