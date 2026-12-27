/**
 * Play a game with live reload.
 *
 *   pnpm dev              the only game, or a list to choose from
 *   pnpm dev starter      a particular one
 *   pnpm dev starter --port 3000 --host
 */
import { parseArgs } from 'node:util'
import { createServer } from 'vite'
import { main, pickGame } from './lib/games.ts'

main(async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { port: { type: 'string', default: '5173' }, host: { type: 'boolean' }, open: { type: 'boolean' } },
  })
  const game = pickGame(positionals[0])
  const server = await createServer({
    root: game.dir,
    configFile: `${game.dir}/vite.config.ts`,
    server: { port: Number(values.port), host: values.host, open: values.open },
  })
  await server.listen()
  console.log(`\n  ${game.title}\n`)
  server.printUrls()
  server.bindCLIShortcuts({ print: true })
})
