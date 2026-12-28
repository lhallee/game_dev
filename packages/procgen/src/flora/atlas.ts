import { type FoliageLevel, foliageTexture, type LeafAtlas, type Painter, paintAtlas } from './paint.ts'
import type { FloraWork } from './work.ts'

export type { FoliageLevel } from './paint.ts'

/** Cells per side of a page. */
const GRID = 4
const PER_PAGE = GRID * GRID

const names: string[] = []
const painters = new Map<string, Painter>()
const pages: (LeafAtlas | null)[] = []
/** The paintings that come with the factory, which a worker has too. */
let builtIn = new Map<string, Painter>()
/** Pages being painted elsewhere. */
const coming = new Map<number, Promise<void>>()

/** Pixels per side of one painted cell. Lower it before planting anything on weak devices. */
export const atlasOptions = { cell: 512 }

/**
 * Add a leaf, needle, or plant painting that species can refer to by name.
 * Paintings share pages of sixteen, so whole forests draw with a few textures.
 */
export function defineFoliage(name: string, painter: Painter) {
  if (!painters.has(name)) names.push(name)
  painters.set(name, painter)
  // Repaint a page that was already in use.
  const page = Math.floor(names.indexOf(name) / PER_PAGE)
  pages[page]?.texture.dispose()
  pages[page] = null
  coming.delete(page)
}

/** @internal Everything defined until now can be painted in a worker, which defines the same. */
export function foliageIsBuiltIn() {
  builtIn = new Map(painters)
}

/** @internal In a worker: know the names a game has added, to give each its place. Only the game can paint them. */
export function learnFoliage(all: readonly string[]) {
  for (const n of all.slice(names.length)) names.push(n)
}

export interface FoliageCell {
  page: number
  cell: number
  grid: number
}

export function foliageCell(name: string): FoliageCell {
  const i = names.indexOf(name)
  if (i < 0) throw new Error(`No foliage painting named "${name}". Known: ${names.join(', ')}`)
  return { page: Math.floor(i / PER_PAGE), cell: i % PER_PAGE, grid: GRID }
}

const on = (page: number) => names.slice(page * PER_PAGE, (page + 1) * PER_PAGE)

/** Paint a page, without making a texture of it. */
export function paintFoliagePage(page: number, cell: number): FoliageLevel[] {
  return paintAtlas(
    cell * GRID,
    GRID,
    on(page).map((n) => painters.get(n) as Painter),
    17 + page,
  )
}

/** A painted page. Paints it on the spot if it isn't ready, which takes a third of a second. */
export function foliagePage(page: number): LeafAtlas {
  let p = pages[page]
  if (!p) pages[page] = p = { texture: foliageTexture(paintFoliagePage(page, atlasOptions.cell)), grid: GRID }
  return p
}

/** Have a page painted elsewhere, so that `foliagePage` finds it ready. */
export async function readyFoliagePage(page: number, work: FloraWork): Promise<void> {
  if (!pages[page] && on(page).every((n) => painters.get(n) === builtIn.get(n))) {
    let job = coming.get(page)
    if (!job) {
      job = work.page(page, atlasOptions.cell).then(
        (levels) => {
          // Unless a game has painted over it since.
          if (coming.get(page) === job && !pages[page]) pages[page] = { texture: foliageTexture(levels), grid: GRID }
        },
        (e) => console.warn(`Leaves are painted on the main thread, because a worker couldn't: ${e.message}`),
      )
      coming.set(page, job)
    }
    await job
  }
  foliagePage(page)
}

export const foliageNames = (): readonly string[] => names
