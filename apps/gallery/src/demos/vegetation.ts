import { hash01, lerp, simplex2, smoothstep } from '@gf/core'
import { Flora, type PlantSeason } from '@gf/procgen/flora/index'
import { InstanceList, noiseAt, Scatter, SurfaceMaterial } from '@gf/render'
import { attribute, mix, type N, positionGeometry, positionWorld } from '@gf/render/tsl'
import { Grass, GrassMap, grassFloor } from '@gf/world'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { place, rolling, traveler } from './lib/props.ts'

const q = new URLSearchParams(location.search)

interface Zone {
  season: PlantSeason
  /** Where along X it is purest. */
  at: number
  soil: THREE.Color
  grass: THREE.Color
  /** Grass cover, height, dryness, and flowers. */
  growth: [number, number, number, number]
}
const zone = (season: PlantSeason, at: number, soil: string, grass: string, growth: Zone['growth']): Zone => ({
  season,
  at,
  soil: new THREE.Color(soil),
  grass: new THREE.Color(grass),
  growth,
})
const ZONES = [
  zone('spring', -27, '#7d8f45', '#86a94a', [1, 0.8, 0, 1]),
  zone('summer', -5, '#5b7030', '#648c36', [1, 1.15, 0.08, 0.7]),
  zone('autumn', 14, '#967a3c', '#b8983f', [1, 1.05, 0.42, 0.15]),
  zone('winter', 32, '#e9eef6', '#c9c4ae', [0.05, 0.6, 1, 0]),
]

/** Which two seasons meet here, and how far between them. */
function seasonAt(x: number, z: number): { a: Zone; b: Zone; t: number } {
  const wander = x + simplex2(x / 13, z / 13, 3) * 3.2 + simplex2(x / 4, z / 4, 9) * 0.9 - z * 0.06
  let k = 0
  while (k < ZONES.length - 2 && wander > ZONES[k + 1].at) k++
  const [a, b] = [ZONES[k], ZONES[k + 1]]
  return { a, b, t: smoothstep(0.32, 0.68, (wander - a.at) / (b.at - a.at)) }
}
const seasonOf = (x: number, z: number) => {
  const { a, b, t } = seasonAt(x, z)
  return t < 0.5 ? a : b
}

/** The hills behind squeeze the whole year into view. */
const across = (x: number, z: number) => lerp(x, x * 0.42, smoothstep(-30, -60, z))

const height = (x: number, z: number) =>
  rolling(x, z, 34, 6) * 1.1 * smoothstep(20, -4, z) + smoothstep(-18, -150, z) * 30 + (x / 60) ** 2 * smoothstep(0, -60, z) * 7
/** A footpath that winds through the year. */
const pathZ = (x: number) => -1.5 + Math.sin(x / 9.5) * 3.4 + x * 0.05
const onPath = (x: number, z: number) => smoothstep(1.5, 0.7, Math.abs(z - pathZ(x)) + simplex2(x / 2, z / 2, 4) * 0.25)

