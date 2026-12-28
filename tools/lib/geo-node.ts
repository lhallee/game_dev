import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createFetcher, type FetchBytes, loadLandWith } from '../../packages/world/src/geo/fetcher.ts'

export const REPO = resolve(import.meta.dirname, '../..')
export const CACHE = join(REPO, '.cache')

/**
 * The same loader the browser uses, keeping files on disk in `.cache`. A file
 * is downloaded once, however many commands ask for it.
 */
export function diskFetcher(folder = join(CACHE, 'tiles'), parallel = 16): FetchBytes {
  const network = createFetcher({ parallel, cache: null, retries: 4 })
  return async (url, signal) => {
    const file = join(folder, url.replace(/^https?:\/\//, '').replace(/[?&=:]/g, '_'))
    if (existsSync(file)) return new Uint8Array(readFileSync(file))
    const bytes = await network(url, signal)
    if (bytes) {
      mkdirSync(dirname(file), { recursive: true })
      // Written aside and renamed, so a stopped download never leaves half a file.
      const part = `${file}.${process.pid}.part`
      writeFileSync(part, bytes)
      renameSync(part, file)
    }
    return bytes
  }
}

/**
 * Give a game that runs in Node its land: baked files from its own `public`
 * folder, and map tiles through the cache on disk.
 */
export function useGameLand(gameDir: string) {
  const net = diskFetcher()
  loadLandWith(async (url, signal) => {
    if (/^https?:/.test(url)) return net(url, signal)
    const file = join(gameDir, 'public', url)
    return existsSync(file) ? new Uint8Array(readFileSync(file)) : null
  })
}
