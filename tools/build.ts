/**
 * Build a game into static files that any web host can serve.
 *
 *   pnpm build starter               games/starter/dist
 *   pnpm build gallery               apps/gallery/dist
 *   pnpm build starter --base /play  when it won't live at the root of its domain
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'
import { main, pickGame, root } from './lib/games.ts'

main(async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { base: { type: 'string', default: './' }, sourcemap: { type: 'boolean' } },
  })
  const dir = positionals[0] === 'gallery' ? join(root, 'apps/gallery') : pickGame(positionals[0]).dir
  const outDir = join(dir, 'dist')
  await build({
    root: dir,
    configFile: join(dir, 'vite.config.ts'),
    base: values.base,
    logLevel: 'warn',
    build: { outDir, emptyOutDir: true, sourcemap: values.sourcemap },
  })

  let total = 0
  let code = 0
  const walk = (d: string) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name)
      if (f.isDirectory()) walk(p)
      else {
        total += statSync(p).size
        if (/\.(js|css|html|wasm)$/.test(f.name)) code += gzipSync(readFileSync(p)).length
      }
    }
  }
  if (existsSync(outDir)) walk(outDir)
  const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`
  console.log(`Built ${outDir}`)
  console.log(`${mb(total)} on disk, ${mb(code)} of code after compression`)
  console.log('Serve it over HTTPS; browsers only allow WebGPU on secure pages and localhost.')
})
