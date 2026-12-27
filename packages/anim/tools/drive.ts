/**
 * Contact sheet of an `Actor` being driven the way a game drives one, drawn in software.
 *
 *   node packages/anim/tools/drive.ts out.png <scene> [cast] [frames] [view degrees]
 *
 * Scenes: run, turn, slope, stairs, jump, fight, look, cast, aim.
 */
import { writeFileSync } from 'node:fs'
import { Quaternion, Vector3 } from 'three'
import { CAST } from '../src/cast.ts'
import '../src/clips/index.ts'
import { characterAsset } from '../src/look/person.ts'
import { Actor, type Surroundings } from '../src/play/actor.ts'
import { posed } from './pose.ts'
import { box, Raster, type RasterMesh } from './raster.ts'

type Step = (t: number, a: Actor, dt: number) => void
interface Scene {
  seconds: number
  ground?: (x: number, z: number) => number
  start?: (a: Actor) => void
  step: Step
}
const toward = (a: Actor, vx: number, vz: number, rate: number, dt: number) => {
  const v = a.state.velocity
  const dx = vx - v.x
  const dz = vz - v.z
  const l = Math.hypot(dx, dz)
  const k = l > 0 ? Math.min(1, (rate * dt) / l) : 0
  v.x += dx * k
  v.z += dz * k
}
const face = (a: Actor, yaw: number, rate: number, dt: number) => {
  let d = (yaw - a.state.yaw) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  a.state.yaw += Math.sign(d) * Math.min(Math.abs(d), rate * dt)
}

export const scenes: Record<string, Scene> = {
  run: { seconds: 2.4, step: (t, a, dt) => toward(a, 0, t < 0.2 ? 0 : t < 1.7 ? -7 : 0, t < 1.7 ? 14 : 22, dt) },
  walk: { seconds: 2.2, step: (_, a, dt) => toward(a, 0, -1.4, 6, dt) },
  turn: {
    seconds: 1.8,
    step: (t, a, dt) => {
      const yaw = t < 0.9 ? 0 : Math.PI * 0.75
      face(a, yaw, 9, dt)
      toward(a, -Math.sin(yaw) * 6, -Math.cos(yaw) * 6, 30, dt)
    },
  },
  strafe: {
    seconds: 2,
    start: (a) => a.wield('sword', null),
    step: (t, a, dt) => {
      a.alert = true
      toward(a, t < 1 ? 2.4 : -2.4, 0, 14, dt)
    },
  },
  slope: { seconds: 1.6, ground: (_, z) => Math.max(0, -z) * 0.45, step: (_, a, dt) => toward(a, 0, -2.2, 10, dt) },
  stairs: { seconds: 2.2, ground: (_, z) => Math.floor(Math.max(0, -z) / 0.3) * 0.17, step: (_, a, dt) => toward(a, 0, -1.3, 10, dt) },
  stand: { seconds: 1.2, ground: (x) => (x > 0.02 ? 0.24 : 0), step: () => {} },
  jump: {
    seconds: 1.7,
    start: (a) => a.state.velocity.set(0, 0, -6),
    step: (t, a, dt) => {
      const s = a.state
      if (t >= 0.25 && t - dt < 0.25) {
        s.velocity.y = 7
        s.mode = 'air'
        s.grounded = false
        a.stretch.spring(7)
        a.play('jump', { fade: 0.05 })
      }
      if (s.mode === 'air') {
        s.velocity.y -= 18 * dt
        if (a.position.y <= 0 && s.velocity.y < 0) {
          s.mode = 'ground'
          s.grounded = true
          a.stretch.impact(-s.velocity.y)
          s.velocity.y = 0
          a.position.y = 0
        }
      }
    },
  },
  fight: {
    seconds: 1.7,
    start: (a) => {
      a.wield('longsword', null)
      a.alert = true
    },
    step: (t, a, dt) => {
      const at = (s: number) => t >= s && t - dt < s
      if (at(0.2)) a.play('longsword-light-1', { fade: 0.08, phases: [8 / 60, 4 / 60, 16 / 60] })
      if (at(0.55)) a.play('longsword-light-2', { fade: 0.08, phases: [7 / 60, 4 / 60, 16 / 60] })
      if (at(0.9)) a.play('longsword-light-4', { fade: 0.1, phases: [12 / 60, 5 / 60, 24 / 60] })
    },
  },
  cast: {
    seconds: 1.8,
    start: (a) => a.state.velocity.set(0, 0, -5),
    step: (t, a, dt) => {
      const at = (s: number) => t >= s && t - dt < s
      a.aimAt(new Vector3(0.5, 0.3, -1))
      if (at(0.2)) a.play('cast-gather', { layer: 'upper', fade: 0.15 })
      if (at(1.0)) a.play('cast-point', { layer: 'upper', phases: [0.12, 0.4], fade: 0.1 })
    },
  },
  look: { seconds: 2, step: (t, a) => a.lookAt(new Vector3(Math.sin(t * 3.2) * 4, 1.7 + Math.cos(t * 4), -3)) },
}

