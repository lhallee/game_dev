import { clamp, hash01, lerp, simplex2, smoothstep } from '@gf/core'
import { Flora, type PlantSeason } from '@gf/procgen/flora/index'
import { InstanceList, noiseAt, Scatter, SurfaceMaterial } from '@gf/render'
import { attribute, mix, positionGeometry, smoothstep as smoothNode, vec3 } from '@gf/render/tsl'
import { type Biome, biomeOf, type Circle, Grass, GrassMap, isTall, plantArea, plantRequest, type TileRules, tileFrom } from '@gf/world'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { color, place, rock, rolling, stoneMaterial, traveler } from './lib/props.ts'

const q = new URLSearchParams(location.search)
const num = (k: string, d: number) => Number(q.get(k) ?? d)
const season = (q.get('season') ?? 'summer') as PlantSeason

/** A sunken lane through the woods, from the camera into a bright glade. */
const lane = (z: number) => Math.sin(z * 0.052) * 3.1 + Math.sin(z * 0.021 + 1) * 2.2 - 1.85
const beside = (x: number, z: number) => Math.abs(x - lane(z))
const height = (x: number, z: number) => {
  const d = beside(x, z)
  const banks = smoothstep(1.2, 9, d) * 1.35 + smoothstep(8, 60, d) * 3 - 0.2 * smoothstep(1.4, 0.3, d)
  // Behind the glade the ground climbs, so that woods and not bare sky fill the gap the light comes through.
  return rolling(x, z, 30, 3) * 1.5 + banks + smoothstep(-60, -150, z) * 42
}
/** 1 in the glade ahead, where the light comes from. */
const glade = (x: number, z: number) => smoothstep(19, 10, Math.hypot((x - lane(-47)) * 0.85, z + 47))

/** Trees that frame the picture. The rest follow from the biome. */
const HEROES: [string, number, number, number, number][] = [
  ['beech', -5.6, -3.4, 1.02, 3],
  ['oak', 6.5, -7.4, 1.05, 5],
  ['dead tree', -6.3, -14.5, 1.1, 2],
  ['chestnut', 7.9, -20, 1, 4],
  ['birch', 1.4, -25, 1, 3],
  ['birch', 4.3, -31, 0.95, 6],
]

/** The built-in woods, with the thick undergrowth of a place that some light reaches. */
const base = biomeOf('temperate deciduous')
const woods: Biome = {
  ...base,
  clearings: undefined,
  layers: [
    ...base.layers,
    {
      name: 'thicket',
      spacing: 2.8,
      density: 0.6,
      light: 'any',
      plants: [
        { species: 'bush', share: 3, scale: [0.3, 0.7], patchy: 0.5, patch: 9, shapes: 3 },
        { species: 'rhododendron', share: 2, scale: [0.35, 0.7], patchy: 0.7, patch: 12, shapes: 3 },
        { species: 'holly', share: 1, scale: [0.3, 0.6], shapes: 2 },
      ],
    },
    {
      name: 'carpet',
      spacing: 0.95,
      density: 0.7,
      light: 'any',
      plants: [
        { species: 'fern', share: 6, scale: [0.55, 1.2], patchy: 0.6, patch: 7 },
        { species: 'broad leaves', share: 3, patchy: 0.8, patch: 6 },
        { species: 'bluebell', share: 4, scale: [0.9, 1.4], patchy: 0.9, patch: 8 },
        { species: 'leaf litter', share: 2 },
      ],
    },
  ],
}

const sun = new THREE.Vector3(num('sx', -0.34), num('sy', 0.72), num('sz', -0.6)).normalize()
/** Where sunbeams come down: meters right of the lane, z, and radius. */
const BEAMS = [
  [0.5, -9.5, 0.9],
  [0, -18, 1.5],
  [-0.5, -30, 2],
]
/** Would the crown of a tree here keep one of them from the ground? */
const shades = (x: number, z: number, height: number) =>
  BEAMS.some(([side, bz, r]) => {
    // Follow the light up through the heights at which this tree has leaves.
    for (let h = height * 0.3; h < height; h++) {
      const k = h / sun.y
      if (Math.hypot(lane(bz) + side + sun.x * k - x, bz + sun.z * k - z) < height * 0.34 + r) return true
    }
    return false
  })

