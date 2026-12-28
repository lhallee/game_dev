/**
 * Contact sheet of creatures at rest, drawn in software:
 *
 *   node packages/anim/tools/creatures.ts out.png               all of them
 *   node packages/anim/tools/creatures.ts out.png wolf,stag     some of them
 *   node packages/anim/tools/creatures.ts out.png wolf heads    close-ups of heads
 *
 * For creatures that a game has defined, put `--import ./games/my-game/src/looks.ts` after `node`.
 */
import '../../../tools/lib/help.ts'
import { writeFileSync } from 'node:fs'
import { B } from '../src/bones.ts'
import { buildPlan } from '../src/creature/asset.ts'
import { buildFiend } from '../src/creature/fiend.ts'
import { resolve } from '../src/creature/resolve.ts'
import { creature, creatures } from './names.ts'
import { debug, Raster, type RasterMesh } from './raster.ts'

const [out = 'creatures.png', list = '', mode = 'full', detail = '1'] = process.argv.slice(2)
const names = list ? list.split(',') : creatures()
const heads = mode === 'heads'
debug.backs = mode === 'backs'
const size = Number(process.env.SIZE ?? 300)
const perRow = heads ? 2 : 3
const rows = Math.ceil(names.length / perRow)
const r = new Raster(size * 2 * Math.min(perRow, names.length), size * rows)
names.forEach((name, i) => {
  const t0 = performance.now()
  const def = resolve(creature(name))
  const made = def.plan === 'fiend' ? buildFiend(def).model : buildPlan(def, Number(detail))
  const [m, neck] = 'rest' in made ? [made.rest, made.body.joints[B.head]] : [made.mesh, made.frame.at[made.head]]
  console.log(`${name}: ${(performance.now() - t0).toFixed(0)} ms, ${m.count} vertices, ${m.triangles} triangles, ${made.boneCount} bones`)
  const mesh: RasterMesh = {
    position: m.position,
    normal: m.normal,
    color: m.tint,
    index: m.index,
    ao: m.extra.filter((_, k) => k % 2 === 1),
  }
  const x = (i % perRow) * size * 2
  const y = Math.floor(i / perRow) * size
  const { lo, hi } = bounds(m.position)
  const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]
  if (heads) {
    const h = neck
    const d = def.head.size * def.size * 3
    const at: [number, number, number] = [0, h.y, h.z - d * 0.4]
    r.draw([mesh], { from: [-d * 3.4, h.y + d * 0.6, h.z - d * 5], at, fov: 26 }, [x, y, size, size])
    r.draw([mesh], { from: [-d * 6, h.y + d * 0.3, h.z - d * 0.4], at, fov: 26 }, [x + size, y, size, size])
    return
  }
  const far = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 2.1
  const at = mid as [number, number, number]
  r.draw([mesh], { from: [mid[0] - far * 0.99, mid[1] + far * 0.12, mid[2]], at, fov: 30 }, [x, y, size, size])
  r.draw([mesh], { from: [mid[0] - far * 0.55, mid[1] + far * 0.25, mid[2] - far * 0.8], at, fov: 30 }, [x + size, y, size, size])
})
writeFileSync(out, r.png())

function bounds(p: number[]) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], p[i])
    hi[i % 3] = Math.max(hi[i % 3], p[i])
  }
  return { lo, hi }
}
