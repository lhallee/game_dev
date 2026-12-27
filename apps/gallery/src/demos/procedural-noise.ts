import { clamp, hash01, lerp, Rng, smoothstep as step01 } from '@gf/core'
import { noiseAt, noiseAtCpu, SurfaceMaterial } from '@gf/render'
import {
  abs,
  atan,
  attribute,
  cameraViewMatrix,
  exp,
  length,
  mix,
  mx_worley_noise_vec2,
  type N,
  normalize,
  normalWorld,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  uv,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { color, land, moving, place, rock, traveler } from './lib/props.ts'

const PEAK = { x: 8, z: -92, height: 47, radius: 60 }

/** Middle of the lava river at a distance down the slope. */
const river = (z: number) => 2.2 + 3.6 * Math.sin(z * 0.105 + 0.5) + Math.max(0, -z - 20) * 0.085
const riverNode = (z: N): N => sin(z.mul(0.105).add(0.5)).mul(3.6).add(2.2).add(z.negate().sub(20).max(0).mul(0.085))
const width = (z: number) => 1.25 + Math.max(0, -z) * 0.022

const ridge = (x: number, y: number) => 1 - Math.abs(noiseAtCpu(x, y, 0) * 2 - 1)

function ground(x: number, z: number): number {
  const dx = x - PEAK.x
  const dz = z - PEAK.z
  const r = Math.hypot(dx, dz)
  const a = Math.atan2(dz, dx) / (Math.PI * 2)
  const k = clamp(1 - r / PEAK.radius, 0, 1)
  // Rain cuts gullies that run straight down the cone.
  const gully = ridge(a * 3 + 0.2, r / 260) * 0.65 + ridge(a * 7, r / 180 + 0.3) * 0.35
  let h = PEAK.height * k ** 1.75 * (0.8 + gully * 0.3)
  h -= Math.max(0, 1 - r / 6.4) * 13
  const hills = step01(-34, -70, z) * step01(14, 60, Math.abs(x - 6)) * (ridge(x / 150, z / 150) ** 2 * 17 + 3)
  h = Math.max(h, hills)
  const off = Math.abs(x - river(z)) - width(z)
  const plain = (noiseAtCpu(x / 26, z / 26, 0) - 0.45) * 1.7 * step01(0, 4, off) + step01(2.2, 0.2, off) * step01(-0.3, 0.5, off) * 0.24
  return h + plain - step01(0.35, -0.5, off) * 0.5
}

/** Black, red, orange, then nearly white, the way hot rock glows. */
const heat = (t: N): N =>
  mix(vec3(0), color('#7a0c04'), smoothstep(0.02, 0.3, t))
    .add(mix(vec3(0), color('#ff5a10'), smoothstep(0.25, 0.65, t)))
    .add(mix(vec3(0), color('#ffd07a'), smoothstep(0.6, 1, t)).mul(1.2))

function lava(): SurfaceMaterial {
  const m = new SurfaceMaterial({ roughness: 0.75, traits: { rim: 0 } })
  const u = (sceneTime as { value: N }).value
  const p = positionWorld.xz
  const drift = vec2(p.x.sub(riverNode(p.y)), p.y.sub(u.mul(0.35)))
  const bend = noiseAt(drift.div(9)).xy.sub(0.5).mul(2.6)
  const f = mx_worley_noise_vec2(drift.add(bend).div(vec2(0.95, 1.5)))
  const gap = f.y.sub(f.x)
  const wave = noiseAt(drift.add(bend.mul(1.6)).div(5.5)).x
  // Hot at the seams between plates of crust, and hotter where the current is fast.
  const t = smoothstep(0.34, 0.02, gap)
    .mul(0.72)
    .add(smoothstep(0.42, 0.75, wave).mul(0.62))
    .add(0.1)
  m.colorNode = color('#14100f')
  m.emissiveNode = heat(t.clamp(0, 1)).mul(0.62)
  return m
}
const sceneTime: { value: N } = { value: null }

/** The plain: cooled crust split into plates. Cracks near the river still glow. */
function crust(): SurfaceMaterial {
  const m = new SurfaceMaterial({ traits: { rim: 0.1 } })
  const p = positionWorld.xz
  const bend = noiseAt(p.div(7)).xy.sub(0.5).mul(1.5)
  const at = p.add(bend).div(1.15)
  const f = mx_worley_noise_vec2(at)
  const gap = f.y.sub(f.x)
  const e = 0.05
  const level = (q: N): N => {
    const g = mx_worley_noise_vec2(q)
    return smoothstep(0, 0.22, g.y.sub(g.x))
  }
  const near = exp(
    length(positionWorld.sub(vec3(0, 0, 6)))
      .div(26)
      .negate(),
  )
  const h = level(at)
  const slope = vec2(level(at.add(vec2(e, 0))).sub(h), level(at.add(vec2(0, e))).sub(h))
    .mul(1.5)
    .mul(near)
  const grit = noiseAt(p.div(1.7))
    .xy.sub(0.5)
    .mul(0.7)
    .add(noiseAt(p.div(0.43)).zy.sub(0.5).mul(0.5).mul(near))
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(normalize(normalWorld.sub(vec3(slope.x.add(grit.x), 0, slope.y.add(grit.y)))), 0)).xyz)
  const ash = noiseAt(p.div(17)).x
  m.colorNode = mix(mix(color('#1d1b21'), color('#46404a'), ash), color('#0c0a0c'), smoothstep(0.12, 0, gap))
  m.roughnessNode = mix(0.62, 0.95, ash)
  const bank = abs(p.x.sub(riverNode(p.y))).sub(1.3)
  const warmth = exp(bank.div(1.7).negate()).add(smoothstep(0.6, 0.8, noiseAt(p.div(31)).y).mul(0.35))
  let glow = heat(smoothstep(0.1, 0.0, gap).mul(warmth).clamp(0, 1)).mul(0.5)
  // Streams that run down the cone, following the gullies.
  const from = positionWorld.xz.sub(vec2(PEAK.x, PEAK.z))
  const a = atan(from.y, from.x).div(Math.PI * 2)
  const r = length(from)
  const run = noiseAt(vec2(a.mul(5), r.div(330))).x.add(
    noiseAt(vec2(a.mul(17), r.div(120)))
      .y.sub(0.5)
      .mul(0.28),
  )
  const high = positionWorld.y
  glow = glow.add(
    heat(
      smoothstep(0.63, 0.75, run)
        .mul(smoothstep(4, 30, high))
        .add(smoothstep(8.5, 6, r).mul(1.2))
        .clamp(0, 1),
    ).mul(0.5),
  )
  m.emissiveNode = glow
  return m
}

