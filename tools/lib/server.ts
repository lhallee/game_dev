import { existsSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { createServer, preview } from 'vite'

export interface DevServer {
  url: string
  stop(): Promise<void>
}

/** Serve an app for automation. Each run gets its own port, so runs never collide. With `built`, serve what `pnpm build` made. */
export async function ensureServer(root: string, o: { built?: boolean } = {}): Promise<DevServer> {
  if (o.built) {
    if (!existsSync(join(root, 'dist/index.html'))) throw new Error(`Nothing is built yet. Run: pnpm build ${basename(root)}`)
    const server = await preview({ root, configFile: `${root}/vite.config.ts`, preview: { port: 0, strictPort: false }, logLevel: 'error' })
    const address = server.httpServer.address()
    const port = typeof address === 'object' && address ? address.port : 4173
    return { url: `http://localhost:${port}`, stop: () => server.close() }
  }
  // Automation runs side by side, so each keeps its own dependency cache and removes it afterward.
  const cacheDir = join(root, 'node_modules/.vite-auto', String(process.pid))
  process.on('exit', () => rmSync(cacheDir, { recursive: true, force: true }))
  const server = await createServer({
    root,
    configFile: `${root}/vite.config.ts`,
    server: { port: 0, strictPort: false, hmr: false, watch: null, forwardConsole: false },
    logLevel: 'error',
    clearScreen: false,
    cacheDir,
  })
  await server.listen()
  const address = server.httpServer?.address()
  const port = typeof address === 'object' && address ? address.port : 5173
  return { url: `http://localhost:${port}`, stop: () => server.close() }
}
