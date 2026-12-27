import type { UserConfig } from 'vite'

/** Settings every app and game in the factory shares. */
export const shared: UserConfig = {
  esbuild: false,
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: { target: 'esnext', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0 },
  // Workspace packages are source code, so they're transformed like the app itself.
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'], include: ['three', 'three/webgpu', 'three/tsl'] },
  server: { fs: { allow: ['../..'] } },
  worker: { format: 'es' },
} as UserConfig
