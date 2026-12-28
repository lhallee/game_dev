import { hash01, simplex2, smoothstep } from '@gf/core'
import { Flora } from '@gf/procgen/flora/index'
import { InstanceList, noiseAt, Scatter, SurfaceMaterial } from '@gf/render'
import { mix, positionGeometry, positionWorld } from '@gf/render/tsl'
import { Grass, GrassMap, grassFloor } from '@gf/world'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { place, rolling, traveler } from './lib/props.ts'

const q = new URLSearchParams(location.search)
const num = (k: string, d: number) => Number(q.get(k) ?? d)

/** A knoll with a tree on it, meadows around, and hills behind. The camera looks toward -X, into the evening sun. */
const KNOLL = { x: -46, z: -17 }
const height = (x: number, z: number) => {
  const d = Math.hypot(x - KNOLL.x, (z - KNOLL.z) * 0.8)
  const far = Math.hypot(x, z)
  return (
    rolling(x, z, 58, 2) * 1.7 * smoothstep(2, 30, far) +
    6.4 * Math.exp(-((d / 21) ** 2)) +
    smoothstep(110, 620, far) * (26 + rolling(x, z, 260, 5) * 34)
  )
}
/** The way someone walked through it. */
const trail = (t: number) => ({ x: 3 - t * 40, z: 3.4 - t * 13 + Math.sin(t * 5) * 3.2 })

export default demo({
  title: 'Wind over grass',
  about:
    'One wind blows through everything here. Watch gusts cross the meadow, bend the tree, and move on. Click anywhere to send a shock wave through it.',
  techniques: ['procedural-wind', 'vegetation', 'gpu-instancing', 'subsurface-scattering'],
  setup({ render, look, game }) {
    const { environment: env, camera, canvas } = render
    const lush = new THREE.Color('#7f9a35')
    const pale = new THREE.Color('#b3a54c')
    const map = new GrassMap(render, {
      height,
      look(x, z, out) {
        const n = simplex2(x / 47, z / 47, 3) * 0.5 + simplex2(x / 15, z / 15, 8) * 0.25 + 0.4
        out.color.copy(lush).lerp(pale, smoothstep(0.35, 1, n) * 0.75)
        out.amount = 1
        out.tall = 1.25 + n * 0.35
        out.dry = smoothstep(0.3, 1.1, n) * 0.4
        out.flowers = smoothstep(0.8, 0.2, n) * 1.6
      },
    })
    new Grass(render, map)

    const m = new SurfaceMaterial({ roughness: 0.95, traits: { rim: 0, wrap: 0.3 } }) as unknown as THREE.MeshStandardNodeMaterial
    // Past the edge of the map the ground carries on in the same colors.
    const spot = map.sample(positionWorld.xz)
    const n = noiseAt(positionGeometry.xz.div(180)).x
    const beyond = mix(new THREE.Color('#6d8530') as any, new THREE.Color('#a39b49') as any, n)
    m.colorNode = mix(grassFloor(render, spot), beyond, positionGeometry.xz.length().sub(96).div(26).clamp(0, 1))
    const g = new THREE.PlaneGeometry(2, 2, 260, 260).rotateX(-Math.PI / 2)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const [u, v] = [p.getX(i), p.getZ(i)]
      const [x, z] = [Math.sign(u) * Math.abs(u) ** 2.1 * 1500, Math.sign(v) * Math.abs(v) ** 2.1 * 1500]
      p.setXYZ(i, x, height(x, z) - 0.02, z)
    }
    g.computeVertexNormals()
    const ground = new THREE.Mesh(g, m)
    ground.receiveShadow = true
    render.add(ground)

    const flora = new Flora(render)
    render.add(place(flora.make('oak', { seed: 5 }).mesh(0), KNOLL.x, height(KNOLL.x, KNOLL.z) - 0.1, KNOLL.z, 1.05, 2))

    // Hedgerows and copses on the hills.
    const scatter = new Scatter(render, { capacity: 20_000, maxModels: 32 })
    const trees = ['oak', 'elm', 'linden', 'birch'].flatMap((s) => [1, 2].map((seed) => scatter.model(flora.make(s, { seed }).model())))
    const list = new InstanceList(4096)
    for (let j = -110; j < 110; j++)
      for (let i = -110; i < 110; i++) {
        const h = (k: number) => hash01(i, j, k, 5)
        const [x, z] = [(i + h(1)) * 7, (j + h(2)) * 7]
        const far = Math.hypot(x, z)
        const wood = simplex2(x / 90, z / 90, 12) + simplex2(x / 31, z / 31, 4) * 0.4
        if (far < 105 || far > 770 || wood < 0.42 - smoothstep(150, 500, far) * 0.3 || h(3) < 0.15) continue
        list.push(trees[Math.floor(h(4) * trees.length)], {
          x,
          y: height(x, z) - 0.1,
          z,
          yaw: h(5) * 6.28,
          scale: 0.6 + h(6) * 0.45,
          seed: h(7),
        })
      }
    scatter.addChunk({ x: 0, y: 0, z: 0 }, list)

    const at = trail(0.42)
    render.add(place(traveler('#b0483a', '#f3e2bd'), at.x, height(at.x, at.z), at.z, 1, Math.PI / 2 + 0.25))
    game.system(
      'update',
      0,
      'gallery:trail',
      once(() => {
        for (let t = 0; t < 0.42; t += 0.008) {
          const [a, b] = [trail(t), trail(t + 0.01)]
          const l = Math.hypot(b.x - a.x, b.z - a.z)
          render.ground.paint(a.x, a.z, 0.75, { press: 0.5, push: [(b.x - a.x) / l, (b.z - a.z) / l] }, 0.5)
        }
      }),
    )

    const eye = [9, height(9, 5) + 1.55, 5] as const
    // The sun hangs low behind the edge of the crown.
    const toTree = Math.atan2(KNOLL.z - eye[2], KNOLL.x - eye[0]) - num('sunside', 0.1)
    env.sunDirection.set(Math.cos(toTree), Math.tan((num('sun', 13) * Math.PI) / 180), Math.sin(toTree)).normalize()
    env.wind.speed = 6.5
    env.clouds.cover = 0.35
    env.exposureBias = num('bias', -0.35)
    // Clear air and little bloom, or the sun behind the tree washes out the upper half.
    Object.assign(env.fog, { density: 0.00006, dust: 0.0003 })
    render.pipeline.grade.bloomStrength.value = 0.14
    env.rebuildSky()
    look([...eye], [eye[0] - 40, eye[1] + num('aim', 1.6), eye[2] - num('side', 14)], num('fov', 48))
    map.settle(0, 0)

    const ray = new THREE.Raycaster()
    canvas.addEventListener('click', (e) => {
      const r = canvas.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera)
      const hit = ray.intersectObject(ground)[0]
      if (hit) game.events.emit('world:impact', { at: hit.point.add(game.origin), radius: 5, power: 26, element: 'physical' })
    })
  },
})

function once(f: () => void) {
  let done = false
  return () => {
    if (!done) f()
    done = true
  }
}
