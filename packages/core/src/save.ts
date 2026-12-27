export interface SaveMeta {
  slot: string
  /** Milliseconds since 1970. */
  savedAt: number
  /** Shown in the load menu: chapter, place, play time, and so on. */
  summary: Record<string, string | number>
}

interface SaveFile {
  format: 1
  meta: SaveMeta
  parts: Record<string, { version: number; data: unknown }>
}

export interface SaveStorage {
  keys(): string[]
  get(key: string): string | null
  set(key: string, value: string): void
  delete(key: string): void
}

/** One system's share of a save file. */
export interface Saveable<T = any> {
  key: string
  /** Raise this when the shape of the data changes, and handle older versions in `load`. */
  version: number
  save(): T
  load(data: T, version: number): void
  /** Return to a new-game state. Also used when a save has no data for this system. */
  reset(): void
}

export class MemoryStorage implements SaveStorage {
  private readonly map = new Map<string, string>()
  keys() {
    return [...this.map.keys()]
  }
  get(key: string) {
    return this.map.get(key) ?? null
  }
  set(key: string, value: string) {
    this.map.set(key, value)
  }
  delete(key: string) {
    this.map.delete(key)
  }
}

/** localStorage, or memory when the browser blocks it (private windows, sandboxed frames). */
export function browserStorage(): SaveStorage {
  try {
    const s = globalThis.localStorage
    s.setItem('__probe', '1')
    s.removeItem('__probe')
    return {
      keys: () => Object.keys(s),
      get: (k) => s.getItem(k),
      set: (k, v) => s.setItem(k, v),
      delete: (k) => s.removeItem(k),
    }
  } catch {
    return new MemoryStorage()
  }
}

/** Collects each system's state into versioned save slots. */
export class SaveManager {
  readonly storage: SaveStorage
  private readonly prefix: string
  private readonly parts = new Map<string, Saveable>()
  constructor(gameId: string, storage: SaveStorage = browserStorage()) {
    this.prefix = `gf:${gameId}:save:`
    this.storage = storage
  }

  register(part: Saveable) {
    if (this.parts.has(part.key)) throw new Error(`Save key already registered: ${part.key}`)
    this.parts.set(part.key, part)
  }

  save(slot: string, summary: SaveMeta['summary'] = {}): SaveMeta {
    const meta: SaveMeta = { slot, savedAt: Date.now(), summary }
    const file: SaveFile = { format: 1, meta, parts: {} }
    for (const p of this.parts.values()) file.parts[p.key] = { version: p.version, data: p.save() }
    this.storage.set(this.prefix + slot, JSON.stringify(file))
    return meta
  }

  /** Returns false if the slot is empty or unreadable. Nothing changes in that case. */
  load(slot: string): boolean {
    const file = this.read(slot)
    if (!file) return false
    for (const p of this.parts.values()) {
      const saved = file.parts[p.key]
      if (saved) p.load(saved.data, saved.version)
      else p.reset()
    }
    return true
  }

  /** Put every system back to a new-game state. */
  reset() {
    for (const p of this.parts.values()) p.reset()
  }

  /** Newest first. */
  list(): SaveMeta[] {
    const out: SaveMeta[] = []
    for (const k of this.storage.keys()) {
      if (!k.startsWith(this.prefix)) continue
      const file = this.read(k.slice(this.prefix.length))
      if (file) out.push(file.meta)
    }
    return out.sort((a, b) => b.savedAt - a.savedAt)
  }

  delete(slot: string) {
    this.storage.delete(this.prefix + slot)
  }

  private read(slot: string): SaveFile | null {
    const text = this.storage.get(this.prefix + slot)
    if (!text) return null
    try {
      const file = JSON.parse(text) as SaveFile
      return file.format === 1 && file.parts ? file : null
    } catch {
      return null
    }
  }
}