type Spot = [species: string, x: number, z: number, scale?: number, seed?: number, season?: PlantSeason, snow?: number]
const TREES: Spot[] = [
  ['cherry', -21, -8, 1.15, 2],
  ['cherry', -29.5, -13, 1.05, 4],
  ['cherry', -36, -5.5, 0.95, 7],
  ['birch', -25, -21, 1, 3],
  ['willow', -14.5, -19, 0.95, 2],
  ['oak', -4.5, -13, 1.05, 5],
  ['linden', -10.5, -31, 1, 2],
  ['elm', 2.5, -34, 0.9, 3],
  ['maple', 9.5, -9.5, 0.9, 3],
  ['birch', 14.8, -6.2, 0.85, 6],
  ['maple', 17.5, -19, 1, 8],
  ['aspen', 8.5, -27, 0.95, 4],
  ['spruce', 26.5, -11, 0.72, 3, 'winter', 0.95],
  ['spruce', 31.8, -5.4, 0.4, 5, 'winter', 0.95],
  ['oak', 23.6, -23, 0.85, 9, 'winter', 0.7],
  ['fir', 36.5, -13.5, 0.85, 2, 'winter', 0.95],
  ['hemlock', 32.5, -24, 0.75, 6, 'winter', 0.95],
]
const SHRUBS: Spot[] = [
  ['rhododendron', -17.6, 1.6, 0.6, 3],
  ['bush', -8.4, -6.8, 0.8, 2],
  ['fern', -1.2, 2.6, 1.3, 1],
  ['fern', -0.2, 3.3, 1, 2],
  ['fern', -2.4, 3.6, 0.9, 3],
  ['fallen log', 7.2, 1.9, 0.62, 2],
  ['red mushroom', 6.2, 3.1, 1.9, 1],
  ['red mushroom', 8.3, 3.2, 1.5, 2],
  ['stump', 12.6, -1.8, 1.1, 1],
  ['holly', 21.4, -2.6, 0.7, 2, 'winter', 0.8],
  ['juniper', 27.2, 0.6, 0.9, 4, 'winter', 0.9],
]
const HERBS: Record<PlantSeason, [string, number][]> = {
  spring: [
    ['tulip', 1.2],
    ['daisy', 1],
    ['bluebell', 1.2],
    ['buttercup', 0.6],
  ],
  summer: [
    ['poppy', 0.8],
    ['lupine', 0.7],
    ['daisy', 0.7],
    ['queen anne lace', 0.4],
    ['fern', 0.35],
  ],
  autumn: [
    ['leaf litter', 2.6],
    ['goldenrod', 0.25],
    ['tall grass', 0.4],
    ['brown mushroom', 0.3],
  ],
  winter: [['tall grass', 0.25]],
}

export default demo({
  title: 'A year of plants',
  about:
    'Every tree, fern, and flower is grown from a seed and a short description of its species. The same oak can stand in summer leaf, autumn color, or bare under snow.',
  techniques: ['vegetation', 'subsurface-scattering', 'procedural-wind'],
  setup({ render, look }) {
    const { environment: env } = render
    const flora = new Flora(render)
    const scatter = new Scatter(render, { capacity: 40_000, maxModels: 128 })

    const map = new GrassMap(render, {
      height,
      look(x, z, out) {
        const { a, b, t } = seasonAt(x, z)
        const bare = 1 - onPath(x, z)
        out.color.copy(a.grass).lerp(b.grass, t)
        out.amount = lerp(a.growth[0], b.growth[0], t) * bare
        out.tall = lerp(a.growth[1], b.growth[1], t) * (0.6 + bare * 0.4)
        out.dry = lerp(a.growth[2], b.growth[2], t)
        out.flowers = lerp(a.growth[3], b.growth[3], t)
      },
    })
    new Grass(render, map)
    render.add(valley((m, tone) => (m.colorNode = grassFloor(render, { color: tone, amount: map.sample(positionWorld.xz).amount }))))

    // The plants placed by hand keep their full detail for longer.
    const heroes = new InstanceList(32)
    for (const [species, x, z, scale = 1, seed = 1, season = seasonOf(x, z).season, snow = 0] of [...TREES, ...SHRUBS]) {
      const id = scatter.model(flora.make(species, { seed, season, snow }).model({ far: false, detail: 4 }))
      heroes.push(id, { x, y: height(x, z) - 0.05, z, scale, yaw: species === 'fallen log' ? 0.35 : seed * 1.7, seed: hash01(seed, x) })
    }
    scatter.addChunk({ x: 0, y: 0, z: 0 }, heroes)

    // Woods on the hills behind, and small plants underfoot, both in the colors of wherever they stand.
    const ids = new Map<string, number>()
    const model = (species: string, season: PlantSeason, seed: number, snow: number) => {
      const key = `${species}${season}${seed}`
      let id = ids.get(key)
      if (id === undefined) {
        // The hills are too close to need flat pictures of trees.
        const plant = flora.make(species, { seed, season, snow })
        const m = plant.model({ far: false })
        if (plant.height > 3) m.lods[2].until = 600
        ids.set(key, (id = scatter.model(m)))
      }
      return id
    }
    const WOODS: Record<PlantSeason, string[]> = {
      spring: ['cherry', 'birch', 'beech'],
      summer: ['oak', 'maple', 'elm'],
      autumn: ['maple', 'aspen', 'beech'],
      winter: ['spruce', 'fir', 'spruce'],
    }
    for (let cz = -6; cz < 1; cz++)
      for (let cx = -5; cx < 5; cx++) {
        const [x0, z0] = [cx * 32, cz * 32]
        const list = new InstanceList(256)
        const add = (n: number, step: number, visit: (x: number, z: number, h: (k: number) => number) => void) => {
          for (let j = 0; j < 32 / step; j++)
            for (let i = 0; i < 32 / step; i++) {
              const h = (k: number) => hash01(cx * 64 + i, cz * 64 + j, k + n)
              visit(x0 + (i + h(1)) * step, z0 + (j + h(2)) * step, h)
            }
        }
        const put = (id: number, x: number, z: number, scale: number, h: (k: number) => number) =>
          list.push(id, { x: x - x0, y: height(x, z) - 0.05, z: z - z0, scale, yaw: h(5) * 6.28, seed: h(6) })
        add(0, 6.4, (x, z, h) => {
          if (z > -46 - simplex2(x / 30, 2, 1) * 8 || h(3) > 0.94) return
          const { season } = seasonOf(across(x, z), z)
          put(
            model(WOODS[season][Math.floor(h(4) * 3)], season, h(7) < 0.5 ? 1 : 2, season === 'winter' ? 0.9 : 0),
            x,
            z,
            0.75 + h(8) * 0.4,
            h,
          )
        })
        add(100, 0.72, (x, z, h) => {
          if (z < -26 || z > 14 || onPath(x, z) > 0.1) return
          const { season } = seasonOf(x, z)
          for (const [k, [species, share]] of HERBS[season].entries()) {
            const patch = smoothstep(0.1, 0.55, simplex2(x / 3.6, z / 3.6, 20 + k * 7 + season.length))
            if (h(10 + k) < share * patch * 0.6) return put(model(species, season, h(7) < 0.5 ? 1 : 2, 0), x, z, 0.75 + h(8) * 0.5, h)
          }
        })
        scatter.addChunk({ x: x0, y: 0, z: z0 }, list)
      }

    render.add(place(traveler('#a8443c', '#f0e2c4'), 3.4, height(3.4, pathZ(3.4)), pathZ(3.4), 1, -1.35))

    env.setTimeOfDay(Number(q.get('hour') ?? 9.3))
    env.clouds.cover = 0.38
    env.rebuildSky()
    look([Number(q.get('x') ?? 0), 5.4, 27], [Number(q.get('x') ?? 0) * 1.05, 6.2, -10], Number(q.get('fov') ?? 52))
    map.settle(0, 20)
  },
})

