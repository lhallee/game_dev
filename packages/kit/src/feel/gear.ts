import { clamp, damp, type Entity, type Game, hypot, Order, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { makeModel, type V3 } from '@gf/procgen'
import { SurfaceMaterial } from '@gf/render'
import * as THREE from 'three/webgpu'

/** Meters from tip to tip, and from front to back. */
const SPAN = 3.5
const CHORD = 1.3

/** A point on the sail: `u` runs from tip to tip, -1..1, and `v` from the front edge to the back, 0..1. The hands hold the origin. */
function sail(u: number, v: number): V3 {
  const out = Math.abs(u)
  return [
    (u * SPAN) / 2,
    0.72 - 0.42 * out ** 1.8 + Math.sin(v * Math.PI) * 0.12 * (1 - out * 0.5),
    -0.5 + v * CHORD * (1 - 0.42 * out * out) + out ** 1.6 * 0.5,
  ]
}
const line = (n: number, at: (t: number) => V3) => Array.from({ length: n + 1 }, (_, i) => at(i / n))

/** A cloth wing on a bent wooden frame, folded out of sight until it's needed. */
const glider = () =>
  makeModel(
    (b) => {
      const across = b.level === 0 ? 16 : 8
      const panel = (from: number, to: number, tint: string) =>
        b.sheet(
          line(5, (v) => sail(0, v)).map((_, j) => line(across / 4, (t) => sail(from + (to - from) * t, j / 5))),
          { surface: 'linen', tint, sway: 0.02 },
        )
      for (let i = 0; i < 4; i++) panel(-1 + i / 2, -0.5 + i / 2, i % 3 === 0 ? '#c8563c' : '#e6d9b8')
      b.use({ surface: 'wood' }, () => {
        b.tube(
          line(across, (t) => sail(t * 2 - 1, 0)),
          0.017,
          { sides: 6 },
        )
        for (const u of [-1, -0.5, 0, 0.5, 1])
          b.tube(
            line(5, (v) => sail(u, v)),
            0.011,
            { sides: 5 },
          )
        b.beam([-0.42, 0, 0], [0.42, 0, 0], 0.036, 0.036)
      })
      for (const s of [-1, 1]) {
        b.beam([s * 0.37, 0, 0], sail(s * 0.24, 0.05), 0.02, 0.02, { surface: 'wood' })
        b.tube([[s * 0.4, 0.01, 0], sail(s * 0.9, 0.5)], 0.004, { surface: 'rope', sides: 4 })
      }
    },
    { seed: 1, collide: 'none', lods: 1, ground: false },
  )

const UP = new THREE.Vector3(0, 1, 0)

/**
 * The line of a grapple and the wing of a glider. Movement decides when
 * they're in use; this shows them in the hands of whoever uses them.
 */
export function gearView(game: Game): void {
  const { world } = game
  const render = game.service('render')
  const rope = new THREE.CylinderGeometry(0.014, 0.014, 1, 6).translate(0, 0.5, 0)
  const twine = new SurfaceMaterial({ color: '#d2bd8e', roughness: 0.85 })
  const hook = new THREE.OctahedronGeometry(0.07)
  const iron = new SurfaceMaterial({ color: '#7d848c', roughness: 0.4, metalness: 0.9 })
  const lines = new Map<Entity, { rope: THREE.Mesh; hook: THREE.Mesh; out: number }>()
  const wings = new Map<Entity, { mesh: THREE.Object3D; open: number }>()
  let model: ReturnType<typeof glider> | null = null

  const left = new THREE.Vector3()
  const right = new THREE.Vector3()
  const span = new THREE.Vector3()

  const line = (e: Entity, anchor: THREE.Vector3 | null, dt: number) => {
    let l = lines.get(e)
    const p = game.maybe('anim')?.of(e)
    if (!anchor || !p) {
      if (!l) return
      l.rope.removeFromParent()
      l.hook.removeFromParent()
      lines.delete(e)
      return
    }
    if (!l) {
      l = { rope: new THREE.Mesh(rope, twine), hook: new THREE.Mesh(hook, iron), out: 0 }
      l.rope.castShadow = l.hook.castShadow = true
      render.add(l.rope, l.hook)
      lines.set(e, l)
    }
    const from = p.socket('handR', left)
    span.subVectors(anchor, from)
    const far = span.length()
    // It flies out fast enough to look instant, but not to look like it was always there.
    l.out = Math.min(far, l.out + dt * 90)
    span.divideScalar(Math.max(1e-3, far))
    l.rope.position.copy(from)
    l.rope.quaternion.setFromUnitVectors(UP, span)
    l.rope.scale.set(1, l.out, 1)
    l.hook.position.copy(from).addScaledVector(span, l.out)
    l.hook.quaternion.copy(l.rope.quaternion)
  }

  const wing = (e: Entity, gliding: boolean, yaw: number, dt: number) => {
    let w = wings.get(e)
    const p = game.maybe('anim')?.of(e)
    const surfaces = game.maybe('surfaces')
    if ((!gliding && !w) || !p || !surfaces) return
    if (!w) {
      model ??= glider()
      w = { mesh: surfaces.mesh(model), open: 0 }
      wings.set(e, w)
      render.add(w.mesh)
    }
    w.open = damp(w.open, gliding ? 1 : 0, gliding ? 16 : 22, dt)
    if (!gliding && w.open < 0.05) {
      w.mesh.removeFromParent()
      wings.delete(e)
      return
    }
    p.socket('handL', left)
    p.socket('handR', right)
    w.mesh.position.copy(left).add(right).multiplyScalar(0.5)
    span.subVectors(right, left)
    const roll = clamp(Math.atan2(span.y, Math.max(0.1, hypot(span.x, span.z))), -0.6, 0.6)
    w.mesh.rotation.set(0, yaw, roll, 'YXZ')
    // It snaps open sideways first, like an umbrella with somewhere to be.
    w.mesh.scale.set(clamp(w.open * 1.1, 0.05, 1), clamp(w.open, 0.1, 1), clamp(w.open * 1.4, 0.1, 1))
  }

  game.system('update', Order.update.secondary + 20, 'kit:gear', (dt) => {
    world.each([Motor, Transform], (e, m) => {
      if (m.anchor || lines.has(e)) line(e, m.anchor, dt)
      if (m.mode === 'glide' || wings.has(e)) wing(e, m.mode === 'glide', m.yaw, dt)
    })
  })
  world.onRemove(Transform, (e) => {
    line(e, null, 0)
    wings.get(e)?.mesh.removeFromParent()
    wings.delete(e)
  })
}
