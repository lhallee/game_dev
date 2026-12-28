/** Loads a file as bytes. Resolves to null when it doesn't exist, and rejects when it can't be reached. */
export type FetchBytes = (url: string, signal?: AbortSignal) => Promise<Uint8Array | null>

let usual: FetchBytes | null = null
/**
 * Choose how land loads its files wherever a source doesn't say. A browser
 * finds a game's files by their address. Node has no page to start from, so
 * tools and tests read them from the game's `public` folder with this. Null
 * goes back to the network.
 */
export function loadLandWith(fetch: FetchBytes | null) {
  usual = fetch
}
/** @internal */
export const usualFetcher = () => usual

export interface FetchOptions {
  /** Requests in flight at once. */
  parallel?: number
  retries?: number
  /** Name of the browser cache to keep files in. Null keeps nothing between visits. */
  cache?: string | null
  fetch?: typeof fetch
}

/**
 * Loads files with everything map tiles need: a limit on parallel requests, one
 * request for many callers, retries with growing pauses, and a cache that lasts
 * between visits, so a place that has been seen once works offline.
 */
export function createFetcher(o: FetchOptions = {}): FetchBytes {
  const { parallel = 12, retries = 3, cache = 'gf-land-1' } = o
  const get = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  const waiting: (() => void)[] = []
  let active = 0
  const pending = new Map<string, Promise<Uint8Array | null>>()
  const store = cache !== null && typeof caches !== 'undefined' ? caches.open(cache).catch(() => null) : Promise.resolve(null)

  async function load(url: string): Promise<Uint8Array | null> {
    const kept = await store
    const hit = await kept?.match(url).catch(() => undefined)
    if (hit) return new Uint8Array(await hit.arrayBuffer())
    if (active >= parallel) await new Promise<void>((go) => waiting.push(go))
    active++
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await get(url)
          if (res.status === 404 || res.status === 403) return null
          if (!res.ok) throw new Error(`${res.status} ${res.statusText} from ${url}`)
          if (kept) kept.put(url, res.clone()).catch(() => {})
          return new Uint8Array(await res.arrayBuffer())
        } catch (err) {
          if (attempt >= retries) throw err
          await new Promise((r) => setTimeout(r, 300 * 3 ** attempt))
        }
      }
    } finally {
      active--
      waiting.shift()?.()
    }
  }

  return (url, signal) => {
    signal?.throwIfAborted()
    let p = pending.get(url)
    if (!p) {
      p = load(url).finally(() => pending.delete(url))
      pending.set(url, p)
    }
    if (!signal) return p
    // Giving up only affects this caller. Others may still want the file.
    return new Promise((resolve, reject) => {
      const stop = () => reject(signal.reason)
      signal.addEventListener('abort', stop, { once: true })
      p.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
    })
  }
}
