import { Game, MemoryStorage } from '@gf/core'
import { folio, type UiOptions, uiModule } from '../src/index.ts'
import { fillSample } from '../src/sample.ts'

export interface BootOptions extends Partial<UiOptions> {
  storage?: MemoryStorage
  /** Fill every model with the sample game. On by default. */
  sample?: boolean
  mark?: (text: string) => string
}

/** A game with only an interface in it. */
export async function boot({ storage = new MemoryStorage(), sample = true, mark, ...options }: BootOptions = {}) {
  const game = new Game({ id: 'test', storage })
  await game.use(uiModule({ theme: folio, instant: true, ...options }))
  const ui = game.service('ui')
  if (sample) fillSample(ui, { mark })
  return { game, ui, storage }
}
