import { hash01, hypot, lerp } from '@gf/core'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import { attribute, mix, positionLocal, sin, smoothstep, vec3 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { stag } from './lib/animals.ts'
import { color, land, meadow, moving, pine, place, rock, rolling, stoneMaterial } from './lib/props.ts'

/** Pass `&off` to see the same moment without rim light. */
export default demo({
  title: 'Rim lighting',
  about: 'Light from behind draws a bright line around a dark shape, so it stands clear of a dark background.',
  techniques: ['rim-lighting'],
  setup({ render, look }) {
    const off = new URLSearchParams(location.search).has('off')
    const hill = (x: number, z: number) => {
      const d = hypot(x * 0.8, (z + 1) * 1.1)
      return 1.75 * Math.exp(-(d * d) / 22) + rolling(x, z, 9, 5) * 0.55 - 0.4 + Math.max(0, -z - 9) * 0.05
    }
    render.add(land({ size: 110, segments: 230, height: hill, grass: '#33463a', dry: '#4b5341', rock: '#4a4c55' }))
    const fur = new SurfaceMaterial({ roughness: 0.92, traits: { rim: off ? 0 : 2.4, wrap: 0.1 } })
    const p = positionLocal
    const coat = noiseAt(p.xy.add(p.z).mul(1.3))
    const dark = smoothstep(0.95, 0.35, p.y).max(
      smoothstep(0.42, 0.72, p.x)
        .mul(smoothstep(1.62, 1.3, p.y))
        .mul(0.8),
    )
    const bone = smoothstep(1.79, 1.86, p.y.sub(smoothstep(0.02, 0.2, p.x.sub(0.72)).mul(0.02)))
    fur.colorNode = mix(mix(color('#7b4a2c'), color('#9a6a42'), coat.x).mul(dark.mul(-0.55).add(1)), color('#c9b591'), bone)
    fur.roughnessNode = mix(0.92, 0.5, bone)
    const animal = new THREE.Mesh(stag(), fur)
    animal.castShadow = animal.receiveShadow = true
    render.add(place(animal, 0.1, hill(0.1, -1) - 0.035, -1, 1, 0.42))
    const mossy = stoneMaterial('#5a5d68', '#4d6042')
    for (const [x, z, s] of [
      [-2.6, 0.7, 0.9],
      [-3.3, -0.4, 0.55],
      [2.9, 0.3, 0.7],
      [3.8, 1.5, 0.45],
      [-1.3, 1.9, 0.35],
    ])
      render.add(place(rock(s, x * 3 + 20, mossy), x, hill(x, z) - s * 0.15, z))
    render.add(
      meadow({
        count: 5200,
        x: [-9, 9],
        z: [-6, 5.4],
        height: hill,
        where: (_x, z) => (z < 4.6 ? 0.9 : 0),
        size: 0.3,
        dark: '#24372f',
        light: '#6d8567',
        seed: 3,
      }),
    )
    for (let i = 0; i < 64; i++) {
      const row = i % 3
      const x = lerp(-26, 26, (i + hash01(i, 1) * 0.8) / 64)
      const z = -10 - row * 7 - hash01(i, 2) * 5
      // Leave a window for the moon.
      if (Math.abs(x + 1.2 - (z + 10) * 0.12) < 3.4 - row * 0.5) continue
      const h = lerp(7, 13.5, hash01(i, 3))
      render.add(place(pine(h, i, '#16232c', '#2b3f49'), x, hill(x, z) - 0.3, z))
    }
    // Fireflies.
    const n = 70
    const spots = new Float32Array(n * 3)
    const phase = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const x = lerp(-6, 6, hash01(i, 11))
      const z = lerp(-7, 2.6, hash01(i, 12))
      spots.set([x, hill(x, z) + lerp(0.25, 2.3, hash01(i, 13) ** 1.6), z], i * 3)
      phase[i] = hash01(i, 14) * 6.28
    }
    const glow = new THREE.MeshBasicNodeMaterial()
    const t = render.environment.u.time
    const own = attribute('phase', 'float')
    const pulse = sin(t.mul(1.7).add(own.mul(3)))
      .mul(0.5)
      .add(0.5)
    const light = mix(color('#ffd36b'), color('#c8ff7a'), smoothstep(2, 4, own)).mul(pulse.mul(1.1).add(0.15))
    glow.colorNode = light
    ;(glow as any).emissiveNode = light
    glow.positionNode = moving(
      positionLocal
        .mul(pulse.mul(0.4).add(0.6))
        .add(attribute('spot', 'vec3'))
        .add(vec3(sin(t.mul(0.6).add(own)), sin(t.mul(0.43).add(own.mul(1.7))), sin(t.mul(0.5).add(own.mul(2.3)))).mul(0.22)),
    )
    const bug = new THREE.InstancedBufferGeometry()
    const ball = new THREE.IcosahedronGeometry(0.017, 1)
    bug.setAttribute('position', ball.attributes.position)
    bug.setAttribute('normal', ball.attributes.normal)
    bug.setAttribute('spot', new THREE.InstancedBufferAttribute(spots, 3))
    bug.setAttribute('phase', new THREE.InstancedBufferAttribute(phase, 1))
    bug.instanceCount = n
    const swarm = new THREE.Mesh(bug, glow)
    swarm.frustumCulled = false
    render.add(swarm)
    const env = render.environment
    env.sunDirection.set(0.3, -0.7, 0.5).normalize()
    env.moonDirection.set(-0.17, 0.335, -1).normalize()
    env.moonPhase = 1
    Object.assign(env.clouds, { cover: 0.24, density: 0.8, cirrus: 0.7 })
    Object.assign(env.fog, { density: 0.013, height: 5.5, shafts: 1.1 })
    env.exposureBias = 0.15
    env.rebuildSky()
    look([1.5, 1.15, 5.1], [-0.12, 2.18, -1.6], 40)
  },
})