export default demo({
  title: 'Inside the forest',
  about:
    'A wood planted by rules, which leave out any tree that would block a chosen sunbeam. The light comes down past real leaves, so the patches on the ground and the shafts in the air move when the wind does.',
  techniques: ['vegetation', 'volumetric-lighting', 'subsurface-scattering', 'procedural-instancing'],
  setup({ render, look }) {
    const { environment: env } = render
    const flora = new Flora(render)
    const scatter = new Scatter(render, { capacity: 60_000, maxModels: 160 })
    const rules: TileRules = {
      height,
      trees: (x, z) => 1 - glade(x, z),
      moisture: (x, z) => clamp(0.6 + simplex2(x / 40, z / 40, 2) * 0.35, 0, 1),
      kind: (x, z) => (beside(x, z) < 0.95 ? 'dirt' : glade(x, z) > 0.4 ? 'meadow' : 'forest'),
    }

    const avoid: Circle[] = []
    const heroes = new InstanceList(32)
    const put = (species: string, x: number, z: number, scale: number, seed: number, yaw = seed * 2.1, ivy = 0) => {
      const id = scatter.model(flora.make(species, { seed, season, ivy }).model({ far: false, detail: 3 }))
      heroes.push(id, { x, y: height(x, z) - 0.05, z, scale, yaw, seed: hash01(seed, x) })
    }
    for (const [species, x, z, scale, seed] of HEROES) {
      put(species, x, z, scale, seed, seed * 2.1, seed === 5 ? 0.7 : 0)
      avoid.push({ x, z, radius: 1.6 })
    }

    const models = new Map<string, { id: number; height: number }>()
    const model = (species: string, shape: number) => {
      const key = `${species}:${shape}`
      const known = models.get(key)
      if (known) return known
      // The wood ends before anything is far enough away to need a flat picture.
      const plant = flora.make(species, { seed: shape * 5 + 2, season })
      const m = plant.model({ far: false })
      if (plant.height > 3) m.lods[2].until = 400
      const made = { id: scatter.model(m), height: plant.height }
      models.set(key, made)
      return made
    }
    for (const [tall, size, step, margin] of [
      [true, 64, 2, 16],
      [false, 32, 0.5, 4],
    ] as const)
      for (let z = -192; z < 64; z += size)
        for (let x = -128; x < 128; x += size) {
          if (!tall && (z < -110 || Math.abs(x + 16) > 60)) continue
          const list = new InstanceList(512)
          const spots = plantArea(tileFrom(...plantRequest(x, z, size, step, margin), rules), { x, z, size }, woods, {
            seed: 11,
            avoid,
            layers: (l) => isTall(l) === tall,
            // Keep the lane open, more so where the camera looks through.
            keepOut: (px, pz) =>
              beside(px, pz) < (tall ? 3.4 + smoothstep(-34, 0, pz) * 1.6 : 1.3) || (tall && pz > -6 && pz < 12 && Math.abs(px) < 7),
          })
          for (const s of spots) {
            const { id, height: tallness } = model(s.species, s.shape)
            if (tall && shades(s.x, s.z, tallness * s.scale)) continue
            // From close up, a bush hides everything behind it.
            if (!tall && tallness * s.scale > 0.75 && s.z > -10 && s.z < 12 && Math.abs(s.x) < 9) continue
            list.push(id, { ...s, x: s.x - x, z: s.z - z })
            if (tall) avoid.push({ x: s.x, z: s.z, radius: 0.6 })
          }
          scatter.addChunk({ x, y: 0, z }, list)
        }

    // Details an artist would add by hand.
    put('fallen log', 3.9, -4.6, 0.85, 2, 0.55)
    for (const [x, z, s, k] of [
      [2.5, -3.5, 1.35, 1],
      [2.9, -5.6, 1.15, 2],
      [5.4, -3.4, 1.2, 3],
      [-3.4, -5.2, 1.3, 4],
      [-4.3, -6.7, 1.1, 5],
      [-3.7, -8.8, 1.2, 6],
      [3.6, -11.5, 1.2, 7],
      [-2.7, -1.4, 1.5, 8],
      [-3.6, -2.3, 1.25, 9],
      [4.5, -1.3, 1.45, 10],
    ])
      put('fern', x, z, s, k)
    for (const [x, z, k] of [
      [-1.75, -2, 1],
      [-2.2, -2.7, 2],
      [-2.5, -3.4, 3],
      [3.5, -1.9, 4],
      [3.1, -2.6, 5],
      [3.9, -2.7, 6],
    ])
      put('bluebell', x, z, 1.35, k)
    put('red mushroom', 2.35, -4.75, 1.6, 1)
    put('red mushroom', 2.75, -4.4, 1.1, 2)
    scatter.addChunk({ x: 0, y: 0, z: 0 }, heroes)
    const stone = stoneMaterial('#77736a', '#5f7a38')
    for (const [x, z, s] of [
      [-3.1, -3.3, 0.55],
      [3.3, -8.6, 0.9],
      [-4.4, -12.4, 1.2],
      [-2.9, -20, 0.7],
    ])
      render.add(place(rock(s, x * 3 + z, stone), x, height(x, z) + s * 0.05, z))
    render.add(place(traveler('#a8433a', '#f3e2bd'), lane(-19) + 0.1, height(lane(-19), -19), -19, 1, 0.05))

    render.add(floor())
    const map = new GrassMap(render, {
      height,
      look(x, z, out) {
        const lit = glade(x, z)
        const bank = smoothstep(0.75, 2.2, beside(x, z) + simplex2(x / 2, z / 2, 5) * 0.35)
        // Tufts where some light gets in, and bare moss between them.
        const tuft = smoothstep(-0.15, 0.55, simplex2(x / 3.4, z / 3.4, 9))
        out.color.set('#5d7a30').lerp(gladeGreen, lit)
        out.amount = bank * lerp(tuft * 0.9, 1, lit)
        out.tall = lerp(0.4 + tuft * 0.35, 1.2, lit)
        out.dry = 0.05
        out.flowers = lerp(0.25, 1, lit)
      },
    })
    new Grass(render, map)

    env.sunDirection.copy(sun)
    Object.assign(env.fog, { density: num('density', 0.0015), height: 16, dust: num('dust', 0.006), shafts: num('shafts', 2.6) })
    env.clouds.cover = 0.15
    env.exposureBias = num('bias', 0.4)
    // Under trees, little light comes from the open sky. Most has been through leaves, or off the ground.
    render.skyLightGain = num('sky', 0.45)
    render.add(new THREE.HemisphereLight('#b4cc72', '#6a5836', num('green', 1.3)))
    env.wind.speed = 3
    env.rebuildSky()
    look([lane(3) + 0.35, height(lane(3), 3) + 1.5, 3], [lane(-14) + 0.2, height(lane(-14), -14) + num('aim', 3.2), -14], num('fov', 58))
    map.settle(0, 0)
  },
})

