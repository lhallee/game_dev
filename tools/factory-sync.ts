/**
 * Bring engine improvements from the factory into a game repository, or see
 * which engine files this repository has changed.
 *
 *   pnpm factory:sync <url>     first time: remember where the factory lives
 *   pnpm factory:sync           merge the factory's latest work. --branch picks another branch than its default
 *   pnpm factory:sync --status  compare without changing anything
 *
 * Games live in games/<slug>, which the factory never touches, so merges stay
 * clean as long as engine changes go to the factory first. Two files that both
 * sides change all the time take care of themselves: the README stays the
 * game's, and pnpm merges its lockfile.
 */
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { main, root, UserError } from './lib/games.ts'

const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
const tryGit = (...args: string[]) => {
  try {
    return git(...args)
  } catch {
    return null
  }
}

/** Settle the conflicts that have an obvious answer, and return the files that need a person. */
function settle(): string[] {
  const conflicts = () => git('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean)
  const files = conflicts()
  if (files.includes('README.md')) {
    git('checkout', '--ours', 'README.md')
    git('add', 'README.md')
    console.log("\nKept this repository's README.md.")
  }
  // pnpm knows how, but only when it can read every package.json.
  if (files.includes('pnpm-lock.yaml') && !files.some((f) => f.endsWith('package.json') || f === 'pnpm-workspace.yaml')) {
    try {
      execFileSync('pnpm', ['install', '--lockfile-only'], { cwd: root, stdio: 'ignore', shell: process.platform === 'win32' })
      git('add', 'pnpm-lock.yaml')
      console.log('\nMerged pnpm-lock.yaml.')
    } catch {
      // Left for the person, who will see pnpm's reason when they run it.
    }
  }
  return conflicts()
}

main(() => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { status: { type: 'boolean' }, branch: { type: 'string' } },
  })
  if (positionals[0]) {
    if (tryGit('remote', 'get-url', 'upstream')) git('remote', 'set-url', 'upstream', positionals[0])
    else git('remote', 'add', 'upstream', positionals[0])
    // Pushing engine work happens from the factory's own repository.
    git('remote', 'set-url', '--push', 'upstream', 'no-push')
  }
  const url = tryGit('remote', 'get-url', 'upstream')
  if (!url) throw new UserError("This repository doesn't know where the factory is. Run: pnpm factory:sync <factory repository URL>")

  console.log(`Fetching ${url}`)
  if (tryGit('fetch', '--quiet', 'upstream') === null)
    throw new UserError(`Can't reach the factory. Check the address, and that you may read it. To change it: pnpm factory:sync <url>`)
  // "ref: refs/heads/main	HEAD"
  const branch = values.branch ?? /refs\/heads\/(\S+)/.exec(tryGit('ls-remote', '--symref', 'upstream', 'HEAD') ?? '')?.[1] ?? 'main'
  const theirs = `upstream/${branch}`
  if (!tryGit('rev-parse', '--verify', theirs)) throw new UserError(`The factory has no branch "${branch}". Name one with --branch.`)
  const base = tryGit('merge-base', 'HEAD', theirs)
  const behind = Number(git('rev-list', '--count', `HEAD..${theirs}`))

  // Engine files changed here since the last sync are candidates to send back.
  const changed = base ? git('diff', '--name-only', base, 'HEAD', '--', '.', ':!games', ':!pnpm-lock.yaml').split('\n').filter(Boolean) : []
  if (changed.length) {
    console.log(`\nEngine files changed in this repository (${changed.length}):`)
    for (const f of changed.slice(0, 40)) console.log(`  ${f}`)
    console.log('Move these to the factory when they would help other games.')
  }
  if (values.status) {
    console.log(`\n${count(behind, 'factory commit')} to bring in.`)
    return
  }
  if (behind === 0) {
    console.log('\nAlready up to date.')
    return
  }
  if (git('status', '--porcelain')) throw new UserError('Commit or stash your changes first; merging needs a clean working tree.')
  const args = ['merge', '--no-edit', theirs]
  // Repositories created from a copy rather than a fork share no history the first time.
  if (!base) args.push('--allow-unrelated-histories')
  try {
    git(...args)
  } catch (err) {
    if (!tryGit('rev-parse', '--verify', 'MERGE_HEAD'))
      throw new UserError(`Git couldn't merge. ${(err as { stderr: string }).stderr.trim()}`)
    const left = settle()
    if (left.length) {
      console.log(`\nMerge needs help with ${count(left.length, 'file')}:`)
      for (const f of left) console.log(`  ${f}`)
      console.log('\nResolve them, then run: git commit. To back out: git merge --abort')
      return 1
    }
    git('commit', '--no-edit')
  }
  console.log(`\nMerged ${count(behind, 'factory commit')}. Now run: pnpm install && pnpm check`)
})
