import { Order, tune } from '@gf/core'
import type { RenderService } from '@gf/render'

const feel = tune('plants.rise', {
  /** Seconds for flattened grass to stand half way up again. */
  grass: 26,
  /** The same for tracks in snow, which only wind and new snow fill in. */
  snow: 900,
})

/** Rows of the ground map done each frame. The whole map takes about a second. */
const ROWS = 4
const busy = new WeakSet<RenderService>()

/** Let trampled and blasted grass stand up again, little by little. `Grass` turns this on. */
export function riseAgain(render: RenderService) {
  if (busy.has(render)) return
  busy.add(render)
  let row = 0
  let since = 0
  let changed = false
  render.game.system('update', Order.update.world + 5, 'grass:rise', (dt) => {
    const { data, cells } = render.ground
    since += dt
    const half = render.environment.u.snow.value > 0.15 ? feel.snow : feel.grass
    // Each row is visited once per pass, so it owes a whole pass worth of time.
    const keep = 0.5 ** ((since * (cells / ROWS)) / half)
    since = 0
    for (let k = row * cells * 8 + 5, end = (row + ROWS) * cells * 8; k < end; k += 8) {
      if (data[k] === 0) continue
      data[k] = data[k] < 0.02 ? 0 : data[k] * keep
      changed = true
    }
    row = (row + ROWS) % cells
    // The map uploads as a whole, so do that once per pass.
    if (row === 0 && changed) {
      changed = false
      render.ground.touch()
    }
  })
}
