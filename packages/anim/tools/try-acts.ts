import { readdirSync, readFileSync, statSync } from 'node:fs'
import '../src/clips/index.ts'
import { findAct } from '../src/play/acts.ts'
const files: string[] = []
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = `${d}/${f}`; if (statSync(p).isDirectory()) { if (f !== 'node_modules') walk(p) } else if (p.endsWith('.ts')) files.push(p) } }
walk('../ai/src')
const names = new Set<string>()
for (const f of files) {
  const s = readFileSync(f, 'utf8')
  for (const m of s.matchAll(/\.pose\('([a-z-]+)'/g)) names.add(m[1])
  for (const m of s.matchAll(/anim: '([a-z-]+)'/g)) names.add(m[1])
  for (const m of s.matchAll(/(?:acts|work|act): (?:\[([^\]]*)\]|'([a-z-]+)')/g)) for (const n of (m[1] ?? `'${m[2]}'`).matchAll(/'([a-z-]+)'/g)) names.add(n[1])
  for (const m of s.matchAll(/pick\(\[([^\]]*)\]/g)) for (const n of m[1].matchAll(/'([a-z-]+)'/g)) names.add(n[1])
  for (const m of s.matchAll(/act\((?:me|other), \[([^\]]*)\]/g)) for (const n of m[1].matchAll(/'([a-z-]+)'/g)) names.add(n[1])
}
const miss: string[] = []
for (const n of [...names].sort()) { const c = findAct(n, 'longsword'); if (!c) miss.push(n); else process.stdout.write(`${n}->${c.name}  `) }
console.log('\nmissing:', miss.join(' '))
