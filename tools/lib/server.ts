import { createServer } from 'vite'

export interface DevServer {
  url: string
  stop(): Promise<void>
}

/** Serve an app for automation. Each run gets its own port, so runs never collide. */
export async function ensureServer(root: string): Promise<DevServer> {
  const server = await createServer({
    root,
    configFile: `${root}/vite.config.ts`,
    server: { port: 0, strictPort: false, hmr: false, watch: null, forwardConsole: false },
    logLevel: 'error',
    clearScreen: false,
    // Automation runs side by side; each keeps its own dependency cache.
    cacheDir: `node_modules/.vite-auto/${process.pid}`,
  })
  await server.listen()
  const address = server.httpServer?.address()
  const port = typeof address === 'object' && address ? address.port : 5173
  return { url: `http://localhost:${port}`, stop: () => server.close() }
}
