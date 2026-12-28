import { perform } from '@gf/anim'
import { damp } from '@gf/core'
import { SurfaceMaterial } from '@gf/render'
import { embers, sparks } from '@gf/vfx/library/index'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { at, loop, stage } from './lib/fx-stage.ts'

/** A plain greatsword. The blade runs along +Y from the guard. */
function greatsword() {
  const g = new THREE.Group()
  const steel = new SurfaceMaterial({ color: '#c9d1dc', roughness: 0.22, metalness: 1 })
  const dark = new SurfaceMaterial({ color: '#4a3326', roughness: 0.7 })
  const shape = new THREE.Shape(
    [
      [-0.09, 0],
      [0.09, 0],
      [0.075, 1.55],
      [0, 1.8],
      [-0.075, 1.55],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  )
  const blade = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.018,
      bevelSegments: 1,
    }).translate(0, 0, -0.007),
    steel,
  )
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.055, 0.07), dark)
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.42, 10).translate(0, -0.23, 0), dark)
  g.add(blade, guard, grip)
  g.traverse((o) => {
    o.castShadow = o.receiveShadow = true
  })
  return g
}

/** Extra URL parameters: `palette` for the sword on the left, and `slow` to watch it at a fraction of the speed. */
export default demo({
  title: 'Trails and slashes',
  about:
    'Arcs with a razor edge outside that tear into streaks inside. A greatsword drags burning light behind its real path, and a duelist cuts, dashes, and leaves afterimages.',
  techniques: ['melee', 'motion-blur'],
  shotAt: 1.62,
  async setup(ctx) {
    const { look, render, game } = ctx
    const query = new URLSearchParams(location.search)
    const vfx = await stage(ctx, { hour: 19.35, bias: 0.05, figure: false })
    const slow = Number(query.get('slow') ?? 1)
    if (slow !== 1) game.time.slowMo(1e6, slow)

    // Left: a sword swung by nobody, through wide loops with a pause at each end.
    const sword = greatsword()
    render.add(sword)
    const hub = at(-3.1, 1.5, -2.6)
    let turn = 0
    let phase = 0.35
    const base = new THREE.Vector3()
    const tip = new THREE.Vector3()
    const pose = () => {
      const swing = turn * 2.2
      sword.position.set(hub.x + Math.cos(swing) * 0.5, hub.y + Math.sin(swing * 0.5) * 0.25, hub.z + Math.sin(swing) * 0.35)
      sword.rotation.set(Math.sin(swing * 0.5) * 0.7, -swing, Math.PI / 2 - 0.35 + Math.sin(swing) * 0.5, 'YXZ')
      sword.updateMatrixWorld(true)
      base.set(0, 0.25, 0).applyMatrix4(sword.matrixWorld)
      tip.set(0, 1.8, 0).applyMatrix4(sword.matrixWorld)
    }
    pose()
    const blaze = vfx.spawn({ at: hub, seconds: Number.POSITIVE_INFINITY, palette: query.get('palette') ?? 'fire' })
    const edges = (low: THREE.Vector3, high: THREE.Vector3) => {
      low.copy(base).add(game.origin)
      high.copy(tip).add(game.origin)
    }
    blaze
      .trail({ linger: 0.42, style: 'blade', edges })
      .stream(embers, 60, undefined, { size: 0.9, speed: 0.5 })
      .light({ bright: 0.8, reach: 6, flicker: 0.3 })
    let speed = 0
    game.system('update', 400, 'gallery:sword', (dt) => {
      phase += dt
      // Slow, then fast: the pause is what makes the swing look heavy.
      speed = damp(speed, phase % 1.6 < 0.75 ? 5.4 : 0.35, 14, dt)
      turn += speed * dt
      pose()
      blaze.move(tip.clone().lerp(base, 0.2).add(game.origin))
    })

    // Right: someone who does the same with style.
    const duelist = perform('fencer')
    const held = new THREE.Group()
    held.add(greatsword().translateY(0.2))
    duelist.wield('greatsword', held)
    duelist.alert = true
    render.add(duelist.object)
    vfx.prepare(duelist.object)
    const stops = [at(4.1, 0, -3.6), at(0.9, 0, -1.1)]
    const face = (dir: THREE.Vector3) => {
      duelist.yaw = Math.atan2(-dir.x, -dir.z)
    }
    duelist.position.copy(stops[0])
    face(at(-1, 0, 0.8))
    game.system('update', 401, 'gallery:duelist', (dt) => duelist.update(dt))
    loop(ctx, 2.6, (i) => {
      const [from, to] = [stops[i % 2], stops[(i + 1) % 2]]
      const dir = to.clone().sub(from).normalize()
      face(dir)
      duelist.position.copy(from)
      const chest = from.clone().add(at(0, 1.15, 0))
      const run = vfx.spawn({ at: from, seconds: 2.4, palette: 'arcane' })
      duelist.act('slash', 0.1)
      run.at(0.1, () => vfx.play('slash-heavy', { at: chest, dir, params: { roll: -22 } }))
      run.at(0.4, () => duelist.act('cross-cut', 0.14))
      run.at(0.54, () => vfx.play('slash-cross', { at: chest, dir }))
      run.at(1.1, () => {
        duelist.moved('dash', 14)
        vfx.play('dash', { at: chest, dir, palette: 'arcane' })
        const trail = vfx.play('wind-trail', { at: chest, dir, palette: 'arcane' })
        let t = 0
        let left = 0
        run.tick((dt) => {
          if (t >= 1) return
          t = Math.min(1, t + dt / 0.3)
          duelist.position.lerpVectors(from, to, 1 - (1 - t) ** 3)
          trail.move(duelist.position.clone().add(at(0, 1.15, 0)))
          left -= dt
          if (left <= 0 && t < 0.9) {
            left = 0.04
            run.ghost(duelist.object, { seconds: 0.85 })
          }
          if (t === 1) trail.stop(0.2)
        })
      })
      run.at(1.36, () => duelist.act('spin', 0.1))
      run.at(1.46, () => {
        vfx.play('spin-slash', { at: to.clone().add(at(0, 1.05, 0)), dir, palette: 'arcane' })
        run.burst(sparks, 10, { palette: 'arcane' })
      })
    })
    look([0.3, 1.5, 3.1], [0.45, 1.3, -3], 56)
  },
})
