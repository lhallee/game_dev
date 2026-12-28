import { changedTunables, resetTunables, setTunable, type TuneValue, tunableGroups } from '@gf/core'
import type { UiService } from '../service.ts'

/** Split a command line on spaces, keeping quoted text and `{...}` together. */
export function words(line: string): string[] {
  const out: string[] = []
  let now = ''
  let quote = ''
  let depth = 0
  for (const c of line.trim()) {
    if (quote) {
      if (c === quote) quote = ''
      else now += c
      continue
    }
    if ((c === '"' || c === "'") && depth === 0) {
      quote = c
      continue
    }
    if (c === '{' || c === '[') depth++
    if (c === '}' || c === ']') depth--
    if (c === ' ' && depth <= 0) {
      if (now) out.push(now)
      now = ''
    } else now += c
  }
  if (now) out.push(now)
  return out
}

export const parseValue = (raw: string): TuneValue =>
  raw === 'true' ? true : raw === 'false' ? false : raw.trim() !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : raw

/** Every tunable's full path. */
export const tunablePaths = () => [...tunableGroups()].flatMap(([group, e]) => Object.keys(e.live).map((k) => `${group}.${k}`))
const readTunable = (path: string) => {
  const dot = path.lastIndexOf('.')
  return tunableGroups().get(path.slice(0, dot))?.live[path.slice(dot + 1)]
}

/** The commands every game starts with. Games add their own with `ui.command(name, help, run)`. */
export function addDevCommands(ui: UiService, themes: Record<string, () => Promise<unknown>> = {}) {
  const { game } = ui
  const add = (name: string, help: string, run: (args: string[]) => unknown, offer?: () => readonly string[]) => {
    if (!ui.commands.has(name)) ui.command(name, help, run, offer)
  }
  add('help', 'List commands', () => [...ui.commands].map(([n, c]) => `${n.padEnd(10)} ${c.help}`).join('\n'))
  add(
    'get',
    'get <path>: read tunables whose path contains the text',
    ([q = '']) => {
      const found = tunablePaths().filter((p) => p.includes(q))
      return found.length
        ? found
            .slice(0, 40)
            .map((p) => `${p} = ${readTunable(p)}`)
            .join('\n')
        : `No tunable matches "${q}"`
    },
    tunablePaths,
  )
  add(
    'set',
    'set <path> <value>: change a tunable',
    ([path, value]) => {
      if (!path || value === undefined) throw new Error('Usage: set <path> <value>')
      setTunable(path, parseValue(value))
      return `${path} = ${readTunable(path)}`
    },
    tunablePaths,
  )
  add('changes', 'Print the tunables you changed, as a preset', () => JSON.stringify(changedTunables(), null, 2))
  add('reset', 'Put every tunable back', () => {
    resetTunables()
    return 'Everything is back to its default'
  })
  add('screens', 'List screens', () => ui.screens.ids.join('  '))
  add(
    'open',
    'open <screen> [json]: open a screen',
    ([id, props]) => {
      if (!id || !ui.screens.definition(id)) throw new Error(`No screen called "${id ?? ''}". Try: screens`)
      ui.screens.open(id, props ? JSON.parse(props) : {})
    },
    () => ui.screens.ids,
  )
  add('close', 'Close every screen', () => ui.screens.closeAll())
  add(
    'setting',
    'setting <id> [value]: read or change a setting',
    ([id = '', value]) => {
      if (value !== undefined) ui.settings.set(id, parseValue(value) as never)
      return `${id} = ${ui.settings.text(id)}`
    },
    () => [...ui.settings.defs.keys()],
  )
  add('speed', 'speed <n>: run the game slower or faster', ([n]) => {
    if (n !== undefined) game.time.baseScale = Number(n)
    return `Speed is ${game.time.baseScale}`
  })
  add('freeze', 'Stop or start time', () => {
    if (frozen.has(ui)) {
      frozen.delete(ui)
      game.time.resume('console')
      return 'Time runs'
    }
    frozen.add(ui)
    game.time.pause('console')
    return 'Time is stopped'
  })
  add('lang', 'lang <code>: change the language. "pseudo" finds text that was never translated', ([code]) => {
    if (code) ui.setLanguage(code)
    return `Language is ${ui.locale.language}`
  })
  add('entity', 'entity <id>: print an entity', ([id]) => print(game.world.inspect(Number(id) as never)))
  add('systems', 'The ten slowest systems', () =>
    game
      .profile()
      .slice(0, 10)
      .map((s) => `${s.ms.toFixed(2).padStart(6)} ms  ${s.phase}/${s.name}`)
      .join('\n'),
  )
  if (Object.keys(themes).length)
    add('theme', `theme <${Object.keys(themes).join('|')}>: change the look`, async ([id = '']) => {
      const load = themes[id]
      if (!load) throw new Error(`No theme called "${id}"`)
      ui.setTheme((await load()) as never)
      return `Theme is ${id}`
    })
}
const frozen = new WeakSet<UiService>()

