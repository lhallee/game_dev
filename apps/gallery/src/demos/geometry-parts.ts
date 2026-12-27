import { Builder, type Model, procgenModule } from '@gf/procgen'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'

export default demo({
  title: 'Geometry parts',
  about: 'One of each part the geometry builder makes: boxes, stones, lathes, sweeps, ropes, cloth, and more.',
  techniques: ['pbr-textures'],
  shotAt: 0.2,
  async setup({ game, render, look }) {
    await game.use(procgenModule())
    const surfaces = game.service('surfaces')
    const show = (m: Model, x: number, z: number) => {
      const mesh = surfaces.mesh(m, { lods: false })
      mesh.position.set(x, 0, z)
      render.add(mesh)
    }
    const make = (f: (b: Builder) => void) => {
      const b = new Builder({ seed: 5 })
      f(b)
      return b.build()
    }
    show(
      make((b) => {
        b.use({ surface: 'wood', bevel: 0.012 })
        for (let i = 0; i < 4; i++) b.box([1.1, 0.06, 0.2], { at: [0, 0.62, -0.32 + i * 0.21], loose: 0.004 })
        for (const x of [-0.45, 0.45]) for (const z of [-0.3, 0.3]) b.box([0.09, 0.6, 0.09], { at: [x, 0, z], from: 'base' })
      }),
      -3,
      0,
    )
    show(
      make((b) => {
        b.use({ surface: 'stone', bevel: 0.03 })
        b.stone([0.9, 0.7, 0.8], { from: 'base', rounded: 0.7, cuts: 14 })
        b.stone([0.5, 0.3, 0.4], { at: [0.1, 0.68, 0], from: 'base', rounded: 0.15 })
      }),
      -1.6,
      0,
    )
    show(
      make((b) => {
        b.use({ surface: 'clay-tile', bevel: 0.008 })
        b.lathe(
          [
            [0.16, 0],
            [0.3, 0.2],
            [0.34, 0.42],
            [0.2, 0.7],
            [0.15, 0.78],
            [0.2, 0.86],
            [0.16, 0.86],
            [0.12, 0.76],
          ],
          { surface: 'adobe', caps: true },
        )
      }),
      -0.4,
      0,
    )
    show(
      make((b) => {
        b.log(
          [
            [-0.5, 0.18, 0],
            [0, 0.2, 0.05],
            [0.6, 0.18, 0],
          ],
          0.17,
          { surface: 'bark-oak' },
        )
        b.rope(
          [
            [-0.4, 0.38, 0.1],
            [0, 0.42, 0.2],
            [0.4, 0.5, 0],
            [0.5, 0.9, 0],
          ],
          0.03,
        )
        b.chain(
          [
            [-0.5, 1.1, 0],
            [0, 0.95, 0],
            [0.5, 1.1, 0],
          ],
          0.012,
        )
      }),
      0.9,
      0,
    )
    show(
      make((b) => {
        b.use({ surface: 'iron', bevel: 0.01 })
        b.extrude(
          [
            [-0.4, 0],
            [0.4, 0],
            [0.4, 0.5],
            [0.15, 0.5],
            [0, 0.75],
            [-0.15, 0.5],
            [-0.4, 0.5],
          ],
          0.12,
          {
            holes: [
              [
                [-0.2, 0.15],
                [0.2, 0.15],
                [0.2, 0.35],
                [-0.2, 0.35],
              ],
            ],
          },
        )
        b.use({ surface: 'gold' })
        b.ring(0.2, 0.03, { at: [0, 0.95, 0], turn: [Math.PI / 2, 0, 0] })
        b.ball(0.1, { at: [0, 0.95, 0], surface: 'crystal', glow: 0.6, tint: '#55aaff' })
        for (let i = 0; i < 4; i++) b.stud([-0.3 + i * 0.2, 0.08, 0.06], [0, 0, 1], 0.025)
      }),
      2.3,
      0,
    )
    show(
      make((b) => {
        b.use({ surface: 'wood-dark' })
        b.cylinder(0.04, 2, { segments: 8 })
        const rows = Array.from({ length: 9 }, (_, i) =>
          Array.from({ length: 7 }, (_, j): [number, number, number] => [j * 0.1, 1.9 - i * 0.12, Math.sin(j * 1.4 + i * 0.3) * 0.03]),
        )
        b.sheet(rows, { surface: 'linen', tint: '#a83232', sway: 0.3 })
      }),
      3.4,
      0,
    )
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), surfaces.material('cobble', { mapping: 'world' }))
    ground.receiveShadow = true
    render.add(ground)
    render.environment.setTimeOfDay(9.5)
    render.environment.rebuildSky()
    look([0.6, 1.9, 5.2], [0.2, 0.55, 0], 45)
  },
})
