import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { techniques } from '../src/techniques.ts'

const dir = join(import.meta.dirname, '../src/demos')
const pages = readdirSync(dir)
  .filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))
  .map((file) => {
    const src = readFileSync(join(dir, file), 'utf8')
    const list = /techniques:\s*\[([^\]]*)\]/.exec(src)?.[1] ?? ''
    return { file, src, techniques: [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]) }
  })

describe('technique gallery', () => {
  it.each(Object.entries(techniques))('has a page for %s', (id) => {
    expect(pages.some((p) => p.techniques.includes(id))).toBe(true)
  })
  it('describes every page', () => {
    for (const p of pages) {
      expect(p.techniques.length, `${p.file} lists no techniques`).toBeGreaterThan(0)
      expect(p.src, `${p.file} has no description`).toMatch(/about:/)
    }
  })
})
