import { hash01, hypot } from '@gf/core'
import type { RenderService } from '@gf/render'
import { demo } from '../demo.ts'
import { land, oak, place, rolling, traveler } from './lib/props.ts'

/** Add `&sky=golden` and so on to compare. */
const SKIES: Record<string, (r: RenderService) => void> = {
  noon: ({ environment: e }) => {
    e.setTimeOfDay(10.2)
    e.clouds.cover = 0.38
    e.windTravel.set(2400, 3700)
  },
  golden: ({ environment: e }) => {
    e.setTimeOfDay(17.45)
    e.clouds.cover = 0.42
    e.windTravel.set(3100, 3000)
  },
  overcast: ({ environment: e }) => {
    e.setTimeOfDay(13)
    Object.assign(e.clouds, { cover: 0.9, density: 1.2 })
    e.fog.density = 0.0004
  },
  storm: ({ environment: e }) => {
    e.setTimeOfDay(15.5)
    Object.assign(e.clouds, { cover: 0.8, density: 2.2, height: 1100, scale: 4200 })
    e.fog.density = 0.0004
  },
  night: ({ environment: e }) => {
    e.setTimeOfDay(23)
    e.clouds.cover = 0.36
  },
  stars: ({ environment: e }) => {
    e.setTimeOfDay(23)
    e.clouds.cover = 0.1
    e.moonPhase = 0.12
  },
  clear: ({ environment: e }) => {
    e.setTimeOfDay(9)
    e.clouds.cover = 0.12
  },
}

export default demo({
  title: 'Sky and clouds',
  about: 'Scattered sunlight colors the sky, and clouds are solid shapes lit by the same sun. Their shadows drift across the land.',
  techniques: ['atmospheric-scattering', 'atmospheric-perspective'],
  setup({ render, look }) {
    const height = (x: number, z: number) => {
      const d = hypot(x, z)
      return (
        rolling(x, z, 210, 3) * 26 * Math.min(1, 0.12 + d / 420) + rolling(x, z, 1400, 5) * 150 * Math.min(1, Math.max(0, (d - 300) / 2400))
      )
    }
    render.add(land({ size: 14000, segments: 220, height }))
    const at = (x: number, z: number) => height(x, z)
    render.add(place(oak(11, 4), 9, at(9, -16) - 0.2, -16))
    for (let i = 0; i < 46; i++) {
      const a = hash01(i, 1) * 2.4 - 2.75
      const r = 90 + hash01(i, 2) ** 1.4 * 620
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      render.add(place(oak(9 + hash01(i, 3) * 6, i), x, at(x, z) - 0.4, z))
    }
    render.add(place(traveler(), 4.6, at(4.6, -10.5), -10.5, 1, 0.5))
    const pick = new URLSearchParams(location.search).get('sky') ?? 'noon'
    SKIES[pick]?.(render)
    render.environment.rebuildSky()
    look([0, at(0, 0) + 1.5, 0], [-2.2, at(0, 0) + 6.3, -20], 62)
  },
})
