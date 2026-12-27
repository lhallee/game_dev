import { parentPort, workerData } from 'node:worker_threads'
import { EarthCore, type EarthSpec } from '../../packages/world/src/geo/earth-core.ts'
import { readCover } from './geo-cover.ts'
import { diskFetcher } from './geo-node.ts'

/** Works out pieces of a land pack on another core. See `geo-bake.ts`. */
export type BakeJob = { type: 'ground' | 'streams' | 'heights'; z: number; x: number; y: number }

const { spec, zooms } = workerData as { spec: EarthSpec; zooms: number[] }
const earth = EarthCore.create(spec, { fetch: diskFetcher(), cover: readCover, zooms, keep: 24 })

parentPort?.on('message', async ({ id, job }: { id: number; job: BakeJob }) => {
  try {
    const e = await earth
    const { type, z, x, y } = job
    const result =
      type === 'ground'
        ? { type, tile: await e.ground(z, x, y) }
        : type === 'streams'
          ? { type, block: await e.streamBlock(z, x, y) }
          : { type, z, x, y, heights: await e.elevation.window(z, x * 256, y * 256, 256, 256) }
    parentPort?.postMessage({ id, result })
  } catch (err) {
    parentPort?.postMessage({ id, error: err instanceof Error ? (err.stack ?? err.message) : String(err) })
  }
})
