/**
 * Every attack of a moveset with the weapon drawn in, to check that the blade
 * passes through the volume that does the hitting.
 *
 *   node packages/anim/tools/swings.ts out.png longsword [moves] [cast] [view]
 *
 * Columns run from the windup to the recovery. The red line is where the hit
 * test puts the weapon at that moment. For a game's own movesets and people,
 * put `--import ./games/my-game/src/looks.ts` after `node`.
 */
import '../../../tools/lib/help.ts'
import { writeFileSync } from 'node:fs'
import { Quaternion, Vector3 } from 'three'
import { bladeAt, movesets } from '../../combat/src/index.ts'
import { holdOf, type SwingShape, swingClip } from '../src/clip/swing.ts'
import { restPose } from '../src/rig/pose.ts'
import { posed, puppet } from './pose.ts'
import { box, Raster } from './raster.ts'

const [out = 'swings.png', weapon = 'longsword', names = '', who = 'swordsman', view = '30'] = process.argv.slice(2)
const set = movesets.get(weapon)
if (!set) throw new Error(`No moveset "${weapon}". Try: ${[...movesets.keys()].join(', ')}`)
const list = names ? names.split(',') : Object.keys(set.moves)
const p = puppet(who, Number(process.env.DETAIL ?? 0.5))
const S = Number(process.env.SIZE ?? 200)
const cw = Math.round(S * 0.86)
const ZOOM = Number(process.env.ZOOM ?? 1.2)

const hold = holdOf(weapon)
function prop(): RasterMesh[] {
  const at = new Vector3()
  const q = new Quaternion()
  const g: RasterMesh[] = []
  const one = (socket: string, len: number) => {
    p.rig.socketAt(socket, at, q)
    const pole = hold.grip === 'pole'
    g.push(
      box(
        at.clone(),
        q.clone(),
        [-0.014, pole ? -0.75 : hold.grip === 'two' ? -0.3 : -0.1, -0.014],
        [0.014, pole ? len - 0.2 : 0.1, 0.014],
        [0.2, 0.09, 0.04],
      ),
    )
    g.push(box(at.clone(), q.clone(), [-0.008, pole ? len - 0.2 : 0.1, -0.03], [0.008, len, 0.022], [0.75, 0.8, 0.9]))
  }
  if (hold.grip === 'bow') one('handL', 0.6)
  else if (hold.grip !== 'fists') one('handR', hold.length)
  if (hold.grip === 'dual') one('handL', hold.length)
  return g
}
const line = (a: Vector3, b: Vector3): RasterMesh => {
  const d = b.clone().sub(a)
  const l = d.length()
  return box(
    a,
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.divideScalar(l)),
    [-0.008, 0, -0.008],
    [0.008, l, 0.008],
    [1, 0.05, 0.02],
  )
}

const COLS = 11
const r = new Raster(cw * COLS, S * list.length)
const pose = restPose()
list.forEach((name, row) => {
  const m = set.moves[name]
  if (!m) throw new Error(`No move "${name}" in ${weapon}. It has: ${Object.keys(set.moves).join(', ')}`)
  const [W, A, R] = [m.windup / 60, m.active / 60, m.recovery / 60]
  const c = swingClip({ name, volumes: m.volumes as unknown as SwingShape[], timing: { windup: W, active: A, recovery: R }, weapon })
  const times = [
    W * 0.25,
    W * 0.6,
    W * 0.85,
    W,
    W + A * 0.25,
    W + A * 0.5,
    W + A * 0.75,
    W + A,
    W + A + R * 0.15,
    W + A + R * 0.35,
    W + A + R * 0.7,
  ]
  p.cloth.reset()
  let t = 0
  let worst = 0
  const step = () => {
    p.rig.setPose(c.sample(t, pose))
    p.rig.solve()
    p.rig.write()
    p.cloth.step(p.rig, new Vector3(), new Quaternion(), 1 / 60, undefined, 0)
  }
  const tipAt = new Vector3()
  const tq = new Quaternion()
  times.forEach((want, i) => {
    step()
    while (t < want - 1e-5) {
      t = Math.min(want, t + 1 / 60)
      step()
    }
    const g = [...posed(p), ...prop()]
    for (const v of m.volumes) {
      if (v.kind !== 'arc' && v.kind !== 'thrust') continue
      const [f0, f1] = v.frames ?? [0, m.active]
      const u = ((t - W) * 60 - f0) / (f1 - f0)
      if (u < -0.02 || u > 1.02) continue
      const b = bladeAt(v, Math.max(0, Math.min(1, u)), new Vector3(), 0, { base: new Vector3(), tip: new Vector3() })
      g.push(line(b.base, b.tip))
      // How far the blade's tip is from the plane and angle the hit uses.
      if (hold.grip !== 'fists' && !String(v.hand).includes('foot')) {
        p.rig.socketAt(v.hand === 'left' ? 'handL' : 'handR', tipAt, tq)
        tipAt.add(new Vector3(0, hold.length, 0).applyQuaternion(tq))
        const pivot = new Vector3(0, v.height, -v.forward)
        const a = tipAt.sub(pivot)
        const err = (a.angleTo(b.tip.clone().sub(pivot)) * 180) / Math.PI
        worst = Math.max(worst, err)
      }
    }
    const th = (Number(view) * Math.PI) / 180
    const d = 5.6 * ZOOM
    r.draw(g, { from: [-Math.sin(th) * d, 1.6, -Math.cos(th) * d], at: [0, 0.98, 0], fov: 25 }, [i * cw, row * S, cw, S])
  })
  console.log(name.padEnd(14), `${m.windup}/${m.active}/${m.recovery}`, 'tip off by', worst.toFixed(0), 'deg')
})
writeFileSync(out, r.png())
