import { clamp, hash01, lerp, smoothstep as step01 } from '@gf/core'
import { noiseAt, noiseAtCpu, SurfaceMaterial } from '@gf/render'
import { attribute, mix, type N, positionLocal, positionWorld, sin, smoothstep, vec3 } from '@gf/render/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { color, land, meadow, moving, pine, place, rock, stoneMaterial, traveler } from './lib/props.ts'

/** The ledge we stand on, in meters above the valley floor. */
const LEDGE = 330

const ridged = (x: number, z: number, scale: number, seed: number, octaves = 5) => {
  let sum = 0
  let weight = 1
  for (let o = 0, w = 0.62, s = scale; o < octaves; o++, w *= 0.4, s *= 0.44) {
    const n = 1 - Math.abs(noiseAtCpu(x / s + seed * 0.37 + o * 0.19, z / s + seed * 0.71 + o * 0.43, o % 2 ? 1 : 0) * 2 - 1) * 1.55
    const r = clamp(n, 0, 1) ** 1.6
    sum += r * w * weight
    weight = clamp(r * 1.5, 0.2, 1)
  }
  return sum
}

const riverAt = (z: number) => 380 * Math.sin(z / 2300 + 0.4) + 140 * Math.sin(z / 830)

/** The summits that close the valley: where each stands, how high it is, and how wide. */
const SUMMITS = [
  [-14500, 0.8, 5200],
  [-9100, 0.66, 3900],
  [-4700, 0.98, 4600],
  [-1500, 0.62, 2700],
  [2300, 0.86, 3900],
  [6900, 0.68, 3800],
  [12600, 1.02, 5600],
]

/** A valley whose spurs reach in from both sides by turns, each taller than the last, up to a wall of snow. */
function valley(x: number, z: number): number {
  const off = x - riverAt(z)
  const wide = Math.abs(off)
  let spur = 0
  for (let i = 0; i < 8; i++) {
    const q = (i % 2 ? 1 : -1) * off
    if (q < -500) continue
    const line = -1700 - i * 1500 + q * 0.12 + 240 * Math.sin(q / 1100 + i * 2.1)
    const k = (z - line) / (390 + i * 70)
    if (Math.abs(k) > 3) continue
    // Each spur is a broken row of summits that falls toward the river.
    const rise = step01(-260, 2300 + i * 260, q)
    const peaks = 0.72 + 0.5 * Math.sin(q / (430 + i * 60) + i * 1.7) * step01(300, 1200, q)
    spur = Math.max(spur, (260 + i * 215) * rise ** 0.75 * peaks * Math.exp(-k * k))
  }
  const sides = step01(1500, 5200, wide) * (300 + Math.max(0, -z) * 0.07)
  let h = Math.max(spur, sides) + Math.min(spur, sides) * 0.25
  h += ridged(x, z, 4300, 3) * (h * 0.55 + 45 * step01(150, 900, wide))
  if (z < -11000) {
    let top = 0.3
    for (const [at, high, broad] of SUMMITS) top = Math.max(top, high * (1 - Math.abs(x - at) / broad) + 0.05)
    h = Math.max(h, 4100 * top * step01(-11500, -17500, z) * (0.74 + ridged(x, z, 9000, 9, 4) * 0.55))
  }
  return h + (noiseAtCpu(x / 900, z / 900, 0) - 0.5) * 14 * step01(60, 260, wide) - 9 * step01(120, 30, wide)
}

