import { buildings, type Model, procgenModule, props, rocks, weapons } from '@gf/procgen'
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
}
const seed = Number(params.get('seed') ?? 1)

export default demo({
  title: 'Model sheet',
  about: 'Generated models in rows, to check many at once. Pick with &of=rocks and &only=boulder,cliff; change &seed= and &lod=1.',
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
    const all = collections[of]()
    const { yaw } = layout[of]
    const gap = Number(params.get('gap') ?? layout[of].gap)
    const shown = only ? all.filter(([n]) => only.includes(n)) : all.slice(from, from + count)
    const columns = Number(params.get('columns')) || Math.ceil(Math.sqrt((shown.length * 4.1) / gap))
    // Scale everything to the same size so small things can be judged too.
    shown.forEach(([, model], i) => {
      const g = level ? (model.lods[level - 1] ?? model) : model
      const mesh = surfaces.mesh({ ...model, geometry: g.geometry, surfaces: g.surfaces, lods: [] })
      const s = model.geometry.boundingBox as THREE.Box3
      const size = s.getSize(new THREE.Vector3())
      const k = params.has('real') ? 1 : 1.7 / Math.max(size.x, size.y * 1.15, size.z)
      mesh.scale.setScalar(k)
      mesh.rotation.y = yaw + Number(params.get('yaw') ?? 0)
      const row = Math.floor(i / columns)
      const inRow = Math.min(columns, shown.length - row * columns)
      mesh.position.set(((i % columns) - (inRow - 1) / 2) * gap, of === 'weapons' ? -s.min.y * k : 0, -row * 2.5)
      render.add(mesh)
    })
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2),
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
    look([0, 0.65 + d * 0.42, back + d * 0.9], [0, 0.45, back + 0.3], 36)
  },
})