/** Smoke that rises from the crater and leans with the wind: noise shaped by noise. */
function plume(): THREE.Mesh {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
  const t = sceneTime.value as N
  const y = uv().y
  const big = noiseAt(vec2(uv().x.mul(0.62), y.mul(0.8).sub(t.mul(0.006)))).x
  const p = vec2(uv().x.mul(1.7).add(big.mul(0.5)), y.mul(2.1).sub(t.mul(0.013)))
  const puff = noiseAt(p)
    .x.mul(0.6)
    .add(noiseAt(p.mul(2.3).add(big)).y.mul(0.28))
    .add(big.mul(0.3))
  const lean = y.pow(1.35).mul(0.36).add(0.27)
  const d = abs(uv().x.sub(lean).add(big.sub(0.5).mul(0.12).mul(y))).div(y.mul(0.27).add(0.035))
  const body = smoothstep(1.15, 0.15, d.add(puff.oneMinus().sub(0.4).mul(1.5)))
  m.opacityNode = body
    .mul(smoothstep(1, 0.55, y))
    .mul(smoothstep(0, 0.05, y))
    .mul(0.94)
  // Lit from below by the crater, and from behind by the last of the day.
  const under = smoothstep(0.42, 0, y)
    .mul(smoothstep(0.75, 0.35, puff))
    .mul(1.1)
    .add(exp(y.mul(-11)).mul(1.4))
  const side = smoothstep(0.35, 0.8, puff)
  m.colorNode = mix(color('#1b1722'), color('#6e5668'), side).mul(0.1).add(color('#ff5a1c').mul(under).mul(0.16))
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(170, 118).translate(170 * (0.5 - 0.27), 59, 0), m)
  mesh.position.set(PEAK.x, PEAK.height * 0.74, PEAK.z)
  return mesh
}

type Field = (x: number, y: number) => number
/** Distances to the nearest and second nearest of a set of scattered points. */
const cells = (x: number, y: number): [number, number] => {
  let [a, b] = [9, 9]
  const [i, j] = [Math.floor(x), Math.floor(y)]
  for (let v = -1; v <= 1; v++)
    for (let u = -1; u <= 1; u++) {
      const [cx, cy] = [i + u, j + v]
      const d = Math.hypot(cx + hash01(cx, cy) - x, cy + hash01(cx + 57, cy + 31) - y)
      if (d < a) [a, b] = [d, a]
      else if (d < b) b = d
    }
  return [a, b]
}
const FIELDS: [string, Field][] = [
  ['layered', (x, y) => noiseAtCpu(x * 0.6, y * 0.6, 0) * 1.5 - 0.25],
  ['ridged', (x, y) => ridge(x * 0.6, y * 0.6) ** 2.2],
  ['cells', (x, y) => cells(x * 6, y * 6)[0]],
  [
    'cracks',
    (x, y) => {
      const [near, next] = cells(x * 6, y * 6)
      return (next - near) * 4
    },
  ],
  [
    'warped',
    (x, y) => ridge(x * 0.7 + noiseAtCpu(x * 0.9, y * 0.9, 1) * 0.6, y * 0.7 + noiseAtCpu(x * 0.9 + 0.4, y * 0.9, 0) * 0.6) ** 1.6,
  ],
]

