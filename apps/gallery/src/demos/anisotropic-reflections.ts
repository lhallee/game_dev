import { ellipsoid, limb, type Sdf, smin } from '@gf/anim/model/sdf'
import { clamp, hypot, lerp, Rng } from '@gf/core'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import { abs, attribute, float, fract, max, mix, modelViewMatrix, positionWorld, smoothstep, uv, vec2, vec4 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { candle, candlelight } from './lib/candle.ts'
import { carve } from './lib/carve.ts'
import { color, place } from './lib/props.ts'

const step01 = (t: number) => t * t * (3 - 2 * t)

/** A sun disc of brushed gold. The pattern has one color and one roughness: only the direction of the brushing changes. */
function sunDisc(radius: number): THREE.Mesh {
  const around = 240
  const out = 40
  const pos: number[] = []
  const nor: number[] = []
  const tan: number[] = []
  const st: number[] = []
  const index: number[] = []
  for (let i = 0; i <= out; i++)
    for (let j = 0; j <= around; j++) {
      const r = i / out
      const a = (j / around) * Math.PI * 2
      const dish = 0.1 * (1 - r * r)
      const n = new THREE.Vector3(Math.cos(a) * r * 0.09, Math.sin(a) * r * 0.09, 1).normalize()
      pos.push(Math.cos(a) * r * radius, Math.sin(a) * r * radius, dish)
      nor.push(n.x, n.y, n.z)
      tan.push(-Math.sin(a), Math.cos(a), 0, -1)
      st.push(j / around, r)
      if (i < out && j < around) {
        const k = i * (around + 1) + j
        index.push(k, k + around + 1, k + 1, k + 1, k + around + 1, k + around + 2)
      }
    }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  geo.setAttribute('tangent', new THREE.Float32BufferAttribute(tan, 4))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2))
  geo.setIndex(index)
  const m = new SurfaceMaterial({ metalness: 1, traits: { rim: 0 } })
  const turn = uv().x
  const r = uv().y
  const saw = (n: number, shift = 0) => abs(fract(turn.mul(n).add(shift)).sub(0.5)).mul(2)
  const inBand = (a: number, b: number) => smoothstep(a, a + 0.004, r).mul(smoothstep(b, b - 0.004, r))
  // Long rays, short rays between them, then a border of small teeth.
  const long = smoothstep(0, 0.05, saw(16).sub(r.sub(0.3).div(0.42))).mul(inBand(0.3, 0.72))
  const short = smoothstep(0, 0.05, saw(16, 0.5).sub(r.sub(0.3).div(0.24).mul(0.6).add(0.4))).mul(inBand(0.3, 0.54))
  const teeth = smoothstep(0, 0.12, saw(64).sub(r.sub(0.79).div(0.09))).mul(inBand(0.79, 0.88))
  const across = max(max(long, short), teeth)
  m.anisotropyNode = mix(vec2(0, 0.86), vec2(0.86, 0), smoothstep(0.4, 0.6, across))
  // Fine scratches, running the way each part was brushed.
  const rings = noiseAt(vec2(r.mul(23), turn.mul(1.5)), 0).x
  const spokes = noiseAt(vec2(turn.mul(37), r.mul(0.6)), 0).x
  const scratch = mix(rings, spokes, across)
  const groove = (at: number, w: number) => smoothstep(w, w * 0.35, abs(r.sub(at)))
  const lines = [0.29, 0.73, 0.78, 0.89, 0.985].reduce((sum, at) => max(sum, groove(at, 0.006)), float(0))
  m.roughnessNode = mix(scratch.mul(0.16).add(0.2), 0.6, lines)
  m.colorNode = mix(color('#d79a3a'), color('#f3c874'), scratch).mul(lines.mul(-0.72).add(1))
  const disc = new THREE.Mesh(geo, m)
  disc.castShadow = disc.receiveShadow = true
  return disc
}