if (import.meta.main) {
  const [out = 'drive.png', names = 'run', who = 'swordsman', count = '12', view = '60'] = process.argv.slice(2)
  const frames = Number(count)
  const size = Number(process.env.SIZE ?? 200)
  const cw = Math.round(size * 0.8)
  const list = names.split(',')
  const r = new Raster(cw * frames, size * list.length)
  const asset = characterAsset(CAST[who as keyof typeof CAST])
  list.forEach((name, row) => {
    const scene = scenes[name]
    const a = new Actor(asset, { seed: 3 })
    a.position.set(0, 0, 0)
    scene.start?.(a)
    const g = scene.ground
    const around: Surroundings = {
      ground: (x, _y, z, o) => {
        o.y = g?.(x, z) ?? 0
        const e = 0.05
        const nx = (g?.(x - e, z) ?? 0) - (g?.(x + e, z) ?? 0)
        const nz = (g?.(x, z - e) ?? 0) - (g?.(x, z + e) ?? 0)
        const steep = Math.hypot(nx, nz) / (2 * e) > 1.2
        const l = Math.hypot(nx, nz, 2 * e)
        o.nx = steep ? 0 : nx / l
        o.ny = steep ? 1 : (2 * e) / l
        o.nz = steep ? 0 : nz / l
        return true
      },
    }
    const dt = 1 / 60
    const total = Math.round(scene.seconds * 60)
    let next = 0
    for (let i = 0; i <= total; i++) {
      const t = i * dt
      scene.step(t, a, dt)
      a.position.addScaledVector(a.state.velocity, dt)
      if (g && a.state.grounded) {
        const e = 0.12
        a.position.y = (g(a.position.x, a.position.z) + g(a.position.x, a.position.z - e) + g(a.position.x, a.position.z + e)) / 3
      }
      a.yaw = a.state.yaw
      a.update(dt, around)
      if (next < frames && i >= Math.round((next / (frames - 1)) * total)) {
        const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a.yaw)
        const mesh = posed({ model: asset.model, rig: a.rig, cloth: a.cloth }, new Vector3(), q)
        const extra: RasterMesh[] = []
        const one = new Quaternion()
        for (let k = -8; k <= 8; k++)
          for (let j = -1; j <= 1; j++) {
            const wx = a.position.x + j * 0.2
            const wz = Math.round((a.position.z + k * 0.1) * 10) / 10
            const h = (g?.(wx, wz) ?? 0) - a.position.y
            extra.push(
              box(
                new Vector3(j * 0.2, h - 0.01, wz - a.position.z),
                one,
                [-0.1, -0.02, -0.05],
                [0.1, 0.01, 0.05],
                (Math.round(wz * 10) & 1) === 0 ? [0.4, 0.45, 0.42] : [0.5, 0.55, 0.52],
              ),
            )
          }
        const th = (Number(view) * Math.PI) / 180
        const d = 5.8
        r.draw([...mesh, ...extra], { from: [-Math.sin(th) * d, 1.5, -Math.cos(th) * d], at: [0, 0.9, 0], fov: 25 }, [
          next * cw,
          row * size,
          cw,
          size,
        ])
        next++
      }
    }
  })
  writeFileSync(out, r.png())
}
