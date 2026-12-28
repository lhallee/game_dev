import { hash01, smoothstep } from '@gf/core'
import { defineSpecies, Flora, speciesOf } from '@gf/procgen/flora/index'
import { InstanceList, noiseAt, Scatter, SurfaceMaterial } from '@gf/render'
import { attribute, floor, fract, int, mix, type N, positionGeometry, smoothstep as smoothNode, uniformArray, vec3 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { place, rolling, traveler } from './lib/props.ts'

const q = new URLSearchParams(location.search)

// Bands of one color each, following the slope of the hill.
const COLORS = ['#fff3dc', '#ffc23a', '#ff8a4a', '#e8395a', '#f58fb8', '#9a6fd8', '#fff3dc', '#e8395a', '#ffc23a'].map(
  (c) => new THREE.Color(c),
)
const BAND = 4.4
const PATH = 0.7
const bend = (x: number, z: number) => x + Math.sin(z / 47) * 7 + z * 0.12

/** A hillside that leans toward the camera and rolls over at the top. */
const height = (x: number, z: number) => {
  const away = -z
  const slope = smoothstep(6, 118, away) * 19 - smoothstep(118, 260, away) * 13
  return slope + rolling(x, z, 60, 4) * 1.5 * smoothstep(-10, 40, away) + (x / 90) ** 2 * 4
}

defineSpecies({
  ...speciesOf('tulip'),
  name: 'field tulip',
  height: [0.42, 0.5],
  seasons: { summer: { ...speciesOf('tulip').seasons.summer, accent: '#ffffff' } },
})

export default demo({
  title: 'GPU instancing',
  about:
    'A hillside of tulips, each its own plant with its own color, size, and sway. The graphics card decides which are in view and how detailed each one is.',
  techniques: ['gpu-instancing', 'procedural-wind'],
  async setup({ render, look, game }) {
    const { environment: env } = render
    const flora = new Flora(render)
    const scatter = new Scatter(render, { capacity: 580_000, maxModels: 16, cpu: q.has('cpu') })

    // Three shapes, drawn all the way to the ridge.
    const shapes = [1, 2, 3].map((seed) => {
      const m = flora.make('field tulip', { seed }).model()
      for (const [i, until] of [5, 15, 460].entries()) m.lods[i].until = until
      return scatter.model({ ...m, keep: 1, shadowUntil: 26 })
    })
    const size = 16
    // Half a million on a fast machine, fewer on a slow one.
    const row = 0.3 / Math.sqrt(render.quality.density)
    const tint = new THREE.Color()
    for (let cz = -13; cz < 1; cz++)
      for (let cx = -8; cx < 8; cx++) {
        const list = new InstanceList(3000)
        const [x0, z0] = [cx * size, cz * size]
        const y0 = height(x0, z0)
        for (let j = 0; j < size / row; j++)
          for (let i = 0; i < size / row; i++) {
            const h = (k: number) => hash01(cx * 64 + i, cz * 64 + j, k)
            const x = x0 + (i + 0.5 + (h(1) - 0.5) * 0.8) * row
            const z = z0 + (j + 0.5 + (h(2) - 0.5) * 0.8) * row
            const b = bend(x, z) / BAND
            const across = b - Math.floor(b)
            if (across < PATH / BAND) continue
            tint.copy(COLORS[((Math.floor(b) % COLORS.length) + COLORS.length) % COLORS.length])
            // Now and then a stray bulb of another color.
            if (h(3) < 0.012) tint.copy(COLORS[Math.floor(h(4) * COLORS.length)])
            tint.multiplyScalar(0.82 + h(5) * 0.36)
            list.push(shapes[Math.floor(h(6) * 3)], {
              x: x - x0,
              y: height(x, z) - y0,
              z: z - z0,
              yaw: h(7) * 6.28,
              scale: 0.8 + h(8) * 0.45,
              seed: h(9),
              tint: [tint.r, tint.g, tint.b],
              tiltX: (h(10) - 0.5) * 0.2,
              tiltZ: (h(11) - 0.5) * 0.2,
            })
          }
        scatter.addChunk({ x: x0, y: y0, z: z0 }, list)
      }

    render.add(ground())

    // One old tree on the ridge, and someone small to measure it all by.
    const oak = flora.make('oak', { seed: 5 }).mesh(0)
    oak.scale.setScalar(1.25)
    render.add(place(oak, 17, height(17, -112) - 0.1, -112))
    render.add(place(traveler('#3f5f8c', '#f3e6c8'), -2.1, height(-2.1, -15), -15, 1, 2.7))

    env.setTimeOfDay(Number(q.get('hour') ?? 9.4))
    env.clouds.cover = 0.42
    env.rebuildSky()
    look([1.2, height(0, 4) + 1.9, 4], [1.5, 5.2, -40], 52)

    const label = document.createElement('div')
    label.style.cssText =
      'position:fixed;left:28px;bottom:24px;color:#fffaf0;font:500 15px/1.5 system-ui,sans-serif;text-shadow:0 1px 6px #0009;font-variant-numeric:tabular-nums'
    document.getElementById('ui')?.append(label)
    const count = scatter.stats.instances.toLocaleString('en-US')
    let seen = 0
    const write = () => {
      label.innerHTML = `<b style="font-size:26px">${count}</b> tulips<br>${seen.toLocaleString('en-US')} in view · ${scatter.stats.draws} draw calls`
    }
    let busy = false
    let next = 0
    game.system('render', 950, 'gallery:count', (dt) => {
      next -= dt
      if (busy || next > 0) return
      busy = true
      next = 0.25
      void scatter.inView().then((n) => {
        seen = n
        busy = false
        write()
      })
    })
    write()
    Object.assign(window, { scatter })
  },
})

function ground(): THREE.Mesh {
  const g = new THREE.PlaneGeometry(420, 420, 220, 220).rotateX(-Math.PI / 2).translate(0, 0, -120)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)))
  g.computeVertexNormals()
  const across = new Float32Array(p.count)
  for (let i = 0; i < p.count; i++) across[i] = bend(p.getX(i), p.getZ(i)) / BAND
  g.setAttribute('across', new THREE.BufferAttribute(across, 1))

  const m = new SurfaceMaterial({ roughness: 0.95, traits: { rim: 0, wrap: 0.3 } }) as unknown as THREE.MeshStandardNodeMaterial
  const b: N = attribute('across', 'float')
  const colors: N = uniformArray(COLORS, 'color')
  const n = COLORS.length
  const flowers = colors.element(int(floor(b)).mod(int(n)).add(int(n)).mod(int(n)))
  // The plane's own points are places in the world. `positionWorld` would slide the pattern whenever the render origin moves.
  const at: N = positionGeometry
  const noise = noiseAt(at.xz.div(6))
  const soil = mix(vec3(0.075, 0.1, 0.028), vec3(0.15, 0.2, 0.05), noise.y)
  // Between far-off flowers the eye sees more flowers, not soil.
  const away = at.z.negate()
  const planted = smoothNode(PATH / BAND, PATH / BAND + 0.06, fract(b))
  const inField = smoothNode(127, 124, at.x.abs()).mul(smoothNode(206, 203, away))
  const lawn = mix(vec3(0.17, 0.26, 0.06), vec3(0.3, 0.36, 0.09), noise.x)
  const field = mix(soil, flowers.mul(noise.y.mul(0.3).add(0.55)), smoothNode(18, 110, away).mul(0.75).mul(planted))
  m.colorNode = mix(lawn, field, inField)
  const mesh = new THREE.Mesh(g, m)
  mesh.receiveShadow = true
  return mesh
}
