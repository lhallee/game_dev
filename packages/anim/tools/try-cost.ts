import { gaitPose } from '../src/clip/gait.ts'
import { makePose } from '../src/clip/posing.ts'
import { restPose, blendPose } from '../src/rig/pose.ts'
import { clip } from '../src/clip/clip.ts'
import '../src/clips/index.ts'
import { characterAsset } from '../src/look/person.ts'
import { CAST } from '../src/cast.ts'
import { Rig } from '../src/rig/skeleton.ts'
import { Cloth } from '../src/rig/cloth.ts'
import { Quaternion, Vector3 } from 'three'
const p = restPose()
const time = (name: string, n: number, f: (i: number) => void) => { for (let i = 0; i < n / 4; i++) f(i); const t = performance.now(); for (let i = 0; i < n; i++) f(i); console.log(name, (((performance.now() - t) / n) * 1000).toFixed(1), 'us') }
time('gait', 4000, (i) => makePose(gaitPose(2 + (i % 7), (i * 0.013) % 1, 0.3), p))
const c = clip('walk')
time('sample', 20000, (i) => c.sample(i * 0.016, p))
const q = restPose()
time('blend', 20000, () => blendPose(p, p, q, 0.5))
const a = characterAsset(CAST.traveler)
const rig = new Rig(a.shape, a.model.sheets, a.model.boneCount)
time('solve+write', 10000, () => { rig.setPose(p); rig.solve(); rig.write() })
const cloth = new Cloth(a.model.sheets, a.colliders)
const at = new Vector3(), turn = new Quaternion()
time('cloth', 600, () => cloth.step(rig, at, turn, 1 / 60))
console.log(cloth.count, a.model.boneCount)
