/**
 * Tunables: the numbers that decide how a game feels, kept as live data.
 *
 *   const run = tune('movement.run', { speed: 5.6, accel: 60 })
 *
 * Read `run.speed` each time you use it. The debug panel, a preset file, or a
 * URL such as `?tune=movement.run.speed:9` can then change it while playing.
 */
export type TuneValue = number | boolean | string
export type TuneGroup = Record<string, TuneValue>

interface Entry {
  live: TuneGroup
  defaults: TuneGroup
}

const registry = new Map<string, Entry>()
const pending = new Map<string, TuneValue>()

export function tune<T extends TuneGroup>(path: string, defaults: T): { -readonly [K in keyof T]: Widen<T[K]> } {
  const existing = registry.get(path)
  if (existing) return existing.live as any
  const live = { ...defaults }
  registry.set(path, { live, defaults: { ...defaults } })
  for (const key of Object.keys(live)) {
    const v = pending.get(`${path}.${key}`)
    if (v !== undefined) (live as TuneGroup)[key] = v
  }
  return live as any
}

type Widen<V> = V extends number ? number : V extends boolean ? boolean : V extends string ? string : V

/** Set one value by full path. Works before the group exists, too. */
export function setTunable(path: string, value: TuneValue) {
  const dot = path.lastIndexOf('.')
  const entry = registry.get(path.slice(0, dot))
  const key = path.slice(dot + 1)
  if (!entry) {
    pending.set(path, value)
    return
  }
  if (!(key in entry.live)) throw new Error(`Unknown tunable: ${path}`)
  if (typeof entry.live[key] !== typeof value) {
    throw new Error(`Tunable ${path} is a ${typeof entry.live[key]}, got ${typeof value}`)
  }
  entry.live[key] = value
}

/** Apply a preset: { 'movement.run': { speed: 9 } }. */
export function applyTunables(preset: Record<string, TuneGroup>) {
  for (const [group, values] of Object.entries(preset)) {
    for (const [key, v] of Object.entries(values)) setTunable(`${group}.${key}`, v)
  }
}

/** Everything that differs from its default, in preset form. Save this to keep a tuning session. */
export function changedTunables(): Record<string, TuneGroup> {
  const out: Record<string, TuneGroup> = {}
  for (const [path, { live, defaults }] of registry) {
    for (const key of Object.keys(live)) {
      if (live[key] !== defaults[key]) (out[path] ??= {})[key] = live[key]
    }
  }
  return out
}

export function resetTunables() {
  for (const { live, defaults } of registry.values()) Object.assign(live, defaults)
}

export const tunableGroups = (): ReadonlyMap<string, Readonly<Entry>> => registry

/** Read overrides from a query string: `?tune=a.b.c:1,a.b.d:true`. */
export function tunablesFromQuery(query: string) {
  const spec = new URLSearchParams(query).get('tune')
  if (!spec) return
  for (const part of spec.split(',')) {
    const i = part.lastIndexOf(':')
    if (i < 0) continue
    const raw = part.slice(i + 1)
    const num = Number(raw)
    setTunable(part.slice(0, i), raw === 'true' ? true : raw === 'false' ? false : Number.isNaN(num) ? raw : num)
  }
}