/** Rings that grow with distance, so a stone's throw and the horizon get the same detail on screen. */
function terrain(): THREE.Mesh {
  const around = 760
  const out = 330
  const near = 160
  const far = 21000
  const pos = new Float32Array((around + 1) * (out + 1) * 3)
  const index: number[] = []
  for (let i = 0; i <= out; i++)
    for (let j = 0; j <= around; j++) {
      const r = near * (far / near) ** (i / out)
      const a = Math.PI + (j / around - 0.5) * 2.5
      const x = Math.sin(a) * r
      const z = Math.cos(a) * r
      const k = i * (around + 1) + j
      pos.set([x, valley(x, z), z], k * 3)
      if (i < out && j < around) index.push(k, k + 1, k + around + 1, k + 1, k + around + 2, k + around + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  const n = g.attributes.normal
  if (n.getY(around * 40) < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]]
    g.setIndex(index)
    g.computeVertexNormals()
  }
  const slope = Float32Array.from({ length: n.count }, (_, i) => 1 - g.attributes.normal.getY(i))
  g.setAttribute('slope', new THREE.BufferAttribute(slope, 1))
  const m = new SurfaceMaterial({ roughness: 0.95, traits: { rim: 0, wrap: 0.1 } })
  const at = positionWorld
  const broad = noiseAt(at.xz.div(3100))
  const mid = noiseAt(at.xz.div(420))
  const small = noiseAt(at.xz.div(95))
  const steep = attribute('slope', 'float').add(mid.x.sub(0.5).mul(0.14))
  const woods = mix(color('#1e3a2b'), color('#3a5a37'), small.x)
  const grass = mix(color('#6e8a43'), color('#9aa65a'), mid.y)
  const stone = mix(color('#5b5a5e'), color('#8b8580'), small.y)
  const height = at.y.add(broad.x.sub(0.5).mul(420))
  let c = mix(
    grass,
    woods,
    smoothstep(0.4, 0.55, broad.y.mul(0.5).add(mid.x.mul(0.5)).add(steep.mul(0.5))).mul(smoothstep(1500, 1150, height)),
  )
  c = mix(c, stone, smoothstep(0.3, 0.44, steep.add(smoothstep(1100, 1700, height).mul(0.16))))
  c = mix(c, color('#f2f5fb'), smoothstep(1500, 1950, height.add(small.x.mul(180))).mul(smoothstep(0.62, 0.4, steep)))
  m.colorNode = c
  const mesh = new THREE.Mesh(g, m)
  mesh.receiveShadow = true
  mesh.castShadow = true
  return mesh
}

/** Forests on the nearer slopes, which give the eye something of known size. */
function forest(): THREE.InstancedMesh {
  const tiers = [0, 1, 2].map((i) => new THREE.ConeGeometry(0.21 - i * 0.05, 0.46, 7, 1, true).translate(0, 0.32 + i * 0.24, 0))
  const m = new SurfaceMaterial({ roughness: 0.95, traits: { rim: 0.2, wrap: 0.2 } })
  m.colorNode = mix(
    color('#142a22'),
    color('#406041'),
    smoothstep(0.15, 1, positionLocal.y.add(noiseAt(positionWorld.xz.div(140)).x.sub(0.5))),
  )
  const COUNT = 7000
  const mesh = new THREE.InstancedMesh(mergeGeometries(tiers) as THREE.BufferGeometry, m, COUNT)
  const mat = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  let k = 0
  for (let i = 0; k < COUNT && i < COUNT * 12; i++) {
    const r = lerp(420, 4300, hash01(i, 1) ** 1.5)
    const a = Math.PI + (hash01(i, 2) - 0.5) * 1.9
    const x = Math.sin(a) * r
    const z = Math.cos(a) * r
    if (noiseAtCpu(x / 620, z / 620, 1) < 0.46 || Math.abs(x - riverAt(z)) < 110) continue
    const y = valley(x, z)
    if (y > 900) continue
    const h = lerp(17, 34, hash01(i, 3))
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash01(i, 4) * 6)
    mesh.setMatrixAt(k++, mat.compose(new THREE.Vector3(x, y - 2, z), q, new THREE.Vector3(h, h, h)))
  }
  mesh.count = k
  mesh.frustumCulled = false
  return mesh
}

