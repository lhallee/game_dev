import { buildings, type Model, procgenModule, props, rocks, weapons } from '@gf/procgen'
import { Flora, type PlantSeason, speciesNames } from '@gf/procgen/flora/index'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'

const params = new URLSearchParams(location.search)

/** Makers by collection name, each returning named models. */
const collections: Record<string, () => [string, Model][]> = {
  rocks: () => rocks.kinds.map((kind) => [kind, rocks.make({ kind, seed })]),
  // Every variant of every prop; `&tag=` narrows it down.
  props: () => {
    const wear = Number(params.get('wear') ?? 0.35)
    const names = props.names(params.get('tag') ?? undefined)
    const pick = params.get('only')?.split(',')
    return names
      .filter((n) => !pick || pick.includes(n))
      .flatMap((n) =>
        (props.describe(n).variants ?? ['']).map((v): [string, Model] => [n, props.make(n, { seed, wear, ...(v ? { variant: v } : {}) })]),
      )
  },
  // `&only=cottage,keep` builds just those.
  buildings: () => {
    const pick = params.get('only')?.split(',')
    const doors = (params.get('doors') ?? undefined) as 'open' | undefined
    return buildings.styles.filter((s) => !pick || pick.includes(s)).map((style) => [style, buildings.make({ style, seed, doors })])
  },
  // Every style of every weapon type; `&only=sword,axe` narrows it down.
  weapons: () => {
    const pick = params.get('only')?.split(',')
    const ornament = params.has('ornament') ? Number(params.get('ornament')) : undefined
    return weapons.types
      .filter((type) => !pick || pick.includes(type))
      .flatMap((type) => weapons.styles(type).map((style): [string, Model] => [type, weapons.make({ type, style, seed, ornament })]))
  },
}
/** How each collection turns toward the camera, and the room each model gets. */
const layout: Record<string, { yaw: number; gap: number }> = {
  rocks: { yaw: 0.5, gap: 2.15 },
  props: { yaw: Math.PI + 0.5, gap: 2.15 },
  weapons: { yaw: -Math.PI / 2 + 0.25, gap: 0.8 },
  buildings: { yaw: Math.PI + 0.5, gap: 2.1 },
  plants: { yaw: 0, gap: 1.9 },
}
const seed = Number(params.get('seed') ?? 1)

export default demo({
  title: 'Model sheet',
  about:
    'Generated models in rows, to check many at once. Pick with &of=rocks (or props, buildings, weapons, plants) and &only=boulder,cliff; change &seed= and &lod=1. Plants take &season= and &snow=.',
  techniques: ['procedural-instancing'],
  shotAt: 0.2,
  async setup({ game, render, look }) {
    await game.use(procgenModule())
    const surfaces = game.service('surfaces')
    const only = params.get('only')?.split(',')
    const from = Number(params.get('from') ?? 0)
    const count = Number(params.get('count') ?? 12)
    const level = Number(params.get('lod') ?? 0)
    const of = params.get('of') ?? 'rocks'
    const { yaw } = layout[of]
    const flora = of === 'plants' ? new Flora(render) : null
    /** Something to show, and how much room it takes. */
    const all: [string, () => { object: THREE.Object3D; box: THREE.Box3 }][] = flora
      ? speciesNames().map((name) => [
          name,
          () => {
            const season = (params.get('season') ?? 'summer') as PlantSeason
            const object = flora.make(name, { seed, season, snow: Number(params.get('snow') ?? 0) }).mesh(level)
            return { object, box: new THREE.Box3().setFromObject(object) }
          },
        ])
      : collections[of]().map(([name, model]) => [
          name,
          () => {
            const g = level ? (model.lods[level - 1] ?? model) : model
            const object = surfaces.mesh({ ...model, geometry: g.geometry, surfaces: g.surfaces, lods: [] })
            return { object, box: model.geometry.boundingBox as THREE.Box3 }
          },
        ])
    const gap = Number(params.get('gap') ?? layout[of].gap)
    const shown = only ? all.filter(([n]) => only.includes(n)) : all.slice(from, from + count)
    const missing = only?.filter((n) => !all.some(([name]) => name === n)) ?? []
    if (missing.length > 0) {
      const names = flora ? speciesNames() : of === 'props' ? props.names() : [...new Set(all.map(([name]) => name))]
      console.warn(`There are no ${of} called ${missing.join(', ')}. Choose from: ${names.join(', ')}`)
    }
    const columns = Number(params.get('columns')) || Math.ceil(Math.sqrt((shown.length * 4.1) / gap))
    const made = shown.map(([, make]) => make())
    const sizeOf = (box: THREE.Box3) => {
      const s = box.getSize(new THREE.Vector3())
      return Math.max(s.x, s.y * 1.15, s.z) / 1.7
    }
    // Leaves are cards of a fixed size, so plants can't be scaled. The camera moves in or out instead.
    const near = flora ? Math.max(...made.map((m) => sizeOf(m.box))) : 1
    made.forEach(({ object, box }, i) => {
      // Scale everything else to the same size so small things can be judged too.
      const k = flora || params.has('real') ? 1 : 1 / sizeOf(box)
      object.scale.setScalar(k)
      object.rotation.y = yaw + Number(params.get('yaw') ?? 0)
      const row = Math.floor(i / columns)
      const inRow = Math.min(columns, shown.length - row * columns)
      object.position.set(((i % columns) - (inRow - 1) / 2) * gap * near, of === 'weapons' ? -box.min.y * k : 0, -row * 2.5 * near)
      render.add(object)
    })
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80).scale(Math.max(1, near), Math.max(1, near), 1).rotateX(-Math.PI / 2),
      surfaces.material(params.get('ground') ?? 'concrete', { mapping: 'world' }),
    )
    ground.receiveShadow = true
    render.add(ground)
    render.environment.clouds.cover = 0
    render.environment.setTimeOfDay(Number(params.get('hour') ?? 9.5))
    render.environment.rebuildSky()
    const rows = Math.ceil(shown.length / columns)
    const wide = Math.max(columns * gap, 3) + 0.4
    const d = Number(params.get('zoom') ?? 0.92) * (wide / 1.13 + (rows - 1) * 1.1)
    const back = -(rows - 1) * 1.05
    // `eye` is how many meters up to stand, for things that are usually seen from below.
    const eye = Number(params.get('eye') ?? 0)
    if (eye > 0) look([0, eye, (back + d) * near], [0, Math.max(eye, 0.38 * near), back * near], 40)
    else look([0, (0.65 + d * 0.42) * near, (back + d * 0.9) * near], [0, 0.45 * near, (back + 0.3) * near], 36)
  },
})
