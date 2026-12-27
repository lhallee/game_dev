import { writeFileSync } from 'node:fs'
import { Body } from '../src/model/body.ts'
import { buildHead, buildNeck } from '../src/model/head.ts'
import { SIDES } from '../src/bones.ts'
import { armTube, buildFoot, buildHand, legTube, torsoTube } from '../src/model/limbs.ts'
import { MeshBuilder, paint } from '../src/model/mesh.ts'
import { Raster } from './raster.ts'

const out = process.argv[2]
const skin = paint('#f2c9ac', { pattern: 'skin' })
const kinds = [
  { figure: 1, age: 22 },
  { figure: 0, age: 28, muscle: 0.6 },
  { figure: 0.5, age: 8 },
  { figure: 0.1, age: 45, weight: 0.9 },
]
const r = new Raster(1200, 900)
const t0 = performance.now()
kinds.forEach((k, i) => {
  const body = new Body(k)
  const m = new MeshBuilder()
  buildHead(m, body, {}, skin)
  const marks = [m.count]
  buildNeck(m, body, skin)
  marks.push(m.count)
  torsoTube(m, body, body.torsoBottom, body.torsoTop, { paint: skin, cols: 32, rows: 26 })
  marks.push(m.count)
  for (const side of SIDES) {
    armTube(m, body, side, { from: -0.3, to: 1.98, paint: skin, rows: 18 })
    marks.push(m.count)
    legTube(m, body, side, { from: -0.12, to: 1.96, paint: skin, cols: 18, rows: 22 })
    marks.push(m.count)
  }
  m.weld(marks.slice(1).map((e, i) => [marks[i], e]), 0.035)
  for (const side of SIDES) {
    buildHand(m, body, side, skin)
    buildFoot(m, body, side, skin)
  }
  const mesh = { position: m.position, normal: m.normal, color: m.tint, index: m.index }
  console.log(i, 'H', body.height.toFixed(2), 'hh', body.headHeight.toFixed(3), 'verts', m.count, 'tris', m.triangles)
  r.draw([mesh], { from: [0, 1.0, -5], at: [0, 0.86, 0], fov: 23 }, [i * 300, 0, 150, 450])
  r.draw([mesh], { from: [-3.4, 1.1, -3.6], at: [0, 0.86, 0], fov: 23 }, [i * 300 + 150, 0, 150, 450])
  const y = body.height - body.headHeight * 0.55
  r.draw([mesh], { from: [0, y + 0.02, -1.6], at: [0, y - 0.03, 0], fov: 16 }, [i * 300, 450, 150, 225])
  r.draw([mesh], { from: [-1.6, y + 0.02, 0], at: [0, y - 0.03, 0], fov: 16 }, [i * 300 + 150, 450, 150, 225])
  r.draw([mesh], { from: [-1.1, y + 0.05, -1.15], at: [0, y - 0.03, 0], fov: 16 }, [i * 300, 675, 150, 225])
  const h = body.joints[16]
  r.draw([mesh], { from: [h.x + 0.35, h.y + 0.4, h.z - 0.5], at: [h.x + 0.05, h.y - 0.06, h.z - 0.01], fov: 18 }, [i * 300 + 150, 675, 150, 225])
})
writeFileSync(out, r.png())
console.log((performance.now() - t0).toFixed(0), 'ms')
