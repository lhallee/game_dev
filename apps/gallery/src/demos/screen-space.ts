import { hash01, lerp } from '@gf/core'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import {
  abs,
  cameraViewMatrix,
  floor,
  fract,
  max,
  mix,
  mod,
  type N,
  normalize,
  positionWorld,
  smoothstep,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { house } from './lib/house.ts'
import { color, place, traveler } from './lib/props.ts'

/** Rounded stones in staggered rows, with rain standing in the low places. */
function cobbles(): SurfaceMaterial {
  const m = new SurfaceMaterial({ traits: { rim: 0 } })
  const at = positionWorld.xz.div(vec2(0.3, 0.22))
  // Height of the stones at a point. The gaps between them are low.
  const height = (p: N): N => {
    const row = floor(p.y)
    const q = vec2(p.x.add(mod(row, 2).mul(0.5)).add(noiseAt(vec2(row.mul(0.137), 0.5), 0).x.mul(0.6)), p.y)
    const f = abs(fract(q).sub(0.5)).mul(2)
    const edge = max(f.x.mul(f.x).mul(f.x), f.y.mul(f.y).mul(f.y))
    const each = noiseAt(floor(q).mul(vec2(0.0713, 0.0391)), 0).w
    return smoothstep(1, 0.35, edge).mul(each.mul(0.35).add(0.65))
  }
  const e = 0.05
  const h = height(at)
  const pool = smoothstep(0.43, 0.62, noiseAt(positionWorld.xz.div(6.5)).x.add(noiseAt(positionWorld.xz.div(1.9)).y.sub(0.5).mul(0.22)))
  const under = smoothstep(0.25, 0.7, pool.add(h.oneMinus().mul(0.35)))
  const slope = vec2(height(at.add(vec2(e, 0))).sub(h), height(at.add(vec2(0, e))).sub(h))
    .mul(1.15)
    .mul(under.oneMinus())
  const wave = noiseAt(positionWorld.xz.div(0.9)).xy.sub(0.5).mul(0.02)
  m.normalNode = normalize(
    cameraViewMatrix.mul(vec4(normalize(vec3(slope.x.negate().add(wave.x), 1, slope.y.negate().add(wave.y))), 0)).xyz,
  )
  const tone = noiseAt(positionWorld.xz.div(1.3)).y
  m.colorNode = mix(color('#4b4743'), color('#6c6259'), tone).mul(h.mul(0.6).add(0.4)).mul(under.mul(-0.45).add(1))
  m.roughnessNode = mix(mix(0.42, 0.26, h), 0.045, under)
  return m
}

/** Pass `&view=reflection` or `&view=ao` to see each effect alone, or `&off` for the street without them. */
export default demo({
  title: 'Screen-space effects',
  about: 'Wet stones pick up every lit window, and corners gather shade, all worked out from the finished picture alone.',
  techniques: ['screen-space', 'ambient-occlusion'],
  setup({ render, look }) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 90).rotateX(-Math.PI / 2), cobbles())
    ground.position.z = -30
    ground.receiveShadow = true
    render.add(ground)
    const plasters = ['#c9b08a', '#a98f78', '#b8a58e', '#8f9a8c', '#c59a76', '#a79f98']
    for (const side of [-1, 1]) {
      let z = 4
      for (let i = 0; i < 9; i++) {
        const w = lerp(3.6, 5.6, hash01(i, side + 5))
        z -= w / 2
        const bend = -((z / 26) ** 2) * 2.2
        const h = house({
          w: w - 0.06,
          d: 4,
          floors: hash01(i, side + 9) < 0.45 ? 2 : 3,
          plaster: plasters[(i * 2 + (side + 1)) % 6],
          seed: i * 13 + side,
        })
        render.add(place(h, side * 5.05 + bend, 0, z, 1, -side * (Math.PI / 2) + (z / 26) * 0.17))
        z -= w / 2
      }
    }
    // A church closes the view.
    const far = new SurfaceMaterial({ color: '#5d6478', roughness: 0.9 })
    for (const [geo, y] of [
      [new THREE.BoxGeometry(5, 22, 5), 11],
      [new THREE.ConeGeometry(4.1, 13, 4).rotateY(Math.PI / 4), 28.5],
    ] as const) {
      const m = new THREE.Mesh(geo, far)
      m.position.set(-5.2, y, -56)
      render.add(m)
    }
    const iron = new SurfaceMaterial({ color: '#17181c', roughness: 0.4, metalness: 0.7, traits: { rim: 0.2 } })
    const flame = new THREE.MeshBasicNodeMaterial()
    const hot = color('#ffb35e').mul(1.6)
    flame.colorNode = hot
    ;(flame as any).emissiveNode = hot
    for (const [x, z] of [
      [2.35, -3.2],
      [-2.7, -10.5],
      [1.35, -19],
      [-4.4, -28],
    ]) {
      const s = Math.sign(x)
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.075, 3.1, 12), iron)
      post.position.set(x, 1.55, z)
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.05), iron)
      arm.position.set(x - s * 0.22, 3.05, z)
      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.09, 0.3, 6, 1, true), iron)
      cage.position.set(x - s * 0.42, 2.82, z)
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.16, 6), iron)
      cap.position.set(x - s * 0.42, 3.03, z)
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), flame)
      bulb.position.copy(cage.position)
      const light = new THREE.PointLight('#ffa552', 1.7, 14, 1.9)
      light.position.copy(cage.position).y -= 0.12
      render.add(post, arm, cage, cap, bulb, light)
      render.addGlow(light, { strength: 0.1 })
    }
    render.add(place(traveler('#7e2f33'), -0.75, 0, -6.6, 1, 0.12))
    const env = render.environment
    env.sunDirection.set(0.3, -0.6, 0.4).normalize()
    env.moonDirection.set(-0.36, 0.42, -0.83).normalize()
    Object.assign(env.clouds, { cover: 0.52, density: 1.2, cirrus: 0.6 })
    Object.assign(env.fog, { density: 0.005, height: 14, shafts: 0.6 })
    env.exposureBias = -0.15
    env.rebuildSky()
    if (new URLSearchParams(location.search).has('off')) {
      if (render.pipeline.reflections) render.pipeline.reflections.strength.value = 0
      render.pipeline.grade.aoStrength.value = 0
    }
    look([0.35, 1.2, 2.6], [-0.75, 1.95, -12], 56)
  },
})
