import { writeFileSync } from 'node:fs'
import { CAST } from '../src/cast.ts'
import { buildCharacter } from '../src/model/character.ts'
import { Raster } from './raster.ts'
const [out, name, y0, dist, fov = '12'] = process.argv.slice(2)
const m = buildCharacter((CAST as any)[name])
const g = [m.head, m.rest].map((b) => ({ position: b.position, normal: b.normal, color: b.tint, index: b.index, ao: b.extra.filter((_, i) => i % 2 === 1) }))
const r = new Raster(1500, 500)
const y = Number(y0) * m.body.height
const d = Number(dist)
;[[0, 0.1, -1], [-0.8, 0.2, -0.7], [-1, 0.1, 0]].forEach((v, i) => r.draw(g, { from: [v[0] * d, y + v[1] * d, v[2] * d], at: [0, y, 0], fov: Number(fov) }, [i * 500, 0, 500, 500]))
writeFileSync(out, r.png())