/** Long hair, seen from behind: locks that leave the crown, follow the head, and fall. */
function hair(tone: string, seed: number): THREE.Mesh {
  const rng = new Rng(seed)
  const pos: number[] = []
  const nor: number[] = []
  const along: number[] = []
  const lock: number[] = []
  const index: number[] = []
  const middle = new THREE.Vector3(0, 1.6, 0)
  const SIDES = 7
  const STEPS = 34
  const p = new THREE.Vector3()
  const count = 150
  for (let i = 0; i < count; i++) {
    const layer = i / count
    const phi = lerp(-2.45, 2.45, ((i * 0.618034) % 1) * 0.98 + 0.01) + rng.range(-0.05, 0.05)
    const lift = lerp(0.9, 1.05, layer) + rng.range(-0.015, 0.025)
    const end = 0.93 - 0.16 * Math.cos(phi) + rng.range(-0.1, 0.1) + (layer > 0.85 ? 0.22 : 0)
    const wave = rng.range(0, 6.28)
    const width = rng.range(0.019, 0.034)
    const own = rng.float()
    // Neighbors gather into a few larger strands as they fall.
    const gather = Math.round(phi * 2.3 + rng.range(-0.3, 0.3)) / 2.3
    const path: THREE.Vector3[] = []
    for (let k = 0; k <= STEPS; k++) {
      const t = k / STEPS
      const over = Math.min(1, t / 0.34)
      const theta = over * 1.72
      const drop = Math.max(0, (t - 0.34) / 0.66)
      const q = lerp(phi, gather, step01(drop) * 0.75)
      const flare = 1 + drop * 0.42 - drop * drop * 0.3
      p.set(
        Math.sin(theta) * Math.sin(q) * 0.102 * flare,
        Math.cos(theta) * 0.128,
        Math.sin(theta) * Math.cos(q) * 0.115 * flare + 0.012,
      ).multiplyScalar(lift)
      p.add(middle)
      const from = middle.y + Math.cos(1.72) * 0.128
      if (drop > 0) p.y = lerp(from, end, drop)
      // Shoulders push it out, and a draft takes the ends.
      p.z += step01(clamp((1.5 - p.y) / 0.12, 0, 1)) * 0.028
      p.x += drop ** 2 * (0.1 + Math.sin(wave) * 0.03) + Math.sin(drop * 5.2 + wave * 0.35) * 0.012 * drop
      path.push(p.clone())
    }
    const base = pos.length / 3
    const tangent = new THREE.Vector3()
    const outward = new THREE.Vector3()
    const side = new THREE.Vector3()
    for (let k = 0; k <= STEPS; k++) {
      const t = k / STEPS
      tangent.subVectors(path[Math.min(STEPS, k + 1)], path[Math.max(0, k - 1)]).normalize()
      outward.subVectors(path[k], middle)
      if (t > 0.34) outward.y *= 1 - Math.min(1, (t - 0.34) * 4)
      outward.addScaledVector(tangent, -outward.dot(tangent)).normalize()
      side.crossVectors(tangent, outward).normalize()
      const taper = Math.min(1, t * 7 + 0.25) * (1 - step01(clamp((t - 0.62) / 0.38, 0, 1)) * 0.97)
      for (let s = 0; s <= SIDES; s++) {
        const a = (s / SIDES) * Math.PI * 2
        const c = Math.cos(a)
        const d = Math.sin(a)
        const q = path[k]
          .clone()
          .addScaledVector(side, c * width * taper)
          .addScaledVector(outward, d * width * 0.36 * taper)
        pos.push(q.x, q.y, q.z)
        // Mostly the direction of the whole head, so the ring of light reads as one ring.
        const n = outward
          .clone()
          .multiplyScalar(1.5)
          .addScaledVector(side, c * 0.9)
          .addScaledVector(outward, d)
          .normalize()
        nor.push(n.x, n.y, n.z)
        along.push(-tangent.x, -tangent.y, -tangent.z)
        lock.push(own, t)
        if (k < STEPS && s < SIDES) {
          const v = base + k * (SIDES + 1) + s
          index.push(v, v + SIDES + 1, v + 1, v + 1, v + SIDES + 1, v + SIDES + 2)
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  geo.setAttribute('along', new THREE.Float32BufferAttribute(along, 3))
  geo.setAttribute('lock', new THREE.Float32BufferAttribute(lock, 2))
  geo.setIndex(index)
  const own = attribute('lock', 'vec2')
  const m = new SurfaceMaterial({
    side: THREE.DoubleSide,
    roughness: 0.62,
    specularIntensity: 0.25,
    traits: {
      rim: 0.8,
      strands: {
        along: modelViewMatrix.mul(vec4(attribute('along', 'vec3'), 0)).xyz.normalize(),
        shift: own.x.sub(0.5).mul(0.17),
        gloss: 70,
        strength: 1.5,
      },
    },
  })
  m.colorNode = color(tone)
    .mul(own.x.mul(0.5).add(0.72))
    .mul(smoothstep(0.02, 0.3, own.y).mul(0.35).add(0.65))
  const mesh = new THREE.Mesh(geo, m)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** A long robe with deep folds that spreads over the floor. */
function robe(): THREE.BufferGeometry {
  const f: Sdf = (x, y, z) => {
    const a = Math.atan2(z, x)
    const low = clamp(1 - y / 1.3, 0, 1)
    const fold = (Math.sin(a * 8 + Math.sin(y * 2.2) * 0.8) * 0.55 + Math.sin(a * 13 + 1.7 + y) * 0.45) * 0.085 * low ** 0.8
    const waist = 0.115 + 0.16 * low ** 1.7 + 0.17 * step01(clamp(1 - y / 0.13, 0, 1)) ** 2
    const rx = (waist + 0.02 * step01(clamp((y - 1.05) / 0.3, 0, 1))) * (1 + fold * 2)
    const rz = waist * 0.86 * (1 + fold * 2)
    const k = hypot(x / rx, z / rz)
    const skirt = Math.max((k - 1) * Math.min(rx, rz) * 0.85, y - 1.36, -y)
    let d = smin(skirt, limb([-0.145, 1.375, 0.005], 0.055, [0.145, 1.375, 0.005], 0.055)(x, y, z), 0.09)
    // Arms bend forward with the hands together, and wide sleeves hang from them.
    for (const s of [-1, 1]) {
      d = smin(d, limb([s * 0.165, 1.35, 0], 0.052, [s * 0.215, 1.1, -0.01], 0.05)(x, y, z), 0.035)
      d = smin(d, limb([s * 0.215, 1.1, -0.01], 0.05, [s * 0.05, 1.12, -0.21], 0.05)(x, y, z), 0.03)
      d = smin(d, limb([s * 0.19, 1.05, -0.05], 0.05, [s * 0.13, 0.82, -0.12], 0.035)(x, y, z), 0.07)
    }
    return smin(d, limb([0, 1.36, 0], 0.055, [0, 1.52, 0], 0.042)(x, y, z), 0.05)
  }
  return carve(f, [0.62, 1.6, 0.62], 0.017)
}

export default demo({
  title: 'Anisotropic reflections',
  about: 'Brushed metal and hair stretch light across their grain. The sun on this disc is drawn by brush direction alone.',
  techniques: ['anisotropic-reflections'],
  setup({ render, look }) {
    const wallStone = new SurfaceMaterial({ roughness: 0.9, traits: { rim: 0.15 } })
    const w = noiseAt(positionWorld.xy.add(positionWorld.z.mul(0.6)).div(3.1))
    wallStone.colorNode = mix(color('#2c2b38'), color('#4b4650'), w.x)
    const floorMat = new SurfaceMaterial({ traits: { rim: 0 } })
    const q = positionWorld.xz.div(1.1)
    const seam = smoothstep(0.024, 0.008, abs(fract(q.x.add(0.5)).sub(0.5)).min(abs(fract(q.y).sub(0.5))))
    const swirl = noiseAt(positionWorld.xz.div(2.6))
    floorMat.colorNode = mix(mix(color('#16151f'), color('#2b2733'), swirl.x), color('#8a6630'), seam)
    floorMat.metalnessNode = seam
    floorMat.roughnessNode = mix(swirl.y.mul(0.14).add(0.09), 0.3, seam)
    const box = (a: number, b: number, c: number, x: number, y: number, z: number, m: THREE.Material = wallStone) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(a, b, c), m)
      o.position.set(x, y, z)
      o.castShadow = o.receiveShadow = true
      render.add(o)
      return o
    }
    box(30, 0.2, 30, 0, -0.1, -4, floorMat)
    box(24, 11, 1, 0, 5.5, -6.3)
    for (const s of [-1, 1]) {
      box(1, 11, 24, s * 7.4, 5.5, 2)
      for (let i = 0; i < 4; i++) {
        const z = -4.9 + i * 2.7
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 9, 28), wallStone)
        shaft.castShadow = shaft.receiveShadow = true
        render.add(place(shaft, s * 4.15, 4.9, z))
        box(1.15, 0.4, 1.15, s * 4.15, 0.2, z)
      }
    }
    // Steps, and the disc standing on them in its frame.
    box(5.4, 0.16, 2.2, 0, 0.08, -4.6)
    box(4.4, 0.16, 1.5, 0, 0.24, -4.75)
    const disc = sunDisc(1.95)
    render.add(place(disc, 0, 2.38, -4.8))
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(2.0, 0.085, 20, 160),
      new SurfaceMaterial({ color: '#6b4a22', metalness: 1, roughness: 0.34, traits: { rim: 0.2 } }),
    )
    band.castShadow = true
    render.add(place(band, 0, 2.38, -4.84))
    const figure = new THREE.Group()
    const cloth = new SurfaceMaterial({ roughness: 0.82, traits: { rim: 0.7, wrap: 0.15 } })
    const y = positionWorld.y
    cloth.colorNode = mix(color('#6d1f2c'), color('#a53a3c'), smoothstep(0, 1.2, y)).mul(
      noiseAt(positionWorld.xy.mul(1.7)).x.mul(0.3).add(0.85),
    )
    const dress = new THREE.Mesh(robe(), cloth)
    dress.castShadow = dress.receiveShadow = true
    const skin = new SurfaceMaterial({
      color: '#d9a98a',
      roughness: 0.6,
      traits: { scatter: vec4(0.6, 0.2, 0.12, 0).xyz, scatterDepth: 0.01 },
    })
    const head = new THREE.Mesh(carve(ellipsoid(0, 0.12, 0, 0.076, 0.112, 0.092), [0.1, 0.26, 0.12], 0.012), skin)
    head.position.y = 1.48
    figure.add(dress, head, hair('#c08a4e', 7))
    render.add(place(figure, 0, 0, -0.55, 1, 0.1))
    // Candles in an open ring around the figure.
    candlelight.value = 0.25
    for (let i = 0; i < 22; i++) {
      const a = lerp(0.36, Math.PI * 2 - 0.36, i / 21)
      const r = 1.75 + Math.sin(i * 2.4) * 0.12
      render.add(
        place(
          candle([0.12, 0.22, 0.16, 0.3, 0.19][i % 5], [0.036, 0.032, 0.04, 0.034, 0.038][i % 5], i % 5),
          Math.sin(a) * r,
          0,
          -0.75 + Math.cos(a) * r,
        ),
      )
    }
    // Four real lights stand in for all the flames.
    for (const [x, z] of [
      [-1.72, -0.85],
      [1.72, -0.85],
      [-0.8, 0.8],
      [0.8, 0.8],
    ]) {
      const l = new THREE.PointLight('#ff9a4a', 0.5, 7, 1.8)
      l.position.set(x, 0.4, z)
      render.add(l)
    }
    // A shaft of cool light from a window high behind the viewer.
    const key = new THREE.SpotLight('#dfe6ff', 34, 20, 0.34, 0.75, 1.7)
    key.position.set(-2.6, 7.6, 5.2)
    key.target.position.set(0.05, 1.5, -2.4)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    render.add(key, key.target)
    render.addGlow(key, { strength: 0.012 })
    const env = render.environment
    env.sunDirection.set(0.3, -0.5, 0.4).normalize()
    env.moonDirection.set(-0.3, 0.5, 0.8).normalize()
    Object.assign(env.fog, { density: 0.0015, height: 6 })
    // Indoors, little of the night sky gets in.
    render.skyLightGain = 0.32
    Object.assign(env.clouds, { cover: 0.2, density: 0.6 })
    env.exposureBias = -0.35
    env.rebuildSky()
    look([0.55, 1.42, 3.35], [0.0, 1.72, -2.2], 40)
  },
})
