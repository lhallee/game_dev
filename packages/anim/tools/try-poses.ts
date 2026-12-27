import { writeFileSync } from 'node:fs'
import { Quaternion, Vector3 } from 'three'
import { makePose, STAND, type PoseDef } from '../src/clip/posing.ts'
import { Raster } from './raster.ts'
import { posed, puppet } from './pose.ts'
const [who = 'swordsman', out = 'poses.png'] = process.argv.slice(2)
const poses: Record<string, PoseDef> = {
  stand: {},
  tpose: { arms: { upper: [1, 0, 0], fore: [1, 0, 0], wrist: [0, 0, 0], hand: 'flat' } },
  forward: { arms: { upper: [0.1, 0, 1], fore: [0, 0.1, 1], wrist: [0, 0, 0], hand: 'open' } },
  up: { arms: { upper: [0.3, 1, 0.1], fore: [0.1, 1, 0.1], wrist: [0, 0, 0], hand: 'cast' } },
  fists: { arms: { upper: [0.35, -0.8, 0.4], fore: [-0.35, 0.7, 0.7], wrist: [0, 0, 60], hand: 'fist' }, legR: { at: [0.1, 0, -0.25], foot: [12, 25, 0] }, legL: { at: [0.1, 0, 0.25] }, hips: [0, -0.1, 0], turn: [0, -25, 0], spine: [12, 0, 0] },
  lunge: { hips: [0, -0.28, 0.1], turn: [10, 20, 0], legL: { at: [0.1, 0, 0.5] }, legR: { at: [0.12, 0, -0.6], foot: [45, 20, 0] }, armR: { reach: [0.12, 1.25, 0.75], blade: [0, 0.1, 1], edge: [0, -1, 0], hand: 'grip' }, armL: { upper: [0.6, 0.1, -0.6], fore: [0.8, 0.5, -0.4], hand: 'open' }, spine: [6, 25, 0] },
  overhead: { armR: { reach: [0.05, 1.95, -0.1], blade: [0, 0.3, -1], edge: [0, 1, 0.3], hand: 'grip' }, armL: { reach: [-0.05, 1.85, -0.05], blade: [0, 0.3, -1], edge: [0, 1, 0.3], hand: 'grip' }, spine: [-14, 0, 0], legR: { at: [0.12, 0, -0.3], foot: [0, 30, 0] }, legL: { at: [0.1, 0, 0.2] } },
  sit: { hips: [0, -0.42, -0.1], legs: { at: [0.12, 0, 0.42] }, arms: { reach: [0.12, 0.72, 0.3], elbow: [0.8, -0.3, -0.5] }, spine: [8, 0, 0] },
  jump: { legR: { thigh: [0.1, -0.35, 1], shin: [0.05, -1, -0.3], foot: [25, 0, 0] }, legL: { thigh: [0.08, -1, -0.3], shin: [0.02, -0.6, -1], foot: [40, 0, 0] }, arms: { upper: [0.8, 0.3, 0.2], fore: [0.6, 0.8, 0.4], hand: 'open' }, turn: [8, 0, 0] },
}
const names = Object.keys(poses)
const p = puppet(who)
const cw = 260
const ch = 380
const r = new Raster(cw * names.length, ch * 2)
names.forEach((n, i) => {
  p.rig.setPose(makePose(poses[n]))
  p.rig.solve()
  p.cloth.reset()
  p.cloth.step(p.rig, new Vector3(), new Quaternion(), 1 / 60, undefined, 0)
  for (let k = 0; k < 40; k++) p.cloth.step(p.rig, new Vector3(), new Quaternion(), 1 / 60, undefined, 0)
  p.rig.write()
  p.cloth.step(p.rig, new Vector3(), new Quaternion(), 1 / 60, undefined, 0)
  const g = posed(p)
  r.draw(g, { from: [-2.2, 1.3, -4.6], at: [0, 0.95, 0], fov: 27 }, [i * cw, 0, cw, ch])
  r.draw(g, { from: [4.9, 1.2, -1.2], at: [0, 0.95, 0], fov: 27 }, [i * cw, ch, cw, ch])
})
writeFileSync(out, r.png())
void STAND
