import * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { litterLess, sendLess } from '../src/lean.ts'
import { add, uniform, uniformArray, vec4 } from '../src/tsl.ts'
import { pretendGpu } from './pretend-gpu.ts'

/** Draws a few frames while some values change, and notes what is in the buffers after each. */
async function play(lean: boolean) {
  const gpu = pretendGpu(320, 180)
  const renderer = new THREE.WebGPURenderer({ canvas: gpu.canvas, reversedDepthBuffer: true })
  await renderer.init()
  if (lean) {
    sendLess(renderer)
    litterLess(renderer)
  }
  renderer.frameAutoUpdate = false
  renderer.shadowMap.enabled = true

  const first = uniform(0.5)
  const color = uniform(new THREE.Color(0.1, 0.2, 0.3))
  const last = uniform(new THREE.Vector4(1, 2, 3, 4))
  const list = uniformArray([new THREE.Vector4(), new THREE.Vector4(1, 1, 1, 1)])
  const own = uniform(0).onObjectUpdate((frame: any) => frame.object?.userData.heat ?? 0)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100)
  camera.position.z = 5
  const sun = new THREE.DirectionalLight(0xffffff, 1)
  sun.position.set(1, 2, 3)
  sun.castShadow = true
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.2))
  const geometry = new THREE.BoxGeometry()
  const meshes = [0, 1, 2].map((i) => {
    const material = new THREE.MeshStandardNodeMaterial({ transparent: i === 2 })
    material.colorNode = vec4(add(color, first, own), 1)
      .mul(last)
      .add(list.element(i % 2))
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(i - 1, 0, -i)
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
    return mesh
  })

  const changes: (() => void)[] = [
    () => {},
    () => {},
    () => {
      first.value = 0.75
      last.value.w = -4
    },
    () => {
      color.value.set(0.9, 0.8, 0.7)
    },
    () => {
      list.array[1] = new THREE.Vector4(5, 6, 7, 8)
      meshes[1].userData.heat = 3
    },
    () => {
      meshes[0].position.x = -3
      camera.position.z = 6
    },
    () => {
      geometry.attributes.position.setX(0, 9)
      geometry.attributes.position.needsUpdate = true
    },
    () => {
      sun.intensity = 0.3
    },
  ]
  const frames: { buffers: string[]; writes: number; draws: number }[] = []
  for (const change of changes) {
    change()
    const [writes, draws] = [gpu.writes.count, gpu.draws.count]
    renderer.updateFrame()
    renderer.render(scene, camera)
    frames.push({
      buffers: gpu.buffers.map((b) => Buffer.from(b.bytes).toString('base64')),
      writes: gpu.writes.count - writes,
      draws: gpu.draws.count - draws,
    })
  }
  return {
    frames,
    labels: gpu.buffers.map((b) => b.label.replace(/\d+/g, '#')),
    values: gpu.buffers.map((b) => new Float32Array(b.bytes.buffer)),
  }
}

describe('sending less to the graphics card', async () => {
  // three makes the values that every scene shares only once, and sorts values by age. So the first run differs from all others.
  await play(false)
  // The plain one comes first, because the other changes classes that both use.
  const plain = await play(false)
  const lean = await play(true)

  it('leaves the same in every buffer, after every frame', () => {
    expect(lean.labels).toEqual(plain.labels)
    lean.frames.forEach((f, i) => {
      const off = f.buffers.flatMap((b, k) => (b === plain.frames[i].buffers[k] ? [] : [plain.labels[k]]))
      expect(off, `frame ${i}`).toEqual([])
    })
    expect(plain.values.some((v) => [5, 6, 7, 8].every((n, i) => v[4 + i] === n))).toBe(true)
  })

  it('draws as much', () => {
    expect(lean.frames.map((f) => f.draws)).toEqual(plain.frames.map((f) => f.draws))
    expect(plain.frames[0].draws).toBeGreaterThan(3)
  })

  it('writes less', () => {
    const [before, after] = [plain, lean].map((r) => r.frames.map((f) => f.writes))
    after.forEach((n, i) => void expect(n, `frame ${i}`).toBeLessThanOrEqual(before[i]))
    // The first frame fills every buffer, one value at a time.
    expect(after[0]).toBeLessThan(before[0] / 2)
    // Nothing has changed in the second.
    expect(after[1]).toBe(0)
  })
})
