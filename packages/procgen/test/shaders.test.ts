import { Environment, ORIGIN_TILE, type SurfaceMapStack, type SurfaceMaps, SurfaceMaterial } from '@gf/render'
import { uniform } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { type ShaderSize, shaderWriter } from '../../vfx/test/stage.ts'
import { makeModel } from '../src/geo/model.ts'
import { surfaceDef, surfaceNames } from '../src/surfaces/define.ts'
import { recipeMaterial } from '../src/surfaces/library.ts'
import { applyMaps, type MapOptions, shuffleRepeat, worldNoise, worldRepeat } from '../src/surfaces/mapping.ts'
import { createModelMaterial } from '../src/surfaces/model.ts'
import '../src/surfaces/recipes/index.ts'

/** What every WebGPU device allows per shader. Going over blanks the whole frame, and only a browser says so. */
const limits: ShaderSize = { varyings: 16, uniformBuffers: 12, storageBuffers: 8, textures: 16, samplers: 16 }

/** Filtered and repeating, like baked textures. Three writes other code for ones that aren't. */
const baked = <T extends THREE.Texture>(t: T): T => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  return t
}
const pixel = () => baked(new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1))
const layers = () => baked(new THREE.DataArrayTexture(new Uint8Array(8).fill(128), 1, 1, 2))
const maps: SurfaceMaps = { name: 'test', size: 4, relief: 0.05, albedo: pixel(), normal: pixel(), orm: pixel() }
const stack: SurfaceMapStack = {
  names: ['a', 'b'],
  sizes: [4, 2],
  reliefs: [0.05, 0.01],
  albedo: layers(),
  normal: layers(),
  orm: layers(),
}

const env = new Environment()
const scene = new THREE.Scene()
const write = shaderWriter(env)
const check = (mesh: THREE.Mesh, label: string) => {
  const { vertex, fragment, size } = write(mesh, scene)
  // A JavaScript operator used on a node ends up as one of these.
  expect(`${vertex}${fragment}`.match(/\b(NaN|undefined|Infinity)\b/g), `${label} has a broken node`).toBeNull()
  for (const what of Object.keys(limits) as (keyof ShaderSize)[]) expect(size[what], `${label}: ${what}`).toBeLessThanOrEqual(limits[what])
  return { vertex, fragment }
}
const plane = new THREE.PlaneGeometry(4, 4, 8, 8)

// A recipe only runs when its surface is first used, so a slip in one stays hidden until then.
describe('surface recipes', { timeout: 60_000 }, () => {
  it.each(surfaceNames())('%s draws', (name) => {
    check(new THREE.Mesh(plane, recipeMaterial(surfaceDef(name))), name)
  })
})