/** Run one line. Always resolves with text to show. */
export async function runCommand(ui: UiService, line: string): Promise<{ text: string; ok: boolean }> {
  const [name, ...args] = words(line)
  if (!name) return { text: '', ok: true }
  const c = ui.commands.get(name)
  if (!c) return { text: `Unknown command "${name}". Try: help`, ok: false }
  try {
    const out = await c.run(args)
    return { text: out === undefined ? 'Done' : typeof out === 'string' ? out : print(out), ok: true }
  } catch (e) {
    return { text: e instanceof Error ? e.message : String(e), ok: false }
  }
}

/** What Tab offers for the last word on the line. */
export function complete(ui: UiService, line: string): string[] {
  const parts = line.split(/\s+/)
  const last = parts[parts.length - 1] ?? ''
  const pool = parts.length <= 1 ? [...ui.commands.keys()] : parts.length === 2 ? (ui.commands.get(parts[0])?.offer?.() ?? []) : []
  return pool
    .filter((p) => p.startsWith(last) || (last.length > 1 && p.includes(last)))
    .sort((a, b) => Number(b.startsWith(last)) - Number(a.startsWith(last)))
}

const short = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(5))))

/** Print a value in a few characters: vectors as numbers, big things as their size. */
export function brief(v: unknown, depth = 0): string {
  if (v === null || v === undefined) return String(v)
  if (typeof v === 'number') return short(v)
  if (typeof v === 'string') return depth ? `"${v}"` : v
  if (typeof v === 'function') return 'function'
  if (typeof v !== 'object') return String(v)
  const o = v as Record<string, unknown>
  // Vectors and quaternions, including classes that keep their numbers behind getters.
  const axes = ['x', 'y', 'z', 'w'].filter((k) => typeof o[k] === 'number')
  if (axes.length >= 2) return axes.map((k) => short(o[k] as number)).join(', ')
  if (Array.isArray(v)) return v.length > 6 || depth > 1 ? `${v.length} items` : `[${v.map((x) => brief(x, depth + 1)).join(', ')}]`
  if (v instanceof Map || v instanceof Set) return `${v.constructor.name} of ${v.size}`
  const name = v.constructor && v.constructor !== Object ? v.constructor.name : ''
  if (depth > 0) return name || `{${Object.keys(o).slice(0, 4).join(', ')}}`
  const inner = Object.entries(o)
    .slice(0, 6)
    .map(([k, x]) => `${k}: ${brief(x, depth + 1)}`)
    .join(', ')
  return `${name}{${inner}}`
}

const print = (v: unknown): string =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.entries(v)
        .map(([k, x]) => `${k}  ${brief(x)}`)
        .join('\n') || 'Nothing there'
    : brief(v)

/** A slider range that suits a number, from its default. */
export function rangeFor(fallback: number, now = fallback): { min: number; max: number; step: number } {
  const size = Math.abs(fallback)
  if (size === 0) return { min: Math.min(-1, now), max: Math.max(1, now), step: 0.01 }
  // Whole numbers above ten are usually counts, and fractions usually aren't.
  const top = size <= 1 ? Math.max(1, size * 2) : size * 2.5
  const step = Number.isInteger(fallback) && size >= 10 ? 1 : 10 ** (Math.floor(Math.log10(size)) - 2)
  return { min: Math.min(fallback < 0 ? -top : 0, now), max: Math.max(fallback < 0 ? 0 : top, now), step }
}
