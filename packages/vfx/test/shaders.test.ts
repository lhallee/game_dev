import * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { drawn, type ShaderSize, shaderWriter } from './stage.ts'

/** What every WebGPU device allows per shader. Going over blanks the whole frame, and only a browser says so. */
const limits: ShaderSize = { varyings: 16, uniformBuffers: 12, storageBuffers: 8, textures: 16, samplers: 16 }

/**
 * What a shader raises to a power without holding it above zero first. Rounding
 * can push a value like `1 - dot(normal, view)` a hair below, and the power of
 * that is NaN: a black mark that blur and bloom then smear across the screen.
 */
const risky = (wgsl: string) => wgsl.match(/\bpow\( (?!(max|clamp|abs|smoothstep)\()[^,]{0,80}/g) ?? []

describe('shaders', () => {
  it('fit the limits of WebGPU and never raise what may be negative, for every kind of effect', async () => {
    const { game, vfx, scene } = await drawn()
    vfx.weather.set({ rain: 1 }, 0)
    const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial())
    body.name = 'body'
    scene.add(body)
    vfx.spawn({ at: new THREE.Vector3(), seconds: 5 }).ghost(body, { seconds: 5 }).dissolve(body, { seconds: 5 })
    game.advance(0.1)

    const write = shaderWriter(vfx.gpu!.render.environment)
    const seen: string[] = []
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      seen.push(mesh.name)
      const { size, vertex, fragment } = write(mesh, scene)
      for (const what of Object.keys(limits) as (keyof ShaderSize)[])
        expect(size[what], `${mesh.name}: ${what}`).toBeLessThanOrEqual(limits[what])
      expect([...risky(vertex), ...risky(fragment)], `${mesh.name}: add .max(0) before .pow()`).toEqual([])
    })
    for (const kind of vfx.gpu!.batches.keys()) expect(seen).toContain(`vfx:${kind.name}`)
    for (const name of ['vfx:weather', 'vfx:ghost', 'body']) expect(seen).toContain(name)
  })
})