describe('surface shaders', { timeout: 60_000 }, () => {
  it.each<[string, MapOptions]>([
    ['plain', {}],
    ['parallax', { parallax: true, snow: true, wet: true }],
    ['animated parallax', { parallax: uniform(1) }],
    ['displacement', { displacement: 1.5, mapping: 'uv' }],
    ['animated displacement on the ground', { displacement: uniform(1), mapping: 'world', wet: true }],
    ['ground without tiling', { mapping: 'world', breakup: 'full', scale: 1.5, snow: 0.4 }],
    ['three sides', { mapping: 'triplanar', breakup: 'full', tint: '#aabbcc' }],
    ['three sides that move along', { mapping: 'triplanar', space: 'local', scale: 0.5 }],
    ['displaced ground without tiling', { mapping: 'world', breakup: 'full', displacement: true }],
  ])('are sound: %s', (label, o) => {
    check(new THREE.Mesh(plane, applyMaps(new SurfaceMaterial(), maps, { env, ...o })), label)
    check(new THREE.Mesh(plane, applyMaps(new SurfaceMaterial(), { stack, layer: uniform(1, 'uint') }, { env, ...o })), `${label}, stacked`)
  })

  it('say what to use where parallax cannot work', () => {
    for (const o of [{ mapping: 'world' }, { mapping: 'triplanar' }, { breakup: 'full' }] as MapOptions[])
      expect(() => applyMaps(new SurfaceMaterial(), maps, { env, parallax: true, ...o })).toThrow(/mapping 'uv'/)
  })

  // The bumps and the picture on them have to be reshuffled alike.
  it('move the ground by the same reshuffle that colors it', () => {
    const o: MapOptions = { env, mapping: 'world', breakup: 'full', displacement: true, scale: 1.5 }
    const { vertex, fragment } = check(new THREE.Mesh(plane, applyMaps(new SurfaceMaterial(), maps, o)), 'displaced')
    // The slide of a region, the texture's size, and the size of the regions.
    const numbers = (code: string) => {
      const slide = code.match(/0\.75487\d*|0\.56984\d*/g) ?? []
      const sizes = [worldRepeat(maps.size * 1.5), shuffleRepeat(maps.size * 1.5)].map(
        (m) => code.includes(`/ vec2<f32>( ${m.toFixed(1)}`) || code.includes(`/ vec2<f32>( ${m} `),
      )
      return { slide: [...new Set(slide)].sort(), sizes }
    }
    expect(numbers(vertex)).toEqual(numbers(fragment))
    expect(numbers(vertex).slide).toHaveLength(2)
    expect(numbers(vertex).sizes).toEqual([true, true])
  })

  it('shine as brightly on screen at midnight as at noon', () => {
    const day = new Environment()
    const { emissiveNode } = createModelMaterial(stack, day) as unknown as { emissiveNode: THREE.Node }
    const paced: { value: number; update: (frame: unknown) => void }[] = []
    emissiveNode.traverse((n: any) => void (n.isUniformNode && n.updateType === 'frame' && paced.push(n)))
    expect(paced).toHaveLength(1)
    const seen = [12, 17.5, 18.3, 0].map((hour) => {
      day.setTimeOfDay(hour)
      day.update(0, new THREE.Vector3())
      paced[0].update({})
      return { screen: paced[0].value * day.exposure, exposure: day.exposure }
    })
    expect(seen[3].exposure).toBeGreaterThan(seen[0].exposure * 3)
    for (const { screen } of seen) expect(screen).toBeCloseTo(1, 5)
  })

  it('are sound for generated models', () => {
    const model = makeModel((b) => b.use({ surface: 'stone' }).box([1, 1, 1]), { seed: 1 })
    // The library does this when it hands out a mesh.
    model.geometry.setAttribute('slot', new THREE.BufferAttribute(new Uint32Array(model.geometry.attributes.position.count), 1))
    check(new THREE.Mesh(model.geometry, createModelMaterial(stack, env)), 'model')
  })

  // Positions in shaders jump by ORIGIN_TILE when the render origin moves. A pattern on the ground
  // stays put only if it adds the origin back and repeats a whole number of times in that distance.
  it.each<[string, MapOptions]>([
    ['on the ground', { mapping: 'world', snow: 0.4 }],
    ['on the ground, reshuffled', { mapping: 'world', breakup: 'full', snow: 0.4 }],
    ['at an odd scale', { mapping: 'world', breakup: 'full', scale: 1.7 }],
    ['from three sides', { mapping: 'triplanar', breakup: 'full', scale: 0.6 }],
  ])('hold still when the render origin moves: %s', (label, o) => {
    let { fragment } = check(new THREE.Mesh(plane, applyMaps(new SurfaceMaterial(), maps, { env, ...o })), label)
    // Give the position on the ground one name, whether the shader stores it first or not.
    const ground = String.raw`\( v_positionWorld \+ vec3<f32>\( (\S+)\.x, 0\.0, \1\.z \) \)`
    const stored = new RegExp(`let (\\w+) = ${ground.replace('\\1', '\\2')};`).exec(fragment)?.[1]
    if (stored) fragment = fragment.replaceAll(`${stored}.`, 'GROUND.')
    fragment = fragment.replace(new RegExp(ground, 'g'), 'GROUND')
    const repeats = [...fragment.matchAll(/GROUND\.\w\w \/ vec2<f32>\( ([\d.]+) \)/g)].map((m) => Number(m[1]))
    expect(repeats).toContain(worldNoise.drift)
    for (const r of repeats) {
      const laps = ORIGIN_TILE / r
      expect(Math.abs(laps - Math.round(laps)), `repeats every ${r} m`).toBeLessThan(1e-4)
    }
    // The shared noise is only read that way, never at some multiple of a texture's own coordinates.
    const noise = new RegExp(`textureSample\\( (\\w+), \\w+, \\( GROUND\\.xz / vec2<f32>\\( ${worldNoise.drift}\\.0 `).exec(fragment)?.[1]
    const reads = fragment.split('\n').filter((l) => l.includes(`textureSample( ${noise},`))
    expect(reads.length).toBeGreaterThan(1)
    for (const read of reads) expect(read).toMatch(/_sampler, \( GROUND\.\w\w \/ vec2<f32>\( [\d.]+ \) \) \)/)
  })
})
