import { defineConfig, mergeConfig } from 'vite'
import { shared } from '../../vite.shared.ts'

export default defineConfig(mergeConfig(shared, { root: import.meta.dirname, server: { port: 5180, strictPort: true } }))