const gladeGreen = new THREE.Color('#8fae3e')

function floor(): THREE.Mesh {
  const g = new THREE.PlaneGeometry(280, 280, 320, 320).rotateX(-Math.PI / 2).translate(0, 0, -64)
  const p = g.attributes.position
  const tone = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    // Finer toward the middle, where the lane is.
    const u = p.getX(i) / 140
    const x = Math.sign(u) * Math.abs(u) ** 1.6 * 140
    const z = p.getZ(i)
    p.setXYZ(i, x, height(x, z), z)
    const worn = smoothstep(1.35, 0.55, beside(x, z) + (hash01(Math.round(x * 2), Math.round(z * 2)) - 0.5) * 0.3)
    tone.set([worn, glade(x, z), smoothstep(0.7, 3.5, beside(x, z))], i * 3)
  }
  g.computeVertexNormals()
  g.setAttribute('tone', new THREE.BufferAttribute(tone, 3))
  const m = new SurfaceMaterial({ roughness: 0.95, traits: { rim: 0, wrap: 0.25 } }) as unknown as THREE.MeshStandardNodeMaterial
  const v = attribute('tone', 'vec3') as any
  const at = positionGeometry.xz
  const broad = noiseAt(at.div(7.3))
  const fine = noiseAt(at.div(1.1))
  const tiny = noiseAt(at.div(0.37))
  const fall = season === 'autumn'
  // Fallen leaves lie in flakes, each its own brown, on darker earth.
  const leaf = mix(color(fall ? '#d08a3a' : '#9a7a45'), color(fall ? '#c4562a' : '#8f5a2c'), smoothNode(0.42, 0.58, tiny.z))
  const earth = mix(color(fall ? '#7a4520' : '#43331f'), color(fall ? '#a8642c' : '#6d5431'), fine.x.mul(0.6).add(fine.z.mul(0.5)))
  const litter = mix(earth, leaf, smoothNode(0.5, 0.58, tiny.x).mul(0.65))
  const moss = mix(mix(color('#2f4a22'), color('#648534'), fine.y), color('#9ab04a'), smoothNode(0.54, 0.66, tiny.y).mul(0.55))
  const soil = mix(litter, moss, smoothNode(0.46, 0.62, broad.y.mul(0.7).add(fine.x.mul(0.3))).mul(fall ? 0.35 : 0.85))
  const path = mix(color('#6d5338'), color('#a3835a'), fine.x.mul(0.6).add(broad.x.mul(0.4)))
  m.colorNode = mix(mix(soil, vec3(0.2, 0.3, 0.06).mul(broad.x.add(0.5)), v.y.mul(0.85)), path, v.x.mul(0.9))
  const mesh = new THREE.Mesh(g, m)
  mesh.receiveShadow = true
  return mesh
}
