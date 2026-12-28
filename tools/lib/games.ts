import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { misuse } from './help.ts'

export const root = resolve(import.meta.dirname, '../..')

export interface GameInfo {
  slug: string
  dir: string
  title: string
}

/** Every game in `games/`, by folder name. */
export function listGames(): GameInfo[] {
  const dir = join(root, 'games')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'package.json')))
    .map((d) => {
      const pkg = JSON.parse(readFileSync(join(dir, d.name, 'package.json'), 'utf8'))
      return { slug: d.name, dir: join(dir, d.name), title: pkg.title ?? d.name }
    })
}

/** The game a command is about. With no name, picks the only game that isn't the template. */
export function pickGame(slug: string | undefined): GameInfo {
  const games = listGames()
  if (slug) {
    const g = games.find((x) => x.slug === slug)
    if (g) return g
    throw new UserError(`No game named "${slug}". Found: ${games.map((x) => x.slug).join(', ') || 'none'}`)
  }
  const own = games.filter((x) => x.slug !== 'starter')
  if (own.length === 1) return own[0]
  if (own.length === 0 && games.length === 1) return games[0]
  throw new UserError(`Which game? Try: ${games.map((x) => x.slug).join(', ') || 'pnpm new-game <slug>'}`)
}

/** A problem the person running the command can fix. Printed without a stack trace. */
export class UserError extends Error {}

/** Run a command's main function and turn failures into a clear message and exit code. `--help` prints the comment at the top of its file. */
export async function main(run: () => Promise<number | void> | number | void) {
  try {
    process.exitCode = (await run()) ?? process.exitCode ?? 0
  } catch (err) {
    console.error(err instanceof UserError ? err.message : (misuse(err) ?? err))
    process.exitCode = 1
  }
}
