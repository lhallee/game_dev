import { resolve } from 'node:path'
import { defineConfig, mergeConfig } from 'vite'
import { shared } from '../../vite.shared.ts'

const factory = resolve(import.meta.dirname, '../..')

export default defineConfig(
  mergeConfig(shared, {
    root: import.meta.dirname,
    define: { __FACTORY__: JSON.stringify(factory) },
    // Pages can show what a game has made. See `bring` in main.ts.
    server: { port: 5180, strictPort: true, fs: { allow: [factory] } },
  }),
)