function valley(paint: (m: THREE.MeshStandardNodeMaterial, tone: N) => void): THREE.Mesh {
  const g = new THREE.PlaneGeometry(420, 300, 280, 200).rotateX(-Math.PI / 2).translate(0, 0, -100)
  const p = g.attributes.position
  const tone = new Float32Array(p.count * 4)
  const c = new THREE.Color()
  const earth = new THREE.Color('#8d6b46')
  const trodden = new THREE.Color('#d5dbe6')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const z = p.getZ(i)
    p.setY(i, height(x, z))
    const { a, b, t } = seasonAt(across(x, z), z)
    c.copy(a.soil).lerp(b.soil, t)
    const snowy = b.season === 'winter' ? t : 0
    c.lerp(snowy > 0.5 ? trodden : earth, onPath(x, z) * 0.85)
    tone.set([c.r, c.g, c.b, snowy], i * 4)
  }
  g.computeVertexNormals()
  g.setAttribute('tone', new THREE.BufferAttribute(tone, 4))
  const m = new SurfaceMaterial({ roughness: 0.95, traits: { rim: 0, wrap: 0.25 } }) as unknown as THREE.MeshStandardNodeMaterial
  const v: N = attribute('tone', 'vec4')
  const mottle = noiseAt(positionGeometry.xz.div(3.1))
    .y.mul(0.5)
    .add(noiseAt(positionGeometry.xz.div(17)).x.mul(0.5))
  paint(m, v.rgb.mul(mix(mottle.mul(0.7).add(0.62), mottle.mul(0.12).add(0.92), v.w)))
  const mesh = new THREE.Mesh(g, m)
  mesh.receiveShadow = true
  return mesh
}
