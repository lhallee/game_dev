/**
 * Contact sheet of characters, drawn in software. Fast enough to run after every change:
 *
 *   node packages/anim/tools/preview.ts out.png                everybody
 *   node packages/anim/tools/preview.ts out.png hunter,elder   some of them
 *   node packages/anim/tools/preview.ts out.png elder heads    close-ups of heads
 *   node packages/anim/tools/preview.ts out.png elder backs    surfaces seen from behind in magenta, which a GPU would not draw
 *
 * For people that a game has defined, load its file first:
 *
 *   node --import ./games/my-game/src/looks.ts packages/anim/tools/preview.ts out.png miller
 */
import '../../../tools/lib/help.ts'
import { writeFileSync } from 'node:fs'
import { buildCharacter, type CharacterModel } from '../src/model/character.ts'
import { facePainter } from './face.ts'
import { people, person } from './names.ts'
import { debug, Raster, type RasterMesh } from './raster.ts'

const [out = 'preview.png', list = '', mode = 'full', detail = '1'] = process.argv.slice(2)
const names = list ? list.split(',') : people()

const meshes = (m: CharacterModel): RasterMesh[] =>
  [m.head, m.rest].map((b) => ({
    position: b.position,
    normal: b.normal,
    color: b.tint,
    index: b.index,
    ao: b.extra.filter((_, i) => i % 2 === 1),
    paint: b === m.head ? { at: m.faceUv, draw: facePainter(m.face) } : undefined,
  }))

const heads = mode === 'heads' || mode === 'backs-heads'
debug.backs = mode.startsWith('backs')
const cw = heads ? 300 : 230
const ch = heads ? 300 : 420
const views = heads ? 4 : 2
const perRow = heads ? 1 : 5
const rows = Math.ceil(names.length / perRow)
const r = new Raster(cw * views * Math.min(perRow, names.length), ch * rows)
names.forEach((name, i) => {
  const def = person(name)
  const t0 = performance.now()
  const m = buildCharacter(def, Number(detail))
  const ms = performance.now() - t0
  console.log(
    `${name}: ${ms.toFixed(0)} ms, ${m.head.count + m.rest.count} vertices, ${m.head.triangles + m.rest.triangles} triangles, ${m.boneCount} bones, ${m.sheets.length} sheets`,
  )
  const g = meshes(m)
  const x = (i % perRow) * cw * views
  const y = Math.floor(i / perRow) * ch
  const H = m.body.height
  if (heads) {
    const c = H - m.body.headHeight * 0.52
    const d = m.body.headHeight
    const shots: [number, number, number][] = [
      [0, 0.1, -6],
      [-3.6, 0.6, -4.8],
      [-6, 0.4, 0],
      [3.2, 1.4, 5],
    ]
    for (const [k, s] of shots.entries())
      r.draw(g, { from: [s[0] * d, c + s[1] * d, s[2] * d], at: [0, c - 0.12 * d, 0.02], fov: 18 }, [x + k * cw, y, cw, ch])
  } else {
    const s = H / 1.7
    r.draw(g, { from: [-1.6 * s, 1.15 * s, -5 * s], at: [0, 0.87 * s, 0], fov: 23 }, [x, y, cw, ch])
    r.draw(g, { from: [2.6 * s, 1.5 * s, 4.5 * s], at: [0, 0.87 * s, 0], fov: 23 }, [x + cw, y, cw, ch])
  }
})
writeFileSync(out, r.png())
