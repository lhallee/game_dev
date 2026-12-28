import type { Sdf } from '@gf/anim/model/sdf'
import { hash01, hypot, lerp, Rng } from '@gf/core'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import { attribute, mix, positionLocal, positionWorld, smoothstep, vec2, vec3 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { hare } from './lib/animals.ts'
import { candle, candlelight } from './lib/candle.ts'
import { carve } from './lib/carve.ts'
import { color, pine, place, rolling } from './lib/props.ts'

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

function jade(): SurfaceMaterial {
  const m = new SurfaceMaterial({ roughness: 0.2, traits: { scatter: vec3(0.42, 0.98, 0.6), scatterDepth: 0.055, rim: 0.5 } })
  const p = positionLocal
  const broad = noiseAt(p.xy.add(p.z.mul(0.7)).mul(1.9))
  const veins = noiseAt(
    p.xy
      .add(vec2(p.z.mul(1.3), p.z.negate()))
      .mul(3.4)
      .add(broad.xy.mul(0.7)),
  )
  m.colorNode = mix(mix(color('#0f4a38'), color('#2f8a63'), broad.x), color('#9fd8b4'), smoothstep(0.55, 0.85, veins.y).mul(0.4))
  m.roughnessNode = veins.x.mul(0.14).add(0.13)
  return m
}

/** A leafy twig. The light comes through every leaf. */
function branch(seed: number, length: number): THREE.Group {
  const g = new THREE.Group()
  const rng = new Rng(seed)
  const wood = new SurfaceMaterial({ color: '#3b2b24', roughness: 0.9 })
  const at = (t: number) => v(t * length, Math.sin(t * 2.2) * 0.12 - t * t * 0.25, Math.sin(t * 3.7) * 0.06)
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map(at)), 24, 0.009, 7), wood))
  const pos: number[] = []
  const uv: number[] = []
  const tone: number[] = []
  // Five pointed lobes, folded a little along the middle.
  const lobes = [
    [0, 1],
    [0.62, 0.86],
    [1.25, 0.6],
  ]
  const outline: [number, number][] = [[0, -0.12]]
  for (const [a, r] of [...lobes].reverse())
    outline.push([Math.sin(a - 0.26) * r * 0.52, Math.cos(a - 0.26) * r * 0.52], [Math.sin(a) * r, Math.cos(a) * r])
  const half = outline
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const p = v(0, 0, 0)
  for (let i = 0; i < 74; i++) {
    const t = lerp(0.12, 1, i / 73)
    const s = rng.range(0.045, 0.085)
    p.copy(at(t)).add(v(rng.range(-0.05, 0.05), rng.range(-0.13, 0.02), rng.range(-0.11, 0.11)))
    q.setFromEuler(new THREE.Euler(rng.range(-0.5, 0.5) + Math.PI, rng.range(-0.7, 0.7), rng.range(-0.9, 0.9)))
    m.compose(p, q, v(s, s, s))
    const c = rng.float()
    for (const side of [-1, 1])
      for (let k = 1; k < half.length; k++) {
        const tri = [
          [0, 0, 0],
          [half[k - 1][0] * side, half[k - 1][1], Math.abs(half[k - 1][0]) * 0.3],
          [half[k][0] * side, half[k][1], Math.abs(half[k][0]) * 0.3],
        ]
        for (const w of tri) {
          pos.push(...v(w[0], w[1], w[2]).applyMatrix4(m).toArray())
          uv.push(w[0], w[1])
          tone.push(c)
        }
      }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 1))
  geo.computeVertexNormals()
  const tone1 = attribute('tone', 'float')
  const leafColor = mix(color('#a8281a'), color('#d9701f'), tone1)
  const leaf = new SurfaceMaterial({ side: THREE.DoubleSide, roughness: 0.5, traits: { translucency: leafColor.mul(1.5), rim: 0.2 } })
  leaf.colorNode = leafColor.mul(0.8)
  const leaves = new THREE.Mesh(geo, leaf)
  leaves.castShadow = true
  g.add(leaves)
  return g
}

