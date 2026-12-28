import { defineSound, type SoundDef } from '../synth/types.ts'

const byName = new Map<string, SoundDef>()
const aliases = new Map<string, string>()
/** What each name turned out to mean. Games ask for the same few hundred again and again. */
const known = new Map<string, SoundDef | undefined>()

/** Add sounds, or replace ones with the same name. Games call this with their own definitions. */
export function registerSounds(...defs: SoundDef[]) {
  for (const d of defs) byName.set(d.name, defineSound(d))
  known.clear()
}

/** Let another name mean the same sound. `*` matches the rest: `aliasSound('step/meadow-*', 'step/grass-*')`. */
export function aliasSound(from: string, to: string) {
  aliases.set(from, to)
  known.clear()
}

export const allSounds = (): SoundDef[] => [...byName.values()]

/** Names that match a pattern such as `fire/*` or `*-heavy`. */
export function matchSounds(pattern: string): string[] {
  if (byName.has(pattern)) return [pattern]
  const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`)
  return [...byName.keys()].filter((n) => re.test(n))
}

/**
 * Find a sound by name. Falls back by dropping detail from the end, so
 * `hit/stone-heavy` plays `hit/stone` when there is no heavy version.
 * `swing-heavy` also works for `swing/heavy`.
 */
export function findSound(name: string): SoundDef | undefined {
  if (!known.has(name)) known.set(name, lookUp(name))
  return known.get(name)
}

function lookUp(name: string): SoundDef | undefined {
  let n = name.includes('/') ? name : name.replace('-', '/')
  for (let hops = 0; hops < 12; hops++) {
    const d = byName.get(n)
    if (d) return d
    const direct = aliases.get(n)
    if (direct) {
      n = direct
      continue
    }
    let moved = false
    for (const [from, to] of aliases) {
      if (!from.endsWith('*') || !n.startsWith(from.slice(0, -1))) continue
      const next = to.endsWith('*') ? to.slice(0, -1) + n.slice(from.length - 1) : to
      if (next === n) continue
      n = next
      moved = true
      break
    }
    if (moved) continue
    const cut = n.lastIndexOf('-')
    if (cut < 0 || cut < n.lastIndexOf('/')) return undefined
    n = n.slice(0, cut)
  }
  return undefined
}

/** The closest existing names, for error messages. */
export function similarSounds(name: string, count = 3): string[] {
  const parts = new Set(name.split(/[/-]/))
  return [...byName.keys()]
    .map((n) => ({ n, score: n.split(/[/-]/).filter((p) => parts.has(p)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.n.localeCompare(b.n))
    .slice(0, count)
    .map((x) => x.n)
}
