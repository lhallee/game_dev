import { movesets } from '../../combat/src/index.ts'
import { swingClip } from '../src/clip/swing.ts'
import { pops } from './pops.ts'
const all: [number, string][] = []
let n = 0
for (const [w, set] of movesets) for (const [name, m] of Object.entries(set.moves)) {
  n++
  const c = swingClip({ name, volumes: m.volumes as never, timing: { windup: m.windup / 60, active: m.active / 60, recovery: m.recovery / 60 }, weapon: w })
  for (const p of pops(c, 60)) all.push([Number(/turns (\d+)/.exec(p)?.[1]) - Number(/neighbors (\d+)/.exec(p)?.[1]), `${w} ${name} W${m.windup} A${m.active}: ${p}`])
}
all.sort((a, b) => b[0] - a[0])
console.log(all.slice(0, Number(process.argv[2] ?? 30)).map((x) => x[1]).join('\n'))
console.log(n, 'moves', all.length, 'pops over 60')