export default demo({
  title: 'Subsurface scattering',
  about: 'Light enters jade, wax, snow, and leaves, wanders, and comes out glowing where they are thin.',
  techniques: ['subsurface-scattering'],
  setup({ render, look }) {
    const snow = new SurfaceMaterial({ roughness: 0.62, traits: { scatter: vec3(0.35, 0.55, 0.95), scatterDepth: 0.12, rim: 0 } })
    const grain = noiseAt(positionWorld.xz.mul(0.9))
    snow.colorNode = mix(color('#dfe8f6'), color('#f8fbff'), grain.x)
    const stone = new SurfaceMaterial({ roughness: 0.86, traits: { rim: 0.2 } })
    const pits = noiseAt(positionWorld.xy.add(positionWorld.z).mul(1.6))
    stone.colorNode = mix(color('#34343f'), color('#5f5f68'), pits.x)
    // Ground, with drifts that climb toward the back.
    const drift = (x: number, z: number) => rolling(x * 3, z * 3, 7, 3) * 0.16 + Math.max(0, -z - 1.2) * 0.12 - 0.2
    const ground = new THREE.PlaneGeometry(40, 40, 160, 160).rotateX(-Math.PI / 2)
    const gp = ground.attributes.position
    for (let i = 0; i < gp.count; i++) gp.setY(i, drift(gp.getX(i), gp.getZ(i)))
    ground.computeVertexNormals()
    const field = new THREE.Mesh(ground, snow)
    field.receiveShadow = true
    render.add(field)
    // Old steps with a round plinth, and snow lying on what faces up.
    const slab = (w: number, h: number, d: number, x: number, y: number, z: number, turn = 0) => {
      const round: Sdf = (px, py, pz) => {
        const qx = Math.max(0, Math.abs(px) - w / 2 + 0.03)
        const qy = Math.max(0, Math.abs(py - h / 2) - h / 2 + 0.03)
        const qz = Math.max(0, Math.abs(pz) - d / 2 + 0.03)
        const chip = Math.sin(px * 31 + pz * 17) * Math.sin(px * 13 - pz * 29 + py * 21)
        return hypot(qx, qy, qz) - 0.03 + chip * 0.0025
      }
      const o = new THREE.Mesh(carve(round, [w / 2 + 0.05, h + 0.05, d / 2 + 0.05], 0.018), stone)
      o.castShadow = o.receiveShadow = true
      render.add(place(o, x, y, z, 1, turn))
    }
    slab(2.6, 0.2, 1.7, 0, -0.18, -0.1)
    slab(1.72, 0.18, 1.12, 0.02, 0.02, -0.16, 0.02)
    const plinth = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          [0, 0],
          [0.33, 0],
          [0.335, 0.03],
          [0.285, 0.055],
          [0.262, 0.12],
          [0.27, 0.19],
          [0.315, 0.225],
          [0.32, 0.255],
          [0.3, 0.265],
          [0, 0.265],
        ].map(([x, y]) => new THREE.Vector2(x, y)),
        72,
      ),
      stone,
    )
    plinth.castShadow = plinth.receiveShadow = true
    render.add(place(plinth, 0.02, 0.2, -0.16))
    const figure = new THREE.Mesh(hare(), jade())
    figure.castShadow = figure.receiveShadow = true
    render.add(place(figure, 0.03, 0.462, -0.16, 1, 0.5))
    candlelight.value = 0.35
    const spots: [number, number, number, number, number][] = [
      [-0.62, 0.2, 0.18, 0.21, 0.036],
      [-0.49, 0.2, 0.3, 0.13, 0.042],
      [0.63, 0.2, 0.1, 0.27, 0.034],
      [0.5, 0.2, 0.29, 0.1, 0.04],
      [0.74, 0.2, 0.26, 0.16, 0.036],
      [-0.86, 0.02, 0.5, 0.15, 0.045],
      [1.0, 0.02, 0.48, 0.12, 0.044],
    ]
    spots.forEach(([x, y, z, h, r], i) => {
      render.add(place(candle(h, r, i + 3), x, y, z))
      if (i > 3) return
      const l = new THREE.PointLight('#ff9a48', 0.12, 1.6, 2)
      l.position.set(x, y + h + 0.05, z)
      render.add(l)
    })
    for (const [x, y, z, s, turn, seed] of [
      [-1.12, 1.24, -0.35, 0.8, 0.15, 4],
      [1.02, 1.3, -0.7, 0.8, Math.PI + 0.25, 9],
    ])
      render.add(place(branch(seed, 0.95), x, y, z, s, turn))
    // A dark forest, open where the sun stands.
    for (let i = 0; i < 46; i++) {
      const near = i % 2
      const x = lerp(-15, 15, (i + hash01(i, 4) * 0.9) / 46)
      const z = -8.5 - near * 4 - hash01(i, 3) * 4
      if (Math.abs(x / z - 0.17) < 0.12) continue
      const h = lerp(4.2, 8, hash01(i, 2))
      render.add(place(pine(h, i, '#14232a', '#8295a8'), x, drift(x, z) - 0.2, z))
    }
    const env = render.environment
    env.sunDirection.set(-0.155, 0.132, -1).normalize()
    Object.assign(env.clouds, { cover: 0.3, density: 0.8, cirrus: 0.8 })
    Object.assign(env.fog, { density: 0.006, height: 7, shafts: 0.5 })
    env.exposureBias = -0.75
    env.rebuildSky()
    // Low enough that the body hides the sun. Only the thin ears stand in its light.
    look([0.3, 0.46, 1.66], [0.01, 0.72, -0.16], 35)
  },
})
