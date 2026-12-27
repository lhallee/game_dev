import { GroundField } from '@gf/render'
import type * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { drawn, type ShaderSize, shaderWriter } from '../../vfx/test/stage.ts'
import { type MagicOptions, magicModule } from '../src/index.ts'

/** What every WebGPU device allows per shader. Going over blanks the whole frame, and only a browser says so. */
const limits: ShaderSize = { varyings: 16, uniformBuffers: 12, storageBuffers: 8, textures: 16, samplers: 16 }

/** Load a game with a renderer that never draws. Returns the meshes magic added to the scene while loading. */
async function load(o: MagicOptions) {
  const { game, vfx, scene } = await drawn()
  const render = game.service('render')
  const ground = new GroundField(render.environment)
  ground._update(0, 0, game.origin)
  Object.assign(render, { ground, add: (m: THREE.Object3D) => scene.add(m), remove: (m: THREE.Object3D) => scene.remove(m) })
  const before = new Set<THREE.Object3D>(scene.children)
  await game.use(magicModule({ ...o, ground: () => ({ height: 0, fuel: 0.6, water: false }) }))
  for (let i = 0; i < 2; i++) game.tick(1 / 60)
  const meshes: THREE.Mesh[] = []
  scene.traverse((m) => void ((m as THREE.Mesh).isMesh && !before.has(m) && meshes.push(m as THREE.Mesh)))
  return { game, scene, meshes, write: shaderWriter(render.environment), vfx }
}

describe('shaders', { timeout: 60_000 }, () => {
  it('of the whole book are ready after loading, sound, and within the limits of WebGPU', async () => {
    const { game, scene, meshes, write } = await load({})
    const names = meshes.map((m) => m.name)
    for (const name of ['vfx:wildfire', 'vfx:orb', 'vfx:veil', 'vfx:corona', 'vfx:moths', 'magic:warm-roots']) expect(names).toContain(name)
    for (const mesh of meshes) {
      const { vertex, fragment, size } = write(mesh, scene)
      // A JavaScript operator used on a node ends up as one of these.
      expect(`${vertex}${fragment}`.match(/\b(NaN|undefined|Infinity)\b/g), `${mesh.name} has a broken node`).toBeNull()
      for (const what of Object.keys(limits) as (keyof ShaderSize)[])
        expect(size[what], `${mesh.name}: ${what}`).toBeLessThanOrEqual(limits[what])
    }
    game.dispose()
  })

  it('are only made for the spells a game has', async () => {
    const few = await load({ spells: ['storm-needle', 'stillwater'] })
    // Any fire on the ground needs this one, whoever lit it.
    expect(few.meshes.map((m) => m.name)).toEqual(['vfx:wildfire'])
    few.game.dispose()
    const moths = await load({ spells: ['lantern-moths'] })
    expect(moths.meshes.map((m) => m.name).sort()).toEqual(['vfx:moths', 'vfx:wildfire'])
    moths.game.dispose()
  })
})
