import { hash01, hypot, lerp, Rng } from '@gf/core'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import { abs, attribute, fract, mix, positionLocal, sin, smoothstep, uv, vec3 } from '@gf/render/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { boat } from './lib/boat.ts'
import { color, land, moving, pine, place, rolling, traveler } from './lib/props.ts'
import { pool } from './lib/water.ts'

const lathe = (points: [number, number][], turns = 64) =>
  new THREE.LatheGeometry(
    points.map(([x, y]) => new THREE.Vector2(x, y)),
    turns,
  )

/** Every mushroom shares three materials. Its own color rides along in the vertices. */
function fungus() {
  const tint = attribute('tint', 'vec3')
  const cap = new SurfaceMaterial({ roughness: 0.42, traits: { rim: 0.5 } })
  const t = uv().y
  const skin = noiseAt(positionLocal.xz.mul(0.35).add(positionLocal.y.mul(0.2)))
  cap.colorNode = mix(color('#2a2150'), color('#5a3a86'), skin.x)
  // Light from below bleeds through where the cap is thin, at its rim.
  cap.emissiveNode = tint.mul(smoothstep(0.55, 1, t).pow(2).mul(0.16))
  const gills = new SurfaceMaterial({ roughness: 0.8, side: THREE.DoubleSide, traits: { rim: 0 } })
  const line = abs(fract(uv().x.mul(72)).sub(0.5)).mul(2)
  gills.colorNode = color('#8fb4c8')
  gills.emissiveNode = tint
    .mul(smoothstep(0.2, 0.85, line).mul(0.75).add(0.2))
    .mul(smoothstep(0, 0.9, t).mul(0.65).add(0.35))
    .mul(0.62)
  const stem = new SurfaceMaterial({ roughness: 0.75, traits: { rim: 0.6, wrap: 0.2 } })
  const grain = noiseAt(uv().mul(vec3(3, 1.2, 0).xy))
  stem.colorNode = mix(color('#6f7596'), color('#b9bfd8'), grain.x)
  stem.emissiveNode = tint.mul(smoothstep(0.45, 1, uv().y).pow(2).mul(0.3).add(0.012))
  const spots = new THREE.MeshBasicNodeMaterial()
  const beat = sin(attribute('beat', 'float').mul(40).add(positionLocal.y)).mul(0.15).add(0.85)
  spots.colorNode = tint.mul(beat).mul(0.95)
  ;(spots as any).emissiveNode = tint.mul(beat).mul(0.95)
  return { cap, gills, stem, spots }
}

