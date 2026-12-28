import { BufferAttribute, BufferGeometry } from 'three'
import { type FoliageLevel, foliageNames, learnFoliage, paintFoliagePage } from './atlas.ts'
import { paintBark } from './bark.ts'
import type { Built, BuiltLeaves, BuiltLod } from './build.ts'
import { buildPlant, type GrowOptions } from './grow.ts'
import type { Species } from './species.ts'

/** Heavy flora work that needs neither a GPU nor a page, so a worker can do it. */
export type FloraJob =
  | { make: 'plant'; species: Species; how: GrowOptions; foliage: readonly string[] }
  | { make: 'page'; page: number; cell: number }
  | { make: 'bark' }

/** Where the heavy work happens. `workFlora` does it right here; see `floraWork` for elsewhere. */
export interface FloraWork {
  plant(species: Species, how: GrowOptions): Promise<Built>
  /** One page of leaf paintings, with every mip level. */
  page(page: number, cell: number): Promise<FoliageLevel[]>
  bark(): Promise<Uint8Array<ArrayBuffer>>
}

type Numbers = Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>
interface PackedGeometry {
  index: Numbers
  attributes: [name: string, values: Numbers, size: number][]
}
type Packed<T> = Omit<T, 'geometry'> & { geometry: PackedGeometry }
interface PackedPlant extends Omit<Built, 'lods'> {
  lods: (Omit<BuiltLod, 'wood' | 'leaves'> & { wood: PackedGeometry | null; leaves: Packed<BuiltLeaves>[] })[]
}

/** Do one job. The result can be handed to another thread, along with the buffers in `transfer`. */
export function workFlora(job: FloraJob): { result: object; transfer: ArrayBuffer[] } {
  if (job.make === 'bark') {
    const bytes = paintBark()
    return { result: { bytes }, transfer: [bytes.buffer] }
  }
  if (job.make === 'page') {
    const levels = paintFoliagePage(job.page, job.cell)
    return { result: { levels }, transfer: levels.map((l) => l.data.buffer) }
  }
  learnFoliage(job.foliage)
  const built = buildPlant(job.species, job.how)
  const moved = new Set<ArrayBuffer>()
  const lods = built.lods.map((l) => ({
    ...l,
    wood: l.wood && pack(l.wood, moved),
    leaves: l.leaves.map((p) => ({ ...p, geometry: pack(p.geometry, moved) })),
  }))
  const result: PackedPlant = { ...built, lods }
  return { result, transfer: [...moved] }
}

/** Flora work done by whatever `run` hands jobs to, which should answer with what `workFlora` returns as its result. */
export function floraWork(run: (job: FloraJob) => Promise<any>): FloraWork {
  return {
    async plant(species, how) {
      const p: PackedPlant = await run({ make: 'plant', species, how, foliage: foliageNames() })
      return {
        ...p,
        lods: p.lods.map((l) => ({
          ...l,
          wood: l.wood && unpack(l.wood),
          leaves: l.leaves.map((leaves) => ({ ...leaves, geometry: unpack(leaves.geometry) })),
        })),
      }
    },
    page: async (page, cell) => (await run({ make: 'page', page, cell })).levels,
    bark: async () => (await run({ make: 'bark' })).bytes,
  }
}

function pack(g: BufferGeometry, moved: Set<ArrayBuffer>): PackedGeometry {
  const values = (a: { array: unknown }) => {
    const v = a.array as Numbers
    moved.add(v.buffer)
    return v
  }
  if (!g.index) throw new Error('Plant geometry needs an index')
  return { index: values(g.index), attributes: Object.entries(g.attributes).map(([name, a]) => [name, values(a), a.itemSize]) }
}

function unpack(p: PackedGeometry): BufferGeometry {
  const g = new BufferGeometry()
  for (const [name, values, size] of p.attributes) g.setAttribute(name, new BufferAttribute(values, size))
  g.setIndex(new BufferAttribute(p.index, 1))
  return g
}
