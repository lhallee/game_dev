/** A stone tower and a timber house come apart, piece by piece, and go back together. */
import { at, Transform } from '@gf/core'
import { Breakable, destructionModule, type Field, Layer, physicsModule, type Structure } from '@gf/physics'
import { buildings, procgenModule } from '@gf/procgen'
import { View } from '@gf/render'
import { destructionViewModule, type Effect } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { stage } from './lib/fx-stage.ts'
import { place, rock, stoneMaterial } from './lib/props.ts'

const params = new URLSearchParams(location.search)
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** One round of the show, in seconds. */
const HOLE = 0.25
const BLAST = Number(params.get('blast') ?? 8)
const THROW = 12
const MEND = 18
const ROUND = 26

/**
 * Click to blow a hole where you point. Extra URL parameters: `tower` and
 * `house` name styles from `buildings`, and `blast` says when the house goes.
 */
export default demo({
  title: 'Destruction',
  about:
    'A singularity takes a tower apart stone by stone while an explosion opens a house. Every piece knows its home, so afterwards they all fly back.',
  techniques: ['voronoi-fracture', 'rigid-body-physics'],
  shotAt: 8.85,
  async setup(ctx) {
    const { game, render, look } = ctx
    await game.use(procgenModule(), physicsModule())
    const vfx = await stage(ctx, { hour: 17.1, figure: [-1.2, 13.4, 2.75], stones: false })
    await game.use(destructionModule(), destructionViewModule())
    const [physics, destruction, surfaces] = [game.service('physics'), game.service('destruction'), game.service('surfaces')]
    physics.addStatic({ kind: 'box', half: [300, 1, 300] }, V(0, -1, 0), null, { layer: Layer.terrain, surface: 'grass' })

    const stand = (style: string, seed: number, x: number, z: number, yaw: number) => {
      const b = buildings.make({ style, seed })
      const e = game.world.spawn(at(x, 0, z, yaw), View({ object: surfaces.mesh(b) }), Breakable({ plan: b.plan, id: style, seed: 5 }))
      return { b, e, at: game.world.need(e, Transform).position }
    }
    const tower = stand(params.get('tower') ?? 'round-tower', 3, -5.4, -2.6, 0.5)
    const house = stand(params.get('house') ?? 'cottage', 3, 7.4, 3.4, -0.55 + Math.PI)
    const stone = stoneMaterial('#8b857b', '#4f6238')
    for (const [x, z, r, s] of [
      [-13.5, 5, 0.9, 3],
      [-12.2, 6.3, 0.5, 5],
      [2.6, 8.8, 0.45, 9],
      [15.5, 9.5, 0.8, 12],
    ])
      render.add(place(rock(r, s, stone), x, r * 0.2, z))
    look([5.2, 2.5, 29.5], [0.6, 9.4, 0], 46)

    const whole = (id: string) => destruction.find(id) as Structure
    const eye = V(tower.at.x + 0.6, tower.b.height * 0.86, tower.at.z + 1.2)
    let hole: { field: Field; fx: Effect } | null = null
    const show = () => {
      const { timeline } = game
      timeline.after(HOLE, () => {
        hole = {
          field: destruction.field({ kind: 'attract', at: eye, radius: 13, strength: 62, pull: 56, orbit: 4.6 }),
          fx: vfx.play('singularity', { at: eye, scale: 1.25 }),
        }
      })
      timeline.after(BLAST, () => {
        const spot = V(-2.4, 1.3, 3.2).add(house.at)
        vfx.play('explosion', { at: spot, scale: 1.1 })
        game.events.emit('world:impact', { at: spot, radius: 4.6, power: 52, element: 'physical' })
      })
      timeline.after(THROW, () => {
        if (!hole) return
        hole.fx.stop()
        vfx.play('singularity-collapse', { at: eye, scale: 1.25 })
        const { field } = hole
        hole = null
        timeline.after(0.55, () => field.release({ direction: V(-0.75, 0.35, -0.5), speed: 24, spread: 0.6, stagger: 0.35 }))
      })
      timeline.after(MEND, () => {
        for (const id of [tower.b.style, house.b.style]) if (whole(id)?.active) destruction.repair(whole(id), { seconds: 5 })
      })
      timeline.after(ROUND, show)
    }
    show()

    render.canvas.addEventListener('pointerdown', (e) => {
      const box = render.canvas.getBoundingClientRect()
      const way = V(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2, 0.5).unproject(
        render.camera,
      )
      way.sub(render.camera.position).normalize()
      const hit = physics.raycast(render.view.position, way, 200)
      if (!hit) return
      vfx.play('explosion', { at: hit.point, scale: 0.8 })
      game.events.emit('world:impact', { at: hit.point, radius: 3.4, power: 38, element: 'physical', direction: way })
    })
  },
})
