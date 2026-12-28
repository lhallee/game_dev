import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'games/*/test/**/*.test.ts', 'tools/test/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tools/lib/vitest-land.ts'],
    testTimeout: 60_000,
  },
})
