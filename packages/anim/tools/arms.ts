/**
 * How weapons sit on people, drawn in software. One row per weapon: put away
 * from the front, the side, and behind, then out and ready, and at a walk.
 *
 *   node packages/anim/tools/arms.ts out.png                              the swordsman with everything
 *   node packages/anim/tools/arms.ts out.png traveler longsword,spear     someone else, some weapons
 *   node packages/anim/tools/arms.ts out.png traveler longsword draw      nine moments of taking it out and putting it away
 *   node packages/anim/tools/arms.ts out.png elder sweep,dig,chop work    people at work with their tools, from both sides
 *
 * `SIZE=360` makes the cells larger. For people that a game has defined, put
 * `--import ./games/my-game/src/looks.ts` after `node`.
 */
import '../../../tools/lib/help.ts'
import { writeFileSync } from 'node:fs'
import { type Model, weapons } from '@gf/procgen'
import * as THREE from 'three'
import '../src/index.ts'
import { type Hold, holdOf } from '../src/clip/swing.ts'
import { fitSheath } from '../src/play/carry.ts'
import { tools } from '../src/play/tools.ts'
import { Armory } from '../src/stage/armory.ts'
import { perform } from '../src/stage/make.ts'
import { person } from './names.ts'
import { Raster, type RasterMesh } from './raster.ts'
import { floorTiles, meshes } from './skinned.ts'

const all = 'longsword,sword,dagger,dual-blades,greatsword,axe,hammer,spear,staff,bow,sword+shield'
const [out = 'arms.png', who = 'swordsman', list = all, mode = 'rest'] = process.argv.slice(2)
const work = process.argv.includes('work')
const names = work && list === 'work' ? [...tools.keys()] : list.split(',')
const size = Number(process.env.SIZE ?? 260)
const cw = Math.round(size * 0.72)

const tints: Record<string, [number, number, number]> = { steel: [0.75, 0.78, 0.82], iron: [0.4, 0.41, 0.44], gold: [0.85, 0.64, 0.25] }
/** The generator's model as a plain mesh, colored by what it is made of. */
function mesh(m: Model): THREE.Mesh {
  const g = m.geometry.clone()
  const layer = g.getAttribute('layer')
  const tint = g.getAttribute('tint')
  const color = new Float32Array(layer.count * 3)
  for (let i = 0; i < layer.count; i++) {
    const c = tints[m.surfaces[layer.getX(i)]] ?? [0.62, 0.5, 0.4]
    for (let k = 0; k < 3; k++) color[i * 3 + k] = c[k] * tint.getComponent(i, k)
  }
  g.deleteAttribute('tint')
  g.setAttribute('color', new THREE.BufferAttribute(color, 3))
  return new THREE.Mesh(g)
}
const TYPES: Record<string, string> = { 'dual-blades': 'dagger', dual: 'dagger' }
function arm(name: string, hold: Hold) {
  const [main, shield] = name.split('+')
  const o = { type: TYPES[main] ?? main, seed: 3, length: main.startsWith('dual') ? 0.75 : undefined }
  const one = () => {
    const sheath = weapons.sheath(o)
    return fitSheath(mesh(weapons.make(o)), sheath && mesh(sheath))
  }
  return [one(), ...(hold.grip === 'dual' ? [one()] : []), ...(shield ? [mesh(weapons.make({ type: 'shield', seed: 3 }))] : [])]
}

const armory = new Armory({ maybe: () => ({ mesh }) } as never)

const cells = mode === 'draw' ? 9 : work ? 6 : 5
const r = new Raster(cw * cells, size * names.length)
names.forEach((name, row) => {
  const [kind] = name.split('+')
  const p = perform(person(who), { look: who })
  const root = new THREE.Group()
  root.add(p.object)
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      p.position.addScaledVector(p.state.velocity, 1 / 60)
      p.update(1 / 60)
    }
  }
  const draw = (cell: number, view: number) => {
    const a = (view * Math.PI) / 180
    const at = p.position
    const shot = { from: [at.x - Math.sin(a) * 6, 1.5, at.z - Math.cos(a) * 6], at: [at.x, 0.92, at.z], fov: 22 } as Parameters<
      Raster['draw']
    >[1]
    const list: RasterMesh[] = [...meshes(root), ...floorTiles(at, 2)]
    r.draw(list, shot, [cell * cw, row * size, cw, size])
  }
  if (work) {
    const tool = tools.get(name)
    const thing = tool && armory.tool(tool, row)
    if (!tool || !thing) throw new Error(`No tool for "${name}". There are tools for: ${[...tools.keys()].join(', ')}`)
    p.attach(thing, tool.in ?? 'handR')
    const { clip } = p.act(name) ?? {}
    run(clip?.length ?? 1)
    for (let i = 0; i < cells; i++) {
      draw(i, i < 3 ? 40 : -60)
      run((clip?.length ?? 1) / 3)
    }
    return
  }
  p.wield(kind, ...arm(name, holdOf(name)))
  p.carry('rest', true)
  run(1)
  if (mode === 'draw') {
    p.alert = true
    p.carry('ready')
    for (let i = 0; i < 4; i++) {
      run(0.12)
      draw(i, 60)
    }
    run(1)
    p.alert = false
    p.carry('rest')
    for (let i = 4; i < cells; i++) {
      run(0.17)
      draw(i, 60)
    }
    return
  }
  draw(0, 25)
  draw(1, 90)
  draw(2, 200)
  p.alert = true
  p.carry('ready', true)
  run(0.8)
  draw(3, 60)
  p.alert = false
  p.carry('rest', true)
  p.state.velocity.set(0, 0, -1.6)
  run(1.2)
  draw(4, 70)
})
writeFileSync(out, r.png())
const shown = work ? 'At work' : mode === 'draw' ? 'Out, then away' : 'Put away from three sides, ready, walking'
console.log(`${out}: ${names.join(', ')} on ${who}. ${shown}`)
process.exit(0)
