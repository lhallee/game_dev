/** Where an asset came from. Required for anything the factory didn't generate itself. */
export interface AssetCredit {
  source: string
  author?: string
  /** An SPDX id when there is one: CC0-1.0, CC-BY-4.0, MIT, and so on. */
  license: string
  url?: string
}

interface Entry {
  load: () => Promise<unknown>
  promise?: Promise<unknown>
  credit?: AssetCredit
}

/** Loads each asset once, reports progress, and remembers who to credit. */
export class AssetLibrary {
  private readonly entries = new Map<string, Entry>()

  define<T>(id: string, load: () => Promise<T>, credit?: AssetCredit) {
    this.entries.set(id, { load, credit })
  }
  has(id: string) {
    return this.entries.has(id)
  }
  get<T>(id: string): Promise<T> {
    const e = this.entries.get(id)
    if (!e) return Promise.reject(new Error(`Unknown asset: ${id}`))
    e.promise ??= e.load().catch((err) => {
      // Allow a retry after a network failure.
      e.promise = undefined
      throw err
    })
    return e.promise as Promise<T>
  }
  async preload(ids: string[], onProgress?: (done: number, total: number) => void) {
    let done = 0
    onProgress?.(0, ids.length)
    await Promise.all(ids.map((id) => this.get(id).then(() => onProgress?.(++done, ids.length))))
  }
  /** For the credits screen. */
  credits(): (AssetCredit & { id: string })[] {
    return [...this.entries].flatMap(([id, e]) => (e.credit ? [{ id, ...e.credit }] : []))
  }
}