/** Pass `&off` to see the same valley with no air in it. */
export default demo({
  title: 'Atmospheric perspective',
  about: 'Air has a color. Each ridge farther away is paler and bluer, and that is how the eye measures a landscape.',
  techniques: ['atmospheric-perspective', 'atmospheric-scattering'],
  setup({ render, look }) {
    render.add(terrain(), forest())
    const water = new SurfaceMaterial({ color: '#33505c', roughness: 0.12, traits: { rim: 0 } })
    const river = new THREE.Mesh(new THREE.PlaneGeometry(9000, 26000).rotateX(-Math.PI / 2), water)
    river.position.set(0, -2.5, -13000)
    render.add(river)
    // The ledge: a tongue of rock and grass with a long drop beyond it.
    const ledge = (x: number, z: number) => {
      const edge = z + 8.2 - Math.abs(x + 1.2) ** 1.75 * 0.22 + (noiseAtCpu(x / 14, z / 14, 1) - 0.5) * 3.2
      const drop = clamp(-edge, 0, 40)
      return LEDGE + (noiseAtCpu(x / 16, z / 16, 0) - 0.5) * 1.5 - 0.05 * Math.max(0, z) - drop * 1.7 - Math.min(1, drop) * 0.6
    }
    render.add(land({ size: 90, segments: 260, height: ledge, grass: '#5f7a3a', dry: '#9a9350', rock: '#6d6a68' }))
    render.add(
      meadow({
        count: 7000,
        x: [-9, 11],
        z: [-8, 4.5],
        height: ledge,
        where: (x, z) => (ledge(x, z) > LEDGE - 0.9 ? 0.75 : 0),
        size: 0.34,
        dark: '#50692f',
        light: '#c2bd6d',
        seed: 8,
      }),
    )
    const gray = stoneMaterial('#8a8684', '#69793f')
    for (const [x, z, s] of [
      [-3.7, -5.6, 0.75],
      [-0.2, -6.2, 0.5],
      [2.3, -3.6, 0.95],
      [3.4, -2.8, 0.55],
      [-4.7, -3.7, 0.5],
    ])
      render.add(place(rock(s, x * 7 + 40, gray), x, ledge(x, z) - s * 0.2, z))
    render.add(place(traveler('#a8402f', '#efe0c0'), -1.75, ledge(-1.75, -6.1) - 0.02, -6.1, 1, 0.15))
    // A signal cairn with a strip of cloth in the wind.
    const cloth = new SurfaceMaterial({ side: THREE.DoubleSide, roughness: 0.85, traits: { rim: 0.4, translucency: color('#e8b04a') } })
    cloth.colorNode = color('#e3a33c')
    const s = positionLocal.x
    const wave = (t: N) =>
      positionLocal.add(
        vec3(
          0,
          sin(s.mul(4.2).sub(t.mul(5)))
            .mul(s)
            .mul(0.055)
            .sub(s.mul(s).mul(0.09)),
          sin(s.mul(5.1).sub(t.mul(6.2)))
            .mul(s)
            .mul(0.12),
        ),
      )
    const t = render.environment.u.time
    cloth.positionNode = moving(wave(t), wave(t.sub(1 / 60)))
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.26, 40, 3).translate(0.675, 0, 0), cloth)
    flag.castShadow = true
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.034, 3.1, 9), new SurfaceMaterial({ color: '#5a4632', roughness: 0.9 }))
    pole.castShadow = true
    const base = ledge(2.35, -3.6)
    render.add(place(pole, 2.42, base + 1.75, -3.62), place(flag, 2.44, base + 3.05, -3.62, 1, 0.25))
    render.add(place(pine(5.4, 4, '#1d3427', '#58743f'), 5.3, ledge(5.3, -2.2) - 0.2, -2.2))
    render.add(place(pine(3.6, 9, '#1d3427', '#58743f'), 6.7, ledge(6.7, -3.5) - 0.3, -3.5))
    const env = render.environment
    env.altitude = LEDGE
    env.sunDirection.set(-0.78, 0.36, -0.62).normalize()
    Object.assign(env.clouds, { cover: 0.34, density: 0.9, cirrus: 0.8, height: 3300, scale: 4200 })
    const off = new URLSearchParams(location.search).has('off')
    Object.assign(env.fog, { density: off ? 0 : 0.000165, height: 760, base: 0 })
    env.exposureBias = -0.1
    env.rebuildSky()
    look([0.55, LEDGE + 2.45, 1.7], [-0.25, LEDGE + 1.2, -14], 46)
  },
})
