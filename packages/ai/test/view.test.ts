import { at, type Entity } from '@gf/core'
import { SurfaceLibrary } from '@gf/procgen'
import { Environment, qualityPresets } from '@gf/render'
import { vfxModule } from '@gf/vfx'
import { Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { expect, it, vi } from 'vitest'
import { shaderWriter } from '../../vfx/test/stage.ts'
import '../src/bosses/samples.ts'
import '../src/enemies/samples.ts'
import { Fixture } from '../src/index.ts'
import { Arena } from '../src/lab.ts'
import '../src/view/samples.ts'
import { reliefOf } from '../src/view/telegraphs.ts'
import { aiViewModule, fixtureLooks } from '../src/view.ts'

vi.setConfig({ testTimeout: 180_000 })

/** What every WebGPU device allows per shader. Going over blanks the frame, and only a browser says so. */
const LIMITS = { varyings: 16, uniformBuffers: 12, storageBuffers: 8, textures: 16, samplers: 16 }

/** An arena with everything built for real, and a renderer that never draws. */
async function staged() {
  const a = await Arena.create({ seed: 3 })
  const scene = new THREE.Scene()
  const environment = new Environment()
  const nothing = () => undefined
  const render: any = {
    renderer: { compute: nothing, computeAsync: async () => undefined },
    scene,
    environment,
    canvas: { height: 720 },
    quality: { ...qualityPresets.medium, name: 'medium' },
    camera: new THREE.PerspectiveCamera(),
    view: { position: new Vector3(0, 2, 8), quaternion: new THREE.Quaternion(), fov: 50 },
    style: { grade: { exposure: 1 } },
    pipeline: { addStage: () => nothing },
    ground: { paint: nothing },
    fx: { flash: nothing, impactFrame: nothing, radialBlur: nothing, chroma: nothing, vignette: nothing },
    add: (o: THREE.Object3D) => scene.add(o),
  }
  vi.spyOn(SurfaceLibrary.prototype, 'bake').mockReturnValue(undefined)
  a.game.provide('render', render)
  a.game.provide('surfaces', new SurfaceLibrary(render))
  await a.game.use(vfxModule(), aiViewModule())
  a.spawnHero({ at: [0, 0, 8], hp: 1e7 })
  return { a, scene, write: shaderWriter(environment) }
}

it.each(['the-orrery', 'the-warden', 'pale-fencer'])('%s can be drawn from its first attack to its last', async (id) => {
  const { a, scene, write } = await staged()
  const { game, ai } = a
  for (const look of fixtureLooks.keys()) {
    const e: Entity = game.world.spawn(at(9, 0, 9), Fixture({ look, shape: { kind: 'cylinder', halfHeight: 2, radius: 0.9 } }))
    game.timeline.after(1, () => game.world.destroy(e))
  }
  const [boss] = ai.fight(id, new Vector3(), { start: true, intro: false }).bosses
  let left = boss.def.attacks.length
  boss.mind.play(
    'show',
    function* (me) {
      for (const x of boss.def.attacks) {
        yield* me.attack(x.id)
        left--
      }
      return true
    },
    9,
  )
  expect(a.until(() => left === 0, 100)).not.toBeNull()

  const seen = new Set<string>()
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const material = mesh.material as THREE.Material
    const name = mesh.name || material.name
    // The effects have tests of their own.
    if (seen.has(name) || (name.startsWith('vfx:') && !/warning|curtain/.test(name))) return
    seen.add(name)
    const { vertex, fragment, size } = write(mesh, scene)
    expect(vertex + fragment, name).not.toMatch(/\bNaN\b|undefined/)
    for (const what of Object.keys(LIMITS) as (keyof typeof LIMITS)[])
      expect(size[what], `${name}: ${what}`).toBeLessThanOrEqual(LIMITS[what])
  })
  expect([...seen]).toEqual(expect.arrayContaining(['vfx:warning', 'vfx:curtain']))
  if (id !== 'pale-fencer') expect(game.service('ai:view').bodies.get(boss)).toBeDefined()
})

it('fits a warning to the ground under it, and no taller', async () => {
  const a = await Arena.create()
  a.spawnHero({ at: [0, 0, 1.5] })
  a.ai.spawn('raider', [0, 0, -1.5])
  // Far too tall for anyone to stand on and still be hit.
  a.box([-4, 2.6, 0], [2, 5.2, 4])
  a.run(1.5)
  const strike = { at: new Vector3(), area: { kind: 'circle', radius: 4 }, height: 2.6 } as const
  expect(reliefOf(a.ai, strike)).toBeLessThan(0.1)

  const steps = await Arena.create()
  steps.spawnHero({ at: [0, 0, 1.5] })
  steps.ai.spawn('raider', [0, 0, -1.5])
  steps.box([4, 0.4, 0], [2, 0.8, 4])
  expect(steps.until(() => steps.ai.grid.floor(3.5, 1, 0) !== null, 10)).not.toBeNull()
  expect(reliefOf(steps.ai, strike)).toBeCloseTo(0.8, 1)

  const nowhere = { floor: () => null } as unknown as typeof a.ai.grid
  // Wherever a strike can hurt someone on a hillside, its warning has to reach them.
  for (const slope of [0.1, 0.27, 0.6, 1])
    for (const radius of [2, 4, 7, 11, 14]) {
      const hill: any = { heightAt: (x: number) => x * slope }
      const relief = reliefOf({ grid: nowhere, land: hill }, { ...strike, area: { kind: 'circle', radius } })
      expect(relief, `slope ${slope}, ${radius} m`).toBeGreaterThan(Math.min(2.6, slope * radius) * 0.8)
    }
  // On a bridge, the valley below is not the floor.
  const valley: any = { heightAt: () => -20 }
  expect(reliefOf({ grid: nowhere, land: valley }, strike)).toBe(0)
})