/** A tall mushroom that bends toward `lean`. Glows from its gills and the spots on its cap. */
function mushroom(m: ReturnType<typeof fungus>, h: number, r: number, lean: [number, number], glow: string, seed: number): THREE.Group {
  const g = new THREE.Group()
  const rng = new Rng(seed)
  const c = new THREE.Color(glow)
  const paint = (geo: THREE.BufferGeometry) => {
    const n = geo.attributes.position.count
    geo.setAttribute(
      'tint',
      new THREE.BufferAttribute(
        Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]),
        3,
      ),
    )
    return geo
  }
  const top = new THREE.Vector3(lean[0], h, lean[1])
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.4, 0),
    new THREE.Vector3(lean[0] * 0.02, h * 0.3, lean[1] * 0.02),
    new THREE.Vector3(lean[0] * 0.42, h * 0.72, lean[1] * 0.42),
    top,
  ])
  // The stem runs on into the cap, so no gap shows between them.
  curve.points.push(top.clone().add(new THREE.Vector3(lean[0] * 0.03, r * 0.24, lean[1] * 0.03)))
  const tube = new THREE.TubeGeometry(curve, 34, 1, 20)
  const tp = tube.attributes.position
  const tuv = tube.attributes.uv
  for (let i = 0; i < tp.count; i++) {
    const t = tuv.getX(i)
    const mid = curve.getPointAt(t)
    const k = (lerp(0.075, 0.032, Math.min(1, t * 1.5)) + 0.05 * Math.max(0, 1 - t * 6) + 0.02 * Math.max(0, (t - 0.9) * 10)) * h
    tp.setXYZ(i, mid.x + (tp.getX(i) - mid.x) * k, mid.y + (tp.getY(i) - mid.y) * k, mid.z + (tp.getZ(i) - mid.z) * k)
    tuv.setXY(i, tuv.getY(i), t)
  }
  tube.computeVertexNormals()
  const head = new THREE.Group()
  const over: [number, number][] = []
  for (let i = 0; i <= 22; i++) {
    const t = i / 22
    over.push([r * Math.sin((t * Math.PI) / 2) ** 0.92, r * (0.56 * Math.cos((t * Math.PI) / 2) ** 0.9 - 0.12 * t ** 5)])
  }
  const under: [number, number][] = []
  for (let i = 0; i <= 14; i++) {
    const t = i / 14
    under.push([lerp(r * 0.995, h * 0.036, t), r * lerp(-0.12, 0.13, t ** 0.65)])
  }
  const capGeo = lathe(over)
  // A lathe runs from the first point to the last, so this makes 1 the rim.
  const underGeo = lathe(under)
  const wobble = (geo: THREE.BufferGeometry) => {
    const p = geo.attributes.position
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i))
      const q = hypot(p.getX(i), p.getZ(i)) / r
      p.setY(i, p.getY(i) + r * 0.05 * q ** 3 * (Math.sin(a * 5 + seed) + 0.6 * Math.sin(a * 8 + seed * 2)))
    }
    geo.computeVertexNormals()
    return paint(geo)
  }
  const warts: THREE.BufferGeometry[] = []
  for (let i = 0; i < 34; i++) {
    const t = Math.sqrt((i + 0.5) / 34) * 0.88
    const a = i * 2.39996 + rng.range(-0.3, 0.3)
    const s = r * rng.range(0.022, 0.06) * (1 - t * 0.4)
    const x = r * Math.sin((t * Math.PI) / 2) ** 0.92
    const y = r * (0.56 * Math.cos((t * Math.PI) / 2) ** 0.9 - 0.12 * t ** 5)
    const w = new THREE.SphereGeometry(s, 12, 8)
      .scale(1, 0.45, 1)
      .rotateZ(-t * 0.9)
      .translate(x, y + s * 0.12, 0)
      .rotateY(a)
    w.setAttribute('beat', new THREE.BufferAttribute(new Float32Array(w.attributes.position.count).fill(rng.float()), 1))
    warts.push(w)
  }
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, to: THREE.Object3D) => {
    const o = new THREE.Mesh(geo, mat)
    o.castShadow = o.receiveShadow = true
    to.add(o)
    return o
  }
  add(paint(tube), m.stem, g)
  add(wobble(capGeo), m.cap, head)
  add(wobble(underGeo), m.gills, head)
  add(paint(mergeGeometries(warts) as THREE.BufferGeometry), m.spots, head).castShadow = false
  head.position.copy(top).y -= r * 0.1
  head.rotation.set(lean[1] * 0.06, seed, -lean[0] * 0.06)
  return g.add(head)
}

