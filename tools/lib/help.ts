import { readFileSync } from 'node:fs'
import { type ParseArgsConfig, parseArgs } from 'node:util'

/** What a command says about itself: the comment at the top of its file. */
export function about(file: string): string {
  const comment = /\/\*\*([\s\S]*?)\*\//.exec(readFileSync(file, 'utf8'))?.[1] ?? ''
  return comment.replace(/^[ \t]*\* ?/gm, '').trim()
}

/** For an option that doesn't exist or lacks its value: Node's own words, without the stack trace. Null for any other error. */
export function misuse(err: unknown): string | null {
  const { code, message } = err as { code?: string; message?: string }
  if (!code?.startsWith('ERR_PARSE_ARGS')) return null
  return `${message?.split('. ')[0].split('\n')[0]}. Add --help to see what there is.`
}

/** `parseArgs` for commands without a `main`: a mistake gets a sentence, not a stack trace. */
export function readArgs<const T extends ParseArgsConfig>(config: T): ReturnType<typeof parseArgs<T>> {
  try {
    return parseArgs(config)
  } catch (err) {
    console.error(misuse(err) ?? err)
    process.exit(1)
  }
}

// Importing this file is enough for a command to answer `--help`.
const [, file, ...args] = process.argv
if (file && /[\\/](tools|test)[\\/][^\\/]+\.ts$/.test(file) && args.some((a) => a === '--help' || a === '-h')) {
  console.log(about(file))
  process.exit(0)
}
