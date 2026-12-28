/**
 * How creatures move, drawn in software: one row for each motion.
 *
 *   node packages/anim/tools/motions.ts out.png wolf
 *   node packages/anim/tools/motions.ts out.png wolf,boar walk,run,bite,death 8
 *
 * `idle`, `walk`, `trot`, `run`, and `fly` move the body along; every other
 * name is an act: one of `motions`, or a word that gameplay has for it.
 * `SIZE=140` sets the height of a frame and `VIEW=90` where the camera stands
 * (90 is the left side, 0 the front). For a game's own creatures and motions,
 * put `--import ./games/my-game/src/looks.ts` after `node`.
 */
import '../../../tools/lib/help.ts'
import { writeFileSync } from 'node:fs'
import * as THREE from 'three'
import { creatureAsset } from '../src/creature/asset.ts'
import { Beast } from '../src/play/beast.ts'
import { creature, noMotion } from './names.ts'
import { Raster } from './raster.ts'
import { floorTiles, meshes } from './skinned.ts'

const [out = 'motions.png', list = 'wolf', what = 'idle,walk,trot,run,bite,leap,hit,death', count = '8'] = process.argv.slice(2)
const acts = what.split(',')
const names = list.split(',')
const n = Number(count)
const size = Number(process.env.SIZE ?? 140)
const cw = Math.round(size * Number(process.env.WIDE ?? 1.35))
const view = (Number(process.env.VIEW ?? 90) * Math.PI) / 180
const r = new Raster(cw * n, size * acts.length * names.length)
let row = 0
for (const name of names) {
  const asset = creatureAsset(creature(name))
  if (asset.kind !== 'beast') throw new Error(`"${name}" moves like a person. Use tools/strip.ts or tools/film.ts for it.`)
  for (const act of acts) {
    const b = new Beast(asset, { seed: 3 })
    const m = b.state
    const pace = { idle: 0, walk: 0.42, trot: 1.15, run: 2.5, fly: 1.6 }[act]
    const L = asset.plan.legLength
    const speed = (pace ?? 0) * Math.sqrt(9.8 * L)
    m.mode = act === 'fly' || (asset.plan.wings.length > 0 && /dive|shriek|hover/.test(act)) ? 'fly' : 'ground'
    m.grounded = m.mode === 'ground'
    const high = m.grounded ? 0 : asset.plan.height * 1.6
    b.position.y = high
    b.teleported()
    m.velocity.set(0, 0, -speed)
    const dt = 1 / 60
    const step = () => {
      b.position.addScaledVector(m.velocity, dt)
      b.update(dt)
    }
    // Settle into the gait first.
    for (let i = 0; i < 100; i++) step()
    const p = pace === undefined && act !== 'hover' ? b.act(act) : null
    if (pace === undefined && act !== 'hover' && !p) throw noMotion(name, act)
    const long = p
      ? p.clip.loop
        ? p.clip.length
        : p.clip.length
      : pace
        ? 1 / (((1 + 1.9 * Math.sqrt(pace)) * Math.sqrt(9.8 / L)) / (Math.PI * 2))
        : 2.4
    let shot = 0
    const { size: S, height } = asset.plan
    const wide = Math.max(S * 1.35, height * 1.2)
    for (let i = 0; shot < n && i < 1200; i++) {
      if (i * dt >= (long * shot) / (n - (p && !p.clip.loop ? 1 : 0)) - 1e-6) {
        const mid = new THREE.Vector3(b.position.x, b.position.y + height * 0.42, b.position.z)
        const far = wide * 2.9
        const eye = new THREE.Vector3(mid.x - Math.sin(view) * far, mid.y + far * 0.12, mid.z - Math.cos(view) * far)
        const tiles = m.grounded ? floorTiles(b.position, Math.min(4, Math.ceil(S * 1.5))) : []
        r.draw([...meshes(b.object), ...tiles], { from: eye.toArray(), at: mid.toArray(), fov: 28 }, [shot * cw, row * size, cw, size])
        shot++
      }
      step()
    }
    b.dispose()
    row++
  }
}
writeFileSync(out, r.png())