/** Pass `&view=emissive` or `&view=bloom` to see what glows, and the glow alone. */
export default demo({
  title: 'Emissive bloom',
  about: 'Only things that give off light spill it. Bright colors on ordinary surfaces stay crisp.',
  techniques: ['emissive-bloom', 'bloom'],
  setup({ render, look }) {
    const shore = (x: number, z: number) => {
      const bank = Math.max(0, Math.abs(x + z * 0.05) - 5.2 - Math.sin(z * 0.4) * 0.8) * 0.3 + Math.max(0, -z - 26) * 0.12
      return Math.min(2.6, bank) - 0.75 + rolling(x, z, 6, 8) * (0.12 + Math.min(1, bank) * 0.4)
    }
    render.add(land({ size: 130, segments: 220, height: shore, grass: '#1f3a3c', dry: '#2b3350', rock: '#2a2c3a' }))
    pool(render, { size: 130, y: 0, tint: '#06131f', roughness: 0.05, ripple: 0.9, height: 0.022 })
    const m = fungus()
    const teal = '#38e6ff'
    const mint = '#5dffb8'
    const rose = '#ff5fd0'
    const violet = '#a87bff'
    const grown: [number, number, number, number, [number, number], string][] = [
      [-7.6, -7, 9.2, 4.1, [2.3, 0.7], teal],
      [-9.6, -1.6, 5.4, 2.3, [1.4, 0.9], violet],
      [-5.7, -2.4, 2.5, 1.0, [0.55, 0.3], mint],
      [8.8, -12.5, 11.4, 4.9, [-2.6, 1.1], teal],
      [6.9, -5.4, 4.7, 1.9, [-0.9, 0.5], rose],
      [10.2, -3.2, 6.6, 2.7, [-1.1, 0.6], violet],
      [5.9, -2.5, 1.7, 0.72, [-0.25, 0.3], mint],
      [-6.8, -17, 7.4, 3.1, [1.2, 0.4], rose],
      [2.6, -31, 8.6, 3.6, [-0.8, 0.3], mint],
      [-3.4, -35, 10.8, 4.4, [0.9, 0.2], teal],
      [12.5, -27, 12, 5, [-1.4, 0.4], violet],
    ]
    grown.forEach(([x, z, h, r, lean, c], i) => {
      render.add(place(mushroom(m, h, r, lean, c, i + 1), x, Math.max(-0.2, shore(x, z)), z))
      if (h < 4 || z < -20) return
      const l = new THREE.PointLight(c, h * h * 0.075, h * 2.6, 1.7)
      l.position.set(x + lean[0], Math.max(0, shore(x, z)) + h * 0.86, z + lean[1])
      render.add(l)
      render.addGlow(l, { strength: 0.05 })
    })
    const rng = new Rng(4)
    for (let i = 0; i < 46; i++) {
      const side = i % 2 ? 1 : -1
      const z = rng.range(-17, 7.4)
      const x = side * rng.range(4.9, 7.6)
      const h = rng.range(0.22, 0.75)
      render.add(
        place(
          mushroom(
            m,
            h,
            h * rng.range(0.32, 0.5),
            [rng.range(-0.1, 0.1), rng.range(-0.05, 0.1)],
            rng.pick([teal, mint, rose, violet]),
            i + 30,
          ),
          x,
          Math.max(-0.05, shore(x, z)),
          z,
        ),
      )
    }
    for (let i = 0; i < 40; i++) {
      const x = lerp(-34, 34, (i + hash01(i, 1)) / 40)
      const z = -30 - hash01(i, 2) * 18
      render.add(place(pine(lerp(8, 15, hash01(i, 3)), i, '#0f1b26', '#1d3140'), x, shore(x, z) - 0.4, z))
    }
    // The one warm light in the picture.
    const craft = new THREE.Group()
    const hull = boat()
    hull.castShadow = true
    const who = traveler('#a5502f', '#f0dfbd')
    who.position.set(-0.25, 0.02, 0)
    who.rotation.y = 1.9
    const lamp = new THREE.MeshBasicNodeMaterial()
    const warm = color('#ffb057').mul(1.5)
    lamp.colorNode = warm
    ;(lamp as any).emissiveNode = warm
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.075, 18, 14), lamp)
    flame.position.set(1.42, 1.12, 0)
    const iron = new SurfaceMaterial({ color: '#1c1a1d', roughness: 0.6, metalness: 0.5 })
    const pole = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(
          [
            [1.62, 0.5],
            [1.72, 0.95],
            [1.62, 1.3],
            [1.42, 1.3],
            [1.42, 1.2],
          ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
        ),
        24,
        0.018,
        7,
      ),
      iron,
    )
    const lantern = new THREE.PointLight('#ff9d47', 1.5, 9, 1.7)
    lantern.position.copy(flame.position)
    craft.add(hull, who, flame, pole, lantern)
    render.add(place(craft, 0.7, -0.06, -1.6, 1, 0.32))
    render.addGlow(lantern, { strength: 0.12 })
    // Drifting spores.
    const n = 240
    const spot = new Float32Array(n * 3)
    const own = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      spot.set([rng.range(-10, 10), rng.range(0.2, 7.5), rng.range(-20, 6)], i * 3)
      own[i] = rng.float()
    }
    const ball = new THREE.IcosahedronGeometry(1, 1)
    const swarm = new THREE.InstancedBufferGeometry()
    swarm.setAttribute('position', ball.attributes.position)
    swarm.setAttribute('normal', ball.attributes.normal)
    swarm.setAttribute('spot', new THREE.InstancedBufferAttribute(spot, 3))
    swarm.setAttribute('own', new THREE.InstancedBufferAttribute(own, 1))
    swarm.instanceCount = n
    const dust = new THREE.MeshBasicNodeMaterial()
    const k = attribute('own', 'float')
    const t = render.environment.u.time
    const shine = mix(mix(color(teal), color(mint), smoothstep(0.3, 0.6, k)), color(rose), smoothstep(0.82, 0.9, k)).mul(
      sin(t.mul(1.2).add(k.mul(50)))
        .mul(0.35)
        .add(0.75),
    )
    dust.colorNode = shine
    ;(dust as any).emissiveNode = shine
    dust.positionNode = moving(
      positionLocal
        .mul(k.mul(0.018).add(0.011))
        .add(attribute('spot', 'vec3'))
        .add(vec3(sin(t.mul(0.3).add(k.mul(40))), sin(t.mul(0.21).add(k.mul(70))).mul(0.6), sin(t.mul(0.26).add(k.mul(90)))).mul(0.6)),
    )
    const cloud = new THREE.Mesh(swarm, dust)
    cloud.frustumCulled = false
    render.add(cloud)
    const env = render.environment
    env.sunDirection.set(0.2, -0.8, 0.3).normalize()
    env.moonDirection.set(0.5, 0.35, 0.6).normalize()
    env.moonPhase = 0.35
    Object.assign(env.clouds, { cover: 0.12, density: 0.6, cirrus: 0.3 })
    Object.assign(env.fog, { density: 0.012, height: 6 })
    env.exposureBias = -0.1
    env.rebuildSky()
    look([0.5, 1.55, 9.6], [0.05, 3.15, -8], 52)
  },
})