function swatches() {
  const bar = document.createElement('div')
  bar.style.cssText =
    'position:absolute;left:50%;bottom:22px;transform:translateX(-50%);display:flex;gap:10px;font:500 11px/1 system-ui,sans-serif;color:#f6e9dc;letter-spacing:.04em;text-shadow:0 1px 3px #000'
  for (const [name, f] of FIELDS) {
    const c = document.createElement('canvas')
    c.width = c.height = 96
    c.style.cssText =
      'position:static;display:block;width:68px;height:68px;border-radius:7px;box-shadow:0 0 0 1px #ffffff40,0 4px 14px #0008;margin-bottom:6px'
    const g = c.getContext('2d')
    if (g) {
      const img = g.createImageData(96, 96)
      for (let i = 0; i < 96 * 96; i++) {
        const v = clamp(f((i % 96) / 96, Math.floor(i / 96) / 96), 0, 1) * 255
        img.data.set([v, v, v, 255], i * 4)
      }
      g.putImageData(img, 0, 0)
    }
    const box = document.createElement('div')
    box.style.textAlign = 'center'
    box.append(c, name)
    bar.append(box)
  }
  document.getElementById('ui')?.append(bar)
}

export default demo({
  title: 'Procedural noise',
  about: 'No pictures were used here. Five patterns make the mountain, the cracks, the lava, and the smoke.',
  techniques: ['procedural-noise'],
  setup({ render, look }) {
    sceneTime.value = render.environment.u.time
    const plain = land({ size: 260, segments: 420, height: ground })
    plain.material = crust()
    render.add(plain)
    // The river is a sheet just under its banks.
    const flow = new THREE.PlaneGeometry(1, 1, 14, 220).rotateX(-Math.PI / 2)
    const fp = flow.attributes.position
    for (let i = 0; i < fp.count; i++) {
      const z = lerp(12, -66, fp.getZ(i) + 0.5)
      const x = river(z) + fp.getX(i) * 2 * (width(z) + 0.75) * step01(-66, -44, z)
      fp.setXYZ(i, x, ground(river(z), z) + 0.17, z)
    }
    flow.computeVertexNormals()
    // Laid out from near to far, so its triangles start out facing down.
    if (flow.attributes.normal.getY(0) < 0) flow.setIndex([...(flow.index as THREE.BufferAttribute).array].reverse())
    flow.computeVertexNormals()
    render.add(new THREE.Mesh(flow, lava()), plume())
    // Basalt columns: the same cells as the cracks, grown upward.
    const stone = new SurfaceMaterial({ traits: { rim: 0.5 } })
    const tone = noiseAt(positionWorld.xz.div(1.9).add(positionWorld.y.div(3.7)))
    stone.colorNode = mix(color('#26242c'), color('#5d5762'), tone.x).mul(smoothstep(-0.6, 0.9, positionWorld.y).mul(0.5).add(0.5))
    stone.roughnessNode = tone.y.mul(0.3).add(0.5)
    const column = new THREE.CylinderGeometry(0.37, 0.385, 1, 6)
    const R = 0.4
    const spots: THREE.Matrix4[] = []
    const grow = (cx: number, cz: number, reach: number, tall: number, seed: number) => {
      for (let i = -9; i <= 9; i++)
        for (let j = -9; j <= 9; j++) {
          const x = (i + (j & 1) * 0.5) * R * Math.sqrt(3)
          const z = j * R * 1.5
          const d = Math.hypot(x, z) / reach
          if (d > 1) continue
          const h = Math.round((tall * (1 - d ** 1.6) * lerp(0.55, 1.12, hash01(i + seed, j)) + 0.1) * 5) / 5
          const y = ground(cx + x, cz + z) - 0.4
          spots.push(
            new THREE.Matrix4().compose(
              new THREE.Vector3(cx + x, y + h / 2, cz + z),
              new THREE.Quaternion(),
              new THREE.Vector3(1, h + 0.4, 1),
            ),
          )
        }
    }
    grow(-3.6, -1.2, 2.3, 1.7, 1)
    grow(-6.4, -4.4, 2.6, 3.1, 7)
    grow(8.6, -4.6, 2.7, 2.6, 4)
    grow(10.4, -8.5, 3, 4.1, 9)
    grow(-9.8, -13, 3.2, 3.6, 12)
    const causeway = new THREE.InstancedMesh(column, stone, spots.length)
    for (const [i, m] of spots.entries()) causeway.setMatrixAt(i, m)
    causeway.castShadow = causeway.receiveShadow = true
    causeway.frustumCulled = false
    render.add(causeway)
    const top = Math.max(
      ...spots.map((m) => (Math.hypot(m.elements[12] + 3.6, m.elements[14] + 1.2) < 0.2 ? m.elements[13] + m.elements[5] / 2 : -9)),
    )
    render.add(place(traveler('#5b2f38', '#d8c3a4'), -3.6, top, -1.2, 1, -0.35))
    for (let i = 0; i < 16; i++) {
      const z = lerp(4, -26, hash01(i, 5))
      const x = river(z) + (i % 2 ? 1 : -1) * lerp(2.6, 6.5, hash01(i, 6))
      render.add(place(rock(lerp(0.2, 0.75, hash01(i, 7) ** 2), i + 3, stone), x, ground(x, z), z))
    }
    for (const [x, y, z, power, reach] of [
      [river(1.5), 0.7, 1.5, 1.5, 9],
      [river(-6), 0.8, -6, 2, 11],
      [river(-15), 0.9, -15, 3, 14],
    ]) {
      const l = new THREE.PointLight('#ff6a22', power, reach, 1.6)
      l.position.set(x, y, z)
      render.add(l)
      render.addGlow(l, { strength: 0.05 })
    }
    const crater = new THREE.PointLight('#ff5a1c', 260, 90, 1.5)
    crater.position.set(PEAK.x, PEAK.height * 0.98, PEAK.z + 2)
    render.add(crater)
    render.addGlow(crater, { strength: 0.014, radius: 110 })
    // Sparks.
    const rng = new Rng(5)
    const n = 420
    const born = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      if (i < 190) {
        const a = rng.range(0, 6.28)
        const r = rng.range(0, 3.5)
        born.set([PEAK.x + Math.cos(a) * r, PEAK.height * 0.8, PEAK.z + Math.sin(a) * r, 1 + rng.float()], i * 4)
      } else {
        const z = rng.range(-24, 5)
        born.set([river(z) + rng.range(-1.4, 1.4), 0.2, z, -1 - rng.float()], i * 4)
      }
    }
    const ember = new THREE.MeshBasicNodeMaterial()
    const at = attribute('born', 'vec4')
    const mine = at.w.abs().sub(1)
    const life = render.environment.u.time.mul(mine.mul(0.12).add(0.16)).add(mine.mul(17)).fract()
    const far = smoothstep(0, 0.1, at.w)
    const shine = mix(color('#ffc46b'), color('#ff3d0c'), life).mul(life.oneMinus().mul(1.3))
    ember.colorNode = shine
    ;(ember as any).emissiveNode = shine
    const fly = (l: N) =>
      vec3(
        sin(l.mul(9).add(mine.mul(40)))
          .mul(0.35)
          .add(l.mul(0.8)),
        l.mul(l.mul(-0.5).add(1.4)).mul(3.4),
        sin(l.mul(7).add(mine.mul(90))).mul(0.3),
      )
    const burst = (l: N) =>
      vec3(
        mine.mul(61).sin().mul(15).mul(l).add(l.mul(6)),
        l.mul(l.mul(-1.25).add(1.45)).mul(46).mul(mine.mul(0.6).add(0.5)),
        mine.mul(37).cos().mul(12).mul(l),
      )
    const flight = (l: N) =>
      positionLocal
        .mul(mix(0.016, 0.16, far))
        .mul(l.oneMinus().mul(0.8).add(0.3))
        .add(at.xyz)
        .add(mix(fly(l), burst(l), far))
    ember.positionNode = moving(flight(life), flight(life.sub(mine.mul(0.12).add(0.16).div(60)).max(0)))
    const ball = new THREE.IcosahedronGeometry(1, 0)
    const swarm = new THREE.InstancedBufferGeometry()
    swarm.setAttribute('position', ball.attributes.position)
    swarm.setAttribute('normal', ball.attributes.normal)
    swarm.setAttribute('born', new THREE.InstancedBufferAttribute(born, 4))
    swarm.instanceCount = n
    const sparks = new THREE.Mesh(swarm, ember)
    sparks.frustumCulled = false
    render.add(sparks)
    swatches()
    const env = render.environment
    env.sunDirection.set(-0.75, -0.085, -0.66).normalize()
    env.moonDirection.set(0.5, 0.4, 0.75).normalize()
    env.moonPhase = 0.6
    Object.assign(env.clouds, { cover: 0.3, density: 1, cirrus: 0.9 })
    Object.assign(env.fog, { density: 0.0045, height: 16 })
    env.exposureBias = 0
    env.rebuildSky()
    look([-1.7, 2.3, 7.2], [1.7, 7.6, -30], 52)
  },
})
