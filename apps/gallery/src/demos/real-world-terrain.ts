import { procgenModule } from '@gf/procgen'
import { applySky, type EarthSource, earthSource, landModule, noiseSource, placeFrame, plantsModule } from '@gf/world'
import { demo } from '../demo.ts'
import { enough, hikerAhead, lookFrom, num, params, type Viewpoint } from './lib/viewpoint.ts'

/** Meters east and south of the middle of the frame. */
const VIEWS: Record<string, Viewpoint> = {
  /** On a ridge 1,350 meters above the water, where no trees grow anymore. */
  ridge: { at: [3668, 1523], up: 2.3, yaw: 315, pitch: -0.15, fov: 60 },
  /** From the slope below Ørnesvingen, looking down the fjord. */
  fjord: { at: [3444, -2231], up: 120, yaw: 228, pitch: -0.2, fov: 66 },
  /** From a boat below the Seven Sisters. */
  boat: { at: [574, 33], up: 2.4, yaw: 300, pitch: 0.2, fov: 75 },
  /** Over the plateau, toward the coast. */
  air: { at: [-1775, -1672], up: 700, yaw: 120, pitch: -0.3, fov: 60 },
}

/**
 * Extra URL parameters: `view` (ridge, fjord, boat, air), `lat` and `lon` for any other
 * place on Earth, `month`, `hour` in solar time, and `source=noise` to see what
 * happens without a network.
 */
export default demo({
  title: 'The real Earth',
  about:
    'Geirangerfjord in Norway at true scale, with the sun where it stands on that day and hour. Heights stream from public surveys. What grows where was baked with `pnpm world bake`, and any other place works without that step, only with more guesswork. Elevation: Terrain Tiles on AWS, with data from Kartverket. Land cover: © ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. CC BY 4.0.',
  techniques: ['real-world-terrain', 'atmospheric-perspective', 'water', 'planar-reflections'],
  async setup(ctx) {
    const { game, render } = ctx
    const place = { lat: num('lat', 62.105), lon: num('lon', 7.094) }
    const elsewhere = params.has('lat')
    const frame = placeFrame(place)
    const date = { year: 2024, month: num('month', 8), day: 12, hour: num('hour', 9.5) }
    const earth =
      params.get('source') === 'noise' ? null : await reach(earthSource({ frame, date, packs: elsewhere ? [] : 'land/geirangerfjord' }))
    const source = earth ?? noiseSource({ preset: 'fjords', seed: 5 })
    await game.use(procgenModule(), landModule({ source, water: { sea: elsewhere ? 'sea' : 'glacial' } }))
    if (earth) applySky(render.environment, frame, date, { x: 0, z: 0 })
    else render.environment.setTimeOfDay(date.hour)
    render.environment.rebuildSky()
    const view = VIEWS[params.get('view') ?? 'ridge'] ?? VIEWS.ridge
    const eye = await lookFrom(
      ctx,
      elsewhere ? { at: [0, 0], up: 60, yaw: 0, pitch: -0.1 } : earth ? view : { at: [6281, -5000], up: 3, yaw: 270, pitch: 0.05 },
    )
    if (view === VIEWS.ridge && !elsewhere) hikerAhead(ctx, eye)
    await game.service('land').settled(enough)
    if (params.get('plants') !== '0') await game.use(plantsModule({ biome: 'boreal', seed: 5 }))
    await game.maybe('plants')?.settled()
  },
})

/** The source, or null when its tiles can't be reached. */
async function reach(source: EarthSource): Promise<EarthSource | null> {
  try {
    await source.tile(0, 0, 4096, 8, AbortSignal.timeout(45_000))
    return source
  } catch (e) {
    console.info(`Can't reach the elevation tiles, so this is invented land instead. ${(e as Error).message}`)
    source.dispose?.()
    return null
  }
}
