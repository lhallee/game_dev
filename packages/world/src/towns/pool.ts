// Straight from the parts that need no renderer, which would be a lot to load for every worker.
import { type BuildingStyle, buildings, defineBuildingStyle } from '@gf/procgen/buildings/index'
import type { Model } from '@gf/procgen/geo/index'
import { props } from '@gf/procgen/props/index'
import { Box3, BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three'
import { defineTownCustoms, type TownCustoms, townCustoms } from './customs.ts'
import { groundOf, type Raster } from './ground.ts'
import { planTown } from './plan.ts'
import { buildingOptions, forms, type PropModel, propOptions, remember, type Sketch } from './sketch.ts'
import type { HouseModel, TownPlan, TownSite } from './types.ts'

type Request =
  | { op: 'plan'; site: TownSite; ground: Raster[]; customs: TownCustoms[]; styles: BuildingStyle[] }
  | { op: 'house'; model: HouseModel; styles: BuildingStyle[] }
  | { op: 'prop'; model: PropModel }

/** Plans towns and builds their models away from the main thread, where there are workers. */
export interface TownPool {
  plan(site: TownSite, ground: Raster[]): Promise<TownPlan>
  house(model: HouseModel): Promise<Model>
  prop(model: PropModel): Promise<Model>
}

// --- moving models between threads ---

interface PackedGeometry {
  attributes: [name: string, array: BufferAttribute['array'], itemSize: number, normalized: boolean][]
  index: BufferAttribute['array'] | null
  groups: BufferGeometry['groups']
  /** Box and sphere. Finding them means going over every vertex, so the worker does it. */
  bounds: number[]
}
type PackedModel = Omit<Model, 'geometry' | 'lods'> & {
  geometry: PackedGeometry
  lods: { geometry: PackedGeometry; surfaces: string[]; distance: number }[]
}

function packGeometry(g: BufferGeometry): PackedGeometry {
  g.computeBoundingBox()
  g.computeBoundingSphere()
  const [{ min, max }, { center, radius }] = [g.boundingBox as Box3, g.boundingSphere as Sphere]
  return {
    attributes: Object.entries(g.attributes).map(([name, a]) => [name, a.array, a.itemSize, a.normalized]),
    index: g.index?.array ?? null,
    groups: g.groups,
    bounds: [...min, ...max, ...center, radius],
  }
}
function unpackGeometry(p: PackedGeometry): BufferGeometry {
  const g = new BufferGeometry()
  for (const [name, array, itemSize, normalized] of p.attributes) g.setAttribute(name, new BufferAttribute(array, itemSize, normalized))
  if (p.index) g.setIndex(new BufferAttribute(p.index, 1))
  for (const { start, count, materialIndex } of p.groups) g.addGroup(start, count, materialIndex)
  const point = (i: number) => new Vector3().fromArray(p.bounds, i)
  g.boundingBox = new Box3(point(0), point(3))
  g.boundingSphere = new Sphere(point(6), p.bounds[9])
  return g
}
const pack = ({ geometry, surfaces, colliders, anchors, plan, lods }: Model): PackedModel => ({
  geometry: packGeometry(geometry),
  surfaces,
  colliders,
  anchors,
  plan,
  lods: lods.map((l) => ({ ...l, geometry: packGeometry(l.geometry) })),
})
const unpack = (p: PackedModel): Model => ({
  ...p,
  geometry: unpackGeometry(p.geometry),
  lods: p.lods.map((l) => ({ ...l, geometry: unpackGeometry(l.geometry) })),
})
const buffersOf = (p: PackedModel): ArrayBuffer[] => [
  ...new Set(
    [p.geometry, ...p.lods.map((l) => l.geometry)].flatMap((g) => [
      ...g.attributes.map((a) => a[1].buffer as ArrayBuffer),
      ...(g.index ? [g.index.buffer as ArrayBuffer] : []),
    ]),
  ),
]

// --- doing the work ---

const makeHouse = (m: HouseModel): Model => buildings.make(buildingOptions(m))
const makeProp = (m: PropModel): Model => props.make(m.prop, propOptions(m))
/** @internal One job, inside a worker. */
export function work(r: Request): { result: unknown; transfer: ArrayBuffer[] } {
  if (r.op !== 'prop')
    for (const s of r.styles)
      if (!buildings.styles.includes(s.name) || JSON.stringify(buildings.describe(s.name)) !== JSON.stringify(s)) defineBuildingStyle(s)
  if (r.op === 'plan') {
    for (const c of r.customs) defineTownCustoms(c)
    const plan = planTown(r.site, groundOf(r.ground))
    // Whoever asked will want to bump into the houses, so save them drawing the sketches again.
    return { result: { plan, forms: forms(plan) }, transfer: [] }
  }
  const p = pack(r.op === 'house' ? makeHouse(r.model) : makeProp(r.model))
  return { result: p, transfer: buffersOf(p) }
}

/** Styles that are plain data can go to a worker. Ones drawn by a function are only known where they were defined. */
const portable = (names: readonly string[]): BuildingStyle[] =>
  names.map((n) => buildings.describe(n)).filter((s): s is BuildingStyle => !('build' in s))

let shared: TownPool | null = null
export function townPool(): TownPool {
  shared ??= typeof Worker === 'undefined' ? inlinePool() : workerPool()
  return shared
}

function inlinePool(): TownPool {
  return {
    plan: async (site, ground) => planTown(site, groundOf(ground)),
    house: async (model) => makeHouse(model),
    prop: async (model) => makeProp(model),
  }
}

function workerPool(): TownPool {
  // Land needs the workers more. Houses take a while, but there are only a few kinds.
  const most = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 4) / 3)))
  const inline = inlinePool()
  interface Job {
    request: Request
    done(v: any): void
    failed(e: unknown): void
  }
  const idle: Worker[] = []
  const running = new Map<Worker, Job>()
  const queue: Job[] = []
  let alive = 0
  let broken = false

  const next = () => {
    while (queue.length) {
      if (!idle.length && !broken && alive < most) spawn()
      if (broken && !alive) {
        for (const j of queue.splice(0)) j.failed(new Error('No worker could start.'))
        return
      }
      const w = idle.pop()
      if (!w) return
      const job = queue.shift() as Job
      running.set(w, job)
      try {
        w.postMessage(job.request)
      } catch (e) {
        running.delete(w)
        idle.push(w)
        job.failed(e)
      }
    }
  }
  const spawn = () => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'towns' })
    alive++
    idle.push(w)
    w.onmessage = (e: MessageEvent<{ result?: unknown; error?: string }>) => {
      const job = running.get(w)
      running.delete(w)
      idle.push(w)
      if (e.data.error) job?.failed(new Error(e.data.error))
      else job?.done(e.data.result)
      next()
    }
    w.onerror = (e) => {
      console.warn(`A town worker could not start: ${e.message || 'check that its script is served'}`)
      const job = running.get(w)
      running.delete(w)
      if (idle.includes(w)) idle.splice(idle.indexOf(w), 1)
      w.terminate()
      alive--
      broken = true
      if (job) queue.unshift(job)
      next()
    }
  }
  const run = (request: Request) =>
    new Promise<any>((done, failed) => {
      const job = { request, done, failed }
      // The land waits for plans.
      if (request.op === 'plan') queue.unshift(job)
      else queue.push(job)
      next()
    })

  return {
    async plan(site, ground) {
      try {
        const styles = portable(buildings.styles)
        const { plan, forms } = (await run({ op: 'plan', site, ground, customs: townCustoms.styles.map(townCustoms.of), styles })) as {
          plan: TownPlan
          forms: [string, Sketch][]
        }
        for (const [key, form] of forms) remember(key, form)
        return plan
      } catch {
        // Most likely a style or prop that only this thread knows. If not, this says what's wrong.
        return inline.plan(site, ground)
      }
    },
    house: (model) => run({ op: 'house', model, styles: portable([model.style]) }).then(unpack, () => inline.house(model)),
    prop: (model) => run({ op: 'prop', model }).then(unpack, () => inline.prop(model)),
  }
}
