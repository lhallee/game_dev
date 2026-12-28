import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spellbook } from '../src/book/index.ts'
import { type SpellDef, spellsIn } from '../src/cast/spell.ts'

const root = resolve(import.meta.dirname, '../../..')

/** The spells that a game's files export, for tools called with `--with a.ts,b.ts`. Paths start at the root of the repo. */
export async function brought(files = ''): Promise<SpellDef[]> {
  const list = files.split(',').filter(Boolean)
  const found = new Map<string, SpellDef>()
  for (const file of list) {
    const path = resolve(root, file)
    if (!existsSync(path))
      throw new Error(`There is no ${path}. --with takes paths from the root of the repo, like games/my-game/src/spells.ts.`)
    for (const s of spellsIn(await import(pathToFileURL(path).href))) if (!spellbook.includes(s)) found.set(s.id, s)
  }
  if (list.length && found.size === 0) throw new Error(`${files} exports no spells. Export what defineSpell returns, alone or in a list.`)
  return [...found.values()]
}

/** The spells named, from a game's own and the default book. */
export function pick(ids: string[], mine: SpellDef[]): SpellDef[] {
  const all = [...mine, ...spellbook]
  return ids.map((id) => {
    const spell = all.find((s) => s.id === id)
    if (!spell)
      throw new Error(`No spell named "${id}". Pick from: ${all.map((s) => s.id).join(', ')}. Name the files of your own spells in --with.`)
    return spell
  })
}
