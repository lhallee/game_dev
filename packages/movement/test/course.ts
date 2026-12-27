import { at, Rng, Transform } from '@gf/core'
import { Body, Layer } from '@gf/physics'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { GrapplePoint, type MovementLab, requestMove, Updraft, WaterVolume } from '../src/index.ts'

/** Rolling ground with a sharp ridge or two, so slopes of every kind appear. */
export const hills = (x: number, z: number) =>
  Math.sin(x * 0.17) * 2.1 +
  Math.cos(z * 0.13 + 1) * 2.4 +
  Math.max(0, Math.sin(x * 0.07 + z * 0.05) - 0.75) * 26 +
  Math.sin(x * 1.3 + z * 0.9) * 0.18

/** Everything that trips up a character controller, thrown together: bumpy terrain, a mesh of loose slabs, posts, crates, water, wind, and a lift. */
export function messyCourse(lab: MovementLab, seed = 'mess', size = 120) {
  const rng = new Rng(seed)
  const cells = 80
  const heights = new Float32Array((cells + 1) ** 2)
  for (let j = 0; j <= cells; j++) {
    for (let i = 0; i <= cells; i++) heights[j * (cells + 1) + i] = hills(-size / 2 + (i * size) / cells, -size / 2 + (j * size) / cells)
  }
  lab.solid({ kind: 'heightfield', cells, size, heights }, 0, 0, 0, Layer.terrain)

  // Slabs and wedges at odd angles, welded into one triangle mesh.
  const vertices: number[] = []
  const indices: number[] = []
  const m = new Matrix4()
  const q = new Quaternion()
  const corner = new Vector3()
  for (let n = 0; n < 70; n++) {
    const x = rng.range(-50, 50)
    const z = rng.range(-50, 50)
    const half = [rng.range(0.2, 4), rng.range(0.1, 2.5), rng.range(0.2, 4)]
    q.set(rng.range(-0.3, 0.3), rng.range(-1, 1), rng.range(-0.3, 0.3), 1).normalize()
    m.compose(new Vector3(x, hills(x, z) + rng.range(-0.5, 2.5), z), q, new Vector3(...half))
    const base = vertices.length / 3
    for (let k = 0; k < 8; k++) {
      corner.set(k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1).applyMatrix4(m)
      vertices.push(corner.x, corner.y, corner.z)
    }
    for (const i of CUBE) indices.push(base + i)
  }
  lab.solid({ kind: 'mesh', vertices: new Float32Array(vertices), indices: new Uint32Array(indices) }, 0, 0, 0)

  for (let n = 0; n < 40; n++) {
    const x = rng.range(-50, 50)
    const z = rng.range(-50, 50)
    lab.box(
      [x, hills(x, z) + 3, z],
      [rng.range(0.2, 1.5), 9, rng.range(0.2, 6)],
      [0, rng.range(0, 180), rng.range(-8, 8)],
      rng.chance(0.15) ? 'vine' : 'stone',
    )
  }
  // A wall around it all, high enough that nobody climbs out.
  for (const s of [-1, 1]) {
    lab.box([s * (size / 2 - 1), 40, 0], [2, 120, size])
    lab.box([0, 40, s * (size / 2 - 1)], [size, 120, 2])
  }
  const { world } = lab.game
  for (let n = 0; n < 15; n++) {
    const x = rng.range(-40, 40)
    const z = rng.range(-40, 40)
    world.spawn(at(x, hills(x, z) + 1.5, z), Body({ shape: { kind: 'box', half: [0.5, 0.5, 0.5] }, density: rng.range(20, 400) }))
  }
  for (let n = 0; n < 8; n++) world.spawn(at(rng.range(-40, 40), rng.range(12, 20), rng.range(-40, 40)), GrapplePoint())
  world.spawn(at(20, -8, 20), WaterVolume({ halfX: 14, halfZ: 14, depth: 8.5 }))
  world.spawn(at(-20, -4, -20), Updraft())
  const lift = world.spawn(at(-10, 4, 10), Body({ type: 'kinematic', shape: { kind: 'box', half: [2.5, 0.3, 2.5] } }))
  const t = world.need(lift, Transform)
  let time = 0
  lab.game.system('fixed', 50, 'lift', (dt) => {
    time += dt
    t.position.set(-10 + Math.sin(time * 0.6) * 8, 4 + Math.sin(time * 0.9) * 3.5, 10)
    t.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), time * 0.4)
  })
}
const CUBE = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]

/** Mash every control at random, the way a cat on a keyboard would. */
export function masher(lab: MovementLab, seed: string) {
  const rng = new Rng(seed)
  let heading = 0
  return () => {
    const i = lab.m.intent
    if (rng.chance(0.04)) heading = rng.range(0, 360)
    if (rng.chance(0.02)) lab.release()
    else if (rng.chance(0.3)) lab.push(heading, rng.chance(0.85) ? 1 : rng.range(0, 1))
    if (rng.chance(0.03)) lab.look(heading + rng.range(-40, 40), rng.range(-70, 60))
    if (rng.chance(0.03)) i.sprint = !i.sprint
    if (rng.chance(0.03)) i.slide = !i.slide
    if (rng.chance(0.02)) i.glide = !i.glide
    if (rng.chance(0.05)) i.jumpHeld = !i.jumpHeld
    if (rng.chance(0.04)) requestMove(lab.m, 'jump')
    if (rng.chance(0.02)) requestMove(lab.m, 'dodge')
    if (rng.chance(0.01)) requestMove(lab.m, 'grapple')
  }
}
